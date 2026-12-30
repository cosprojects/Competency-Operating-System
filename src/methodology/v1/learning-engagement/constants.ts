/**
 * DS-09.7 · Версии, коды причин и явная политика сценариев возвращения,
 * игровых механик и аналитики обучения.
 *
 * Модуль детерминирован: не вызывает LLM, сеть, уведомления или внешние API,
 * не читает системное время и не хранит содержимое ответов, персональные данные
 * и эталоны. Дата расчёта, часовой пояс и согласие передаются явно.
 */

export const ENGAGEMENT_SCENARIO_INPUT_SCHEMA_VERSION = "ds09.7-scenario-input/1";
export const ENGAGEMENT_SCENARIO_RESULT_VERSION = "ds09.7-scenario-result/1";
export const ENGAGEMENT_BATCH_INPUT_SCHEMA_VERSION = "ds09.7-batch-input/1";
export const ENGAGEMENT_BATCH_RESULT_VERSION = "ds09.7-batch-result/1";
export const ENGAGEMENT_ANALYTICS_INPUT_SCHEMA_VERSION = "ds09.7-analytics-input/1";
export const ENGAGEMENT_ANALYTICS_RESULT_VERSION = "ds09.7-analytics-result/2";
export const ENGAGEMENT_ANALYTICS_EVENT_SCHEMA_VERSION = "ds09.7-analytics-event/1";
export const ENGAGEMENT_GOAL_SCHEMA_VERSION = "ds09.7-weekly-goal/1";
export const ENGAGEMENT_ACHIEVEMENT_VERSION = "ds09.7-achievement/1";
export const ENGAGEMENT_POLICY_VERSION = "ds09.7-policy/1.0";
export const ANALYTICS_CONSENT_SCOPE = "learning_analytics";
export const ANALYTICS_CONSENT_VERSION = "ds09.7-consent/1";

export const GOAL_ACTION_TYPES = ["create", "change_target", "pause", "resume", "disable"] as const;
export type GoalActionType = (typeof GOAL_ACTION_TYPES)[number];

export const GOAL_STATES = ["active", "paused", "disabled"] as const;
export type GoalState = (typeof GOAL_STATES)[number];

export const ATTEMPT_CLASSIFICATIONS = [
  "independent",
  "transfer",
  "assisted",
  "awaiting_expert",
  "failed",
  "invalid_response",
  "draft",
  "unverified",
] as const;
export type AttemptClassification = (typeof ATTEMPT_CLASSIFICATIONS)[number];

export const ANALYTICS_EVENT_TYPES = [
  "task_opened",
  "draft_saved",
  "draft_resumed",
  "attempt_submitted",
  "attempt_resolved",
  "goal_created",
  "goal_changed",
  "goal_paused",
  "goal_resumed",
  "goal_disabled",
  "achievement_issued",
] as const;
export type AnalyticsEventType = (typeof ANALYTICS_EVENT_TYPES)[number];

export const ANALYTICS_EVENT_STATUSES = [
  "passed",
  "failed",
  "pending_expert",
  "pending_review",
  "invalid_response",
] as const;
export type AnalyticsAttemptStatus = (typeof ANALYTICS_EVENT_STATUSES)[number];

export const ATTEMPT_SUPPORT_LEVELS = ["independent", "with_hint", "assisted"] as const;
export type AttemptSupportLevel = (typeof ATTEMPT_SUPPORT_LEVELS)[number];

