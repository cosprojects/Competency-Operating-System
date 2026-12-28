import type { Metadata } from "next";
import { OnboardingHeader } from "@/components/onboarding/OnboardingHeader";
import {
  ProfessionPicker,
  type PickerProfession,
} from "@/components/onboarding/ProfessionPicker";
import { getCurrentUser } from "@/lib/auth";
import { getProfessionGroups, getProfessions } from "@/lib/content";
import { readFocus } from "@/lib/focus-server";
import {
  buildOnboardingAvailability,
  buildProfessionPreview,
  orderProfessionsForOnboarding,
  selectInitialProfessionSlug,
} from "@/lib/onboarding";
import { listMatrixProfessions } from "@/lib/matrix";
import { compactSearchText } from "@/lib/search-index";
import { NOINDEX_FOLLOW } from "@/lib/seo";
import styles from "./ChooseProfession.module.css";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  ...NOINDEX_FOLLOW,
  title: "Выбор профессии — AXIONA",
  description:
    "Посмотри описание профессии, фрагмент схемы и выбери роль. Активная профессия задаёт персональную главную.",
};

export default async function ChooseProfessionPage({
  searchParams,
}: {
  searchParams: Promise<{ profession?: string | string[] }>;
}) {
  const { profession } = await searchParams;
  const requested = Array.isArray(profession) ? profession[0] : profession;
  const user = await getCurrentUser();
  const focus = await readFocus(user);
  const professions = orderProfessionsForOnboarding(
    getProfessions(),
    listMatrixProfessions().map((profession) => profession.slug),
  );
  const availability = buildOnboardingAvailability(getProfessionGroups());
  const initialSlug = selectInitialProfessionSlug(
    professions,
    requested,
    focus?.professionSlug,
  );

  const items: PickerProfession[] = professions.map((item) => ({
    ...buildProfessionPreview(item),
    // На первом выборе ищем по профессии и её короткому описанию. Глубокий
    // поиск по навыкам остался в полном каталоге /professions.
    searchText: compactSearchText([item.title, item.titleEn ?? "", item.description].join(" ")),
  }));

  return (
    <div className={styles.page} data-onboarding-page>
      <OnboardingHeader user={user ? { email: user.email } : null} />
      <ProfessionPicker
        professions={items}
        availabilityLabel={availability.label}
        availabilityCompactLabel={availability.compactLabel}
        initialSlug={initialSlug}
      />
    </div>
  );
}
