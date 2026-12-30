/**
 * DS-09.8 · Константы экономики обучения.
 *
 * Только проектные границы и версии контрактов. Реальные тарифы, ставки и
 * фактическая себестоимость здесь не задаются: все денежные ставки приходят
 * из входа с явной пометкой происхождения.
 */

export const ECONOMICS_INPUT_SCHEMA_VERSION = "ds09.8-input/1";
export const ECONOMICS_RESULT_SCHEMA_VERSION = "ds09.8-result/1";
export const ECONOMICS_POLICY_VERSION = "ds09.8-policy/1.0";

export const COST_BASES = ["estimated", "usage_calculated", "confirmed_charge", "unknown"] as const;
export type CostBasis = (typeof COST_BASES)[number];

/** Порядок доверия к источнику суммы: уточнение оценкой не складывается с оплатой. */
export const COST_BASIS_FIDELITY: Record<CostBasis, number> = {
  confirmed_charge: 3,
  usage_calculated: 2,
  estimated: 1,
  unknown: 0,
};

export const COST_ORIGINS = [
  "journal_observed",
  "synthetic_test_rate",
  "scenario_assumption",
  "contract_rule",
  "unknown",
] as const;
export type CostOrigin = (typeof COST_ORIGINS)[number];

export const OPERATION_CATEGORIES = [
  "task_generation",
  "task_revision",
  "methodologist_review",
  "recheck",
  "manual_review",
  "manual_revision",
  "manual_correction",
  "expert_review",
  "local_check",
  "publication",
  "rollback",
  "learner_attempt",
  "component_development",
  "other",
] as const;
export type OperationCategory = (typeof OPERATION_CATEGORIES)[number];

export const LIFECYCLE_PHASES = [
  "initial_fill",
  "update",
  "recheck",
  "publication",
  "rollback",
  "learning",
  "component",
  "unlinked",
] as const;
export type LifecyclePhase = (typeof LIFECYCLE_PHASES)[number];

export const MANUAL_ENTRY_KINDS = [
  "manual_review",
  "manual_revision",
  "manual_correction",
  "expert_review",
  "publication",
  "rollback",
  "local_check",
  "other",
] as const;
export type ManualEntryKind = (typeof MANUAL_ENTRY_KINDS)[number];

export const REVIEW_VERDICTS = ["accept_pilot", "revise", "reject", "send_to_human"] as const;
export type ReviewVerdict = (typeof REVIEW_VERDICTS)[number];

export const SHARED_ALLOCATION_RULE = "equal_split_across_participating_professions" as const;
export const OBJECTIVE_POOL_ALLOCATION_RULE = "equal_split_across_active_accepted_versions" as const;

export const COST_TOLERANCE = 1e-9;

export const FORMULA_DEFINITIONS = {
  moneyTotal: {
    formula: "сумма известных сумм по валюте; неизвестные записи не равны нулю и не входят в сумму",
    numerator: "записи с подтверждённым известным amount в данной валюте",
    denominator: "не применимо",
    acceptance: "totalAmount выдаётся только если complete=true и валюта одна",
  },
  costPerAcceptedObjective: {
    formula: "все затраты, отнесённые к принятой учебной цели (включая неудачные попытки, отклонения, правки и ревью), / число принятых учебных целей",
    numerator: "model + manual затраты по objectiveId@version принятой цели; общая цель нескольких профессий учитывается один раз",
    denominator: "число уникальных принятых objectiveId@version; при нуле — null",
    acceptance: "последнее независимое ревью версии задания — accept_pilot",
  },
  costPerAcceptedTask: {
    formula: "все затраты на задание (все версии и варианты, включая неудачные попытки), / число принятых заданий",
    numerator: "model + manual затраты по taskId с принятой версией + доля objective-only пула",
    denominator: "число уникальных taskId с принятой версией; при нуле — null",
    acceptance: "у задания есть активная принятая версия",
  },
  costPerAcceptedTaskVersion: {
    formula: "жизненный цикл принятой версии задачи (включая предыдущие неудачные/отклонённые версии этого варианта и долю objective-only пула) / число активных принятых версий",
    numerator: "model + manual затраты варианта до принятой версии + равная доля objective-only пула",
    denominator: "число активных принятых taskId@version (высшая принятая версия на вариант); при нуле — null",
    acceptance: "последнее ревью версии — accept_pilot; активная версия — высшая принятая для варианта",
  },
  costPerAdditionalVariant: {
    formula: "приростные затраты дополнительного варианта (его генерация, ревью, ревизии, ручные правки) / число принятых дополнительных вариантов",
    numerator: "model + manual затраты варианта с variantRole=additional; общий objective-only пул не дублируется",
    denominator: "число активных принятых дополнительных вариантов; при нуле — null",
    acceptance: "дополнительный вариант принят; базовый вариант в прирост не включается",
  },
  costPerRecheck: {
    formula: "все затраты повторных проверок (включая неудачные попытки) / число завершённых повторных проверок",
    numerator: "model + manual затраты записей category=recheck и reviewKind=recheck",
    denominator: "число решений повторной проверки; при нуле — null",
    acceptance: "повторная проверка завершена вердиктом методолога",
  },
  costPerProfessionUpdate: {
    formula: "стоимость операций обновления профессии по измеренным удельным ставкам журнала + ручные минуты по явной ставке",
    numerator: "план операций (сценарное допущение) × удельные затраты операций из журнала + минуты × ставка",
    denominator: "одно событие обновления профессии; для объединённого обновления общая цель учитывается один раз",
    acceptance: "сценарное допущение отделено от измеренных величин; общие затраты распределяются равными долями",
  },
  manualWork: {
    formula: "минуты / 60 × ставка в час",
    numerator: "измеренные/сценарные минуты по виду работы",
    denominator: "число событий ручной работы для удельного показателя; при нуле — null",
    acceptance: "ставка и валюта заданы явно; иначе сумма unknown, не ноль",
  },
  componentAmortization: {
    formula: "(разработка + поддержка за период) / ожидаемое число использований",
    numerator: "часы разработки × ставка + часы поддержки × число периодов × ставка",
    denominator: "сценарное ожидаемое число использований; при нуле/отсутствии — null",
    acceptance: "одноразовая разработка не смешивается с переменной стоимостью прохождения",
  },
  learnerVariableCost: {
    formula: "переменные затраты прохождения (локальная проверка + необязательные обращения к модели + экспертная проверка) / число попыток или завершённых заданий",
    numerator: "локальная проверка = 0 обращений к провайдеру; модель — только при наличии записи журнала; эксперт — по записи/сценарию",
    denominator: "число попыток / завершённых действий / кейсов; при нуле — null",
    acceptance: "платный вызов не приписывается каждому прохождению; локальная проверка отделена от модели и эксперта",
  },
} as const;

export const LIMITATIONS = [
  "Все суммы в модуле синтетические/fixture, если вход явно не помечен как фактическое списание.",
  "Синтетическая запись с costBasis=confirmed_charge не доказывает фактическое списание провайдера.",
  "Тарифы, ставки и часы разработки — явно маркированные тестовые или сценарные допущения, не фактическая себестоимость.",
  "Материнская БД, ключи, пользовательские записи и сеть не использовались.",
] as const;
