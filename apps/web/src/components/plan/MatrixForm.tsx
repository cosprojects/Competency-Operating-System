"use client";

import { LevelGuide } from "./LevelGuide";
import {
  AssessmentBar,
  focusAssessmentCompletion,
  focusAssessmentQuestion,
  useAssessment,
} from "./Assessment";
import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Eyebrow } from "@/components/ui/Eyebrow";
import { SkillLevel } from "@/components/ui/SkillLevel";
import { nextMissing } from "@/lib/assessment";
import {
  assessmentGroupTitle,
  groupAssessmentRows,
} from "@/lib/assessment-order";
import {
  isMatrixDraftCompatible,
  readMatrixDraft,
  writeMatrixDraft,
} from "@/lib/matrix-draft";
import { rememberFocus } from "@/lib/focus-client";
import type { MatrixRow } from "@/lib/matrix";

const LEVELS = [0, 1, 2, 3, 4] as const;
const LEVEL_LABEL: Record<number, string> = {
  0: "Не владею",
  1: "Осведомлённость",
  2: "Умение",
  3: "Экспертиза",
  4: "Лидерство",
};

type Tab = "all" | "core" | "professional";

export function MatrixForm({
  professionSlug,
  professionTitle,
  gradeCode,
  gradeTitle,
  gradeScope,
  rows,
  focusedId,
  initialLevels,
  storageKey,
  contentVersion,
  baseline,
  isAuthed,
  previousStale = false,
  resume = false,
}: {
  professionSlug: string;
  professionTitle: string;
  gradeCode: string;
  gradeTitle: string;
  gradeScope: string;
  rows: MatrixRow[];
  focusedId?: string;
  storageKey: string;
  contentVersion: string;
  baseline: number;
  initialLevels: Record<string, number>;
  /** false — оценка без аккаунта: уровни остаются в браузере, в БД не пишутся. */
  isAuthed: boolean;
  /** Последняя оценка аккаунта относится к другой версии требований. */
  previousStale?: boolean;
  /** Продолжение прерванной оценки: сохранить порядок и перейти к первому пропуску. */
  resume?: boolean;
}) {
  const router = useRouter();
  const [tab, setTab] = useState<Tab>("all");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [staleDraft, setStaleDraft] = useState(false);
  const resumeHandledRef = useRef(false);

  useEffect(() => {
    if (isAuthed) {
      setStaleDraft(false);
      return;
    }
    const draft = readMatrixDraft();
    setStaleDraft(
      Boolean(
        draft &&
          draft.professionSlug === professionSlug &&
          draft.gradeCode === gradeCode &&
          !isMatrixDraftCompatible(draft, contentVersion),
      ),
    );
  }, [isAuthed, professionSlug, gradeCode, contentVersion]);

  const groups = useMemo(() => {
    return groupAssessmentRows(rows);
  }, [rows]);
  const ids = useMemo(() => groups.flatMap(([, items]) => items.map(row => row.id)), [groups]);
  const { levels, answer, ready, status, clearProgress } = useAssessment(
    storageKey, ids, initialLevels, baseline, () => {
      if (isAuthed) return null;
      const draft = readMatrixDraft();
      return draft &&
        draft.professionSlug === professionSlug &&
        draft.gradeCode === gradeCode &&
        isMatrixDraftCompatible(draft, contentVersion)
        ? draft
        : null;
    },
  );
  const complete = ids.length > 0 && ids.every(id => levels[id] !== undefined);
  const count = (items: MatrixRow[]) => items.filter(row => levels[row.id] !== undefined).length + "/" + items.length;
  const core = groups.find(([key]) => key === "core")?.[1] ?? [];
  const professional = groups.find(([key]) => key === "professional")?.[1] ?? [];
  const visibleGroups = groups.filter(([key]) => {
    if (tab === "all") return true;
    return key === tab;
  });

  // Автоматический переход к первому пропуску — один раз после восстановления.
  // Ответы и ререндеры больше не двигают страницу.
  useEffect(() => {
    if (!resume || !ready || resumeHandledRef.current) return;
    resumeHandledRef.current = true;
    const target = nextMissing(ids, levels, null);
    const frame = window.requestAnimationFrame(() => {
      if (!target) {
        focusAssessmentCompletion();
        return;
      }
      setTab("all");
      window.requestAnimationFrame(() => focusAssessmentQuestion(target));
    });
    return () => window.cancelAnimationFrame(frame);
  }, [ids, levels, ready, resume]);
  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (busy || !ready) return;
    if (!complete) {
      setError("Заполни все компетенции: «Не владею» — тоже ответ.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const payload = Object.fromEntries(rows.map((row) => [row.id, levels[row.id] ?? 0]));
      if (!isAuthed) {
        const saved = writeMatrixDraft({
          contentVersion,
          professionSlug,
          gradeCode,
          levels: payload,
          savedAt: new Date().toISOString(),
        });
        if (!saved) throw new Error("Браузер не сохранил матрицу. Проверь свободное место и разреши хранение данных. Ответы остались на экране.");
        await rememberFocus(professionSlug, gradeCode);
        clearProgress();
        router.push(
          `/plan/result?profession=${encodeURIComponent(professionSlug)}&grade=${encodeURIComponent(gradeCode)}`,
        );
        return;
      }
      const response = await fetch("/api/matrix", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ professionSlug, gradeCode, contentVersion, levels: payload }),
      });
      if (!response.ok) {
        const data = (await response.json().catch(() => null)) as { error?: string } | null;
        throw new Error(data?.error ?? "Матрица не сохранилась");
      }
      clearProgress();
      router.push(
        `/plan/result?profession=${encodeURIComponent(professionSlug)}&grade=${encodeURIComponent(gradeCode)}`,
      );
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Матрица не сохранилась. Попробуй ещё раз — отметки остались на экране.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="plan-form" onSubmit={submit}>
      <header className="plan-page-head">
        <Eyebrow>План · самооценка</Eyebrow>
        <h1>Оцени свои компетенции</h1>
        <p className="plan-lead">
          {professionTitle} · {gradeTitle}. Отметь текущий уровень по требованиям грейда. Это
          самооценка, а не аттестация.
        </p>
      </header>
      {previousStale || staleDraft ? (
        <p className="plan-warning" role="status">
          Требования изменились. Прошлые ответы не переносим автоматически — отметь уровни заново.
        </p>
      ) : null}

      <AssessmentBar ids={ids} levels={levels} status={error ?? status}
        showAll={() => setTab("all")} busy={!ready || busy} />
      <div className="plan-tabs" role="tablist" aria-label="Группы компетенций">
        <button
          className={`plan-tab${tab === "all" ? " is-active" : ""}`}
          type="button"
          role="tab"
          aria-selected={tab === "all"}
          onClick={() => setTab("all")}
        >
          Все <span>{count(rows)}</span>
        </button>
        <button
          className={`plan-tab${tab === "core" ? " is-active" : ""}`}
          type="button"
          role="tab"
          aria-selected={tab === "core"}
          onClick={() => setTab("core")}
        >
          Ядро <span>{count(core)}</span>
        </button>
        <button
          className={`plan-tab${tab === "professional" ? " is-active" : ""}`}
          type="button"
          role="tab"
          aria-selected={tab === "professional"}
          onClick={() => setTab("professional")}
        >
          Профессиональные <span>{count(professional)}</span>
        </button>
      </div>

      {visibleGroups.map(([key, groupRows]) => {
        const label = assessmentGroupTitle(key);
        return (
          <section className="plan-group" key={key} aria-labelledby={`plan-group-${key}`}>
            <div className="plan-group-head">
              <h2 id={`plan-group-${key}`}>{label}</h2>
              <span className="small muted">{groupRows.length} компетенций</span>
            </div>
            {groupRows.map((row) => {
              const value = levels[row.id];
              return (
                <article id={`assessment-${row.id}`} tabIndex={-1} aria-label={row.title} className="plan-row" key={row.id}>
                  <div className="plan-row-head">
                    <h3>{row.title}</h3>
                    <div className="plan-row-target">
                      <span className="plan-row-target-label">Цель {row.targetLevel}</span>
                      <SkillLevel level={row.targetLevel} label={`Цель ${row.targetLevel} из 4`} />
                    </div>
                  </div>
                  <p className="plan-row-definition">{row.definition}</p>
                  <LevelGuide descriptors={row.descriptors} focused={focusedId === row.id} />
                  <fieldset disabled={busy || !ready} className="plan-levels" aria-label={`Уровень: ${row.title}`}>
                    <legend className="sr-only">Текущий уровень</legend>
                    {LEVELS.map((level) => (
                      <label
                        className={`plan-level${value === level ? " is-selected" : ""}`}
                        data-level={level}
                        key={level}
                      >
                        <input
                          type="radio"
                          name={`level-${row.id}`}
                          value={level}
                          checked={value === level}
                          onChange={() => { setError(null); answer(row.id, level); }}
                        />
                        <span className="plan-level-code">{level}</span>
                        <span className="plan-level-label">{LEVEL_LABEL[level]}</span>
                      </label>
                    ))}
                  </fieldset>
                  {value !== undefined ? (
                    <p className="plan-descriptor">
                      <span className="plan-descriptor-dot" data-level={value} aria-hidden="true" />
                      <span>
                        {value > 0
                          ? row.descriptors[String(value) as "1" | "2" | "3" | "4"]
                          : "Пока не владею — это честный старт"}
                      </span>
                    </p>
                  ) : null}
                </article>
              );
            })}
          </section>
        );
      })}

      <p className="small muted">
        {isAuthed
          ? "В аккаунте матрица появится после перехода к результату."
          : "До входа ответы доступны только в этом браузере."}
      </p>
    </form>
  );
}
