import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { buildMarketSnapshot, demandLevelFor } from "../src/methodology/v1/market/aggregate.ts";
import type { MarketVacancy, RequirementSegment } from "../src/methodology/v1/market/types.ts";

function segment(competencyId: string, bucket: RequirementSegment["bucket"] = "matrix"): RequirementSegment {
  return {
    text: `Требование ${competencyId}`,
    place: "test",
    bucket,
    ...(bucket === "matrix" ? { competencyId, confidence: "high" as const, matchedPhrase: competencyId } : {}),
  };
}

function vacancy(index: number, professionId: string, segments: RequirementSegment[]): MarketVacancy {
  return {
    id: `${professionId}:${index}`,
    sourceId: index % 2 === 0 ? "rabota" : "habr",
    sourceVacancyId: String(index),
    url: `https://example.com/${index}`,
    title: `Вакансия ${index}`,
    company: `Компания ${index % 12}`,
    publishedAt: "2026-12-01",
    country: "Россия",
    region: "cis",
    language: "ru",
    professionId,
    descriptionCompleteness: "full",
    segments,
    toolMentions: index % 5 === 0 ? [{ title: "Figma", matchedPhrase: "Figma", sourceId: "rabota", url: "https://example.com" }] : [],
  };
}

const input = {
  professions: [{ id: "uxui", title: "UX/UI-дизайнер", family: "digital-product" }],
  region: "cis" as const,
  regionLabel: "СНГ",
  period: { from: "2026-11-08", to: "2026-12-08", days: 30 },
  snapshotId: "test",
  generatedAt: "2026-12-08T00:00:00.000Z",
  status: "demo" as const,
  matrixContentVersion: "v1",
  sources: [{ sourceId: "rabota" as const, status: "ok" as const, fetched: 10, accepted: 10, legalReview: "approved" as const }],
  titles: { "ui-design-systems": "Дизайн-системы", "ux-user-research": "Исследования" },
};

describe("market aggregate", () => {
  it("считает долю по разобранным вакансиям и не считает инструменты спросом", () => {
    const vacancies = Array.from({ length: 25 }, (_, index) =>
      vacancy(index, "uxui", [
        ...(index < 10 ? [segment("ui-design-systems")] : []),
        ...(index < 4 ? [segment("ux-user-research")] : []),
        segment("ui-components"),
        segment("ui-figma", "outside_matrix"),
        segment("Figma", "tool"),
      ]),
    );
    const snapshot = buildMarketSnapshot({ ...input, vacancies });
    const profession = snapshot.regions.cis?.professions.uxui;
    assert.ok(profession);
    assert.equal(profession.mapped, 25);
    assert.equal(profession.employers, 12);
    const design = profession.competencies.find((item) => item.competencyId === "ui-design-systems");
    assert.equal(design?.mentions, 10);
    assert.equal(design?.share, 0.4);
    assert.equal(design?.level, "medium");
    assert.equal(demandLevelFor(0.5), "high");
    assert.equal(demandLevelFor(0.24), "low");
    assert.equal(demandLevelFor(null), "unknown");
    assert.ok(!profession.competencies.some((item) => item.competencyId.startsWith("tool:")));
    assert.ok(profession.outside.some((item) => item.kind === "tool" && item.title === "Figma"));
  });

  it("не показывает долю при малой выборке", () => {
    const vacancies = Array.from({ length: 5 }, (_, index) => vacancy(index, "uxui", [segment("ui-design-systems")]));
    const snapshot = buildMarketSnapshot({ ...input, vacancies });
    const profession = snapshot.regions.cis?.professions.uxui;
    assert.equal(profession?.mapped, 5);
    assert.equal(profession?.competencies[0]?.share, null);
    assert.ok(profession?.warnings.some((warning) => warning.includes("мало данных")));
  });

  it("считает покрытие сегментов", () => {
    const vacancies = [
      vacancy(0, "uxui", [segment("ui-design-systems"), segment("unmapped", "unmapped")]),
      vacancy(1, "uxui", [segment("ambiguous", "ambiguous"), segment("Figma", "tool")]),
    ];
    const snapshot = buildMarketSnapshot({ ...input, vacancies });
    assert.deepEqual(snapshot.coverage, {
      segments: 4,
      mappedSegments: 1,
      ambiguousSegments: 1,
      unmappedSegments: 2,
    });
  });
});

it("keeps both boundaries and excludes old, future and undated records", () => {
  const vacancies = ["2026-11-07", "2026-11-08", "2026-12-08", "2026-12-09", ""].map((publishedAt, i) =>
    ({ ...vacancy(i, "uxui", [segment("ux-user-flows")]), publishedAt }));
  const result = buildMarketSnapshot({ ...input, vacancies }).regions.cis!.professions.uxui!;
  assert.equal(result.vacancies, 2);
  assert.equal(result.mapped, 2);
  assert.ok(result.warnings.some(w => w.includes("Без даты")));
});
