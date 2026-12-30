import { stableHash } from "../learning-automation/store.ts";
import {
  MANUAL_ENTRY_KINDS,
  type ManualEntryKind,
} from "./constants.ts";
import type {
  ComponentInvestment,
  CompositeCaseSummary,
  CostSlice,
  Gap,
  MoneyTotal,
  SensitivityConfig,
  UnitValue,
} from "./types.ts";
import type { Attribution } from "./attribution.ts";
import {
  buildMoneyTotal,
  costSliceFromEntries,
  manualMoneyItem,
  unitValues,
  usageMoneyItem,
  type MoneyItem,
} from "./money.ts";
import type {
  NormalizedJournal,
  NormalizedLearnerActivity,
  NormalizedManualEntry,
  NormalizedUsageEntry,
} from "./normalize.ts";
import {
  computeManualRate,
  type ManualRate,
  type OperationRates,
} from "./rates.ts";
import {
  isNonNegativeFinite,
  isValidCurrency,
  parseTime,
  roundNumber,
  uniqSorted,
} from "./utils.ts";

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

export interface ManualKindSummary {
  kind: ManualEntryKind;
  events: number;
  minutes: number;
  rates: Array<{
    hourlyRate: number;
    currency: string;
    rateVersion: string | null;
    origin: string;
    synthetic: boolean;
  }>;
  averageRate: ManualRate;
  total: CostSlice;
  costPerEvent: {
    denominator: number;
    value: UnitValue | null;
    reason: string | null;
  };
}

export interface ManualWorkResult {
  byKind: ManualKindSummary[];
  total: CostSlice;
  totalMinutes: number;
  review: ManualKindSummary | null;
  revision: ManualKindSummary | null;
  correction: ManualKindSummary | null;
  expert: ManualKindSummary | null;
  rollback: ManualKindSummary | null;
  publication: ManualKindSummary | null;
  localCheck: ManualKindSummary | null;
}

export function buildManualWork(
  journal: NormalizedJournal,
  attribution: Attribution,
): ManualWorkResult {
  const total = costSliceFromEntries([], attribution.manual.map((item) => item.entry));
  const entriesByKind = new Map<ManualEntryKind, NormalizedManualEntry[]>();
  for (const item of attribution.manual) {
    const list = entriesByKind.get(item.entry.kind) ?? [];
    list.push(item.entry);
    entriesByKind.set(item.entry.kind, list);
  }
  const byKind: ManualKindSummary[] = [];
  for (const kind of MANUAL_ENTRY_KINDS) {
    const entries = entriesByKind.get(kind);
    if (!entries || entries.length === 0) continue;
    const minutes = roundNumber(entries.reduce((sum, entry) => sum + (entry.minutes ?? 0), 0));
    const rateMap = new Map<string, ManualKindSummary["rates"][number]>();
    for (const entry of entries) {
      if (entry.hourlyRate === null || entry.currency === null) continue;
      const key = `${entry.currency}|${entry.hourlyRate}|${entry.rateVersion ?? ""}|${entry.origin}`;
      if (!rateMap.has(key)) {
        rateMap.set(key, {
          hourlyRate: entry.hourlyRate,
          currency: entry.currency,
          rateVersion: entry.rateVersion,
          origin: entry.origin,
          synthetic: entry.synthetic,
        });
      }
    }
    const slice = costSliceFromEntries([], entries);
    const values = unitValues(slice, entries.length, "ZERO_MANUAL_EVENTS");
    byKind.push({
      kind,
      events: entries.length,
      minutes,
      rates: [...rateMap.values()].sort((a, b) =>
        `${a.currency}|${a.hourlyRate}|${a.rateVersion ?? ""}`.localeCompare(
          `${b.currency}|${b.hourlyRate}|${b.rateVersion ?? ""}`,
        ),
      ),
      averageRate: computeManualRate(entries, kind),
      total: slice,
      costPerEvent: {
        denominator: entries.length,
        value: values.unit,
        reason: values.reason,
      },
    });
  }
  const findKind = (kind: ManualEntryKind): ManualKindSummary | null =>
    byKind.find((item) => item.kind === kind) ?? null;
  return {
    byKind,
    total,
    totalMinutes: roundNumber(
      attribution.manual.reduce((sum, item) => sum + (item.entry.minutes ?? 0), 0),
    ),
    review: findKind("manual_review"),
    revision: findKind("manual_revision"),
    correction: findKind("manual_correction"),
    expert: findKind("expert_review"),
    rollback: findKind("rollback"),
    publication: findKind("publication"),
    localCheck: findKind("local_check"),
  };
}

export interface ComponentAmortizationRow {
  id: string;
  componentId: string;
  componentVersion: string;
  currency: string | null;
  developmentHours: number | null;
  developmentHourlyRate: number | null;
  supportHoursPerPeriod: number | null;
  supportPeriods: number | null;
  supportHourlyRate: number | null;
  developmentCost: number | null;
  supportCost: number | null;
  totalFixedCost: number | null;
  expectedTotalUses: number | null;
  amortizedPerUse: number | null;
  complete: boolean;
  reason: string | null;
  origin: string;
  synthetic: boolean;
  note: string;
}

export interface ComponentsResult {
  components: ComponentAmortizationRow[];
  fixedPool: MoneyTotal;
  separateFromOperatingCosts: true;
  totalDevelopmentHours: number;
  totalSupportHours: number;
  note: string;
}

