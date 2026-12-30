import { calculateUsageCost, type Tariff } from "../learning-automation/budget.ts";
import { stableHash, type UsageRecord } from "../learning-automation/store.ts";
import {
  COST_BASES,
  COST_BASIS_FIDELITY,
  COST_TOLERANCE,
  MANUAL_ENTRY_KINDS,
  OPERATION_CATEGORIES,
  REVIEW_VERDICTS,
  type CostBasis,
  type CostOrigin,
  type LifecyclePhase,
  type ManualEntryKind,
  type OperationCategory,
  type ReviewVerdict,
} from "./constants.ts";
import type {
  CheckMode,
  EconomicsInput,
  EconomicsTariff,
  EconomicsUsageRecord,
  Gap,
  LearnerActivityEntry,
  ManualEntry,
  ReviewKind,
  ReviewOutcome,
  TaskVersionMeta,
  VariantRole,
} from "./types.ts";
import {
  isNonNegativeFinite,
  isNonNegativeInt,
  isValidCurrency,
  parseTime,
  roundNumber,
  sortByKey,
  uniqSorted,
} from "./utils.ts";

export interface TokenSnapshot {
  cacheHit: number;
  cacheMiss: number;
  output: number;
}

export interface NormalizedUsageEntry {
  recordId: string;
  operationId: string;
  revision: number;
  cycleId: string;
  step: string;
  category: OperationCategory;
  phase: LifecyclePhase;
  changeType: "initial_fill" | "update" | "none";
  objectiveId: string | null;
  objectiveVersion: number;
  taskId: string | null;
  taskVersion: number | null;
  variantKey: string | null;
  variantRole: VariantRole;
  professionIds: string[];
  contextId: string | null;
  reviewKind: ReviewKind | null;
  timestamp: string;
  timestampMs: number | null;
  basis: CostBasis;
  known: boolean;
  amount: number | null;
  currency: string | null;
  tokens: TokenSnapshot | null;
  tariffVersion: string | null;
  tariff: EconomicsTariff | null;
  model: string;
  status: string;
  attempt: number;
  errorCode: string | null;
  synthetic: boolean;
  origin: CostOrigin;
  confirmedChargeProven: boolean;
  chargeEvidence: "actual_provider_statement" | "synthetic_fixture" | "unknown";
  gapCodes: string[];
  warningCodes: string[];
  learnerCaseId: string | null;
  learnerAttemptId: string | null;
}

export interface NormalizedManualEntry {
  entryId: string;
  operationId: string;
  revision: number;
  kind: ManualEntryKind;
  reviewKind: ReviewKind | null;
  category: OperationCategory;
  phase: LifecyclePhase;
  changeType: "initial_fill" | "update" | "none";
  minutes: number | null;
  hourlyRate: number | null;
  amount: number | null;
  currency: string | null;
  rateVersion: string | null;
  timestamp: string;
  timestampMs: number | null;
  cycleId: string | null;
  objectiveId: string | null;
  objectiveVersion: number;
  taskId: string | null;
  taskVersion: number | null;
  variantKey: string | null;
  variantRole: VariantRole;
  professionIds: string[];
  known: boolean;
  synthetic: boolean;
  origin: CostOrigin;
  gapCodes: string[];
  warningCodes: string[];
}

export interface NormalizedLearnerActivity {
  entryId: string;
  attemptId: string;
  caseId: string | null;
  taskId: string;
  taskVersion: number;
  objectiveId: string | null;
  professionId: string | null;
  timestamp: string;
  timestampMs: number | null;
  outcome: LearnerActivityEntry["outcome"];
  checkMode: CheckMode;
  completed: boolean;
  modelUsageId: string | null;
  expertMinutes: number | null;
  expertHourlyRate: number | null;
  expertCurrency: string | null;
  synthetic: boolean;
  origin: CostOrigin;
  gapCodes: string[];
  warningCodes: string[];
}

export interface NormalizedReview {
  reviewId: string;
  taskId: string;
  taskVersion: number;
  objectiveId: string | null;
  objectiveVersion: number;
  cycleId: string | null;
  professionId: string | null;
  contextId: string | null;
  verdict: ReviewVerdict;
  reviewKind: ReviewKind;
  reviewedAt: string;
  reviewedAtMs: number | null;
  independent: boolean;
  synthetic: boolean;
}

export interface ConflictRecord {
  operationId: string;
  revision: number;
  recordIds: string[];
  reason: string;
}

export interface NormalizedJournal {
  usage: NormalizedUsageEntry[];
  manual: NormalizedManualEntry[];
  learners: NormalizedLearnerActivity[];
  reviews: NormalizedReview[];
  latestReviews: Map<string, NormalizedReview>;
  taskVersionMeta: Map<string, TaskVersionMeta>;
  gaps: Gap[];
  conflicts: ConflictRecord[];
  stats: {
    usageRowsRead: number;
    manualRowsRead: number;
    learnerRowsRead: number;
    usageOperations: number;
    manualOperations: number;
    learnerAttempts: number;
    duplicatesCollapsed: number;
    refinementSuperseded: number;
    revisionSuperseded: number;
    conflictsRejected: number;
    outsidePeriod: number;
    invalidTimestamps: number;
    usageUnknown: number;
    manualUnknown: number;
    reviewsDuplicateCollapsed: number;
    reviewsConflictRejected: number;
    reviewsFutureExcluded: number;
  };
  usageByOperationId: Map<string, NormalizedUsageEntry>;
  manualByOperationId: Map<string, NormalizedManualEntry>;
}

function isCostBasis(value: string): value is CostBasis {
  return (COST_BASES as readonly string[]).includes(value);
}

function isOperationCategory(value: unknown): value is OperationCategory {
  return typeof value === "string" && (OPERATION_CATEGORIES as readonly string[]).includes(value);
}

function isManualKind(value: unknown): value is ManualEntryKind {
  return typeof value === "string" && (MANUAL_ENTRY_KINDS as readonly string[]).includes(value);
}

function isReviewVerdict(value: unknown): value is ReviewVerdict {
  return typeof value === "string" && (REVIEW_VERDICTS as readonly string[]).includes(value);
}

function metaKey(taskId: string, taskVersion: number): string {
  return `${taskId}@${taskVersion}`;
}

function cycleTaskKey(cycleId: string, taskVersion: number): string {
  return `${cycleId}@${taskVersion}`;
}

function categoryForStep(step: string, reviewKind: ReviewKind | null | undefined): OperationCategory {
  if (step.startsWith("learner")) return "learner_attempt";
  if (step.startsWith("generator_revision")) return "task_revision";
  if (step === "generator") return "task_generation";
  if (step.startsWith("methodologist")) {
    if (reviewKind === "recheck" || reviewKind === "manual_edit_recheck" || step.includes("recheck")) {
      return "recheck";
    }
    return "methodologist_review";
  }
  if (step.includes("rollback")) return "rollback";
  if (step.includes("publish")) return "publication";
  if (step.includes("component")) return "component_development";
  return "other";
}

function categoryForManual(kind: ManualEntryKind): OperationCategory {
  switch (kind) {
    case "manual_review":
      return "manual_review";
    case "manual_revision":
      return "manual_revision";
    case "manual_correction":
      return "manual_correction";
    case "expert_review":
      return "expert_review";
    case "local_check":
      return "local_check";
    case "publication":
      return "publication";
    case "rollback":
      return "rollback";
    default:
      return "other";
  }
}

function phaseForUsage(
  category: OperationCategory,
  changeType: "initial_fill" | "update" | "none",
): LifecyclePhase {
  if (category === "recheck") return "recheck";
  if (category === "publication") return "publication";
  if (category === "rollback") return "rollback";
  if (category === "learner_attempt") return "learning";
  if (category === "component_development") return "component";
  if (changeType === "initial_fill") return "initial_fill";
  if (changeType === "update") return "update";
  return "unlinked";
}

