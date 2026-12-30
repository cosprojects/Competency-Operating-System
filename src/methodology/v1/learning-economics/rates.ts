import type { NormalizedManualEntry, NormalizedUsageEntry } from "./normalize.ts";
import type { ManualEntryKind } from "./constants.ts";
import { roundNumber } from "./utils.ts";

export interface RateByCurrency {
  currency: string;
  average: number | null;
  knownAmount: number;
  knownCount: number;
  complete: boolean;
  reason: string | null;
}

export interface OperationRate {
  id: string;
  label: string;
  totalRecords: number;
  knownRecords: number;
  unknownRecords: number;
  byCurrency: Record<string, RateByCurrency>;
  currency: string | null;
  average: number | null;
  complete: boolean;
  reason: string | null;
  fallbackFrom: string | null;
}

function buildRate(
  id: string,
  label: string,
  entries: NormalizedUsageEntry[],
  fallbackFrom: string | null = null,
): OperationRate {
  const byCurrency: Record<string, RateByCurrency> = {};
  let knownRecords = 0;
  let unknownRecords = 0;
  for (const entry of entries) {
    if (entry.known && entry.amount !== null && entry.currency !== null) {
      knownRecords += 1;
      const row = byCurrency[entry.currency] ?? {
        currency: entry.currency,
        average: null,
        knownAmount: 0,
        knownCount: 0,
        complete: true,
        reason: null,
      };
      row.knownAmount = roundNumber(row.knownAmount + entry.amount);
      row.knownCount += 1;
      byCurrency[entry.currency] = row;
    } else {
      unknownRecords += 1;
    }
  }
  for (const row of Object.values(byCurrency)) {
    row.average = row.knownCount > 0 ? roundNumber(row.knownAmount / row.knownCount) : null;
    row.complete = row.knownCount > 0 && row.average !== null;
    row.reason = row.complete ? null : "ZERO_KNOWN_RECORDS";
  }
  const currencies = Object.keys(byCurrency).sort();
  const single = currencies.length === 1 ? currencies[0]! : null;
  let average: number | null = null;
  let complete = false;
  let reason: string | null = null;
  if (single) {
    average = byCurrency[single]!.average;
    complete = byCurrency[single]!.complete;
    reason = byCurrency[single]!.reason;
  } else if (currencies.length > 1) {
    reason = "MULTIPLE_CURRENCIES";
  } else {
    reason = "NO_RATE_AVAILABLE";
  }
  return {
    id,
    label,
    totalRecords: entries.length,
    knownRecords,
    unknownRecords,
    byCurrency,
    currency: single,
    average,
    complete,
    reason,
    fallbackFrom,
  };
}

export interface OperationRates {
  generator: OperationRate;
  generatorRevision: OperationRate;
  methodologistOwn: OperationRate;
  methodologistCompare: OperationRate;
  recheckOwn: OperationRate;
  recheckCompare: OperationRate;
}

