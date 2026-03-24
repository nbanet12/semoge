#!/usr/bin/env python3
"""
꼬들용 한글 2음절 단어 후보 수집 스크립트.

[필요한 것 — 사용자에게 요청]
  1) KRDICT_API_KEY
     - 국립국어원 「한국어기초사전」 오픈 API 인증키
     - 안내·발급: https://krdict.korean.go.kr/openApi/openApiInfo
     - 공공데이터포털(data.go.kr)에서 동일 서비스로 활용신청한 키를 쓰는 경우도 많음
  2) scripts/.env 파일에 아래처럼 저장
       KRDICT_API_KEY=발급받은_키

[동작]
  - API 모드: 시드 검색어(기본 seeds_default.txt)마다 페이지를 넘기며 표제어를 모읍니다.
  - 시드 분할: split-seeds 로 큰 파일을 여러 TXT로 나눈 뒤, api 에 --seeds 여러 번 또는 --seeds-dir 로 나눠 실행.
  - merge: 여러 번 저장한 allowed_words JSON 을 합칩니다.
  - 파일 모드: 이미 받아 둔 TXT/CSV에서 2음절(가~힣)만 골라냅니다.

[주의]
  - API는 일일 호출 한도가 있습니다. --max-pages, --delay 로 부담을 줄이세요.
  - 수집 결과의 저작권·이용범위는 API·데이터 제공 약관을 따르세요.
  - 이 스크립트는 기술 예시이며, 상용 전에는 법무 검토를 권장합니다.
"""

from __future__ import annotations

import argparse
import csv
import glob
import json
import os
import re
import sys
import time
import urllib.parse
import xml.etree.ElementTree as ET
from pathlib import Path

try:
    import requests
except ImportError:
    print("requests 가 필요합니다: pip install -r scripts/requirements.txt", file=sys.stderr)
    sys.exit(1)

try:
    from dotenv import load_dotenv
except ImportError:
    load_dotenv = None

SCRIPT_DIR = Path(__file__).resolve().parent
ROOT = SCRIPT_DIR.parent

KRDICT_SEARCH_URL = "https://krdict.korean.go.kr/api/search"

# 한글 음절 범위 (완성형 한 글자)
HANGUL_SYLLABLE_RE = re.compile(r"^[가-힣]{2}$")


def load_env() -> None:
    env_path = SCRIPT_DIR / ".env"
    if load_dotenv and env_path.is_file():
        load_dotenv(env_path)


def is_two_syllable_word(s: str) -> bool:
    s = s.strip()
    return bool(HANGUL_SYLLABLE_RE.match(s))


def extract_words_from_krdict_xml(xml_text: str) -> set[str]:
    """응답 XML에서 표제어 후보를 최대한 많이 뽑습니다."""
    out: set[str] = set()

    # CDATA / 일반 word 태그
    for m in re.finditer(
        r"<word>(?:<!\[CDATA\[)?([^<\]]+)(?:\]\]>)?</word>",
        xml_text,
        re.IGNORECASE,
    ):
        w = m.group(1).strip()
        if w:
            out.add(w)

    # LexicalEntry / writtenForm 등 (구버전·다른 스키마 대비)
    try:
        root = ET.fromstring(xml_text)
    except ET.ParseError:
        return out

    for el in root.iter():
        tag = el.tag.split("}")[-1] if "}" in el.tag else el.tag
        if tag in ("word", "Word"):
            t = (el.text or "").strip()
            if t:
                out.add(t)
        if tag == "feat" and el.get("att") == "writtenForm":
            t = (el.get("val") or el.text or "").strip()
            if t:
                out.add(t)

    return out


def krdict_search_page(
    api_key: str,
    query: str,
    *,
    start: int = 1,
    num: int = 100,
    part: str = "word",
    timeout: float = 30.0,
) -> tuple[str | None, str | None]:
    """(xml_text, error_message). error 시 xml_text는 None."""
    params = {
        "key": api_key,
        "q": query,
        "part": part,
        "num": str(num),
        "start": str(start),
    }
    url = f"{KRDICT_SEARCH_URL}?{urllib.parse.urlencode(params)}"
    try:
        r = requests.get(url, timeout=timeout)
    except requests.RequestException as e:
        return None, str(e)
    if r.status_code != 200:
        return None, f"HTTP {r.status_code}"
    text = r.text
    if "<error>" in text.lower() or "error code" in text.lower():
        return None, text[:500]
    return text, None


