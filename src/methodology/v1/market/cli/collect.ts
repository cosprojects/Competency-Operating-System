/**
 * Сбор вакансий в raw. Без approved-источника команда ничего не качает.
 *
 *   npm run market:collect -- --source rabota,habr --profession uxui,product,graphic
 */
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { collectMarket } from "../collect.ts";
import { stripContacts } from "../normalize.ts";
import { loadQueries, loadSources, P0_PROFESSIONS, writeJson } from "../content-build.ts";
import type { MarketSourceId } from "../types.ts";

function flag(name: string): string | undefined {
  const index = process.argv.indexOf(`--${name}`);
  if (index === -1) return undefined;
  const value = process.argv[index + 1];
  return value && !value.startsWith("--") ? value : undefined;
}

const selected = (flag("source") ?? "hh") .split(",").filter(Boolean) as MarketSourceId[];
const professions = (flag("profession") ?? P0_PROFESSIONS.join(",")).split(",").filter(Boolean);
const limit = Number(flag("limit") ?? 200);
const run = flag("run") ?? new Date().toISOString().slice(0, 10);

const sources = loadSources();
const approved = sources.filter((source) => source.enabled && source.legalReview === "approved");
if (approved.length === 0) {
  console.error("market:collect: нет approved-источников. Сбор остановлен; стенд — market:demo.");
  process.exit(2);
}

let hhToken = process.env.HH_ACCESS_TOKEN || process.env.HH_API_TOKEN;
if (!hhToken && selected.includes("hh") && approved.some(s => s.id === "hh")
    && process.env.HH_CLIENT_ID && process.env.HH_CLIENT_SECRET) {
  const response = await fetch("https://api.hh.ru/token", {
    method: "POST", redirect: "error", signal: AbortSignal.timeout(15000),
    body: new URLSearchParams({ grant_type: "client_credentials",
      client_id: process.env.HH_CLIENT_ID, client_secret: process.env.HH_CLIENT_SECRET }),
  });
  const auth = await response.json() as { access_token?: string; error?: string };
  if (!response.ok || !auth.access_token) throw new Error("HH application token: HTTP " + response.status + " " + (auth.error ?? ""));
  hhToken = auth.access_token;
}
const collectedAt = new Date().toISOString();
const result = await collectMarket({
  professions,
  queries: loadQueries(),
  sources,
  selected,
  ...(hhToken ? { hhToken } : {}),
  maxItems: limit,
});

if (!result.vacancies.length || result.reports.some(r => r.status !== "ok")) {
  throw new Error("Сбор не завершён: " + result.reports.map(r => r.note ?? r.status).join(", "));
}
const dir = path.resolve(`data/market/raw/${run}`);
mkdirSync(dir, { recursive: true });
writeJson(path.join(dir, "collection.json"), { collectedAt });
const file = path.join(dir, "vacancies.jsonl");
// Контакты не должны попасть даже в gitignored raw: чистим до записи.
const safe = result.vacancies.map((vacancy) => ({
  ...vacancy,
  description: stripContacts(vacancy.description),
}));
writeFileSync(file, safe.map((vacancy) => JSON.stringify(vacancy)).join("\n") + "\n", "utf8");
writeJson(path.join(dir, "report.json"), result.reports);
console.log(`market:collect: ${result.vacancies.length} вакансий → ${file}`);
for (const report of result.reports) console.log(`  ${report.sourceId}: ${report.status}; ${report.note ?? ""}`);
