"use client";

import Link from "next/link";
import { assessmentHref } from "@/lib/assessment-links";
import { canRecommendNextStudy } from "@/lib/home-dashboard";
import { isMatrixDraftCompatible } from "@/lib/matrix-draft";
import { orderRows } from "@/lib/result-order";
import type { HomeState } from "./useHomeState";
import type { DashboardData } from "@/lib/home-server";

import { ActivityFeed } from "./ActivityFeed";
import { activityDate, compareAssessments, type ActivityItem } from "@/lib/home-activity";

function metFromRows(
  rows: Array<{ id: string; targetLevel: number }>,
  levels: Record<string, number | undefined>,
): { met: number; total: number } {
  return {
    met: rows.filter((row) => {
      const level = levels[row.id];
      return typeof level === "number" && level >= row.targetLevel;
    }).length,
    total: rows.length,
  };
}

/** Реальные события главной: серверные действия и локальные черновики. */
export function buildHomeActivityItems(data: DashboardData, state: HomeState): ActivityItem[] {
  const professionTitles = new Map(data.chooser.map((item) => [item.slug, item.title]));
  const items = [...data.activity];
  if (state.interrupted) {
    const { savedAt, gradeCode, answered, total, skipped } = state.interrupted;
    const done = skipped === 0;
    items.push({
      key: "progress:" + gradeCode, timestamp: savedAt, date: activityDate(savedAt),
      category: "assessment", label: "Черновик · " + (state.grade?.title ?? gradeCode),
      title: data.profession.title, professionSlug: data.profession.slug,
      detail: "Оценено " + answered + " из " + total + " · " + (done ? "Завершить" : "Продолжить"),
      href: assessmentHref(data.profession.slug, gradeCode, { resume: true }),
    });
  }
  if (!data.userId) for (const draft of state.allDrafts) {
    const pair = draft.professionSlug + "|" + draft.gradeCode;
    const title = professionTitles.get(draft.professionSlug);
    const gradeTitle = data.gradeTitles[pair];
    if (!title || !gradeTitle) continue;
    const timestamp = Date.parse(draft.savedAt);
    const grade = draft.professionSlug === data.profession.slug
      ? data.grades.find(g => g.code === draft.gradeCode) : undefined;
    const comparison = grade && compareAssessments(grade.rows, draft, draft.previous, data.contentVersion);
    const stale = !isMatrixDraftCompatible(draft, data.contentVersion);
    const answered = grade
      ? grade.rows.filter((row) => typeof draft.levels[row.id] === "number").length
      : null;
    items.push({
      key: "guest:" + pair, timestamp, date: activityDate(timestamp),
      category: "assessment", label: "Самооценка · " + gradeTitle, title,
      professionSlug: draft.professionSlug,
      href: "/plan/result?" + new URLSearchParams({ profession: draft.professionSlug, grade: draft.gradeCode }),
      detail: stale ? "Требования изменились" : !comparison && grade
        ? answered === grade.rows.length
          ? "На уровне цели по самооценке " + metFromRows(grade.rows, draft.levels).met + " из " + grade.rows.length
          : "Оценено " + answered + " из " + grade.rows.length
        : undefined,
      comparison,
    });
  }
  items.sort((a,b) => b.timestamp - a.timestamp);
  return items;
}

/**
 * «Мои действия» и «Что изучить» для прежних состояний, а для первого
 * экрана — только реальная история без пустых фильтров и случайных тем.
 */
export function MyActions({
  data,
  state,
  variant = "default",
  items: providedItems,
}: {
  data: DashboardData;
  state: HomeState;
  variant?: "default" | "discovery";
  items?: ActivityItem[];
}) {
  const items = providedItems ?? buildHomeActivityItems(data, state);
  if (variant === "discovery" && items.length === 0) return null;

  const available = new Set(data.market.available);
  const titleById = new Map<string, string>();
  for (const grade of data.grades) {
    for (const row of grade.rows) {
      if (!titleById.has(row.id)) titleById.set(row.id, row.title);
    }
  }
  const study: Array<{ id: string; title: string }> = [];
  const studySeen = new Set<string>();
  const addStudy = (id: string, title: string | undefined) => {
    if (study.length >= 2 || studySeen.has(id) || id === state.mainStepId || !available.has(id) || !title) {
      return;
    }
    studySeen.add(id);
    study.push({ id, title });
  };

  const studyIsStale = state.stale;
  const activeGrade = state.grade;
  const canRecommend = canRecommendNextStudy({
    stale: studyIsStale,
    source: state.source,
    summary: state.summary,
  });
  if (activeGrade && state.levels) {
    // При наличии уровней — только реально ниже цели; stale и пропуски не участвуют,
    // произвольными строками список не дополняем.
    if (canRecommend) {
      const known: Record<string, number> = {};
      for (const row of activeGrade.rows) {
        const level = state.levels[row.id];
        if (typeof level === "number") known[row.id] = level;
      }
      const ordered = orderRows(
        activeGrade.rows.filter((row) => known[row.id] !== undefined),
        known,
        data.marketLookup,
        "gap",
      );
      for (const row of ordered) {
        if (row.gap > 0) addStudy(row.id, row.title);
      }
    }
  } else if (activeGrade && canRecommend) {
    for (const row of activeGrade.rows) addStudy(row.id, row.title);
  }
  if (!state.levels && study.length < 2) {
    for (const id of data.market.available) addStudy(id, titleById.get(id));
  }

  return (
    <div className={variant === "discovery" ? "hp-discovery-history" : undefined}>
      <ActivityFeed
        items={items}
        guest={!data.userId}
        emptyHref={`/professions/${data.profession.slug}`}
        activeProfessionSlug={variant === "discovery" ? data.profession.slug : undefined}
      />

      {variant === "default" && study.length > 0 ? (
        <section className="hp-study" aria-labelledby="hp-study-title">
          <h2 className="hp-study-title" id="hp-study-title">
            Что изучить
          </h2>
          <ul className="hp-study-list">
            {study.map((item) => (
              <li key={item.id}>
                <Link href={`/professions/${data.profession.slug}/${item.id}`}>{item.title}</Link>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  );
}
