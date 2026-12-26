import type {
  MarketBlockView,
  MarketLookup,
  MarketLookupItem,
  MarketRegionId,
  MarketSnapshot,
  ProfessionMarket,
} from "./types.ts";
import { MIN_EMPLOYERS, MIN_MAPPED, MAX_EMPLOYER_SHARE } from "./aggregate.ts";

export const MARKET_REGION_LABELS: Record<MarketRegionId, string> = {
  cis: "СНГ",
  europe: "Европа",
};

export function regionLabel(region: MarketRegionId): string {
  return MARKET_REGION_LABELS[region] ?? "Регион";
}

export function getProfessionMarket(
  snapshot: MarketSnapshot,
  professionId: string,
  region: MarketRegionId = "cis",
): ProfessionMarket | null {
  return snapshot.regions[region]?.professions[professionId] ?? null;
}

function toItem(demand: {
  competencyId: string;
  title: string;
  mentions: number;
  sample: number;
  share: number | null;
  level: "high" | "medium" | "low" | "unknown";
  confidence: "high" | "medium";
}): MarketLookupItem {
  return {
    competencyId: demand.competencyId,
    title: demand.title,
    mentions: demand.mentions,
    sample: demand.sample,
    share: demand.share,
    level: demand.level,
    confidence: demand.confidence,
  };
}

/** Порядок: сначала высокая доля, затем число упоминаний. null-доли уходят вниз. */
export function orderDemand(items: MarketLookupItem[]): MarketLookupItem[] {
  return items.slice().sort((a, b) => {
    const shareA = a.share ?? -1;
    const shareB = b.share ?? -1;
    if (shareB !== shareA) return shareB - shareA;
    if (b.mentions !== a.mentions) return b.mentions - a.mentions;
    return a.title.localeCompare(b.title);
  });
}

export function buildMarketLookup(
  snapshot: MarketSnapshot,
  professionId: string,
  region: MarketRegionId = "cis",
): MarketLookup | null {
  const profession = getProfessionMarket(snapshot, professionId, region);
  if (!profession) return null;
  const lookup: MarketLookup = {};
  for (const demand of profession.competencies) {
    lookup[demand.competencyId] = toItem(demand);
  }
  return lookup;
}

/**
 * Есть ли у снимка право считаться рыночным контекстом для матрицы.
 * Снимок demo считается, но UI обязан показать плашку.
 */
function enoughData(profession: ProfessionMarket) {
  return profession.mapped >= MIN_MAPPED && profession.employers >= MIN_EMPLOYERS &&
    (profession.largestEmployerShare ?? 0) <= MAX_EMPLOYER_SHARE;
}

export function marketUsable(input: {
  snapshot: MarketSnapshot;
  matrixContentVersion: string;
  professionId: string;
  region?: MarketRegionId;
}): boolean {
  if (input.snapshot.status !== "ready" && input.snapshot.status !== "demo") return false;
  if (input.snapshot.matrixContentVersion !== input.matrixContentVersion) return false;
  const profession = getProfessionMarket(input.snapshot, input.professionId, input.region ?? "cis");
  if (!profession) return false;
  return enoughData(profession);
}

export function buildMarketBlock(
  snapshot: MarketSnapshot,
  professionId: string,
  options: { region?: MarketRegionId; top?: number } = {},
): MarketBlockView | null {
  const region = options.region ?? "cis";
  const profession = getProfessionMarket(snapshot, professionId, region);
  if (!profession) return null;
  const top = options.top ?? 5;
  const items = orderDemand(profession.competencies.map(toItem)).slice(0, top);

  return {
    status: snapshot.status,
    professionId,
    professionTitle: profession.title,
    insufficient: !enoughData(profession),
    sourcesLabel: snapshot.sources.map(s => s.sourceId === "hh" ? "hh.ru" : s.sourceId).join(", "),
    region,
    regionLabel: snapshot.regions[region]?.label || regionLabel(region),
    period: snapshot.period,
    sample: profession.mapped,
    vacancies: profession.vacancies,
    employers: profession.employers,
    coverage: profession.coverage,
    items,
    warnings: [...snapshot.warnings, ...profession.warnings],
  };
}

/** Показываем ли блок в рейле: только для P0-профессий и при осмысленной выборке. */
export function shouldShowMarketBlock(input: {
  snapshot: MarketSnapshot;
  professionId: string;
  matrixContentVersion: string;
  region?: MarketRegionId;
}): boolean {
  const profession = getProfessionMarket(input.snapshot, input.professionId, input.region ?? "cis");
  if (!profession) return false;
  if (!enoughData(profession)) return false;
  const statusOk = input.snapshot.status === "ready" || input.snapshot.status === "demo";
  return statusOk;
}

export function marketSampleNote(input: {
  sample: number;
  employers: number;
  status: "ready" | "demo" | "empty";
}): string {
  if (input.status === "empty") return "Данных рынка пока нет";
  if (input.sample < MIN_MAPPED) return `Мало данных: ${input.sample} вакансий`;
  if (input.employers < MIN_EMPLOYERS) return `Мало данных: ${input.employers} работодателей`;
  return `${input.sample} разобранных вакансий`;
}

export function isStaleForMatrix(snapshot: MarketSnapshot, matrixContentVersion: string): boolean {
  return snapshot.status !== "empty" && snapshot.matrixContentVersion !== matrixContentVersion;
}
