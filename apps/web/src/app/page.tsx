import type { Metadata } from "next";
import { HomeDashboard } from "@/components/home/HomeDashboard";
import { WelcomeHome } from "@/components/home/WelcomeHome";
import { getCurrentUser } from "@/lib/auth";
import { readFocus } from "@/lib/focus-server";
import { loadDashboard } from "@/lib/home-server";
import { canonical, socialMetadata } from "@/lib/site";

export const dynamic = "force-dynamic";

const HOME_TITLE = "AXIONA — выбери профессию и узнай, какие навыки нужны";
const HOME_DESCRIPTION =
  "Первый шаг в AXIONA: посмотри, какие навыки нужны в профессии, оцени свой уровень и реши, что изучать дальше.";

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
 * Пока профессия не выбрана явно, показываем короткое приветствие и один
 * переход к выбору. Подробный рассказ о продукте остался на `/about`,
 * персональная главная — только для активной профессии.
 */
export default async function HomePage({
  searchParams,
}: {
  searchParams: Promise<{ welcome?: string }>;
}) {
  const { welcome } = await searchParams;
  const user = await getCurrentUser();
  const focus = await readFocus(user);
  if (!focus) return <WelcomeHome userEmail={user?.email ?? null} welcome={welcome} />;

  const data = await loadDashboard(user, focus);
  if (!data) return <WelcomeHome userEmail={user?.email ?? null} welcome={welcome} />;
  return <HomeDashboard data={data} />;
}
