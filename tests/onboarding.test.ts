import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";
import {
  buildOnboardingAvailability,
  buildProfessionPreview,
  buildProfessionConfirmCopy,
  buildProfessionPreviewSummary,
  orderProfessionsForOnboarding,
  selectInitialProfessionSlug,
} from "../apps/web/src/lib/onboarding.ts";
import { compactSearchText, matchesSearchTokens } from "../apps/web/src/lib/search-index.ts";
import type { ContentProfession, PublicContent } from "../apps/web/src/lib/content-types.ts";

const root = process.cwd();
const content = JSON.parse(
  readFileSync(path.join(root, "apps/web/src/content/generated/beta-1.json"), "utf8"),
) as PublicContent;

function simpleProfession(
  slug: string,
  competencies: Array<{ id: string; title: string; prerequisites?: string[] }>,
): ContentProfession {
  return {
    id: slug,
    slug,
    title: slug,
    description: "Описание",
    coverage: { published: competencies.length, total: competencies.length, excluded: 0, percent: 100 },
    sections: [
      {
        id: "main",
        title: "Основное",
        competencies: competencies.map((competency, index) => ({
          id: competency.id,
          title: competency.title,
          definition: "Определение",
          tier: "core",
          order: index + 1,
          prerequisites: competency.prerequisites ?? [],
          knowledge: [],
          skills: [],
          sources: [],
        })),
      },
    ],
  };
}

