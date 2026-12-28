"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { IconAcademicCapOutline, IconArrowRight, IconPlan } from "@/components/icons";
import { SelectMenu } from "./SelectMenu";
import { useHomeState } from "./useHomeState";
import type { DashboardData } from "@/lib/home-server";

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

function assessmentHref(professionSlug: string, gradeCode: string, focus?: string): string {
  const params = new URLSearchParams({ profession: professionSlug, grade: gradeCode });
  if (focus) params.set("focus", focus);
  return `/plan/assess?${params.toString()}`;
}

/**
 * Панель прогресса: слева самооценка и грейд, справа следующий шаг.
 * Все переходы — существующие маршруты; выбор грейда использует тот же
 * POST /api/focus, что и выбор профессии.
 */
export function HomeNextStep({
  data,
  definitions,
}: {
  data: DashboardData;
  definitions: Record<string, string>;
}) {
  const router = useRouter();
  const state = useHomeState(data);
  const [gradeBusy, setGradeBusy] = useState(false);
  const [gradeError, setGradeError] = useState<string | null>(null);

  const hasGrade = state.grade !== null;
  const hasScore = hasGrade && state.levels !== null && state.summary !== null;
  const isStale = state.stale;
  const isAfter = hasScore && state.source !== "progress" && state.summary!.skipped === 0;
  const numerator = isAfter ? state.met ?? 0 : state.summary?.answered ?? 0;
  const denominator = state.total ?? state.summary?.total ?? 0;
  const scaleFilled = isAfter ? state.met ?? 0 : state.summary?.answered ?? 0;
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
        {date ? (
          <p className="hp-score-meta">
            <span className="hp-score-date">{date}</span>
          </p>
        ) : null}
      </>
    );
  } else {
    left = (
      <>
        <div className="hp-left-head hp-left-head--score">
          <p className="hp-panel-label">Самооценка</p>
          {gradeSelect}
        </div>
        <p className="hp-fraction" aria-label={`${numerator} из ${denominator}`}>
          <strong>{numerator}</strong>
          <span aria-hidden="true">/</span>
          <strong>{denominator}</strong>
        </p>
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
          <span>{isAfter ? "На уровне цели" : "Оценено"}</span>
          {date ? <span className="hp-score-date">{date}</span> : null}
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
            href={assessmentHref(
              data.profession.slug,
              state.grade!.code,
              state.interrupted.firstMissing ?? undefined,
            )}
          >
            {done ? "Завершить оценку" : "Продолжить оценку"}
          </Link>
        </div>
      </>
    );
  } else if (state.step) {
    const step = state.step;
    const description =
      step.kind === "gap" && step.competencyId
        ? definitions[step.competencyId]?.trim()
        : step.kind === "stale"
          ? step.reason
          : undefined;
    const resultHref = `/plan/result?profession=${data.profession.slug}&grade=${state.grade!.code}`;
    right = (
      <>
        <p className="hp-panel-label">Следующий шаг</p>
        <h2 className="hp-panel-title">{step.title}</h2>
        {description ? <p className="hp-panel-desc">{description}</p> : null}
        {step.kind === "gap" ? (
          <p className="hp-step-meta">
            <span>Сейчас {step.current}</span>
            <IconArrowRight />
            <span>Цель {step.target}</span>
          </p>
        ) : null}
        <div className="hp-panel-actions">
          {step.kind === "gap" ? (
            <Link className="button hp-primary" href={step.cta.href}>
              <span>Изучить</span>
              <IconAcademicCapOutline />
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