export function computeOperationRates(usage: NormalizedUsageEntry[]): OperationRates {
  const succeededOrKnown = usage.filter((entry) => entry.known);
  const generatorEntries = succeededOrKnown.filter(
    (entry) => entry.category === "task_generation" || entry.step === "generator",
  );
  const revisionEntries = succeededOrKnown.filter(
    (entry) => entry.category === "task_revision" || entry.step.startsWith("generator_revision"),
  );
  const ownEntries = succeededOrKnown.filter(
    (entry) =>
      entry.step === "methodologist_own" &&
      entry.category !== "recheck" &&
      entry.reviewKind !== "recheck" &&
      entry.reviewKind !== "manual_edit_recheck",
  );
  const compareEntries = succeededOrKnown.filter(
    (entry) =>
      entry.step === "methodologist_compare" &&
      entry.category !== "recheck" &&
      entry.reviewKind !== "recheck" &&
      entry.reviewKind !== "manual_edit_recheck",
  );
  const recheckEntries = succeededOrKnown.filter(
    (entry) => entry.category === "recheck" || entry.reviewKind === "recheck" || entry.reviewKind === "manual_edit_recheck",
  );
  const recheckOwnEntries = recheckEntries.filter((entry) => entry.step === "methodologist_own");
  const recheckCompareEntries = recheckEntries.filter((entry) => entry.step === "methodologist_compare");

  let generator = buildRate("generator", "Генератор задачи", generatorEntries);
  let generatorRevision = buildRate("generatorRevision", "Доработка задачи", revisionEntries);
  if (generatorRevision.totalRecords === 0 && generator.totalRecords > 0) {
    generatorRevision = {
      ...generator,
      id: "generatorRevision",
      label: "Доработка задачи (ставка генератора)",
      fallbackFrom: "generator",
    };
  }
  const methodologistOwn = buildRate("methodologistOwn", "Методолог: собственное решение", ownEntries);
  const methodologistCompare = buildRate(
    "methodologistCompare",
    "Методолог: сверка с эталоном",
    compareEntries,
  );
  let recheckOwn = buildRate("recheckOwn", "Повторная проверка: собственное решение", recheckOwnEntries);
  let recheckCompare = buildRate(
    "recheckCompare",
    "Повторная проверка: сверка с эталоном",
    recheckCompareEntries,
  );
  if (recheckOwn.totalRecords === 0 && methodologistOwn.totalRecords > 0) {
    recheckOwn = {
      ...methodologistOwn,
      id: "recheckOwn",
      label: "Повторная проверка: собственное решение (ставка методолога)",
      fallbackFrom: "methodologistOwn",
    };
  }
  if (recheckCompare.totalRecords === 0 && methodologistCompare.totalRecords > 0) {
    recheckCompare = {
      ...methodologistCompare,
      id: "recheckCompare",
      label: "Повторная проверка: сверка с эталоном (ставка методолога)",
      fallbackFrom: "methodologistCompare",
    };
  }
  return {
    generator,
    generatorRevision,
    methodologistOwn,
    methodologistCompare,
    recheckOwn,
    recheckCompare,
  };
}

export interface ManualRate {
  kind: ManualEntryKind | "any";
  byCurrency: Record<
    string,
    {
      currency: string;
      hourlyRate: number | null;
      minutes: number;
      events: number;
      complete: boolean;
      reason: string | null;
    }
  >;
  currency: string | null;
  hourlyRate: number | null;
  complete: boolean;
  reason: string | null;
}

export function computeManualRate(
  manual: NormalizedManualEntry[],
  kind: ManualEntryKind | "any" = "any",
): ManualRate {
  const filtered = kind === "any" ? manual : manual.filter((entry) => entry.kind === kind);
  const groups = new Map<string, { minutes: number; weightedRate: number; events: number; knownRateEvents: number }>();
  for (const entry of filtered) {
    if (entry.currency === null || entry.hourlyRate === null) continue;
    const minutes = entry.minutes ?? 0;
    const group = groups.get(entry.currency) ?? { minutes: 0, weightedRate: 0, events: 0, knownRateEvents: 0 };
    group.minutes += minutes;
    group.weightedRate += entry.hourlyRate * (minutes > 0 ? minutes : 1);
    group.events += 1;
    group.knownRateEvents += 1;
    groups.set(entry.currency, group);
  }
  const byCurrency: ManualRate["byCurrency"] = {};
  for (const currency of [...groups.keys()].sort()) {
    const group = groups.get(currency)!;
    const weight = group.minutes > 0 ? group.minutes : group.knownRateEvents;
    const rate = weight > 0 ? roundNumber(group.weightedRate / weight) : null;
    byCurrency[currency] = {
      currency,
      hourlyRate: rate,
      minutes: roundNumber(group.minutes),
      events: group.events,
      complete: rate !== null,
      reason: rate !== null ? null : "NO_RATE_AVAILABLE",
    };
  }
  const currencies = Object.keys(byCurrency).sort();
  const single = currencies.length === 1 ? currencies[0]! : null;
  return {
    kind,
    byCurrency,
    currency: single,
    hourlyRate: single ? byCurrency[single]!.hourlyRate : null,
    complete: single ? byCurrency[single]!.complete : false,
    reason:
      single
        ? byCurrency[single]!.reason
        : currencies.length > 1
          ? "MULTIPLE_CURRENCIES"
          : "NO_RATE_AVAILABLE",
  };
}
