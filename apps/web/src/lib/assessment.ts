// apps/web/src/lib/assessment.ts

export type Answers = Record<string, number | undefined>;

const LEVEL_MIN = 0;
const LEVEL_MAX = 4;

/**
 * Collision-free storage key prefix for assessment progress.
 * Parts are encoded as length-prefixed segments so arbitrary characters
 * (including `:` / `|` / empty strings) in inputs cannot collide.
 *
 * Format: axiona.assessment.v1<len>:<owner|->.<len>:<profession>.<len>:<grade>.<len>:<version>
 */
export function progressKey(owner: string | null, profession: string, grade: string, version: string): string {
  const ownerSeg = owner === null ? "-" : `o${owner}`;
  const seg = (s: string): string => `${s.length}:${s}`;
  return `axiona.assessment.v1.${seg(ownerSeg)}.${seg(profession)}.${seg(grade)}.${seg(version)}`;
}

function isValidLevel(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= LEVEL_MIN && value <= LEVEL_MAX;
}

/**
 * Parses a raw localStorage payload for an assessment.
 *
 * Payload shape: { levels: Answers, savedAt: number (epoch ms) }
 * Returns filtered Answers (only allowed ids, integer values 0..4) or null when
 * the payload is malformed, not strictly newer than baseline, or contains no
 * valid entries. Arrays and empty objects are ignored.
 */
export function parseProgress(raw: string | null, ids: string[], baseline: number): Answers | null {
  if (typeof raw !== "string" || raw.length === 0) return null;

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }

  if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) return null;

  const record = parsed as Record<string, unknown>;
  const savedAt = record.savedAt;
  const levels = record.levels;

  if (typeof savedAt !== "number" || !Number.isFinite(savedAt)) return null;
  if (!Number.isFinite(baseline) || savedAt <= baseline) return null;

  if (levels === null || typeof levels !== "object" || Array.isArray(levels)) return null;

  const allowed = new Set<string>(ids);
  const source = levels as Record<string, unknown>;
  const result: Answers = {};
  let count = 0;

  for (const key of Object.keys(source)) {
    if (!allowed.has(key)) continue;
    const value = source[key];
    if (isValidLevel(value)) {
      result[key] = value;
      count += 1;
    }
  }

  if (count === 0) return null;
  return result;
}

/**
 * Returns the next missing id after `after` in visual order, cycling around
 * the list. A value of 0 counts as answered. Returns undefined when all ids
 * are answered (or the id list is empty).
 */
export function nextMissing(ids: string[], levels: Answers, after: string | null): string | undefined {
  const n = ids.length;
  if (n === 0) return undefined;

  const start = after === null ? 0 : ids.indexOf(after) + 1;
  const base = after === null ? 0 : start <= 0 ? 0 : start;

  for (let i = 0; i < n; i += 1) {
    const idx = (base + i) % n;
    const id = ids[idx];
    if (id === undefined) continue;
    const level = levels[id];
    if (level === undefined || !isValidLevel(level)) return id;
  }

  return undefined;
}

/**
 * Собирает ответы формы из нового прогресса или из прошлой матрицы/черновика.
 *
 * Если новый прогресс уже есть, он является единственным источником ответов:
 * отсутствующие в нём вопросы остаются пропущенными. Иначе прошлая матрица
 * или завершённый черновик используются как стартовые значения переоценки.
 */
export function restoreAssessmentLevels(
  ids: string[],
  restored: Answers | null,
  previous: Answers,
): Answers {
  const source = restored ?? previous;
  return Object.fromEntries(ids.map((id) => [id, source[id]]));
}
