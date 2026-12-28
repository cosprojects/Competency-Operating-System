"use client";

import Link from "next/link";
import { useEffect, useId, useRef, useState } from "react";
import { IconInfo } from "@/components/icons";
import type { DashboardMarket as DashboardMarketData } from "@/lib/home-server";
import type { MarketBlockView } from "@/lib/market";

function plural(count: number, forms: [string, string, string]): string {
  const mod10 = count % 10;
  const mod100 = count % 100;
  if (mod10 === 1 && mod100 !== 11) return forms[0];
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 10 || mod100 >= 20)) return forms[1];
  return forms[2];
}

function dayParts(value: string): { day: string; month: string; year: string } | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(value);
  if (!match) return null;
  return { year: match[1]!, month: match[2]!, day: match[3]! };
}

function shortRange(period: { from: string; to: string }): string {
  const from = dayParts(period.from);
  const to = dayParts(period.to);
  if (!from || !to) return `${period.from} — ${period.to}`;
  const left = `${from.day}.${from.month}${from.year === to.year ? "" : `.${from.year}`}`;
  const right = `${to.day}.${to.month}.${to.year}`;
  return left === right ? right : `${left}–${right}`;
}

function fullPeriod(period: { from: string; to: string }): string {
  const format = (value: string) => {
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return value;
    return date.toLocaleDateString("ru-RU", {
      day: "numeric",
      month: "long",
      year: "numeric",
      timeZone: "UTC",
    });
  };
  return `${format(period.from)} — ${format(period.to)}`;
}

/**
 * Спрос на рынке: пять строк с долями и info-popover с методикой.
 * Страница показывает только доли; выборка, период и пороги — в popover.
 */
export function DashboardMarket({
  slug,
  market,
}: {
  slug: string;
  market: DashboardMarketData;
}) {
  const block: MarketBlockView | null = market.block;
  const available = new Set(market.available);
  const [open, setOpen] = useState(false);
  const pinnedRef = useRef(false);
  const wrapRef = useRef<HTMLDivElement>(null);
  const infoRef = useRef<HTMLButtonElement>(null);
  const popoverId = useId();

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      pinnedRef.current = false;
      setOpen(false);
      infoRef.current?.focus();
    };
    const onPointerDown = (event: PointerEvent) => {
      if (wrapRef.current?.contains(event.target as Node)) return;
      pinnedRef.current = false;
      setOpen(false);
    };
    document.addEventListener("keydown", onKeyDown);
    document.addEventListener("pointerdown", onPointerDown);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      document.removeEventListener("pointerdown", onPointerDown);
    };
  }, [open]);

  function toggle(): void {
    if (open && pinnedRef.current) {
      pinnedRef.current = false;
      setOpen(false);
      return;
    }
    pinnedRef.current = true;
    setOpen(true);
  }

  const demo = block?.status === "demo" || market.demo;
  const stale = block?.stale === true;
  const rows =
    block && !block.insufficient && block.items.length > 0 ? block.items.slice(0, 5) : null;
  const sourceLabel =
    block?.sourcesLabel && block.sourcesLabel !== "hh.ru" ? block.sourcesLabel : "HH";

  return (
    <section className="hp-market" aria-labelledby="hp-market-title">
      <div className="hp-market-head">
        <h2 id="hp-market-title">Спрос на рынке</h2>
        <div
          className="hp-market-info-wrap"
          ref={wrapRef}
          onMouseEnter={() => setOpen(true)}
          onMouseLeave={() => {
            if (!pinnedRef.current) setOpen(false);
          }}
          onBlur={(event) => {
            if (pinnedRef.current) return;
            if (!wrapRef.current?.contains(event.relatedTarget as Node | null)) setOpen(false);
          }}
        >
          <button
            className="hp-market-info"
            type="button"
            ref={infoRef}
            aria-label="Как считаем спрос"
            aria-expanded={open}
            aria-controls={popoverId}
            onClick={toggle}
            onFocus={() => setOpen(true)}
          >
            <IconInfo />
          </button>
          {open ? (
            <div
              className="hp-market-pop"
              id={popoverId}
              role="dialog"
              aria-label="Как считаем спрос"
            >
              {block ? (
                <>
                  <p className="hp-market-pop-title">
                    <strong>{sourceLabel}</strong>
                  </p>
                  <p>Период: {fullPeriod(block.period)}.</p>
                  <p>
                    Выборка: {block.sample}{" "}
                    {plural(block.sample, ["вакансия", "вакансии", "вакансий"])} из{" "}
                    {block.vacancies} собранных; {block.employers}{" "}
                    {plural(block.employers, ["работодатель", "работодателя", "работодателей"])}.
                  </p>
                  <p>
                    % — доля вакансий из выборки, где встретилось требование. Одна вакансия
                    считается один раз.
                  </p>
                  <p>Частоту показываем при выборке от 20 вакансий и от 10 работодателей.</p>
                  {demo ? <p className="hp-market-pop-note">Демо: вакансии вымышлены для теста.</p> : null}
                  {stale ? <p className="hp-market-pop-note">Снимок не совпадает с версией матрицы.</p> : null}
                </>
              ) : (
                <>
                  <p>Данных пока нет.</p>
                  <p>Частоту показываем при выборке от 20 вакансий и от 10 работодателей.</p>
                </>
              )}
            </div>
          ) : null}
        </div>
        {demo ? <span className="hp-market-demo">Демо</span> : null}
        {block ? <span className="hp-market-date">{shortRange(block.period)}</span> : null}
      </div>

      {rows ? (
        <ul className="hp-market-list">
          {rows.map((item) => {
            const percent = item.sample > 0 ? Math.round((item.mentions / item.sample) * 100) : 0;
            return (
              <li key={item.competencyId}>
                {available.has(item.competencyId) ? (
                  <Link
                    className="hp-market-name"
                    href={`/professions/${slug}/${item.competencyId}`}
                  >
                    {item.title}
                  </Link>
                ) : (
                  <span className="hp-market-name">{item.title}</span>
                )}
                <span className="hp-market-bar" aria-hidden="true">
                  <i style={{ width: `${percent}%` }} />
                </span>
                <span className="hp-market-pct">{percent}%</span>
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="hp-market-empty">{block ? "Пока мало данных" : "Данных пока нет"}</p>
      )}
    </section>
  );
}