def collect_from_api(
    api_key: str,
    seeds: list[str],
    *,
    max_pages_per_seed: int,
    num_per_page: int,
    delay_sec: float,
) -> set[str]:
    collected: set[str] = set()
    for seed in seeds:
        seed = seed.strip()
        if not seed or seed.startswith("#"):
            continue
        for page in range(max_pages_per_seed):
            start = page * num_per_page + 1
            xml_text, err = krdict_search_page(
                api_key,
                seed,
                start=start,
                num=num_per_page,
            )
            if err:
                print(f"[경고] seed={seed!r} start={start}: {err}", file=sys.stderr)
                break
            assert xml_text is not None
            words = extract_words_from_krdict_xml(xml_text)
            if not words:
                break
            before = len(collected)
            for w in words:
                if is_two_syllable_word(w):
                    collected.add(w)
            print(
                f"  seed={seed!r} start={start} "
                f"(+{len(collected) - before} 2음절 누적, 원본항목 {len(words)})"
            )
            if delay_sec > 0:
                time.sleep(delay_sec)
    return collected


def read_seeds(path: Path) -> list[str]:
    lines = path.read_text(encoding="utf-8").splitlines()
    return [ln.strip() for ln in lines if ln.strip() and not ln.strip().startswith("#")]


def resolve_seed_paths(
    seeds_files: list[Path] | None,
    seeds_dir: Path | None,
    seeds_glob: str | None,
) -> list[Path]:
    """시드 파일 목록을 정해진 순서로 합칩니다."""
    paths: list[Path] = []
    if seeds_files:
        paths.extend(seeds_files)
    if seeds_dir is not None:
        if not seeds_dir.is_dir():
            raise FileNotFoundError(f"시드 디렉터리 없음: {seeds_dir}")
        for p in sorted(seeds_dir.glob("*.txt")):
            paths.append(p)
    if seeds_glob:
        for p in sorted(glob.glob(seeds_glob, recursive=True)):
            pp = Path(p)
            if pp.is_file():
                paths.append(pp.resolve())
    # 중복 제거(순서 유지)
    seen: set[Path] = set()
    unique: list[Path] = []
    for p in paths:
        rp = p.resolve()
        if rp not in seen:
            seen.add(rp)
            unique.append(rp)
    return unique


def load_all_seeds(paths: list[Path]) -> list[str]:
    out: list[str] = []
    for p in paths:
        if not p.is_file():
            raise FileNotFoundError(f"시드 파일 없음: {p}")
        out.extend(read_seeds(p))
    return out


def split_seed_file(
    input_path: Path,
    out_dir: Path,
    *,
    parts: int,
    prefix: str,
) -> list[Path]:
    """한 시드 파일을 여러 TXT로 나눕니다."""
    lines = read_seeds(input_path)
    if not lines:
        raise ValueError("시드 내용이 비어 있습니다.")
    out_dir.mkdir(parents=True, exist_ok=True)
    n = len(lines)
    chunk = (n + parts - 1) // parts
    written: list[Path] = []
    for i in range(parts):
        start = i * chunk
        if start >= n:
            break
        chunk_lines = lines[start : start + chunk]
        out_path = out_dir / f"{prefix}{i:02d}.txt"
        header = [
            f"# split from {input_path.name} (part {i + 1}/{parts}, lines {start + 1}-{start + len(chunk_lines)} / {n})",
            "",
        ]
        out_path.write_text(
            "\n".join(header) + "\n".join(chunk_lines) + "\n",
            encoding="utf-8",
        )
        written.append(out_path)
    return written


