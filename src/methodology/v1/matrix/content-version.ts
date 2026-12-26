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
