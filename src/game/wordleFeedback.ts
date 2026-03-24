export type TileState = "correct" | "present" | "absent";

/** 워들 방식: 동일 자모 중복 시 정답 개수만큼만 녹/노랑 배정 */
export function scoreGuess(answer: string[], guess: string[]): TileState[] {
  const n = answer.length;
  const result: TileState[] = Array.from({ length: n }, () => "absent");
  const answerRemaining = new Map<string, number>();

  for (const ch of answer) {
    answerRemaining.set(ch, (answerRemaining.get(ch) ?? 0) + 1);
  }

  for (let i = 0; i < n; i++) {
    if (guess[i] === answer[i]) {
      result[i] = "correct";
      const k = guess[i]!;
      answerRemaining.set(k, (answerRemaining.get(k) ?? 0) - 1);
    }
  }

  for (let i = 0; i < n; i++) {
    if (result[i] === "correct") continue;
    const g = guess[i]!;
    const left = answerRemaining.get(g) ?? 0;
    if (left > 0) {
      result[i] = "present";
      answerRemaining.set(g, left - 1);
    }
  }

  return result;
}
