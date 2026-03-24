/**
 * 프로덕션: `npm run build` 후 `npm start`
 * public/relay-rankings.json 을 읽고 쓰며, dist 정적 파일을 함께 제공합니다.
 * BASE 경로는 vite.config 의 base 와 맞춥니다.
 */
import fs from "node:fs/promises";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname);
const DIST = path.join(ROOT, "dist");
/** 배포 시 정적 파일과 동일한 경로를 씁니다. 필요 시 RELAY_RANKINGS_FILE 로 덮어씁니다. */
const JSON_FILE = process.env.RELAY_RANKINGS_FILE
  ? path.resolve(process.env.RELAY_RANKINGS_FILE)
  : path.join(DIST, "relay-rankings.json");
/** Vite base 와 맞춤. 서브경로 배포 시 예: APP_BASE=/all_games_kkodle */
const BASE = process.env.APP_BASE ?? "";
const PORT = Number(process.env.PORT) || 4173;

function isEntry(x) {
  return (
    x !== null &&
    typeof x === "object" &&
    typeof x.streak === "number" &&
    typeof x.at === "string" &&
    (x.name === undefined || typeof x.name === "string")
  );
}

function normalize(raw) {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter(isEntry)
    .sort((a, b) => {
      if (b.streak !== a.streak) return b.streak - a.streak;
      return new Date(b.at) - new Date(a.at);
    })
    .slice(0, 10);
}

async function readRankings() {
  try {
    const raw = await fs.readFile(JSON_FILE, "utf8");
    return normalize(JSON.parse(raw));
  } catch {
    return [];
  }
}

async function writeRankings(entries) {
  await fs.mkdir(path.dirname(JSON_FILE), { recursive: true });
  await fs.writeFile(JSON_FILE, `${JSON.stringify(entries, null, 2)}\n`, "utf8");
}

async function serveStatic(req, res, pathname) {
  let rel = pathname;
  if (BASE && BASE !== "/") {
    if (!rel.startsWith(BASE)) {
      rel = "/index.html";
    } else {
      rel = rel.slice(BASE.length) || "/";
    }
  }
  if (rel === "/" || rel === "") rel = "/index.html";
  const filePath = path.join(DIST, rel.replace(/^\//, ""));
  try {
    const data = await fs.readFile(filePath);
    const ext = path.extname(filePath);
    const types = {
      ".html": "text/html; charset=utf-8",
      ".js": "text/javascript; charset=utf-8",
      ".css": "text/css; charset=utf-8",
      ".json": "application/json; charset=utf-8",
      ".svg": "image/svg+xml",
      ".ico": "image/x-icon",
      ".png": "image/png",
      ".jpg": "image/jpeg",
      ".jpeg": "image/jpeg",
      ".webp": "image/webp",
      ".gif": "image/gif",
    };
    res.setHeader(
      "Content-Type",
      types[ext] ?? "application/octet-stream",
    );
    res.end(data);
  } catch {
    const indexPath = path.join(DIST, "index.html");
    try {
      const html = await fs.readFile(indexPath);
      res.setHeader("Content-Type", "text/html; charset=utf-8");
      res.end(html);
    } catch {
      res.statusCode = 404;
      res.end("Not found");
    }
  }
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url || "/", `http://${req.headers.host}`);
  const pathname = url.pathname;

  if (pathname.endsWith("/api/relay-rankings")) {
    if (req.method === "GET") {
      const entries = await readRankings();
      res.setHeader("Content-Type", "application/json; charset=utf-8");
      res.end(JSON.stringify(entries));
      return;
    }
    if (req.method === "POST") {
      const chunks = [];
      for await (const c of req) chunks.push(c);
      let parsed;
      try {
        parsed = JSON.parse(Buffer.concat(chunks).toString("utf8"));
      } catch {
        res.statusCode = 400;
        res.end(JSON.stringify({ error: "invalid json" }));
        return;
      }
      if (!parsed || typeof parsed.streak !== "number") {
        res.statusCode = 400;
        res.end(JSON.stringify({ error: "invalid body" }));
        return;
      }
      const entry = {
        streak: parsed.streak,
        at: typeof parsed.at === "string" ? parsed.at : new Date().toISOString(),
        name:
          typeof parsed.name === "string" && parsed.name.trim()
            ? parsed.name.trim().slice(0, 16)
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
    return;
  }

  await serveStatic(req, res, pathname);
});

server.listen(PORT, "0.0.0.0", () => {
  const root = BASE || "/";
  const apiPrefix = root === "/" ? "" : root;
  const api = `${apiPrefix}/api/relay-rankings`.replace(/\/+/g, "/") || "/api/relay-rankings";
  console.log(
    `listening on 0.0.0.0:${PORT}  (relay API: ${api})`,
  );
});