export function buildComponents(
  input: { componentInvestments?: ComponentInvestment[] },
  gaps: Gap[],
): ComponentsResult {
  const rows: ComponentAmortizationRow[] = [];
  const items: MoneyItem[] = [];
  const seen = new Map<string, string>();
  let totalDevelopmentHours = 0;
  let totalSupportHours = 0;
  const sorted = [...(input.componentInvestments ?? [])].sort((a, b) => a.id.localeCompare(b.id));
  for (const investment of sorted) {
    const hash = stableHash(investment);
    const previous = seen.get(investment.id);
    if (previous !== undefined) {
      if (previous !== hash) {
        addGap(gaps, "COMPONENT_CONFLICT", `Конфликтующие записи компонента ${investment.id}`, {
          recordId: investment.id,
          field: "componentInvestments",
        });
        continue;
      }
      continue;
    }
    seen.set(investment.id, hash);
    const codes: string[] = [];
    const currencyValid = isValidCurrency(investment.currency);
    if (!currencyValid) {
      const code = investment.currency === null ? "MISSING_CURRENCY" : "INVALID_CURRENCY";
      codes.push(code);
      addGap(gaps, code, `Компонент ${investment.componentId}: некорректная валюта`, {
        recordId: investment.id,
        field: "currency",
      });
    }
    const devHoursValid = isNonNegativeFinite(investment.developmentHours);
    if (!devHoursValid) {
      const code = investment.developmentHours === null ? "MISSING_HOURS" : "INVALID_HOURS";
      codes.push(code);
      addGap(gaps, code, `Компонент ${investment.componentId}: некорректные часы разработки`, {
        recordId: investment.id,
        field: "developmentHours",
      });
    }
    const devRateValid = isNonNegativeFinite(investment.developmentHourlyRate);
    if (!devRateValid) {
      const code =
        investment.developmentHourlyRate === null ? "MISSING_RATE" : "INVALID_RATE";
      codes.push(code);
      addGap(gaps, code, `Компонент ${investment.componentId}: некорректная ставка разработки`, {
        recordId: investment.id,
        field: "developmentHourlyRate",
      });
    }
    const supportHours = investment.supportHoursPerPeriod ?? 0;
    const supportPeriods = investment.supportPeriods ?? 1;
    const supportHoursValid = isNonNegativeFinite(supportHours);
    const supportPeriodsValid = isNonNegativeFinite(supportPeriods) && supportPeriods > 0;
    if (!supportHoursValid) {
      codes.push("INVALID_SUPPORT_HOURS");
      addGap(gaps, "INVALID_SUPPORT_HOURS", `Компонент ${investment.componentId}: некорректные часы поддержки`, {
        recordId: investment.id,
        field: "supportHoursPerPeriod",
      });
    }
    if (!supportPeriodsValid) {
      codes.push("INVALID_SUPPORT_PERIODS");
      addGap(gaps, "INVALID_SUPPORT_PERIODS", `Компонент ${investment.componentId}: некорректное число периодов поддержки`, {
        recordId: investment.id,
        field: "supportPeriods",
      });
    }
    let supportRate = investment.supportHourlyRate ?? null;
    if (supportHours > 0 && supportRate === null) {
      codes.push("MISSING_RATE");
      addGap(gaps, "MISSING_RATE", `Компонент ${investment.componentId}: не указана ставка поддержки`, {
        recordId: investment.id,
        field: "supportHourlyRate",
      });
    } else if (supportRate !== null && !isNonNegativeFinite(supportRate)) {
      codes.push("INVALID_RATE");
      addGap(gaps, "INVALID_RATE", `Компонент ${investment.componentId}: некорректная ставка поддержки`, {
        recordId: investment.id,
        field: "supportHourlyRate",
      });
      supportRate = null;
    }
    const developmentCost =
      devHoursValid && devRateValid
        ? roundNumber(investment.developmentHours! * investment.developmentHourlyRate!)
        : null;
    const supportCost =
      supportHoursValid && supportPeriodsValid && (supportHours === 0 || supportRate !== null)
        ? roundNumber(supportHours * supportPeriods * (supportRate ?? 0))
        : null;
    const totalFixedCost =
      developmentCost !== null && supportCost !== null
        ? roundNumber(developmentCost + supportCost)
        : null;
    const complete = codes.length === 0 && totalFixedCost !== null && currencyValid;
    if (complete) {
      items.push({
        currency: investment.currency,
        known: true,
        amount: totalFixedCost,
        basis: "component_fixed",
      });
    } else {
      items.push({
        currency: currencyValid ? investment.currency : null,
        known: false,
        amount: null,
        basis: "component_fixed",
        gapCode: codes[0] ?? "INCOMPLETE_COMPONENT",
      });
    }
    const uses = investment.expectedTotalUses;
    const usesValid = typeof uses === "number" && Number.isFinite(uses) && uses > 0;
    const amortizedPerUse =
      complete && usesValid ? roundNumber(totalFixedCost! / uses) : null;
    const reason = !complete
      ? `INCOMPLETE_DATA:${(codes[0] ?? "UNKNOWN").toUpperCase()}`
      : !usesValid
        ? uses === 0 || uses === null || uses === undefined
          ? "ZERO_OR_MISSING_EXPECTED_USES"
          : "INVALID_EXPECTED_USES"
        : null;
    const synthetic = investment.synthetic !== false;
    rows.push({
      id: investment.id,
      componentId: investment.componentId,
      componentVersion: investment.componentVersion,
      currency: currencyValid ? investment.currency : null,
      developmentHours: devHoursValid ? investment.developmentHours : null,
      developmentHourlyRate: devRateValid ? investment.developmentHourlyRate : null,
      supportHoursPerPeriod: supportHoursValid ? supportHours : null,
      supportPeriods: supportPeriodsValid ? supportPeriods : null,
      supportHourlyRate: supportRate,
      developmentCost,
      supportCost,
      totalFixedCost,
      expectedTotalUses: usesValid ? uses! : null,
      amortizedPerUse,
      complete,
      reason,
      origin: investment.origin ?? (synthetic ? "synthetic_test_rate" : "journal_observed"),
      synthetic,
      note: complete && usesValid
        ? "Разовая разработка и поддержка амортизируются по сценарному объёму использований"
        : "Неполные данные: частичная сумма не выдаётся за полную",
    });
    if (devHoursValid) totalDevelopmentHours = roundNumber(totalDevelopmentHours + investment.developmentHours!);
    if (supportHoursValid && supportPeriodsValid) {
      totalSupportHours = roundNumber(totalSupportHours + supportHours * supportPeriods);
    }
  }
  return {
    components: rows,
    fixedPool: buildMoneyTotal(items),
    separateFromOperatingCosts: true,
    totalDevelopmentHours,
    totalSupportHours,
    note:
      "Разработка и поддержка компонента — отдельная инвестиция; она не смешивается с переменными затратами периода и не приписывается каждой попытке",
  };
}

