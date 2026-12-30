/**
 * DS-09.6 · Версии, коды причин и явная политика выбора следующей учебной цели.
 *
 * Модуль детерминирован: никаких LLM-вызовов, сети, времени из окружения,
 * случайности и чтения пользовательских данных. Дата расчёта передаётся
 * явно в `computedAt`, а интервалы D1/D7/D30 остаются гипотезами до пилота.
 */

export const SELECTION_INPUT_SCHEMA_VERSION = "ds09.6-input/1";
export const SELECTION_DECISION_VERSION = "ds09.6-decision/1";
export const SELECTION_POLICY_VERSION = "ds09.6-policy/1.0";

export const VARIANT_KINDS = ["diagnostic", "practice", "transfer", "retention"] as const;
export type TaskVariantKind = (typeof VARIANT_KINDS)[number];

export const SELECTION_BRANCHES = [
  "resume_draft",
  "repeat_error",
  "retry_without_hint",
  "cold_start",
  "practice",
  "transfer",
  "consolidation",
  "expert_review",
] as const;
export type SelectionBranch = (typeof SELECTION_BRANCHES)[number];

export const SELECTION_OUTCOMES = ["selected", "no_action", "await_expert_review"] as const;
export type SelectionOutcome = (typeof SELECTION_OUTCOMES)[number];

export const SELECTION_REASON_CODES = [
  // Итог выбора
  "SELECTED",
  "NO_ACTION",
  "NO_OBJECTIVES",
  "NO_ADMISSIBLE_OBJECTIVES",
  "ALL_OBJECTIVES_MASTERED",
  "INSUFFICIENT_TIME",
  "NO_AVAILABLE_TASK",
  "AWAITING_EXPERT_REVIEW",

  // Ветки выбора
  "BRANCH_RESUME_DRAFT",
  "BRANCH_REPEATED_ERROR",
  "BRANCH_RETRY_WITHOUT_HINT",
  "BRANCH_COLD_START",
  "BRANCH_PRACTICE",
  "BRANCH_TRANSFER",
  "BRANCH_CONSOLIDATION",
  "BRANCH_EXPERT_REVIEW",

  // Допуск цели
  "OBJECTIVE_INVALID",
  "OBJECTIVE_DUPLICATE_CONFLICT",
  "OBJECTIVE_OLD_VERSION",
  "PROFESSION_MISMATCH",
  "GRADE_MISMATCH",
  "OBJECTIVE_BLOCKED",
  "OBJECTIVE_NOT_READY",
  "PLACEHOLDER_ID_NOT_ALLOWED",
  "MATERIAL_UNCONFIRMED",
  "MATERIAL_NOT_ACCEPTED",
  "MATERIAL_DISCOVERY_ONLY",
  "MATERIAL_FRAGMENT_MISSING",
  "REVIEW_MISSING",
  "REVIEW_NOT_INDEPENDENT",
  "REVIEW_REVISE",
  "REVIEW_REJECTED",
  "REVIEW_SENT_TO_HUMAN",

  // Предпосылки
  "PREREQUISITE_MISSING",
  "PREREQUISITE_UNMET",
  "PREREQUISITE_SKIPPED",
  "PREREQUISITE_CYCLE",
  "PREREQUISITE_HYPOTHESIS_NOT_CONFIRMED",

  // Допуск задания
  "TASK_INVALID",
  "TASK_VERSION_INCOMPATIBLE",
  "TASK_DUPLICATE_CONFLICT",
  "TASK_OLD_VERSION",
  "TASK_PROFESSION_MISMATCH",
  "TASK_OBJECTIVE_MISMATCH",
  "TASK_OBJECTIVE_VERSION_MISMATCH",
  "TASK_CONTEXT_MISMATCH",
  "TRANSFER_CONTEXT_NOT_NEW",
  "TASK_TOO_LONG",
  "NO_TASK_FOR_BRANCH",

  // Ветки прогресса и терминальные состояния
  "TRANSFER_TASK_UNAVAILABLE",
  "CONSOLIDATION_TASK_UNAVAILABLE",
  "PRACTICE_TASK_UNAVAILABLE",
  "DIAGNOSTIC_TASK_UNAVAILABLE",
  "OBJECTIVE_MASTERED",
  "RETENTION_NOT_DUE",
  "DRAFT_TASK_UNAVAILABLE",
  "EXPERT_REVIEW_PENDING",
  "REPEATED_ERROR_ESCALATION",
  "HINT_NOT_INDEPENDENT",
  "INVALID_RESPONSE_PRESENT",
  "UNKNOWN_ATTEMPT_TASK",
  "LOWER_PRIORITY",
  "TASK_LOWER_PREFERENCE",
  "SKIP_RECORDED_NOT_MASTERY",
  "DIAGNOSTIC_PASSED_NEEDS_PRACTICE",
  "RETRY_AFTER_ERROR",
  "PRACTICE_AFTER_DIAGNOSTIC",
  "CONSOLIDATION_DUE_HYPOTHESIS",
  "INTERVAL_HYPOTHESIS_NOT_CONFIRMED",
  "RETENTION_WINDOW_DUE",
  "GAP_PRIORITY_APPLIED",
  "GAP_HYPOTHESIS_NOT_CONFIRMED",
  "COLD_START",
  "DRAFT_RESUMED",
  "REPEATED_ERROR",
  "INDEPENDENT_SUCCESS_CONFIRMED",
  "TRANSFER_CONFIRMED",
  "HINT_RECORDED_NOT_SUCCESS",
  "TASK_EXPERT_REVIEW_REQUIRED",
  "SELF_ASSESSMENT_UNCHANGED",
  "GRADE_UNCHANGED",
  "ANSWER_KEY_EXCLUDED",
  "SYNTHETIC_FIXTURE",
  "PROJECT_PLACEHOLDER_ALLOWED_IN_FIXTURE",
  "CONFIRMED_MATERIALS",
  "REVIEW_ACCEPTED",
  "NO_TASKS_FOR_OBJECTIVE",
  "AVAILABLE_TASK_FITS_TIME",
] as const;

