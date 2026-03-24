/**
 * 순위는 `public/relay-rankings.json` 한 파일로 관리합니다 (localStorage 미사용).
 *
 * - 개발(`npm run dev`) / 프리뷰(`vite preview`): Vite 플러그인이
 *   GET·POST `[base]/api/relay-rankings` 로 파일을 읽고 씁니다.
 * - 프로덕션: `npm run build` 후 `npm start`로 `server.mjs`를 실행하면 동일 API가 동작합니다.
 * - 정적 호스팅만 쓰는 경우(GitHub Pages 등): API가 없으면 GET은 `relay-rankings.json` 정적 파일만 읽고,
 *   등록(POST)은 동작하지 않습니다. 전역 공유 API URL이 있으면 `VITE_RELAY_RANKINGS_API`로 지정하세요.
 */
function getRankingsApiUrl(): string {
  const custom = import.meta.env.VITE_RELAY_RANKINGS_API as string | undefined;
  if (custom?.trim()) return custom.trim();
  return `${import.meta.env.BASE_URL}api/relay-rankings`;
}

function getStaticRankingsUrl(): string {
  return `${import.meta.env.BASE_URL}relay-rankings.json`;
}

export type RankingEntry = {
  streak: number;
  at: string;
  name?: string;
};

function isRankingEntry(x: unknown): x is RankingEntry {
  return (
    x !== null &&
    typeof x === "object" &&
    typeof (x as RankingEntry).streak === "number" &&
    typeof (x as RankingEntry).at === "string" &&
    ((x as RankingEntry).name === undefined ||
      typeof (x as RankingEntry).name === "string")
  );
}

function normalizeRankings(raw: unknown): RankingEntry[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter(isRankingEntry)
    .sort((a, b) => {
      if (b.streak !== a.streak) return b.streak - a.streak;
      return new Date(b.at).getTime() - new Date(a.at).getTime();
    })
    .slice(0, 10);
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
 * 이번 기록이 상위 10위 안에 들 수 있는지 판별합니다.
 * 동점이면 더 최근 기록(at)이 앞순위로 간주합니다.
 */
export function qualifiesForTop10(
  streak: number,
  rankings: RankingEntry[],
): boolean {
  if (streak < 1) return false;
  const candidate: RankingEntry = {
    streak,
    at: new Date().toISOString(),
  };
  const merged = [...rankings, candidate];
  merged.sort((a, b) => {
    if (b.streak !== a.streak) return b.streak - a.streak;
    return new Date(b.at).getTime() - new Date(a.at).getTime();
  });
  const top10 = merged.slice(0, 10);
  return top10.includes(candidate);
}

/** 이름을 포함해 순위를 제출한 뒤 최신 목록을 반환합니다. */
export async function submitRanking(
  streak: number,
  name: string,
): Promise<RankingEntry[]> {
  const trimmed = name.trim();
  const displayName = trimmed.length > 0 ? trimmed.slice(0, 16) : "익명";

  const entry = {
    streak,
    at: new Date().toISOString(),
    name: displayName,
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
