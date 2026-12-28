/**
 * Веб-реэкспорт единого правила совместимости самооценки с версией матрицы.
 * Само правило живёт рядом с `matrixContentVersionOf`, чтобы клиент, сервер
 * и тесты не расходились в определении «устаревшей» оценки.
 */
export {
  isMatrixContentVersionCompatible,
} from "../../../../src/methodology/v1/matrix/content-version.ts";
