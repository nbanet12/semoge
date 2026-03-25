import fs from "node:fs/promises";
import path from "node:path";
import { isRankingEntry, normalizeRankingList, } from "./relay-rankings-logic.mjs";
function jsonPath() {
    return path.resolve(process.cwd(), "public/relay-rankings.json");
}
async function readRankingsRaw() {
    try {
        const raw = await fs.readFile(jsonPath(), "utf8");
        const data = JSON.parse(raw);
        return Array.isArray(data) ? data.filter(isRankingEntry) : [];
    }
    catch {
        return [];
    }
}
async function readRankings() {
    const raw = await readRankingsRaw();
    return normalizeRankingList(raw);
}
async function writeRankings(entries) {
    await fs.mkdir(path.dirname(jsonPath()), { recursive: true });
    await fs.writeFile(jsonPath(), `${JSON.stringify(entries, null, 2)}\n`, "utf8");
}
function isRelayApiPath(url) {
    return url.split("?")[0].endsWith("/api/relay-rankings");
}
async function handleRelayApi(req, res) {
    if (req.method === "GET") {
        const entries = await readRankings();
        res.setHeader("Content-Type", "application/json; charset=utf-8");
        res.end(JSON.stringify(entries));
        return;
    }
    if (req.method === "POST") {
        const chunks = [];
        for await (const chunk of req) {
            chunks.push(chunk);
        }
        let body;
        try {
            body = JSON.parse(Buffer.concat(chunks).toString("utf8"));
        }
        catch {
            res.statusCode = 400;
            res.setHeader("Content-Type", "application/json; charset=utf-8");
            res.end(JSON.stringify({ error: "invalid json" }));
            return;
        }
        if (!body ||
            typeof body !== "object" ||
            typeof body.streak !== "number") {
            res.statusCode = 400;
            res.setHeader("Content-Type", "application/json; charset=utf-8");
            res.end(JSON.stringify({ error: "invalid body" }));
            return;
        }
        const p = body;
        const id = typeof p.id === "string" && p.id.trim()
            ? p.id.trim().slice(0, 64)
            : "";
        if (!id) {
            res.statusCode = 400;
            res.setHeader("Content-Type", "application/json; charset=utf-8");
            res.end(JSON.stringify({ error: "missing id" }));
            return;
        }
        let streak = p.streak;
        const name = typeof p.name === "string" && p.name.trim()
            ? p.name.trim().slice(0, 16)
            : "익명";
        const at = typeof p.at === "string" ? p.at : new Date().toISOString();
        const list = await readRankingsRaw();
        const existing = list.find((e) => typeof e.id === "string" && e.id.trim() === id);
        if (existing && typeof existing.streak === "number" && existing.streak > streak) {
            streak = existing.streak;
        }
        const newEntry = { streak, at, name, id };
        const without = list.filter((e) => !(typeof e.id === "string" && e.id.trim() === id));
        const next = normalizeRankingList([...without, newEntry]);
        await writeRankings(next);
        res.setHeader("Content-Type", "application/json; charset=utf-8");
        res.end(JSON.stringify(next));
        return;
    }
    res.statusCode = 405;
    res.end();
}
function relayMiddleware() {
    return (req, res, next) => {
        const url = req.url?.split("?")[0] ?? "";
        if (!isRelayApiPath(url)) {
            next();
            return;
        }
        void handleRelayApi(req, res).catch((err) => {
            console.error("[relay-rankings-api]", err);
            res.statusCode = 500;
            res.setHeader("Content-Type", "application/json; charset=utf-8");
            res.end(JSON.stringify({ error: "server error" }));
        });
    };
}
export function relayRankingsApiPlugin() {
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
