/**
 * DS-10.1 · F7. Экономика локального контура: раздельные категории расходов,
 * сверка журнала и отчёта, неизвестные затраты и предварительный расчёт E1.
 * Оценка по тарифам никогда не выдаётся за подтверждённое списание.
 */

export const E1_PRICING_VERIFIED_AT = "2026-12-29";
export const E1_RATES_PER_MILLION = {
  flash: { input: 0.15, output: 0.6 },
  pro: { input: 0.66, output: 1.98 },
} as const;
export const E1_BUDGET_PROPOSAL_USD = 5;
export const E1_FIRST_STAGE_LIMIT_USD = 1;
export const E1_DEFAULT_AVAILABLE_USD = 0;

export interface E1OperationSpec {
  id: string;
  label: string;
  model: "flash" | "pro";
  inputTokens: number;
  outputTokens: number;
  countE1a: number;
  countE1: number;
}

export const E1_OPERATIONS: E1OperationSpec[] = [
  { id: "topic_plan", label: "План темы", model: "pro", inputTokens: 12000, outputTokens: 2000, countE1a: 1, countE1: 1 },
  { id: "theory_sources", label: "Основания и теория на занятие", model: "flash", inputTokens: 15000, outputTokens: 7500, countE1a: 1, countE1: 8 },
  { id: "exercise_variant", label: "Вариант упражнения с правилами", model: "flash", inputTokens: 6000, outputTokens: 3000, countE1a: 6, countE1: 40 },
  { id: "solution_compare", label: "Решение и сравнение, два запроса на вариант", model: "pro", inputTokens: 6000, outputTokens: 2000, countE1a: 12, countE1: 80 },
  { id: "lesson_review", label: "Ревью занятия", model: "pro", inputTokens: 12000, outputTokens: 2000, countE1a: 1, countE1: 8 },
  { id: "program_review", label: "Ревью программы", model: "pro", inputTokens: 24000, outputTokens: 4000, countE1a: 0, countE1: 1 },
  { id: "text_check_flash", label: "Текстовые проверки Flash", model: "flash", inputTokens: 2000, outputTokens: 500, countE1a: 24, countE1: 24 },
  { id: "text_check_pro", label: "Текстовые проверки Pro", model: "pro", inputTokens: 2000, outputTokens: 500, countE1a: 24, countE1: 24 },
];

export function operationUnitCostUsd(params: {
  model: "flash" | "pro";
  inputTokens: number;
  outputTokens: number;
  pricing: "offpeak" | "peak";
}): number {
  const rates = E1_RATES_PER_MILLION[params.model];
  const multiplier = params.pricing === "peak" ? 2 : 1;
  return (
    ((params.inputTokens * rates.input + params.outputTokens * rates.output) * multiplier) / 1_000_000
  );
}

export interface E1Estimate {
  pricing: "offpeak" | "peak";
  reserveShare: number;
  operations: Array<{
    id: string;
    label: string;
    model: string;
    unitUsd: number;
    countE1a: number;
    countE1: number;
    costE1aUsd: number;
    costE1Usd: number;
    reserveApplied: boolean;
  }>;
  productionE1aUsd: number;
  textChecksE1aUsd: number;
  productionE1Usd: number;
  textChecksE1Usd: number;
  e1aUsd: number;
  e1TotalUsd: number;
  e1bAdditionalUsd: number;
  budgetLimitUsd: number;
  firstStageLimitUsd: number;
  defaultAvailableUsd: number;
  externalCallsExecuted: 0;
  notes: string[];
}

/**
 * Пересчёт E1 по тарифам. Резерв 20% применяется к производственным операциям,
 * текстовые проверки добавляются по факту count × unit (как в проверяемой арифметике ТЗ).
 */
