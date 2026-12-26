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
