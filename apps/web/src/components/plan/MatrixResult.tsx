import { ResultExplorer } from "./ResultExplorer";
import Link from "next/link";
import type { StudyProgress } from "@/lib/matrix-server";
import type { MatrixLevel, MatrixRequirement, MatrixRow, MatrixSummary } from "@/lib/matrix";
import type { MarketLookup } from "@/lib/market";

/** Минимум, который нужен результату: подходит и снимку из БД, и предпросмотру без аккаунта. */
export interface MatrixResultData {
  profession: { slug: string; title: string };
  grade: { code: string; title: string; requirements: MatrixRequirement[] };
  rows: MatrixRow[];
  levels: Record<string, MatrixLevel>;
  stale: boolean;
  createdAt?: Date | string;
}

export function MatrixResult({
  latest,
  summary,
  study,
  market = null,
  marketStatus = "ready",
  anonymous = false,
}: {
  latest: MatrixResultData;
  summary: MatrixSummary | null;
  study: Record<string, StudyProgress>;
  /** Рынок P0 для профессии; null — профессия вне P0 или данных мало. */
  market?: MarketLookup | null;
  /** demo — явная плашка, чтобы синтетические числа не приняли за рынок. */
  marketStatus?: "ready" | "demo" | "empty";
  /** Матрица собрана без аккаунта: живёт в браузере, добавление в «Изучаю» — после входа. */
  anonymous?: boolean;
}) {
  const reassessHref = `/plan/assess?profession=${latest.profession.slug}&grade=${latest.grade.code}`;
  const created = latest.createdAt ? new Date(latest.createdAt) : null;
  const createdLabel =
    created && !Number.isNaN(created.getTime())
      ? created.toLocaleDateString("ru-RU", { day: "numeric", month: "long", year: "numeric" })
      : null;

  return (
    <div className="plan-result">
      <header className="plan-page-head">
        <div className="plan-result-head-row">
          <div>
            <p className="mx-role">{latest.profession.title} · Грейд «{latest.grade.title}»</p>
            <h1>Твоя матрица</h1>
            {createdLabel ? <p className="mx-date">Оценка от {createdLabel}</p> : null}
          </div>
          {!latest.stale ? (
            <Link className="button secondary small" href={reassessHref}>Переоценить</Link>
          ) : null}
        </div>
        {!latest.stale && summary ? (
          <p className="mx-summary">По самооценке закрыто <strong>{summary.met} из {summary.total}</strong> требований.</p>
        ) : null}
      </header>
      {latest.stale ? (
        <section aria-label="Нужна переоценка">
          <p className="plan-warning">
            Требования изменились. Уровни не переносим автоматически, поэтому прежний счёт
            и рекомендации не показываем. Пройди самооценку заново — прошлая оценка сохранится.
          </p>
          <div className="plan-actions">
            <Link className="button" href={reassessHref}>Обновить оценку</Link>
          </div>
        </section>
      ) : (
        <ResultExplorer rows={latest.rows} levels={latest.levels} slug={latest.profession.slug}
          study={study} market={marketStatus === "empty" ? null : market}
          demo={marketStatus === "demo"} anonymous={anonymous} />
      )}
      {anonymous && !latest.stale && <p className="mx-account">
        Матрица сохранена в этом браузере. <Link href="/register?returnTo=%2Fplan%2Fresult">Создать аккаунт</Link>, чтобы продолжить на другом устройстве.
      </p>}
      <Link href="/plan">← К плану</Link>
    </div>
  );
}