export type SelectionReasonCode = (typeof SELECTION_REASON_CODES)[number];

export const BRANCH_REASON_CODE: Record<SelectionBranch, SelectionReasonCode> = {
  resume_draft: "BRANCH_RESUME_DRAFT",
  repeat_error: "BRANCH_REPEATED_ERROR",
  retry_without_hint: "BRANCH_RETRY_WITHOUT_HINT",
  cold_start: "BRANCH_COLD_START",
  practice: "BRANCH_PRACTICE",
  transfer: "BRANCH_TRANSFER",
  consolidation: "BRANCH_CONSOLIDATION",
  expert_review: "BRANCH_EXPERT_REVIEW",
};

export const DEFAULT_RETENTION_HYPOTHESIS = {
  hypothesisId: "ds09.2-d1-d7-d30",
  windowsDays: [1, 7, 30] as const,
  status: "hypothesis" as const,
  source: "DS-09.2 §4.3: D1/D7/D30 — плановые окна наблюдения и гипотеза, не подтверждённые данные.",
};

/**
 * Явная политика выбора. Порядок веток, веса пробелов и правила
 * стабильного выбора зафиксированы здесь и не зависят от порядка входа.
 */
export const SELECTION_POLICY = Object.freeze({
  version: SELECTION_POLICY_VERSION,
  branchPriority: Object.freeze({
    expert_review: 110,
    resume_draft: 100,
    repeat_error: 90,
    retry_without_hint: 80,
    transfer: 75,
    consolidation: 70,
    practice: 65,
    cold_start: 60,
  } satisfies Record<SelectionBranch, number>),
  gapSeverityWeights: Object.freeze({
    low: 5,
    medium: 10,
    high: 15,
  }),
  gapBonusMax: 30,
  objectivePriority: Object.freeze({
    min: 0,
    max: 100,
    default: 50,
  }),
  repeatedErrorThreshold: 2,
  repeatedErrorEscalationThreshold: 3,
  hintIndependentMax: 0,
  defaultRetentionHypothesis: Object.freeze(DEFAULT_RETENTION_HYPOTHESIS),
  maxDurationMinutes: 240,
  maxAvailableTimeMinutes: 1440,
  tieBreaker: Object.freeze([
    "priorityScore:desc",
    "objectiveId:asc",
    "objectiveVersion:asc",
    "taskId:asc",
    "taskVersion:desc",
  ]),
  taskPreference: Object.freeze([
    "differentTaskIdAfterErrorOrHint",
    "durationMinutes:asc",
    "taskId:asc",
    "taskVersion:desc",
  ]),
  safety: Object.freeze({
    requireConfirmedMaterials: true,
    requireAcceptedIndependentReview: true,
    allowUnconfirmedMaterials: false,
    allowAnswerKeyInResult: false,
    allowPersonalDataInResult: false,
    intervalHypothesesStatus: "hypothesis" as const,
  }),
});

export type SelectionPolicy = typeof SELECTION_POLICY;

export function getSelectionPolicySnapshot() {
  return {
    version: SELECTION_POLICY.version,
    branchPriority: { ...SELECTION_POLICY.branchPriority },
    gapSeverityWeights: { ...SELECTION_POLICY.gapSeverityWeights },
    gapBonusMax: SELECTION_POLICY.gapBonusMax,
    objectivePriority: { ...SELECTION_POLICY.objectivePriority },
    repeatedErrorThreshold: SELECTION_POLICY.repeatedErrorThreshold,
    repeatedErrorEscalationThreshold: SELECTION_POLICY.repeatedErrorEscalationThreshold,
    hintIndependentMax: SELECTION_POLICY.hintIndependentMax,
    defaultRetentionHypothesis: {
      ...SELECTION_POLICY.defaultRetentionHypothesis,
      windowsDays: [...SELECTION_POLICY.defaultRetentionHypothesis.windowsDays],
    },
    maxDurationMinutes: SELECTION_POLICY.maxDurationMinutes,
    maxAvailableTimeMinutes: SELECTION_POLICY.maxAvailableTimeMinutes,
    tieBreaker: [...SELECTION_POLICY.tieBreaker],
    taskPreference: [...SELECTION_POLICY.taskPreference],
    safety: { ...SELECTION_POLICY.safety },
  };
}

export const SELECTION_LIMITS = Object.freeze({
  objectivesMax: 200,
  tasksMax: 500,
  reviewsMax: 1000,
  attemptsMax: 2000,
  eventsMax: 2000,
  prerequisitesMax: 500,
  gapsMax: 200,
  explanationMax: 700,
  confirmedFactsMax: 60,
});
