import { ALLOWED_JAMO } from "./keyboard";

/** Unicode 한글 음절 분해용 (hangul.ts와 동일 인덱스) */
const CHO =
  "ㄱㄲㄴㄷㄸㄹㅁㅂㅃㅅㅆㅇㅈㅉㅊㅋㅌㅍㅎ".split("");
const JUNG =
  "ㅏㅐㅑㅒㅓㅔㅕㅖㅗㅘㅙㅚㅛㅜㅝㅞㅟㅠㅡㅢㅣ".split("");
const JONG =
  "ㄱㄲㄳㄴㄵㄶㄷㄹㄺㄻㄼㄽㄾㄿㅀㅁㅂㅄㅅㅆㅇㅈㅊㅋㅌㅍㅎ".split("");

function isHangulSyllable(ch: string): boolean {
  if (ch.length !== 1) return false;
  const c = ch.codePointAt(0)!;
  return c >= 0xac00 && c <= 0xd7a3;
}

function decomposeSyllable(ch: string): [string, string, string] | null {
  if (!isHangulSyllable(ch)) return null;
  const code = ch.codePointAt(0)! - 0xac00;
  const jong = code % 28;
  const jung = ((code - jong) / 28) % 21;
  const cho = ((code - jong) / 28 - jung) / 21;
  const jongJamo = jong === 0 ? "" : JONG[jong - 1];
  return [CHO[cho]!, JUNG[jung]!, jongJamo];
}

/** 초성 → 게임 키 입력 시퀀스 (된소리는 2타, 선행 ㅇ은 0타) */
function expandChoseong(cho: string): string[] {
  switch (cho) {
    case "ㄲ":
      return ["ㄱ", "ㄱ"];
    case "ㄸ":
      return ["ㄷ", "ㄷ"];
    case "ㅃ":
      return ["ㅂ", "ㅂ"];
    case "ㅉ":
      return ["ㅈ", "ㅈ"];
    case "ㅆ":
      return ["ㅅ", "ㅅ"];
    case "ㅇ":
      return [];
    default:
      return [cho];
  }
}

/** 중성(표준 21개 중 하나) → 키보드에 있는 단일 자모들의 나열 */
function expandJungseong(jung: string): string[] {
  const i = JUNG.indexOf(jung);
  if (i < 0) return [];
  const table: readonly (readonly string[])[] = [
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
  ];
  return [...table[i]!];
}

/** 종성(겹받침은 자모 분해) */
function expandJongseong(jong: string): string[] {
  if (!jong) return [];
  switch (jong) {
    case "ㄲ":
      return ["ㄱ", "ㄱ"];
    case "ㄳ":
      return ["ㄱ", "ㅅ"];
    case "ㄵ":
      return ["ㄴ", "ㅈ"];
    case "ㄶ":
      return ["ㄴ", "ㅎ"];
    case "ㄺ":
      return ["ㄹ", "ㄱ"];
    case "ㄻ":
      return ["ㄹ", "ㅁ"];
    case "ㄼ":
      return ["ㄹ", "ㅂ"];
    case "ㄽ":
      return ["ㄹ", "ㅅ"];
    case "ㄾ":
      return ["ㄹ", "ㅌ"];
    case "ㄿ":
      return ["ㄹ", "ㅍ"];
    case "ㅀ":
      return ["ㄹ", "ㅎ"];
    case "ㅄ":
      return ["ㅂ", "ㅅ"];
    case "ㅆ":
      return ["ㅅ", "ㅅ"];
    default:
      return [jong];
  }
}

function allAllowed(seq: readonly string[]): boolean {
  return seq.every((j) => ALLOWED_JAMO.has(j));
}

/** 두 음절 단어를 게임 규칙으로 펼친 자모 배열. 불가면 null */
export function wordToGameJamoSequence(word: string): string[] | null {
  const chars = [...word].filter(isHangulSyllable);
  if (chars.length !== 2) return null;
  const out: string[] = [];
  for (const ch of chars) {
    const d = decomposeSyllable(ch);
    if (!d) return null;
    const [cho, jung, jong] = d;
    out.push(
      ...expandChoseong(cho),
      ...expandJungseong(jung),
      ...expandJongseong(jong),
    );
  }
  if (!allAllowed(out)) return null;
  return out;
}

/** 정답/입력 가능: 정확히 6자모로 표현되는 두 음절 단어 */
export function isSixJamoWord(word: string): boolean {
  const seq = wordToGameJamoSequence(word);
  return seq !== null && seq.length === 6;
}
