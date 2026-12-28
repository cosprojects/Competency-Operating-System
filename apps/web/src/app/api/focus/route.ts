import { NextResponse } from "next/server";
import { getCurrentUser, rateLimit, requestIpHash, sameOrigin } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { getMatrixGrade, getMatrixProfession } from "@/lib/matrix";
import { readFocus, setFocusCookie } from "@/lib/focus-server";
import { nextFocus, parseFocus } from "@/lib/focus-state";

/**
 * Явный выбор профессии (и грейда) для персональной главной.
 *
 * Ничего не удаляет: старая матрица, прогресс оценки и черновики остаются
 * на месте. Меняется только фокус — какой профессии принадлежит главная.
 */
export async function POST(request: Request) {
  if (!sameOrigin(request)) {
    return NextResponse.json({ error: "Некорректный источник запроса" }, { status: 403 });
  }

  const user = await getCurrentUser();
  let payload: unknown;
  try {
    payload = await request.json();
  } catch {
    return NextResponse.json({ error: "Некорректный запрос" }, { status: 400 });
  }
  if (payload === null || typeof payload !== "object" || Array.isArray(payload)) {
    return NextResponse.json({ error: "Некорректный запрос" }, { status: 400 });
  }
  const raw = payload as Record<string, unknown>;
  const parsed = parseFocus({ p: raw.professionSlug, g: raw.gradeCode });
  if (!parsed) {
    return NextResponse.json({ error: "Профессия не распознана" }, { status: 400 });
  }
  if (!getMatrixProfession(parsed.professionSlug)) {
    return NextResponse.json({ error: "Профессия недоступна" }, { status: 404 });
  }
  if (parsed.gradeCode && !getMatrixGrade(parsed.professionSlug, parsed.gradeCode)) {
    return NextResponse.json({ error: "Грейд недоступен для этой профессии" }, { status: 400 });
  }

  const actor = user?.id ?? `ip:${requestIpHash(request)}`;
  if (!rateLimit(`focus:${actor}`, 120, 60 * 60_000)) {
    return NextResponse.json({ error: "Слишком много выборов. Попробуй позже." }, { status: 429 });
  }

  const current = await readFocus(user);
  const next = nextFocus(current, parsed.professionSlug, parsed.gradeCode);

  // Сначала профиль: если запись в аккаунт не удалась, не выдаём успех и не
  // переключаем cookie — прежняя профессия остаётся активной.
  if (user) {
    try {
      await getDb().user.update({
        where: { id: user.id },
        data: {
          focusProfessionSlug: next.professionSlug,
          focusGradeCode: next.gradeCode ?? null,
        },
      });
    } catch {
      return NextResponse.json(
        {
          error:
            "Профессия не выбралась: не удалось сохранить выбор в аккаунте. Прежняя профессия осталась. Попробуй ещё раз.",
        },
        { status: 500 },
      );
    }
  }

  try {
    await setFocusCookie(next);
  } catch {
    // В аккаунте выбор уже сохранён в профиле; без сессии cookie — единственное хранилище.
    if (!user) {
      return NextResponse.json(
        {
          error:
            "Профессия не выбралась: браузер не сохранил выбор. Разреши cookie для сайта и попробуй ещё раз.",
        },
        { status: 500 },
      );
    }
  }

  return NextResponse.json({ focus: next });
}
