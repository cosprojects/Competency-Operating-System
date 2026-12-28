import { assessmentHref } from "./assessment-links.ts";
import type { PreviewGraph } from "./onboarding";

/**
 * Первый экран персональной главной до самооценки.
 *
 * Модуль чистый: собирает подтверждённый пример или реальный фрагмент схемы
 * из опубликованного контента, а также переходы к схеме и добровольной
 * оценке. Ничего не придумывает: для UX/UI проверяет наличие реальной
 * компетенции по доступности, навыка клавиатурной проверки и материала,
 * для остальных ролей использует мини-граф из связей `prerequisites`.
 */

export interface DiscoveryCompetency {
  id: string;
  title: string;
  skills?: ReadonlyArray<{ id: string; title: string }>;
  sources?: ReadonlyArray<{ id?: string; title: string }>;
}

export interface DiscoveryProfession {
  slug: string;
  sections: ReadonlyArray<{
    competencies: ReadonlyArray<DiscoveryCompetency>;
  }>;
}

export interface HomeDiscoveryHero {
  kind: "example" | "schema";
  eyebrow: string;
  title: string;
  description: string;
  ctaLabel: string;
  href: string;
  competencyId?: string;
  illustration: "form-focus" | "schema";
  graph: PreviewGraph;
}

export interface HomeSchemaAction {
  title: string;
  description: string;
  href: string;
}

export interface HomeAssessmentAction {
  title: string;
  description: string;
  href: string;
  changeHref: string | null;
  changeLabel: string | null;
}

function allCompetencies(profession: DiscoveryProfession): DiscoveryCompetency[] {
  return profession.sections.flatMap((section) => section.competencies);
}

export function pluralRequirements(count: number): string {
  const mod10 = count % 10;
  const mod100 = count % 100;
  if (mod10 === 1 && mod100 !== 11) return "требование";
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 10 || mod100 >= 20)) return "требования";
  return "требований";
}

/**
 * Собирает содержимое основного блока. UX/UI получает подтверждённый пример
 * по доступности формы, только если в текущем пакете есть сама компетенция,
 * навык проверки клавиатурой и материал по клавиатуре/фокусу/контрасту.
 * Иначе — реальный фрагмент схемы; произвольная первая компетенция не берётся.
 */
export function buildHomeDiscovery(
  profession: DiscoveryProfession,
  graph: PreviewGraph,
): HomeDiscoveryHero {
  if (profession.slug === "uxui") {
    const accessibility = allCompetencies(profession).find(
      (competency) => competency.id === "ui-accessibility",
    );
    const keyboardSkill = accessibility?.skills?.some((skill) =>
      /клавиатур/i.test(skill.title),
    );
    const focusMaterial = accessibility?.sources?.some((source) =>
      /клавиатур|фокус|контраст|wcag/i.test(source.title),
    );
    if (accessibility && keyboardSkill && focusMaterial) {
      return {
        kind: "example",
        eyebrow: "Доступность / Пример задачи",
        title: "Как проверить доступность формы",
        description: "Проверь форму регистрации клавишей Tab и найди, где пропадает выделение.",
        ctaLabel: "Открыть компетенцию",
        href: `/professions/${profession.slug}/${accessibility.id}`,
        competencyId: accessibility.id,
        illustration: "form-focus",
        graph,
      };
    }
  }

  const root = graph.kind !== "list" && graph.kind !== "empty" ? graph.nodes[0] : undefined;
  if (root) {
    return {
      kind: "schema",
      eyebrow: "Схема профессии / Фрагмент",
      title: "Как связаны компетенции",
      description: `Открой «${root.title}» — с неё начинается фрагмент схемы профессии.`,
      ctaLabel: "Открыть компетенцию",
      href: `/professions/${profession.slug}/${root.id}`,
      competencyId: root.id,
      illustration: "schema",
      graph,
    };
  }

  return {
    kind: "schema",
    eyebrow: "Схема профессии",
    title: "Схема профессии",
    description: "Посмотри компетенции профессии и связи между ними.",
    ctaLabel: "Открыть схему",
    href: `/professions/${profession.slug}`,
    illustration: "schema",
    graph,
  };
}

export function buildHomeSchemaAction(professionSlug: string): HomeSchemaAction {
  return {
    title: "Схема профессии",
    description: "Компетенции профессии и связи между ними.",
    href: `/professions/${professionSlug}`,
  };
}

/**
 * Добровольная самооценка. Без грейда ведём к выбору грейда текущей
 * профессии; с грейдом — сразу в анкету этой пары, с фактическим названием
 * грейда, числом требований и отдельной ссылкой на смену грейда.
 */
export function buildHomeAssessmentAction(
  professionSlug: string,
  grade: { code: string; title: string; requirementCount: number } | null,
): HomeAssessmentAction {
  const gradeHref = `/plan/grade?profession=${encodeURIComponent(professionSlug)}`;
  if (!grade) {
    return {
      title: "Оценить себя",
      description: "Выбери грейд и сравни свои навыки с требованиями в матрице.",
      href: gradeHref,
      changeHref: null,
      changeLabel: null,
    };
  }
  return {
    title: "Начать самооценку",
    description: `Грейд «${grade.title}» · ${grade.requirementCount} ${pluralRequirements(grade.requirementCount)}`,
    href: assessmentHref(professionSlug, grade.code),
    changeHref: `${gradeHref}&grade=${encodeURIComponent(grade.code)}`,
    changeLabel: "Сменить грейд",
  };
}