export function computeE1Estimate(params: {
  pricing?: "offpeak" | "peak";
  reserveShare?: number;
} = {}): E1Estimate {
  const pricing = params.pricing ?? "offpeak";
  const reserveShare = params.reserveShare ?? 0.2;
  const operations = E1_OPERATIONS.map((operation) => {
    const unitUsd = operationUnitCostUsd({
      model: operation.model,
      inputTokens: operation.inputTokens,
      outputTokens: operation.outputTokens,
      pricing,
    });
    const isTextCheck = operation.id.startsWith("text_check");
    return {
      id: operation.id,
      label: operation.label,
      model: operation.model,
      unitUsd,
      countE1a: operation.countE1a,
      countE1: operation.countE1,
      costE1aUsd: unitUsd * operation.countE1a,
      costE1Usd: unitUsd * operation.countE1,
      reserveApplied: !isTextCheck,
    };
  });
  const productionE1aUsd = operations
    .filter((item) => item.reserveApplied)
    .reduce((sum, item) => sum + item.costE1aUsd, 0);
  const textChecksE1aUsd = operations
    .filter((item) => !item.reserveApplied)
    .reduce((sum, item) => sum + item.costE1aUsd, 0);
  const productionE1Usd = operations
    .filter((item) => item.reserveApplied)
    .reduce((sum, item) => sum + item.costE1Usd, 0);
  const textChecksE1Usd = operations
    .filter((item) => !item.reserveApplied)
    .reduce((sum, item) => sum + item.costE1Usd, 0);
  const round = (value: number) => Math.round(value * 1_000_000_000) / 1_000_000_000;
  const e1aUsd = round(productionE1aUsd * (1 + reserveShare) + textChecksE1aUsd);
  const e1TotalUsd = round(productionE1Usd * (1 + reserveShare) + textChecksE1Usd);
  const e1bAdditionalUsd = round(e1TotalUsd - e1aUsd);
  return {
    pricing,
    reserveShare,
    operations,
    productionE1aUsd: round(productionE1aUsd),
    textChecksE1aUsd: round(textChecksE1aUsd),
    productionE1Usd: round(productionE1Usd),
    textChecksE1Usd: round(textChecksE1Usd),
    e1aUsd,
    e1TotalUsd,
    e1bAdditionalUsd,
    budgetLimitUsd: E1_BUDGET_PROPOSAL_USD,
    firstStageLimitUsd: E1_FIRST_STAGE_LIMIT_USD,
    defaultAvailableUsd: E1_DEFAULT_AVAILABLE_USD,
    externalCallsExecuted: 0,
    notes: [
      "Оценка по тарифам не является подтверждённым списанием.",
      "Резерв 20% включён в производственные операции; текстовые проверки учтены отдельно.",
      "E1a не складывать с итогом E1: E1b — дополнительный расход поверх E1a.",
      "Платные обращения не выполнялись: внешних вызовов 0.",
    ],
  };
}

export type FunctionalCostCategory = "production" | "qualification" | "support" | "learner";
export type FunctionalCostBasis = "estimated" | "usage_calculated" | "confirmed_charge" | "unknown";

export interface FunctionalCostEntry {
  id: string;
  category: FunctionalCostCategory;
  operation: string;
  model?: string | null;
  promptVersion?: string | null;
  versionTarget?: string | null;
  status: "accepted" | "rejected" | "failed" | "retry" | "unused" | "completed";
  basis: FunctionalCostBasis;
  amount: number | null;
  currency: string | null;
  tokens?: { input: number; output: number; cacheHit?: number } | null;
  tariffVersion?: string | null;
  confirmedChargeProven?: boolean;
  synthetic: boolean;
  declaredInputs?: string[];
  undeclaredSubstitutions?: string[];
  occurredAt?: string;
}

export interface CostReportByCategory {
  currency: string;
  knownAmount: number;
  unknownCount: number;
  byBasis: Record<FunctionalCostBasis, number>;
  entries: number;
  includesRejected: number;
  includesFailures: number;
  includesRetries: number;
  includesUnused: number;
}

