"use client";

import { trackClient } from "@/lib/client-analytics";
import type { MarketBlockView, MarketLookupItem } from "@/lib/market";
import { demandLevelClass, demandLevelLabel } from "@/lib/market-level";

function plural(value: number, forms: [string, string, string]): string {
  const mod10 = value % 10;
  const mod100 = value % 100;
  if (mod10 === 1 && mod100 !== 11) return forms[0];
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 10 || mod100 >= 20)) return forms[1];
  return forms[2];
}

/**
 * Спрос на компетенции — вторичный блок в рейле профессии.
 *
 * Показываем степень востребованности, а не «12 из 28»: у маленькой выборки
 * счётчики создают ложную точность. Размер выборки — сноской.
 */
export function MarketBlock({
  market,
  onSelect,
  available,
}: {
  market: MarketBlockView;
  available: Set<string>;
  onSelect: (competencyId: string) => void;
}) {
  const demo = market.status === "demo";
  const stale = market.stale === true;
  const sampleNote = `На основе ${market.sample} ${plural(market.sample, [
    "разобранной вакансии",
    "разобранных вакансий",
    "разобранных вакансий",
  ])}${market.employers > 0 ? `, ${market.employers} ${plural(market.employers, ["работодателя", "работодателей", "работодателей"])}` : ""}, ${market.period.days} дней.`;

  return (
    <details
      id="market-block"
      className="market-block"
      data-enter="3"
      onToggle={(event) => {
        if (!event.currentTarget.open) return;
        trackClient("market_block_open", {
          profession_id: market.professionId,
          market_status: market.status,
          sample: market.sample,
        });
      }}
    >
      <summary className="market-block-head">
        <span className="market-block-title">
          Спрос на компетенции
          {demo ? <span className="market-block-demo">демо</span> : null}
        </span>
        <span className="market-block-meta">
          {market.regionLabel} · {market.sourcesLabel} · {market.period.from} – {market.period.to}
        </span>
      </summary>

      <div className="market-block-body">
        {!market.insufficient && <table className="market-table">
          <thead>
            <tr>
              <th scope="col">Компетенция</th>
              <th scope="col">Спрос</th>
            </tr>
          </thead>
          <tbody>
            {market.items.map((item) => (
              <tr key={item.competencyId}>
                <th scope="row">
                  {available.has(item.competencyId) ? <button
                    type="button"
                    title={`Открыть компетенцию «${item.title}»`}
                    onClick={() => {
                      trackClient("market_competency_click", {
                        profession_id: market.professionId,
                        competency_id: item.competencyId,
                        market_status: market.status,
                        sample: item.sample,
                      });
                      onSelect(item.competencyId);
                    }}
                  >
                    {item.title}
                  </button> : <span>{item.title} · вне схемы</span>}
                </th>
                <td>
                  <span className={demandLevelClass(item.level)}>{demandLevelLabel(item.level)}</span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>}

        {market.items.length === 0 ? (
          <p className="market-block-empty">Мало данных для сравнения. Нужно от 20 вакансий с распознанными требованиями и от 10 работодателей.</p>
        ) : null}

        <p className="market-block-note">{sampleNote}</p>
        <p className="market-block-note">Всего вакансий — {market.vacancies}. В расчёт входят только вакансии с распознанными компетенциями.</p>
        {stale ? (
          <p className="market-block-warning">
            Сравнение с грейдом временно недоступно.
          </p>
        ) : null}
        {market.warnings
          .filter((warning) => !/демо|мало данных/i.test(warning))
          .map((warning) => (
            <p className="market-block-warning" key={warning}>
              {warning}
            </p>
          ))}
      </div>
    </details>
  );
}
