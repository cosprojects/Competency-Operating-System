import { demandLevelFor } from "./aggregate.ts";
import type { MarketSnapshot } from "./types.ts";

export const MAX_SNAPSHOT_BYTES = 400_000;
const EMAIL = /[\w.+-]+@[\w-]+\.[\w.-]+/i;
const PHONE = /(?:\+?\d[\d\s()-]{8,}\d)/;
const URL = /^https?:\/\//i;

export interface SnapshotValidationContext {
  file: string;
  pool: Set<string>;
  matrixIds: Set<string>;
  currentMatrixContentVersion: string;
}

export interface SnapshotValidationResult {
  errors: string[];
  warnings: string[];
}

/**
 * Инварианты снимка. Чистая проверка: не читает файлы и не пишет.
 * Вызывается и CLI, и агрегатором до публикации latest.
 */
export function validateMarketSnapshot(
  snapshot: MarketSnapshot,
  context: SnapshotValidationContext,
): SnapshotValidationResult {
  const errors: string[] = [];
  const warnings: string[] = [];
  const { file } = context;
  const fail = (message: string) => errors.push(message);
  const warn = (message: string) => warnings.push(message);

  if ((snapshot as { marketVersion?: string }).marketVersion !== "1.0.0") {
    fail(`${file}: marketVersion должен быть 1.0.0`);
  }
  if (!snapshot.snapshotId) fail(`${file}: нет snapshotId`);
  if (!snapshot.generatedAt) fail(`${file}: нет generatedAt`);
  if (!snapshot.matrixContentVersion) fail(`${file}: нет matrixContentVersion`);
  if (!["ready", "demo", "empty"].includes(snapshot.status)) fail(`${file}: неизвестный status`);
  if (snapshot.status === "empty") {
    if (Object.keys(snapshot.regions).length > 0) warn(`${file}: empty-снимок содержит регионы`);
    return { errors, warnings };
  }
  if (snapshot.period.days <= 0) fail(`${file}: period.days должен быть > 0`);
  if (snapshot.status === "ready" && snapshot.matrixContentVersion !== context.currentMatrixContentVersion) {
    fail(`${file}: ready-снимок собран по другой версии матрицы`);
  }
  if (snapshot.status === "demo") {
    if (!snapshot.warnings.some((warning) => /демо/i.test(warning))) {
      fail(`${file}: demo-снимок обязан быть явно помечен`);
    }
  }
  if (snapshot.status === "ready") {
    if (snapshot.sources.length === 0) fail(`${file}: ready-снимок без источников`);
    for (const source of snapshot.sources) {
      if (source.legalReview !== "approved") {
        fail(`${file}: ready-снимок содержит источник ${source.sourceId} без legal approval`);
      }
    }
  }

  const regions = Object.entries(snapshot.regions);
  if (regions.length === 0) fail(`${file}: нет ни одного региона`);
  for (const [regionId, region] of regions) {
    if (region.region !== regionId) fail(`${file}: ключ региона ${regionId} не совпадает с region`);
    const professions = Object.entries(region.professions);
    if (professions.length === 0) fail(`${file}: регион ${regionId} без профессий`);
    for (const [professionId, profession] of professions) {
      const prefix = `${file} ${regionId}/${professionId}`;
      if (profession.professionId !== professionId) fail(`${prefix}: professionId не совпадает`);
      if (profession.mapped > profession.analyzed) fail(`${prefix}: mapped > analyzed`);
      if (profession.analyzed > profession.vacancies) fail(`${prefix}: analyzed > vacancies`);
      if (profession.mapped < 0 || profession.employers < 0) fail(`${prefix}: отрицательные счётчики`);
      const seen = new Set<string>();
      for (const demand of profession.competencies) {
        if (seen.has(demand.competencyId)) fail(`${prefix}: дубль ${demand.competencyId}`);
        seen.add(demand.competencyId);
        if (!context.matrixIds.has(demand.competencyId)) {
          fail(`${prefix}: неизвестная компетенция ${demand.competencyId}`);
        }
        if (!context.pool.has(demand.competencyId)) {
          fail(`${prefix}: ${demand.competencyId} вне P0-пула`);
        }
        if (demand.mentions > demand.sample) fail(`${prefix}/${demand.competencyId}: mentions > sample`);
        if (demand.sample !== profession.mapped) fail(`${prefix}/${demand.competencyId}: sample != mapped`);
        if (demand.share !== null) {
          if (demand.sample < 20) fail(`${prefix}/${demand.competencyId}: share при sample < 20`);
          const expected = Math.round((demand.mentions / demand.sample) * 1000) / 1000;
          if (Math.abs(demand.share - expected) > 0.002) {
            fail(`${prefix}/${demand.competencyId}: share ${demand.share} != ${expected}`);
          }
        }
        if (demand.level !== demandLevelFor(demand.share)) {
          fail(`${prefix}/${demand.competencyId}: level не соответствует share`);
        }
        if (demand.evidence.length > 3) fail(`${prefix}/${demand.competencyId}: больше 3 цитат`);
        for (const quote of demand.evidence) {
          if (quote.text.length > 160) fail(`${prefix}/${demand.competencyId}: цитата длиннее 160`);
          if (!URL.test(quote.url)) fail(`${prefix}/${demand.competencyId}: citation url не http(s)`);
          if (EMAIL.test(quote.text) || PHONE.test(quote.text)) {
            fail(`${prefix}/${demand.competencyId}: PII в цитате`);
          }
        }
      }
      for (const outside of profession.outside) {
        if (!outside.competencyId || !outside.title) fail(`${prefix}: outside без id/title`);
        if (outside.mentions > profession.mapped) fail(`${prefix}/${outside.competencyId}: outside mentions > mapped`);
      }
    }
  }
  return { errors, warnings };
}