export interface LearnerActivityCost {
  attemptId: string;
  caseId: string | null;
  taskId: string;
  taskVersion: number;
  professionId: string | null;
  outcome: string;
  checkMode: string;
  completed: boolean;
  localCheck: boolean;
  modelLinkedUsageId: string | null;
  gapCodes: string[];
  modelMoney: MoneyItem | null;
  expertMoney: MoneyItem | null;
}

export interface CompositeCaseCostResult {
  caseId: string;
  professionId: string;
  source: string;
  totalActions: number;
  completedActions: number;
  caseCompleted: boolean;
  attempts: number;
  completedActivities: number;
  localChecks: number;
  modelAttempts: number;
  expertAttempts: number;
  total: CostSlice;
  costPerAttempt: UnitValue | null;
  costPerCompletedAction: UnitValue | null;
  costPerCase: UnitValue | null;
  reasonPerCase: string | null;
  gapCodes: string[];
}

export interface LearnerResult {
  attempts: number;
  completedTasks: number;
  localCheckAttempts: number;
  modelAttempts: number;
  expertAttempts: number;
  total: CostSlice;
  costPerAttempt: ReturnType<typeof unitValues>;
  costPerCompletedTask: ReturnType<typeof unitValues>;
  localCheck: {
    attempts: number;
    providerCalls: 0;
    cost: 0;
    basis: "contract_rule";
    note: string;
  };
  compositeCases: CompositeCaseCostResult[];
  activities: LearnerActivityCost[];
  note: string;
}

function findUsage(
  journal: NormalizedJournal,
  id: string,
): NormalizedUsageEntry | null {
  return (
    journal.usageByOperationId.get(id) ??
    journal.usage.find((entry) => entry.recordId === id) ??
    null
  );
}

function emptySlice(): CostSlice {
  const empty = buildMoneyTotal([]);
  return { model: empty, manual: empty, combined: empty };
}

function sliceFromItems(modelItems: MoneyItem[], expertItems: MoneyItem[]): CostSlice {
  const model = buildMoneyTotal(modelItems);
  const manual = buildMoneyTotal(expertItems);
  const combined = buildMoneyTotal([...modelItems, ...expertItems]);
  return { model, manual, combined };
}

