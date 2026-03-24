/** 호환 자모 (초성 인덱스 0–18) */
const CHO =
  "ㄱㄲㄴㄷㄸㄹㅁㅂㅃㅅㅆㅇㅈㅉㅊㅋㅌㅍㅎ".split("");

/** 중성 인덱스 0–20 */
const JUNG =
  "ㅏㅐㅑㅒㅓㅔㅕㅖㅗㅘㅙㅚㅛㅜㅝㅞㅟㅠㅡㅢㅣ".split("");

/** 종성 인덱스 1–27 (0은 받침 없음) */
const JONG =
  "ㄱㄲㄳㄴㄵㄶㄷㄹㄺㄻㄼㄽㄾㄿㅀㅁㅂㅄㅅㅆㅇㅈㅊㅋㅌㅍㅎ".split("");

export function isHangulSyllable(ch: string): boolean {
  if (ch.length !== 1) return false;
  const c = ch.codePointAt(0)!;
  return c >= 0xac00 && c <= 0xd7a3;
}

/** 한 음절 → [초성, 중성, 종성 또는 빈 문자열] */
export function decomposeSyllable(ch: string): [string, string, string] | null {
  if (!isHangulSyllable(ch)) return null;
  const code = ch.codePointAt(0)! - 0xac00;
  const jong = code % 28;
  const jung = ((code - jong) / 28) % 21;
  const cho = ((code - jong) / 28 - jung) / 21;
  const jongJamo = jong === 0 ? "" : JONG[jong - 1];
  return [CHO[cho], JUNG[jung], jongJamo];
}

/** 두 음절 단어 → 6자모 (각 음절 초·중·종). 받침 없으면 해당 칸은 빈 문자열 */
export function decomposeTwoSyllableWord(word: string): string[] | null {
  const chars = [...word].filter(isHangulSyllable);
  if (chars.length !== 2) return null;
  const a = decomposeSyllable(chars[0]!);
  const b = decomposeSyllable(chars[1]!);
  if (!a || !b) return null;
  return [...a, ...b];
}
