/**
 * Черновик матрицы в браузере до входа.
 *
 * Незарегистрированный человек может пройти самооценку: уровни лежат только
 * в localStorage и никуда не отправляются. В аккаунт матрица попадает после
 * входа/регистрации — тогда `PendingMatrixGate` сохраняет черновик через API.
 *
 * Последняя оценка лежит под старым ключом (совместимость), а история по
 * парам «профессия + грейд» — рядом. Смена профессии не затирает прежнюю
 * оценку: её можно открыть снова.
 */

import { isMatrixContentVersionCompatible } from "./matrix-compat.ts";

export const MATRIX_DRAFT_KEY = "axiona.matrixDraft.v1";
export const MATRIX_HISTORY_KEY = "axiona.matrixHistory.v1";
export const MATRIX_HISTORY_LIMIT = 20;

export interface MatrixDraft {
  professionSlug: string;
  gradeCode: string;
  levels: Record<string, number>;
  savedAt: string;
  contentVersion?: string;
  previous?: Omit<MatrixDraft, "previous">;
}

/**
 * Черновик совместим только при известной версии, которая совпадает с текущей.
 * Используется перед переносом гостевой матрицы в аккаунт и перед подстановкой
 * прошлых ответов в новую самооценку.
 */
export function isMatrixDraftCompatible(
  draft: Pick<MatrixDraft, "contentVersion"> | null | undefined,
  contentVersion: string,
): boolean {
  return draft != null && isMatrixContentVersionCompatible(draft.contentVersion, contentVersion);
}

function isLevel(value: unknown): value is number {
  return value === 0 || value === 1 || value === 2 || value === 3 || value === 4;
}

function parseDraft(value: unknown, includePrevious = true): MatrixDraft | null {
  if (value === null || typeof value !== "object" || Array.isArray(value)) return null;
  const parsed = value as Partial<MatrixDraft>;
  if (typeof parsed.professionSlug !== "string" || typeof parsed.gradeCode !== "string") return null;
  if (!parsed.levels || typeof parsed.levels !== "object") return null;
  const levels: Record<string, number> = {};
  for (const [key, level] of Object.entries(parsed.levels)) {
    if (isLevel(level)) levels[key] = level;
  }
  if (Object.keys(levels).length === 0) return null;
  return {
    professionSlug: parsed.professionSlug,
    gradeCode: parsed.gradeCode,
    levels,
    ...(typeof parsed.contentVersion === "string" ? { contentVersion: parsed.contentVersion } : {}),
    ...(includePrevious && parsed.previous ? { previous: parseDraft(parsed.previous, false) ?? undefined } : {}),
    savedAt: typeof parsed.savedAt === "string" ? parsed.savedAt : new Date(0).toISOString(),
  };
}

function timeOf(draft: MatrixDraft): number {
  const value = Date.parse(draft.savedAt);
  return Number.isFinite(value) ? value : 0;
}

export function draftPairKey(professionSlug: string, gradeCode: string): string {
  return `${professionSlug}|${gradeCode}`;
}

/**
 * Кладёт оценку в историю: одна запись на пару «профессия + грейд», свежие
 * сверху, старые сверх лимита отбрасываются. Чистая функция для тестов.
 */
export function upsertDraftInHistory(
  history: MatrixDraft[],
  draft: MatrixDraft,
  limit = MATRIX_HISTORY_LIMIT,
): MatrixDraft[] {
  const key = draftPairKey(draft.professionSlug, draft.gradeCode);
  const rest = history.filter((item) => draftPairKey(item.professionSlug, item.gradeCode) !== key);
  return [draft, ...rest]
    .sort((a, b) => timeOf(b) - timeOf(a))
    .slice(0, Math.max(1, limit));
}

