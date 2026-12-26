// apps/web/src/components/plan/Assessment.tsx
"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { Answers } from "@/lib/assessment";
import { nextMissing, parseProgress } from "@/lib/assessment";

export interface UseAssessmentResult {
  levels: Answers;
  ready: boolean;
  status: string;
  answer: (id: string, level: number) => void;
  clearProgress: () => void;
}

const STATUS_SAVED = "Сохранено в этом браузере";
const STATUS_RESTORED = "Ответы восстановлены";
const STATUS_FAILED = "Ответы только на экране. Проверь настройки и свободное место в браузере.";
const STATUS_IDLE = "Ответы сохраняются в этом браузере";

function safeGetItem(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function safeSetItem(key: string, value: string): boolean {
  try {
    window.localStorage.setItem(key, value);
    return true;
  } catch {
    return false;
  }
}

function safeRemoveItem(key: string): void {
  try {
    window.localStorage.removeItem(key);
  } catch {
    // ignore: nothing else to clean up
  }
}

/**
 * Assessment state hook. The parent must key this component on `storageKey`
 * so that switching scope remounts with fresh state. `ids` must be stable
 * and kept in visual order.
 */
export function useAssessment(
  storageKey: string,
  ids: string[],
  initial: Answers,
  baseline: number,
  readCompleted: () => { levels: Answers; savedAt: string } | null,
): UseAssessmentResult {
  const [levels, setLevels] = useState<Answers>(() => ({ ...initial }));
  const [ready, setReady] = useState(false);
  const [status, setStatus] = useState<string>(STATUS_IDLE);

  const levelsRef = useRef<Answers>(levels);
  // One snapshot per form. The parent remounts on scope changes.
  useEffect(() => {
    const completed = readCompleted();
    const since = Math.max(baseline, Date.parse(completed?.savedAt ?? "") || 0);
    const parsed = parseProgress(safeGetItem(storageKey), ids, since);
    const previous = completed?.levels ?? initial;
    const restored = Object.fromEntries(ids.map(id => [id, parsed?.[id] ?? previous[id]]));
    levelsRef.current = restored;
    setLevels(restored);
    if (parsed) setStatus(STATUS_RESTORED);
    setReady(true);
  }, []);

  const persist = useCallback((next: Answers, key: string): void => {
    const payload = JSON.stringify({ levels: next, savedAt: Date.now() });
    const ok = safeSetItem(key, payload);
    setStatus(ok ? STATUS_SAVED : STATUS_FAILED);
  }, []);

  const answer = useCallback(
    (id: string, level: number): void => {
      const key = storageKey;
      const prev = levelsRef.current;
      const next: Answers = { ...prev, [id]: level };
      levelsRef.current = next;
      setLevels(next);
      persist(next, key);
    },
    [persist, storageKey],
  );

  const clearProgress = useCallback((): void => {
    safeRemoveItem(storageKey);
    setStatus(STATUS_IDLE);
  }, [storageKey]);

  return { levels, ready, status, answer, clearProgress };
}

export interface AssessmentBarProps {
  ids: string[];
  levels: Answers;
  status: string;
  showAll: () => void;
  busy: boolean;
}

function prefersReducedMotion(): boolean {
  try {
    return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  } catch {
    return false;
  }
}

function focusArticle(id: string): void {
  const target = document.getElementById(`assessment-${id}`);
  if (target === null) return;
  target.focus({ preventScroll: true });
  const reduce = prefersReducedMotion();
  if (typeof target.scrollIntoView === "function") {
    target.scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "center" });
  }
}

export function AssessmentBar({ ids, levels, status, showAll, busy }: AssessmentBarProps): React.ReactElement {
  const idsRefCursor = useRef<string | null>(null);
  const total = ids.length;
  let answered = 0;
  for (const id of ids) {
    const value = levels[id];
    if (value !== undefined) answered += 1;
  }
  const missing = Math.max(0, total - answered);
  const allDone = missing === 0 && total > 0;

  const handleSkip = useCallback((): void => {
    if (busy) return;
    const cursor = idsRefCursor.current;
    const next = nextMissing(ids, levels, cursor);
    if (next === undefined) return;
    idsRefCursor.current = next;
    showAll();
    if (typeof window === "undefined") return;
    // Focus after parent switches to the all tab and renders.
    window.requestAnimationFrame(() => {
      window.requestAnimationFrame(() => {
        focusArticle(next);
      });
    });
  }, [busy, ids, levels, showAll]);

  return (
    <div className="assessment-bar" role="region" aria-label="Оценка плана">
      <div className="assessment-bar__row">
        <span className="assessment-bar__count">
          Оценено {answered} из {total}
        </span>
        <span className="assessment-bar__status" aria-live="polite">
          {status}
        </span>
        {allDone ? (
          <button
            type="submit"
            className="assessment-bar__btn"
            disabled={busy}
          >
            К результату
          </button>
        ) : (
          <button
            type="button"
            className="assessment-bar__btn"
            disabled={busy}
            onClick={handleSkip}
          >
            {answered === 0 ? "К вопросу" : "К пропуску · " + missing}
          </button>
        )}
      </div>
      <div className="assessment-bar__track" aria-hidden="true">
        <div
          className="assessment-bar__fill"
          style={{ width: total === 0 ? "0%" : `${Math.round((answered / total) * 100)}%` }}
        />
      </div>
    </div>
  );
}
