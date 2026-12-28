import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  draftPairKey,
  isMatrixDraftCompatible,
  MATRIX_DRAFT_KEY,
  pickDraftFromHistory,
  readMatrixDraftFor,
  upsertDraftInHistory,
  writeMatrixDraft,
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

describe("совместимость гостевой матрицы с версией требований", () => {
  it("совместима только запись с известной и точно совпадающей версией", () => {
    const current: MatrixDraft = {
      professionSlug: "uxui",
      gradeCode: "designer",
      levels: { a: 4 },
      savedAt: "2026-12-28T10:00:00.000Z",
      contentVersion: "v2",
    };
    assert.equal(isMatrixDraftCompatible(current, "v2"), true);
    assert.equal(isMatrixDraftCompatible({ ...current, contentVersion: "v1" }, "v2"), false);
    assert.equal(isMatrixDraftCompatible({ ...current, contentVersion: undefined }, "v2"), false);
    assert.equal(isMatrixDraftCompatible({ ...current, contentVersion: "" }, "v2"), false);
    assert.equal(isMatrixDraftCompatible(null, "v2"), false);
  });

  it("старая запись из localStorage без contentVersion не становится актуальной", () => {
    const legacy = {
      professionSlug: "uxui",
      gradeCode: "designer",
      levels: { a: 4 },
      savedAt: "2026-12-28T10:00:00.000Z",
    };
    const map = new Map<string, string>([[MATRIX_DRAFT_KEY, JSON.stringify(legacy)]]);
    Object.defineProperty(globalThis, "window", {
      configurable: true,
      value: {
        localStorage: {
          setItem: (key: string, value: string) => map.set(key, value),
          getItem: (key: string) => map.get(key) ?? null,
          removeItem: (key: string) => void map.delete(key),
        },
      },
    });
    try {
      const read = readMatrixDraftFor("uxui", "designer");
      assert.equal(read?.levels.a, 4);
      assert.equal(read?.contentVersion, undefined);
      assert.equal(isMatrixDraftCompatible(read, "v2"), false);
    } finally {
      Reflect.deleteProperty(globalThis, "window");
    }
  });

  it("новая версия сохраняет прошлый снимок, но не делает его совместимым", () => {
    const map = new Map<string, string>();
    Object.defineProperty(globalThis, "window", {
      configurable: true,
      value: {
        localStorage: {
          setItem: (key: string, value: string) => map.set(key, value),
          getItem: (key: string) => map.get(key) ?? null,
          removeItem: (key: string) => void map.delete(key),
        },
      },
    });
    try {
      writeMatrixDraft({
        professionSlug: "uxui",
        gradeCode: "designer",
        contentVersion: "v1",
        levels: { a: 1, b: 2 },
        savedAt: "2026-12-20T10:00:00.000Z",
      });
      writeMatrixDraft({
        professionSlug: "uxui",
        gradeCode: "designer",
        contentVersion: "v2",
        levels: { a: 4, b: 4 },
        savedAt: "2026-12-28T10:00:00.000Z",
      });
      const latest = readMatrixDraftFor("uxui", "designer");
      assert.equal(latest?.contentVersion, "v2");
      assert.deepEqual(latest?.levels, { a: 4, b: 4 });
      assert.equal(latest?.previous?.contentVersion, "v1");
      assert.deepEqual(latest?.previous?.levels, { a: 1, b: 2 });
      assert.equal(isMatrixDraftCompatible(latest, "v2"), true);
      assert.equal(isMatrixDraftCompatible(latest?.previous, "v2"), false);
    } finally {
      Reflect.deleteProperty(globalThis, "window");
    }
  });
});
