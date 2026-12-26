/**
 * Демо-снимок P0: настоящий пайплайн по синтетическим вакансиям.
 *
 *   npm run market:demo
 *
 * Пишет `content/demo/latest.json` и копию в generated, чтобы dev-сервер
 * показывал интерфейс без реального сбора. Демо всегда помечено status:"demo"
 * и не должно попасть в production.
 */
import { copyFileSync, existsSync } from "node:fs";
import path from "node:path";
import { buildMarketSnapshot } from "../aggregate.ts";
import {
  buildP0Lexicon,
  loadDemoFile,
  loadMatrixContentVersion,
  loadMatrixProfessions,
  P0_PERIOD_DAYS,
  P0_PROFESSIONS,
  P0_REGION,
  P0_REGION_LABEL,
  writeJson,
} from "../content-build.ts";
import { mapRawVacancies } from "../map.ts";
import type { MarketDemoVacancy, RawMarketVacancy, SourceRunSummary } from "../types.ts";

const demo = loadDemoFile();
const lexicon = buildP0Lexicon();
const professions = loadMatrixProfessions();

const raw: RawMarketVacancy[] = demo.vacancies.map((vacancy: MarketDemoVacancy) => ({
  sourceId: vacancy.sourceId,
  sourceVacancyId: vacancy.id.split(":").pop() ?? vacancy.id,
  url: vacancy.url,
  title: vacancy.title,
  company: vacancy.company,
  publishedAt: vacancy.publishedAt,
  country: vacancy.country,
  professionId: vacancy.professionId,
  description: vacancy.description,
  completeness: vacancy.completeness ?? "full",
  ...(vacancy.gradeHint ? { gradeHint: vacancy.gradeHint } : {}),
}));

const mapped = mapRawVacancies(raw, lexicon.index);
const now = new Date("2026-12-08T12:00:00.000Z");
const from = new Date(now.getTime() - P0_PERIOD_DAYS * 24 * 60 * 60 * 1000);

const sources: SourceRunSummary[] = [
  {
    sourceId: "rabota",
    status: "ok",
    fetched: raw.filter((item) => item.sourceId === "rabota").length,
    accepted: mapped.filter((item) => item.sourceId === "rabota").length,
    note: "синтетические демо-данные",
    legalReview: "pending",
  },
  {
    sourceId: "habr",
    status: "ok",
    fetched: raw.filter((item) => item.sourceId === "habr").length,
    accepted: mapped.filter((item) => item.sourceId === "habr").length,
    note: "синтетические демо-данные",
    legalReview: "pending",
  },
];

const snapshot = buildMarketSnapshot({
  vacancies: mapped,
  professions: P0_PROFESSIONS.map((id) => professions[id]!).filter(Boolean),
  region: P0_REGION,
  regionLabel: P0_REGION_LABEL,
  period: { from: from.toISOString().slice(0, 10), to: now.toISOString().slice(0, 10), days: P0_PERIOD_DAYS },
  snapshotId: "demo-2026-12-08",
  generatedAt: now.toISOString(),
  status: "demo",
  matrixContentVersion: loadMatrixContentVersion(),
  sources,
  titles: lexicon.titles,
});

snapshot.warnings.push("демо-данные: синтетические вакансии, не рынок");

const sourceFile = path.resolve("src/methodology/v1/market/content/demo/latest.json");
writeJson(sourceFile, snapshot);
const generatedFile = path.resolve("apps/web/src/content/generated/market/demo/latest.json");
if (existsSync(path.dirname(generatedFile))) {
  writeJson(generatedFile, snapshot);
  copyFileSync(sourceFile, generatedFile);
}

const region = snapshot.regions[P0_REGION];
console.log(`market:demo: ${snapshot.snapshotId}, ${mapped.length} нормализованных вакансий`);
for (const id of P0_PROFESSIONS) {
  const profession = region?.professions[id];
  if (!profession) continue;
  console.log(
    `  ${profession.title}: ${profession.mapped} разобранных, ${profession.employers} работодателей, ` +
      `${profession.coverage.mappedSegments}/${profession.coverage.segments} сегментов`,
  );
}
console.log(sourceFile);