function phaseForManual(kind: ManualEntryKind, changeType: "initial_fill" | "update" | "none"): LifecyclePhase {
  if (kind === "rollback") return "rollback";
  if (kind === "publication") return "publication";
  if (kind === "local_check" || kind === "expert_review") return "learning";
  if (changeType === "initial_fill") return "initial_fill";
  if (changeType === "update") return "update";
  return "initial_fill";
}

function variantKeyOf(
  taskId: string | null,
  params: {
    variantId?: string | null;
    contextId?: string | null;
    professionId?: string | null;
  },
): string | null {
  if (!taskId) return null;
  const part = params.variantId ?? params.contextId ?? params.professionId ?? "default";
  return `${taskId}::${part}`;
}

function normalizeChangeType(value: unknown, fallback: "initial_fill" | "update" | "none"): "initial_fill" | "update" | "none" {
  return value === "initial_fill" || value === "update" || value === "none" ? value : fallback;
}

function normalizeVariantRole(value: unknown): VariantRole {
  return value === "base" || value === "additional" || value === "unknown" ? value : "unknown";
}

function normalizeReviewKind(value: unknown): ReviewKind | null {
  if (value === "recheck" || value === "manual_edit_recheck") return value;
  if (value === "initial") return "initial";
  return null;
}

function addGap(
  gaps: Gap[],
  code: string,
  message: string,
  options: {
    recordId?: string | null;
    operationId?: string | null;
    field?: string | null;
    severity?: "error" | "warning";
  } = {},
): void {
  gaps.push({
    code,
    message,
    recordId: options.recordId ?? null,
    operationId: options.operationId ?? null,
    field: options.field ?? null,
    severity: options.severity ?? "error",
  });
}

interface UsageFingerprintFields {
  operationId: string;
  revision: number;
  cycleId: string;
  step: string;
  objectiveId: string | null;
  taskId: string | null;
  taskVersion: number | null;
  model: string;
  startedAt: string;
  finishedAt: string | null;
  cacheHitTokens: number | null;
  cacheMissTokens: number | null;
  outputTokens: number | null;
  tariffVersion: string | null;
  currency: string | null;
  tariffDate: string | null;
  costAmount: number | null;
  costBasis: string;
  status: string;
  errorCode: string | null;
  attempt: number;
  professionIds: string[];
  variantKey: string | null;
  changeType: string;
  reviewKind: string | null;
  synthetic: boolean;
  chargeEvidence: string;
  origin: string;
}

interface PreparedUsageRow {
  index: number;
  record: EconomicsUsageRecord;
  operationId: string;
  revision: number;
  fingerprint: string;
  identity: string;
  basis: CostBasis;
}

function prepareUsageRow(
  record: EconomicsUsageRecord,
  index: number,
  metaMap: Map<string, TaskVersionMeta>,
  cycleMetaMap: Map<string, TaskVersionMeta | null>,
): PreparedUsageRow {
  const operationId = record.operationId ?? record.id;
  const revision = record.revision ?? 1;
  const meta =
    (record.taskId && record.taskVersion !== null
      ? metaMap.get(metaKey(record.taskId, record.taskVersion))
      : null) ?? (record.cycleId ? cycleMetaMap.get(record.cycleId) : null) ?? null;
  const taskId = record.taskId ?? meta?.taskId ?? null;
  const taskVersion = record.taskVersion ?? meta?.taskVersion ?? null;
  const objectiveId = record.objectiveId ?? meta?.objectiveId ?? null;
  const professionIds =
    record.professionIds && record.professionIds.length > 0
      ? [...record.professionIds].sort()
      : record.professionId
        ? [record.professionId]
        : meta?.professionId
          ? [meta.professionId]
          : [];
  const variantKey = variantKeyOf(taskId, {
    variantId: record.variantId ?? meta?.variantId,
    contextId: record.contextId ?? meta?.contextId,
    professionId: record.professionId ?? meta?.professionId ?? professionIds[0],
  });
  const changeType = normalizeChangeType(
    record.changeType ?? meta?.changeType,
    record.step.startsWith("generator_revision") || (taskVersion !== null && taskVersion > 1)
      ? "update"
      : "initial_fill",
  );
  const basis: CostBasis = isCostBasis(record.costBasis) ? record.costBasis : "unknown";
  const fields: UsageFingerprintFields = {
    operationId,
    revision,
    cycleId: record.cycleId,
    step: record.step,
    objectiveId,
    taskId,
    taskVersion,
    model: record.model,
    startedAt: record.startedAt,
    finishedAt: record.finishedAt,
    cacheHitTokens: record.cacheHitTokens,
    cacheMissTokens: record.cacheMissTokens,
    outputTokens: record.outputTokens,
    tariffVersion: record.tariffVersion,
    currency: record.currency,
    tariffDate: record.tariffDate,
    costAmount: record.costAmount,
    costBasis: record.costBasis,
    status: record.status,
    errorCode: record.errorCode,
    attempt: record.attempt,
    professionIds,
    variantKey,
    changeType,
    reviewKind: record.reviewKind ?? null,
    synthetic: record.synthetic !== false,
    chargeEvidence: record.chargeEvidence ?? "unknown",
    origin: record.origin ?? "unknown",
  };
  return {
    index,
    record,
    operationId,
    revision,
    fingerprint: stableHash(fields),
    identity: stableHash({
      cycleId: fields.cycleId,
      step: fields.step,
      objectiveId: fields.objectiveId,
      taskId: fields.taskId,
      taskVersion: fields.taskVersion,
      model: fields.model,
      currency: fields.currency,
      variantKey: fields.variantKey,
    }),
    basis,
  };
}

function validateTokens(
  record: EconomicsUsageRecord,
): { tokens: TokenSnapshot | null; codes: string[] } {
  const raw = [record.cacheHitTokens, record.cacheMissTokens, record.outputTokens];
  const present = raw.filter((item) => item !== null && item !== undefined).length;
  if (present === 0) return { tokens: null, codes: [] };
  if (present < raw.length) return { tokens: null, codes: ["INCOMPLETE_TOKENS"] };
  const [cacheHit, cacheMiss, output] = raw as [number | null, number | null, number | null];
  if (!isNonNegativeInt(cacheHit) || !isNonNegativeInt(cacheMiss) || !isNonNegativeInt(output)) {
    return { tokens: null, codes: ["INVALID_TOKENS"] };
  }
  return { tokens: { cacheHit, cacheMiss, output }, codes: [] };
}

