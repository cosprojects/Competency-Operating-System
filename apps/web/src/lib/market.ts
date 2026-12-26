import latestRaw from "../content/generated/market/latest.json";
import demoRaw from "../content/generated/market/demo/latest.json";
import { matrixContentVersion } from "./matrix";
import {
  buildMarketBlock,
  getProfessionMarket,
  isStaleForMatrix,
  marketUsable,

} from "../../../../src/methodology/v1/market/logic";
import type {
  MarketBlockView,
  MarketLookup,
  MarketLookupItem,
  MarketRegionId,
  MarketSnapshot,
} from "../../../../src/methodology/v1/market/types";

export type { MarketBlockView, MarketLookup, MarketLookupItem, MarketSnapshot } from "../../../../src/methodology/v1/market/types";

/**
 * Рыночный слой P0 на чтение.
 *
 * В P0 есть только СНГ и три профессии. Отдельного раздела нет: данные
 * показываются в рейле профессии и в результате матрицы. Демо-снимок
 * включается только флагом MARKET_DEMO и не должен попасть в production.
 */

export const MARKET_P0_PROFESSIONS = ["uxui", "product", "graphic"] as const;

export function isMarketDemoAllowed(): boolean {
  return (
    process.env.MARKET_DEMO === "1" &&
    (process.env.NODE_ENV !== "production" || process.env.MARKET_DEMO_ALLOW === "1")
  );
}

export function activeMarketSnapshot(): MarketSnapshot {
  return (isMarketDemoAllowed() ? demoRaw : latestRaw) as unknown as MarketSnapshot;
}

export function isMarketDemo(): boolean {
  return activeMarketSnapshot().status === "demo";
}

export function marketP0Profession(slug: string): boolean {
  return (MARKET_P0_PROFESSIONS as readonly string[]).includes(slug);
}

export function getProfessionMarketBlock(
  slug: string,
  region: MarketRegionId = "cis",
): MarketBlockView | null {
  if (!marketP0Profession(slug)) return null;
  const snapshot = activeMarketSnapshot();
  if (snapshot.status === "empty") return null;
  if (!["ready", "demo"].includes(snapshot.status)) return null;
  const block = buildMarketBlock(snapshot, slug, { region, top: slug === "uxui" ? Infinity : 5 });
  if (!block) return null;
  if (block.insufficient) return { ...block, items: [] };
  const stale = isStaleForMatrix(snapshot, matrixContentVersion);
  if (slug === "uxui" && !stale) {
    const data = getProfessionMarket(snapshot, slug, region);
    const evidence = new Map(data?.competencies.map(row => [row.competencyId, row.evidence]));
    block.items = block.items.map(item => ({ ...item, evidence: evidence.get(item.competencyId) }));
  }
  return {
    ...block,
    ...(stale ? { stale: true, warnings: [...block.warnings, "Версия матрицы изменилась."] } : {}),
  };
}

/** Для результата матрицы: только если снимок актуален и выборка осмысленная. */
export function getProfessionMarketLookup(
  slug: string,
  region: MarketRegionId = "cis",
): MarketLookup | null {
  if (!marketP0Profession(slug)) return null;
  const snapshot = activeMarketSnapshot();
  if (!marketUsable({ snapshot, matrixContentVersion, professionId: slug, region })) return null;
  const profession = getProfessionMarket(snapshot, slug, region);
  if (!profession) return null;
  const lookup: MarketLookup = {};
  for (const demand of profession.competencies) {
    lookup[demand.competencyId] = {
      competencyId: demand.competencyId,
      title: demand.title,
      mentions: demand.mentions,
      sample: demand.sample,
      share: demand.share,
      level: demand.level,
      confidence: demand.confidence,
    };
  }
  return lookup;
}

export function marketPeriodLabel(period: { from: string; to: string }): string {
  const format = (value: string) => {
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return value;
    return date.toLocaleDateString("ru-RU", { day: "numeric", month: "long" });
  };
  return `${format(period.from)} — ${format(period.to)}`;
}

export function marketStatusLabel(status: MarketSnapshot["status"]): string {
  if (status === "demo") return "Демо-данные";
  if (status === "empty") return "Данных пока нет";
  return "Данные рынка";
}
