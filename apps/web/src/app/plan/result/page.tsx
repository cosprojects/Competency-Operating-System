import type { Metadata } from "next";
import Link from "next/link";
import { AnonymousMatrixResult } from "@/components/plan/AnonymousMatrixResult";
import { MatrixResult } from "@/components/plan/MatrixResult";
import { PendingMatrixGate } from "@/components/plan/PendingMatrixGate";
import { PlanStepper } from "@/components/plan/PlanStepper";
import { ViewEvent } from "@/components/ViewEvent";
import { getCurrentUser } from "@/lib/auth";
import { readFocus } from "@/lib/focus-server";
import { getLatestMatrix, getMatrixRun, loadStudyProgress } from "@/lib/matrix-server";
import { matrixContentVersion, summarizeMatrix } from "@/lib/matrix";
import { getProfessionMarketLookup, isMarketDemo } from "@/lib/market";
import { NOINDEX_NOFOLLOW } from "@/lib/seo";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  ...NOINDEX_NOFOLLOW,
  title: "План — матрица компетенций",
};

function MissingResult({ text, loginHref }: { text: string; loginHref?: string }) {
  return (
    <div className="plan-page">
      <div className="plan-empty-block">
        <h1>Оценка не найдена</h1>
        <p>{text}</p>
        <div className="plan-actions">
          {loginHref ? (
            <Link className="button" href={loginHref}>
              Войти
            </Link>
          ) : (
            <Link className="button" href="/plan/start">
              Собрать матрицу
            </Link>
          )}
          <Link className="button secondary" href="/">
            На главную
          </Link>
        </div>
      </div>
    </div>
  );
}

/**
 * Результат матрицы.
 *
 * Без аккаунта матрица живёт в localStorage: сводку считает `/api/matrix/preview`,
 * «Добавить к изучению» ведёт к регистрации. После входа `PendingMatrixGate`
 * сохраняет черновик из браузера и страница перерисовывается уже из БД.
 *
 * `?run=` открывает только оценку владельца: чужой идентификатор не подменяется
 * последней матрицей. `?profession=&grade=` выбирает пару, в том числе из
 * гостевой истории черновиков.
 */
export default async function PlanResultPage({
  searchParams,
}: {
  searchParams: Promise<{ run?: string; profession?: string; grade?: string }>;
}) {
  const { run, profession: requestedProfession, grade: requestedGrade } = await searchParams;
  const user = await getCurrentUser();
  const focus = await readFocus(user);

  if (!user) {
    if (run) {
      return (
        <MissingResult
          text="История оценок хранится в аккаунте. Войди, чтобы открыть эту оценку."
          loginHref={`/login?returnTo=${encodeURIComponent(`/plan/result?run=${run}`)}`}
        />
      );
    }
    const profession = requestedProfession ?? focus?.professionSlug;
    const grade = requestedGrade ?? (requestedProfession ? undefined : focus?.gradeCode);
    return <AnonymousMatrixResult profession={profession} grade={grade} />;
  }

  let latest = null;
  if (run) {
    latest = await getMatrixRun(user.id, run);
    if (!latest) {
      return (
        <MissingResult text="Такой оценки нет в твоём аккаунте. Открой матрицу из главной или собери новую." />
      );
    }
  } else if (requestedProfession) {
    latest = await getLatestMatrix(user.id, {
      professionSlug: requestedProfession,
      ...(requestedGrade ? { gradeCode: requestedGrade } : {}),
    });
    if (!latest) {
      return (
        <MissingResult text="Для этой профессии и грейда оценки пока нет. Собери матрицу или выбери другую профессию." />
      );
    }
  } else {
    latest = await getLatestMatrix(
      user.id,
      focus
        ? {
            professionSlug: focus.professionSlug,
            ...(focus.gradeCode ? { gradeCode: focus.gradeCode } : {}),
          }
        : {},
    );
    if (!latest) {
      return (
        <div className="plan-page">
          <PendingMatrixGate contentVersion={matrixContentVersion} />
        </div>
      );
    }
  }

  const titles = Object.fromEntries(latest.rows.map((row) => [row.id, row.title]));
  const summary = summarizeMatrix(latest.grade.requirements, latest.levels, titles);
  const study = await loadStudyProgress(
    user.id,
    latest.rows.map((row) => row.id),
  );
  const market = getProfessionMarketLookup(latest.profession.slug);

  return (
    <div className="plan-page">
      <ViewEvent name="matrix_view" props={{ profession_slug: latest.profession.slug, grade_code: latest.grade.code }} />
      <PlanStepper
        current="result"
        links={{
          profession: "/plan/start",
          grade: `/plan/grade?profession=${latest.profession.slug}&grade=${latest.grade.code}`,
          assess: `/plan/assess?profession=${latest.profession.slug}&grade=${latest.grade.code}`,
        }}
      />
      <MatrixResult
        latest={latest}
        summary={summary}
        study={study}
        market={market}
        marketStatus={isMarketDemo() ? "demo" : "ready"}
      />
    </div>
  );
}