function validateUsageRecord(params: {
  record: EconomicsUsageRecord;
  prepared: PreparedUsageRow;
  tariffs: EconomicsTariff[];
  period: { fromMs: number; toMs: number };
  metaMap: Map<string, TaskVersionMeta>;
  cycleMetaMap: Map<string, TaskVersionMeta | null>;
  gaps: Gap[];
}): NormalizedUsageEntry {
  const { record, prepared, tariffs, gaps } = params;
  const codes: string[] = [];
  const warnings: string[] = [];
  const recordId = record.id;
  const opId = prepared.operationId;
  const push = (
    code: string,
    message: string,
    field: string | null,
    severity: "error" | "warning" = "error",
  ): void => {
    if (severity === "warning") {
      warnings.push(code);
      addGap(gaps, code, message, { recordId, operationId: opId, field, severity });
    } else {
      codes.push(code);
      addGap(gaps, code, message, { recordId, operationId: opId, field, severity });
    }
  };

  const meta =
    (record.taskId && record.taskVersion !== null
      ? params.metaMap.get(metaKey(record.taskId, record.taskVersion))
      : null) ?? (record.cycleId ? params.cycleMetaMap.get(record.cycleId) : null) ?? null;
  const taskId = record.taskId ?? meta?.taskId ?? null;
  const taskVersion = record.taskVersion ?? meta?.taskVersion ?? null;
  const objectiveId = record.objectiveId ?? meta?.objectiveId ?? null;
  const objectiveVersion = record.objectiveVersion ?? meta?.objectiveVersion ?? 1;
  const professionIds =
    record.professionIds && record.professionIds.length > 0
      ? [...record.professionIds].sort()
      : record.professionId
        ? [record.professionId]
        : meta?.professionId
          ? [meta.professionId]
          : [];
  const contextId = record.contextId ?? meta?.contextId ?? null;
  const variantKey = variantKeyOf(taskId, {
    variantId: record.variantId ?? meta?.variantId,
    contextId,
    professionId: record.professionId ?? meta?.professionId ?? professionIds[0],
  });
  const changeType = normalizeChangeType(
    record.changeType ?? meta?.changeType,
    record.step.startsWith("generator_revision") || (taskVersion !== null && taskVersion > 1)
      ? "update"
      : "initial_fill",
  );
  const variantRole = normalizeVariantRole(record.variantRole ?? meta?.variantRole);
  const reviewKind = normalizeReviewKind(record.reviewKind);
  const category =
    isOperationCategory(record.operationKind) ? record.operationKind : categoryForStep(record.step, reviewKind);
  const phase = phaseForUsage(category, changeType);
  const synthetic = record.synthetic !== false;
  const chargeEvidence = record.chargeEvidence ?? "unknown";

  const startedMs = parseTime(record.startedAt);
  const finishedMs = record.finishedAt === null ? null : parseTime(record.finishedAt);
  const eventMs = finishedMs ?? startedMs;
  let timestamp = record.startedAt;
  if (startedMs === null || (record.finishedAt !== null && finishedMs === null)) {
    push("INVALID_TIMESTAMP", "Некорректная метка времени попытки", "startedAt/finishedAt");
    timestamp = record.startedAt || new Date(0).toISOString();
  } else if (eventMs !== null) {
    timestamp = new Date(eventMs).toISOString();
  }
  // Запись вне периода не участвует в суммах периода, но учитывается в статистике.
  if (eventMs !== null && (eventMs < params.period.fromMs || eventMs >= params.period.toMs)) {
    // Отметка outsidePeriod выставляется вызывающим кодом через возвращаемую запись.
    timestamp = new Date(eventMs).toISOString();
  }

  let currency: string | null = record.currency;
  if (record.currency === null || record.currency === undefined || record.currency === "") {
    push("MISSING_CURRENCY", "Не указана валюта записи", "currency");
    currency = null;
  } else if (!isValidCurrency(record.currency)) {
    push("INVALID_CURRENCY", "Валюта должна быть трёхбуквенным кодом ISO 4217", "currency");
    currency = null;
  }

  const tokenResult = validateTokens(record);
  for (const code of tokenResult.codes) {
    push(
      code,
      code === "INCOMPLETE_TOKENS"
        ? "Задана только часть токенов cache hit/miss/output"
        : "Токены должны быть неотрицательными целыми числами",
      "tokens",
    );
  }
  const tokens = tokenResult.codes.length > 0 ? null : tokenResult.tokens;

  const basis: CostBasis = prepared.basis;
  if (record.costBasis !== basis) {
    push("UNKNOWN_COST_BASIS", `Неизвестный базис стоимости: ${String(record.costBasis)}`, "costBasis");
  }

  const tariff = record.tariffVersion
    ? (tariffs.find((item) => item.version === record.tariffVersion) ?? null)
    : null;
  const tariffRequired = basis === "usage_calculated" || basis === "estimated";
  if (!record.tariffVersion) {
    push(
      "TARIFF_MISSING",
      "Не указана версия тарифа",
      "tariffVersion",
      tariffRequired ? "error" : "warning",
    );
  } else if (!tariff) {
    push(
      "TARIFF_MISSING",
      `Тариф ${record.tariffVersion} не найден во входе`,
      "tariffVersion",
      tariffRequired ? "error" : "warning",
    );
  }
  if (tariff) {
    if (tariff.model !== record.model) {
      push(
        "MODEL_MISMATCH",
        `Модель записи ${record.model} не совпадает с моделью тарифа ${tariff.model}`,
        "model",
        tariffRequired ? "error" : "warning",
      );
    }
    if (currency !== null && tariff.currency !== currency) {
      push(
        "CURRENCY_MISMATCH",
        `Валюта записи ${currency} не совпадает с валютой тарифа ${tariff.currency}`,
        "currency",
        "error",
      );
    }
    const effectiveFrom = parseTime(tariff.effectiveFrom);
    const effectiveTo = tariff.effectiveTo ? parseTime(tariff.effectiveTo) : null;
    if (effectiveFrom === null || (tariff.effectiveTo && effectiveTo === null)) {
      push("INVALID_TARIFF_PERIOD", "Некорректный период действия тарифа", "tariff.effectiveFrom");
    } else if (eventMs !== null && (eventMs < effectiveFrom || (effectiveTo !== null && eventMs >= effectiveTo))) {
      push(
        "TARIFF_STALE",
        "Тариф не действует на дату операции",
        "tariffDate",
        tariffRequired ? "error" : "warning",
      );
    }
    if (!record.tariffDate) {
      push(
        "MISSING_TARIFF_DATE",
        "Не указана дата тарифа",
        "tariffDate",
        tariffRequired ? "error" : "warning",
      );
    } else {
      const tariffDateMs = parseTime(record.tariffDate);
      if (tariffDateMs === null) {
        push("INVALID_TARIFF_DATE", "Некорректная дата тарифа", "tariffDate");
      } else if (effectiveFrom !== null && tariffDateMs !== effectiveFrom) {
        push(
          "TARIFF_DATE_MISMATCH",
          "Дата тарифа в записи не совпадает с датой начала действия тарифа",
          "tariffDate",
          tariffRequired ? "error" : "warning",
        );
      }
    }
  }

  let known = false;
  let amount: number | null = null;
  let confirmedChargeProven = false;

  if (basis === "unknown") {
    push("UNKNOWN_COST", "Стоимость операции неизвестна и не считается нулём", "costAmount");
  } else if (basis === "confirmed_charge") {
    if (!isNonNegativeFinite(record.costAmount)) {
      push(
        record.costAmount === null ? "MISSING_AMOUNT" : "INVALID_AMOUNT",
        "Подтверждённое списание должно быть неотрицательным числом",
        "costAmount",
      );
    } else if (currency === null) {
      // Код MISSING/INVALID_CURRENCY уже добавлен.
    } else if (!codes.includes("CURRENCY_MISMATCH")) {
      known = true;
      amount = roundNumber(record.costAmount);
      confirmedChargeProven = chargeEvidence === "actual_provider_statement" && record.synthetic === false;
    }
  } else if (basis === "usage_calculated") {
    if (tokens === null) {
      if (!codes.some((code) => code.includes("TOKENS"))) {
        push("MISSING_TOKENS", "Для расчёта по usage не хватает токенов", "tokens");
      }
    }
    const tariffErrors =
      !tariff ||
      codes.some((code) =>
        [
          "TARIFF_MISSING",
          "MODEL_MISMATCH",
          "CURRENCY_MISMATCH",
          "TARIFF_STALE",
          "TARIFF_DATE_MISMATCH",
          "TARIFF_DATE_MISSING",
          "MISSING_TARIFF_DATE",
          "INVALID_TARIFF_DATE",
          "INVALID_TARIFF_PERIOD",
        ].includes(code),
      );
    if (tokens !== null && tariff && !tariffErrors) {
      const expected = roundNumber(
        calculateUsageCost(
          {
            cacheHitTokens: tokens.cacheHit,
            cacheMissTokens: tokens.cacheMiss,
            outputTokens: tokens.output,
          },
          tariff,
        ),
      );
      if (!isNonNegativeFinite(record.costAmount)) {
        push(
          record.costAmount === null ? "MISSING_AMOUNT" : "INVALID_AMOUNT",
          "Для расчёта по usage не указана стоимость",
          "costAmount",
        );
      } else if (Math.abs(record.costAmount - expected) > COST_TOLERANCE * Math.max(1, Math.abs(expected))) {
        push(
          "COST_MISMATCH",
          `Сохранённая стоимость ${record.costAmount} не совпадает с расчётом по тарифу ${expected}`,
          "costAmount",
        );
      } else {
        known = true;
        amount = roundNumber(record.costAmount);
      }
    }
  } else if (basis === "estimated") {
    if (!isNonNegativeFinite(record.costAmount)) {
      push(
        record.costAmount === null ? "MISSING_AMOUNT" : "INVALID_AMOUNT",
        "Оценка стоимости должна быть неотрицательным числом",
        "costAmount",
      );
    }
    const tariffErrors = codes.some((code) =>
      [
        "TARIFF_MISSING",
        "MODEL_MISMATCH",
        "CURRENCY_MISMATCH",
        "TARIFF_STALE",
        "TARIFF_DATE_MISMATCH",
        "MISSING_TARIFF_DATE",
        "INVALID_TARIFF_DATE",
        "INVALID_TARIFF_PERIOD",
      ].includes(code),
    );
    if (isNonNegativeFinite(record.costAmount) && tariff && !tariffErrors && currency !== null) {
      known = true;
      amount = roundNumber(record.costAmount);
    }
  }

  const origin: CostOrigin =
    record.origin ??
    (tariff?.syntheticTestRate || tariff?.origin === "synthetic_test_rate"
      ? "synthetic_test_rate"
      : synthetic
        ? "scenario_assumption"
        : "journal_observed");
  if (codes.length > 0) {
    known = false;
    amount = null;
  }

  return {
    recordId,
    operationId: opId,
    revision: prepared.revision,
    cycleId: record.cycleId,
    step: record.step,
    category,
    phase,
    changeType,
    objectiveId,
    objectiveVersion,
    taskId,
    taskVersion,
    variantKey,
    variantRole,
    professionIds,
    contextId,
    reviewKind,
    timestamp,
    timestampMs: eventMs,
    basis,
    known,
    amount,
    currency,
    tokens,
    tariffVersion: record.tariffVersion,
    tariff,
    model: record.model,
    status: record.status,
    attempt: record.attempt,
    errorCode: record.errorCode,
    synthetic,
    origin,
    confirmedChargeProven,
    chargeEvidence,
    gapCodes: codes,
    warningCodes: warnings,
    learnerCaseId: record.learnerCaseId ?? null,
    learnerAttemptId: record.learnerAttemptId ?? null,
  };
}

