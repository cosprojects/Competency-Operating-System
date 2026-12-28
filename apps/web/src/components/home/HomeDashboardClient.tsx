"use client";

import Link from "next/link";
import { IconSquareArrowUpRight } from "@/components/icons";
import { SiteFooter } from "@/components/SiteFooter";
import type { DashboardData } from "@/lib/home-server";
import { DashboardMarket } from "./DashboardMarket";
import { HomeDiscovery } from "./HomeDiscovery";
import { HomeNextStep } from "./HomeNextStep";
import { MyActions } from "./MyActions";
import { ProfessionSwitcher } from "./ProfessionSwitcher";
import { useHomeState } from "./useHomeState";
import styles from "./HomeDiscovery.module.css";

/**
 * Общий владелец состояния главной: один вызов useHomeState на всю страницу.
 * Пока localStorage не восстановлен, не показываем ни первый экран, ни
 * прежние состояния — иначе при возврате к черновику мигает чужой экран.
 */
export function HomeDashboardClient({
  data,
  definitions,
}: {
  data: DashboardData;
  definitions: Record<string, string>;
}) {
  const state = useHomeState(data);

  if (!state.restored) {
    return (
      <div className="hp-page" data-home-restoring>
        <div className="hp-frame">
          <div
            className={styles.restoring}
            role="status"
            aria-label="Загружаю главную"
            aria-busy="true"
          >
            <span className={styles.restoringLine} />
            <span className={styles.restoringTitle} />
            <span className={styles.restoringCard} />
          </div>
        </div>
      </div>
    );
  }

  const isDiscovery =
    state.source === "none" &&
    state.interrupted === null &&
    data.matrix === null &&
    state.guestDraft === null;

  if (isDiscovery) {
    return (
      <div className="hp-page">
        <div className="hp-frame">
          <HomeDiscovery data={data} state={state} />
        </div>
        <SiteFooter />
      </div>
    );
  }

  const userKey = data.userId ?? "guest";
  return (
    <div className="hp-page">
      <div className="hp-frame">
        <header className="hp-head">
          <h1 tabIndex={-1}>Мой прогресс</h1>
          <Link className="hp-saved" href="/saved">
            <span>Изучаю</span>
            <IconSquareArrowUpRight />
          </Link>
        </header>

        <ProfessionSwitcher key={userKey} data={data} />

        <HomeNextStep key={`${userKey}:${data.profession.slug}:${state.gradeCode ?? ""}`} data={data} definitions={definitions} state={state} />

        <div className="hp-grid">
          <MyActions key={`${userKey}:${data.profession.slug}:${state.gradeCode ?? ""}`} data={data} state={state} />
          <DashboardMarket slug={data.profession.slug} market={data.market} />
        </div>
      </div>
      <SiteFooter />
    </div>
  );
}