export interface FunctionalCostReport {
  generatedAt: string;
  syntheticOnly: true;
  entries: FunctionalCostEntry[];
  byCategory: Record<FunctionalCostCategory, Record<string, CostReportByCategory>>;
  totals: Record<string, CostReportByCategory>;
  journalSum: Record<string, number>;
  reportSum: Record<string, number>;
  reconciliation: {
    currency: string;
    journalKnown: number;
    reportKnown: number;
    difference: number;
    ok: boolean;
    unknownEntries: number;
  }[];
  confirmedChargeUsd: number;
  estimatedUsd: number;
  unknownEntries: string[];
  externalCalls: number;
  versionCosts: Array<{
    versionTarget: string;
    currency: string;
    knownAmount: number;
    unknownCount: number;
    entries: string[];
    trace: Array<{
      entryId: string;
      operation: string;
      status: string;
      basis: FunctionalCostBasis;
      amount: number | null;
      declaredInputs: string[];
      undeclaredSubstitutions: string[];
    }>;
    noUndeclaredSubstitutions: boolean;
  }>;
  support: {
    monthly: { apiUsd: number; teamUsd: number; infraUsd: number };
    note: string;
  };
}

function emptyCategoryRow(currency: string): CostReportByCategory {
  return {
    currency,
    knownAmount: 0,
    unknownCount: 0,
    byBasis: { estimated: 0, usage_calculated: 0, confirmed_charge: 0, unknown: 0 },
    entries: 0,
    includesRejected: 0,
    includesFailures: 0,
    includesRetries: 0,
    includesUnused: 0,
  };
}

