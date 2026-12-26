import type {
  CompetencyDemand,
  MarketCoverage,
  MarketDemandLevel,
  MarketQuote,
  MarketRegionId,
  MarketSnapshot,
  MarketStatus,
  MarketVacancy,
  OutsideMatrixDemand,
  ProfessionMarket,
  SourceRunSummary,
} from "./types.ts";

export const MIN_MAPPED = 20;
export const MIN_EMPLOYERS = 10;
export const MAX_EMPLOYER_SHARE = 0.3;
export const MAX_QUOTE_CHARS = 160;
export const MAX_QUOTES = 3;

export interface MarketProfessionInput {
  id: string;
  title: string;
  family: string;
}

export interface AggregateInput {
  vacancies: MarketVacancy[];
  professions: MarketProfessionInput[];
  region: MarketRegionId;
  regionLabel: string;
  period: { from: string; to: string; days: number };
  snapshotId: string;
  generatedAt: string;
  status: MarketStatus;
  matrixContentVersion: string;
  sources: SourceRunSummary[];
  titles: Record<string, string>;
}

function emptyCoverage(): MarketCoverage {
  return { segments: 0, mappedSegments: 0, ambiguousSegments: 0, unmappedSegments: 0 };
}

function addCoverage(target: MarketCoverage, source: MarketCoverage): void {
  target.segments += source.segments;
  target.mappedSegments += source.mappedSegments;
  target.ambiguousSegments += source.ambiguousSegments;
  target.unmappedSegments += source.unmappedSegments;
}

function coverageFor(vacancies: MarketVacancy[]): MarketCoverage {
  const coverage = emptyCoverage();
  for (const vacancy of vacancies) {
    for (const segment of vacancy.segments) {
      coverage.segments += 1;
      if (segment.bucket === "matrix" || segment.bucket === "outside_matrix") coverage.mappedSegments += 1;
      else if (segment.bucket === "ambiguous") coverage.ambiguousSegments += 1;
      else coverage.unmappedSegments += 1;
    }
  }
  return coverage;
}

function quoteText(value: string): string {
  const text = value.replace(/\s+/g, " ").trim();
  return text.length > MAX_QUOTE_CHARS ? `${text.slice(0, MAX_QUOTE_CHARS - 1).trimEnd()}…` : text;
}

function addQuote(list: MarketQuote[], quote: MarketQuote): void {
  if (list.length >= MAX_QUOTES) return;
  const text = quoteText(quote.text);
  if (!text) return;
  if (list.some((item) => item.text === text && item.url === quote.url)) return;
  list.push({ ...quote, text });
}

export function demandLevelFor(share: number | null): MarketDemandLevel {
  if (share === null) return "unknown";
  if (share >= 0.5) return "high";
  if (share >= 0.25) return "medium";
  return "low";
}

function shareFor(mentions: number, sample: number): number | null {
  if (sample < MIN_MAPPED) return null;
  return Math.round((mentions / sample) * 1000) / 1000;
}

function confidenceFor(vacancies: MarketVacancy[], competencyId: string): "high" | "medium" {
  let high = false;
  for (const vacancy of vacancies) {
    for (const segment of vacancy.segments) {
      if (segment.bucket !== "matrix" || segment.competencyId !== competencyId) continue;
      if (segment.confidence === "high") high = true;
    }
  }
  return high ? "high" : "medium";
}

