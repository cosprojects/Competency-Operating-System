"use client";

import Link from "next/link";
import { useState } from "react";
import {
  IconAcademicCapOutline,
  IconChevronDown,
  IconPlan,
  IconStar,
} from "@/components/icons";
import { SELF_ASSESSMENT_COMPARISON_NOTE, type ActivityItem } from "@/lib/home-activity";
import styles from "./ActivityFeed.module.css";

type Filter = "all" | ActivityItem["category"];

const FILTERS: Array<{ value: Filter; label: string }> = [
  { value: "all", label: "Все" },
  { value: "study", label: "Учёба" },
  { value: "saved", label: "Сохранено" },
  { value: "assessment", label: "Оценки" },
];

const STEP = 4;

function categoryIcon(category: ActivityItem["category"]) {
  if (category === "study") return <IconAcademicCapOutline />;
  if (category === "saved") return <IconStar />;
  return <IconPlan />;
}

function ActivityRow({ item }: { item: ActivityItem }) {
  return (
    <li className={styles.item}>
      <Link className={styles.row} href={item.href}>
        <span className={styles.icon} aria-hidden="true">
          {categoryIcon(item.category)}
        </span>
        <span className={styles.body}>
          <span className={styles.meta}>
            <span className={styles.label}>{item.label}</span>
            <span className={styles.date}>{item.date}</span>
          </span>
          <span className={styles.title}>{item.title}</span>
          {item.detail ? <span className={styles.detail}>{item.detail}</span> : null}
        </span>
      </Link>

      {item.comparison ? (
        <div className={styles.comparison}>
          <p className={styles.total}>
            <span>На уровне цели по самооценке</span>{" "}
            <span className={styles.nowrap}>
              {item.comparison.before} → {item.comparison.after} из{" "}
              {item.comparison.total}
            </span>
          </p>
          <p className={styles.comparisonNote}>{SELF_ASSESSMENT_COMPARISON_NOTE}</p>

          {item.comparison.changes.length > 0 ? (
            <details className={styles.changes}>
              <summary className={styles.summary}>
                <span className={styles.nowrap}>
                  Изменения с {item.comparison.date}
                </span>
                <IconChevronDown />
              </summary>
              <ul className={styles.changeList}>
                {item.comparison.changes.map((change) => {
                  const trend =
                    change.after > change.before
                      ? styles.up
                      : change.after < change.before
                        ? styles.down
                        : styles.same;
                  return (
                    <li className={styles.change} key={change.id}>
                      <span className={styles.changeTitle}>{change.title}</span>
                      <span className={`${styles.changeValues} ${trend}`}>
                        {change.before} → {change.after}
                      </span>
                    </li>
                  );
                })}
              </ul>
            </details>
          ) : (
            <p className={styles.noChanges}>
              <span className={styles.nowrap}>
                Без изменений с {item.comparison.date}
              </span>
            </p>
          )}
        </div>
      ) : null}
    </li>
  );
}

/**
 * Лента действий: готовая логика приходит снаружи, компонент отвечает только
 * за фильтр, порцию из 4 свежих записей, строки, сравнение и пустые состояния.
 * В режиме первого экрана показывает только реальные фильтры и отделяет
 * события других профессий от активной роли.
 */
