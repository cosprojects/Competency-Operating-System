export interface AssessmentHrefOptions {
  /** Переход со схемы к конкретной компетенции: вопрос поднимается наверх. */
  focus?: string;
  /** Продолжение прерванной оценки: порядок сохраняется, пропуск ищется заново. */
  resume?: boolean;
}

/** Единый адрес анкеты для всех входов. */
export function assessmentHref(
  professionSlug: string,
  gradeCode: string,
  options: AssessmentHrefOptions = {},
): string {
  const params = new URLSearchParams({
    profession: professionSlug,
    grade: gradeCode,
  });
  if (options.resume) params.set("resume", "1");
  else if (options.focus) params.set("focus", options.focus);
  return `/plan/assess?${params.toString()}`;
}
