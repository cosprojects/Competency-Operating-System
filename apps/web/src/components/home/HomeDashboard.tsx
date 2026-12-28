import { getProfession } from "@/lib/content";
import type { DashboardData } from "@/lib/home-server";
import { HomeDashboardClient } from "./HomeDashboardClient";

/**
 * Персональная главная. Тонкие серверные данные и определения компетенций
 * передаются в клиентский слой, который один раз восстанавливает состояние
 * и выбирает: первый экран до оценки или прежние состояния DS-01–03.1.
 */
export function HomeDashboard({ data }: { data: DashboardData }) {
  const content = getProfession(data.profession.slug);
  const definitions: Record<string, string> = {};
  if (content) {
    for (const section of content.sections) {
      for (const competency of section.competencies) {
        definitions[competency.id] = competency.definition;
      }
    }
  }
  const key = `${data.userId ?? "guest"}:${data.profession.slug}:${data.activeGradeCode ?? ""}`;
  return <HomeDashboardClient key={key} data={data} definitions={definitions} />;
}
