"use client";

import Link from "next/link";
import { useState } from "react";
import {
  IconAcademicCapOutline,
  IconChevronDown,
  IconPlan,
  IconStar,
} from "@/components/icons";
import type { ActivityItem } from "@/lib/home-activity";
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

/**
 * Лента действий: готовая логика приходит снаружи, компонент отвечает только
 * за фильтр, порцию из 4 свежих записей, строки, сравнение и пустые состояния.
 */
export function ActivityFeed({
  items,
  guest,
  emptyHref,
}: {
  items: ActivityItem[];
  guest: boolean;
  emptyHref: string;
}) {
  const [filter, setFilter] = useState<Filter>("all");
  const [visibleCount, setVisibleCount] = useState(STEP);

  const filtered =
    filter === "all" ? items : items.filter((item) => item.category === filter);
  const shown = filtered.slice(0, visibleCount);
  const hasMore = filtered.length > visibleCount;
  const expanded = shown.length > STEP;

  function changeFilter(next: Filter): void {
    if (next === filter) return;
    setFilter(next);
    setVisibleCount(STEP);
  }

  let empty: React.ReactNode = null;
  if (filtered.length === 0) {
    if (guest && (filter === "study" || filter === "saved")) {
      empty = (
        <div className={styles.empty}>
          <p className={styles.emptyText}>
            <Link className={styles.emptyLink} href="/login?returnTo=%2F">
              Войти, чтобы видеть учёбу и сохранённое
            </Link>
          </p>
        </div>
      );
    } else if (items.length === 0 && filter === "all") {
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
        <h2>Мои действия</h2>

        <div className={styles.filters} role="group" aria-label="Фильтр действий">
          {FILTERS.map((item) => {
            const active = filter === item.value;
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

        {empty ? (
          empty
        ) : (
          <>
            <ul className={styles.list}>
              {shown.map((item) => (
                <li className={styles.item} key={item.key}>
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
                      {item.detail ? (
                        <span className={styles.detail}>{item.detail}</span>
                      ) : null}
                    </span>
                  </Link>

                  {item.comparison ? (
                    <div className={styles.comparison}>
                      <p className={styles.total}>
                        <span>На уровне цели</span>{" "}
                        <span className={styles.nowrap}>
                          {item.comparison.before} → {item.comparison.after} из{" "}
                          {item.comparison.total}
                        </span>
                      </p>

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
                                  <span
                                    className={`${styles.changeValues} ${trend}`}
                                  >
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
              ))}
            </ul>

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
