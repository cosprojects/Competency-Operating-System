import Link from "next/link";
import { IconSquareArrowUpRight } from "@/components/icons";
import { SiteFooter } from "@/components/SiteFooter";
import { getProfession } from "@/lib/content";
import { DashboardMarket } from "./DashboardMarket";
import { HomeNextStep } from "./HomeNextStep";
import { MyActions } from "./MyActions";
import { ProfessionSwitcher } from "./ProfessionSwitcher";
import type { DashboardData } from "@/lib/home-server";

/**
 * Персональная главная: прогресс активной профессии, действия и рынок.
 * Все данные шага и рынка приходят только по активной роли; прошлые роли
 * остаются в истории и ряду переключения.
 */
export function HomeDashboard({ data }: { data: DashboardData }) {
  const userKey = data.userId ?? "guest";
  const stateKey = `${userKey}:${data.profession.slug}:${
    data.activeGradeCode ?? data.matrix?.gradeCode ?? ""
  }`;
  const content = getProfession(data.profession.slug);
  const definitions: Record<string, string> = {};
  if (content) {
    for (const section of content.sections) {
      for (const competency of section.competencies) {
        definitions[competency.id] = competency.definition;
      }
    }
  }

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

        <HomeNextStep key={stateKey} data={data} definitions={definitions} />

        <div className="hp-grid">
          <MyActions key={stateKey} data={data} />
          <DashboardMarket slug={data.profession.slug} market={data.market} />
        </div>
      </div>
      <SiteFooter />
    </div>
  );
}
