import type { BlockingReasonCode } from "./constants.ts";
import type { OrchestrationSettings } from "./schemas.ts";
import type { LearningStore, UsageRecord } from "./store.ts";
import type { TokenUsageLike } from "./transport.ts";

export interface Tariff {
  version: string;
  model: string;
  currency: string;
  cacheHitPerMillion: number;
  cacheMissPerMillion: number;
  outputPerMillion: number;
  effectiveFrom: string;
  effectiveTo?: string | null;
  confirmed: boolean;
  source?: string | null;
}

export interface TariffResolution {
  tariff: Tariff | null;
  reason: BlockingReasonCode | null;
  issues: string[];
}

export function resolveTariff(params: {
  tariffs: Tariff[];
  version: string | null | undefined;
  model: string;
  at: Date;
  currency?: string | null;
}): TariffResolution {
  if (!params.version) {
    return { tariff: null, reason: "TARIFF_MISSING", issues: ["Не задана версия тарифа"] };
  }
  const tariff = params.tariffs.find((item) => item.version === params.version) ?? null;
  if (!tariff) {
    return { tariff: null, reason: "TARIFF_MISSING", issues: [`Тариф ${params.version} не найден`] };
  }
  if (!tariff.confirmed) {
    return { tariff: null, reason: "TARIFF_MISSING", issues: ["Тариф не подтверждён"] };
  }
  if (tariff.model !== params.model) {
    return { tariff: null, reason: "TARIFF_MISSING", issues: ["Модель тарифа не совпадает с моделью вызова"] };
  }
  if (params.currency && tariff.currency !== params.currency) {
    return { tariff: null, reason: "TARIFF_MISSING", issues: ["Валюта тарифа не совпадает с валютой бюджета"] };
  }
  const at = params.at.getTime();
  const from = Date.parse(tariff.effectiveFrom);
  const to = tariff.effectiveTo ? Date.parse(tariff.effectiveTo) : null;
  if (!Number.isFinite(from) || at < from || (to !== null && at > to)) {
    return { tariff: null, reason: "TARIFF_STALE", issues: ["Тариф неактуален на дату вызова"] };
  }
  return { tariff, reason: null, issues: [] };
}

export function estimateUpperBoundCost(params: {
  system: string;
  user: string;
  maxOutputTokens: number;
  tariff: Tariff;
}): number {
  if (
    typeof params.system !== "string" ||
    typeof params.user !== "string" ||
    !Number.isFinite(params.maxOutputTokens) ||
    params.maxOutputTokens < 0 ||
    !Number.isFinite(params.tariff.cacheMissPerMillion) ||
    !Number.isFinite(params.tariff.outputPerMillion) ||
    params.tariff.cacheMissPerMillion < 0 ||
    params.tariff.outputPerMillion < 0
  ) {
    throw new Error("Некорректные параметры верхней оценки стоимости");
  }
  // Консервативная доказуемая верхняя граница: один символ UTF-16 не может
  // стоить меньше одного входного токена при неизвестном токенизаторе.
  // Запас на служебные токены сообщения фиксирован и не зависит от контента.
  const inputTokens = params.system.length + params.user.length + 32;
  return (
    (inputTokens * params.tariff.cacheMissPerMillion + params.maxOutputTokens * params.tariff.outputPerMillion) /
    1_000_000
  );
}

export function calculateUsageCost(usage: TokenUsageLike, tariff: Tariff): number {
  return (
    usage.cacheHitTokens * tariff.cacheHitPerMillion +
    usage.cacheMissTokens * tariff.cacheMissPerMillion +
    usage.outputTokens * tariff.outputPerMillion
  ) / 1_000_000;
}

export class BudgetBlockedError extends Error {
  readonly code: BlockingReasonCode;
  readonly scope: string | null;
  constructor(code: BlockingReasonCode, message: string, scope: string | null = null) {
    super(message);
    this.name = "BudgetBlockedError";
    this.code = code;
    this.scope = scope;
  }
}