export const ENGAGEMENT_SCENARIO_REASON_CODES = [
  // Недельная цель
  "GOAL_CREATED",
  "GOAL_CHANGED",
  "GOAL_PAUSED",
  "GOAL_RESUMED",
  "GOAL_DISABLED",
  "GOAL_NO_GOAL",
  "GOAL_ALREADY_ACTIVE",
  "GOAL_DISABLED_CANNOT_CHANGE",
  "GOAL_ACTION_DUPLICATE_COLLAPSED",
  "GOAL_ACTION_VERSION_SUPERSEDED",
  "GOAL_ACTION_VERSION_CONFLICT",
  "GOAL_ACTION_AFTER_COMPUTED_AT",
  "GOAL_ACTION_BEFORE_CREATE",
  "GOAL_ACTION_UNKNOWN_GOAL",
  "GOAL_ALREADY_PAUSED",
  "GOAL_NOT_PAUSED",
  "GOAL_TARGET_UNCHANGED",
  "GOAL_WEEK_COMPLETED",
  "GOAL_IN_PROGRESS",
  "MISSED_WEEK_NO_PENALTY",
  "PROGRESS_PRESERVED",
  "SAVED_STEP_PRESERVED",
  "RETURN_AFTER_BREAK",
  "PENALTY_NOT_APPLIED",
  "PROGRESS_NOT_ZEROED",

  // Возврат и сохранённый шаг
  "SAVED_STEP_NONE",
  "SAVED_STEP_RESUMED",
  "SAVED_STEP_ARCHIVED",
  "SAVED_STEP_UNAVAILABLE",
  "SAVED_STEP_VERSION_MISMATCH",
  "SAVED_STEP_UNCONFIRMED",
  "SAVED_STEP_INSUFFICIENT_TIME",
  "SAVED_STEP_FUTURE",
  "SAVED_STEP_CONTEXT_MISMATCH",
  "NEXT_FROM_SELECTION",
  "NEXT_NO_ACTION",
  "NEXT_AWAIT_EXPERT_REVIEW",

  // Допуск и архив
  "OBJECTIVE_ARCHIVED_EXCLUDED",
  "TASK_ARCHIVED_EXCLUDED",
  "SCOPE_MISMATCH",
  "COMPUTED_AT_MISMATCH",
  "SELECTION_INPUT_INVALID",

  // Попытки и перенос
  "ATTEMPT_FUTURE_EXCLUDED",
  "ATTEMPT_UNKNOWN_TASK",
  "ATTEMPT_ARCHIVED_TASK",
  "ATTEMPT_UNCONFIRMED_TASK",
  "ATTEMPT_INCOMPATIBLE_TASK",
  "ATTEMPT_TASK_MISMATCH",
  "ATTEMPT_CONTEXT_MISMATCH",
  "ATTEMPT_DUPLICATE_CONFLICT",
  "ATTEMPT_VERIFIED",
  "INDEPENDENT_CONFIRMED",
  "TRANSFER_CONFIRMED",
  "TRANSFER_CONTEXT_NOT_NEW",
  "HELP_ATTEMPT_NOT_SUCCESS",
  "AWAITING_EXPERT_NOT_SUCCESS",
  "REPEATED_ERROR_DETECTED",
  "REPEATED_ERROR_NOT_FOUND",
  "REPEATED_ERROR_NOT_INDEPENDENT",

  // Достижения и неизменность состояния
  "ACHIEVEMENT_ISSUED",
  "ACHIEVEMENT_ALREADY_ISSUED",
  "ACHIEVEMENT_EVIDENCE_UNCONFIRMED",
  "ACHIEVEMENT_NOT_ELIGIBLE",
  "ACHIEVEMENT_FOREIGN_SCOPE_IGNORED",
  "GRADE_UNCHANGED",
  "SELF_ASSESSMENT_UNCHANGED",
  "NOTIFICATIONS_DISABLED",
  "ANSWER_KEY_EXCLUDED",
  "ANSWER_CONTENT_EXCLUDED",
  "PERSONAL_DATA_EXCLUDED",
] as const;
export type EngagementScenarioReasonCode = (typeof ENGAGEMENT_SCENARIO_REASON_CODES)[number];

