import { issueNewPlayerId } from "../game/playerProfile";

const KEY = "catchmind-voter-id";

/** localStorage에 고정 ID — 붐업/붐따는 닉네임과 무관하게 단말·브라우저 단위 1표 */
export function ensureCatchmindVoterId(): string {
  try {
    const existing = localStorage.getItem(KEY)?.trim();
    if (existing && existing.length >= 10) return existing;
    const id = issueNewPlayerId();
    localStorage.setItem(KEY, id);
    return id;
  } catch {
    return issueNewPlayerId();
  }
}