def merge_json_word_lists(paths: list[Path]) -> list[str]:
    s: set[str] = set()
    for p in paths:
        data = json.loads(p.read_text(encoding="utf-8"))
        if not isinstance(data, list):
            raise ValueError(f"JSON 배열이 아님: {p}")
        for x in data:
            if isinstance(x, str):
                s.add(x)
    return sorted(s)


def collect_from_file(path: Path, *, column: int | None, delimiter: str | None) -> set[str]:
    text = path.read_text(encoding="utf-8")
    words: set[str] = set()
    if path.suffix.lower() == ".csv" or delimiter:
        delim = delimiter or ","
        reader = csv.reader(text.splitlines(), delimiter=delim)
        for row in reader:
            if not row:
                continue
            idx = column if column is not None else 0
            if idx < len(row):
                words.add(row[idx].strip())
    else:
        for ln in text.splitlines():
            w = ln.strip()
            if w and not w.startswith("#"):
                words.add(w)
    return {w for w in words if is_two_syllable_word(w)}


def main() -> int:
    load_env()

    p = argparse.ArgumentParser(description="꼬들용 2음절 단어 수집/필터")
    sub = p.add_subparsers(dest="cmd", required=True)

    api_p = sub.add_parser("api", help="한국어기초사전 API로 수집 (KRDICT_API_KEY 필요)")
    api_p.add_argument(
        "--seeds",
        type=Path,
        action="append",
        default=None,
        metavar="PATH",
        help="시드 TXT (한 줄에 하나). 여러 번 지정 가능. 생략 시 scripts/seeds_default.txt",
    )
    api_p.add_argument(
        "--seeds-dir",
        type=Path,
        default=None,
        metavar="DIR",
        help="이 디렉터리 아래 *.txt 를 이름 순으로 모두 시드로 사용",
    )
    api_p.add_argument(
        "--seeds-glob",
        type=str,
        default=None,
        metavar="PATTERN",
        help='glob 패턴(예: "scripts/seeds/seeds_part_*.txt")으로 시드 파일 나열',
    )
    api_p.add_argument(
        "--merge-output",
        action="store_true",
        help="출력 JSON 이 이미 있으면 기존 단어와 합쳐서 저장",
    )
    api_p.add_argument("--max-pages", type=int, default=5, help="시드당 최대 페이지 (num 기준)")
    api_p.add_argument("--num", type=int, default=100, help="페이지당 결과 수 (API 허용 범위 내)")
    api_p.add_argument("--delay", type=float, default=0.25, help="요청 간 대기(초)")
    api_p.add_argument("-o", "--output", type=Path, default=ROOT / "data" / "allowed_words.json")

    split_p = sub.add_parser("split-seeds", help="큰 시드 TXT 를 여러 파일로 나눔")
    split_p.add_argument("input_path", type=Path, help="나눌 시드 파일")
    split_p.add_argument(
        "--out-dir",
        type=Path,
        default=SCRIPT_DIR / "seeds",
        help="분할 파일을 둘 디렉터리 (기본: scripts/seeds)",
    )
    split_p.add_argument(
        "--parts",
        type=int,
        required=True,
        help="몇 개 파일로 나눌지 (예: 10)",
    )
    split_p.add_argument(
        "--prefix",
        type=str,
        default="seeds_part_",
        help="파일 이름 접두사 (기본: seeds_part_ → seeds_part_00.txt …)",
    )

    merge_p = sub.add_parser("merge", help="여러 allowed_words JSON 을 하나로 합침")
    merge_p.add_argument(
        "json_paths",
        type=Path,
        nargs="+",
        help="병합할 JSON 파일들",
    )
    merge_p.add_argument(
        "-o",
        "--output",
        type=Path,
        default=ROOT / "data" / "allowed_words.json",
        help="저장 경로",
    )

    file_p = sub.add_parser("file", help="로컬 TXT/CSV에서 2음절만 추출")
    file_p.add_argument("input_path", type=Path, help="TXT(한 줄 한 단어) 또는 CSV")
    file_p.add_argument("--column", type=int, default=None, help="CSV 열 인덱스 (0부터)")
    file_p.add_argument("--delimiter", type=str, default=None, help="CSV 구분자 (기본: 쉼표)")
    file_p.add_argument("-o", "--output", type=Path, default=ROOT / "data" / "allowed_words.json")

    args = p.parse_args()

    if args.cmd == "split-seeds":
        if not args.input_path.is_file():
            print(f"파일 없음: {args.input_path}", file=sys.stderr)
            return 1
        try:
            out_files = split_seed_file(
                args.input_path,
                args.out_dir,
                parts=args.parts,
                prefix=args.prefix,
            )
        except (ValueError, OSError) as e:
            print(e, file=sys.stderr)
            return 1
        print(f"{len(out_files)}개 파일 생성:")
        for f in out_files:
            print(f"  {f}")
        return 0

    if args.cmd == "merge":
        merged: list[str] = []
        try:
            merged = merge_json_word_lists(args.json_paths)
        except (OSError, ValueError, json.JSONDecodeError) as e:
            print(e, file=sys.stderr)
            return 1
        args.output.parent.mkdir(parents=True, exist_ok=True)
        args.output.write_text(
            json.dumps(merged, ensure_ascii=False, indent=2) + "\n",
            encoding="utf-8",
        )
        print(f"병합 {len(merged)}개 → {args.output}")
        return 0

    if args.cmd == "file":
        if not args.input_path.is_file():
            print(f"파일 없음: {args.input_path}", file=sys.stderr)
            return 1
        collected = collect_from_file(
            args.input_path,
            column=args.column,
            delimiter=args.delimiter,
        )
        print(f"2음절 단어 {len(collected)}개 (파일 필터)")
    else:
        key = os.environ.get("KRDICT_API_KEY", "").strip()
        if not key:
            print(
                "KRDICT_API_KEY 가 비어 있습니다.\n"
                "  1) https://krdict.korean.go.kr/openApi/openApiInfo 에서 인증키 발급\n"
                "  2) scripts/.env 에 KRDICT_API_KEY=... 저장\n",
                file=sys.stderr,
            )
            return 1
        seed_files = resolve_seed_paths(
            args.seeds,
            args.seeds_dir,
            args.seeds_glob,
        )
        if not seed_files:
            if args.seeds is None and args.seeds_dir is None and args.seeds_glob is None:
                seed_files = [(SCRIPT_DIR / "seeds_default.txt").resolve()]
            else:
                print(
                    "시드 파일이 없습니다. --seeds / --seeds-dir / --seeds-glob 을 확인하세요.",
                    file=sys.stderr,
                )
                return 1
        try:
            seeds = load_all_seeds(seed_files)
        except FileNotFoundError as e:
            print(e, file=sys.stderr)
            return 1
        if not seeds:
            print("시드가 비어 있습니다.", file=sys.stderr)
            return 1
        print(
            f"시드 파일 {len(seed_files)}개, 시드 줄 수 {len(seeds)}",
            file=sys.stderr,
        )
        for sf in seed_files:
            print(f"  - {sf}", file=sys.stderr)
        collected = collect_from_api(
            key,
            seeds,
            max_pages_per_seed=args.max_pages,
            num_per_page=min(max(args.num, 10), 100),
            delay_sec=args.delay,
        )
        print(f"2음절 단어 {len(collected)}개 (API 수집)")

    args.output.parent.mkdir(parents=True, exist_ok=True)
    arr = sorted(collected)
    if args.cmd == "api" and getattr(args, "merge_output", False) and args.output.is_file():
        try:
            prev = json.loads(args.output.read_text(encoding="utf-8"))
            if isinstance(prev, list):
                arr = sorted(set(arr) | {x for x in prev if isinstance(x, str)})
                print(f"기존 파일과 병합 → 총 {len(arr)}개", file=sys.stderr)
        except (json.JSONDecodeError, OSError):
            print("[경고] 기존 출력 병합 실패, 이번 결과만 저장", file=sys.stderr)
    args.output.write_text(
        json.dumps(arr, ensure_ascii=False, indent=2) + "\n",
        encoding="utf-8",
    )
    print(f"저장: {args.output} ({len(arr)}개)")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
