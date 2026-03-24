import fs from "node:fs/promises";
import path from "node:path";
import type { IncomingMessage, ServerResponse } from "node:http";
import type { Connect, Plugin } from "vite";

export type RankingEntry = {
  streak: number;
  at: string;
  name?: string;
};

function isEntry(x: unknown): x is RankingEntry {
  return (
    x !== null &&
    typeof x === "object" &&
    typeof (x as RankingEntry).streak === "number" &&
    typeof (x as RankingEntry).at === "string" &&
    ((x as RankingEntry).name === undefined ||
      typeof (x as RankingEntry).name === "string")
  );
}

function normalize(raw: unknown): RankingEntry[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter(isEntry)
    .sort((a, b) => {
      if (b.streak !== a.streak) return b.streak - a.streak;
      return new Date(b.at).getTime() - new Date(a.at).getTime();
    })
    .slice(0, 10);
}

function jsonPath(): string {
  return path.resolve(process.cwd(), "public/relay-rankings.json");
}

async function readRankings(): Promise<RankingEntry[]> {
  try {
    const raw = await fs.readFile(jsonPath(), "utf8");
    return normalize(JSON.parse(raw) as unknown);
  } catch {
    return [];
  }
}

async function writeRankings(entries: RankingEntry[]): Promise<void> {
  await fs.mkdir(path.dirname(jsonPath()), { recursive: true });
  await fs.writeFile(
    jsonPath(),
    `${JSON.stringify(entries, null, 2)}\n`,
    "utf8",
  );
}

function isRelayApiPath(url: string): boolean {
  return url.split("?")[0]!.endsWith("/api/relay-rankings");
}

async function handleRelayApi(
  req: IncomingMessage,
  res: ServerResponse,
): Promise<void> {
  if (req.method === "GET") {
    const entries = await readRankings();
    res.setHeader("Content-Type", "application/json; charset=utf-8");
    res.end(JSON.stringify(entries));
    return;
  }

  if (req.method === "POST") {
    const chunks: Buffer[] = [];
    for await (const chunk of req) {
      chunks.push(chunk as Buffer);
    }
    let parsed: unknown;
    try {
      parsed = JSON.parse(Buffer.concat(chunks).toString("utf8"));
    } catch {
      res.statusCode = 400;
      res.setHeader("Content-Type", "application/json; charset=utf-8");
      res.end(JSON.stringify({ error: "invalid json" }));
      return;
    }
    if (
      !parsed ||
      typeof parsed !== "object" ||
      typeof (parsed as { streak: unknown }).streak !== "number"
    ) {
      res.statusCode = 400;
      res.setHeader("Content-Type", "application/json; charset=utf-8");
      res.end(JSON.stringify({ error: "invalid body" }));
      return;
    }
    const p = parsed as { streak: number; at?: string; name?: string };
    const entry: RankingEntry = {
      streak: p.streak,
      at: typeof p.at === "string" ? p.at : new Date().toISOString(),
      name:
        typeof p.name === "string" && p.name.trim()
          ? p.name.trim().slice(0, 16)
          : "익명",
    };
    const current = await readRankings();
    const next = normalize([...current, entry]);
    await writeRankings(next);
    res.setHeader("Content-Type", "application/json; charset=utf-8");
    res.end(JSON.stringify(next));
    return;
  }

  res.statusCode = 405;
  res.end();
}

function relayMiddleware(): Connect.NextHandleFunction {
  return (req, res, next) => {
    const url =
      (req as IncomingMessage & { url?: string }).url?.split("?")[0] ?? "";
    if (!isRelayApiPath(url)) {
      next();
      return;
    }
    void handleRelayApi(
      req as IncomingMessage,
      res as ServerResponse,
    ).catch((err) => {
      console.error("[relay-rankings-api]", err);
      res.statusCode = 500;
      res.setHeader("Content-Type", "application/json; charset=utf-8");
      res.end(JSON.stringify({ error: "server error" }));
    });
  };
}

export function relayRankingsApiPlugin(): Plugin {
  return {
    name: "relay-rankings-api",
    configureServer(server) {
      server.middlewares.use(relayMiddleware());
    },
    configurePreviewServer(server) {
      server.middlewares.use(relayMiddleware());
    },
  };
}
