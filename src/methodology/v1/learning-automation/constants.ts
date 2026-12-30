/**
 * DS-09.4 · Версии контрактов, коды блокировок и границы автоматического цикла.
 * Только проектные константы; тарифы, ключи и суммы здесь не задаются.
 */
import { LEARNING_COMPONENT_IDS } from "../learning-components/constants.ts";

export const LEARNING_INPUT_SCHEMA_VERSION = "ds09.4-input/0.1";
export const LEARNING_DRAFT_SCHEMA_VERSION = "ds09.4-draft/0.2";
export const LEARNING_REVIEW_SCHEMA_VERSION = "ds09.4-review/0.1";

export const LEARNING_GENERATOR_PROMPT_VERSION = "learning-generator-v1.2";
export const LEARNING_METHODOLOGIST_OWN_PROMPT_VERSION = "learning-methodologist-own-v1.2";
export const LEARNING_METHODOLOGIST_COMPARE_PROMPT_VERSION = "learning-methodologist-compare-v1.2";

export const ALLOWED_CHECK_MODES = ["auto", "human", "expert"] as const;
export type CheckMode = (typeof ALLOWED_CHECK_MODES)[number];

export const GENERATOR_STATUSES = [
  "search_request",
  "needs_new_id",
  "needs_methodologist",
  "draft",
  "ready_for_review",
  "accepted_pilot",
] as const;
export type GeneratorStatus = (typeof GENERATOR_STATUSES)[number];

export const METHODOLOGIST_VERDICTS = [
  "accept_pilot",
  "revise",
  "reject",
  "send_to_human",
] as const;
export type MethodologistVerdict = (typeof METHODOLOGIST_VERDICTS)[number];

export const BLOCKING_REASON_CODES = [
  "SRC_NOT_ALLOWED",
  "SRC_DISCOVERY_ONLY",
  "SRC_NO_FRAGMENT",
  "SRC_NO_ACCEPTED_DECISION",
  "SRC_CONFLICT",
  "RIGHTS_MISSING",
  "RIGHTS_UNCONFIRMED",
  "EDGE_NO_PROFILE",
  "ID_MISSING",
  "NEW_SKILL_NEEDS_REVIEW",
  "DESCRIPTOR_COMPOSITE_UNSPLIT",
  "BINDING_UNAPPROVED",
  "SCHEMA_INVALID",
  "LEAK_ANSWER",
  "SAFETY_FAIL",
  "ACCESSIBILITY_FAIL",
  "METHODOLOGIST_REVISE",
  "METHODOLOGIST_REJECT",
  "METHODOLOGIST_SEND_HUMAN",
  "VERSION_CONFLICT",
  "DEPENDENCY_CHANGED",
  "BUDGET_LIMIT",
  "NO_BUDGET",
  "TARIFF_MISSING",
  "TARIFF_STALE",
  "API_FAILURE",
  "COST_UNKNOWN",
  "BUDGET_NOT_CONFIGURED",
  "PUBLICATION_BLOCKED",
  "PUBLIC_AUTOPUBLISH_DISABLED",
  "SCHEDULE_DISABLED",
  "SIMULATION_ONLY",
  "NO_METHODOLOGIST_VERDICT",
  "REVISION_LIMIT",
  "UNSUPPORTED_SETTING",
] as const;
export type BlockingReasonCode = (typeof BLOCKING_REASON_CODES)[number];

/**
 * Минимальный формат DS-09.4 сохранён для обратной совместимости.
 * DS-09.5 добавляет пять переиспользуемых компонентов реестра; общий белый
 * список остаётся закрытым, а исполняемый код и разметка по-прежнему запрещены.
 */
export const MINIMAL_COMPONENT_WHITELIST = [
  "minimal-keyboard-form-simulation",
  "minimal-number-check",
  "minimal-open-case",
] as const;

export const LEARNING_COMPONENT_WHITELIST = [
  ...MINIMAL_COMPONENT_WHITELIST,
  ...LEARNING_COMPONENT_IDS,
] as const;

export const DEFAULT_TIMEZONE = "UTC";

export const DEFAULT_ORCHESTRATION_SETTINGS = {
  scheduleEnabled: false,
  timezone: DEFAULT_TIMEZONE,
  scheduleFrequencyMinutes: null,
  maxRevisionsPerTask: 2,
  maxRetryAttempts: 2,
  timeoutMs: 120_000,
  parallelism: 1,
  batchSize: 1,
  maxCallsPerRun: 20,
  limitRunAmount: null,
  limitDayAmount: null,
  limitMonthAmount: null,
  currency: null,
  tariffVersion: null,
  liveCallsEnabled: false,
  publicAutopublishEnabled: false,
} as const;

export const DEFAULT_AGENT_CONFIGS = [
  {
    agent: "generator",
    name: "Генератор",
    model: null,
    promptVersion: LEARNING_GENERATOR_PROMPT_VERSION,
    enabled: true,
    order: 1,
    dependsOn: [] as string[],
  },
  {
    agent: "methodologist",
    name: "Методолог",
    model: null,
    promptVersion: `${LEARNING_METHODOLOGIST_OWN_PROMPT_VERSION}+${LEARNING_METHODOLOGIST_COMPARE_PROMPT_VERSION}`,
    enabled: true,
    order: 2,
    dependsOn: ["generator"],
  },
] as const;

export const PROJECT_ID_PREFIX = "PRJ-";
