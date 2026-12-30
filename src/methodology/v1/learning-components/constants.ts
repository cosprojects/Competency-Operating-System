/**
 * DS-09.5 · Версии и идентификаторы реестра учебных компонентов.
 * Только проектные константы; секреты, API и данные пользователей здесь не хранятся.
 */

export const COMPONENT_REGISTRY_VERSION = "ds09.5.registry/1.0";
export const ATTEMPT_RESULT_VERSION = "ds09.5-attempt-result/1";

export const LEARNING_COMPONENT_FORMATS = [
  "quiz",
  "comparison",
  "error_finding",
  "sequence",
  "open_solution",
] as const;

export type LearningComponentFormat = (typeof LEARNING_COMPONENT_FORMATS)[number];

/**
 * Пять переиспользуемых компонентов. ID не зависят от профессии:
 * один и тот же компонент отрисовывает данные разных профессий.
 */
export const LEARNING_COMPONENT_IDS = [
  "learning-quiz",
  "learning-comparison",
  "learning-error-finding",
  "learning-sequence",
  "learning-open-solution",
] as const;

export type LearningComponentId = (typeof LEARNING_COMPONENT_IDS)[number];

export const COMPONENT_FORMAT_BY_ID: Record<LearningComponentId, LearningComponentFormat> = {
  "learning-quiz": "quiz",
  "learning-comparison": "comparison",
  "learning-error-finding": "error_finding",
  "learning-sequence": "sequence",
  "learning-open-solution": "open_solution",
};

export const FORMAT_COMPONENT_ID: Record<LearningComponentFormat, LearningComponentId> = {
  quiz: "learning-quiz",
  comparison: "learning-comparison",
  error_finding: "learning-error-finding",
  sequence: "learning-sequence",
  open_solution: "learning-open-solution",
};

export const COMPONENT_VERSIONS: Record<LearningComponentFormat, number> = {
  quiz: 1,
  comparison: 1,
  error_finding: 1,
  sequence: 1,
  open_solution: 1,
};

export const PARAMS_VERSIONS: Record<LearningComponentFormat, string> = {
  quiz: "ds09.5-quiz-params/1",
  comparison: "ds09.5-comparison-params/1",
  error_finding: "ds09.5-error-finding-params/1",
  sequence: "ds09.5-sequence-params/1",
  open_solution: "ds09.5-open-solution-params/1",
};

export const RESPONSE_VERSIONS: Record<LearningComponentFormat, string> = {
  quiz: "ds09.5-quiz-response/1",
  comparison: "ds09.5-comparison-response/1",
  error_finding: "ds09.5-error-finding-response/1",
  sequence: "ds09.5-sequence-response/1",
  open_solution: "ds09.5-open-solution-response/1",
};

export const ANSWER_KEY_VERSIONS: Record<LearningComponentFormat, string> = {
  quiz: "ds09.5-quiz-answer/1",
  comparison: "ds09.5-comparison-answer/1",
  error_finding: "ds09.5-error-finding-answer/1",
  sequence: "ds09.5-sequence-answer/1",
  open_solution: "ds09.5-open-solution-answer/1",
};

export const TASK_COUNT_LIMITS = {
  materials: 20,
  hintsMin: 1,
  hintsMax: 4,
  criteriaMax: 30,
} as const;

/**
 * Допустимые детерминированные проверки. Автопроверка разрешена только для
 * этих правил; открытое решение использует их лишь как precheck объёма
 * и всегда уходит эксперту по рубрике.
 */
export const AUTO_CHECK_KINDS = [
  "selection_matches_key",
  "error_items_match",
  "fix_matches",
  "order_matches_key",
  "response_within_limits",
] as const;

export type AutoCheckKind = (typeof AUTO_CHECK_KINDS)[number];

export const COMPONENT_CHECK_MODES = ["auto", "human", "expert"] as const;
export type ComponentCheckMode = (typeof COMPONENT_CHECK_MODES)[number];

export const COMPONENT_VALIDATION_CODES = [
  "UNKNOWN_REGISTRY_VERSION",
  "UNKNOWN_COMPONENT",
  "UNKNOWN_COMPONENT_VERSION",
  "UNKNOWN_PARAMS_VERSION",
  "UNKNOWN_ANSWER_KEY_VERSION",
  "UNKNOWN_RESPONSE_VERSION",
  "FORMAT_MISMATCH",
  "TASK_INVALID",
  "PARAMS_INVALID",
  "ANSWER_KEY_INVALID",
  "ANSWER_KEY_LEAK",
  "UNSAFE_CONTENT",
  "CHECK_POLICY_VIOLATION",
  "EXPERT_RUBRIC_MISSING",
  "RESPONSE_INVALID",
  "RESPONSE_TASK_MISMATCH",
  "RESPONSE_COMPONENT_MISMATCH",
  "RESPONSE_VERSION_MISMATCH",
] as const;

export type ComponentValidationCode = (typeof COMPONENT_VALIDATION_CODES)[number];

export const CHECK_POLICY_BY_FORMAT: Record<
  LearningComponentFormat,
  {
    policy: "deterministic_auto" | "expert_rubric";
    allowedAutoChecks: AutoCheckKind[];
    requiresAutoCriterion: boolean;
    requiresExpertCriterion: boolean;
    requiresRubric: boolean;
  }
> = {
  quiz: {
    policy: "deterministic_auto",
    allowedAutoChecks: ["selection_matches_key"],
    requiresAutoCriterion: true,
    requiresExpertCriterion: false,
    requiresRubric: false,
  },
  comparison: {
    policy: "deterministic_auto",
    allowedAutoChecks: ["selection_matches_key"],
    requiresAutoCriterion: true,
    requiresExpertCriterion: false,
    requiresRubric: false,
  },
  error_finding: {
    policy: "deterministic_auto",
    allowedAutoChecks: ["selection_matches_key", "error_items_match", "fix_matches"],
    requiresAutoCriterion: true,
    requiresExpertCriterion: false,
    requiresRubric: false,
  },
  sequence: {
    policy: "deterministic_auto",
    allowedAutoChecks: ["order_matches_key"],
    requiresAutoCriterion: true,
    requiresExpertCriterion: false,
    requiresRubric: false,
  },
  open_solution: {
    policy: "expert_rubric",
    allowedAutoChecks: ["response_within_limits"],
    requiresAutoCriterion: false,
    requiresExpertCriterion: true,
    requiresRubric: true,
  },
};

export const FORMAT_LABELS: Record<LearningComponentFormat, string> = {
  quiz: "Квиз",
  comparison: "Сравнение",
  error_finding: "Поиск ошибки",
  sequence: "Последовательность",
  open_solution: "Открытое решение",
};
