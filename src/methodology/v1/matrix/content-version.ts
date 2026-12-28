/**
 * Одна версия контента матрицы для веба и рыночного снимка.
 *
 * Снимок рынка привязан к этой строке: если матрица изменилась, сравнение
 * самооценки с рынком отключается, пока снимок не пересобран.
 */
export interface MatrixContentVersionParts {
  levelsVersion: string;
  professionsVersion: string;
  competenciesVersion: string;
  fitVersion: string;
  gradeVersions: string[];
}

export function matrixContentVersionOf(parts: MatrixContentVersionParts): string {
  return [
    parts.levelsVersion,
    parts.professionsVersion,
    parts.competenciesVersion,
    parts.fitVersion,
    ...parts.gradeVersions,
  ].join("+");
}

/**
 * Совместимость сохранённой самооценки с текущими требованиями.
 *
 * Единственное правило для всех поверхностей: версия должна быть известна и
 * точно совпадать с текущей. Запись без версии не считается совместимой —
 * иначе старые ответы автоматически получают статус актуальных.
 */
export function isMatrixContentVersionCompatible(
  savedVersion: string | null | undefined,
  currentVersion: string,
): boolean {
  return (
    typeof savedVersion === "string" &&
    savedVersion.length > 0 &&
    savedVersion === currentVersion
  );
}
