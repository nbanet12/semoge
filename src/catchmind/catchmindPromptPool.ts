/** 제시어 후보 풀 — 동적 import로 생성 화면 들어올 때만 로드·파싱(캐시). */

let cached: string[] | null = null;
let loading: Promise<string[]> | null = null;

export async function getCatchmindPromptPool(): Promise<string[]> {
  if (cached) return cached;
  if (!loading) {
    loading = import("../data/catchmind_prompts.json")
      .then((m) => {
        const raw = m.default as unknown;
        const arr = Array.isArray(raw)
          ? raw.filter(
              (x): x is string => typeof x === "string" && x.trim().length > 0,
            )
          : [];
        cached = arr;
        return arr;
      })
      .catch(() => {
        cached = [];
        return [];
      });
  }
  return loading;
}

export function pickRandomPrompt(pool: string[], avoid?: string): string | null {
  if (pool.length === 0) return null;
  const avoidNorm = avoid?.trim();
  for (let i = 0; i < 40; i++) {
    const w = pool[Math.floor(Math.random() * pool.length)];
    if (w && (!avoidNorm || w !== avoidNorm)) return w;
  }
  return pool[0] ?? null;
}
