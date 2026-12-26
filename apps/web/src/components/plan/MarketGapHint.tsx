import type { MarketLookupItem } from "@/lib/market";
import { demandLevelLabel } from "@/lib/market-level";

/** Степень спроса в карточке разрыва; размер выборки — в сводке секции. */
export function MarketGapHint({ item }: { item: MarketLookupItem | null | undefined }) {
  if (!item || item.level === "unknown") {
    return <span className="plan-gap-market is-empty">Нет данных о спросе</span>;
  }
  return (
    <span className="plan-gap-market">
      <span className={`plan-gap-market-value market-level--${item.level}`}>
        Спрос: {demandLevelLabel(item.level).toLowerCase()}
      </span>
    </span>
  );
}
