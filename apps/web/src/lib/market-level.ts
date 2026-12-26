import type { MarketDemandLevel } from "../../../../src/methodology/v1/market/types";

export function demandLevelLabel(level: MarketDemandLevel): string {
  if (level === "high") return "Высокий";
  if (level === "medium") return "Средний";
  if (level === "low") return "Низкий";
  return "—";
}

export function demandLevelClass(level: MarketDemandLevel): string {
  return `market-level market-level--${level}`;
}
