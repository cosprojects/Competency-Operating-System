/**
 * Выбранная профессия (фокус) — чистая логика без Next.js и браузера.
 *
 * В аккаунте фокус хранится в профиле, у гостя — в cookie. Куки и JSON
 * разбираются одной функцией, чтобы маршрут сохранения и чтения не
 * разошлись в формате.
 */

export const FOCUS_COOKIE = "axiona_focus";

export interface FocusState {
  professionSlug: string;
  gradeCode?: string;
}

const SLUG = /^[a-z0-9][a-z0-9-]{0,80}$/;

function validCode(value: unknown): value is string {
  return typeof value === "string" && SLUG.test(value);
}

function focusFromRecord(record: Record<string, unknown>): FocusState | null {
  const profession = record.p ?? record.professionSlug;
  if (!validCode(profession)) return null;
  const grade = record.g ?? record.gradeCode;
  if (grade === undefined || grade === null || grade === "") {
    return { professionSlug: profession };
  }
  if (!validCode(grade)) return null;
  return { professionSlug: profession, gradeCode: grade };
}

/** Разбирает объект или JSON-строку фокуса. Неизвестные поля отбрасываются. */
export function parseFocus(value: unknown): FocusState | null {
  if (typeof value === "string") {
    if (value.trim() === "") return null;
    try {
      return parseFocus(JSON.parse(value));
    } catch {
      return null;
    }
  }
  if (value === null || typeof value !== "object" || Array.isArray(value)) return null;
  return focusFromRecord(value as Record<string, unknown>);
}

/** Компактная запись для cookie: `{ p: slug, g?: grade }`. */
export function serializeFocus(state: FocusState): string {
  return JSON.stringify({
    p: state.professionSlug,
    ...(state.gradeCode ? { g: state.gradeCode } : {}),
  });
}

export function encodeFocusCookie(state: FocusState): string {
  return encodeURIComponent(serializeFocus(state));
}

/** Значение cookie приходит в URL-кодировке; пустое или битое — null. */
export function decodeFocusCookie(raw: string | null | undefined): FocusState | null {
  if (typeof raw !== "string" || raw === "") return null;
  try {
    return parseFocus(decodeURIComponent(raw));
  } catch {
    return null;
  }
}

export function sameFocus(a: FocusState | null | undefined, b: FocusState | null | undefined): boolean {
  if (!a || !b) return false;
  return a.professionSlug === b.professionSlug && (a.gradeCode ?? "") === (b.gradeCode ?? "");
}

/**
 * Новый фокус после явного выбора. Грейд сохраняется только у той же
 * профессии: у другой роли свои коды грейдов, переносить их нельзя.
 */
export function nextFocus(
  current: FocusState | null | undefined,
  professionSlug: string,
  gradeCode?: string | null,
): FocusState {
  if (gradeCode) return { professionSlug, gradeCode };
  if (current?.professionSlug === professionSlug && current.gradeCode) {
    return { professionSlug, gradeCode: current.gradeCode };
  }
  return { professionSlug };
}
