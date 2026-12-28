/**
 * Визуальный порядок вопросов самооценки.
 *
 * Анкета показывает компетенции группами: «Ядро» и «Профессиональные».
 * Порядок групп — по первому появлению в требованиях грейда, порядок строк
 * внутри группы — исходный. Главная и форма должны считать первый пропуск
 * именно в этом порядке, иначе «продолжить» укажет на другой вопрос.
 */

export type AssessmentGroupKey = "core" | "professional";

export function assessmentGroupKey(group: string): AssessmentGroupKey {
  return group === "universal" || group === "digital" ? "core" : "professional";
}

export function assessmentGroupTitle(key: AssessmentGroupKey): "Ядро" | "Профессиональные" {
  return key === "core" ? "Ядро" : "Профессиональные";
}

export function groupAssessmentRows<T extends { group: string }>(
  rows: readonly T[],
): Array<[AssessmentGroupKey, T[]]> {
  const groups = new Map<AssessmentGroupKey, T[]>();
  for (const row of rows) {
    const key = assessmentGroupKey(row.group);
    const group = groups.get(key);
    if (group) group.push(row);
    else groups.set(key, [row]);
  }
  return [...groups.entries()];
}

/** Все строки в том порядке, в котором их видит человек в анкете. */
export function orderAssessmentRows<T extends { group: string }>(
  rows: readonly T[],
): T[] {
  return groupAssessmentRows(rows).flatMap(([, items]) => items);
}
