#!/usr/bin/env python3
"""
allowed_words.json → answer_words.json

게임 로직은 src/game/jamoGameExpand.ts (wordToGameJamoSequence / isSixJamoWord) 와 동일해야 합니다.

정답 후보 조건:
  - NFC 정규화 후, 완성형 한글 음절 정확히 2개 (정규식으로 선별)
  - 위 음절을 초·중·종을 키보드 규칙으로 펼쳤을 때 자모 개수가 정확히 6개
  - 펼친 자모가 모두 src/game/keyboard.ts 의 ALLOWED_JAMO 에 속함

초성 ㅇ은 키보드 ㅇ 한 번(1타). 예: "연장" → ㅇ·ㅕ·ㄴ·ㅈ·ㅏ·ㅇ = 6타.
"""

from __future__ import annotations

import argparse
import json
import re
import sys
import unicodedata
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent

# 완성형 한글 음절(U+AC00–U+D7A3)만, 정확히 2글자. 공백·숫자·영문·자모 단독 등 제외
RE_EXACT_TWO_SYLLABLES = re.compile(r"^[\uAC00-\uD7A3]{2}$")

CHO = list("ㄱㄲㄴㄷㄸㄹㅁㅂㅃㅅㅆㅇㅈㅉㅊㅋㅌㅍㅎ")
JUNG = list("ㅏㅐㅑㅒㅓㅔㅕㅖㅗㅘㅙㅚㅛㅜㅝㅞㅟㅠㅡㅢㅣ")
JONG = list("ㄱㄲㄳㄴㄵㄶㄷㄹㄺㄻㄼㄽㄾㄿㅀㅁㅂㅄㅅㅆㅇㅈㅊㅋㅌㅍㅎ")

# src/game/keyboard.ts KEYBOARD_ORDER 와 동일
ALLOWED = set(
    "ㅂㅈㄷㄱㅅㅛㅕㅑㅁㄴㅇㄹㅎㅗㅓㅏㅣㅋㅌㅊㅍㅠㅜㅡ"
)
assert len(ALLOWED) == 24

JUNG_EXPAND: list[list[str]] = [
    ["ㅏ"],
    ["ㅏ", "ㅣ"],
    ["ㅑ"],
    ["ㅑ", "ㅣ"],
    ["ㅓ"],
    ["ㅓ", "ㅣ"],
    ["ㅕ"],
    ["ㅕ", "ㅣ"],
    ["ㅗ"],
    ["ㅗ", "ㅏ"],
    ["ㅗ", "ㅏ", "ㅣ"],
    ["ㅗ", "ㅣ"],
    ["ㅛ"],
    ["ㅜ"],
    ["ㅜ", "ㅓ"],
    ["ㅜ", "ㅓ", "ㅣ"],
    ["ㅜ", "ㅣ"],
    ["ㅠ"],
    ["ㅡ"],
    ["ㅡ", "ㅣ"],
    ["ㅣ"],
]


def decompose_syllable(ch: str) -> tuple[str, str, str] | None:
    c = ord(ch) - 0xAC00
    if c < 0 or c > 11171:
        return None
    jong = c % 28
    jung = (c - jong) // 28 % 21
    cho = ((c - jong) // 28 - jung) // 21
    jj = "" if jong == 0 else JONG[jong - 1]
    return (CHO[cho], JUNG[jung], jj)


def expand_cho(cho: str) -> list[str]:
    if cho == "ㄲ":
        return ["ㄱ", "ㄱ"]
    if cho == "ㄸ":
        return ["ㄷ", "ㄷ"]
    if cho == "ㅃ":
        return ["ㅂ", "ㅂ"]
    if cho == "ㅉ":
        return ["ㅈ", "ㅈ"]
    if cho == "ㅆ":
        return ["ㅅ", "ㅅ"]
    if cho == "ㅇ":
        return ["ㅇ"]
    return [cho]


def expand_jung(jung: str) -> list[str]:
    try:
        i = JUNG.index(jung)
    except ValueError:
        return []
    return list(JUNG_EXPAND[i])


def expand_jong(jong: str) -> list[str]:
    if not jong:
        return []
    m = {
        "ㄲ": ["ㄱ", "ㄱ"],
        "ㄳ": ["ㄱ", "ㅅ"],
        "ㄵ": ["ㄴ", "ㅈ"],
        "ㄶ": ["ㄴ", "ㅎ"],
        "ㄺ": ["ㄹ", "ㄱ"],
        "ㄻ": ["ㄹ", "ㅁ"],
        "ㄼ": ["ㄹ", "ㅂ"],
        "ㄽ": ["ㄹ", "ㅅ"],
        "ㄾ": ["ㄹ", "ㅌ"],
        "ㄿ": ["ㄹ", "ㅍ"],
        "ㅀ": ["ㄹ", "ㅎ"],
        "ㅄ": ["ㅂ", "ㅅ"],
        "ㅆ": ["ㅅ", "ㅅ"],
    }
    return m.get(jong, [jong])


def word_to_game_jamo(word: str) -> list[str] | None:
    """jamoGameExpand.wordToGameJamoSequence 와 동일."""
    if not RE_EXACT_TWO_SYLLABLES.fullmatch(word):
        return None
    chars = list(word)
    out: list[str] = []
    for ch in chars:
        d = decompose_syllable(ch)
        if not d:
            return None
        cho, jung, jong = d
        out.extend(expand_cho(cho))
        out.extend(expand_jung(jung))
        out.extend(expand_jong(jong))
    if not all(j in ALLOWED for j in out):
        return None
    return out


def is_six_jamo_word(word: str) -> bool:
    seq = word_to_game_jamo(word)
    return seq is not None and len(seq) == 6


def normalize_entry(raw: str) -> str | None:
    s = unicodedata.normalize("NFC", raw.strip())
    if not s or not RE_EXACT_TWO_SYLLABLES.fullmatch(s):
        return None
    return s


def main() -> int:
    p = argparse.ArgumentParser(
        description="allowed_words.json 에서 6자모 두 음절 단어만 골라 answer_words.json 생성",
    )
    p.add_argument(
        "-i",
        "--input",
        type=Path,
        default=ROOT / "data" / "allowed_words.json",
        help="허용 단어 JSON 배열",
    )
    p.add_argument(
        "-o",
        "--output",
        type=Path,
        default=ROOT / "src" / "data" / "answer_words.json",
        help="정답 단어 JSON 배열",
    )
    args = p.parse_args()
    if not args.input.is_file():
        print(f"없음: {args.input}", file=sys.stderr)
        return 1
    data = json.loads(args.input.read_text(encoding="utf-8"))
    if not isinstance(data, list):
        print("입력은 JSON 배열이어야 합니다.", file=sys.stderr)
        return 1
    out: set[str] = set()
    for w in data:
        if not isinstance(w, str):
            continue
        key = normalize_entry(w)
        if key is None:
            continue
        if is_six_jamo_word(key):
            out.add(key)
    sorted_out = sorted(out)
    args.output.parent.mkdir(parents=True, exist_ok=True)
    args.output.write_text(
        json.dumps(sorted_out, ensure_ascii=False, indent=2) + "\n",
        encoding="utf-8",
    )
    print(f"입력 {len(data)}개 → 6자모 가능 {len(sorted_out)}개 → {args.output}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
