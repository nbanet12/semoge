import answerWords from "../data/answer_words.json";
import { wordToGameJamoSequence } from "./jamoGameExpand";

/** 목록에 있는 단어들의 6자모 시퀀스(문자열 연결) 집합 */
function buildValidJamoKeys(): Set<string> {
  const keys = new Set<string>();
  for (const w of answerWords as string[]) {
    const seq = wordToGameJamoSequence(w);
    if (seq && seq.length === 6) {
      keys.add(seq.join(""));
    }
  }
  return keys;
}

export const VALID_GUESS_JAMO_KEYS = buildValidJamoKeys();

export function isAllowedGuessJamo(guess: readonly string[]): boolean {
  if (guess.length !== 6) return false;
  return VALID_GUESS_JAMO_KEYS.has(guess.join(""));
}
