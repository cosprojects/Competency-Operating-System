/**
 * DS-10.1 · F5/F7. Общий атомарный резерв бюджета и сверка неизвестных расходов.
 * Один резерв на валюту/период; параллельные запросы не превышают остаток.
 */
import { readFile, rename, writeFile } from "node:fs/promises";
import { BudgetBlockedError } from "../learning-automation/budget.ts";

export interface BudgetLimits {
  limitRunAmount: number | null;
  limitDayAmount: number | null;
  limitMonthAmount: number | null;
}

export interface BudgetRecord {
  id: string;
  currency: string;
  reservedAmount: number;
  spentAmount: number | null;
  status: "reserved" | "committed" | "unknown" | "released";
  runKey: string;
  dayKey: string;
  monthKey: string;
  tariffVersion: string | null;
  createdAt: string;
  updatedAt: string;
  reason: string | null;
}

export interface SharedBudgetState {
  version: 1;
  limitsByCurrency: Record<string, BudgetLimits>;
  records: BudgetRecord[];
}

export class SharedBudgetLedger {
  readonly state: SharedBudgetState;
  private readonly filePath: string | null;
  private queue: Promise<unknown> = Promise.resolve();
  private readonly now: () => Date;

  private constructor(state: SharedBudgetState, filePath: string | null, now: () => Date) {
    this.state = state;
    this.filePath = filePath;
    this.now = now;
  }

  static async load(params: {
    filePath?: string | null;
    limits?: Record<string, BudgetLimits>;
    now?: () => Date;
  } = {}): Promise<SharedBudgetLedger> {
    const now = params.now ?? (() => new Date());
    let state: SharedBudgetState = { version: 1, limitsByCurrency: params.limits ?? {}, records: [] };
    if (params.filePath) {
      try {
        const raw = await readFile(params.filePath, "utf8");
        const parsed = JSON.parse(raw) as SharedBudgetState;
        if (parsed && parsed.version === 1 && Array.isArray(parsed.records)) state = parsed;
        else throw new Error("Несовместимый формат хранилища");
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
      }
    }
    if (params.limits) state.limitsByCurrency = { ...state.limitsByCurrency, ...params.limits };
    return new SharedBudgetLedger(state, params.filePath ?? null, now);
  }

  private async persist(): Promise<void> {
    if (!this.filePath) return;
    const temp = `${this.filePath}.tmp-${process.pid}-${Math.random().toString(36).slice(2, 8)}`;
    await writeFile(temp, JSON.stringify(this.state, null, 2), "utf8");
    await rename(temp, this.filePath);
  }

  private serialized<T>(operation: () => Promise<T> | T): Promise<T> {
    const run = this.queue.then(operation, operation);
    this.queue = run.then(() => undefined, () => undefined);
    return run as Promise<T>;
  }

  setLimits(currency: string, limits: BudgetLimits): void {
    this.state.limitsByCurrency[currency] = { ...limits };
  }

  private totals(currency: string, runKey: string, dayKey: string, monthKey: string): {
    run: number;
    day: number;
    month: number;
    unknown: number;
  } {
    let run = 0;
    let day = 0;
    let month = 0;
    let unknown = 0;
    for (const record of this.state.records) {
      if (record.currency !== currency) continue;
      if (record.status === "unknown" || record.status === "reserved") {
        if (record.status === "unknown") unknown += 1;
      }
      if (record.status === "released") continue;
      const spent = record.status === "committed" ? record.spentAmount ?? 0 : 0;
      const reserved = record.status === "reserved" ? record.reservedAmount : 0;
      const amount = spent + reserved;
      if (record.runKey === runKey) run += amount;
      if (record.dayKey === dayKey) day += amount;
      if (record.monthKey === monthKey) month += amount;
    }
    return { run, day, month, unknown };
  }

  private reserveSync(params: {
    id: string;
    currency: string;
    upperBound: number;
    runKey: string;
    dayKey: string;
    monthKey: string;
    tariffVersion?: string | null;
  }): BudgetRecord {
    if (!Number.isFinite(params.upperBound) || params.upperBound < 0) {
      throw new BudgetBlockedError("BUDGET_LIMIT", "Недоказуемая верхняя граница расхода");
    }
    const existing = this.state.records.find((item) => item.id === params.id);
    if (existing) {
      if (existing.currency !== params.currency || existing.reservedAmount !== params.upperBound ||
          existing.runKey !== params.runKey || existing.dayKey !== params.dayKey ||
          existing.monthKey !== params.monthKey || existing.tariffVersion !== (params.tariffVersion ?? null)) {
        throw new BudgetBlockedError("BUDGET_LIMIT", `Повтор ID резерва с другими данными: ${params.id}`);
      }
      return existing;
    }
    const limits = this.state.limitsByCurrency[params.currency];
    if (!limits || !Object.hasOwn(this.state.limitsByCurrency, params.currency) ||
        [limits.limitRunAmount, limits.limitDayAmount, limits.limitMonthAmount].some(
          value => value !== null && (!Number.isFinite(value) || value < 0)
        )) {
      throw new BudgetBlockedError("NO_BUDGET", `Не настроен бюджет для валюты ${params.currency}`);
    }
    const totals = this.totals(params.currency, params.runKey, params.dayKey, params.monthKey);
    if (totals.unknown > 0) {
      throw new BudgetBlockedError(
        "COST_UNKNOWN",
        "Есть расход неизвестной стоимости; новые платные операции остановлены до сверки",
      );
    }
    if (limits.limitRunAmount === null && limits.limitDayAmount === null && limits.limitMonthAmount === null) {
      throw new BudgetBlockedError("NO_BUDGET", "Лимиты не настроены");
    }
    if (limits.limitRunAmount !== null && totals.run + params.upperBound > limits.limitRunAmount + 1e-12) {
      throw new BudgetBlockedError("BUDGET_LIMIT", `Лимит запуска: ${limits.limitRunAmount} ${params.currency}`, "run");
    }
    if (limits.limitDayAmount !== null && totals.day + params.upperBound > limits.limitDayAmount + 1e-12) {
      throw new BudgetBlockedError("BUDGET_LIMIT", `Суточный лимит: ${limits.limitDayAmount} ${params.currency}`, "day");
    }
    if (limits.limitMonthAmount !== null && totals.month + params.upperBound > limits.limitMonthAmount + 1e-12) {
      throw new BudgetBlockedError("BUDGET_LIMIT", `Месячный лимит: ${limits.limitMonthAmount} ${params.currency}`, "month");
    }
    const now = this.now().toISOString();
    const record: BudgetRecord = {
      id: params.id,
      currency: params.currency,
      reservedAmount: params.upperBound,
      spentAmount: null,
      status: "reserved",
      runKey: params.runKey,
      dayKey: params.dayKey,
      monthKey: params.monthKey,
      tariffVersion: params.tariffVersion ?? null,
      createdAt: now,
      updatedAt: now,
      reason: null,
    };
    this.state.records.push(record);
    return record;
  }

