/**
 * mapped → snapshot/latest. Без записи — dry-run.
 *
 *   npm run market:aggregate -- --run 2026-12-08 --write
 */
import { copyFileSync, existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { buildMarketSnapshot, MIN_MAPPED, MIN_EMPLOYERS, MAX_EMPLOYER_SHARE } from "../aggregate.ts";
import {
  buildP0Lexicon,
  loadMatrixCompetencies,
  loadMatrixContentVersion,
  loadMatrixProfessions,
  loadP0Pool,
  P0_PERIOD_DAYS,
  P0_PROFESSIONS,
  P0_REGION,
  P0_REGION_LABEL,
  writeJson,
} from "../content-build.ts";
import { validateMarketSnapshot } from "../validate.ts";
import type { MarketVacancy, SourceRunSummary } from "../types.ts";

function flag(name: string): string | undefined {
  const index = process.argv.indexOf(`--${name}`);
  if (index === -1) return undefined;
  const value = process.argv[index + 1];
  return value && !value.startsWith("--") ? value : undefined;
}
const has = (name: string) => process.argv.includes(`--${name}`);

const run = flag("run") ?? new Date().toISOString().slice(0, 10);
const dir = path.resolve(`data/market/mapped/${run}`);
const vacancies = readFileSync(path.join(dir, "vacancies.jsonl"), "utf8")
  .split("\n")
  .filter(Boolean)
  .map((line) => JSON.parse(line) as MarketVacancy);
const reports = existsSync(path.resolve(`data/market/raw/${run}/report.json`))
  ? (JSON.parse(readFileSync(path.resolve(`data/market/raw/${run}/report.json`), "utf8")) as SourceRunSummary[])
  : [];

const meta = path.resolve(`data/market/raw/${run}/collection.json`);
const now = new Date(existsSync(meta) ? JSON.parse(readFileSync(meta, "utf8")).collectedAt : run);
if (!Number.isFinite(now.getTime())) throw new Error("Нет даты сбора вакансий");
const from = new Date(now.getTime() - (P0_PERIOD_DAYS - 1) * 24 * 60 * 60 * 1000);
const lexicon = buildP0Lexicon();
const professions = loadMatrixProfessions();
const snapshot = buildMarketSnapshot({
  vacancies,
  professions: P0_PROFESSIONS.map((id) => professions[id]!).filter(Boolean),
  region: P0_REGION,
  regionLabel: reports.length === 1 && reports[0]?.sourceId === "hh" ? "Россия" : P0_REGION_LABEL,
  period: { from: from.toISOString().slice(0, 10), to: now.toISOString().slice(0, 10), days: P0_PERIOD_DAYS },
  snapshotId: run,
  generatedAt: now.toISOString(),
  status: "ready",
  matrixContentVersion: loadMatrixContentVersion(),
  sources: reports,
  titles: lexicon.titles,
});
const validation = validateMarketSnapshot(snapshot, {
  file: "aggregate",
  pool: new Set(loadP0Pool()),
  matrixIds: new Set(Object.keys(loadMatrixCompetencies())),
  currentMatrixContentVersion: loadMatrixContentVersion(),
});
if (validation.errors.length > 0) {
  console.error(`market:aggregate: снимок не прошёл гейт (${validation.errors.length}); latest не меняю`);
  for (const error of validation.errors) console.error(`  ✗ ${error}`);
  process.exit(1);
}
for (const warning of validation.warnings) console.warn(`  ! ${warning}`);
if (has("write")) {
  const groups = Object.values(snapshot.regions[P0_REGION]!.professions);
  const covered = new Set(groups.flatMap(g => g.competencies.map(row => row.competencyId)));
  if (covered.size / loadP0Pool().length < 0.6 || !snapshot.coverage.segments ||
      snapshot.coverage.ambiguousSegments / snapshot.coverage.segments > 0.15 ||
      groups.filter(g => g.mapped >= MIN_MAPPED && g.employers >= MIN_EMPLOYERS &&
        (g.largestEmployerShare ?? 0) <= MAX_EMPLOYER_SHARE).length < 2) {
    throw new Error("Недостаточно данных для публикации. Предыдущий снимок сохранён.");
  }
}
if (!has("write")) {
  console.log(`market:aggregate: dry-run ${snapshot.snapshotId}, ${vacancies.length} вакансий; добавь --write`);
  process.exit(0);
}
writeJson(path.resolve(`src/methodology/v1/market/content/snapshots/${run}.json`), snapshot);
writeJson(path.resolve("src/methodology/v1/market/content/latest.json"), snapshot);
const indexPath = path.resolve("src/methodology/v1/market/content/index.json");
const index = existsSync(indexPath)
  ? (JSON.parse(readFileSync(indexPath, "utf8")) as {
      indexVersion: string;
      updatedAt: string;
      current: string | null;
      snapshots: Array<Record<string, unknown>>;
    })
  : { indexVersion: "1.0.0", updatedAt: run, current: null, snapshots: [] };
index.current = snapshot.snapshotId;
index.updatedAt = now.toISOString().slice(0, 10);
index.snapshots = index.snapshots.filter((item) => item.id !== snapshot.snapshotId);
index.snapshots.push({
  id: snapshot.snapshotId,
  file: `snapshots/${run}.json`,
  period: snapshot.period,
  matrixContentVersion: snapshot.matrixContentVersion,
  regions: Object.keys(snapshot.regions),
  counts: snapshot.coverage,
});
writeJson(indexPath, index);
const generated = path.resolve("apps/web/src/content/generated/market/latest.json");
if (existsSync(path.dirname(generated))) copyFileSync(path.resolve("src/methodology/v1/market/content/latest.json"), generated);
console.log(`market:aggregate: готово ${snapshot.snapshotId}`);