function zonedParts(date: Date, timezone: string): { year: string; month: string; day: string; hour: string; minute: string } {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: timezone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(date);
  const map = new Map(parts.map((part) => [part.type, part.value]));
  return {
    year: map.get("year") ?? "0000",
    month: map.get("month") ?? "00",
    day: map.get("day") ?? "00",
    hour: map.get("hour") ?? "00",
    minute: map.get("minute") ?? "00",
  };
}

export function dayKey(date: Date, timezone: string): string {
  const parts = zonedParts(date, timezone);
  return `${parts.year}-${parts.month}-${parts.day}`;
}

export function monthKey(date: Date, timezone: string): string {
  const parts = zonedParts(date, timezone);
  return `${parts.year}-${parts.month}`;
}

export function periodTotals(params: {
  records: UsageRecord[];
  timezone: string;
  now: Date;
}): { run: number; day: number; month: number; unknownDay: number; unknownMonth: number } {
  const day = dayKey(params.now, params.timezone);
  const month = monthKey(params.now, params.timezone);
  let run = 0;
  let dayTotal = 0;
  let monthTotal = 0;
  let unknownDay = 0;
  let unknownMonth = 0;
  for (const record of params.records) {
    const at = record.finishedAt ? new Date(record.finishedAt) : new Date(record.startedAt);
    const sameDay = dayKey(at, params.timezone) === day;
    const sameMonth = monthKey(at, params.timezone) === month;
    if (record.costAmount === null || record.costBasis === "unknown") {
      if (sameDay) unknownDay += 1;
      if (sameMonth) unknownMonth += 1;
      continue;
    }
    run += record.costAmount;
    if (sameDay) dayTotal += record.costAmount;
    if (sameMonth) monthTotal += record.costAmount;
  }
  return { run, day: dayTotal, month: monthTotal, unknownDay, unknownMonth };
}

export interface Reservation {
  id: string;
  upperBound: number;
  scope: string;
}

export class BudgetLedger {
  readonly settings: OrchestrationSettings;
  readonly mode: "fixture" | "dry_run" | "live";
  readonly tariff: Tariff | null;
  readonly tariffReason: BlockingReasonCode | null;
  readonly cycleId: string;
  private readonly timezone: string;
  private readonly now: () => Date;
  private readonly store: LearningStore;
  private readonly runBaseline: number;
  private readonly dayBaseline: number;
  private readonly monthBaseline: number;
  private readonly reservations = new Map<string, Reservation>();
  private runSpent = 0;
  private daySpent = 0;
  private monthSpent = 0;
  private unknownInPeriod = 0;
  private callCount = 0;

  private constructor(params: {
    settings: OrchestrationSettings;
    mode: "fixture" | "dry_run" | "live";
    tariff: Tariff | null;
    tariffReason: BlockingReasonCode | null;
    cycleId: string;
    store: LearningStore;
    now: () => Date;
    baselines: { run: number; day: number; month: number; unknownDay: number; unknownMonth: number };
  }) {
    this.settings = params.settings;
    this.mode = params.mode;
    this.tariff = params.tariff;
    this.tariffReason = params.tariffReason;
    this.cycleId = params.cycleId;
    this.timezone = params.settings.timezone;
    this.store = params.store;
    this.now = params.now;
    this.runBaseline = params.baselines.run;
    this.dayBaseline = params.baselines.day;
    this.monthBaseline = params.baselines.month;
    this.unknownInPeriod = params.baselines.unknownDay + params.baselines.unknownMonth;
  }

