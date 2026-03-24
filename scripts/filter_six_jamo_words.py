#!/usr/bin/env python3
"""
allowed_words.json 중 '게임 규칙으로 정확히 6자모'인 두 음절 단어만 골라 answer_words.json 으로 저장합니다.
로직은 src/game/jamoGameExpand.ts 와 동일해야 합니다.
"""

from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent

CHO = list("ㄱㄲㄴㄷㄸㄹㅁㅂㅃㅅㅆㅇㅈㅉㅊㅋㅌㅍㅎ")
JUNG = list("ㅏㅐㅑㅒㅓㅔㅕㅖㅗㅘㅙㅚㅛㅜㅝㅞㅟㅠㅡㅢㅣ")
JONG = list("ㄱㄲㄳㄴㄵㄶㄷㄹㄺㄻㄼㄽㄾㄿㅀㅁㅂㅄㅅㅆㅇㅈㅊㅋㅌㅍㅎ")

ALLOWED = set(
    "ㅂㅈㄷㄱㅅㅛㅕㅑㅁㄴㅇㄹㅎㅗㅓㅏㅣㅋㅌㅊㅍㅠㅜㅡ"
)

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
        return []
    return [cho]


def expand_jung(jung: str) -> list[str]:
    i = JUNG.index(jung)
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
    chars = [c for c in word if len(c) == 1 and "\uac00" <= c <= "\ud7a3"]
    if len(chars) != 2:
        return None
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


def main() -> int:
    p = argparse.ArgumentParser()
    p.add_argument(
        "-i",
        "--input",
        type=Path,
        default=ROOT / "data" / "allowed_words.json",
    )
    p.add_argument(
        "-o",
        "--output",
        type=Path,
        default=ROOT / "src" / "data" / "answer_words.json",
    )
    args = p.parse_args()
    if not args.input.is_file():
        print(f"없음: {args.input}", file=sys.stderr)
        return 1
    data = json.loads(args.input.read_text(encoding="utf-8"))
    if not isinstance(data, list):
        print("입력은 JSON 배열이어야 합니다.", file=sys.stderr)
        return 1
    out = sorted({w for w in data if isinstance(w, str) and is_six_jamo_word(w)})
    args.output.parent.mkdir(parents=True, exist_ok=True)
    args.output.write_text(
        json.dumps(out, ensure_ascii=False, indent=2) + "\n",
        encoding="utf-8",
    )
    print(f"입력 {len(data)}개 → 6자모 가능 {len(out)}개 → {args.output}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