interface PreparedManualRow {
  index: number;
  record: ManualEntry;
  operationId: string;
  revision: number;
  fingerprint: string;
  identity: string;
}

function prepareManualRow(record: ManualEntry, index: number): PreparedManualRow {
  const operationId = record.operationId ?? record.id;
  const revision = record.revision ?? 1;
  const professionIds =
    record.professionIds && record.professionIds.length > 0
      ? [...record.professionIds].sort()
      : record.professionId
        ? [record.professionId]
        : [];
  const variantKey = variantKeyOf(record.taskId ?? null, {
    variantId: record.variantId,
    contextId: record.contextId,
    professionId: record.professionId ?? professionIds[0],
  });
  const fields = {
    operationId,
    revision,
    kind: record.kind,
    reviewKind: record.reviewKind ?? null,
    minutes: record.minutes,
    hourlyRate: record.hourlyRate,
    currency: record.currency,
    rateVersion: record.rateVersion ?? null,
    occurredAt: record.occurredAt,
    cycleId: record.cycleId ?? null,
    objectiveId: record.objectiveId ?? null,
    taskId: record.taskId ?? null,
    taskVersion: record.taskVersion ?? null,
    variantKey,
    professionIds,
    changeType: record.changeType ?? null,
  };
  return {
    index,
    record,
    operationId,
    revision,
    fingerprint: stableHash(fields),
    identity: stableHash({
      kind: record.kind,
      cycleId: record.cycleId ?? null,
      objectiveId: record.objectiveId ?? null,
      taskId: record.taskId ?? null,
      taskVersion: record.taskVersion ?? null,
      variantKey,
    }),
  };
}

function normalizeManualEntry(params: {
  record: ManualEntry;
  prepared: PreparedManualRow;
  metaMap: Map<string, TaskVersionMeta>;
  cycleMetaMap: Map<string, TaskVersionMeta | null>;
  gaps: Gap[];
}): NormalizedManualEntry {
  const { record, prepared, gaps } = params;
  const codes: string[] = [];
  const warnings: string[] = [];
  const recordId = record.id;
  const opId = prepared.operationId;
  const push = (
    code: string,
    message: string,
    field: string | null,
    severity: "error" | "warning" = "error",
  ): void => {
    if (severity === "warning") {
      warnings.push(code);
      addGap(gaps, code, message, { recordId, operationId: opId, field, severity });
    } else {
      codes.push(code);
      addGap(gaps, code, message, { recordId, operationId: opId, field, severity });
    }
  };
  const kind: ManualEntryKind = isManualKind(record.kind) ? record.kind : "other";
  if (!isManualKind(record.kind)) push("UNKNOWN_MANUAL_KIND", `Неизвестный вид ручной работы: ${String(record.kind)}`, "kind");
  const category = categoryForManual(kind);
  const manualReviewKind = normalizeReviewKind(record.reviewKind);
  const effectiveCategory =
    kind === "manual_review" && manualReviewKind && manualReviewKind !== "initial" ? "recheck" : category;
  const meta =
    (record.taskId && record.taskVersion !== null && record.taskVersion !== undefined
      ? params.metaMap.get(metaKey(record.taskId, record.taskVersion))
      : null) ?? (record.cycleId ? params.cycleMetaMap.get(record.cycleId) : null) ?? null;
  const taskId = record.taskId ?? meta?.taskId ?? null;
  const taskVersion = record.taskVersion ?? meta?.taskVersion ?? null;
  const objectiveId = record.objectiveId ?? meta?.objectiveId ?? null;
  const objectiveVersion = record.objectiveVersion ?? meta?.objectiveVersion ?? 1;
  const professionIds =
    record.professionIds && record.professionIds.length > 0
      ? [...record.professionIds].sort()
      : record.professionId
        ? [record.professionId]
        : meta?.professionId
          ? [meta.professionId]
          : [];
  const contextId = record.contextId ?? meta?.contextId ?? null;
  const variantKey = variantKeyOf(taskId, {
    variantId: record.variantId ?? meta?.variantId,
    contextId,
    professionId: record.professionId ?? meta?.professionId ?? professionIds[0],
  });
  const changeType = normalizeChangeType(record.changeType ?? meta?.changeType, kind === "rollback" ? "update" : "initial_fill");
  const phase =
    effectiveCategory === "recheck" ? "recheck" : phaseForManual(kind, changeType);
  const variantRole = normalizeVariantRole(record.variantRole ?? meta?.variantRole);
  const synthetic = record.synthetic !== false;
  const origin: CostOrigin = record.origin ?? (synthetic ? "scenario_assumption" : "journal_observed");
  const occurredMs = parseTime(record.occurredAt);
  let timestamp = record.occurredAt;
  if (occurredMs === null) {
    push("INVALID_TIMESTAMP", "Некорректная метка времени ручной работы", "occurredAt");
    timestamp = record.occurredAt || new Date(0).toISOString();
  } else {
    timestamp = new Date(occurredMs).toISOString();
  }
  const minutesValid = isNonNegativeFinite(record.minutes);
  if (!minutesValid) {
    push(
      record.minutes === null ? "MISSING_MINUTES" : "INVALID_MINUTES",
      "Минуты ручной работы должны быть неотрицательным числом",
      "minutes",
    );
  }
  const rateValid = isNonNegativeFinite(record.hourlyRate);
  if (!rateValid) {
    push(
      record.hourlyRate === null ? "MISSING_RATE" : "INVALID_RATE",
      "Ставка в час должна быть неотрицательным числом",
      "hourlyRate",
    );
  }
  let currency: string | null = record.currency;
  if (currency === null || currency === "" || currency === undefined) {
    push("MISSING_CURRENCY", "Не указана валюта ручной работы", "currency");
    currency = null;
  } else if (!isValidCurrency(currency)) {
    push("INVALID_CURRENCY", "Валюта ручной работы должна быть кодом ISO 4217", "currency");
    currency = null;
  }
  let known = false;
  let amount: number | null = null;
  if (minutesValid && rateValid && currency !== null && codes.length === 0) {
    known = true;
    amount = roundNumber((record.minutes! / 60) * record.hourlyRate!);
  }
  if (codes.length > 0) {
    known = false;
    amount = null;
  }
  return {
    entryId: record.id,
    operationId: opId,
    revision: prepared.revision,
    kind,
    reviewKind: manualReviewKind,
    category: effectiveCategory,
    phase,
    changeType,
    minutes: isNonNegativeFinite(record.minutes) ? record.minutes : null,
    hourlyRate: isNonNegativeFinite(record.hourlyRate) ? record.hourlyRate : null,
    amount,
    currency,
    rateVersion: record.rateVersion ?? null,
    timestamp,
    timestampMs: occurredMs,
    cycleId: record.cycleId ?? null,
    objectiveId,
    objectiveVersion,
    taskId,
    taskVersion,
    variantKey,
    variantRole,
    professionIds,
    known,
    synthetic,
    origin,
    gapCodes: codes,
    warningCodes: warnings,
  };
}

