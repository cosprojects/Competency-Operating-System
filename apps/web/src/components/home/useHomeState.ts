"use client";

import { useEffect, useState } from "react";
import {
  isHomeAssessmentStale,
  parseProgressKey,
  parseProgressPayload,
  pickNextStep,
  selectInterruptedAssessment,
  summarizeAssessment,
  type AssessmentSummary,
  type InterruptedAssessment,
  type NextStep,
  type ProgressEntry,
} from "@/lib/home-dashboard";
import { orderAssessmentRows } from "@/lib/assessment-order";
import { listMatrixDrafts, readMatrixDraftFor, type MatrixDraft } from "@/lib/matrix-draft";
import type { DashboardData, DashboardGrade } from "@/lib/home-server";

export interface HomeState {
  interrupted: InterruptedAssessment | null;
  guestDraft: MatrixDraft | null;
  grade: DashboardGrade | null;
  gradeCode: string | null;
  levels: Record<string, number | undefined> | null;
  summary: AssessmentSummary | null;
  date: string | null;
  step: NextStep | null;
  mainStepId: string | null;
  met: number | null;
  total: number | null;
  isGuest: boolean;
  source: "progress" | "matrix" | "draft" | "none";
  stale: boolean;
  /** localStorage прочитан для текущего пользователя/роли — до этого экран не выбираем. */
  restored: boolean;
  /** Все гостевые оценки в браузере, включая другие профессии. */
  allDrafts: MatrixDraft[];
}

function readOwnProgress(userId: string | null, data: DashboardData): ProgressEntry[] {
  const entries: ProgressEntry[] = [];
  try {
    for (let index = 0; index < window.localStorage.length; index += 1) {
      const key = window.localStorage.key(index);
      if (!key) continue;
      const parts = parseProgressKey(key);
      if (!parts || parts.owner !== userId) continue;
      if (parts.profession !== data.profession.slug || parts.version !== data.contentVersion) continue;
      const payload = parseProgressPayload(window.localStorage.getItem(key));
      if (!payload) continue;
      entries.push({ parts, levels: payload.levels, savedAt: payload.savedAt });
    }
  } catch {
    // Хранилище недоступно — работаем без локального прогресса.
  }
  return entries;
}

/**
 * Локальное состояние главной: незавершённая оценка и гостевой черновик.
 * Серверные данные активной профессии не смешиваются с чужими ролями.
 */
export function useHomeState(data: DashboardData): HomeState {
  const [interrupted, setInterrupted] = useState<InterruptedAssessment | null>(null);
  const [guestDraft, setGuestDraft] = useState<MatrixDraft | null>(null);
  const [allDrafts, setAllDrafts] = useState<MatrixDraft[]>([]);
  const [restoredScope, setRestoredScope] = useState<string | null>(null);

  const explicitGrade = data.focus.gradeCode ?? null;
  const scope = `${data.userId ?? "guest"}:${data.profession.slug}:${explicitGrade ?? ""}:${data.activeGradeCode ?? ""}`;

  useEffect(() => {
    let drafts: MatrixDraft[] = [];
    if (!data.userId) {
      try {
        drafts = listMatrixDrafts();
      } catch {
        drafts = [];
      }
      // Явно выбранный грейд не подменяем черновиком другого грейда.
      setGuestDraft(
        readMatrixDraftFor(
          data.profession.slug,
          explicitGrade ?? data.activeGradeCode ?? undefined,
        ),
      );
    } else {
      setGuestDraft(null);
    }
    setAllDrafts(drafts);
    const entries = readOwnProgress(data.userId, data).filter(
      (entry) => explicitGrade === null || entry.parts.grade === explicitGrade,
    );
    const selected = selectInterruptedAssessment(entries, {
      owner: data.userId,
      professionSlug: data.profession.slug,
      version: data.contentVersion,
      grades: data.grades.map((grade) => ({
        code: grade.code,
        requirementIds: orderAssessmentRows(grade.rows).map((row) => row.id),
      })),
      preferredGrade: explicitGrade ?? data.activeGradeCode,
    });
    setInterrupted(selected);
    setRestoredScope(scope);
  }, [data, explicitGrade, scope]);

  const matrix = data.matrix;
  const gradeCode =
    interrupted?.gradeCode ?? matrix?.gradeCode ?? guestDraft?.gradeCode ?? data.activeGradeCode ?? null;
  const grade = gradeCode ? data.grades.find((item) => item.code === gradeCode) ?? null : null;
  const source: HomeState["source"] = interrupted
    ? "progress"
    : matrix
      ? "matrix"
      : guestDraft
        ? "draft"
        : "none";
  const stale = isHomeAssessmentStale({
    source,
    currentVersion: data.contentVersion,
    ...(matrix ? { matrixStale: matrix.stale } : {}),
    ...(guestDraft ? { draftContentVersion: guestDraft.contentVersion } : {}),
  });
  const levels = interrupted?.levels ?? matrix?.levels ?? guestDraft?.levels ?? null;
  const summary = levels && grade
    ? summarizeAssessment(
        grade.rows.map((row) => row.id),
        levels,
      )
    : null;
  const date = interrupted
    ? new Date(interrupted.savedAt).toISOString()
    : matrix
      ? matrix.createdAt
      : guestDraft
        ? guestDraft.savedAt
        : null;

  let step: NextStep | null = null;
  if (grade && levels && !interrupted) {
    step = pickNextStep({
      professionSlug: data.profession.slug,
      gradeCode: grade.code,
      gradeTitle: grade.title,
      rows: grade.rows,
      levels,
      market: data.marketLookup,
      marketDemo: data.marketDemo,
      stale,
    });
  }

  const met =
    grade && levels
      ? grade.rows.filter((row) => {
          const level = levels[row.id];
          return typeof level === "number" && level >= row.targetLevel;
        }).length
      : null;
  const total = grade ? grade.rows.length : null;

  return {
    interrupted,
    guestDraft,
    grade,
    gradeCode,
    levels,
    summary,
    date,
    step,
    mainStepId: interrupted ? interrupted.firstMissing : step?.competencyId ?? null,
    met,
    total,
    isGuest: data.userId === null,
    source,
    stale,
    restored: restoredScope === scope,
    allDrafts,
  };
}
