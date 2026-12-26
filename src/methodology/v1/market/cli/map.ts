/**
 * raw → mapped: извлечение требований и сопоставление с P0-пулом.
 *
 *   npm run market:map -- --run 2026-12-08
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { buildP0Lexicon, writeJson } from "../content-build.ts";
import { mapRawVacancies } from "../map.ts";
import type { RawMarketVacancy } from "../types.ts";

function flag(name: string): string | undefined {
  const index = process.argv.indexOf(`--${name}`);
  if (index === -1) return undefined;
  const value = process.argv[index + 1];
  return value && !value.startsWith("--") ? value : undefined;
}

const run = flag("run") ?? new Date().toISOString().slice(0, 10);
const source = path.resolve(`data/market/raw/${run}/vacancies.jsonl`);
const raw = readFileSync(source, "utf8")
  .split("\n")
  .filter(Boolean)
  .map((line) => JSON.parse(line) as RawMarketVacancy);
const lexicon = buildP0Lexicon();
const mapped = mapRawVacancies(raw, lexicon.index);
const dir = path.resolve(`data/market/mapped/${run}`);
mkdirSync(dir, { recursive: true });
writeFileSync(path.join(dir, "vacancies.jsonl"), mapped.map((vacancy) => JSON.stringify(vacancy)).join("\n") + "\n", "utf8");
const matrix = mapped.filter((vacancy) => vacancy.segments.some((segment) => segment.bucket === "matrix")).length;
writeJson(path.join(dir, "report.json"), {
  run,
  raw: raw.length,
  mapped: mapped.length,
  matrix,
  segments: mapped.reduce((sum, vacancy) => sum + vacancy.segments.length, 0),
});
console.log(`market:map: ${mapped.length} вакансий, ${matrix} с требованиями P0-пула → ${dir}`);
