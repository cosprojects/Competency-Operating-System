"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import { rememberFocus } from "@/lib/focus-client";

/**
 * Ссылка, которая перед переходом запоминает профессию как фокус.
 * Нужна для явного выбора роли из шага «Выбери профессию»: серверный
 * компонент карточки остаётся серверным и не тянет данные в клиентский бандл.
 */
export function FocusLink({
  href,
  professionSlug,
  className,
  children,
}: {
  href: string;
  professionSlug: string;
  className?: string;
  children: ReactNode;
}) {
  return (
    <Link
      className={className}
      href={href}
      onClick={() => void rememberFocus(professionSlug)}
    >
      {children}
    </Link>
  );
}
