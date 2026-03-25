/**
 * 서버(server.mjs) / Vite 플러그인과 동일: id가 있는 행은 id당 하나(최고 streak 유지).
 * id 없는 구 기록은 그대로 유지.
 */
export type RawRankingEntry = {
  streak: number;
  at: string;
  name?: string;
  id?: string;
};

export function isRawRankingEntry(x: unknown): x is RawRankingEntry {
  return (
    x !== null &&
    typeof x === "object" &&
    typeof (x as RawRankingEntry).streak === "number" &&
    typeof (x as RawRankingEntry).at === "string" &&
    ((x as RawRankingEntry).name === undefined ||
      typeof (x as RawRankingEntry).name === "string") &&
    ((x as RawRankingEntry).id === undefined ||
      typeof (x as RawRankingEntry).id === "string")
  );
}

export function normalizeRankingList(raw: unknown): RawRankingEntry[] {
  if (!Array.isArray(raw)) return [];
  const list = raw.filter(isRawRankingEntry);
  const byId = new Map<string, RawRankingEntry>();
  const legacy: RawRankingEntry[] = [];

  for (const e of list) {
    const id = typeof e.id === "string" ? e.id.trim() : "";
    if (id.length > 0) {
      const prev = byId.get(id);
      if (
        !prev ||
        e.streak > prev.streak ||
        (e.streak === prev.streak &&
          new Date(e.at).getTime() > new Date(prev.at).getTime())
      ) {
        byId.set(id, e);
      }
    } else {
      legacy.push(e);
    }
  }

  const merged = [...legacy, ...byId.values()];
  merged.sort((a, b) => {
    if (b.streak !== a.streak) return b.streak - a.streak;
    return new Date(b.at).getTime() - new Date(a.at).getTime();
  });
  return merged.slice(0, 10);
}
