"use client";

import { useEffect } from "react";
import { rememberFocus } from "@/lib/focus-client";

/**
 * Начало самооценки — явный выбор пары «профессия + грейд». Ставим её
 * фокусом, чтобы после ответов и перезагрузки главная открыла ту же работу.
 */
export function RememberFocus({
  professionSlug,
  gradeCode,
}: {
  professionSlug: string;
  gradeCode: string;
}) {
  useEffect(() => {
    void rememberFocus(professionSlug, gradeCode);
  }, [professionSlug, gradeCode]);
  return null;
}
