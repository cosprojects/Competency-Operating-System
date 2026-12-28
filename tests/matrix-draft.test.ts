import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  draftPairKey,
  pickDraftFromHistory,
  upsertDraftInHistory,
  type MatrixDraft,
} from "../apps/web/src/lib/matrix-draft.ts";

function draft(
  professionSlug: string,
  gradeCode: string,
  savedAt: string,
  level = 2,
): MatrixDraft {
  return { professionSlug, gradeCode, levels: { a: level }, savedAt };
}

describe("история гостевых оценок", () => {
  it("сохраняет обе профессии при смене и обновляет свою пару", () => {
    const uxui = draft("uxui", "designer", "2026-12-26T10:00:00.000Z");
    const product = draft("product", "designer", "2026-12-26T11:00:00.000Z");
    let history = upsertDraftInHistory([], uxui);
    history = upsertDraftInHistory(history, product);
    assert.equal(history.length, 2);
    assert.equal(history[0]?.professionSlug, "product");

    const updated = draft("uxui", "designer", "2026-12-26T12:00:00.000Z", 3);
    history = upsertDraftInHistory(history, updated);
    assert.equal(history.length, 2);
    assert.equal(history[0]?.professionSlug, "uxui");
    assert.equal(history[0]?.levels.a, 3);
    assert.equal(history.filter((item) => draftPairKey(item.professionSlug, item.gradeCode) === "uxui|designer").length, 1);
  });

  it("не смешивает грейды одной профессии", () => {
    const designer = draft("uxui", "designer", "2026-12-26T10:00:00.000Z");
    const senior = draft("uxui", "senior", "2026-12-26T11:00:00.000Z");
    const history = upsertDraftInHistory(upsertDraftInHistory([], designer), senior);
    assert.equal(pickDraftFromHistory(history, "uxui", "designer")?.gradeCode, "designer");
    assert.equal(pickDraftFromHistory(history, "uxui")?.gradeCode, "senior");
  });

  it("не возвращает чужую профессию", () => {
    const history = [draft("uxui", "designer", "2026-12-26T10:00:00.000Z")];
    assert.equal(pickDraftFromHistory(history, "product"), null);
    assert.equal(pickDraftFromHistory(history, "uxui", "senior"), null);
  });

  it("ограничивает историю лимитом и оставляет свежие", () => {
    let history: MatrixDraft[] = [];
    for (let index = 0; index < 5; index += 1) {
      history = upsertDraftInHistory(
        history,
        draft("uxui", `g${index}`, `2026-12-26T0${index}:00:00.000Z`),
        3,
      );
    }
    assert.equal(history.length, 3);
    assert.deepEqual(
      history.map((item) => item.gradeCode),
      ["g4", "g3", "g2"],
    );
  });

  it("не падает на битой дате", () => {
    const broken = draft("uxui", "designer", "not-a-date");
    const history = upsertDraftInHistory([], broken);
    assert.equal(pickDraftFromHistory(history, "uxui")?.gradeCode, "designer");
  });
});