  static async create(params: {
    store: LearningStore;
    settings: OrchestrationSettings;
    mode: "fixture" | "dry_run" | "live";
    tariff: Tariff | null;
    tariffReason: BlockingReasonCode | null;
    cycleId: string;
    now: () => Date;
  }): Promise<BudgetLedger> {
    const records = await params.store.listUsage();
    const now = params.now();
    const day = dayKey(now, params.settings.timezone);
    const month = monthKey(now, params.settings.timezone);
    let run = 0;
    let dayTotal = 0;
    let monthTotal = 0;
    let unknownDay = 0;
    let unknownMonth = 0;
    for (const record of records) {
      if (record.cycleId === params.cycleId && record.costAmount !== null && record.costBasis !== "unknown") {
        run += record.costAmount;
      }
      if (record.costAmount === null || record.costBasis === "unknown") {
        const at = record.finishedAt ? new Date(record.finishedAt) : new Date(record.startedAt);
        if (dayKey(at, params.settings.timezone) === day) unknownDay += 1;
        if (monthKey(at, params.settings.timezone) === month) unknownMonth += 1;
        continue;
      }
      const at = record.finishedAt ? new Date(record.finishedAt) : new Date(record.startedAt);
      if (dayKey(at, params.settings.timezone) === day) dayTotal += record.costAmount;
      if (monthKey(at, params.settings.timezone) === month) monthTotal += record.costAmount;
    }
    return new BudgetLedger({
      ...params,
      baselines: { run, day: dayTotal, month: monthTotal, unknownDay, unknownMonth },
    });
  }

  hasConfiguredBudget(): boolean {
    const s = this.settings;
    return Boolean(
      s.currency &&
        (s.limitRunAmount !== null || s.limitDayAmount !== null || s.limitMonthAmount !== null),
    );
  }

  assertCanCallBeforeReserve(): void {
    if (this.mode === "live") {
      if (!this.hasConfiguredBudget()) {
        throw new BudgetBlockedError("NO_BUDGET", "Платный запуск заблокирован: не настроен бюджет и лимиты");
      }
      if (!this.settings.currency) {
        throw new BudgetBlockedError("NO_BUDGET", "Платный запуск заблокирован: не задана валюта бюджета");
      }
      if (!this.tariff) {
        throw new BudgetBlockedError(this.tariffReason ?? "TARIFF_MISSING", "Платный запуск заблокирован: нет актуального подтверждённого тарифа");
      }
      if (this.unknownInPeriod > 0) {
        throw new BudgetBlockedError("COST_UNKNOWN", "Есть попытки с неизвестной стоимостью в периоде; новые платные вызовы остановлены");
      }
    }
    if (this.callCount >= this.settings.maxCallsPerRun) {
      throw new BudgetBlockedError("BUDGET_LIMIT", `Достигнут лимит вызовов на запуск: ${this.callCount}/${this.settings.maxCallsPerRun}`);
    }
  }

  activeReservations(): { count: number; total: number; ids: string[] } {
    let total = 0;
    for (const reservation of this.reservations.values()) total += reservation.upperBound;
    return { count: this.reservations.size, total, ids: [...this.reservations.keys()] };
  }

  reserve(params: { id: string; upperBound: number; scope: string }): Reservation {
    this.assertCanCallBeforeReserve();
    const s = this.settings;
    const reservedRun = [...this.reservations.values()].reduce((sum, item) => sum + item.upperBound, 0);
    const zeroFreeBudget = (limit: number | null) => limit === 0 && this.mode !== "live";
    if (s.limitRunAmount !== null && !zeroFreeBudget(s.limitRunAmount) && this.runBaseline + this.runSpent + reservedRun + params.upperBound > s.limitRunAmount + 1e-12) {
      throw new BudgetBlockedError("BUDGET_LIMIT", `Лимит запуска: ${s.limitRunAmount} ${s.currency ?? ""}`, "run");
    }
    if (s.limitDayAmount !== null && !zeroFreeBudget(s.limitDayAmount) && this.dayBaseline + this.daySpent + reservedRun + params.upperBound > s.limitDayAmount + 1e-12) {
      throw new BudgetBlockedError("BUDGET_LIMIT", `Суточный лимит: ${s.limitDayAmount} ${s.currency ?? ""}`, "day");
    }
    if (s.limitMonthAmount !== null && !zeroFreeBudget(s.limitMonthAmount) && this.monthBaseline + this.monthSpent + reservedRun + params.upperBound > s.limitMonthAmount + 1e-12) {
      throw new BudgetBlockedError("BUDGET_LIMIT", `Месячный лимит: ${s.limitMonthAmount} ${s.currency ?? ""}`, "month");
    }
    const reservation: Reservation = { id: params.id, upperBound: params.upperBound, scope: params.scope };
    this.reservations.set(params.id, reservation);
    this.callCount += 1;
    return reservation;
  }

