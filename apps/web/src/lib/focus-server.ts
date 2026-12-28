import { cookies } from "next/headers";
import { getMatrixGrade, getMatrixProfession } from "./matrix";
import {
  FOCUS_COOKIE,
  decodeFocusCookie,
  encodeFocusCookie,
  parseFocus,
  type FocusState,
} from "./focus-state";

/** Год: выбор профессии не должен пропадать между визитами. */
const FOCUS_MAX_AGE = 365 * 86_400;

interface FocusUser {
  focusProfessionSlug?: string | null;
  focusGradeCode?: string | null;
}

/** Проверяет, что профессия и грейд существуют в текущем пакете матрицы. */
export function validFocus(state: FocusState | null): FocusState | null {
  if (!state) return null;
  if (!getMatrixProfession(state.professionSlug)) return null;
  if (state.gradeCode && !getMatrixGrade(state.professionSlug, state.gradeCode)) {
    return { professionSlug: state.professionSlug };
  }
  return state;
}

/**
 * Фокус текущего человека.
 *
 * В аккаунте приоритет у профиля: смена устройства не теряет выбор. Если в
 * профиле выбора ещё нет, используется гостевая cookie — так выбор,
 * сделанный до входа, не пропадает после входа. Чужие cookie не читаются.
 */
export async function readFocus(user: FocusUser | null): Promise<FocusState | null> {
  const store = await cookies();
  const cookieFocus = decodeFocusCookie(store.get(FOCUS_COOKIE)?.value);
  const profileFocus = user?.focusProfessionSlug
    ? parseFocus({ p: user.focusProfessionSlug, g: user.focusGradeCode ?? undefined })
    : null;
  return validFocus(profileFocus ?? cookieFocus);
}

export async function setFocusCookie(state: FocusState): Promise<void> {
  const store = await cookies();
  store.set(FOCUS_COOKIE, encodeFocusCookie(state), {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: FOCUS_MAX_AGE,
  });
}

/** Выход и удаление аккаунта не должны оставлять чужой выбор на устройстве. */
export async function clearFocusCookie(): Promise<void> {
  const store = await cookies();
  store.set(FOCUS_COOKIE, "", {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: 0,
  });
}