function buildProfessionMarket(
  input: AggregateInput,
  profession: MarketProfessionInput,
  vacancies: MarketVacancy[],
): ProfessionMarket {
  const analyzed = vacancies.filter(
    (vacancy) => vacancy.language !== "other" && vacancy.segments.length > 0,
  );
  const mappedVacancies = analyzed.filter((vacancy) =>
    vacancy.segments.some((segment) => segment.bucket === "matrix" && segment.competencyId),
  );

  const employerSet = new Set<string>();
  let employersUnknown = 0;
  for (const vacancy of mappedVacancies) {
    if (vacancy.company) employerSet.add(vacancy.company.toLowerCase());
    else employersUnknown += 1;
  }
  const employers = employerSet.size;
  const sample = mappedVacancies.length;
  const coverage = coverageFor(vacancies);

  const byCompetency = new Map<string, { mentions: number; vacancies: MarketVacancy[] }>();
  for (const vacancy of mappedVacancies) {
    const mentioned = new Set<string>();
    for (const segment of vacancy.segments) {
      if (segment.bucket !== "matrix" || !segment.competencyId) continue;
      if (mentioned.has(segment.competencyId)) continue;
      mentioned.add(segment.competencyId);
      const entry = byCompetency.get(segment.competencyId) ?? { mentions: 0, vacancies: [] };
      entry.mentions += 1;
      entry.vacancies.push(vacancy);
      byCompetency.set(segment.competencyId, entry);
    }
  }

  const competencies: CompetencyDemand[] = [];
  for (const [competencyId, entry] of byCompetency) {
    const quotes: MarketQuote[] = [];
    for (const vacancy of entry.vacancies) {
      for (const segment of vacancy.segments) {
        if (segment.bucket !== "matrix" || segment.competencyId !== competencyId) continue;
        addQuote(quotes, {
          text: segment.text,
          sourceId: vacancy.sourceId,
          url: vacancy.url,
          ...(vacancy.publishedAt ? { date: vacancy.publishedAt } : {}),
        });
      }
    }
    const share = shareFor(entry.mentions, sample);
    competencies.push({
      competencyId,
      title: input.titles[competencyId] ?? competencyId,
      mentions: entry.mentions,
      sample,
      share,
      level: demandLevelFor(share),
      confidence: confidenceFor(entry.vacancies, competencyId),
      evidence: quotes,
    });
  }
  competencies.sort((a, b) => b.mentions - a.mentions || a.title.localeCompare(b.title));

  const outsideCounts = new Map<string, number>();
  for (const vacancy of mappedVacancies) {
    const seen = new Set<string>();
    for (const segment of vacancy.segments) {
      if (segment.bucket !== "outside_matrix" || !segment.competencyId) continue;
      if (seen.has(segment.competencyId)) continue;
      seen.add(segment.competencyId);
      outsideCounts.set(segment.competencyId, (outsideCounts.get(segment.competencyId) ?? 0) + 1);
    }
  }
  const toolCounts = new Map<string, number>();
  for (const vacancy of mappedVacancies) {
    for (const tool of vacancy.toolMentions) {
      toolCounts.set(tool.title, (toolCounts.get(tool.title) ?? 0) + 1);
    }
  }
  const outside: OutsideMatrixDemand[] = [
    ...[...outsideCounts.entries()].map(([competencyId, mentions]) => ({
      competencyId,
      title: input.titles[competencyId] ?? competencyId,
      kind: "unknown" as const,
      mentions,
    })),
    ...[...toolCounts.entries()].map(([title, mentions]) => ({
      competencyId: `tool:${title.toLowerCase()}`,
      title,
      kind: "tool" as const,
      mentions,
    })),
  ].sort((a, b) => b.mentions - a.mentions || a.title.localeCompare(b.title));

  const warnings: string[] = [];
  if (sample < MIN_MAPPED) warnings.push(`мало данных: ${sample} разобранных вакансий`);
  if (employers < MIN_EMPLOYERS) warnings.push(`мало работодателей: ${employers}`);
  let largestEmployerShare = 0;
  if (sample > 0 && employers > 0) {
    const largest = Math.max(
      ...Object.values(
        mappedVacancies.reduce<Record<string, number>>((acc, vacancy) => {
          const key = (vacancy.company ?? "unknown").toLowerCase();
          acc[key] = (acc[key] ?? 0) + 1;
          return acc;
        }, {}),
      ),
    );
    largestEmployerShare = largest / sample;
    if (largestEmployerShare > MAX_EMPLOYER_SHARE) {
      warnings.push(`один работодатель даёт больше ${Math.round(MAX_EMPLOYER_SHARE * 100)}% выборки`);
    }
  }
  const otherLanguage = vacancies.filter((vacancy) => vacancy.language === "other").length;
  if (otherLanguage > 0) warnings.push(`${otherLanguage} вакансий на языке вне RU/EN не разобраны`);

  return {
    professionId: profession.id,
    title: profession.title,
    family: profession.family,
    vacancies: vacancies.length,
    analyzed: analyzed.length,
    mapped: sample,
    employers,
    employersUnknown,
    largestEmployerShare,
    coverage,
    competencies,
    outside,
    warnings,
  };
}

export function buildMarketSnapshot(input: AggregateInput): MarketSnapshot {
  const regional = input.vacancies.filter(v => v.region === input.region);
  const regionVacancies = regional.filter(({ publishedAt: day }) => {
    if (!day || !/^\d{4}-\d{2}-\d{2}$/.test(day) || !Number.isFinite(Date.parse(day))) return false;
    return new Date(day).toISOString().slice(0, 10) === day && day >= input.period.from && day <= input.period.to;
  });
  const professions: Record<string, ProfessionMarket> = {};
  for (const profession of input.professions) {
    const own = regionVacancies.filter((vacancy) => vacancy.professionId === profession.id);
    const data = buildProfessionMarket(input, profession, own);
    const excluded = regional.filter(v => v.professionId === profession.id && !regionVacancies.includes(v));
    const unknown = excluded.filter(v => !v.publishedAt || !Number.isFinite(Date.parse(v.publishedAt))).length;
    if (unknown) data.warnings.push("Без даты публикации исключено: " + unknown);
    if (excluded.length > unknown) data.warnings.push("За пределами периода исключено: " + (excluded.length - unknown));
    professions[profession.id] = data;
  }

  const coverage = emptyCoverage();
  for (const profession of Object.values(professions)) addCoverage(coverage, profession.coverage);

  const warnings: string[] = [];
  if (regionVacancies.length === 0) warnings.push("в регионе нет ни одной вакансии");
  if (input.sources.some((source) => source.status !== "ok")) warnings.push("часть источников недоступна");

  return {
    marketVersion: "1.0.0",
    snapshotId: input.snapshotId,
    status: input.status,
    generatedAt: input.generatedAt,
    matrixContentVersion: input.matrixContentVersion,
    period: input.period,
    regions: {
      [input.region]: {
        region: input.region,
        label: input.regionLabel,
        professions,
      },
    },
    sources: input.sources,
    coverage,
    warnings,
  };
}

export function emptySnapshot(input: {
  generatedAt: string;
  matrixContentVersion: string;
  snapshotId: string;
  period: { from: string; to: string; days: number };
}): MarketSnapshot {
  return {
    marketVersion: "1.0.0",
    snapshotId: input.snapshotId,
    status: "empty",
    generatedAt: input.generatedAt,
    matrixContentVersion: input.matrixContentVersion,
    period: input.period,
    regions: {},
    sources: [],
    coverage: emptyCoverage(),
    warnings: ["данные рынка ещё не собраны"],
  };
}
