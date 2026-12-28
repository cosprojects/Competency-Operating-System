import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";
import {
  buildHomeAssessmentAction,
  buildHomeDiscovery,
  buildHomeSchemaAction,
  pluralRequirements,
} from "../apps/web/src/lib/home-discovery.ts";
import { buildProfessionPreview, buildProfessionPreviewSummary } from "../apps/web/src/lib/onboarding.ts";
import type { ContentProfession, PublicContent } from "../apps/web/src/lib/content-types.ts";

const root = process.cwd();
const content = JSON.parse(
  readFileSync(path.join(root, "apps/web/src/content/generated/beta-1.json"), "utf8"),
) as PublicContent;

function competencyIds(profession: ContentProfession): string[] {
  return profession.sections.flatMap((section) =>
    section.competencies.map((competency) => competency.id),
  );
}

function gradeTitles(slug: string): Array<{ code: string; title: string; count: number }> {
  const file = JSON.parse(
    readFileSync(path.join(root, `apps/web/src/content/generated/matrix/grades/${slug}.json`), "utf8"),
  ) as {
    grades: Array<{ code: string; title: string; requirements: unknown[] }>;
  };
  return file.grades.map((grade) => ({
    code: grade.code,
    title: grade.title,
    count: grade.requirements.length,
  }));
}

describe("первый экран главной до самооценки", () => {
  it("UX/UI показывает подтверждённый пример доступности с рабочей прямой ссылкой", () => {
    const profession = content.professions.find((item) => item.slug === "uxui");
    assert.ok(profession);
    const preview = buildProfessionPreview(profession);
    const hero = buildHomeDiscovery(profession, preview.graph);
    assert.equal(hero.kind, "example");
    assert.equal(hero.title, "Как проверить доступность формы");
    assert.equal(hero.ctaLabel, "Открыть компетенцию");
    assert.equal(hero.href, "/professions/uxui/ui-accessibility");
    assert.equal(hero.competencyId, "ui-accessibility");
    assert.equal(hero.illustration, "form-focus");
    assert.ok(competencyIds(profession).includes("ui-accessibility"));
    assert.equal(hero.graph.nodes.length >= 2, true);
  });

  it("остальные 12 ролей получают реальный фрагмент схемы, а не случайную первую компетенцию", () => {
    const others = content.professions.filter((item) => item.slug !== "uxui");
    assert.equal(others.length, 12);
    for (const profession of others) {
      const preview = buildProfessionPreview(profession);
      const hero = buildHomeDiscovery(profession, preview.graph);
      assert.equal(hero.kind, "schema", profession.slug);
      assert.equal(hero.illustration, "schema", profession.slug);
      const rootNode = preview.graph.nodes[0];
      assert.ok(rootNode, `${profession.slug}: graph root`);
      assert.equal(hero.competencyId, rootNode.id, profession.slug);
      assert.equal(hero.href, `/professions/${profession.slug}/${rootNode.id}`, profession.slug);
      assert.equal(hero.ctaLabel, "Открыть компетенцию", profession.slug);
      assert.ok(hero.description.includes(rootNode.title), profession.slug);
      assert.ok(competencyIds(profession).includes(rootNode.id), profession.slug);
      assert.ok(preview.graph.edges.length > 0, `${profession.slug}: real edges`);
      assert.notEqual(
        hero.href,
        buildHomeSchemaAction(profession.slug).href,
        `${profession.slug}: переход к компетенции не дублирует строку схемы`,
      );
    }
  });

  it("короткое описание профессии для шапки приходит из DS-04.1", () => {
    for (const profession of content.professions) {
      const preview = buildProfessionPreview(profession);
      assert.equal(preview.previewDescription, buildProfessionPreviewSummary(profession));
      assert.ok(preview.previewDescription.length > 0, profession.slug);
    }
  });
});

describe("переходы к схеме и добровольной оценке", () => {
  it("без грейда «Оценить себя» ведёт к выбору грейда текущей профессии", () => {
    for (const profession of content.professions) {
      const action = buildHomeAssessmentAction(profession.slug, null);
      assert.equal(action.title, "Оценить себя", profession.slug);
      assert.equal(action.href, `/plan/grade?profession=${profession.slug}`, profession.slug);
      assert.equal(action.changeHref, null);
      assert.match(action.description, /Выбери грейд/);
    }
  });

  it("с грейдом показывает название, число требований, смену грейда и анкету", () => {
    for (const profession of content.professions) {
      for (const grade of gradeTitles(profession.slug)) {
        const action = buildHomeAssessmentAction(profession.slug, {
          code: grade.code,
          title: grade.title,
          requirementCount: grade.count,
        });
        assert.equal(action.title, "Начать самооценку", `${profession.slug}/${grade.code}`);
        assert.match(action.description, new RegExp(grade.title));
        assert.match(action.description, new RegExp(String(grade.count)));
        assert.equal(
          action.href,
          `/plan/assess?profession=${profession.slug}&grade=${grade.code}`,
          `${profession.slug}/${grade.code}`,
        );
        assert.equal(
          action.changeHref,
          `/plan/grade?profession=${profession.slug}&grade=${grade.code}`,
          `${profession.slug}/${grade.code}`,
        );
        assert.equal(action.changeLabel, "Сменить грейд");
      }
    }
  });

  it("склоняет «требование» для разных чисел", () => {
    assert.equal(pluralRequirements(1), "требование");
    assert.equal(pluralRequirements(2), "требования");
    assert.equal(pluralRequirements(5), "требований");
    assert.equal(pluralRequirements(11), "требований");
    assert.equal(pluralRequirements(21), "требование");
    assert.equal(pluralRequirements(22), "требования");
    assert.equal(pluralRequirements(25), "требований");
  });

  it("строка схемы ведёт на полную схему активной профессии", () => {
    for (const profession of content.professions) {
      const action = buildHomeSchemaAction(profession.slug);
      assert.equal(action.title, "Схема профессии");
      assert.equal(action.href, `/professions/${profession.slug}`);
    }
  });
});
