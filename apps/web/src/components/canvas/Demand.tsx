"use client";

import { createContext, useContext } from "react";
import { PersonalCaption, PersonalContext } from "./PersonalLayer";
import Link from "next/link";
import type { MarketBlockView, MarketLookupItem } from "@/lib/market";

export const DemandContext = createContext<Map<string, MarketLookupItem> | null>(null);

export function DemandMeter({ item }: { item: MarketLookupItem }) {
  return (
    <span className="demand-meter">
      <span aria-hidden="true"><i style={{ width: item.mentions / item.sample * 100 + "%" }} /></span>
      {item.mentions} из {item.sample}
    </span>
  );
}

export function NodeCaption({ id, children }: { id: string; children: React.ReactNode }) {
  const items = useContext(DemandContext);
  const personal = useContext(PersonalContext);
  if (personal) return <PersonalCaption item={personal.get(id)} />;
  if (!items) return children;
  const item = items.get(id);
  return item ? <DemandMeter item={item} /> : <span className="node-meta">Не нашли упоминаний</span>;
}

function Sample({ market }: { market: MarketBlockView }) {
  const format = (day: string) => day.split("-").reverse().join(".");
  return <>
    <p>{market.sourcesLabel} · {market.regionLabel} · {format(market.period.from)} – {format(market.period.to)}</p>
    <p>Вакансий — {market.vacancies}. В расчёт вошли только те, где нашли компетенции — {market.sample}. Работодателей — {market.employers}.</p>
    {market.status === "demo" && <p>Вакансии вымышлены для теста.</p>}
    {market.warnings.filter(w => !/демо/i.test(w)).map(w => <p key={w}>{w}</p>)}
  </>;
}

export function DemandList({ market, available, selected, select }: {
  market: MarketBlockView;
  available: Set<string>;
  selected: string | null;
  select: (id: string) => void;
}) {
  const items = market.items.filter(item => available.has(item.competencyId));
  const outside = market.items.filter(item => !available.has(item.competencyId));
  const top = market.items[0];
  const ties = items.filter(item => item.mentions === items[0]?.mentions).length;
  return (
    <section className="demand-list" aria-label="Частота упоминаний">
      <h3>Спрос на схеме</h3>
      <Sample market={market} />
      <p>Нашли упоминания для {items.length} из {available.size} компетенций на схеме.</p>
      {top && !available.has(top.competencyId) && <p><strong>Чаще всего упоминают</strong> · {top.title} — {top.mentions} из {top.sample}. Пока вне схемы.</p>}
      {outside.length > 0 && <details>
        <summary>Вне схемы · {market.items.length - items.length}</summary>
        <p>Эти компетенции встречаются в вакансиях, но их карточки пока недоступны.</p>
        {outside.map(i =>
          <p key={i.competencyId}>{i.title} · {i.mentions} из {i.sample}</p>)}
      </details>}
      {ties > 1 && <p>Одинаковая частота у первых {ties} строк. Для выбора сравни требования грейда.</p>}
      {items.map(item => (
        <button key={item.competencyId} type="button" aria-pressed={selected === item.competencyId}
          onClick={() => select(item.competencyId)}>
          {item.title}
          <DemandMeter item={item} />
        </button>
      ))}
    </section>
  );
}

export function DemandDetail({ market, id, personal }: { market: MarketBlockView; id: string; personal?: React.ReactNode }) {
  const item = market.items.find(row => row.competencyId === id);
  const quotes = item?.evidence?.filter((q, i, all) => all.findIndex(x => x.text === q.text) === i);
  const demo = market.status === "demo";
  return (
    <section className="demand-detail">
      {personal}
      <h3>В вакансиях{demo && " · демо"}</h3>
      {item ? <DemandMeter item={item} /> : <p>В этой выборке не нашли явных упоминаний. Реальный спрос может отличаться.</p>}
        <Sample market={market} />
        <details><summary>Как считаем</summary>
          <p>Считаем каждую вакансию один раз. Учитываем совпадения со словарём в доступном тексте. Часть требований может не попасть в выборку.</p>
        </details>
        {!!quotes?.length && <details>
          <summary onClick={e => {
            const panel = e.currentTarget.parentElement;
            requestAnimationFrame(() => { if (panel?.hasAttribute("open")) panel.scrollIntoView({ block: "nearest" }); });
          }}>{demo ? "Примеры из демо" : "Примеры требований"}</summary>
          <p>По этим фразам система нашла компетенцию в словаре.</p>
          {quotes.map(q => <blockquote key={q.text}>
            {q.text}
            <footer>{!demo && /^https:\/\//.test(q.url) ? <a href={q.url} target="_blank" rel="noopener noreferrer">{q.sourceId === "hh" ? "hh.ru" : q.sourceId} ↗</a> : "Демо"} {q.date}</footer>
          </blockquote>)}
        </details>}

      {!personal && <Link className="button" href={"/plan/grade?profession=uxui" + (item ? "&focus=" + encodeURIComponent(id) : "")}>Собрать матрицу</Link>}
    </section>
  );
}
