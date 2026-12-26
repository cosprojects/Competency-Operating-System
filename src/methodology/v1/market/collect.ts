import { collectHabr } from "./sources/habr.ts";
import { collectHh } from "./sources/hh.ts";
import type { FetchLike } from "./sources/http.ts";
import { collectRabota } from "./sources/rabota.ts";
import type {
  MarketQueriesFile,
  MarketSourceConfig,
  MarketSourceId,
  RawMarketVacancy,
  SourceRunSummary,
} from "./types.ts";

export interface CollectInput {
  professions: string[];
  queries: MarketQueriesFile;
  sources: MarketSourceConfig[];
  selected: MarketSourceId[];
  hhToken?: string;
  fetchImpl?: FetchLike;
  maxItems?: number;
}

export interface CollectResult {
  vacancies: RawMarketVacancy[];
  reports: SourceRunSummary[];
}

function configFor(sources: MarketSourceConfig[], id: MarketSourceId): MarketSourceConfig | undefined {
  return sources.find((source) => source.id === id);
}

/**
 * Сбор по разрешённым источникам. Источник без legalReview:"approved" не
 * вызывается вообще: лучше пустой отчёт, чем «серые» данные.
 */
export async function collectMarket(input: CollectInput): Promise<CollectResult> {
  const vacancies: RawMarketVacancy[] = [];
  const reports: SourceRunSummary[] = [];

  for (const sourceId of input.selected) {
    const config = configFor(input.sources, sourceId);
    if (!config) {
      reports.push({
        sourceId,
        status: "skipped",
        fetched: 0,
        accepted: 0,
        legalReview: "pending",
        note: "нет конфигурации источника",
      });
      continue;
    }
    if (!config.enabled || config.legalReview !== "approved") {
      reports.push({
        sourceId,
        status: "skipped",
        fetched: 0,
        accepted: 0,
        legalReview: config.legalReview,
        note: "источник не подтверждён legal — не собираем",
      });
      continue;
    }

    if (sourceId === "hh" && !input.hhToken) {
      reports.push({
        sourceId,
        status: "skipped",
        fetched: 0,
        accepted: 0,
        legalReview: config.legalReview,
        note: "нет access token: market:hh-auth → market:hh-token",
      });
      continue;
    }

    let fetched = 0;
    let accepted = 0;
    let pages = 0;
    let error: string | undefined;
    for (const professionId of input.professions) {
      const query = input.queries.professions[professionId];
      if (!query) continue;
      if (sourceId === "rabota" && (query.rabotaPaths?.length ?? 0) > 0) {
        const result = await collectRabota({
          professionId,
          paths: query.rabotaPaths ?? [],
          ...(input.fetchImpl ? { fetchImpl: input.fetchImpl } : {}),
          ...(input.maxItems ? { maxItems: input.maxItems } : {}),
        });
        fetched += result.fetched;
        accepted += result.vacancies.length;
        pages += result.pages;
        vacancies.push(...result.vacancies);
        if (result.error) error = result.error;
      }
      if (sourceId === "habr") {
        const queries = [...(query.habrQueries?.ru ?? []), ...(query.habrQueries?.en ?? [])];
        if (queries.length > 0) {
          const result = await collectHabr({
            professionId,
            queries,
            ...(input.fetchImpl ? { fetchImpl: input.fetchImpl } : {}),
            ...(input.maxItems ? { maxItems: input.maxItems } : {}),
          });
          fetched += result.fetched;
          accepted += result.vacancies.length;
          pages += result.pages;
          vacancies.push(...result.vacancies);
          if (result.error) error = result.error;
        }
      }
      if (sourceId === "hh" && input.hhToken) {
        const queries = [...(query.hhQueries?.ru ?? []), ...(query.hhQueries?.en ?? [])];
        if (queries.length > 0) {
          const result = await collectHh({
            professionId,
            queries,
            token: input.hhToken,
            ...(input.fetchImpl ? { fetchImpl: input.fetchImpl } : {}),
            ...(input.maxItems ? { maxItems: input.maxItems } : {}),
          });
          fetched += result.fetched;
          accepted += result.vacancies.length;
          pages += result.pages;
          vacancies.push(...result.vacancies);
          if (result.error) error = result.error;
        }
      }
    }
    reports.push({
      sourceId,
      status: error ? "partial" : "ok",
      fetched,
      accepted,
      legalReview: config.legalReview,
      ...(error ? { note: `${error}; страниц ${pages}` } : { note: `страниц ${pages}` }),
    });
  }

  return { vacancies, reports };
}
