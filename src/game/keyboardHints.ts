import type { TileState } from "./wordleFeedback";

const ORDER: Record<TileState, number> = {
  correct: 3,
  present: 2,
  absent: 1,
};

/** 여러 줄 추측에서 자모별로 가장 좋은 피드백만 유지 (녹 > 노 > 회). 정답 시 녹으로 덮임 */
export function mergeKeyStates(
  rows: { guess: string[]; states: TileState[] }[],
): Map<string, TileState> {
  const m = new Map<string, TileState>();
  for (const { guess, states } of rows) {
    for (let i = 0; i < guess.length; i++) {
      const ch = guess[i]!;
      const s = states[i]!;
      const prev = m.get(ch);
      if (!prev || ORDER[s] > ORDER[prev]) {
        m.set(ch, s);
      }
    }
  }
  return m;
}