export function buildLearners(
  input: { compositeCases?: CompositeCaseSummary[] },
  journal: NormalizedJournal,
  gaps: Gap[],
): LearnerResult {
  const activities: LearnerActivityCost[] = [];
  const modelItems: MoneyItem[] = [];
  const expertItems: MoneyItem[] = [];
  let localChecks = 0;
  let modelAttempts = 0;
  let expertAttempts = 0;

  for (const learner of journal.learners) {
    const codes: string[] = [];
    const linked = learner.modelUsageId ? findUsage(journal, learner.modelUsageId) : null;
    let modelMoney: MoneyItem | null = null;
    let expertMoney: MoneyItem | null = null;
    if (learner.checkMode === "model") {
      modelAttempts += 1;
      if (!linked) {
        codes.push("LEARNER_MODEL_USAGE_MISSING");
        addGap(gaps, "LEARNER_MODEL_USAGE_MISSING", `Попытка ${learner.attemptId} ожидает модель, но записи usage нет`, {
          recordId: learner.entryId,
          operationId: learner.attemptId,
          field: "modelUsageId",
        });
        modelMoney = { currency: null, known: false, amount: null, basis: "unknown", gapCode: "LEARNER_MODEL_USAGE_MISSING" };
      } else {
        modelMoney = usageMoneyItem(linked);
      }
    } else if (learner.checkMode === "local") {
      if (linked) {
        codes.push("LOCAL_CHECK_HAS_MODEL_USAGE");
        addGap(gaps, "LOCAL_CHECK_HAS_MODEL_USAGE", `Локальная проверка ${learner.attemptId} имеет связанный вызов модели`, {
          recordId: learner.entryId,
          operationId: learner.attemptId,
          field: "modelUsageId",
          severity: "warning",
        });
        modelMoney = usageMoneyItem(linked);
      } else {
        localChecks += 1;
      }
    } else if (learner.checkMode === "expert") {
      expertAttempts += 1;
      if (linked) modelMoney = usageMoneyItem(linked);
      if (
        learner.expertMinutes === null ||
        learner.expertHourlyRate === null ||
        !isValidCurrency(learner.expertCurrency)
      ) {
        codes.push("LEARNER_EXPERT_COST_MISSING");
        addGap(gaps, "LEARNER_EXPERT_COST_MISSING", `Экспертная проверка ${learner.attemptId} без минут/ставки/валюты`, {
          recordId: learner.entryId,
          operationId: learner.attemptId,
          field: "expertMinutes/expertHourlyRate/expertCurrency",
        });
        expertMoney = {
          currency: isValidCurrency(learner.expertCurrency) ? learner.expertCurrency : null,
          known: false,
          amount: null,
          basis: "manual_time",
          gapCode: "LEARNER_EXPERT_COST_MISSING",
        };
      } else {
        expertMoney = {
          currency: learner.expertCurrency,
          known: true,
          amount: roundNumber((learner.expertMinutes / 60) * learner.expertHourlyRate),
          basis: "manual_time",
        };
      }
    } else {
      addGap(gaps, "INVALID_CHECK_MODE", `Неизвестный режим проверки ${learner.attemptId}`, {
        recordId: learner.entryId,
        operationId: learner.attemptId,
        field: "checkMode",
      });
      modelMoney = { currency: null, known: false, amount: null, basis: "unknown", gapCode: "INVALID_CHECK_MODE" };
    }
    if (modelMoney) modelItems.push(modelMoney);
    if (expertMoney) expertItems.push(expertMoney);
    activities.push({
      attemptId: learner.attemptId,
      caseId: learner.caseId,
      taskId: learner.taskId,
      taskVersion: learner.taskVersion,
      professionId: learner.professionId,
      outcome: learner.outcome,
      checkMode: learner.checkMode,
      completed: learner.completed,
      localCheck: learner.checkMode === "local" && !linked,
      modelLinkedUsageId: linked ? linked.operationId : null,
      gapCodes: [...codes, ...learner.gapCodes],
      modelMoney,
      expertMoney,
    });
  }
  const total = sliceFromItems(modelItems, expertItems);
  const attempts = activities.length;
  const completedTasks = activities.filter((item) => item.completed).length;
  const costPerAttempt = unitValues(total, attempts, "ZERO_LEARNER_ATTEMPTS");
  const costPerCompletedTask = unitValues(total, completedTasks, "ZERO_COMPLETED_TASKS");

  const caseGroups = new Map<string, NormalizedLearnerActivity[]>();
  for (const learner of journal.learners) {
    if (!learner.caseId) continue;
    const list = caseGroups.get(learner.caseId) ?? [];
    list.push(learner);
    caseGroups.set(learner.caseId, list);
  }
  const summaries = new Map<string, CompositeCaseSummary>();
  for (const summary of input.compositeCases ?? []) summaries.set(summary.caseId, summary);
  const compositeCases: CompositeCaseCostResult[] = [];
  for (const caseId of [...caseGroups.keys()].sort()) {
    const learners = caseGroups.get(caseId)!;
    const activitiesForCase = activities.filter((item) => item.caseId === caseId);
    const summary = summaries.get(caseId);
    const uniqueTasks = new Set(learners.map((item) => `${item.taskId}@${item.taskVersion}`));
    const completedActivities = learners.filter((item) => item.completed).length;
    const totalActions = summary?.totalActions ?? uniqueTasks.size;
    const completedActions = summary?.completedActions ?? completedActivities;
    const caseCompleted = summary?.caseCompleted ?? (completedActivities === uniqueTasks.size && uniqueTasks.size > 0);
    const caseModelItems = activitiesForCase
      .map((item) => item.modelMoney)
      .filter((item): item is MoneyItem => item !== null);
    const caseExpertItems = activitiesForCase
      .map((item) => item.expertMoney)
      .filter((item): item is MoneyItem => item !== null);
    const caseSlice = sliceFromItems(caseModelItems, caseExpertItems);
    const perAttempt = unitValues(caseSlice, learners.length, "ZERO_CASE_ATTEMPTS");
    const perAction = unitValues(caseSlice, completedActions, "ZERO_COMPLETED_ACTIONS");
    const perCase = unitValues(caseSlice, caseCompleted ? 1 : 0, "CASE_NOT_COMPLETED");
    const codes = uniqSorted([
      ...activitiesForCase.flatMap((item) => item.gapCodes),
      ...(summary && summary.completedActions !== completedActivities
        ? ["CASE_COMPLETED_COUNT_MISMATCH"]
        : []),
    ]);
    if (summary && summary.completedActions !== completedActivities) {
      addGap(
        gaps,
        "CASE_COMPLETED_COUNT_MISMATCH",
        `Кейс ${caseId}: сводка DS-09.7 и журнал попыток расходятся по завершённым действиям`,
        { recordId: caseId, field: "compositeCases.completedActions", severity: "warning" },
      );
    }
    compositeCases.push({
      caseId,
      professionId: summary?.professionId ?? learners[0]?.professionId ?? "unknown",
      source: summary?.source ?? "derived_from_activities",
      totalActions,
      completedActions,
      caseCompleted,
      attempts: learners.length,
      completedActivities,
      localChecks: activitiesForCase.filter((item) => item.localCheck).length,
      modelAttempts: activitiesForCase.filter((item) => item.modelLinkedUsageId !== null || item.checkMode === "model").length,
      expertAttempts: activitiesForCase.filter((item) => item.checkMode === "expert").length,
      total: caseSlice,
      costPerAttempt: perAttempt.unit,
      costPerCompletedAction: perAction.unit,
      costPerCase: perCase.unit,
      reasonPerCase: perCase.reason,
      gapCodes: codes,
    });
  }
  return {
    attempts,
    completedTasks,
    localCheckAttempts: localChecks,
    modelAttempts,
    expertAttempts,
    total,
    costPerAttempt,
    costPerCompletedTask,
    localCheck: {
      attempts: localChecks,
      providerCalls: 0,
      cost: 0,
      basis: "contract_rule",
      note: "Локальная детерминированная проверка не вызывает провайдера и не создаёт обязательный платный вызов",
    },
    compositeCases,
    activities,
    note:
      "Переменные затраты прохождения считаются только по записям журнала; локальная проверка даёт 0 обращений к модели, эксперт учитывается отдельно",
  };
}

