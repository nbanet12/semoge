/**
 * data/keywords.ts 의 Record<Subject, string[]> 객체를 keywords.json 으로 내보냄.
 * 실행: node scripts/export_liar_keywords.mjs
 */
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(__dirname, "..");
const tsPath = path.join(root, "data", "keywords.ts");
const outPath = path.join(root, "liar-server", "src", "main", "resources", "keywords.json");

const raw = fs.readFileSync(tsPath, "utf8");
const needle = "const keywords: Record<Subject, string[]> = ";
const start = raw.indexOf(needle);
if (start === -1) {
  throw new Error("keywords.ts: const keywords 선언을 찾지 못함");
}
const braceStart = raw.indexOf("{", start);
if (braceStart === -1) throw new Error("keywords.ts: { 를 찾지 못함");

let depth = 0;
let i = braceStart;
for (; i < raw.length; i++) {
  const c = raw[i];
  if (c === "{") depth++;
  else if (c === "}") {
    depth--;
    if (depth === 0) {
      i++;
      break;
    }
  }
}

const objLiteral = raw.slice(braceStart, i);
// TS 객체: 키는 '스포츠' 또는 "스포츠", 값은 문자열 배열
const keywords = new Function(`"use strict"; return (${objLiteral});`)();
fs.mkdirSync(path.dirname(outPath), { recursive: true });
fs.writeFileSync(outPath, JSON.stringify(keywords), "utf8");
console.log("wrote", outPath, "subjects:", Object.keys(keywords).length);
