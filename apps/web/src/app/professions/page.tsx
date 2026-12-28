import type { Metadata } from "next";
import type { SearchGroup } from "@/components/ProfessionSearch";
import { ProfessionSearch } from "@/components/ProfessionSearch";
import { getCurrentUser } from "@/lib/auth";
import { readFocus } from "@/lib/focus-server";
import { competencySearchText, getProfessionGroups, getProfessions, pluralWord, professionSphere } from "@/lib/content";
import { compactSearchText } from "@/lib/search-index";
import { sphereBadgeStyle } from "@/lib/spheres";
import { getDb } from "@/lib/db";
import { canonical, socialMetadata } from "@/lib/site";
import { professionsListJsonLd } from "@/lib/structured-data";
import { JsonLd } from "@/components/JsonLd";

const TITLE = "Направления — AXIONA";
const DESCRIPTION =
  "Выбор профессии дизайнера: поиск по названию профессии и навыкам, которые её составляют.";

export const metadata: Metadata = {
  title: TITLE,
  description: DESCRIPTION,
  alternates: canonical("/professions"),
  ...socialMetadata({ title: TITLE, description: DESCRIPTION, path: "/professions" }),
};

export default async function ProfessionsPage() {
  const user = await getCurrentUser();
  const focus = await readFocus(user);
  let savedSlugs: string[] = [];
  if (user) {
    const favorites = await getDb().favorite.findMany({
      where: { userId: user.id, targetType: "PROFESSION" },
    });
    savedSlugs = favorites.map((favorite) => favorite.targetId);
  }
  const groups: SearchGroup[] = getProfessionGroups().map((group) => ({
    id: group.id,
    title: group.title,
    professions: group.professions.map((profession) => {
      const sphere = professionSphere(profession);
      return {
      slug: profession.slug,
      title: profession.title,
      description: profession.description,
      sphereTitle: sphere.title,
      sphereStyle: sphereBadgeStyle(sphere.color),
      countText: `${profession.coverage.published} из ${profession.coverage.total} ${pluralWord(
        profession.coverage.total,
        ["компетенции", "компетенций", "компетенций"],
      )}`,
      percent: profession.coverage.percent,
      searchText: compactSearchText(
        [
          profession.title,
          profession.titleEn ?? "",
          profession.description,
          ...profession.sections.flatMap((section) => [
            section.title,
            ...section.competencies.map((competency) => competencySearchText(competency)),
          ]),
        ].join(" "),
      ),
      };
    }),
  }));

  return (
    <>
      <JsonLd data={professionsListJsonLd(getProfessions())} />
      <ProfessionSearch
        groups={groups}
        viewer={user ? { email: user.email } : null}
        savedSlugs={savedSlugs}
        currentSlug={focus?.professionSlug}
      />
    </>
  );
}
