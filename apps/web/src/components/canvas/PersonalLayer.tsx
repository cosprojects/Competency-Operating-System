"use client";

import { createContext } from "react";
import { rankItems } from "@/lib/personal-layer";
import { assessmentHref } from "@/lib/assessment-links";
import type { Grade, Item, Personal } from "@/lib/personal-layer";

export const PersonalContext = createContext<Map<string, Item> | null>(null);

export function PersonalList({
  data,
  selected,
  select,
  mode,
  setMode,
  demo,
  resultHref,
}: {
  data: Personal;
  selected: string | null;
  select: (id: string) => void;
  mode: "gap" | "market";
  setMode: (mode: "gap" | "market") => void;
  demo: boolean;
  resultHref: string;
}) {
  const canMarket = data.items.some((it) => it.mentions !== null);
  const ranked = rankItems(data.items, mode);

  return (
    <div className="pm-layer">
      <h3 className="pm-title">Грейд «{data.grade.title}»</h3>
      <div className="pm-summary">
        <span>
          Закрыто {data.met} из {data.items.length}
        </span>
        <a className="pm-result" href={resultHref}>
          К результату →
        </a>
      </div>
      <div className="pm-legend">Сейчас → цель{canMarket && " · В вакансиях"}</div>

      {demo && <div className="pm-demo">Демо · вакансии вымышлены</div>}

      {canMarket && (
        <div className="pm-modes" role="group" aria-label="Сортировка">
          <button
            type="button"
            aria-pressed={mode === "gap"}
            onClick={() => setMode("gap")}
          >
            По разрыву
          </button>
          <button
            type="button"
            aria-pressed={mode === "market"}
            onClick={() => setMode("market")}
          >
            По вакансиям
          </button>
        </div>
      )}

      <ul className="pm-list">
        {ranked.map((it) => {
          const freq =
            it.mentions !== null && it.sample !== null
              ? `${it.mentions} из ${it.sample}`
              : "Нет данных";
          return (
            <li key={it.id}>
              <button
                type="button"
                className="pm-item" data-met={it.gap === 0}
                aria-pressed={selected === it.id}
                onClick={() => select(it.id)}
              >
                <span className="pm-name">{it.title}</span>
                <span className="pm-meta">
                  <span>Сейчас {it.current} → цель {it.target}</span>
                  {canMarket && <span>{freq}</span>}
                </span>
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

export function PersonalCaption({ item }: { item?: Item }) {
  if (!item) {
    return <span className="pm-caption">Вне грейда</span>;
  }
  const freq =
    item.mentions !== null && item.sample !== null
      ? `${item.mentions} из ${item.sample}`
      : "Нет данных";
  return (
    <span className="pm-caption" data-met={item.gap === 0}
      aria-label={`Сейчас ${item.current}, цель ${item.target}. В вакансиях: ${freq}`}>
      <span><span className="pm-long">Сейчас </span>{item.current} → <span className="pm-long">цель </span>{item.target}</span>
      <span>{freq}</span>
    </span>
  );
}

export function PersonalDetail({
  item,
  grade,
  professionSlug,
  resultHref,
}: {
  item?: Item;
  grade: Grade;
  professionSlug: string;
  resultHref: string;
}) {
  if (!item) {
    return (
      <div className="pm-detail pm-outside">
        <span>В требования грейда «{grade.title}» не входит.</span>
        <a href={resultHref}>Результат</a>
      </div>
    );
  }

  const reached = item.gap === 0;
  const href = assessmentHref(professionSlug, grade.code, { focus: item.id });

  return (
    <div className="pm-detail">
      <div className="pm-levels">
        Сейчас {item.current} · Цель {item.target}
      </div>
      {reached && <div className="pm-status">Цель достигнута</div>}
      <p>Для уровня {item.target}</p>
      <div>{grade.requirements.find(r => r.competencyId === item.id)?.description}</div>
      <a className="pm-plan" href={href}>
        Переоценить
      </a>

    </div>
  );
}
