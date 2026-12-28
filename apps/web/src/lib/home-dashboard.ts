/**
 * Расчёты персональной главной: продолжение прерванной оценки, следующий
 * шаг после матрицы и счётчики «оценено / пропущено».
 *
 * Чистый модуль без Next.js, БД и localStorage: его проверяют unit-тесты,
 * а сервер и клиент используют одни и те же правила.
 */

import type { Answers } from "./assessment.ts";
import { isMatrixContentVersionCompatible } from "./matrix-compat.ts";
import { orderRows, type Demand, type Row } from "./result-order.ts";

const PROGRESS_PREFIX = "axiona.assessment.v1.";

export type HomeAssessmentSource = "progress" | "matrix" | "draft" | "none";

export interface HomeAssessmentFreshness {
  source: HomeAssessmentSource;
  currentVersion: string;
  matrixStale?: boolean;
  draftContentVersion?: string | null;
}

/**
 * Единое правило свежести для персональной главной.
 *
 * Матрица аккаунта приносит признак с сервера (он посчитан тем же правилом),
 * гостевая — проверяется здесь. Запись без версии устаревшая.
 */
export function isHomeAssessmentStale(input: HomeAssessmentFreshness): boolean {
  if (input.source === "matrix") return input.matrixStale === true;
  if (input.source === "draft") {
    return !isMatrixContentVersionCompatible(input.draftContentVersion, input.currentVersion);
  }
  return false;
}

export interface ProgressKeyParts {
  owner: string | null;
  profession: string;
  grade: string;
  version: string;
}

/**
 * Разбирает ключ прогресса, собранный `progressKey()`.
 *
 * Формат: префикс + сегменты «длина:значение» через точку. Длины позволяют
 * пережить любые символы в идентификаторах и версии, не теряя однозначности.
 */
export function parseProgressKey(key: string): ProgressKeyParts | null {
  if (!key.startsWith(PROGRESS_PREFIX)) return null;
  let pos = PROGRESS_PREFIX.length;
  const segment = (): string | null => {
    const colon = key.indexOf(":", pos);
    if (colon <= pos) return null;
    const length = Number(key.slice(pos, colon));
    if (!Number.isInteger(length) || length < 0) return null;
    const start = colon + 1;
    const end = start + length;
    if (end > key.length) return null;
    const value = key.slice(start, end);
    pos = end;
    return value;
  };
  const ownerRaw = segment();
  if (ownerRaw === null) return null;
  if (key[pos] !== ".") return null;
  pos += 1;
  const profession = segment();
  if (profession === null || key[pos] !== ".") return null;
  pos += 1;
  const grade = segment();
  if (grade === null || key[pos] !== ".") return null;
  pos += 1;
  const version = segment();
  if (version === null || pos !== key.length) return null;

  let owner: string | null;
  if (ownerRaw === "-") owner = null;
  else if (ownerRaw.startsWith("o")) owner = ownerRaw.slice(1);
  else return null;

  return { owner, profession, grade, version };
}

export interface ProgressPayload {
  levels: Answers;
  savedAt: number;
}

/** Разбор записи прогресса без привязки к конкретному грейду. */
export function parseProgressPayload(raw: string | null): ProgressPayload | null {
  if (typeof raw !== "string" || raw.length === 0) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }
  if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) return null;
  const record = parsed as Record<string, unknown>;
  if (typeof record.savedAt !== "number" || !Number.isFinite(record.savedAt)) return null;
  if (record.levels === null || typeof record.levels !== "object" || Array.isArray(record.levels)) {
    return null;
  }
  const levels: Answers = {};
  for (const [id, value] of Object.entries(record.levels as Record<string, unknown>)) {
    if (typeof value === "number" && Number.isInteger(value) && value >= 0 && value <= 4) {
      levels[id] = value;
    }
  }
  if (Object.keys(levels).length === 0) return null;
  return { levels, savedAt: record.savedAt };
}

export interface AssessmentSummary {
  total: number;
  answered: number;
  skipped: number;
  firstMissing: string | null;
}

/**
 * Счётчики самооценки. Ноль — полноценный ответ; пропуск — только отсутствие
 * значения. Поэтому «пропущено» никогда не смешивается с «не владею».
 */
export function summarizeAssessment(
  ids: string[],
  levels: Record<string, number | undefined>,
): AssessmentSummary {
  let answered = 0;
  let firstMissing: string | null = null;
  for (const id of ids) {
    const value = levels[id];
    if (typeof value === "number") answered += 1;
    else if (firstMissing === null) firstMissing = id;
  }
  return {
    total: ids.length,
    answered,
    skipped: ids.length - answered,
    firstMissing,
  };
}

