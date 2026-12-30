export const DAY_MS = 24 * 60 * 60 * 1000;

/** Детерминированное сравнение строк без зависимости от локали. */
export function compareStrings(left: string, right: string): number {
  if (left === right) return 0;
  return left < right ? -1 : 1;
}

export function compareNumbers(left: number, right: number): number {
  if (left === right) return 0;
  return left < right ? -1 : 1;
}

/**
 * Стабильная сериализация JSON: порядок ключей объекта не влияет на сравнение
 * дублей и порядок входа не влияет на результат выбора.
 */
export function canonicalJson(value: unknown): string {
  if (value === null) return "null";
  const type = typeof value;
  if (type === "string" || type === "number" || type === "boolean") {
    return JSON.stringify(value);
  }
  if (type === "undefined") return "null";
  if (Array.isArray(value)) {
    return `[${value.map((item) => canonicalJson(item)).join(",")}]`;
  }
  if (type === "object") {
    const record = value as Record<string, unknown>;
    const keys = Object.keys(record)
      .filter((key) => record[key] !== undefined)
      .sort(compareStrings);
    return `{${keys
      .map((key) => `${JSON.stringify(key)}:${canonicalJson(record[key])}`)
      .join(",")}}`;
  }
  return "null";
}

export function isoToMs(value: string): number {
  return Date.parse(value);
}

export function daysBetween(laterMs: number, earlierMs: number): number {
  return (laterMs - earlierMs) / DAY_MS;
}

export function roundDays(value: number): number {
  return Math.round(value * 100) / 100;
}

export function uniqueStrings(values: string[]): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const value of values) {
    if (!seen.has(value)) {
      seen.add(value);
      result.push(value);
    }
  }
  return result;
}

export function pushUnique<T>(list: T[], value: T): void {
  if (!list.includes(value)) list.push(value);
}

export function sortUniqueStrings(values: string[]): string[] {
  return [...new Set(values)].sort(compareStrings);
}

export function compareByKeys<T>(
  left: T,
  right: T,
  extractors: Array<(value: T) => string | number>,
): number {
  for (const extractor of extractors) {
    const a = extractor(left);
    const b = extractor(right);
    if (typeof a === "number" && typeof b === "number") {
      const diff = compareNumbers(a, b);
      if (diff !== 0) return diff;
    } else {
      const diff = compareStrings(String(a), String(b));
      if (diff !== 0) return diff;
    }
  }
  return 0;
}

export function shortHash(value: string): string {
  // Простой детерминированный FNV-1a для безопасного ID невалидного кандидата.
  let hash = 0x811c9dc5;
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash.toString(16).padStart(8, "0");
}
