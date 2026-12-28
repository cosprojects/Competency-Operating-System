// apps/web/src/components/plan/Assessment.tsx
"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { Answers } from "@/lib/assessment";
import { nextMissing, parseProgress, restoreAssessmentLevels } from "@/lib/assessment";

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
    const restored = restoreAssessmentLevels(ids, parsed, previous);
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

function stickyTopInset(): number {
  const bar = document.querySelector<HTMLElement>(".assessment-bar");
  if (!bar) return 16;
  const style = window.getComputedStyle(bar);
  if (style.position !== "sticky" && style.position !== "fixed") return 16;
  const top = Number.parseFloat(style.top) || 0;
  return top + bar.getBoundingClientRect().height + 16;
}

function bottomNavInset(): number {
  const nav = document.querySelector<HTMLElement>(".mobile-nav-bar");
  if (!nav) return 16;
  const style = window.getComputedStyle(nav);
  const rect = nav.getBoundingClientRect();
  if ((style.position !== "fixed" && style.position !== "sticky") || rect.height <= 0) return 16;
  return rect.height + 16;
}

/**
 * Фокусирует первый незаполненный вопрос и ставит его в видимую область
 * между закреплённой панелью прогресса и мобильной навигацией.
 */
export function focusAssessmentQuestion(id: string): void {
  const target = document.getElementById(`assessment-${id}`);
  if (target === null) return;
  target.focus({ preventScroll: true });
  const reduce = prefersReducedMotion();
  const topInset = stickyTopInset();
  const bottomInset = bottomNavInset();
  const viewport = window.innerHeight;
  const available = Math.max(0, viewport - topInset - bottomInset);
  const rect = target.getBoundingClientRect();
  const targetTop = window.scrollY + rect.top;
  const desired =
    rect.height <= available
      ? targetTop - topInset - Math.max(0, (available - rect.height) / 2)
      : targetTop - topInset;
  const maxScroll = Math.max(0, document.documentElement.scrollHeight - viewport);
  window.scrollTo({
    top: Math.min(Math.max(0, desired), maxScroll),
    behavior: reduce ? "auto" : "smooth",
  });
}

/** Все ответы уже есть, но оценка не отправлена — ведём к завершению. */
export function focusAssessmentCompletion(): void {
  const button = document.querySelector<HTMLButtonElement>(
    '.assessment-bar__btn[type="submit"]',
  );
  if (!button) return;
  button.focus({ preventScroll: true });
  const reduce = prefersReducedMotion();
  if (typeof button.scrollIntoView === "function") {
    button.scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "nearest" });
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
        focusAssessmentQuestion(next);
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
