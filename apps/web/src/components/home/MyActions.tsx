"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { listMatrixDrafts, type MatrixDraft } from "@/lib/matrix-draft";
import { orderRows } from "@/lib/result-order";
import { useHomeState } from "./useHomeState";
import type { DashboardData } from "@/lib/home-server";

import { ActivityFeed } from "./ActivityFeed";
import { activityDate, compareAssessments } from "@/lib/home-activity";

function assessmentHref(professionSlug: string, gradeCode: string, focus?: string): string {
  const params = new URLSearchParams({ profession: professionSlug, grade: gradeCode });
  if (focus) params.set("focus", focus);
  return `/plan/assess?${params.toString()}`;
}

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

/**
 * «Мои действия» и «Что изучить»: реальные события по всем ролям и две
 * доступные компетенции ниже цели. Главный шаг не повторяется.
 */
export function MyActions({ data }: { data: DashboardData }) {
  const state = useHomeState(data);
  const [drafts, setDrafts] = useState<MatrixDraft[] | null>(null);

  useEffect(() => {
    if (data.userId) {
      setDrafts(null);
      return;
    }
    setDrafts(listMatrixDrafts());
  }, [data.userId]);

  const professionTitles = new Map(data.chooser.map((item) => [item.slug, item.title]));
  const items = [...data.activity];
  if (state.interrupted) {
    const { savedAt, gradeCode, firstMissing, answered, total } = state.interrupted;
    items.push({
      key: "progress:" + gradeCode, timestamp: savedAt, date: activityDate(savedAt),
      category: "assessment", label: "Черновик · " + (state.grade?.title ?? gradeCode),
      title: data.profession.title,
      detail: "Оценено " + answered + " из " + total + " · Продолжить",
      href: assessmentHref(data.profession.slug, gradeCode, firstMissing ?? undefined),
    });
  }
  if (!data.userId) for (const draft of drafts ?? []) {
    const pair = draft.professionSlug + "|" + draft.gradeCode;
    const title = professionTitles.get(draft.professionSlug);
    const gradeTitle = data.gradeTitles[pair];
    if (!title || !gradeTitle) continue;
    const timestamp = Date.parse(draft.savedAt);
    const grade = draft.professionSlug === data.profession.slug
      ? data.grades.find(g => g.code === draft.gradeCode) : undefined;
    const comparison = grade && compareAssessments(grade.rows, draft, draft.previous, data.contentVersion);
    const stale = draft.contentVersion && draft.contentVersion !== data.contentVersion;
    items.push({
      key: "guest:" + pair, timestamp, date: activityDate(timestamp),
      category: "assessment", label: "Самооценка · " + gradeTitle, title,
      href: "/plan/result?" + new URLSearchParams({ profession: draft.professionSlug, grade: draft.gradeCode }),
      detail: stale ? "Требования изменились" : !comparison && grade
        ? "На уровне цели " + metFromRows(grade.rows, draft.levels).met + " из " + grade.rows.length : undefined,
      comparison,
    });
  }
  items.sort((a,b) => b.timestamp - a.timestamp);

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

  const studyIsStale =
    state.step?.kind === "stale" ||
    (state.source === "matrix" && data.matrix?.stale === true);
  const activeGrade = state.grade;
  if (activeGrade && state.levels) {
    // При наличии уровней — только реально ниже цели; stale и пропуски не участвуют,
    // произвольными строками список не дополняем.
    if (!studyIsStale) {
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
  } else if (activeGrade) {
    for (const row of activeGrade.rows) addStudy(row.id, row.title);
  }
  if (!state.levels && study.length < 2) {
    for (const id of data.market.available) addStudy(id, titleById.get(id));
  }

  return (
    <div>
      <ActivityFeed items={items} guest={!data.userId} emptyHref={`/professions/${data.profession.slug}`} />

      {study.length > 0 ? (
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