export interface ProgressEntry {
  parts: ProgressKeyParts;
  levels: Answers;
  savedAt: number;
}

export interface GradeScope {
  code: string;
  requirementIds: string[];
}

export interface InterruptedScope {
  owner: string | null;
  professionSlug: string;
  version: string;
  grades: GradeScope[];
  preferredGrade?: string | null;
}

export interface InterruptedAssessment extends AssessmentSummary {
  gradeCode: string;
  levels: Answers;
  savedAt: number;
}

/**
 * Выбирает прерванную оценку в пределах профессии и владельца.
 *
 * Грейд из фокуса важнее более свежей записи по другому грейду; если фокуса
 * нет, берём последнюю сохранённую запись. Чужие ответы и ответы другой
 * профессии не участвуют.
 */
export function selectInterruptedAssessment(
  entries: ProgressEntry[],
  scope: InterruptedScope,
): InterruptedAssessment | null {
  const gradeIds = new Map(scope.grades.map((grade) => [grade.code, new Set(grade.requirementIds)]));
  const candidates: Array<InterruptedAssessment & { order: number }> = [];

  for (const entry of entries) {
    if (entry.parts.owner !== scope.owner) continue;
    if (entry.parts.profession !== scope.professionSlug) continue;
    if (entry.parts.version !== scope.version) continue;
    const allowed = gradeIds.get(entry.parts.grade);
    if (!allowed) continue;

    const levels: Answers = {};
    for (const [id, value] of Object.entries(entry.levels)) {
      if (allowed.has(id)) levels[id] = value;
    }
    const ids = scope.grades.find((grade) => grade.code === entry.parts.grade)?.requirementIds ?? [];
    const summary = summarizeAssessment(ids, levels);
    if (summary.answered === 0) continue;
    candidates.push({
      gradeCode: entry.parts.grade,
      levels,
      savedAt: entry.savedAt,
      ...summary,
      order: candidates.length,
    });
  }

  if (candidates.length === 0) return null;

  if (scope.preferredGrade) {
    const preferred = candidates.filter((candidate) => candidate.gradeCode === scope.preferredGrade);
    if (preferred.length > 0) {
      preferred.sort((a, b) => b.savedAt - a.savedAt || a.order - b.order);
      return preferred[0]!;
    }
  }

  candidates.sort((a, b) => b.savedAt - a.savedAt || a.order - b.order);
  return candidates[0]!;
}

export type NextStepKind = "gap" | "all-met" | "stale" | "incomplete";

export interface NextStepInput {
  professionSlug: string;
  gradeCode: string;
  gradeTitle: string;
  rows: Row[];
  levels: Record<string, number | undefined>;
  /** Только пригодные для сравнения данные: малая выборка сюда не попадает. */
  market?: Record<string, Demand> | null;
  marketDemo?: boolean;
  stale?: boolean;
}

export interface NextStep {
  kind: NextStepKind;
  eyebrow: string;
  title: string;
  reason: string;
  cta: { label: string; href: string };
  secondary?: { label: string; href: string };
  competencyId?: string;
  current?: number;
  target?: number;
  gap?: number;
  /** Сколько ещё требований имеют такой же максимальный разрыв. */
  tied?: number;
  onlyGap?: boolean;
  /** Реальное требование целевого уровня из матрицы. */
  targetDescriptor?: string;
  demand?: { mentions: number; sample: number; demo: boolean };
  met?: number;
  total?: number;
}

export type HomeProgressStatus = "completed" | "draft" | "incomplete" | "stale";

/** Статус самооценки для панели прогресса: завершена, черновик, пропуски или устарела. */
export function homeProgressStatus(input: {
  hasScore: boolean;
  stale: boolean;
  source: HomeAssessmentSource;
  skipped: number | null | undefined;
}): HomeProgressStatus | null {
  if (!input.hasScore) return null;
  if (input.stale) return "stale";
  if (input.source === "progress") return "draft";
  if ((input.skipped ?? 0) > 0) return "incomplete";
  return "completed";
}

/**
 * Рекомендации «Что изучить» допустимы только по завершённой актуальной
 * самооценке без пропусков: черновик и устаревшие ответы их не дают.
 */
export function canRecommendNextStudy(input: {
  stale: boolean;
  source: HomeAssessmentSource;
  summary: AssessmentSummary | null | undefined;
}): boolean {
  if (input.stale || input.source === "progress") return false;
  return input.summary !== null && input.summary !== undefined && input.summary.skipped === 0;
}

export interface MarketShareInput {
  mentions: number;
  sample: number;
  share: number | null;
}

