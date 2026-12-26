import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { validateMarketSnapshot } from "../src/methodology/v1/market/validate.ts";
import type { MarketSnapshot } from "../src/methodology/v1/market/types.ts";

function snapshot(): MarketSnapshot {
  return {
    marketVersion: "1.0.0",
    snapshotId: "test",
    status: "demo",
    generatedAt: "2026-12-08T00:00:00.000Z",
    matrixContentVersion: "v1",
    period: { from: "2026-11-08", to: "2026-12-08", days: 30 },
    regions: {
      cis: {
        region: "cis",
        label: "СНГ",
        professions: {
          uxui: {
            professionId: "uxui",
            title: "UX/UI",
            family: "digital-product",
            vacancies: 25,
            analyzed: 25,
            mapped: 24,
            employers: 12,
            employersUnknown: 0,
            coverage: { segments: 10, mappedSegments: 8, ambiguousSegments: 1, unmappedSegments: 1 },
            competencies: [
              {
                competencyId: "ui-design-systems",
                title: "Дизайн-системы",
                mentions: 12,
                sample: 24,
                share: 0.5,
                level: "high",
                confidence: "high",
                evidence: [{ text: "Дизайн-системы и токены", sourceId: "habr", url: "https://example.com/1" }],
              },
            ],
            outside: [],
            warnings: [],
          },
        },
      },
    },
    sources: [{ sourceId: "habr", status: "ok", fetched: 25, accepted: 24, legalReview: "pending" }],
    coverage: { segments: 10, mappedSegments: 8, ambiguousSegments: 1, unmappedSegments: 1 },
    warnings: ["демо-данные"],
  };
}

const context = {
  file: "test",
  pool: new Set(["ui-design-systems"]),
  matrixIds: new Set(["ui-design-systems"]),
  currentMatrixContentVersion: "v1",
};

describe("market snapshot validation", () => {
  it("принимает корректный демо-снимок", () => {
    assert.deepEqual(validateMarketSnapshot(snapshot(), context).errors, []);
  });

  it("ловит неизвестную компетенцию и неверную долю", () => {
    const broken = snapshot();
    broken.regions.cis!.professions.uxui!.competencies[0]!.competencyId = "unknown";
    broken.regions.cis!.professions.uxui!.competencies[0]!.share = 0.9;
    const errors = validateMarketSnapshot(broken, context).errors;
    assert.ok(errors.some((error) => error.includes("неизвестная компетенция")));
    assert.ok(errors.some((error) => error.includes("share")));
  });

  it("ловит длинную цитату и PII", () => {
    const broken = snapshot();
    broken.regions.cis!.professions.uxui!.competencies[0]!.evidence = [
      { text: `${"а".repeat(170)} hr@example.com`, sourceId: "habr", url: "https://example.com/1" },
    ];
    const errors = validateMarketSnapshot(broken, context).errors;
    assert.ok(errors.some((error) => error.includes("длиннее 160")));
    assert.ok(errors.some((error) => error.includes("PII")));
  });

  it("не публикует ready с pending-источником", () => {
    const ready = snapshot();
    ready.status = "ready";
    ready.warnings = [];
    const errors = validateMarketSnapshot(ready, context).errors;
    assert.ok(errors.some((error) => error.includes("без legal approval")));
  });
});
