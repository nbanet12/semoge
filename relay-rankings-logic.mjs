/** 서버(server.mjs) · Vite 릴레이 플러그인과 클라(rankingNormalize.ts)와 동일 규칙 */

export function isRankingEntry(x) {
  return (
    x !== null &&
    typeof x === "object" &&
    typeof x.streak === "number" &&
    typeof x.at === "string" &&
    (x.name === undefined || typeof x.name === "string") &&
    (x.id === undefined || typeof x.id === "string")
  );
}

export function normalizeRankingList(raw) {
  if (!Array.isArray(raw)) return [];
  const list = raw.filter(isRankingEntry);
  const byId = new Map();
  const legacy = [];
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
    return new Date(b.at) - new Date(a.at);
  });
  return merged.slice(0, 10);
}
