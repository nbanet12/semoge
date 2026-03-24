import answerWords from "../data/answer_words.json";
import { wordToGameJamoSequence } from "./jamoGameExpand";

/**
 * 예외: 자동 분해와 다른 정답 자모가 필요할 때만 등록
 * (일반적으로는 answer_words.json + wordToGameJamoSequence 로 충분)
 */
export const ANSWER_JAMO_BY_WORD: Record<string, readonly string[]> = {};

export const ANSWER_WORD_BANK: readonly string[] = answerWords as string[];

export function pickRandomAnswerWord(): string {
  if (ANSWER_WORD_BANK.length === 0) {
    throw new Error("정답 단어 풀이 비어 있습니다. src/data/answer_words.json 을 생성하세요.");
  }
  const i = Math.floor(Math.random() * ANSWER_WORD_BANK.length);
  return ANSWER_WORD_BANK[i]!;
}

export function jamoForWord(word: string): readonly string[] {
  const manual = ANSWER_JAMO_BY_WORD[word];
  if (manual) return manual;
  const seq = wordToGameJamoSequence(word);
  if (!seq || seq.length !== 6) {
    throw new Error(`6자모로 표현 불가: ${word}`);
  }
  return seq;
}

export const ROWS = 6;
export const COLS = 6;