export function buildTaskVersionMeta(
  input: EconomicsInput,
  gaps: Gap[],
): {
  metaMap: Map<string, TaskVersionMeta>;
  cycleMetaMap: Map<string, TaskVersionMeta | null>;
} {
  const metaMap = new Map<string, TaskVersionMeta>();
  const setMissing = (taskId: string, taskVersion: number, patch: Partial<TaskVersionMeta>): void => {
    const key = metaKey(taskId, taskVersion);
    const existing = metaMap.get(key);
    if (!existing) {
      if (!patch.objectiveId) return;
      metaMap.set(key, {
        taskId,
        taskVersion,
        objectiveId: patch.objectiveId,
        ...patch,
      });
      return;
    }
    for (const [field, value] of Object.entries(patch)) {
      if (value === undefined || value === null) continue;
      if (field === "objectiveId" || field === "taskId" || field === "taskVersion") continue;
      if ((existing as unknown as Record<string, unknown>)[field] === undefined ||
          (existing as unknown as Record<string, unknown>)[field] === null) {
        (existing as unknown as Record<string, unknown>)[field] = value;
      }
    }
  };

  for (const meta of input.taskVersions ?? []) {
    metaMap.set(metaKey(meta.taskId, meta.taskVersion), { ...meta });
  }
  // Детерминированное обогащение из ревью, затем из записей журнала.
  const reviews = sortByKey(input.reviews ?? [], (item) => `${item.taskId}@${item.taskVersion}@${item.reviewId}`);
  for (const review of reviews) {
    setMissing(review.taskId, review.taskVersion, {
      objectiveId: review.objectiveId ?? "",
      objectiveVersion: review.objectiveVersion,
      cycleId: review.cycleId ?? null,
      professionId: review.professionId ?? null,
      contextId: review.contextId ?? null,
    });
  }
  const usageRows = sortByKey(
    input.usage ?? [],
    (item) => `${item.taskId ?? ""}@${item.taskVersion ?? ""}@${item.id}`,
  );
  for (const record of usageRows) {
    if (!record.taskId || record.taskVersion === null) continue;
    if (!record.objectiveId) continue;
    setMissing(record.taskId, record.taskVersion, {
      objectiveId: record.objectiveId,
      objectiveVersion: record.objectiveVersion,
      cycleId: record.cycleId,
      professionId: record.professionId ?? record.professionIds?.[0] ?? null,
      contextId: record.contextId ?? null,
      variantId: record.variantId ?? null,
      variantRole: record.variantRole,
      changeType: record.changeType,
    });
  }
  const manualRows = sortByKey(input.manualEntries ?? [], (item) => `${item.taskId ?? ""}@${item.taskVersion ?? ""}@${item.id}`);
  for (const entry of manualRows) {
    if (!entry.taskId || entry.taskVersion === null || entry.taskVersion === undefined) continue;
    if (!entry.objectiveId) continue;
    setMissing(entry.taskId, entry.taskVersion, {
      objectiveId: entry.objectiveId,
      objectiveVersion: entry.objectiveVersion,
      cycleId: entry.cycleId ?? null,
      professionId: entry.professionId ?? entry.professionIds?.[0] ?? null,
      contextId: entry.contextId ?? null,
      variantId: entry.variantId ?? null,
      variantRole: entry.variantRole,
      changeType: entry.changeType,
    });
  }
  for (const meta of metaMap.values()) {
    if (!meta.objectiveId) {
      gaps.push({
        code: "TASK_VERSION_META_INCOMPLETE",
        message: `У ${meta.taskId}@${meta.taskVersion} не указан objectiveId`,
        recordId: null,
        operationId: null,
        field: "objectiveId",
        severity: "warning",
      });
    }
  }

  const cycleMap = new Map<string, TaskVersionMeta | null>();
  const cycleGroups = new Map<string, TaskVersionMeta[]>();
  for (const meta of metaMap.values()) {
    if (!meta.cycleId) continue;
    const list = cycleGroups.get(meta.cycleId) ?? [];
    list.push(meta);
    cycleGroups.set(meta.cycleId, list);
  }
  for (const [cycleId, list] of cycleGroups.entries()) {
    const sorted = [...list].sort((a, b) => a.taskVersion - b.taskVersion);
    const combos = new Set(
      sorted.map((item) =>
        [
          item.taskId,
          item.objectiveId,
          item.variantId ?? item.contextId ?? item.professionId ?? "default",
        ].join("|"),
      ),
    );
    cycleMap.set(cycleId, combos.size === 1 ? sorted[0]! : null);
  }
  return { metaMap, cycleMetaMap: cycleMap };
}