  reserve(params: {
    id: string;
    currency: string;
    upperBound: number;
    runKey: string;
    dayKey: string;
    monthKey: string;
    tariffVersion?: string | null;
  }): BudgetRecord {
    const record = this.reserveSync(params);
    void this.persist();
    return record;
  }

  reserveAsync(params: {
    id: string;
    currency: string;
    upperBound: number;
    runKey: string;
    dayKey: string;
    monthKey: string;
    tariffVersion?: string | null;
  }): Promise<BudgetRecord> {
    return this.serialized(async () => {
      const record = this.reserveSync(params);
      await this.persist();
      return record;
    });
  }

  private commitSync(params: {
    id: string;
    amount: number | null;
    basis: "confirmed_charge" | "usage_calculated" | "unknown";
    currency?: string;
  }): BudgetRecord {
    const record = this.state.records.find((item) => item.id === params.id);
    if (!record) throw new Error(`Резерв ${params.id} не найден`);
    if (record.status !== "reserved") {
      throw new Error(`Резерв ${params.id} уже закрыт: ${record.status}`);
    }
    const now = this.now().toISOString();
    if (params.basis === "unknown" || params.amount === null) {
      record.status = "unknown";
      record.spentAmount = null;
      record.reason = "COST_UNKNOWN";
    } else {
      if (!Number.isFinite(params.amount) || params.amount < 0) {
        record.status = "unknown";
        record.spentAmount = null;
        record.reason = "COST_UNKNOWN";
      } else {
        record.status = "committed";
        record.spentAmount = params.amount;
        record.reason = params.basis;
        if (params.currency && params.currency !== record.currency) {
          record.status = "unknown";
          record.spentAmount = null;
          record.reason = "CURRENCY_MISMATCH_UNKNOWN";
        }
      }
    }
    record.updatedAt = now;
    return record;
  }

  commit(params: {
    id: string;
    amount: number | null;
    basis: "confirmed_charge" | "usage_calculated" | "unknown";
    currency?: string;
  }): BudgetRecord {
    const record = this.commitSync(params);
    void this.persist();
    return record;
  }

  commitAsync(params: {
    id: string;
    amount: number | null;
    basis: "confirmed_charge" | "usage_calculated" | "unknown";
    currency?: string;
  }): Promise<BudgetRecord> {
    return this.serialized(async () => {
      const record = this.commitSync(params);
      await this.persist();
      return record;
    });
  }

  release(id: string, reason = "released"): BudgetRecord {
    const record = this.state.records.find((item) => item.id === id);
    if (!record) throw new Error(`Резерв ${id} не найден`);
    if (record.status === "reserved") {
      record.status = "released";
      record.reason = reason;
      record.updatedAt = this.now().toISOString();
      void this.persist();
    }
    return record;
  }

  reconcileUnknown(params: {
    id: string;
    amount: number;
    currency?: string;
    reason: string;
  }): { updated: boolean; record: BudgetRecord | null; duplicate: boolean } {
    const record = this.state.records.find((item) => item.id === params.id) ?? null;
    if (!record) return { updated: false, record: null, duplicate: false };
    if (record.status === "committed" && record.reason?.startsWith("reconciled")) {
      return { updated: false, record, duplicate: true };
    }
    if (record.status !== "unknown") {
      return { updated: false, record, duplicate: false };
    }
    if (!Number.isFinite(params.amount) || params.amount < 0) {
      throw new Error("Сумма сверки должна быть неотрицательной");
    }
    record.status = "committed";
    record.spentAmount = params.amount;
    record.reason = `reconciled: ${params.reason}`;
    record.updatedAt = this.now().toISOString();
    void this.persist();
    return { updated: true, record, duplicate: false };
  }

  totalsFor(params: { currency: string; runKey: string; dayKey: string; monthKey: string }): {
    run: number;
    day: number;
    month: number;
    unknown: number;
    currency: string;
  } {
    return { ...this.totals(params.currency, params.runKey, params.dayKey, params.monthKey), currency: params.currency };
  }

  snapshot(): SharedBudgetState {
    return JSON.parse(JSON.stringify(this.state)) as SharedBudgetState;
  }
}