export function buildFunctionalCostReport(params: {
  entries: FunctionalCostEntry[];
  now?: string;
  externalCalls?: number;
  supportEstimate?: { lessons?: number; teamHourlyRate?: number; infraUsd?: number; updateShare?: number };
}): FunctionalCostReport {
  const entries = params.entries;
  const now = params.now ?? new Date().toISOString();
  const currencies = [...new Set(entries.map((entry) => entry.currency ?? "UNKNOWN"))].sort();
  const byCategory = {
    production: {},
    qualification: {},
    support: {},
    learner: {},
  } as Record<FunctionalCostCategory, Record<string, CostReportByCategory>>;
  const totals: Record<string, CostReportByCategory> = {};
  for (const category of Object.keys(byCategory) as FunctionalCostCategory[]) {
    for (const currency of currencies) byCategory[category][currency] = emptyCategoryRow(currency);
  }
  for (const currency of currencies) totals[currency] = emptyCategoryRow(currency);
  const unknownEntries: string[] = [];
  for (const entry of entries) {
    const currency = entry.currency ?? "UNKNOWN";
    const row = byCategory[entry.category][currency]!;
    const total = totals[currency]!;
    for (const target of [row, total]) {
      target.entries += 1;
      target.byBasis[entry.basis] += entry.basis === "unknown" || entry.amount === null ? 0 : entry.amount;
      if (entry.basis === "unknown" || entry.amount === null) target.unknownCount += 1;
      else target.knownAmount += entry.amount;
      if (entry.status === "rejected") target.includesRejected += 1;
      if (entry.status === "failed") target.includesFailures += 1;
      if (entry.status === "retry") target.includesRetries += 1;
      if (entry.status === "unused") target.includesUnused += 1;
    }
    if (entry.basis === "unknown" || entry.amount === null) unknownEntries.push(entry.id);
  }
  // Сверка суммы по журналу и отчёту: журнал — сумма всех известных записей,
  // отчёт — сумма категорий/базисов. Они должны совпадать по каждой валюте.
  const journalSum: Record<string, number> = {};
  const reportSum: Record<string, number> = {};
  for (const currency of currencies) {
    journalSum[currency] = entries
      .filter((entry) => (entry.currency ?? "UNKNOWN") === currency && entry.basis !== "unknown" && entry.amount !== null)
      .reduce((sum, entry) => sum + (entry.amount ?? 0), 0);
    reportSum[currency] = Object.values(byCategory)
      .map((category) => category[currency]?.knownAmount ?? 0)
      .reduce((sum, value) => sum + value, 0);
  }
  const reconciliation = currencies.map((currency) => ({
    currency,
    journalKnown: journalSum[currency] ?? 0,
    reportKnown: reportSum[currency] ?? 0,
    difference: Math.abs((journalSum[currency] ?? 0) - (reportSum[currency] ?? 0)),
    ok: Math.abs((journalSum[currency] ?? 0) - (reportSum[currency] ?? 0)) < 1e-9,
    unknownEntries: unknownEntries.length,
  }));
  const confirmedChargeUsd = totals.USD?.byBasis.confirmed_charge ?? 0;
  const estimatedUsd = totals.USD?.byBasis.estimated ?? 0;
  const versionMap = new Map<string, FunctionalCostEntry[]>();
  for (const entry of entries) {
    if (!entry.versionTarget) continue;
    const list = versionMap.get(entry.versionTarget) ?? [];
    list.push(entry);
    versionMap.set(entry.versionTarget, list);
  }
  const versionCosts = [...versionMap.entries()].map(([versionTarget, list]) => {
    const currency = list.find((entry) => entry.currency)?.currency ?? "UNKNOWN";
    const knownAmount = list
      .filter((entry) => entry.basis !== "unknown" && entry.amount !== null)
      .reduce((sum, entry) => sum + (entry.amount ?? 0), 0);
    const unknownCount = list.filter((entry) => entry.basis === "unknown" || entry.amount === null).length;
    const trace = list.map((entry) => ({
      entryId: entry.id,
      operation: entry.operation,
      status: entry.status,
      basis: entry.basis,
      amount: entry.amount,
      declaredInputs: entry.declaredInputs ?? [],
      undeclaredSubstitutions: entry.undeclaredSubstitutions ?? [],
    }));
    return {
      versionTarget,
      currency,
      knownAmount,
      unknownCount,
      entries: list.map((entry) => entry.id),
      trace,
      noUndeclaredSubstitutions: trace.every((item) => item.undeclaredSubstitutions.length === 0),
    };
  });
  const lessons = params.supportEstimate?.lessons ?? 8;
  const teamHourlyRate = params.supportEstimate?.teamHourlyRate ?? 30;
  const infraUsd = params.supportEstimate?.infraUsd ?? 25;
  const updateShare = params.supportEstimate?.updateShare ?? 0;
  // Базовый мониторинг M = 0.00495L + 0.02376; команда 4 часа по ставке.
  const monitoringApiUsd = 0.00495 * lessons + 0.02376;
  return {
    generatedAt: now,
    syntheticOnly: true,
    entries,
    byCategory,
    totals,
    journalSum,
    reportSum,
    reconciliation,
    confirmedChargeUsd,
    estimatedUsd,
    unknownEntries,
    externalCalls: params.externalCalls ?? 0,
    versionCosts,
    support: {
      monthly: {
        apiUsd: Math.round((monitoringApiUsd + updateShare * (monitoringApiUsd * 10)) * 1_000_000) / 1_000_000,
        teamUsd: 4 * teamHourlyRate,
        infraUsd,
      },
      note: "Поддержка оценена по сценарным ставкам; фактические списания не подтверждены.",
    },
  };
}

export interface BudgetDecision {
  allowed: boolean;
  reason: string | null;
  stage: "observe" | "first_stage" | "full_e1" | "blocked";
  limitUsd: number;
  estimateUsd: number;
  availableUsd: number;
  requiresOwnerConfirmation: boolean;
  requiresSyntheticInputApproval: boolean;
  requiresConcurrencyTest: boolean;
}