function resolveUsageRows(
  input: EconomicsInput,
  metaMap: Map<string, TaskVersionMeta>,
  cycleMetaMap: Map<string, TaskVersionMeta | null>,
  gaps: Gap[],
  conflicts: ConflictRecord[],
  stats: NormalizedJournal["stats"],
): EconomicsUsageRecord[] {
  const prepared = (input.usage ?? []).map((record, index) =>
    prepareUsageRow(record, index, metaMap, cycleMetaMap),
  );
  const byOperation = new Map<string, PreparedUsageRow[]>();
  for (const row of prepared) {
    const group = byOperation.get(row.operationId) ?? [];
    group.push(row);
    byOperation.set(row.operationId, group);
  }
  const selected: EconomicsUsageRecord[] = [];
  for (const operationId of [...byOperation.keys()].sort()) {
    const rows = byOperation.get(operationId)!;
    const byRevision = new Map<number, PreparedUsageRow[]>();
    for (const row of rows) {
      const group = byRevision.get(row.revision) ?? [];
      group.push(row);
      byRevision.set(row.revision, group);
    }
    const revisions = [...byRevision.keys()].sort((a, b) => b - a);
    let operationConflict = false;
    let chosen: PreparedUsageRow | null = null;
    for (const revision of revisions) {
      const candidates = [...byRevision.get(revision)!].sort((a, b) =>
        `${a.record.id}#${a.fingerprint}`.localeCompare(`${b.record.id}#${b.fingerprint}`),
      );
      const uniqueByFingerprint = new Map<string, PreparedUsageRow>();
      for (const candidate of candidates) {
        if (uniqueByFingerprint.has(candidate.fingerprint)) {
          stats.duplicatesCollapsed += 1;
          continue;
        }
        uniqueByFingerprint.set(candidate.fingerprint, candidate);
      }
      const distinct = [...uniqueByFingerprint.values()];
      if (distinct.length === 1) {
        const candidate = distinct[0]!;
        if (!chosen) chosen = candidate;
        else if (revision !== chosen.revision) stats.revisionSuperseded += 1;
        else stats.refinementSuperseded += 0;
        continue;
      }
      // Несколько разных строк одной ревизии: проверяем, уточнение это или конфликт.
      const identities = new Set(distinct.map((item) => item.identity));
      const bases = new Set(distinct.map((item) => item.basis));
      if (identities.size > 1) {
        operationConflict = true;
        conflicts.push({
          operationId,
          revision,
          recordIds: distinct.map((item) => item.record.id).sort(),
          reason: "IDENTITY_CONFLICT",
        });
        addGap(gaps, "CONFLICTING_RECORDS", `Конфликтующие записи одной операции ${operationId}`, {
          operationId,
          field: "operationId",
        });
        stats.conflictsRejected += 1;
        break;
      }
      if (bases.size === 1) {
        operationConflict = true;
        conflicts.push({
          operationId,
          revision,
          recordIds: distinct.map((item) => item.record.id).sort(),
          reason: "AMOUNT_CONFLICT",
        });
        addGap(gaps, "CONFLICTING_RECORDS", `Конфликт суммы одной операции ${operationId}`, {
          operationId,
          field: "costAmount",
        });
        stats.conflictsRejected += 1;
        break;
      }
      // Разные базисы при одинаковой идентичности — уточнение: выбираем более надёжный.
      const sorted = [...distinct].sort((a, b) => {
        const delta = COST_BASIS_FIDELITY[b.basis] - COST_BASIS_FIDELITY[a.basis];
        if (delta !== 0) return delta;
        return a.record.id.localeCompare(b.record.id);
      });
      const best = sorted[0]!;
      stats.refinementSuperseded += sorted.length - 1;
      if (!chosen) chosen = best;
      else if (revision !== chosen.revision) stats.revisionSuperseded += 1;
      // Остальные ревизии будут учтены как superseded, но не добавлены.
      break;
    }
    if (operationConflict) continue;
    if (chosen) selected.push(chosen.record);
  }
  return selected;
}

function resolveManualRows(
  input: EconomicsInput,
  gaps: Gap[],
  conflicts: ConflictRecord[],
  stats: NormalizedJournal["stats"],
): ManualEntry[] {
  const prepared = (input.manualEntries ?? []).map((record, index) => prepareManualRow(record, index));
  const byOperation = new Map<string, PreparedManualRow[]>();
  for (const row of prepared) {
    const group = byOperation.get(row.operationId) ?? [];
    group.push(row);
    byOperation.set(row.operationId, group);
  }
  const selected: ManualEntry[] = [];
  for (const operationId of [...byOperation.keys()].sort()) {
    const rows = byOperation.get(operationId)!;
    const byRevision = new Map<number, PreparedManualRow[]>();
    for (const row of rows) {
      const group = byRevision.get(row.revision) ?? [];
      group.push(row);
      byRevision.set(row.revision, group);
    }
    const revisions = [...byRevision.keys()].sort((a, b) => b - a);
    let operationConflict = false;
    let chosen: PreparedManualRow | null = null;
    for (const revision of revisions) {
      const candidates = [...byRevision.get(revision)!].sort((a, b) =>
        `${a.record.id}#${a.fingerprint}`.localeCompare(`${b.record.id}#${b.fingerprint}`),
      );
      const unique = new Map<string, PreparedManualRow>();
      for (const candidate of candidates) {
        if (unique.has(candidate.fingerprint)) {
          stats.duplicatesCollapsed += 1;
          continue;
        }
        unique.set(candidate.fingerprint, candidate);
      }
      const distinct = [...unique.values()];
      if (distinct.length === 1) {
        if (!chosen) chosen = distinct[0]!;
        else if (revision !== chosen.revision) stats.revisionSuperseded += 1;
        continue;
      }
      const identities = new Set(distinct.map((item) => item.identity));
      if (identities.size > 1 || distinct.every((item) => item.record.kind === distinct[0]!.record.kind)) {
        operationConflict = true;
        conflicts.push({
          operationId,
          revision,
          recordIds: distinct.map((item) => item.record.id).sort(),
          reason: "CONFLICTING_MANUAL_RECORDS",
        });
        addGap(gaps, "CONFLICTING_MANUAL_RECORDS", `Конфликтующие записи ручной работы ${operationId}`, {
          operationId,
          field: "manualEntries",
        });
        stats.conflictsRejected += 1;
        break;
      }
      const sorted = [...distinct].sort((a, b) => a.record.id.localeCompare(b.record.id));
      const best = sorted[0]!;
      stats.refinementSuperseded += sorted.length - 1;
      if (!chosen) chosen = best;
      break;
    }
    if (operationConflict) continue;
    if (chosen) selected.push(chosen.record);
  }
  return selected;
}

function resolveReviews(
  input: EconomicsInput,
  periodToMs: number,
  gaps: Gap[],
  stats: NormalizedJournal["stats"],
): { reviews: NormalizedReview[]; latest: Map<string, NormalizedReview> } {
  const raw = input.reviews ?? [];
  const byId = new Map<string, ReviewOutcome[]>();
  for (const review of raw) {
    const group = byId.get(review.reviewId) ?? [];
    group.push(review);
    byId.set(review.reviewId, group);
  }
  const resolved: ReviewOutcome[] = [];
  for (const reviewId of [...byId.keys()].sort()) {
    const rows = [...byId.get(reviewId)!].sort((a, b) =>
      stableHash(a).localeCompare(stableHash(b)),
    );
    const unique = new Map<string, ReviewOutcome>();
    for (const row of rows) {
      const hash = stableHash(row);
      if (unique.has(hash)) {
        stats.reviewsDuplicateCollapsed += 1;
        continue;
      }
      unique.set(hash, row);
    }
    if (unique.size > 1) {
      stats.reviewsConflictRejected += 1;
      addGap(gaps, "REVIEW_CONFLICT", `Конфликтующие дубли ревью ${reviewId}`, {
        recordId: reviewId,
        field: "reviews",
      });
      continue;
    }
    resolved.push([...unique.values()][0]!);
  }
  const normalized: NormalizedReview[] = [];
  for (const review of resolved) {
    const ms = parseTime(review.reviewedAt);
    if (ms === null) {
      addGap(gaps, "INVALID_REVIEW_TIMESTAMP", `Некорректное время ревью ${review.reviewId}`, {
        recordId: review.reviewId,
        field: "reviewedAt",
      });
      continue;
    }
    if (ms > periodToMs) {
      stats.reviewsFutureExcluded += 1;
      continue;
    }
    if (!isReviewVerdict(review.verdict)) {
      addGap(gaps, "INVALID_REVIEW_VERDICT", `Неизвестный вердикт ревью ${review.reviewId}`, {
        recordId: review.reviewId,
        field: "verdict",
      });
      continue;
    }
    normalized.push({
      reviewId: review.reviewId,
      taskId: review.taskId,
      taskVersion: review.taskVersion,
      objectiveId: review.objectiveId ?? null,
      objectiveVersion: review.objectiveVersion ?? 1,
      cycleId: review.cycleId ?? null,
      professionId: review.professionId ?? null,
      contextId: review.contextId ?? null,
      verdict: review.verdict,
      reviewKind: normalizeReviewKind(review.reviewKind) ?? "initial",
      reviewedAt: new Date(ms).toISOString(),
      reviewedAtMs: ms,
      independent: review.independent !== false,
      synthetic: review.synthetic !== false,
    });
  }
  normalized.sort((a, b) =>
    `${a.taskId}@${a.taskVersion}@${a.reviewedAt}@${a.reviewId}`.localeCompare(
      `${b.taskId}@${b.taskVersion}@${b.reviewedAt}@${b.reviewId}`,
    ),
  );
  const latest = new Map<string, NormalizedReview>();
  for (const review of normalized) {
    const key = metaKey(review.taskId, review.taskVersion);
    const existing = latest.get(key);
    if (
      !existing ||
      (review.reviewedAtMs ?? 0) > (existing.reviewedAtMs ?? 0) ||
      ((review.reviewedAtMs ?? 0) === (existing.reviewedAtMs ?? 0) &&
        review.reviewId.localeCompare(existing.reviewId) > 0)
    ) {
      latest.set(key, review);
    }
  }
  return { reviews: normalized, latest };
}

