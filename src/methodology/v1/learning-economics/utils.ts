import type { CostBasis } from "./constants.ts";
import { COST_BASES } from "./constants.ts";
import type { BasisBreakdown } from "./types.ts";

export function roundNumber(value: number, digits = 12): number {
  if (!Number.isFinite(value)) return value;
  const factor = 10 ** digits;
  return Math.round((value + Number.EPSILON) * factor) / factor;
}

export function isValidCurrency(value: unknown): value is string {
  return typeof value === "string" && /^[A-Z]{3}$/.test(value);
}

export function parseTime(value: unknown): number | null {
  if (typeof value !== "string" || !value.trim()) return null;
  const ms = Date.parse(value);
  return Number.isFinite(ms) ? ms : null;
}

export function isNonNegativeFinite(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0;
}

export function isNonNegativeInt(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= 0;
}

export function emptyBasisBreakdown(): Record<CostBasis, BasisBreakdown> {
  const result = {} as Record<CostBasis, BasisBreakdown>;
  for (const basis of COST_BASES) result[basis] = { amount: 0, count: 0 };
  return result;
}

export function addBasis(
  target: Record<string, BasisBreakdown>,
  basis: string,
  amount: number,
  count = 1,
): void {
  const entry = target[basis] ?? { amount: 0, count: 0 };
  entry.amount = roundNumber(entry.amount + amount);
  entry.count += count;
  target[basis] = entry;
}

export function toIsoOrNull(ms: number): string | null {
  return Number.isFinite(ms) ? new Date(ms).toISOString() : null;
}

export function uniqSorted(values: Array<string | null | undefined>): string[] {
  return [...new Set(values.filter((item): item is string => typeof item === "string" && item.length > 0))].sort();
}

export function clampNonNegative(value: number): number {
  return value < 0 ? 0 : value;
}

export function sortByKey<T>(items: T[], key: (item: T) => string): T[] {
  return [...items].sort((a, b) => key(a).localeCompare(key(b)));
}

export function uniqueCurrencies(items: Array<string | null>): string[] {
  return uniqSorted(items);
}
