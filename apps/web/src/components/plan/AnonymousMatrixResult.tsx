"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { MatrixResult, type MatrixResultData } from "@/components/plan/MatrixResult";
import { PlanStepper } from "@/components/plan/PlanStepper";
import { readMatrixDraft, readMatrixDraftFor } from "@/lib/matrix-draft";
import type { MatrixPreview, MatrixSummary } from "@/lib/matrix";
import type { MarketLookup } from "@/lib/market";

type Preview = MatrixPreview & {
  summary: MatrixSummary | null;
  market: MarketLookup | null;
  marketStatus: "ready" | "demo" | "empty";
};

type State =
  | { status: "loading" }
  | { status: "empty" }
  | { status: "error" }
  | { status: "ready"; preview: Preview; savedAt: string };

/**
 * Результат матрицы без аккаунта.
 *
 * Уровни лежат в localStorage, сводку считает сервер (`POST /api/matrix/preview`).
 * В БД ничего не пишется; «Добавить к изучению» ведёт к регистрации.
 * Профессия и грейд выбирают нужный черновик из гостевой истории.
 */
export function AnonymousMatrixResult({
  profession,
  grade,
}: {
  profession?: string;
  grade?: string;
} = {}) {
  const [state, setState] = useState<State>({ status: "loading" });

  useEffect(() => {
    const draft = profession ? readMatrixDraftFor(profession, grade) : readMatrixDraft();
    if (!draft) {
      setState({ status: "empty" });
      return;
    }
    let cancelled = false;
    fetch("/api/matrix/preview", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        professionSlug: draft.professionSlug,
        gradeCode: draft.gradeCode,
        levels: draft.levels,
        ...(draft.contentVersion ? { contentVersion: draft.contentVersion } : {}),
      }),
    })
      .then(async (response) => {
        if (!response.ok) throw new Error(String(response.status));
        return (await response.json()) as Preview;
      })
      .then((preview) => {
        if (!cancelled) setState({ status: "ready", preview, savedAt: draft.savedAt });
      })
      .catch(() => {
        if (!cancelled) setState({ status: "error" });
      });
    return () => {
      cancelled = true;
    };
  }, [profession, grade]);

  if (state.status === "loading") {
    return <p className="plan-empty">Собираем матрицу…</p>;
  }

  if (state.status !== "ready") {
    return (
      <div className="plan-page">
        <p className="plan-empty">
          {state.status === "empty"
            ? "Матрица ещё не собрана: выбери профессию и грейд, отметь уровни."
            : "Матрица не открылась. Собери её заново — это займёт несколько минут."}
        </p>
        <div className="plan-actions">
          <Link className="button" href="/plan/start">
            Собрать матрицу
          </Link>
          <Link className="button secondary" href="/plan">
            К плану
          </Link>
        </div>
      </div>
    );
  }

  const data = state.preview;
  const latest: MatrixResultData = {
    profession: data.profession,
    grade: data.grade,
    rows: data.rows,
    levels: data.levels,
    stale: data.stale,
    createdAt: state.savedAt,
  };
  const professionHref = `/plan/grade?profession=${data.profession.slug}&grade=${data.grade.code}`;

  return (
    <div className="plan-page">
      <PlanStepper
        current="result"
        links={{
          profession: "/plan/start",
          grade: professionHref,
          assess: `/plan/assess?profession=${data.profession.slug}&grade=${data.grade.code}`,
        }}
      />
      <MatrixResult
        latest={latest}
        summary={data.summary}
        study={{}}
        market={data.market}
        marketStatus={data.marketStatus}
        anonymous
      />
    </div>
  );
}