export function ActivityFeed({
  items,
  guest,
  emptyHref,
  activeProfessionSlug,
  heading = "Мои действия",
}: {
  items: ActivityItem[];
  guest: boolean;
  emptyHref: string;
  activeProfessionSlug?: string;
  heading?: string;
}) {
  const [filter, setFilter] = useState<Filter>("all");
  const [visibleCount, setVisibleCount] = useState(STEP);

  const discovery = activeProfessionSlug !== undefined;
  const availableFilters = discovery
    ? FILTERS.filter(
        (item) =>
          item.value === "all" || items.some((entry) => entry.category === item.value),
      )
    : FILTERS;
  const effectiveFilter: Filter =
    filter === "all" || items.some((entry) => entry.category === filter) ? filter : "all";
  const showFilters = !discovery || (items.length > 0 && availableFilters.length > 2);

  const filtered =
    effectiveFilter === "all"
      ? items
      : items.filter((item) => item.category === effectiveFilter);

  let segments: Array<{ key: string; title: string | null; items: ActivityItem[] }>;
  let shownTotal = 0;
  if (discovery) {
    const own = filtered.filter(
      (item) => !item.professionSlug || item.professionSlug === activeProfessionSlug,
    );
    const other = filtered.filter(
      (item) => item.professionSlug && item.professionSlug !== activeProfessionSlug,
    );
    const ownShown = own.slice(0, visibleCount);
    const remaining = Math.max(0, visibleCount - ownShown.length);
    const otherShown = other.slice(0, remaining);
    shownTotal = ownShown.length + otherShown.length;
    segments = [
      { key: "own", title: null, items: ownShown },
      { key: "other", title: "Другие профессии", items: otherShown },
    ].filter((segment) => segment.items.length > 0);
  } else {
    const shown = filtered.slice(0, visibleCount);
    shownTotal = shown.length;
    segments = [{ key: "all", title: null, items: shown }];
  }
  const hasMore = filtered.length > visibleCount;
  const expanded = shownTotal > STEP;

  function changeFilter(next: Filter): void {
    if (next === effectiveFilter) return;
    setFilter(next);
    setVisibleCount(STEP);
  }

  let empty: React.ReactNode = null;
  if (filtered.length === 0) {
    if (guest && (effectiveFilter === "study" || effectiveFilter === "saved")) {
      empty = (
        <div className={styles.empty}>
          <p className={styles.emptyText}>
            <Link className={styles.emptyLink} href="/login?returnTo=%2F">
              Войти, чтобы видеть учёбу и сохранённое
            </Link>
          </p>
        </div>
      );
    } else if (items.length === 0 && effectiveFilter === "all") {
      empty = (
        <div className={styles.empty}>
          <p className={styles.emptyText}>Пока нет действий</p>
          <Link className={styles.emptyLink} href={emptyHref}>
            Выбрать компетенцию
          </Link>
        </div>
      );
    } else {
      empty = (
        <div className={styles.empty}>
          <p className={styles.emptyText}>Пока нет записей</p>
        </div>
      );
    }
  }

  return (
    <section className="hp-actions">
      <div className={styles.root}>
        <h2>{heading}</h2>

        {showFilters ? (
          <div className={styles.filters} role="group" aria-label="Фильтр действий">
            {availableFilters.map((item) => {
              const active = effectiveFilter === item.value;
              return (
                <button
                  className={`${styles.filter}${active ? ` ${styles.filterActive}` : ""}`}
                  type="button"
                  aria-pressed={active}
                  key={item.value}
                  onClick={() => changeFilter(item.value)}
                >
                  {item.label}
                </button>
              );
            })}
          </div>
        ) : null}

        {empty ? (
          empty
        ) : (
          <>
            {segments.map((segment) => (
              <div key={segment.key}>
                {segment.title ? (
                  <h3 className={styles.groupTitle}>{segment.title}</h3>
                ) : null}
                <ul className={styles.list}>
                  {segment.items.map((item) => (
                    <ActivityRow item={item} key={item.key} />
                  ))}
                </ul>
              </div>
            ))}

            {hasMore || expanded ? (
              <div className={styles.moreRow}>
                {hasMore ? (
                  <button
                    className={styles.more}
                    type="button"
                    onClick={() => setVisibleCount((count) => count + STEP)}
                  >
                    Показать ещё
                  </button>
                ) : null}
                {expanded ? (
                  <button
                    className={styles.more}
                    type="button"
                    onClick={() => setVisibleCount(STEP)}
                  >
                    Свернуть
                  </button>
                ) : null}
              </div>
            ) : null}
          </>
        )}
      </div>
    </section>
  );
}
