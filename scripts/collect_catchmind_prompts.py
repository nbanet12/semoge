#!/usr/bin/env python3
"""
캐치마인드 제시어 후보 수집·필터 (완성형 한글 2~6음절).

꼬들(6자모 2음절) answer_words.json 과 섞이지 않음:
  - 결과는 항상 src/data/catchmind_prompts.json 만 덮어씀.
  - 기본 입력은 src/data/catchmind_prompts.in.json (캐치마인드 전용).

- from-json: 캐치마인드 전용 JSON 배열(기본: catchmind_prompts.in.json)에서 추출
- file: TXT(한 줄 한 단어) / CSV — scripts/catchmind_prompts_source.txt 등
- api: 한국어기초사전 API (KRDICT_API_KEY). 결과만 catchmind_prompts.json
- gen-seeds: API 검색용 시드 TXT 생성 (가~하 14개보다 넓게: 기본 399=받침 없는 전부)

글자 수: NFC 정규화 후 [가-힣] 만, 길이 2~6.
  - 「…다」로 끝나는 표제어(하다·되다·가다 등 활용형 포함)는 제외 — 명사 위주 제시어.
"""

from __future__ import annotations

import argparse
import csv
import json
import os
import re
import sys
import time
import unicodedata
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

MIN_SYLL = 2
MAX_SYLL = 6
# 완성형 한글 음절만 (자모 단독·영문 등 제외)
RE_CATCHMIND_PROMPT = re.compile(rf"^[\uAC00-\uD7A3]{{{MIN_SYLL},{MAX_SYLL}}}$")


def load_env() -> None:
    env_path = SCRIPT_DIR / ".env"
    if load_dotenv and env_path.is_file():
        load_dotenv(env_path)


def normalize_nfkc(s: str) -> str:
    return unicodedata.normalize("NFC", s.strip())


def is_catchmind_prompt(s: str) -> bool:
    if not s or s.startswith("#"):
        return False
    t = normalize_nfkc(s)
    if not RE_CATCHMIND_PROMPT.fullmatch(t):
        return False
    if t.endswith("다"):
        return False
    return True


def extract_words_from_krdict_xml(xml_text: str) -> set[str]:
    out: set[str] = set()
    for m in re.finditer(
        r"<word>(?:<!\[CDATA\[)?([^<\]]+)(?:\]\]>)?</word>",
        xml_text,
        re.IGNORECASE,
    ):
        w = m.group(1).strip()
        if w:
            out.add(w)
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


def read_seeds(path: Path) -> list[str]:
    lines = path.read_text(encoding="utf-8").splitlines()
    return [ln.strip() for ln in lines if ln.strip() and not ln.strip().startswith("#")]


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
                if is_catchmind_prompt(w):
                    collected.add(normalize_nfkc(w))
            print(
                f"  seed={seed!r} start={start} "
                f"(+{len(collected) - before} 누적 2~6음절, 원본 {len(words)})"
            )
            if delay_sec > 0:
                time.sleep(delay_sec)
    return collected


def collect_from_json(path: Path) -> set[str]:
    data = json.loads(path.read_text(encoding="utf-8"))
    if not isinstance(data, list):
        raise ValueError("JSON 루트는 배열이어야 합니다.")
    out: set[str] = set()
    for x in data:
        if not isinstance(x, str):
            continue
        if is_catchmind_prompt(x):
            out.add(normalize_nfkc(x))
    return out


def collect_from_file(path: Path, *, column: int | None, delimiter: str | None) -> set[str]:
    text = path.read_text(encoding="utf-8")
    raw: set[str] = set()
    if path.suffix.lower() == ".csv" or delimiter:
        delim = delimiter or ","
        reader = csv.reader(text.splitlines(), delimiter=delim)
        for row in reader:
            if not row:
                continue
            idx = column if column is not None else 0
            if idx < len(row):
                raw.add(row[idx].strip())
    else:
        for ln in text.splitlines():
            w = ln.strip()
            if not w or w.startswith("#"):
                continue
            raw.add(w)
    return {normalize_nfkc(w) for w in raw if is_catchmind_prompt(w)}


def write_output(path: Path, words: list[str]) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(
        json.dumps(words, ensure_ascii=False, indent=2) + "\n",
        encoding="utf-8",
    )


def hangul_seeds_no_jongseong() -> list[str]:
    """초성×중성만(받침 없음) → 19×21 = 399글자. KRDICT `q` 시드로 넓은 커버리지."""
    return [chr(0xAC00 + (cho * 21 + jung) * 28) for cho in range(19) for jung in range(21)]


def hangul_seeds_all_syllables() -> list[str]:
    """완성형 한글 전체 U+AC00–U+D7A3 (11,172개). 호출 수·일일 한도 주의."""
    return [chr(c) for c in range(0xAC00, 0xD7A3 + 1)]


def hangul_seeds_stride(step: int) -> list[str]:
    """전체 음절을 step 간격으로 샘플 (예: step=6 → 약 1,862개)."""
    if step < 1:
        raise ValueError("stride/step 은 1 이상")
    return [chr(c) for c in range(0xAC00, 0xD7A3 + 1, step)]


