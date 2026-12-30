"use client";

import { usePathname } from "next/navigation";
import type { ReactNode } from "react";
import { MobileNav } from "@/components/mobile/MobileNav";
import { NavRail } from "@/components/NavRail";
import { SiteFooter } from "@/components/SiteFooter";
import { isCanvasPath } from "@/lib/routes";
import { ButtonHoverLights } from "@/components/ui/ButtonHoverLights";
import { ToastHost } from "@/components/ui/Toast";

export interface ShellUser {
  email: string;
  createdAt: string;
  isAdmin: boolean;
}

export function AppShell({
  user,
  children,
}: {
  user: ShellUser | null;
  children: ReactNode;
}) {
  const pathname = usePathname();
  const isHome = pathname === "/" || pathname === "/about";
  const isSearch = pathname === "/professions";
  const isCanvas = isCanvasPath(pathname);
  const isLearningStand = pathname.startsWith("/dev/learning-components");
  const isPlain =
    pathname === "/login" ||
    pathname === "/register" ||
    pathname.startsWith("/auth/");
  const isSaved = pathname === "/saved";
  const isPlan = pathname === "/plan" || pathname.startsWith("/plan/");
  const isPlanHome = pathname === "/plan";
  const isWorkspace = pathname.startsWith("/admin");
  const isSecondary = !isHome && !isSearch && !isCanvas && !isPlain && !isWorkspace;

  // Выбор профессии для первого визита — самостоятельный экран со своей
  // спокойной шапкой. Рабочий рейл, мобильное меню и футер здесь не нужны.
  if (pathname === "/choose-profession") {
    return (
      <>
        <main className="app-main">
          <div className="app-viewport">{children}</div>
        </main>
        <ToastHost />
        <ButtonHoverLights />
      </>
    );
  }

  // Локальный стенд DS-09.5 вне публичной навигации: собственный контейнер
  // без рейла и футера; маршрут закрыт в production на уровне страницы.
  if (isLearningStand) {
    return <main>{children}</main>;
  }

  return (
    <>
      <NavRail user={user} />
      <MobileNav user={user} />
      <main className="app-main">
        <div className={`app-viewport${isPlan ? " app-viewport--plan" : ""}`}>
          {isPlanHome ? (
            <div className="plan-bg-app" aria-hidden="true">
              <img src="/images/bg-plan.png" alt="" width={1671} height={941} />
            </div>
          ) : null}
          {isPlain ? (
            <div className="page-plain">{children}</div>
          ) : isSaved || isPlan ? (
            <div className={`studying-page${isSaved ? " studying-page--saved" : ""}${isPlanHome ? " studying-page--plan-home" : ""}`}>{children}</div>
          ) : isWorkspace ? (
            <div className="workspace-page">
              <div className="workspace-glass">{children}</div>
            </div>
          ) : isSecondary ? (
            <div className="page-screen">
              <div className="page-surface">{children}</div>
            </div>
          ) : (
            children
          )}
        </div>
        {isHome ? null : <SiteFooter />}
      </main>
      <ToastHost />
      <ButtonHoverLights />
    </>
  );
}
