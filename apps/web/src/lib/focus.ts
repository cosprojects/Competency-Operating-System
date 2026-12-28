export function focusRows<T extends { id: string }>(rows: T[], focus: unknown): { rows: T[]; focusedId: string | undefined } {
  if (typeof focus !== "string") {
    return { rows, focusedId: undefined };
  }

  const index = rows.findIndex((row) => row.id === focus);
  if (rows[index] === undefined) {
    return { rows, focusedId: undefined };
  }

  const focusedRow = rows[index];
  return {
    rows: [focusedRow, ...rows.slice(0, index), ...rows.slice(index + 1)],
    focusedId: focus,
  };
}

/**
 * Явно разделяет два входа в анкету.
 *
 * `resume` — продолжение прерванной оценки: строки не переставляются, фокус
 * не получает подпись перехода со схемы. Без `resume` сохраняется прежний
 * сценарий `focus` для обратной совместимости существующих ссылок.
 */
export function resolveAssessmentEntry<T extends { id: string }>(
  rows: T[],
  input: { focus?: unknown; resume?: boolean },
): { rows: T[]; focusedId: string | undefined; resume: boolean } {
  if (input.resume) {
    return { rows, focusedId: undefined, resume: true };
  }
  const focused = focusRows(rows, input.focus);
  return { ...focused, resume: false };
}