function resolveLearners(
  input: EconomicsInput,
  period: { fromMs: number; toMs: number },
  gaps: Gap[],
  conflicts: ConflictRecord[],
  stats: NormalizedJournal["stats"],
): NormalizedLearnerActivity[] {
  const raw = input.learnerActivities ?? [];
  const byAttempt = new Map<string, LearnerActivityEntry[]>();
  for (const entry of raw) {
    const group = byAttempt.get(entry.attemptId) ?? [];
    group.push(entry);
    byAttempt.set(entry.attemptId, group);
  }
  const resolved: NormalizedLearnerActivity[] = [];
  for (const attemptId of [...byAttempt.keys()].sort()) {
    const rows = [...byAttempt.get(attemptId)!].sort((a, b) =>
      `${a.id}#${stableHash(a)}`.localeCompare(`${b.id}#${stableHash(b)}`),
    );
    const unique = new Map<string, LearnerActivityEntry>();
    for (const row of rows) {
      const withoutId = { ...row, id: undefined };
      const hash = stableHash(withoutId);
      if (unique.has(hash)) {
        stats.duplicatesCollapsed += 1;
        continue;
      }
      unique.set(hash, row);
    }
    if (unique.size > 1) {
      conflicts.push({
        operationId: attemptId,
        revision: 1,
        recordIds: rows.map((item) => item.id).sort(),
        reason: "LEARNER_ATTEMPT_CONFLICT",
      });
      addGap(gaps, "LEARNER_ATTEMPT_CONFLICT", `Конфликтующие записи попытки ${attemptId}`, {
        operationId: attemptId,
        field: "learnerActivities",
      });
      stats.conflictsRejected += 1;
      continue;
    }
    const entry = [...unique.values()][0]!;
    const ms = parseTime(entry.occurredAt);
    if (ms === null) {
      addGap(gaps, "INVALID_TIMESTAMP", `Некорректное время попытки ${entry.attemptId}`, {
        recordId: entry.id,
        operationId: entry.attemptId,
        field: "occurredAt",
      });
    }
    if (ms !== null && (ms < period.fromMs || ms >= period.toMs)) {
      continue;
    }
    const codes: string[] = [];
    if (entry.checkMode !== "local" && entry.checkMode !== "model" && entry.checkMode !== "expert") {
      codes.push("INVALID_CHECK_MODE");
      addGap(gaps, "INVALID_CHECK_MODE", `Неизвестный режим проверки попытки ${entry.attemptId}`, {
        recordId: entry.id,
        operationId: entry.attemptId,
        field: "checkMode",
      });
    }
    const synthetic = entry.synthetic !== false;
    const origin: CostOrigin = entry.origin ?? (synthetic ? "scenario_assumption" : "journal_observed");
    resolved.push({
      entryId: entry.id,
      attemptId: entry.attemptId,
      caseId: entry.caseId ?? null,
      taskId: entry.taskId,
      taskVersion: entry.taskVersion,
      objectiveId: entry.objectiveId ?? null,
      professionId: entry.professionId ?? null,
      timestamp: ms !== null ? new Date(ms).toISOString() : entry.occurredAt,
      timestampMs: ms,
      outcome: entry.outcome,
      checkMode: entry.checkMode,
      completed: entry.completed === true || entry.outcome === "correct",
      modelUsageId: entry.modelUsageId ?? null,
      expertMinutes: isNonNegativeFinite(entry.expertMinutes) ? entry.expertMinutes : null,
      expertHourlyRate: isNonNegativeFinite(entry.expertHourlyRate) ? entry.expertHourlyRate : null,
      expertCurrency: entry.expertCurrency ?? null,
      synthetic,
      origin,
      gapCodes: codes,
      warningCodes: [],
    });
  }
  return resolved;
}

