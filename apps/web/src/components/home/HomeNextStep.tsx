"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { IconArrowRight, IconPlan } from "@/components/icons";
import { SelectMenu } from "./SelectMenu";
import type { HomeState } from "./useHomeState";
import type { DashboardData } from "@/lib/home-server";
import { assessmentHref } from "@/lib/assessment-links";
import { homeProgressStatus, type HomeProgressStatus } from "@/lib/home-dashboard";

function plural(count: number, forms: [string, string, string]): string {
  const mod10 = count % 10;
  const mod100 = count % 100;
  if (mod10 === 1 && mod100 !== 11) return forms[0];
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 10 || mod100 >= 20)) return forms[1];
  return forms[2];
}

function formatShortDate(value: string | null): string | null {
  if (!value) return null;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleDateString("ru-RU", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  });
}

const STATUS_LABELS: Record<HomeProgressStatus, string> = {
  completed: "Оценка завершена",
  draft: "Черновик",
  incomplete: "Остались пропуски",
  stale: "Требования изменились",
};

/**
 * Панель прогресса: слева самооценка и грейд, справа следующий шаг.
 * Все переходы — существующие маршруты; выбор грейда использует тот же
 * POST /api/focus, что и выбор профессии.
 */
export function HomeNextStep({
  data,
  definitions,
  state,
}: {
  data: DashboardData;
  definitions: Record<string, string>;
  state: HomeState;
}) {
  const router = useRouter();
  const [gradeBusy, setGradeBusy] = useState(false);
  const [gradeError, setGradeError] = useState<string | null>(null);

  const hasGrade = state.grade !== null;
  const hasScore = hasGrade && state.levels !== null && state.summary !== null;
  const isStale = state.stale;
  const status = homeProgressStatus({
    hasScore,
    stale: isStale,
    source: state.source,
    skipped: state.summary?.skipped,
  });
  const completed = status === "completed";
  const answered = state.summary?.answered ?? 0;
  const met = state.met ?? 0;
  const denominator = state.total ?? state.summary?.total ?? 0;
  const scaleFilled = completed ? met : answered;
  const date = formatShortDate(state.date);

  async function changeGrade(code: string): Promise<void> {
    if (!code || gradeBusy) return;
    setGradeBusy(true);
    setGradeError(null);
    try {
      const response = await fetch("/api/focus", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ professionSlug: data.profession.slug, gradeCode: code }),
      });
      if (!response.ok) {
        const payload = (await response.json().catch(() => null)) as { error?: string } | null;
        throw new Error(payload?.error ?? "Грейд не выбрался");
      }
      router.push("/");
      router.refresh();
    } catch (cause) {
      setGradeError(
        cause instanceof Error
          ? cause.message
          : "Грейд не выбрался. Проверь соединение и попробуй ещё раз.",
      );
    } finally {
      setGradeBusy(false);
    }
  }

  const gradeSelect = hasGrade ? (
    <SelectMenu
      ariaLabel="Грейд"
      value={state.gradeCode ?? ""}
      disabled={gradeBusy}
      options={data.grades.map((grade) => ({ value: grade.code, label: grade.title }))}
      onChange={(code) => void changeGrade(code)}
    />
  ) : null;

  let left: React.ReactNode;
  if (!hasGrade) {
    left = (
      <>
        <p className="hp-panel-label">Цель</p>
        <p className="hp-panel-empty">Грейд не выбран</p>
      </>
    );
  } else if (!hasScore) {
    left = (
      <>
        <div className="hp-left-head">
          <p className="hp-panel-label">Самооценка</p>
          {gradeSelect}
        </div>
        <p className="hp-grade-count">
          {state.grade!.rows.length}{" "}
          {plural(state.grade!.rows.length, ["компетенция", "компетенции", "компетенций"])}
        </p>
      </>
    );
  } else if (isStale) {
    left = (
      <>
        <div className="hp-left-head">
          <p className="hp-panel-label">Самооценка</p>
          {gradeSelect}
        </div>
        <p className="hp-score-meta">
          <span className="hp-status hp-status--warn" data-home-status="stale">
            {STATUS_LABELS.stale}
          </span>
          {date ? <span className="hp-score-date">{date}</span> : null}
          {state.grade ? (
            <span className="hp-score-grade">Грейд «{state.grade.title}»</span>
          ) : null}
        </p>
      </>
    );
  } else if (completed) {
    left = (
      <>
        <div className="hp-left-head hp-left-head--score">
          <p className="hp-panel-label">Самооценка</p>
          {gradeSelect}
        </div>
        <div className="hp-metrics">
          <div className="hp-metric" data-home-metric="answered">
            <span className="hp-metric-label">Оценено</span>
            <span className="hp-fraction" aria-label={`${answered} из ${denominator}`}>
              <strong>{answered}</strong>
              <span aria-hidden="true">/</span>
              <strong>{denominator}</strong>
            </span>
          </div>
          <div className="hp-metric hp-metric--goal" data-home-metric="met">
            <span className="hp-metric-label">На уровне цели</span>
            <span className="hp-fraction" aria-label={`${met} из ${denominator}`}>
              <strong>{met}</strong>
              <span aria-hidden="true">/</span>
              <strong>{denominator}</strong>
            </span>
          </div>
        </div>
        <div
          className="hp-scale"
          style={{ gridTemplateColumns: `repeat(${Math.max(1, denominator)}, minmax(0, 1fr))` }}
          aria-hidden="true"
        >
          {Array.from({ length: Math.max(1, denominator) }, (_, index) => (
            <i className={index < scaleFilled ? "is-filled" : ""} key={index} />
          ))}
        </div>
        <p className="hp-score-meta">
          <span className="hp-status hp-status--complete" data-home-status="completed">
            {STATUS_LABELS.completed}
          </span>
          {date ? <span className="hp-score-date">{date}</span> : null}
          {state.grade ? (
            <span className="hp-score-grade">Грейд «{state.grade.title}»</span>
          ) : null}
        </p>
      </>
    );
  } else {
    left = (
      <>
        <div className="hp-left-head hp-left-head--score">
          <p className="hp-panel-label">Самооценка</p>
          {gradeSelect}
        </div>
        <div className="hp-metric" data-home-metric="answered">
          <span className="hp-metric-label">Оценено</span>
          <span className="hp-fraction" aria-label={`${answered} из ${denominator}`}>
            <strong>{answered}</strong>
            <span aria-hidden="true">/</span>
            <strong>{denominator}</strong>
          </span>
        </div>
        <div
          className="hp-scale"
          style={{ gridTemplateColumns: `repeat(${Math.max(1, denominator)}, minmax(0, 1fr))` }}
          aria-hidden="true"
        >
          {Array.from({ length: Math.max(1, denominator) }, (_, index) => (
            <i className={index < scaleFilled ? "is-filled" : ""} key={index} />
          ))}
        </div>
        <p className="hp-score-meta">
          <span
            className={`hp-status ${
              status === "draft" ? "hp-status--muted" : "hp-status--warn"
            }`}
            data-home-status={status}
          >
            {status ? STATUS_LABELS[status] : ""}
          </span>
          {date ? <span className="hp-score-date">{date}</span> : null}
          {state.grade ? (
            <span className="hp-score-grade">Грейд «{state.grade.title}»</span>
          ) : null}
        </p>
      </>
    );
  }

  let right: React.ReactNode;
  if (!hasGrade) {
    right = (
      <>
        <p className="hp-panel-label">С чего начать</p>
        <h2 className="hp-panel-title">Определи свой уровень</h2>
        <div className="hp-panel-actions">
          <Link className="button hp-primary" href={`/plan/grade?profession=${data.profession.slug}`}>
            Выбрать грейд
          </Link>
        </div>
      </>
    );
  } else if (!hasScore) {
    right = (
      <>
        <p className="hp-panel-label">Самооценка</p>
        <div className="hp-panel-actions">
          <Link
            className="button hp-primary"
            href={assessmentHref(data.profession.slug, state.grade!.code)}
          >
            Начать оценку
          </Link>
        </div>
      </>
    );
  } else if (state.interrupted) {
    const nextRow = state.interrupted.firstMissing
      ? state.grade!.rows.find((row) => row.id === state.interrupted!.firstMissing)
      : undefined;
    const done = state.interrupted.skipped === 0;
    const description = state.interrupted.firstMissing
      ? definitions[state.interrupted.firstMissing]?.trim()
      : undefined;
    right = (
      <>
        <p className="hp-panel-label">Следующий шаг</p>
        <h2 className="hp-panel-title">
          {nextRow ? nextRow.title : "Осталось завершить"}
        </h2>
        {description ? <p className="hp-panel-desc">{description}</p> : null}
        <div className="hp-panel-actions">
          <Link
            className="button hp-primary"
            href={assessmentHref(data.profession.slug, state.grade!.code, { resume: true })}
          >
            {done ? "Завершить оценку" : "Продолжить оценку"}
          </Link>
        </div>
      </>
    );
  } else if (state.step) {
    const step = state.step;
    const resultHref = `/plan/result?profession=${data.profession.slug}&grade=${state.grade!.code}`;
    right = (
      <>
        <p className="hp-panel-label">{step.eyebrow}</p>
        <h2 className="hp-panel-title">{step.title}</h2>
        {step.reason ? <p className="hp-panel-desc">{step.reason}</p> : null}
        {step.kind === "gap" && step.targetDescriptor ? (
          <p className="hp-step-requirement">
            <span className="hp-step-requirement-label">Цель {step.target}:</span>{" "}
            {step.targetDescriptor}
          </p>
        ) : null}
        {step.kind === "gap" ? (
          <p className="hp-step-meta">
            <span>Сейчас {step.current}</span>
            <IconArrowRight />
            <span>Цель {step.target}</span>
          </p>
        ) : null}
        <div className="hp-panel-actions">
          {step.kind === "gap" ? (
            <Link
              className="button hp-primary"
              href={step.cta.href}
              aria-label={`Открыть компетенцию «${step.title}»`}
            >
              <span>{step.cta.label}</span>
              <IconArrowRight />
            </Link>
          ) : (
            <Link className="button hp-primary" href={step.cta.href}>
              {step.cta.label}
            </Link>
          )}
          <Link className="hp-text-link" href={resultHref}>
            <IconPlan />
            <span>Матрица</span>
          </Link>
        </div>
      </>
    );
  } else {
    right = (
      <>
        <p className="hp-panel-label">Самооценка</p>
        <div className="hp-panel-actions">
          <Link
            className="button hp-primary"
            href={assessmentHref(data.profession.slug, state.grade!.code)}
          >
            Начать оценку
          </Link>
        </div>
      </>
    );
  }

  return (
    <section className="hp-panel" aria-label="Самооценка и следующий шаг">
      <div className="hp-panel-left">
        {left}
        {gradeError ? (
          <p className="hp-panel-error" role="alert">
            {gradeError}
          </p>
        ) : null}
        {state.isGuest ? <p className="hp-browser-note">В этом браузере</p> : null}
      </div>
      <div className="hp-panel-right">{right}</div>
    </section>
  );
}
