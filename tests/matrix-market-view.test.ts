import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  buildMarketBlock,
  buildMarketLookup,
  isStaleForMatrix,
  marketUsable,
  orderDemand,
  shouldShowMarketBlock,
} from "../src/methodology/v1/market/logic.ts";
import type { MarketSnapshot } from "../src/methodology/v1/market/types.ts";

const snapshot: MarketSnapshot = {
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
          title: "UX/UI-дизайнер",
          family: "digital-product",
          vacancies: 30,
          analyzed: 28,
          mapped: 24,
          employers: 12,
          employersUnknown: 0,
          coverage: { segments: 100, mappedSegments: 80, ambiguousSegments: 5, unmappedSegments: 15 },
          competencies: [
            {
              competencyId: "ui-design-systems",
              title: "Дизайн-системы и токены",
              mentions: 12,
              sample: 24,
              share: 0.5,
              level: "high",
              confidence: "high",
              evidence: [],
            },
            {
              competencyId: "ux-user-research",
              title: "Пользовательские исследования",
              mentions: 6,
              sample: 24,
              share: 0.25,
              level: "medium",
              confidence: "medium",
              evidence: [],
            },
          ],
          outside: [],
          warnings: [],
        },
      },
    },
  },
  sources: [],
  coverage: { segments: 100, mappedSegments: 80, ambiguousSegments: 5, unmappedSegments: 15 },
  warnings: ["демо-данные"],
};

describe("market view for matrix", () => {
  it("сортирует спрос по доле и упоминаниям", () => {
    const ordered = orderDemand([
      { competencyId: "a", title: "A", mentions: 1, sample: 24, share: 0.1, level: "low", confidence: "high" },
      { competencyId: "b", title: "B", mentions: 12, sample: 24, share: 0.5, level: "high", confidence: "high" },
    ]);
    assert.deepEqual(ordered.map((item) => item.competencyId), ["b", "a"]);
  });

  it("показывает блок для профессии с достаточной выборкой", () => {
    assert.equal(shouldShowMarketBlock({ snapshot, professionId: "uxui", matrixContentVersion: "v1" }), true);
    const block = buildMarketBlock(snapshot, "uxui", { top: 5 });
    assert.equal(block?.items.length, 2);
    assert.equal(block?.sample, 24);
    assert.equal(block?.regionLabel, "СНГ");
    assert.equal(buildMarketBlock(snapshot, "product"), null);
  });

  it("не показывает рынок при малой выборке и устаревшей версии", () => {
    const small: MarketSnapshot = {
      ...snapshot,
      regions: {
        cis: {
          ...snapshot.regions.cis!,
          professions: {
            uxui: { ...snapshot.regions.cis!.professions.uxui!, mapped: 10 },
          },
        },
      },
    };
    assert.equal(shouldShowMarketBlock({ snapshot: small, professionId: "uxui", matrixContentVersion: "v1" }), false);
    assert.equal(marketUsable({ snapshot, matrixContentVersion: "v2", professionId: "uxui" }), false);
    assert.equal(isStaleForMatrix(snapshot, "v2"), true);
    assert.equal(isStaleForMatrix({ ...snapshot, status: "empty" }, "v2"), false);
  });

  it("отдаёт lookup для инлайн-подсказок только при актуальной версии", () => {
    const lookup = buildMarketLookup(snapshot, "uxui");
    assert.equal(lookup?.["ui-design-systems"]?.share, 0.5);
    assert.equal(buildMarketLookup(snapshot, "product"), null);
  });
});
