import { ANSWER_WORD_BANK, COLS, ROWS } from "./constants";
import type { TileState } from "./wordleFeedback";

export const RELAY_SESSION_KEY = "kkodle-relay-session-v1";

export type RelaySessionV1 = {
  v: 1;
  answerWord: string;
  relayRound: number;
  committed: { guess: string[]; states: TileState[] }[];
  draft: string[];
  message: string;
  ended: "win" | "lose" | null;
  winModalOpen: boolean;
  loseModalOpen: boolean;
  rankModalOpen: boolean;
  rankRegisterOpen: boolean;
  rankRegisterStreak: number;
  rankRegisterName: string;
};

function isTileState(x: unknown): x is TileState {
  return x === "correct" || x === "present" || x === "absent";
}

export function loadRelaySession(): RelaySessionV1 | null {
  try {
    const raw = localStorage.getItem(RELAY_SESSION_KEY);
    if (!raw) return null;
    const p = JSON.parse(raw) as unknown;
    if (!p || typeof p !== "object" || (p as { v: unknown }).v !== 1) {
      return null;
    }
    const s = p as Partial<RelaySessionV1>;
    if (
      typeof s.answerWord !== "string" ||
      s.answerWord.length !== 2 ||
      !ANSWER_WORD_BANK.includes(s.answerWord)
    ) {
      return null;
    }
    if (typeof s.relayRound !== "number" || !Number.isFinite(s.relayRound) || s.relayRound < 1) {
      return null;
    }
    if (!Array.isArray(s.committed) || s.committed.length > ROWS) return null;
    for (const row of s.committed) {
      if (!row || typeof row !== "object") return null;
      if (!Array.isArray(row.guess) || row.guess.length !== COLS) return null;
      if (!Array.isArray(row.states) || row.states.length !== COLS) return null;
      if (!row.states.every(isTileState)) return null;
    }
    if (!Array.isArray(s.draft) || s.draft.length > COLS) return null;
    if (typeof s.message !== "string") return null;
    if (s.ended !== null && s.ended !== "win" && s.ended !== "lose") {
      return null;
    }
    if (typeof s.winModalOpen !== "boolean") return null;
    if (typeof s.loseModalOpen !== "boolean") return null;
    if (typeof s.rankModalOpen !== "boolean") return null;
    if (typeof s.rankRegisterOpen !== "boolean") return null;
    if (typeof s.rankRegisterStreak !== "number" || !Number.isFinite(s.rankRegisterStreak)) {
      return null;
    }
    if (typeof s.rankRegisterName !== "string") return null;

    return {
      v: 1,
      answerWord: s.answerWord,
      relayRound: s.relayRound,
      committed: s.committed as RelaySessionV1["committed"],
      draft: s.draft as string[],
      message: s.message,
      ended: s.ended,
      winModalOpen: s.winModalOpen,
      loseModalOpen: s.loseModalOpen,
      rankModalOpen: s.rankModalOpen,
      rankRegisterOpen: s.rankRegisterOpen,
      rankRegisterStreak: s.rankRegisterStreak,
      rankRegisterName: s.rankRegisterName,
    };
  } catch {
    return null;
  }
}

export function saveRelaySession(session: RelaySessionV1): void {
  try {
    localStorage.setItem(RELAY_SESSION_KEY, JSON.stringify(session));
  } catch {
    /* 용량 등 */
  }
}

export function clearRelaySession(): void {
  try {
    localStorage.removeItem(RELAY_SESSION_KEY);
  } catch {
    /* ignore */
  }
}
