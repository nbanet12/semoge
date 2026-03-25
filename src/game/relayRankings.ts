/**
 * 순위는 `public/relay-rankings.json` 한 파일로 관리합니다 (localStorage 미사용).
 *
 * - 개발(`npm run dev`) / 프리뷰(`vite preview`): Vite 플러그인이
 *   GET·POST `[base]/api/relay-rankings` 로 파일을 읽고 씁니다.
 * - 프로덕션: `npm run build` 후 `npm start`로 `server.mjs`를 실행하면 동일 API가 동작합니다.
 */
import {
  normalizeRankingList,
  type RawRankingEntry,
} from "./rankingNormalize";

function getRankingsApiUrl(): string {
  const custom = import.meta.env.VITE_RELAY_RANKINGS_API as string | undefined;
  if (custom?.trim()) return custom.trim();
  return `${import.meta.env.BASE_URL}api/relay-rankings`;
}

function getStaticRankingsUrl(): string {
  return `${import.meta.env.BASE_URL}relay-rankings.json`;
}

export type RankingEntry = RawRankingEntry;

function normalizeRankings(raw: unknown): RankingEntry[] {
  return normalizeRankingList(raw);
}

async function fetchRankingsFromStatic(): Promise<RankingEntry[]> {
  try {
    const res = await fetch(getStaticRankingsUrl(), { cache: "no-store" });
    if (!res.ok) return [];
    return normalizeRankings(await res.json());
  } catch {
    return [];
  }
}

export async function fetchRankings(): Promise<RankingEntry[]> {
  try {
    const res = await fetch(getRankingsApiUrl(), { cache: "no-store" });
    if (!res.ok) throw new Error("api unavailable");
    return normalizeRankings(await res.json());
  } catch {
    return fetchRankingsFromStatic();
  }
}

/**
 * 릴레이 한 판 클리어할 때마다 호출. 같은 id면 서버에서 streak를 갱신(병합)합니다.
 */
export async function submitRelayProgress(
  streak: number,
  name: string,
  playerId: string,
): Promise<RankingEntry[]> {
  const trimmed = name.trim();
  const displayName = trimmed.length > 0 ? trimmed.slice(0, 16) : "익명";

  const entry = {
    streak,
    at: new Date().toISOString(),
    name: displayName,
    id: playerId,
  };

  try {
    const res = await fetch(getRankingsApiUrl(), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(entry),
    });
    if (!res.ok) throw new Error("submit failed");
    return normalizeRankings(await res.json());
  } catch {
    return fetchRankings();
  }
}
