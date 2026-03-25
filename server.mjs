/**
 * 프로덕션: `npm run build` 후 `npm start`
 * public/relay-rankings.json 을 읽고 쓰며, dist 정적 파일을 함께 제공합니다.
 */
import fs from "node:fs/promises";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  isRankingEntry,
  normalizeRankingList,
} from "./relay-rankings-logic.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname);
const DIST = path.join(ROOT, "dist");
const JSON_FILE = process.env.RELAY_RANKINGS_FILE
  ? path.resolve(process.env.RELAY_RANKINGS_FILE)
  : path.join(DIST, "relay-rankings.json");
const BASE = process.env.APP_BASE ?? "";
const PORT = Number(process.env.PORT) || 4173;

async function readRankingsRaw() {
  try {
    const raw = await fs.readFile(JSON_FILE, "utf8");
    const data = JSON.parse(raw);
    return Array.isArray(data) ? data.filter(isRankingEntry) : [];
  } catch {
    return [];
  }
}

async function readRankings() {
  const raw = await readRankingsRaw();
  return normalizeRankingList(raw);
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
      let body;
      try {
        body = JSON.parse(Buffer.concat(chunks).toString("utf8"));
      } catch {
        res.statusCode = 400;
        res.end(JSON.stringify({ error: "invalid json" }));
        return;
      }
      if (!body || typeof body !== "object" || typeof body.streak !== "number") {
        res.statusCode = 400;
        res.end(JSON.stringify({ error: "invalid body" }));
        return;
      }
      const id =
        typeof body.id === "string" && body.id.trim()
          ? body.id.trim().slice(0, 64)
          : "";
      if (!id) {
        res.statusCode = 400;
        res.end(JSON.stringify({ error: "missing id" }));
        return;
      }
      let streak = body.streak;
      const name =
        typeof body.name === "string" && body.name.trim()
          ? body.name.trim().slice(0, 16)
          : "익명";
      const at =
        typeof body.at === "string" ? body.at : new Date().toISOString();

      const list = await readRankingsRaw();
      const existing = list.find(
        (e) => typeof e.id === "string" && e.id.trim() === id,
      );
      if (existing && typeof existing.streak === "number" && existing.streak > streak) {
        streak = existing.streak;
      }

      const newEntry = { streak, at, name, id };
      const without = list.filter(
        (e) => !(typeof e.id === "string" && e.id.trim() === id),
      );
      const next = normalizeRankingList([...without, newEntry]);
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