export function planE1Run(params: {
  stage?: "first_stage" | "full_e1";
  ownerConfirmedArea?: boolean;
  syntheticInputApproved?: boolean;
  concurrencyReserveVerified?: boolean;
  availableUsd?: number;
  targetCurrency?: string;
  pricing?: "offpeak" | "peak";
}): BudgetDecision {
  const stage = params.stage ?? "first_stage";
  const pricing = params.pricing ?? "offpeak";
  const estimate = computeE1Estimate({ pricing });
  const estimateUsd = stage === "first_stage" ? estimate.e1aUsd : estimate.e1TotalUsd;
  const limitUsd = stage === "first_stage" ? E1_FIRST_STAGE_LIMIT_USD : E1_BUDGET_PROPOSAL_USD;
  const availableUsd = params.availableUsd ?? E1_DEFAULT_AVAILABLE_USD;
  const reasons: string[] = [];
  if (!Number.isFinite(availableUsd) || availableUsd < 0) {
    reasons.push("Некорректный доступный лимит: требуется конечное неотрицательное число");
  }
  if (!params.ownerConfirmedArea) reasons.push("Нет подтверждения владельцем области");
  if (!params.syntheticInputApproved) reasons.push("Нет подтверждения синтетического входа");
  if (!params.concurrencyReserveVerified) reasons.push("Не пройдена проверка конкурентного резерва");
  if (params.targetCurrency && params.targetCurrency !== "USD") reasons.push("Валюта не совпадает с USD-лимитом");
  if (Number.isFinite(availableUsd) && availableUsd >= 0 && availableUsd < estimateUsd) {
    reasons.push(`Доступно ${availableUsd} USD меньше оценки ${estimateUsd} USD`);
  }
  if (estimateUsd > limitUsd) reasons.push(`Оценка ${estimateUsd} USD превышает лимит ступени ${limitUsd} USD`);
  return {
    allowed: reasons.length === 0,
    reason: reasons[0] ?? null,
    stage: reasons.length === 0 ? stage : "blocked",
    limitUsd,
    estimateUsd,
    availableUsd,
    requiresOwnerConfirmation: true,
    requiresSyntheticInputApproval: true,
    requiresConcurrencyTest: true,
  };
}

export function summarizeE1Budget(): {
  offpeak: E1Estimate;
  peak: E1Estimate;
  checks: {
    e1aOffpeakMatches: boolean;
    e1TotalOffpeakMatches: boolean;
    e1bOffpeakMatches: boolean;
    e1aPeakMatches: boolean;
    e1TotalPeakMatches: boolean;
  };
  externalCalls: 0;
} {
  const offpeak = computeE1Estimate({ pricing: "offpeak" });
  const peak = computeE1Estimate({ pricing: "peak" });
  return {
    offpeak,
    peak,
    checks: {
      e1aOffpeakMatches: Math.abs(offpeak.e1aUsd - 0.23994) < 1e-9,
      e1TotalOffpeakMatches: Math.abs(offpeak.e1TotalUsd - 1.181376) < 1e-9,
      e1bOffpeakMatches: Math.abs(offpeak.e1bAdditionalUsd - 0.941436) < 1e-9,
      e1aPeakMatches: Math.abs(peak.e1aUsd - 0.47988) < 1e-9,
      e1TotalPeakMatches: Math.abs(peak.e1TotalUsd - 2.362752) < 1e-9,
    },
    externalCalls: 0,
  };
}

export function reconcileFunctionalCostAmounts(report: FunctionalCostReport): {
  ok: boolean;
  issues: string[];
} {
  const issues: string[] = [];
  for (const row of report.reconciliation) {
    if (!row.ok) issues.push(`Сверка ${row.currency}: разница ${row.difference}`);
  }
  if (report.estimatedUsd > 0 && report.confirmedChargeUsd === 0) {
    issues.push("Есть только оценочная стоимость, подтверждённые списания отсутствуют");
  }
  for (const version of report.versionCosts) {
    if (!version.noUndeclaredSubstitutions) issues.push(`Версия ${version.versionTarget} содержит необъявленные подстановки`);
  }
  return { ok: issues.length === 0, issues };
}
