/** 랭킹 식별·표시명 (릴레이 세션 JSON과 분리) */

export const PLAYER_ID_KEY = "kkodle-player-id";
export const PLAYER_NAME_KEY = "kkodle-player-display-name";

export function loadPlayerId(): string | null {
  try {
    const v = localStorage.getItem(PLAYER_ID_KEY);
    return v && v.trim().length > 0 ? v.trim() : null;
  } catch {
    return null;
  }
}

export function loadStoredDisplayName(): string {
  try {
    return localStorage.getItem(PLAYER_NAME_KEY) ?? "";
  } catch {
    return "";
  }
}

export function savePlayerProfile(playerId: string, displayName: string): void {
  const name = displayName.trim().slice(0, 16);
  try {
    localStorage.setItem(PLAYER_ID_KEY, playerId);
    localStorage.setItem(PLAYER_NAME_KEY, name);
  } catch {
    /* quota */
  }
}

/** RFC 4122 v4 형태 (비보안 HTTP·구형 모바일에서 randomUUID 불가할 때 대비) */
function randomUuidV4Fallback(): string {
  return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (ch) => {
    const n = (Math.random() * 16) | 0;
    return (ch === "x" ? n : (n & 0x3) | 0x8).toString(16);
  });
}

/**
 * `crypto.randomUUID()`는 보안 컨텍스트(HTTPS·localhost)에서만 보장됩니다.
 * 모바일에서 `npm run dev -- --host` 로 192.168.x.x 접속 시 실패할 수 있어 폴백을 둡니다.
 */
export function issueNewPlayerId(): string {
  try {
    const c = globalThis.crypto;
    if (c && typeof c.randomUUID === "function") {
      return c.randomUUID();
    }
  } catch {
    /* SecurityError 등 */
  }
  return randomUuidV4Fallback();
}
