"use client";

import { useEffect } from "react";

/**
 * На 404 оставляем рейл навигации (как в макете 409-8104), но убираем футер:
 * страница самодостаточная и умещается в один экран.
 */
export function NotFoundShell() {
  useEffect(() => {
    document.body.classList.add("not-found-active");
    return () => document.body.classList.remove("not-found-active");
  }, []);
  return null;
}