export const ENGAGEMENT_ANALYTICS_REASON_CODES = [
  "NO_DATA",
  "INSUFFICIENT_DATA",
  "EVENT_DUPLICATE_COLLAPSED",
  "EVENT_VERSION_SUPERSEDED",
  "EVENT_VERSION_CONFLICT",
  "EVENT_AFTER_COMPUTED_AT",
  "EVENT_CONSENT_MISSING",
  "EVENT_CONSENT_REVOKED",
  "EVENT_CONSENT_GRANTED",
  "ATTEMPT_DUPLICATE_SUBMISSION",
  "ORPHAN_RESOLUTION",
  "RESOLUTION_APPLIED",
  "DRAFT_RETURNED",
  "DRAFT_NOT_RETURNED",
  "DRAFT_ORPHAN_RESUME",
  "REPEATED_ERROR",
  "NO_REPEATED_ERROR",
  "TRANSFER_SAME_CONTEXT_REJECTED",
  "TRANSFER_CONFIRMED",
  "TRANSFER_FAILED",
  "AWAITING_EXPERT_NOT_SUCCESS",
  "ASSISTED_NOT_SUCCESS",
  "D1",
  "D7",
  "D30",
  "MATURE_COHORT",
  "IMMATURE_ENTRY",
  "NO_DATA_IN_WINDOW",
  "RETENTION_HYPOTHESIS",
  "LEARNING_QUALITY_SEPARATE",
  "ACTIVITY_SEPARATE_FROM_QUALITY",
  "NOTIFICATIONS_DISABLED",
  "ANSWER_CONTENT_EXCLUDED",
  "PERSONAL_DATA_EXCLUDED",
  "ANSWER_KEY_EXCLUDED",
  "SCOPE_SEPARATED",
] as const;
export type EngagementAnalyticsReasonCode = (typeof ENGAGEMENT_ANALYTICS_REASON_CODES)[number];

export const ACHIEVEMENT_DEFINITIONS = [
  {
    achievementId: "first_independent_solution",
    version: 1,
    scopeKind: "learner_scope",
    title: "Первое самостоятельное решение",
    description: "Попытка без подсказки зачтена по критериям и подтверждена результатом.",
    confirmationCriterion: "Подтверждённая самостоятельная попытка (не с подсказкой, не перенос и не ожидание эксперта).",
  },
  {
    achievementId: "first_transfer",
    version: 1,
    scopeKind: "learner_scope",
    title: "Подтверждённый перенос",
    description: "Самостоятельное решение в новом контексте подтверждено отдельной проверкой.",
    confirmationCriterion: "Подтверждённый перенос: новая контекстная область, без подсказки, результат зачтён.",
  },
  {
    achievementId: "error_recovery",
    version: 1,
    scopeKind: "learner_scope_objective",
    title: "Возврат после ошибки",
    description: "Повторяющаяся ошибка закрыта последующей самостоятельной попыткой по той же цели.",
    confirmationCriterion: "Не менее двух самостоятельных неудачных попыток с одним кодом ошибки, затем подтверждённый успех по той же цели.",
  },
  {
    achievementId: "weekly_goal_completed",
    version: 1,
    scopeKind: "learner_scope",
    title: "Недельная цель выполнена",
    description: "Добровольная недельная цель достигнута подтверждёнными самостоятельными действиями.",
    confirmationCriterion: "Подтверждённых самостоятельных действий за неделю не меньше цели, заданной участником.",
  },
] as const;
export type AchievementDefinition = (typeof ACHIEVEMENT_DEFINITIONS)[number];
export type AchievementId = (typeof ACHIEVEMENT_DEFINITIONS)[number]["achievementId"];

export const RETENTION_WINDOWS = [
  { code: "D1", day: 1, startDay: 1, endDay: 2 },
  { code: "D7", day: 7, startDay: 7, endDay: 8 },
  { code: "D30", day: 30, startDay: 30, endDay: 31 },
] as const;
export type RetentionWindowCode = (typeof RETENTION_WINDOWS)[number]["code"];