/** Ищет оценку в истории; без грейда — самую свежую по профессии. */
export function pickDraftFromHistory(
  history: MatrixDraft[],
  professionSlug: string,
  gradeCode?: string,
): MatrixDraft | null {
  const matches = history
    .filter(
      (draft) =>
        draft.professionSlug === professionSlug &&
        (gradeCode === undefined || draft.gradeCode === gradeCode),
    )
    .sort((a, b) => timeOf(b) - timeOf(a));
  return matches[0] ?? null;
}

function readHistory(): MatrixDraft[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(MATRIX_HISTORY_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const drafts = parsed.map(item => parseDraft(item)).filter((draft): draft is MatrixDraft => draft !== null);
    return drafts.sort((a, b) => timeOf(b) - timeOf(a)).slice(0, MATRIX_HISTORY_LIMIT);
  } catch {
    return [];
  }
}

function writeHistory(history: MatrixDraft[]): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(MATRIX_HISTORY_KEY, JSON.stringify(history));
  } catch {
    // История — дополнение к последней оценке; её потеря не должна ломать сохранение.
  }
}

export function readMatrixDraft(): MatrixDraft | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(MATRIX_DRAFT_KEY);
    if (!raw) return null;
    return parseDraft(JSON.parse(raw) as unknown);
  } catch {
    return null;
  }
}

/** Последняя оценка для конкретной профессии (и грейда, если он известен). */
export function readMatrixDraftFor(professionSlug: string, gradeCode?: string): MatrixDraft | null {
  const latest = readMatrixDraft();
  const fromLatest =
    latest &&
    latest.professionSlug === professionSlug &&
    (gradeCode === undefined || latest.gradeCode === gradeCode)
      ? latest
      : null;
  const fromHistory = pickDraftFromHistory(readHistory(), professionSlug, gradeCode);
  if (!fromLatest) return fromHistory;
  if (!fromHistory) return fromLatest;
  return timeOf(fromHistory) > timeOf(fromLatest) ? fromHistory : fromLatest;
}

export interface GuestMatrixDraft {
  draft: MatrixDraft | null;
  stale: boolean;
}

/**
 * Гостевой черновик точной пары «профессия + грейд»: совместимый можно
 * переносить в форму, несовместимый только включает предупреждение.
 */
export function resolveGuestMatrixDraft(
  professionSlug: string,
  gradeCode: string,
  contentVersion: string,
): GuestMatrixDraft {
  const draft = readMatrixDraftFor(professionSlug, gradeCode);
  if (!draft) return { draft: null, stale: false };
  if (!isMatrixDraftCompatible(draft, contentVersion)) return { draft: null, stale: true };
  return { draft, stale: false };
}

/** Все сохранённые в браузере оценки, свежие сверху. */
export function listMatrixDrafts(): MatrixDraft[] {
  const latest = readMatrixDraft();
  const history = readHistory();
  const merged = latest ? upsertDraftInHistory(history, latest) : history;
  return merged.slice().sort((a, b) => timeOf(b) - timeOf(a));
}

export function writeMatrixDraft(draft: MatrixDraft): boolean {
  if (typeof window === "undefined") return false;
  const previous = readMatrixDraftFor(draft.professionSlug, draft.gradeCode);
  if (previous) {
    // Прошлый снимок сохраняем даже при смене версии: это исторические данные.
    // Сравнение динамики всё равно отклонит разные версии в compareAssessments.
    const { professionSlug, gradeCode, contentVersion, levels, savedAt } = previous;
    draft = {
      ...draft,
      previous: {
        professionSlug,
        gradeCode,
        ...(contentVersion ? { contentVersion } : {}),
        levels,
        savedAt,
      },
    };
  }
  let saved = false;
  try {
    window.localStorage.setItem(MATRIX_DRAFT_KEY, JSON.stringify(draft));
    saved = true;
  } catch {
    return false;
  }
  writeHistory(upsertDraftInHistory(readHistory(), draft));
  return saved;
}

export function clearMatrixDraft(): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.removeItem(MATRIX_DRAFT_KEY);
  } catch {
    // см. writeMatrixDraft
  }
}