interface SensitivityByCurrencyValue {
  currency: string;
  value: number | null;
  complete: boolean;
  reason: string | null;
}

interface SensitivityMoneyByCurrency {
  currency: string;
  values: Record<string, number | null>;
  complete: boolean;
  reason: string | null;
}

function singleOrNull<T extends { currency: string }>(
  byCurrency: Record<string, T>,
  pick: (row: T) => number | null,
): { value: number | null; currency: string | null; reason: string | null } {
  const currencies = Object.keys(byCurrency).sort();
  if (currencies.length === 1) {
    const row = byCurrency[currencies[0]!]!;
    return { value: pick(row), currency: currencies[0]!, reason: null };
  }
  if (currencies.length > 1) return { value: null, currency: null, reason: "MULTIPLE_CURRENCIES" };
  return { value: null, currency: null, reason: "NO_DATA" };
}

export interface SensitivityResult {
  returnShare: Array<{
    returnShare: number;
    currency: string | null;
    revisionBundleCost: number | null;
    extraPerAcceptedVersion: number | null;
    totalExtraCost: number | null;
    costPerAcceptedVersion: number | null;
    complete: boolean;
    reason: string | null;
    byCurrency: Record<string, SensitivityMoneyByCurrency>;
    origin: "scenario_assumption";
    note: string;
  }>;
  tokenPriceVolume: Array<{
    priceMultiplier: number;
    volumeMultiplier: number;
    currency: string | null;
    totalTokenCost: number | null;
    perAcceptedObjective: number | null;
    perAcceptedTaskVersion: number | null;
    coveredEntries: number;
    learnerEntries?: number;
    learnerTokenCost?: number | null;
    complete: boolean;
    reason: string | null;
    byCurrency: Record<string, SensitivityMoneyByCurrency>;
    coveredBasis: "usage_calculated";
    origin: "scenario_assumption";
    note: string;
  }>;
  expertReviewShare: Array<{
    expertShare: number;
    currency: string | null;
    expertUnitCost: number | null;
    costPerAttempt: number | null;
    costPerCompletedTask: number | null;
    totalCost: number | null;
    complete: boolean;
    reason: string | null;
    byCurrency: Record<string, SensitivityMoneyByCurrency>;
    origin: "scenario_assumption";
    note: string;
  }>;
  reuseScale: {
    components: Array<{
      totalUses: number;
      currency: string | null;
      fixedPool: number | null;
      amortizedPerUse: number | null;
      complete: boolean;
      reason: string | null;
      byCurrency: Record<string, SensitivityMoneyByCurrency>;
      origin: "scenario_assumption";
      note: string;
    }>;
    sharedObjectives: Array<{
      professionCount: number;
      currency: string | null;
      sharedObjectiveCost: number | null;
      allocatedSharePerProfession: number | null;
      complete: boolean;
      reason: string | null;
      byCurrency: Record<string, SensitivityMoneyByCurrency>;
      origin: "scenario_assumption";
      note: string;
    }>;
  };
}

