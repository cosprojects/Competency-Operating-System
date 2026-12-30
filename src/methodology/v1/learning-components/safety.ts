/**
 * Проверки безопасности учебных данных: запрет HTML/исполняемого кода
 * и утечки эталона в публичные поля. Политика совпадает с DS-09.4.
 */

const HTML_OR_EXECUTABLE =
  /<\s*\/?\s*[a-zA-Z!][^>]*>|javascript\s*:|vbscript\s*:|data\s*:\s*text\/html|<script|<iframe|<object|<embed|<style/i;

const RESERVED_PUBLIC_KEYS = new Set([
  "answerkey",
  "answer",
  "correctanswer",
  "iscorrect",
  "correctoptionids",
  "correctorder",
  "acceptedoptionids",
  "acceptedorders",
  "correcterroritemids",
  "correctfixid",
  "preferredoptionid",
  "referencesolution",
  "confidenceboundaries",
  "expertinstructions",
  "rationale",
]);

export function normalizeForLeakCheck(value: string): string {
  return value.replace(/\s+/g, " ").trim().toLowerCase();
}

export function detectUnsafeMarkup(value: unknown): string[] {
  const issues: string[] = [];
  const visit = (item: unknown): void => {
    if (typeof item === "string") {
      if (HTML_OR_EXECUTABLE.test(item)) {
        issues.push("Текст содержит HTML-разметку или исполняемый код");
      }
      return;
    }
    if (Array.isArray(item)) {
      item.forEach(visit);
      return;
    }
    if (item && typeof item === "object") {
      for (const nested of Object.values(item as Record<string, unknown>)) visit(nested);
    }
  };
  visit(value);
  return issues;
}

export function collectPublicStrings(value: unknown, out: string[] = []): string[] {
  if (typeof value === "string") {
    out.push(value);
    return out;
  }
  if (Array.isArray(value)) {
    value.forEach((item) => collectPublicStrings(item, out));
    return out;
  }
  if (value && typeof value === "object") {
    for (const nested of Object.values(value as Record<string, unknown>)) collectPublicStrings(nested, out);
  }
  return out;
}

export function findReservedPublicKeys(value: unknown, path = "root"): string[] {
  const found: string[] = [];
  if (Array.isArray(value)) {
    value.forEach((item, index) => found.push(...findReservedPublicKeys(item, `${path}[${index}]`)));
    return found;
  }
  if (!value || typeof value !== "object") return found;
  for (const [key, nested] of Object.entries(value as Record<string, unknown>)) {
    const normalized = key.toLowerCase().replace(/[^a-zа-я0-9]/g, "");
    if (RESERVED_PUBLIC_KEYS.has(normalized)) {
      found.push(`${path}.${key}`);
    }
    found.push(...findReservedPublicKeys(nested, `${path}.${key}`));
  }
  return found;
}

export function detectAnswerLeakInPublic(params: {
  publicValue: unknown;
  answerKey: unknown;
}): string[] {
  const issues: string[] = [];
  const publicText = collectPublicStrings(params.publicValue).join("\n");
  const normalizedPublic = normalizeForLeakCheck(publicText);
  const publicJson = normalizeForLeakCheck(JSON.stringify(params.publicValue));

  const visitAnswer = (item: unknown, key?: string): void => {
    if (typeof item === "string") {
      const normalized = normalizeForLeakCheck(item);
      if (normalized.length < 30) return;
      if (normalizedPublic.includes(normalized) || publicJson.includes(normalized)) {
        issues.push(`Текст эталона попал в публичное поле${key ? ` (${key})` : ""}`);
      }
      const chunks = item
        .split(/[.!?;]+/)
        .map((chunk) => normalizeForLeakCheck(chunk))
        .filter((chunk) => chunk.length >= 40);
      if (chunks.some((chunk) => normalizedPublic.includes(chunk) || publicJson.includes(chunk))) {
        issues.push(`Фрагмент эталона попал в публичное поле${key ? ` (${key})` : ""}`);
      }
      return;
    }
    if (Array.isArray(item)) {
      item.forEach((nested) => visitAnswer(nested, key));
      return;
    }
    if (item && typeof item === "object") {
      for (const [nestedKey, nested] of Object.entries(item as Record<string, unknown>)) {
        // Идентификаторы вариантов и шагов публичны по своей природе;
        // проверяем текстовые поля эталона.
        if (["correctOptionIds", "correctOrder", "acceptedOptionIds", "acceptedOrders", "correctErrorItemIds", "correctFixId"].includes(nestedKey)) {
          continue;
        }
        visitAnswer(nested, nestedKey);
      }
    }
  };

  visitAnswer(params.answerKey);
  return [...new Set(issues)];
}
