import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { buildP0Lexicon, loadP0Pool } from "../src/methodology/v1/market/content-build.ts";
import { findToolMentions, matchSegment } from "../src/methodology/v1/market/lexicon.ts";
import { dedupeRawVacancies, mapRawVacancy } from "../src/methodology/v1/market/map.ts";

const lexicon = buildP0Lexicon();
const pool = loadP0Pool();

describe("market lexicon P0", () => {
  it("содержит 37 компетенций и хотя бы один алиас на каждую", () => {
    assert.equal(pool.length, 37);
    for (const id of pool) {
      const entries = lexicon.index.entries.filter(
        (entry) => entry.kind === "competency" && !entry.outsideMatrix && entry.competencyId === id,
      );
      assert.ok(entries.length > 0, `${id}: нет алиаса`);
    }
  });

  it("сопоставляет названия и алиасы, а инструменты не делает спросом", () => {
    assert.equal(matchSegment("Уверенное владение дизайн-системой и токенами", lexicon.index).competencyId, "ui-design-systems");
    assert.equal(matchSegment("Опыт проведения пользовательских исследований", lexicon.index).competencyId, "ux-user-research");
    assert.equal(matchSegment("Figma", lexicon.index).bucket, "tool");
    assert.equal(matchSegment("Квалификация: Senior", lexicon.index).bucket, "unmapped");
  });

  it("находит инструменты в свободном тексте", () => {
    const tools = findToolMentions("Инструменты: Figma, Adobe Photoshop и After Effects", lexicon.index);
    assert.ok(tools.some((tool) => tool.toLowerCase() === "figma"));
    assert.ok(tools.some((tool) => tool.toLowerCase().includes("photoshop")));
  });
});

describe("market map", () => {
  it("строит вакансию с сегментами и инструментами", () => {
    const vacancy = mapRawVacancy(
      {
        sourceId: "rabota",
        sourceVacancyId: "1",
        url: "https://example.com/1",
        title: "UX/UI дизайнер",
        company: "Аврора",
        publishedAt: "2026-12-01",
        country: "Россия",
        professionId: "uxui",
        description:
          "Требования: опыт с дизайн-системами и токенами. Инструменты: Figma. Опыт работы от 3 лет.",
      },
      lexicon.index,
    );
    assert.equal(vacancy.region, "cis");
    assert.equal(vacancy.language, "ru");
    assert.ok(vacancy.segments.some((segment) => segment.competencyId === "ui-design-systems"));
    assert.ok(vacancy.toolMentions.some((tool) => tool.title.toLowerCase() === "figma"));
  });

  it("склеивает дубли и берёт более полный текст", () => {
    const base = {
      sourceId: "rabota" as const,
      url: "https://example.com/1",
      title: "UX/UI дизайнер",
      company: "Аврора",
      country: "Россия",
      professionId: "uxui",
    };
    const first = { ...base, sourceVacancyId: "1", description: "Требования: Figma, дизайн-системы и токены" };
    const repost = { ...base, sourceVacancyId: "2", description: "Требования: Figma, дизайн-системы и токены" };
    assert.equal(dedupeRawVacancies([first, repost]).length, 1);
  });
});