export function buildSensitivity(params: {
  input: { sensitivity?: SensitivityConfig; manualEntries?: unknown };
  journal: NormalizedJournal;
  attribution: Attribution;
  operationRates: OperationRates;
  components: ComponentsResult;
  learners: LearnerResult;
  acceptedTaskVersionUnitByCurrency: Record<string, UnitValue>;
  sharedObjectiveTotals: Array<{ objectiveId: string; professionIds: string[]; total: CostSlice }>;
  manualByCurrency?: Record<string, number>;
}): SensitivityResult {
  const config = params.input.sensitivity ?? {};
  const gaps = params.journal.gaps;

  // 1. Доля возвратов.
  const returnShares = config.returnShares ?? [0, 0.1, 0.25, 0.5];
  const revisionBundleByCurrency: Record<string, number | null> = {};
  const currencies = new Set<string>([
    ...Object.keys(params.operationRates.generatorRevision.byCurrency),
    ...Object.keys(params.operationRates.generator.byCurrency),
    ...Object.keys(params.operationRates.methodologistOwn.byCurrency),
    ...Object.keys(params.operationRates.methodologistCompare.byCurrency),
  ]);
  for (const currency of currencies) {
    const revisionRate =
      params.operationRates.generatorRevision.byCurrency[currency]?.average ??
      params.operationRates.generator.byCurrency[currency]?.average ??
      null;
    const own = params.operationRates.methodologistOwn.byCurrency[currency]?.average ?? null;
    const compare = params.operationRates.methodologistCompare.byCurrency[currency]?.average ?? null;
    revisionBundleByCurrency[currency] =
      revisionRate !== null && own !== null && compare !== null
        ? roundNumber(revisionRate + own + compare)
        : null;
  }
  const acceptedVersionsCount = params.attribution.activeAcceptedVersions.length;
  const acceptedUnitByCurrency: Record<string, number | null> = {};
  for (const [currency, value] of Object.entries(params.acceptedTaskVersionUnitByCurrency)) {
    acceptedUnitByCurrency[currency] = value.combined;
  }
  const returnShare = returnShares.map((share) => {
    const byCurrency: Record<string, SensitivityMoneyByCurrency> = {};
    for (const currency of Object.keys(revisionBundleByCurrency).sort()) {
      const bundle = revisionBundleByCurrency[currency] ?? null;
      const base = acceptedUnitByCurrency[currency] ?? null;
      const extraPerVersion = bundle !== null ? roundNumber(share * bundle) : null;
      const totalExtra =
        bundle !== null ? roundNumber(share * bundle * acceptedVersionsCount) : null;
      const costPerVersion =
        base !== null && extraPerVersion !== null ? roundNumber(base + extraPerVersion) : null;
      byCurrency[currency] = {
        currency,
        values: {
          revisionBundleCost: bundle,
          extraPerAcceptedVersion: extraPerVersion,
          totalExtraCost: totalExtra,
          costPerAcceptedVersion: costPerVersion,
        },
        complete: bundle !== null && base !== null,
        reason:
          bundle === null
            ? "REVISION_RATE_MISSING"
            : base === null
              ? "ACCEPTED_VERSION_UNIT_MISSING"
              : null,
      };
    }
    const picked = singleOrNull(byCurrency, (row) => row.values.extraPerAcceptedVersion ?? null);
    const selected = picked.currency ? byCurrency[picked.currency] : null;
    return {
      returnShare: share,
      currency: picked.currency,
      revisionBundleCost: selected?.values.revisionBundleCost ?? null,
      extraPerAcceptedVersion: selected?.values.extraPerAcceptedVersion ?? null,
      totalExtraCost: selected?.values.totalExtraCost ?? null,
      costPerAcceptedVersion: selected?.values.costPerAcceptedVersion ?? null,
      complete: selected?.complete ?? false,
      reason: picked.reason ?? selected?.reason ?? null,
      byCurrency,
      origin: "scenario_assumption" as const,
      note: "Доля возвратов применяется к числу активных принятых версий; стоимость возврата = доработка генератора + собственное решение и сверка методолога",
    };
  });

  // 2. Цена/объём токенов.
  const priceMultipliers = config.priceMultipliers ?? [0.5, 1, 1.5, 2];
  const volumeMultipliers = config.volumeMultipliers ?? [0.75, 1, 1.5, 2];
  const allCovered = params.journal.usage.filter(
    (entry) =>
      entry.known &&
      entry.basis === "usage_calculated" &&
      entry.amount !== null &&
      entry.currency !== null &&
      entry.tokens !== null &&
      entry.tariff !== null,
  );
  const isLearnerEntry = (entry: (typeof allCovered)[number]) =>
    entry.category === "learner_attempt" ||
    entry.phase === "learning" ||
    entry.learnerCaseId !== null ||
    entry.learnerAttemptId !== null;
  // Производственный и ученический пулы не смешиваются.
  const covered = allCovered.filter((entry) => !isLearnerEntry(entry));
  const learnerCovered = allCovered.filter((entry) => isLearnerEntry(entry));
  const learnerTotalByCurrency: Record<string, number> = {};
  for (const entry of learnerCovered) {
    learnerTotalByCurrency[entry.currency!] = roundNumber(
      (learnerTotalByCurrency[entry.currency!] ?? 0) + entry.amount!,
    );
  }
  const baseByCurrency: Record<string, number> = {};
  for (const entry of covered) {
    baseByCurrency[entry.currency!] = roundNumber(
      (baseByCurrency[entry.currency!] ?? 0) + entry.amount!,
    );
  }
  const tokenPriceVolume: SensitivityResult["tokenPriceVolume"] = [];
  for (const priceMultiplier of priceMultipliers) {
    for (const volumeMultiplier of volumeMultipliers) {
      const byCurrency: Record<string, SensitivityMoneyByCurrency> = {};
      for (const currency of Object.keys(baseByCurrency).sort()) {
        const total = roundNumber(
          baseByCurrency[currency]! * priceMultiplier * volumeMultiplier,
        );
        const perObjective =
          params.attribution.acceptedObjectiveKeys.length > 0
            ? roundNumber(total / params.attribution.acceptedObjectiveKeys.length)
            : null;
        const perVersion =
          acceptedVersionsCount > 0 ? roundNumber(total / acceptedVersionsCount) : null;
        byCurrency[currency] = {
          currency,
          values: {
            totalTokenCost: total,
            perAcceptedObjective: perObjective,
            perAcceptedTaskVersion: perVersion,
          },
          complete: true,
          reason:
            params.attribution.acceptedObjectiveKeys.length === 0
              ? "ZERO_ACCEPTED_OBJECTIVES"
              : acceptedVersionsCount === 0
                ? "ZERO_ACCEPTED_TASK_VERSIONS"
                : null,
        };
      }
      const picked = singleOrNull(byCurrency, (row) => row.values.totalTokenCost ?? null);
      const selected = picked.currency ? byCurrency[picked.currency] : null;
      tokenPriceVolume.push({
        priceMultiplier,
        volumeMultiplier,
        currency: picked.currency,
        totalTokenCost: selected?.values.totalTokenCost ?? null,
        perAcceptedObjective: selected?.values.perAcceptedObjective ?? null,
        perAcceptedTaskVersion: selected?.values.perAcceptedTaskVersion ?? null,
        coveredEntries: covered.length,
        learnerEntries: learnerCovered.length,
        learnerTokenCost:
          Object.keys(learnerTotalByCurrency).length === 1
            ? learnerTotalByCurrency[Object.keys(learnerTotalByCurrency)[0]!] ?? 0
            : null,
        complete: covered.length > 0 && (selected?.complete ?? false),
        reason: covered.length === 0 ? "NO_USAGE_CALCULATED_ENTRIES" : picked.reason ?? selected?.reason ?? null,
        byCurrency,
        coveredBasis: "usage_calculated",
        origin: "scenario_assumption",
        note: "Сценарий масштабирует только проверенные записи usage_calculated с токенами и тарифом; unknown, estimated, confirmed_charge и ручной труд не масштабируются",
      });
    }
  }

  // 3. Доля экспертной проверки.
  const expertShares = config.expertShares ?? [0, 0.1, 0.25, 0.5];
  const expertUnitByCurrency: Record<string, number | null> = {};
  const expertUnitConfig = config.expertReviewUnit;
  if (
    expertUnitConfig &&
    isNonNegativeFinite(expertUnitConfig.minutes) &&
    isNonNegativeFinite(expertUnitConfig.hourlyRate) &&
    isValidCurrency(expertUnitConfig.currency)
  ) {
    expertUnitByCurrency[expertUnitConfig.currency] = roundNumber(
      (expertUnitConfig.minutes / 60) * expertUnitConfig.hourlyRate,
    );
  }
  const expertManual = params.attribution.manual.filter(
    (item) => item.entry.kind === "expert_review",
  );
  if (expertManual.length > 0) {
    const groups = new Map<string, { amount: number; count: number }>();
    for (const item of expertManual) {
      if (!item.entry.known || item.entry.amount === null || item.entry.currency === null) continue;
      const group = groups.get(item.entry.currency) ?? { amount: 0, count: 0 };
      group.amount += item.entry.amount;
      group.count += 1;
      groups.set(item.entry.currency, group);
    }
    for (const [currency, group] of groups.entries()) {
      if (!expertUnitByCurrency[currency] && group.count > 0) {
        expertUnitByCurrency[currency] = roundNumber(group.amount / group.count);
      }
    }
  }
  const learnerModel = params.learners.total.model;
  const expertCurrencies = new Set<string>([
    ...Object.keys(learnerModel.byCurrency),
    ...Object.keys(expertUnitByCurrency),
  ]);
  const expertReviewShare = expertShares.map((share) => {
    const byCurrency: Record<string, SensitivityMoneyByCurrency> = {};
    for (const currency of [...expertCurrencies].sort()) {
      const modelRow = learnerModel.byCurrency[currency];
      const baseModelTotal = modelRow?.knownAmount ?? 0;
      const baseComplete =
        learnerModel.unknownCount === 0 &&
        Object.values(learnerModel.byCurrency).every((row) => row.complete);
      const unknownModel = learnerModel.unknownCount > 0;
      const expertUnit = expertUnitByCurrency[currency] ?? null;
      const attempts = params.learners.attempts;
      const completed = params.learners.completedTasks;
      const extraTotal = expertUnit !== null ? roundNumber(share * expertUnit * attempts) : null;
      const total = expertUnit !== null ? roundNumber(baseModelTotal + extraTotal!) : null;
      const perAttempt =
        expertUnit !== null && attempts > 0
          ? roundNumber((baseModelTotal + extraTotal!) / attempts)
          : null;
      const perCompleted =
        expertUnit !== null && completed > 0
          ? roundNumber((baseModelTotal + extraTotal!) / completed)
          : null;
      const complete =
        expertUnit !== null && !unknownModel && (attempts === 0 || baseComplete);
      const reason =
        expertUnit === null
          ? "NO_EXPERT_RATE"
          : attempts === 0
            ? "ZERO_LEARNER_ATTEMPTS"
            : unknownModel
              ? "LEARNER_MODEL_COST_UNKNOWN"
              : completed === 0
                ? "ZERO_COMPLETED_TASKS"
                : null;
      byCurrency[currency] = {
        currency,
        values: {
          expertUnitCost: expertUnit,
          costPerAttempt: perAttempt,
          costPerCompletedTask: perCompleted,
          totalCost: total,
        },
        complete,
        reason,
      };
    }
    const picked = singleOrNull(byCurrency, (row) => row.values.costPerAttempt ?? null);
    const selected = picked.currency ? byCurrency[picked.currency] : null;
    return {
      expertShare: share,
      currency: picked.currency,
      expertUnitCost: selected?.values.expertUnitCost ?? null,
      costPerAttempt: selected?.values.costPerAttempt ?? null,
      costPerCompletedTask: selected?.values.costPerCompletedTask ?? null,
      totalCost: selected?.values.totalCost ?? null,
      complete: selected?.complete ?? false,
      reason: picked.reason ?? selected?.reason ?? null,
      byCurrency,
      origin: "scenario_assumption" as const,
      note: "Доля экспертной проверки добавляется к переменным затратам модели; локальная проверка остаётся без платного вызова",
    };
  });

  // 4. Масштаб повторного использования: компоненты и общие цели.
  const reuseScales = config.reuseScales ?? [100, 1000, 5000, 10000];
  const fixedByCurrency = params.components.fixedPool.byCurrency;
  const componentRows: SensitivityResult["reuseScale"]["components"] = [];
  for (const totalUses of reuseScales) {
    const byCurrency: Record<string, SensitivityMoneyByCurrency> = {};
    for (const currency of Object.keys(fixedByCurrency).sort()) {
      const row = fixedByCurrency[currency]!;
      const fixedPool = row.knownAmount;
      const amortized =
        row.complete && totalUses > 0 ? roundNumber(fixedPool / totalUses) : null;
      byCurrency[currency] = {
        currency,
        values: {
          fixedPool,
          amortizedPerUse: amortized,
        },
        complete: row.complete && totalUses > 0,
        reason: !row.complete
          ? "INCOMPLETE_COMPONENT_DATA"
          : totalUses <= 0
            ? "ZERO_REUSE_SCALE"
            : null,
      };
    }
    const picked = singleOrNull(byCurrency, (row) => row.values.amortizedPerUse ?? null);
    const selected = picked.currency ? byCurrency[picked.currency] : null;
    componentRows.push({
      totalUses,
      currency: picked.currency,
      fixedPool: selected?.values.fixedPool ?? null,
      amortizedPerUse: selected?.values.amortizedPerUse ?? null,
      complete:
        selected !== undefined &&
        selected !== null &&
        (selected.complete ?? false) &&
        Object.keys(fixedByCurrency).length > 0,
      reason:
        Object.keys(fixedByCurrency).length === 0
          ? "NO_COMPONENT_INVESTMENTS"
          : picked.reason ?? selected?.reason ?? null,
      byCurrency,
      origin: "scenario_assumption",
      note: "Амортизация разовой разработки и поддержки по сценарному числу использований",
    });
  }
  const sharedByCurrency: Record<string, number> = {};
  for (const shared of params.sharedObjectiveTotals) {
    for (const [currency, row] of Object.entries(shared.total.combined.byCurrency)) {
      sharedByCurrency[currency] = roundNumber(
        (sharedByCurrency[currency] ?? 0) + row.knownAmount,
      );
    }
  }
  const professionCounts = config.professionCounts ?? [1, 2, 3, 4];
  const sharedRows: SensitivityResult["reuseScale"]["sharedObjectives"] = [];
  for (const professionCount of professionCounts) {
    const byCurrency: Record<string, SensitivityMoneyByCurrency> = {};
    for (const currency of Object.keys(sharedByCurrency).sort()) {
      const total = sharedByCurrency[currency]!;
      const allocated = professionCount > 0 ? roundNumber(total / professionCount) : null;
      byCurrency[currency] = {
        currency,
        values: { sharedObjectiveCost: total, allocatedSharePerProfession: allocated },
        complete: professionCount > 0,
        reason: professionCount <= 0 ? "INVALID_PROFESSION_COUNT" : null,
      };
    }
    const picked = singleOrNull(byCurrency, (row) => row.values.allocatedSharePerProfession ?? null);
    const selected = picked.currency ? byCurrency[picked.currency] : null;
    sharedRows.push({
      professionCount,
      currency: picked.currency,
      sharedObjectiveCost: selected?.values.sharedObjectiveCost ?? null,
      allocatedSharePerProfession: selected?.values.allocatedSharePerProfession ?? null,
      complete:
        Object.keys(sharedByCurrency).length > 0 &&
        professionCount > 0 &&
        (selected?.complete ?? false),
      reason:
        Object.keys(sharedByCurrency).length === 0
          ? "NO_SHARED_OBJECTIVES"
          : picked.reason ?? selected?.reason ?? null,
      byCurrency,
      origin: "scenario_assumption",
      note: "Общая цель нескольких профессий делится равными долями; глобально учитывается один раз",
    });
  }

  void gaps;
  return {
    returnShare,
    tokenPriceVolume,
    expertReviewShare,
    reuseScale: { components: componentRows, sharedObjectives: sharedRows },
  };
}
