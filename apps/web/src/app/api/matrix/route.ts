import { NextResponse } from "next/server";
import { getCurrentUser, rateLimit, sameOrigin } from "@/lib/auth";
import { trackServerEvent } from "@/lib/analytics";
import { getDb } from "@/lib/db";
import { isMatrixContentVersionCompatible } from "@/lib/matrix-compat";
import {
  getMatrixGrade,
  getMatrixProfession,
  getMatrixRows,
  matrixContentVersion,
} from "@/lib/matrix";
import { matrixSchema } from "@/lib/validation";
import { setFocusCookie } from "@/lib/focus-server";

/** MVP «План»: сохранить снимок самооценки матрицы. */
export async function POST(request: Request) {
  if (!sameOrigin(request)) {
    return NextResponse.json({ error: "Некорректный источник запроса" }, { status: 403 });
  }
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Нужен вход" }, { status: 401 });
  if (!rateLimit(`matrix:${user.id}`, 30, 60 * 60_000)) {
    return NextResponse.json({ error: "Слишком много сохранений. Попробуй позже." }, { status: 429 });
  }

  let payload: unknown;
  try {
    payload = await request.json();
  } catch {
    return NextResponse.json({ error: "Некорректный запрос" }, { status: 400 });
  }
  const parsed = matrixSchema.safeParse(payload);
  if (!parsed.success) return NextResponse.json({ error: "Некорректная матрица" }, { status: 400 });

  const { professionSlug, gradeCode, levels, contentVersion } = parsed.data;

  // Сохраняем только оценку, которая отвечена на текущую версию требований.
  // Старый гостевой черновик без версии или с чужой версией не получает
  // статус актуального автоматически.
  if (!isMatrixContentVersionCompatible(contentVersion, matrixContentVersion)) {
    return NextResponse.json(
      {
        error:
          "Требования изменились, поэтому оценка не сохранилась. Пройди самооценку заново — прошлые записи остались.",
      },
      { status: 409 },
    );
  }
  const profession = getMatrixProfession(professionSlug);
  const grade = getMatrixGrade(professionSlug, gradeCode);
  if (!profession || !grade) {
    return NextResponse.json({ error: "Профессия или грейд недоступны" }, { status: 404 });
  }

  const rows = getMatrixRows(professionSlug, gradeCode);
  const missing = rows.filter((row) => levels[row.id] === undefined);
  if (missing.length > 0) {
    return NextResponse.json(
      { error: "Заполни все компетенции матрицы", missing: missing.map((row) => row.id) },
      { status: 422 },
    );
  }

  // Сохраняем только то, что входит в требования грейда; лишние ключи отбрасываем.
  const clean: Record<string, number> = {};
  for (const row of rows) clean[row.id] = levels[row.id] ?? 0;

  const db = getDb();
  const run = await db.matrixRun.create({
    data: {
      userId: user.id,
      professionSlug,
      gradeCode,
      levelsJson: JSON.stringify(clean),
      contentVersion: matrixContentVersion,
    },
  });

  // Сохранённая оценка делает пару «профессия + грейд» текущим фокусом.
  // Старые снимки не удаляем: история оценок остаётся в MatrixRun.
  try {
    await db.user.update({
      where: { id: user.id },
      data: { focusProfessionSlug: professionSlug, focusGradeCode: gradeCode },
    });
  } catch {
    // Матрица уже сохранена; выбор в cookie не даст главной потерять контекст.
  }
  try {
    await setFocusCookie({ professionSlug, gradeCode });
  } catch {
    // В аккаунте фокус уже сохранён в профиле; cookie — только ускоритель чтения.
  }

  await trackServerEvent({
    name: "matrix_saved",
    userId: user.id,
    props: {
      profession_slug: professionSlug,
      grade_code: gradeCode,
      requirement_count: rows.length,
    },
  });

  return NextResponse.json({ id: run.id });
}
