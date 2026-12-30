import type { CostBasis } from "./constants.ts";
import { COST_BASES } from "./constants.ts";
import type {
  BasisBreakdown,
  CostSlice,
  CurrencyTotal,
  MoneyTotal,
  UnitCost,
  UnitValue,
} from "./types.ts";
import type { NormalizedManualEntry, NormalizedUsageEntry } from "./normalize.ts";
import { roundNumber } from "./utils.ts";

export interface MoneyItem {
  currency: string | null;
  known: boolean;
  amount: number | null;
  basis: string;
  gapCode?: string | null;
  confirmedCharge?: boolean;
  confirmedChargeProven?: boolean;
  confirmedChargeSynthetic?: boolean;
}

export function usageMoneyItem(entry: NormalizedUsageEntry): MoneyItem {
  return {
    currency: entry.currency,
    known: entry.known && entry.amount !== null && entry.currency !== null,
    amount: entry.amount,
    basis: entry.basis,
    gapCode: entry.gapCodes[0] ?? null,
    confirmedCharge: entry.basis === "confirmed_charge",
    confirmedChargeProven: entry.confirmedChargeProven,
    confirmedChargeSynthetic: entry.basis === "confirmed_charge" && !entry.confirmedChargeProven,
  };
}

export function manualMoneyItem(entry: NormalizedManualEntry): MoneyItem {
  return {
    currency: entry.currency,
    known: entry.known && entry.amount !== null && entry.currency !== null,
    amount: entry.amount,
    basis: "manual_time",
    gapCode: entry.gapCodes[0] ?? null,
  };
}

function emptyCurrencyTotal(currency: string): CurrencyTotal {
  return {
    currency,
    knownAmount: 0,
    totalAmount: 0,
    complete: true,
    unknownCount: 0,
    byBasis: {},
    confirmedChargeCount: 0,
    confirmedChargeProvenCount: 0,
  };
}

export function buildMoneyTotal(items: MoneyItem[]): MoneyTotal {
  const byCurrency: Record<string, CurrencyTotal> = {};
  const byBasis: Record<string, BasisBreakdown> = {};
  const gapSet = new Set<string>();
  let uncategorizedUnknown = 0;
  let confirmedCount = 0;
  let confirmedSynthetic = 0;
  let confirmedProven = 0;
  let totalUnknown = 0;
  let knownAmountAll = 0;

  for (const item of items) {
    if (item.gapCode) gapSet.add(item.gapCode);
    if (item.confirmedCharge) {
      confirmedCount += 1;
      if (item.confirmedChargeProven) confirmedProven += 1;
      if (item.confirmedChargeSynthetic) confirmedSynthetic += 1;
    }
    if (item.known && item.amount !== null && item.currency !== null) {
      const row = byCurrency[item.currency] ?? emptyCurrencyTotal(item.currency);
      row.knownAmount = roundNumber(row.knownAmount + item.amount);
      row.byBasis[item.basis] = row.byBasis[item.basis] ?? { amount: 0, count: 0 };
      row.byBasis[item.basis]!.amount = roundNumber(row.byBasis[item.basis]!.amount + item.amount);
      row.byBasis[item.basis]!.count += 1;
      if (item.confirmedCharge) row.confirmedChargeCount += 1;
      if (item.confirmedChargeProven) row.confirmedChargeProvenCount += 1;
      byCurrency[item.currency] = row;
      byBasis[item.basis] = byBasis[item.basis] ?? { amount: 0, count: 0 };
      byBasis[item.basis]!.amount = roundNumber(byBasis[item.basis]!.amount + item.amount);
      byBasis[item.basis]!.count += 1;
      knownAmountAll = roundNumber(knownAmountAll + item.amount);
    } else {
      totalUnknown += 1;
      const currency = item.currency;
      if (currency) {
        const row = byCurrency[currency] ?? emptyCurrencyTotal(currency);
        row.unknownCount += 1;
        row.complete = false;
        row.totalAmount = null;
        byCurrency[currency] = row;
      } else {
        uncategorizedUnknown += 1;
      }
      byBasis[item.basis] = byBasis[item.basis] ?? { amount: 0, count: 0 };
      byBasis[item.basis]!.count += 1;
    }
  }

  const currencies = Object.keys(byCurrency).sort();
  const complete = totalUnknown === 0 && uncategorizedUnknown === 0;
  const empty = items.length === 0;
  const single = currencies.length === 1 ? currencies[0]! : null;
  let knownAmount: number | null;
  let totalAmount: number | null;
  let reason: string | null = null;
  if (empty) {
    knownAmount = 0;
    totalAmount = 0;
  } else if (currencies.length === 0) {
    knownAmount = null;
    totalAmount = null;
    reason = "NO_KNOWN_AMOUNT";
  } else if (single) {
    knownAmount = roundNumber(byCurrency[single]!.knownAmount);
    totalAmount = complete ? knownAmount : null;
    if (!complete) reason = "INCOMPLETE_DATA";
  } else {
    knownAmount = null;
    totalAmount = null;
    reason = complete ? "MULTIPLE_CURRENCIES" : "MULTIPLE_CURRENCIES_AND_INCOMPLETE";
  }

  // Для одной валюты totalAmount в CurrencyTotal тоже должен отражать полноту.
  for (const currency of currencies) {
    const row = byCurrency[currency]!;
    row.complete = row.unknownCount === 0 && uncategorizedUnknown === 0;
    row.totalAmount = row.complete ? roundNumber(row.knownAmount) : null;
  }

  return {
    currency: single,
    knownAmount,
    totalAmount,
    complete,
    unknownCount: totalUnknown,
    empty,
    reason,
    byCurrency,
    byBasis,
    confirmedCharge: {
      count: confirmedCount,
      syntheticCount: confirmedSynthetic,
      provenActualChargeCount: confirmedProven,
      proven: confirmedCount > 0 && confirmedProven === confirmedCount,
      note:
        confirmedCount > 0
          ? "Синтетические записи с costBasis=confirmed_charge не доказывают фактическое списание"
          : "Записей confirmed_charge нет",
    },
    gapCodes: [...gapSet].sort(),
  };
}

