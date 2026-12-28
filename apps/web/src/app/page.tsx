import type { Metadata } from "next";
import { HomeDashboard } from "@/components/home/HomeDashboard";
import { LandingHome } from "@/components/home/LandingHome";
import { getCurrentUser } from "@/lib/auth";
import { readFocus } from "@/lib/focus-server";
import { loadDashboard } from "@/lib/home-server";
import { canonical, socialMetadata } from "@/lib/site";

export const dynamic = "force-dynamic";

const HOME_TITLE = "AXIONA — разберись в профессии и строй свой путь развития";
const HOME_DESCRIPTION =
  "AXIONA собирает профессиональные знания и навыки в понятную структуру: компетенции, знания, навыки и материалы для развития.";

export async function generateMetadata(): Promise<Metadata> {
  const user = await getCurrentUser();
  const focus = await readFocus(user);
  if (!focus) {
    return {
      title: HOME_TITLE,
      description: HOME_DESCRIPTION,
      alternates: canonical("/"),
      ...socialMetadata({ title: HOME_TITLE, description: HOME_DESCRIPTION, path: "/" }),
    };
  }
  return {
    title: "Главная — AXIONA",
    description: "Персональная главная: выбранная профессия, самооценка и следующий шаг.",
    robots: { index: false, follow: false },
  };
}

/**
 * Корень сайта.
 *
 * Пока профессия не выбрана явно, показываем прежнюю главную — она же
 * доступна как «Об AXIONA» по адресу `/about`. После выбора отдаём
 * персональную главную только для активной профессии; данные не кэшируются
 * между пользователями.
 */
export default async function HomePage({
  searchParams,
}: {
  searchParams: Promise<{ welcome?: string }>;
}) {
  const { welcome } = await searchParams;
  const user = await getCurrentUser();
  const focus = await readFocus(user);
  if (!focus) return <LandingHome welcome={welcome} />;

  const data = await loadDashboard(user, focus);
  if (!data) return <LandingHome welcome={welcome} />;
  return <HomeDashboard data={data} />;
}