/** Доля рынка в процентах; при отсутствии знаменателя или доли — null, не 0. */
export function marketSharePercent(item: MarketShareInput): number | null {
  if (typeof item.share !== "number" || !Number.isFinite(item.share)) return null;
  if (!Number.isFinite(item.sample) || item.sample <= 0) return null;
  return Math.round(item.share * 100);
}

function query(path: string, pairs: Array<[string, string]>): string {
  const params = new URLSearchParams(pairs);
  return `${path}?${params.toString()}`;
}

/**
 * Одно правило следующего действия после матрицы.
 *
 * По умолчанию — самый большой разрыв; при равенстве работает порядок
 * `orderRows` (название). Частота вакансий только добавляет факт к причине,
 * но не подменяет цель грейда и не пересчитывает самооценку.
 */
export function pickNextStep(input: NextStepInput): NextStep {
  const { professionSlug, gradeCode, gradeTitle } = input;
  const assessHref = query("/plan/assess", [
    ["profession", professionSlug],
    ["grade", gradeCode],
  ]);
  const resultHref = query("/plan/result", [
    ["profession", professionSlug],
    ["grade", gradeCode],
  ]);
  const gradeHref = query("/plan/grade", [["profession", professionSlug]]);
  const schemaHref = `/professions/${professionSlug}`;
  const openSchema = { label: "Открыть схему", href: schemaHref };

  if (input.stale) {
    return {
      kind: "stale",
      eyebrow: "Нужна переоценка",
      title: "Требования изменились",
      reason: "После последней оценки требования профессии изменились. Уровни не переносим автоматически — обнови оценку.",
      cta: { label: "Обновить оценку", href: assessHref },
      secondary: openSchema,
    };
  }

  const ids = input.rows.map((row) => row.id);
  const summary = summarizeAssessment(ids, input.levels);
  if (summary.skipped > 0) {
    return {
      kind: "incomplete",
      eyebrow: "Оценка не завершена",
      title: "Остались пропуски",
      reason: `Оценено ${summary.answered} из ${summary.total}, пропущено ${summary.skipped}. Заверши оценку, чтобы выбрать следующий шаг.`,
      cta: {
        label: "Продолжить оценку",
        href: query("/plan/assess", [
          ["profession", professionSlug],
          ["grade", gradeCode],
          ["resume", "1"],
        ]),
      },
      secondary: openSchema,
    };
  }

  const ordered = orderRows(
    input.rows,
    input.levels as Record<string, number>,
    input.market ?? null,
    "gap",
  );
  const next = ordered.find((row) => row.gap > 0);
  const total = ordered.length;
  const met = ordered.filter((row) => row.gap === 0).length;

  if (!next) {
    return {
      kind: "all-met",
      eyebrow: "Следующий шаг",
      title: "Требования грейда закрыты",
      reason: `По самооценке закрыто ${met} из ${total} требований грейда «${gradeTitle}». Это твой ответ, а не подтверждённый уровень.`,
      cta: { label: "Сравнить грейды", href: gradeHref },
      secondary: openSchema,
      met,
      total,
    };
  }

  const gaps = ordered.filter((row) => row.gap > 0);
  const onlyGap = gaps.length === 1;
  const tied = ordered.filter((row) => row.id !== next.id && row.gap === next.gap).length;
  const targetDescriptor =
    next.descriptors[String(next.targetLevel) as "1" | "2" | "3" | "4"]?.trim() || undefined;
  const demand = next.demand
    ? { mentions: next.demand.mentions, sample: next.demand.sample, demo: input.marketDemo === true }
    : undefined;
  const marketFact = demand
    ? ` В ${demand.demo ? "демо-выборке" : "вакансиях HH"} компетенцию упоминают в ${demand.mentions} из ${demand.sample} вакансий.`
    : "";
  const gapLabel = onlyGap
    ? "Единственный разрыв"
    : tied > 0
      ? "Один из равных разрывов"
      : "Самый большой разрыв";

  return {
    kind: "gap",
    eyebrow: "Следующий шаг",
    title: next.title,
    reason: `${gapLabel}: сейчас ${next.current}, цель ${next.targetLevel}, разрыв — ${next.gap}.${marketFact}`,
    cta: { label: "Открыть компетенцию", href: `/professions/${professionSlug}/${next.id}` },
    secondary: { label: "Вся матрица", href: resultHref },
    competencyId: next.id,
    current: next.current,
    target: next.targetLevel,
    gap: next.gap,
    tied,
    onlyGap,
    ...(targetDescriptor ? { targetDescriptor } : {}),
    ...(demand ? { demand } : {}),
    met,
    total,
  };
}
