import { NextResponse } from "next/server";
import { deleteCurrentSession, publicOrigin, sameOrigin } from "@/lib/auth";
import { clearFocusCookie } from "@/lib/focus-server";

export async function POST(request: Request) {
  if (!sameOrigin(request)) {
    return NextResponse.json({ error: "Некорректный источник запроса" }, { status: 403 });
  }
  await deleteCurrentSession();
  // Следующий аккаунт на этом устройстве не должен унаследовать чужой фокус.
  await clearFocusCookie();
  return NextResponse.redirect(new URL("/", publicOrigin(request)), 303);
}