export const ENGAGEMENT_POLICY = Object.freeze({
  version: ENGAGEMENT_POLICY_VERSION,
  weeklyGoal: Object.freeze({
    schemaVersion: ENGAGEMENT_GOAL_SCHEMA_VERSION,
    voluntary: true,
    autoCreate: false,
    autoRenew: false,
    weekStartsOn: "monday" as const,
    minTarget: 1,
    maxTarget: 50,
    missedWeekPenalty: false,
    progressZeroedOnMiss: false,
    progressZeroedOnPause: false,
    progressZeroedOnTargetChange: false,
    progressZeroedOnDisable: false,
    timezoneSource: "scenario.timezone (IANA)",
  }),
  meaningfulAction: Object.freeze({
    classifications: Object.freeze(["independent", "transfer"] as const),
    requiresConfirmedPass: true,
    hintsAllowed: false,
    assistedCounts: false,
    awaitingExpertCounts: false,
    failedCounts: false,
    clicksAndViewsCount: false,
  }),
  attemptClassificationOrder: Object.freeze([
    "draft",
    "invalid_response",
    "awaiting_expert",
    "assisted",
    "failed",
    "independent",
    "transfer",
  ] as const),
  transfer: Object.freeze({
    requiresVariantKind: "transfer",
    requiresNewContext: true,
    requiresIndependentSupport: true,
    assistedCountsAsTransfer: false,
    awaitingExpertCountsAsTransfer: false,
    sameContextIsRehearsalNotTransfer: true,
  }),
  retention: Object.freeze({
    hypothesisId: "ds09.2-d1-d7-d30",
    status: "hypothesis" as const,
    source: "DS-09.2 §4.3: D1/D7/D30 — плановые окна наблюдения и гипотеза, не подтверждённые данные.",
    entryMoment: "earliest confirmed independent or transfer success for learner+objective",
    windowDefinition: "[entry + startDay*24h, entry + endDay*24h)",
    matureDefinition: "computedAt >= entry + endDay*24h",
    meaningfulReturn: "resolved independent-support pass without hints inside window",
    noDataIsNotFailure: true,
    separateFromLearningQuality: true,
    windows: RETENTION_WINDOWS,
  }),
  activity: Object.freeze({
    dayDefinition: "local calendar date in event.timezone (IANA)",
    activityEvent: "any accepted analytics event",
    meaningfulActivityEvent: "confirmed independent or transfer success",
  }),
  consent: Object.freeze({
    required: true,
    scope: ANALYTICS_CONSENT_SCOPE,
    version: ANALYTICS_CONSENT_VERSION,
    mode: "event_time" as const,
    contentFieldsStored: Object.freeze([] as string[]),
  }),
  safety: Object.freeze({
    notificationsSent: false,
    answerContentAllowed: false,
    personalDataAllowed: false,
    answerKeyAllowed: false,
    gradeAutoChange: false,
    selfAssessmentAutoChange: false,
    rewardForClicks: false,
  }),
});

export function getEngagementPolicySnapshot() {
  return {
    version: ENGAGEMENT_POLICY.version,
    weeklyGoal: { ...ENGAGEMENT_POLICY.weeklyGoal },
    meaningfulAction: {
      ...ENGAGEMENT_POLICY.meaningfulAction,
      classifications: [...ENGAGEMENT_POLICY.meaningfulAction.classifications],
    },
    attemptClassificationOrder: [...ENGAGEMENT_POLICY.attemptClassificationOrder],
    transfer: { ...ENGAGEMENT_POLICY.transfer },
    retention: {
      ...ENGAGEMENT_POLICY.retention,
      windows: ENGAGEMENT_POLICY.retention.windows.map((window) => ({ ...window })),
    },
    activity: { ...ENGAGEMENT_POLICY.activity },
    consent: {
      ...ENGAGEMENT_POLICY.consent,
      contentFieldsStored: [...ENGAGEMENT_POLICY.consent.contentFieldsStored],
    },
    safety: { ...ENGAGEMENT_POLICY.safety },
  };
}

export const ENGAGEMENT_LIMITS = Object.freeze({
  goalActionsMax: 500,
  attemptsMax: 2000,
  eventsMax: 5000,
  consentRecordsMax: 1000,
  ledgerMax: 500,
  scenariosMax: 50,
  weeklyHistoryMax: 120,
  evidenceAttemptIdsMax: 50,
  errorCodesMax: 20,
  statementMax: 700,
});