export function costSliceFromEntries(
  usage: NormalizedUsageEntry[],
  manual: NormalizedManualEntry[],
): CostSlice {
  const usageItems = usage.map(usageMoneyItem);
  const manualItems = manual.map(manualMoneyItem);
  return {
    model: buildMoneyTotal(usageItems),
    manual: buildMoneyTotal(manualItems),
    combined: buildMoneyTotal([...usageItems, ...manualItems]),
  };
}

export function unitValues(
  numerator: CostSlice,
  denominator: number,
  denominatorReason = "ZERO_DENOMINATOR",
): { unit: UnitValue | null; byCurrency: Record<string, UnitValue>; reason: string | null } {
  const byCurrency: Record<string, UnitValue> = {};
  const currencies = new Set<string>([
    ...Object.keys(numerator.combined.byCurrency),
    ...Object.keys(numerator.model.byCurrency),
    ...Object.keys(numerator.manual.byCurrency),
  ]);
  for (const currency of [...currencies].sort()) {
    const combinedRow = numerator.combined.byCurrency[currency];
    const modelRow = numerator.model.byCurrency[currency];
    const manualRow = numerator.manual.byCurrency[currency];
    const complete =
      (combinedRow?.complete ?? true) &&
      numerator.combined.unknownCount === 0;
    const reason =
      denominator <= 0
        ? denominatorReason
        : !complete
          ? "INCOMPLETE_DATA"
          : null;
    byCurrency[currency] = {
      currency,
      model:
        denominator > 0 && modelRow && modelRow.complete && numerator.model.unknownCount === 0
          ? roundNumber(modelRow.knownAmount / denominator)
          : null,
      manual:
        denominator > 0 && manualRow && manualRow.complete && numerator.manual.unknownCount === 0
          ? roundNumber(manualRow.knownAmount / denominator)
          : null,
      combined:
        denominator > 0 && complete
          ? roundNumber((combinedRow?.knownAmount ?? 0) / denominator)
          : null,
      complete: denominator > 0 && complete,
      reason,
    };
  }
  if (denominator <= 0) {
    return {
      unit: null,
      byCurrency,
      reason: denominatorReason,
    };
  }
  if (numerator.combined.empty && currencies.size === 0) {
    return {
      unit: {
        currency: null,
        model: 0,
        manual: 0,
        combined: 0,
        complete: true,
        reason: null,
      },
      byCurrency,
      reason: null,
    };
  }
  if (currencies.size === 1) {
    const only = [...currencies][0]!;
    const value = byCurrency[only]!;
    return { unit: value, byCurrency, reason: value.reason };
  }
  return {
    unit: null,
    byCurrency,
    reason:
      currencies.size === 0
        ? numerator.combined.unknownCount > 0 || !numerator.combined.complete
          ? "INCOMPLETE_DATA"
          : "NO_ENTRIES"
        : "MULTIPLE_CURRENCIES",
  };
}

export function makeUnitCost(params: {
  id: string;
  title: string;
  numerator: CostSlice;
  denominator: number;
  denominatorLabel: string;
  denominatorReason?: string;
  criterion: string;
  formula: string;
  overlapsWith?: string[];
  origin?: UnitCost["origin"];
}): UnitCost {
  const values = unitValues(
    params.numerator,
    params.denominator,
    params.denominatorReason ?? "ZERO_DENOMINATOR",
  );
  return {
    id: params.id,
    title: params.title,
    numerator: params.numerator,
    denominator: params.denominator,
    denominatorLabel: params.denominatorLabel,
    unit: values.unit,
    unitByCurrency: values.byCurrency,
    reason: values.reason,
    criterion: params.criterion,
    formula: params.formula,
    additive: false,
    overlapsWith: params.overlapsWith ?? [],
    origin: params.origin ?? "synthetic_test_rate",
  };
}

export function basisKeys(): readonly CostBasis[] {
  return COST_BASES;
}