describe("первый выбор профессии", () => {
  it("в контенте доступны все 13 профессий и у каждой есть подтверждённый фрагмент", () => {
    assert.equal(content.professions.length, 13);
    for (const profession of content.professions) {
      const preview = buildProfessionPreview(profession);
      assert.equal(preview.slug, profession.slug);
      assert.equal(preview.title, profession.title);
      assert.equal(preview.description, profession.description);
      assert.ok(preview.graph.nodes.length >= 2, `${profession.slug}: мало узлов`);
      assert.ok(preview.graph.edges.length > 0, `${profession.slug}: нет связей`);
      assert.ok(["fork", "chain", "pair"].includes(preview.graph.kind), profession.slug);

      const nodeIds = new Set(preview.graph.nodes.map((node) => node.id));
      const professionNodes = profession.sections.flatMap((section) => section.competencies);
      const byId = new Map(professionNodes.map((competency) => [competency.id, competency]));
      for (const edge of preview.graph.edges) {
        assert.ok(nodeIds.has(edge.from), `${profession.slug}: узел ${edge.from} не показан`);
        assert.ok(nodeIds.has(edge.to), `${profession.slug}: узел ${edge.to} не показан`);
        // Каждое ребро мини-схемы обязано быть реальным prerequisites профессии.
        assert.ok(
          byId.get(edge.to)?.prerequisites.includes(edge.from),
          `${profession.slug}: выдуманная связь ${edge.from} → ${edge.to}`,
        );
      }
      assert.equal(new Set(preview.graph.edges.map((edge) => `${edge.from}→${edge.to}`)).size, preview.graph.edges.length);
    }
  });

  it("UX/UI получает честную цепочку без выдуманной развилки", () => {
    const uxui = content.professions.find((profession) => profession.slug === "uxui");
    assert.ok(uxui);
    const preview = buildProfessionPreview(uxui);
    assert.equal(preview.graph.kind, "chain");
    assert.equal(preview.graph.nodes.length, 3);
    assert.equal(preview.graph.edges.length, 2);
    assert.match(preview.graph.accessibleLabel, /Фрагмент схемы профессии/);
    assert.match(preview.graph.accessibleLabel, /→/);
  });

  it("предпочитает развилку из двух подтверждённых дочерних связей", () => {
    const profession = simpleProfession("demo", [
      { id: "a", title: "Основа" },
      { id: "b", title: "Первое", prerequisites: ["a"] },
      { id: "c", title: "Второе", prerequisites: ["a"] },
      { id: "d", title: "Третье", prerequisites: ["a"] },
    ]);
    const graph = buildProfessionPreview(profession).graph;
    assert.equal(graph.kind, "fork");
    assert.deepEqual(graph.nodes.map((node) => node.id), ["a", "b", "c"]);
    assert.deepEqual(graph.edges, [
      { from: "a", to: "b" },
      { from: "a", to: "c" },
    ]);
  });

  it("без связей показывает реальные компетенции без стрелок", () => {
    const profession = simpleProfession("fallback", [
      { id: "a", title: "Основа" },
      { id: "b", title: "Практика" },
      { id: "c", title: "Проверка" },
      { id: "d", title: "Четвёртая" },
    ]);
    const graph = buildProfessionPreview(profession).graph;
    assert.equal(graph.kind, "list");
    assert.equal(graph.nodes.length, 3);
    assert.deepEqual(graph.edges, []);
    assert.equal(graph.label, "Компетенции профессии");
    assert.notEqual(graph.accessibleLabel, "Фрагмент схемы профессии");
    assert.ok(!graph.accessibleLabel.includes("→"));
  });

  it("пустая профессия не ломает предпросмотр", () => {
    const graph = buildProfessionPreview(simpleProfession("empty", [])).graph;
    assert.equal(graph.kind, "empty");
    assert.deepEqual(graph.nodes, []);
    assert.deepEqual(graph.edges, []);
    assert.equal(graph.label, "Компетенции профессии");
  });

  it("считает направления и профессии из контента", () => {
    const availability = buildOnboardingAvailability([
      { title: "Дизайн", professions: content.professions },
      { title: "Пустое", professions: [] },
      { title: "Дизайн", professions: [] },
    ]);
    assert.deepEqual(availability.directions, ["Дизайн"]);
    assert.equal(availability.professionCount, 13);
    assert.equal(
      availability.label,
      "Пока доступно только направление «Дизайн» · 13 профессий",
    );
    assert.equal(availability.compactLabel, "Пока только дизайн · 13 профессий");
  });

  it("корректно перечисляет несколько направлений", () => {
    const availability = buildOnboardingAvailability([
      { title: "Дизайн", direction: "Дизайн", professions: [1, 2] },
      { title: "Продукт", professions: [3] },
    ]);
    assert.equal(availability.professionCount, 3);
    assert.equal(
      availability.label,
      "Доступны направления «Дизайн», «Продукт» · 3 профессии",
    );
    assert.equal(availability.compactLabel, availability.label);
  });

  it("объединяет несколько сфер в одно направление продукта", () => {
    const availability = buildOnboardingAvailability([
      { title: "Дизайн", direction: "Дизайн", professions: [1, 2] },
      { title: "Исследования", direction: "Дизайн", professions: [3] },
    ]);
    assert.deepEqual(availability.directions, ["Дизайн"]);
    assert.equal(availability.professionCount, 3);
    assert.equal(availability.label, "Пока доступно только направление «Дизайн» · 3 профессии");
    assert.equal(availability.compactLabel, "Пока только дизайн · 3 профессии");
  });

  it("выбирает стартовую роль: query, затем фокус, затем UX/UI, затем первую", () => {
    const professions = [{ slug: "product" }, { slug: "uxui" }, { slug: "graphic" }];
    assert.equal(selectInitialProfessionSlug(professions, "graphic", "uxui"), "graphic");
    assert.equal(selectInitialProfessionSlug(professions, "missing", "product"), "product");
    assert.equal(selectInitialProfessionSlug(professions), "uxui");
    assert.equal(selectInitialProfessionSlug([{ slug: "product" }]), "product");
    assert.equal(selectInitialProfessionSlug([]), null);
  });

  it("сохраняет продуктовый порядок матрицы и не теряет новые роли", () => {
    const ordered = orderProfessionsForOnboarding(
      [{ slug: "new" }, { slug: "graphic" }, { slug: "uxui" }, { slug: "product" }],
      ["uxui", "product", "graphic"],
    );
    assert.deepEqual(
      ordered.map((profession) => profession.slug),
      ["uxui", "product", "graphic", "new"],
    );
  });

  it("коротко описывает все 13 профессий для первого выбора, не меняя канонический текст", () => {
    assert.equal(content.professions.length, 13);
    for (const profession of content.professions) {
      const preview = buildProfessionPreview(profession);
      const summary = preview.previewDescription;
      assert.equal(preview.description, profession.description, profession.slug);
      assert.equal(summary, buildProfessionPreviewSummary(profession));
      assert.notEqual(summary, profession.description, `${profession.slug}: нужен короткий текст`);
      assert.ok(summary.length > 40 && summary.length <= 130, `${profession.slug}: длина ${summary.length}`);
      assert.match(summary, /[.!?]$/u, `${profession.slug}: фраза должна быть закончена`);
      assert.ok(!summary.includes("…") && !summary.includes("..."), `${profession.slug}: без обрыва`);
      const sentences = summary.split(/(?<=[.!?])\s+/u).filter(Boolean);
      assert.ok(sentences.length >= 1 && sentences.length <= 2, `${profession.slug}: ${sentences.length} фраз`);
      for (const sentence of sentences) {
        assert.ok(sentence.length > 15, `${profession.slug}: слишком короткая фраза`);
      }
    }
  });

  it("поиск первого выбора идёт по полному описанию, а не по короткому предпросмотру", () => {
    const uxui = content.professions.find((profession) => profession.slug === "uxui");
    assert.ok(uxui);
    const preview = buildProfessionPreview(uxui);
    assert.ok(uxui.description.includes("включая"));
    assert.ok(!preview.previewDescription.includes("включая"));
    const searchText = compactSearchText(
      [uxui.title, uxui.titleEn ?? "", uxui.description].join(" "),
    );
    assert.equal(matchesSearchTokens(searchText, compactSearchText("включая")), true);
  });

  it("подпись подтверждения конкретна для каждой роли и доступна по названию профессии", () => {
    const labels = new Set<string>();
    for (const profession of content.professions) {
      const copy = buildProfessionConfirmCopy(profession);
      assert.match(copy.label, /^Выбрать \S/u, profession.slug);
      assert.ok(copy.label.split(/\s+/u).length <= 3, `${profession.slug}: ${copy.label}`);
      assert.ok(copy.label.length <= 26, `${profession.slug}: ${copy.label.length}`);
      assert.equal(copy.ariaLabel.startsWith(copy.label), true, profession.slug);
      assert.ok(copy.ariaLabel.includes(profession.title), profession.slug);
      assert.equal(labels.has(copy.label), false, `${profession.slug}: подпись не уникальна`);
      labels.add(copy.label);
    }
    const uxui = content.professions.find((profession) => profession.slug === "uxui");
    assert.ok(uxui);
    assert.deepEqual(buildProfessionConfirmCopy(uxui), {
      label: "Выбрать UX/UI",
      ariaLabel: "Выбрать UX/UI — UX/UI-дизайнер",
    });
  });
});