  commitReservation(params: {
    id: string;
    usage?: TokenUsageLike;
    confirmed?: { amount: number; currency?: string; tariffVersion?: string };
  }): { costAmount: number | null; costBasis: "usage_calculated" | "confirmed_charge" | "unknown" } {
    const reservation = this.reservations.get(params.id);
    if (!reservation) throw new Error(`Резерв ${params.id} не найден`);
    this.reservations.delete(params.id);
    if (
      params.confirmed &&
      this.tariff &&
      params.confirmed.amount >= 0 &&
      (!params.confirmed.currency || params.confirmed.currency === this.tariff.currency) &&
      (!params.confirmed.tariffVersion || params.confirmed.tariffVersion === this.tariff.version)
    ) {
      this.addSpent(params.confirmed.amount);
      return { costAmount: params.confirmed.amount, costBasis: "confirmed_charge" };
    }
    if (params.usage && this.tariff && usageIsComplete(params.usage)) {
      const cost = calculateUsageCost(params.usage, this.tariff);
      this.addSpent(cost);
      return { costAmount: cost, costBasis: "usage_calculated" };
    }
    this.unknownInPeriod += 1;
    return { costAmount: null, costBasis: "unknown" };
  }

  releaseFailedReservation(id: string, options: { retryable?: boolean } = {}): void {
    this.reservations.delete(id);
    // Повторная попытка того же шага разрешена в рамках уже начатого вызова:
    // запись об неизвестной стоимости сохраняется в журнале, но не блокирует
    // собственный retry. Окончательный сбой и последующие шаги блокируются.
    if (!options.retryable) this.unknownInPeriod += 1;
  }

  private addSpent(cost: number): void {
    this.runSpent += cost;
    this.daySpent += cost;
    this.monthSpent += cost;
  }

  async persistUsageRecord(record: UsageRecord): Promise<void> {
    await this.store.saveUsage(record);
  }

  remaining(): { run: number | null; day: number | null; month: number | null; currency: string | null } {
    const s = this.settings;
    const reserved = this.activeReservations().total;
    return {
      run: s.limitRunAmount === null ? null : Math.max(0, s.limitRunAmount - this.runBaseline - this.runSpent - reserved),
      day: s.limitDayAmount === null ? null : Math.max(0, s.limitDayAmount - this.dayBaseline - this.daySpent - reserved),
      month: s.limitMonthAmount === null ? null : Math.max(0, s.limitMonthAmount - this.monthBaseline - this.monthSpent - reserved),
      currency: s.currency,
    };
  }

  nowDate(): Date {
    return this.now();
  }
}

export function usageIsComplete(usage: TokenUsageLike | null | undefined): usage is TokenUsageLike {
  if (!usage || typeof usage !== "object") return false;
  const values = [usage.cacheHitTokens, usage.cacheMissTokens, usage.outputTokens];
  return values.every((value) => typeof value === "number" && Number.isFinite(value) && value >= 0);
}

/**
 * Подтверждённая сверка неизвестного расхода: заменяет unknown на
 * confirmed_charge по конкретным записям. Повторная сверка не создаёт дубль.
 */