def main() -> int:
    load_env()
    p = argparse.ArgumentParser(
        description=f"캐치마인드 제시어 수집 (한글 {MIN_SYLL}~{MAX_SYLL}음절)"
    )
    sub = p.add_subparsers(dest="cmd", required=True)

    j = sub.add_parser("from-json", help="JSON 배열에서 필터")
    j.add_argument(
        "input_path",
        type=Path,
        nargs="?",
        default=ROOT / "src" / "data" / "catchmind_prompts.in.json",
        help="입력 JSON 배열 (기본: src/data/catchmind_prompts.in.json, 꼬들 데이터와 별도)",
    )
    j.add_argument(
        "-o",
        "--output",
        type=Path,
        default=ROOT / "src" / "data" / "catchmind_prompts.json",
        help="출력 경로",
    )

    f = sub.add_parser("file", help="TXT/CSV에서 필터")
    f.add_argument("input_path", type=Path)
    f.add_argument("--column", type=int, default=None)
    f.add_argument("--delimiter", type=str, default=None)
    f.add_argument("-o", "--output", type=Path, default=ROOT / "src" / "data" / "catchmind_prompts.json")

    a = sub.add_parser("api", help="한국어기초사전 API (KRDICT_API_KEY)")
    a.add_argument("--seeds", type=Path, action="append", default=None, metavar="PATH")
    a.add_argument("--max-pages", type=int, default=5)
    a.add_argument("--num", type=int, default=100)
    a.add_argument("--delay", type=float, default=0.25)
    a.add_argument("--merge-output", action="store_true")
    a.add_argument("-o", "--output", type=Path, default=ROOT / "src" / "data" / "catchmind_prompts.json")

    g = sub.add_parser(
        "gen-seeds",
        help="KRDICT 검색 시드 TXT 생성 (scripts/catchmind_api_seeds.txt)",
    )
    g.add_argument(
        "--mode",
        choices=["no-jong", "all", "stride"],
        default="no-jong",
        help="no-jong=받침 없는 399자(권장), all=전체 11,172자, stride=샘플",
    )
    g.add_argument(
        "--stride",
        type=int,
        default=6,
        help="mode=stride 일 때 유니코드 간격 (기본 6, 약 1,862개 시드)",
    )
    g.add_argument(
        "-o",
        "--output",
        type=Path,
        default=SCRIPT_DIR / "catchmind_api_seeds.txt",
        metavar="PATH",
    )

    args = p.parse_args()

    if args.cmd == "gen-seeds":
        try:
            if args.mode == "no-jong":
                seeds = hangul_seeds_no_jongseong()
            elif args.mode == "all":
                seeds = hangul_seeds_all_syllables()
            else:
                seeds = hangul_seeds_stride(args.stride)
        except ValueError as e:
            print(e, file=sys.stderr)
            return 1
        header = "\n".join(
            [
                "# KRDICT API 검색 시드 (캐치마인드 전용, 꼬들 seeds 와 별도)",
                f"# 생성: python3 scripts/collect_catchmind_prompts.py gen-seeds --mode {args.mode}"
                + (f" --stride {args.stride}" if args.mode == "stride" else ""),
                f"# 시드 개수: {len(seeds)} (일일 API 한도·요청 간격을 확인하세요)",
                "",
            ]
        )
        args.output.parent.mkdir(parents=True, exist_ok=True)
        args.output.write_text(header + "\n".join(seeds) + "\n", encoding="utf-8")
        print(f"시드 {len(seeds)}개 저장 → {args.output}", file=sys.stderr)
        return 0

    if args.cmd == "from-json":
        if not args.input_path.is_file():
            print(f"파일 없음: {args.input_path}", file=sys.stderr)
            return 1
        try:
            collected = collect_from_json(args.input_path)
        except (OSError, ValueError, json.JSONDecodeError) as e:
            print(e, file=sys.stderr)
            return 1
        print(f"from-json: {len(collected)}개", file=sys.stderr)
    elif args.cmd == "file":
        if not args.input_path.is_file():
            print(f"파일 없음: {args.input_path}", file=sys.stderr)
            return 1
        try:
            collected = collect_from_file(
                args.input_path,
                column=args.column,
                delimiter=args.delimiter,
            )
        except OSError as e:
            print(e, file=sys.stderr)
            return 1
        print(f"file: {len(collected)}개", file=sys.stderr)
    elif args.cmd == "api":
        key = os.environ.get("KRDICT_API_KEY", "").strip()
        if not key:
            print(
                "KRDICT_API_KEY 가 필요합니다. scripts/.env 에 저장하세요.\n"
                "  https://krdict.korean.go.kr/openApi/openApiInfo",
                file=sys.stderr,
            )
            return 1
        seed_file = SCRIPT_DIR / "catchmind_api_seeds.txt"
        if not seed_file.is_file():
            print(
                f"시드 없음: {seed_file}\n"
                "  (꼬들용 seeds_default.txt 는 사용하지 않습니다.)",
                file=sys.stderr,
            )
            return 1
        seeds = read_seeds(seed_file)
        if args.seeds:
            for sp in args.seeds:
                if sp.is_file():
                    seeds.extend(read_seeds(sp))
        collected = collect_from_api(
            key,
            seeds,
            max_pages_per_seed=args.max_pages,
            num_per_page=min(max(args.num, 10), 100),
            delay_sec=args.delay,
        )
        print(f"api: {len(collected)}개", file=sys.stderr)
        if args.merge_output and args.output.is_file():
            try:
                prev = json.loads(args.output.read_text(encoding="utf-8"))
                if isinstance(prev, list):
                    collected |= {normalize_nfkc(x) for x in prev if isinstance(x, str) and is_catchmind_prompt(x)}
                    print(f"기존 출력 병합 → 총 {len(collected)}개", file=sys.stderr)
            except (json.JSONDecodeError, OSError):
                print("[경고] 병합 실패", file=sys.stderr)
    else:
        print(f"알 수 없는 명령: {args.cmd}", file=sys.stderr)
        return 1

    arr = sorted(collected)
    write_output(args.output, arr)
    print(f"저장: {args.output} ({len(arr)}개)")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