export function normalizeEconomicsJournal(input: EconomicsInput): NormalizedJournal {
  const gaps: Gap[] = [];
  const conflicts: ConflictRecord[] = [];
  const stats: NormalizedJournal["stats"] = {
    usageRowsRead: input.usage?.length ?? 0,
    manualRowsRead: input.manualEntries?.length ?? 0,
    learnerRowsRead: input.learnerActivities?.length ?? 0,
    usageOperations: 0,
    manualOperations: 0,
    learnerAttempts: 0,
    duplicatesCollapsed: 0,
    refinementSuperseded: 0,
    revisionSuperseded: 0,
    conflictsRejected: 0,
    outsidePeriod: 0,
    invalidTimestamps: 0,
    usageUnknown: 0,
    manualUnknown: 0,
    reviewsDuplicateCollapsed: 0,
    reviewsConflictRejected: 0,
    reviewsFutureExcluded: 0,
  };
  const periodFromMs = parseTime(input.period.from);
  const periodToMs = parseTime(input.period.to);
  if (periodFromMs === null || periodToMs === null || periodFromMs >= periodToMs) {
    gaps.push({
      code: "INVALID_PERIOD",
      message: "Период должен содержать корректные from < to",
      recordId: null,
      operationId: null,
      field: "period",
      severity: "error",
    });
  }
  const fromMs = periodFromMs ?? 0;
  const toMs = periodToMs ?? 0;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: input.period.timezone }).format(new Date(0));
  } catch {
    gaps.push({
      code: "INVALID_TIMEZONE",
      message: `Неизвестный часовой пояс: ${input.period.timezone}`,
      recordId: null,
      operationId: null,
      field: "period.timezone",
      severity: "error",
    });
  }

  const { metaMap, cycleMetaMap } = buildTaskVersionMeta(input, gaps);

  const tariffs = input.tariffs ?? [];
  const tariffSeen = new Set<string>();
  for (const tariff of tariffs) {
    if (tariffSeen.has(tariff.version)) {
      addGap(gaps, "DUPLICATE_TARIFF_VERSION", `Тариф ${tariff.version} указан несколько раз`, {
        field: "tariffs",
      });
    }
    tariffSeen.add(tariff.version);
    if (!isValidCurrency(tariff.currency)) {
      addGap(gaps, "INVALID_TARIFF_CURRENCY", `Тариф ${tariff.version} имеет некорректную валюту`, {
        field: "tariffs.currency",
      });
    }
    if (
      !isNonNegativeFinite(tariff.cacheHitPerMillion) ||
      !isNonNegativeFinite(tariff.cacheMissPerMillion) ||
      !isNonNegativeFinite(tariff.outputPerMillion)
    ) {
      addGap(gaps, "INVALID_TARIFF_RATE", `Тариф ${tariff.version} содержит некорректные ставки`, {
        field: "tariffs.rates",
      });
    }
    if (tariff.confirmed !== true) {
      addGap(gaps, "TARIFF_NOT_CONFIRMED", `Тариф ${tariff.version} не подтверждён`, {
        field: "tariffs.confirmed",
        severity: "warning",
      });
    }
    if (tariff.syntheticTestRate !== true && tariff.origin !== "synthetic_test_rate") {
      addGap(
        gaps,
        "TARIFF_ORIGIN_NOT_MARKED_SYNTHETIC",
        `Тариф ${tariff.version} не помечен как тестовая ставка; модуль не подтверждает фактический тариф`,
        { field: "tariffs.origin", severity: "warning" },
      );
    }
  }

  const selectedUsage = resolveUsageRows(input, metaMap, cycleMetaMap, gaps, conflicts, stats);
  const usageConflicts = conflicts.filter(
    (conflict) => conflict.reason === "IDENTITY_CONFLICT" || conflict.reason === "AMOUNT_CONFLICT",
  );
  const normalizedUsage: NormalizedUsageEntry[] = [];
  for (const record of selectedUsage) {
    const entry = validateUsageRecord({
      record,
      prepared: prepareUsageRow(record, 0, metaMap, cycleMetaMap),
      tariffs,
      period: { fromMs, toMs },
      metaMap,
      cycleMetaMap,
      gaps,
    });
    if (entry.timestampMs !== null && (entry.timestampMs < fromMs || entry.timestampMs >= toMs)) {
      stats.outsidePeriod += 1;
      continue;
    }
    if (entry.gapCodes.includes("INVALID_TIMESTAMP")) stats.invalidTimestamps += 1;
    if (!entry.known) stats.usageUnknown += 1;
    normalizedUsage.push(entry);
  }
  for (const conflict of usageConflicts) {
    const candidates = (input.usage ?? [])
      .filter((row) => (row.operationId ?? row.id) === conflict.operationId)
      .sort((a, b) => a.id.localeCompare(b.id));
    const candidate = candidates[0];
    if (!candidate) continue;
    const eventMs = parseTime(candidate.finishedAt ?? candidate.startedAt);
    if (eventMs !== null && (eventMs < fromMs || eventMs >= toMs)) {
      stats.outsidePeriod += 1;
      continue;
    }
    const timestamp =
      eventMs !== null ? new Date(eventMs).toISOString() : new Date(fromMs).toISOString();
    normalizedUsage.push({
      recordId: `conflict-${conflict.operationId}`,
      operationId: conflict.operationId,
      revision: conflict.revision,
      cycleId: candidate.cycleId,
      step: candidate.step,
      category: "other",
      phase: "unlinked",
      changeType: "none",
      objectiveId: null,
      objectiveVersion: 1,
      taskId: null,
      taskVersion: null,
      variantKey: null,
      variantRole: "unknown",
      professionIds: [],
      contextId: null,
      reviewKind: null,
      timestamp,
      timestampMs: eventMs,
      basis: "unknown",
      known: false,
      amount: null,
      currency: isValidCurrency(candidate.currency) ? candidate.currency : null,
      tokens: null,
      tariffVersion: null,
      tariff: null,
      model: candidate.model,
      status: "conflict",
      attempt: candidate.attempt,
      errorCode: null,
      synthetic: true,
      origin: "unknown",
      confirmedChargeProven: false,
      chargeEvidence: "unknown",
      gapCodes: ["CONFLICTING_RECORDS"],
      warningCodes: [],
      learnerCaseId: null,
      learnerAttemptId: null,
    });
    stats.usageUnknown += 1;
  }
  stats.usageOperations = normalizedUsage.length;

  const selectedManual = resolveManualRows(input, gaps, conflicts, stats);
  const manualConflicts = conflicts.filter(
    (conflict) => conflict.reason === "CONFLICTING_MANUAL_RECORDS",
  );
  const normalizedManual: NormalizedManualEntry[] = [];
  for (const record of selectedManual) {
    const entry = normalizeManualEntry({
      record,
      prepared: prepareManualRow(record, 0),
      metaMap,
      cycleMetaMap,
      gaps,
    });
    if (entry.timestampMs !== null && (entry.timestampMs < fromMs || entry.timestampMs >= toMs)) {
      stats.outsidePeriod += 1;
      continue;
    }
    if (entry.gapCodes.includes("INVALID_TIMESTAMP")) stats.invalidTimestamps += 1;
    if (!entry.known) stats.manualUnknown += 1;
    normalizedManual.push(entry);
  }
  for (const conflict of manualConflicts) {
    const candidates = (input.manualEntries ?? [])
      .filter((row) => (row.operationId ?? row.id) === conflict.operationId)
      .sort((a, b) => a.id.localeCompare(b.id));
    const candidate = candidates[0];
    if (!candidate) continue;
    const occurredMs = parseTime(candidate.occurredAt);
    if (occurredMs !== null && (occurredMs < fromMs || occurredMs >= toMs)) {
      stats.outsidePeriod += 1;
      continue;
    }
    normalizedManual.push({
      entryId: `conflict-${conflict.operationId}`,
      operationId: conflict.operationId,
      revision: conflict.revision,
      kind: "other",
      reviewKind: null,
      category: "other",
      phase: "unlinked",
      changeType: "none",
      minutes: null,
      hourlyRate: null,
      amount: null,
      currency: isValidCurrency(candidate.currency) ? candidate.currency : null,
      rateVersion: null,
      timestamp:
        occurredMs !== null ? new Date(occurredMs).toISOString() : new Date(fromMs).toISOString(),
      timestampMs: occurredMs,
      cycleId: candidate.cycleId ?? null,
      objectiveId: null,
      objectiveVersion: 1,
      taskId: null,
      taskVersion: null,
      variantKey: null,
      variantRole: "unknown",
      professionIds: [],
      known: false,
      synthetic: true,
      origin: "unknown",
      gapCodes: ["CONFLICTING_MANUAL_RECORDS"],
      warningCodes: [],
    });
    stats.manualUnknown += 1;
  }
  stats.manualOperations = normalizedManual.length;

  const reviewResult = resolveReviews(input, toMs, gaps, stats);
  const normalizedLearners = resolveLearners(input, { fromMs, toMs }, gaps, conflicts, stats);
  stats.learnerAttempts = normalizedLearners.length;

  const usageByOperationId = new Map<string, NormalizedUsageEntry>();
  for (const entry of normalizedUsage) usageByOperationId.set(entry.operationId, entry);
  const manualByOperationId = new Map<string, NormalizedManualEntry>();
  for (const entry of normalizedManual) manualByOperationId.set(entry.operationId, entry);

  // Детерминированный порядок не зависит от порядка строк входа.
  normalizedUsage.sort((a, b) =>
    `${a.timestamp}@${a.cycleId}@${a.step}@${a.operationId}@${a.attempt}`.localeCompare(
      `${b.timestamp}@${b.cycleId}@${b.step}@${b.operationId}@${b.attempt}`,
    ),
  );
  normalizedManual.sort((a, b) =>
    `${a.timestamp}@${a.kind}@${a.operationId}`.localeCompare(
      `${b.timestamp}@${b.kind}@${b.operationId}`,
    ),
  );
  normalizedLearners.sort((a, b) =>
    `${a.timestamp}@${a.caseId ?? ""}@${a.attemptId}`.localeCompare(
      `${b.timestamp}@${b.caseId ?? ""}@${b.attemptId}`,
    ),
  );

  return {
    usage: normalizedUsage,
    manual: normalizedManual,
    learners: normalizedLearners,
    reviews: reviewResult.reviews,
    latestReviews: reviewResult.latest,
    taskVersionMeta: metaMap,
    gaps,
    conflicts,
    stats,
    usageByOperationId,
    manualByOperationId,
  };
}

export { metaKey, cycleTaskKey };
export type { Tariff };