export async function reconcileUnknownUsage(params: {
  store: LearningStore;
  usageIds: string[];
  cycleId?: string;
  amount: number;
  currency?: string;
  tariffVersion?: string;
  reason: string;
}): Promise<{ updated: string[]; skipped: string[] }> {
  if (!Number.isFinite(params.amount) || params.amount < 0) {
    throw new Error("Сумма сверки должна быть неотрицательной");
  }
  const updated: string[] = [];
  const skipped: string[] = [];
  for (const id of params.usageIds) {
    const records = await params.store.listUsage(params.cycleId ? { cycleId: params.cycleId } : {});
    const record = records.find((item) => item.id === id);
    if (!record) {
      skipped.push(id);
      continue;
    }
    if (record.costBasis === "confirmed_charge") {
      skipped.push(id);
      continue;
    }
    if (record.costBasis !== "unknown" && record.costAmount !== null) {
      skipped.push(id);
      continue;
    }
    await params.store.saveUsage({
      ...record,
      costAmount: params.amount,
      costBasis: "confirmed_charge",
      currency: params.currency ?? record.currency,
      tariffVersion: params.tariffVersion ?? record.tariffVersion,
      errorMessage: `${record.errorMessage ?? ""}${record.errorMessage ? " | " : ""}reconciled: ${params.reason}`.trim(),
    });
    updated.push(id);
  }
  return { updated, skipped };
}

export interface CostReport {
  currency: string | null;
  cycleTotal: {
    known: number;
    unknownAttempts: number;
    failedAttempts: number;
    retries: number;
    byBasis: Record<string, number>;
  };
  byStep: Array<{ step: string; known: number; unknownAttempts: number; attempts: number }>;
  acceptedVersion: {
    taskId: string | null;
    version: number | null;
    known: number;
    unknownAttempts: number;
    byBasis: Record<string, number>;
  };
  periods: { day: number; month: number; unknownDay: number; unknownMonth: number; timezone: string };
}

export function buildCostReport(params: {
  usage: UsageRecord[];
  acceptedTaskId: string | null;
  acceptedVersion: number | null;
  timezone: string;
  now: Date;
  currency: string | null;
}): CostReport {
  const knownRecords = params.usage.filter((record) => record.costAmount !== null && record.costBasis !== "unknown");
  const byBasis: Record<string, number> = {};
  for (const record of knownRecords) {
    byBasis[record.costBasis] = (byBasis[record.costBasis] ?? 0) + (record.costAmount ?? 0);
  }
  const steps = new Map<string, { step: string; known: number; unknownAttempts: number; attempts: number }>();
  for (const record of params.usage) {
    const row = steps.get(record.step) ?? { step: record.step, known: 0, unknownAttempts: 0, attempts: 0 };
    row.attempts += 1;
    if (record.costAmount === null || record.costBasis === "unknown") row.unknownAttempts += 1;
    else row.known += record.costAmount;
    steps.set(record.step, row);
  }
  const acceptedUsage =
    params.acceptedTaskId === null || params.acceptedVersion === null
      ? []
      : params.usage.filter(
          (record) => record.taskId === params.acceptedTaskId && record.taskVersion === params.acceptedVersion,
        );
  const acceptedBasis: Record<string, number> = {};
  let acceptedKnown = 0;
  let acceptedUnknown = 0;
  for (const record of acceptedUsage) {
    if (record.costAmount === null || record.costBasis === "unknown") acceptedUnknown += 1;
    else {
      acceptedKnown += record.costAmount;
      acceptedBasis[record.costBasis] = (acceptedBasis[record.costBasis] ?? 0) + record.costAmount;
    }
  }
  const periods = periodTotals({ records: params.usage, timezone: params.timezone, now: params.now });
  return {
    currency: params.currency,
    cycleTotal: {
      known: knownRecords.reduce((sum, record) => sum + (record.costAmount ?? 0), 0),
      unknownAttempts: params.usage.filter((record) => record.costAmount === null || record.costBasis === "unknown").length,
      failedAttempts: params.usage.filter((record) => record.status === "failed").length,
      retries: params.usage.filter((record) => record.attempt > 1).length,
      byBasis,
    },
    byStep: [...steps.values()],
    acceptedVersion: {
      taskId: params.acceptedTaskId,
      version: params.acceptedVersion,
      known: acceptedKnown,
      unknownAttempts: acceptedUnknown,
      byBasis: acceptedBasis,
    },
    periods: {
      day: periods.day,
      month: periods.month,
      unknownDay: periods.unknownDay,
      unknownMonth: periods.unknownMonth,
      timezone: params.timezone,
    },
  };
}
