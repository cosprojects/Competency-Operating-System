import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  draftPairKey,
  isMatrixDraftCompatible,
  MATRIX_DRAFT_KEY,
  MATRIX_HISTORY_KEY,
  pickDraftFromHistory,
  readMatrixDraft,
  readMatrixDraftFor,
  resolveGuestMatrixDraft,
  upsertDraftInHistory,
  writeMatrixDraft,
  type MatrixDraft,
} from "../apps/web/src/lib/matrix-draft.ts";
import { restoreAssessmentLevels } from "../apps/web/src/lib/assessment.ts";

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

function withStorage(initial: Record<string, string> = {}) {
  const map = new Map(Object.entries(initial));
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
  return map;
}

function clearStorage(): void {
  Reflect.deleteProperty(globalThis, "window");
}

describe("гостевая переоценка по точной паре профессия + грейд", () => {
  it("восстанавливает первую профессию, когда последняя запись — другая профессия", () => {
    withStorage();
    try {
      writeMatrixDraft({
        professionSlug: "uxui",
        gradeCode: "designer",
        contentVersion: "v2",
        levels: { a: 2, b: 2 },
        savedAt: "2026-12-28T10:00:00.000Z",
      });
      writeMatrixDraft({
        professionSlug: "product",
        gradeCode: "designer",
        contentVersion: "v2",
        levels: { a: 3, b: 3 },
        savedAt: "2026-12-28T11:00:00.000Z",
      });
      assert.equal(readMatrixDraft()?.professionSlug, "product");
      const historyBefore = window.localStorage.getItem(MATRIX_HISTORY_KEY);

      const uxui = resolveGuestMatrixDraft("uxui", "designer", "v2");
      assert.equal(uxui.stale, false);
      assert.deepEqual(uxui.draft?.levels, { a: 2, b: 2 });
      const product = resolveGuestMatrixDraft("product", "designer", "v2");
      assert.deepEqual(product.draft?.levels, { a: 3, b: 3 });
      assert.equal(window.localStorage.getItem(MATRIX_HISTORY_KEY), historyBefore);

      writeMatrixDraft({
        professionSlug: "uxui",
        gradeCode: "designer",
        contentVersion: "v2",
        levels: { a: 0, b: 4 },
        savedAt: "2026-12-28T12:00:00.000Z",
      });
      const saved = JSON.parse(window.localStorage.getItem(MATRIX_HISTORY_KEY) ?? "[]") as MatrixDraft[];
      assert.equal(saved.length, 2);
      assert.deepEqual(
        saved.find((item) => item.professionSlug === "product")?.levels,
        { a: 3, b: 3 },
      );
      assert.deepEqual(
        saved.find((item) => item.professionSlug === "uxui")?.levels,
        { a: 0, b: 4 },
      );
      assert.deepEqual(
        resolveGuestMatrixDraft("uxui", "designer", "v2").draft?.previous?.levels,
        { a: 2, b: 2 },
      );
    } finally {
      clearStorage();
    }
  });

  it("различает грейды одной профессии", () => {
    withStorage();
    try {
      writeMatrixDraft({
        professionSlug: "uxui",
        gradeCode: "designer",
        contentVersion: "v2",
        levels: { a: 2 },
        savedAt: "2026-12-28T10:00:00.000Z",
      });
      writeMatrixDraft({
        professionSlug: "uxui",
        gradeCode: "senior",
        contentVersion: "v2",
        levels: { a: 4 },
        savedAt: "2026-12-28T11:00:00.000Z",
      });
      assert.equal(resolveGuestMatrixDraft("uxui", "designer", "v2").draft?.levels.a, 2);
      assert.equal(resolveGuestMatrixDraft("uxui", "senior", "v2").draft?.levels.a, 4);
      assert.deepEqual(resolveGuestMatrixDraft("uxui", "lead", "v2"), {
        draft: null,
        stale: false,
      });
    } finally {
      clearStorage();
    }
  });

  it("не подставляет отсутствующую пару", () => {
    withStorage();
    try {
      writeMatrixDraft({
        professionSlug: "product",
        gradeCode: "designer",
        contentVersion: "v2",
        levels: { a: 3 },
        savedAt: "2026-12-28T11:00:00.000Z",
      });
      assert.equal(readMatrixDraftFor("uxui", "designer"), null);
      assert.deepEqual(resolveGuestMatrixDraft("uxui", "designer", "v2"), {
        draft: null,
        stale: false,
      });
    } finally {
      clearStorage();
    }
  });

  it("не переносит устаревшую версию и показывает предупреждение", () => {
    withStorage();
    try {
      writeMatrixDraft({
        professionSlug: "uxui",
        gradeCode: "designer",
        contentVersion: "v1",
        levels: { a: 4 },
        savedAt: "2026-12-28T10:00:00.000Z",
      });
      const resolved = resolveGuestMatrixDraft("uxui", "designer", "v2");
      const restored = restoreAssessmentLevels(["a"], null, resolved.draft?.levels ?? {});
      assert.deepEqual(resolved, { draft: null, stale: true });
      assert.deepEqual(restored, { a: undefined });
    } finally {
      clearStorage();
    }
  });

  it("не переносит запись без версии и показывает предупреждение", () => {
    const legacy = JSON.stringify({
      professionSlug: "uxui",
      gradeCode: "designer",
      levels: { a: 4 },
      savedAt: "2026-12-28T10:00:00.000Z",
    });
    withStorage({ [MATRIX_DRAFT_KEY]: legacy });
    try {
      assert.deepEqual(resolveGuestMatrixDraft("uxui", "designer", "v2"), {
        draft: null,
        stale: true,
      });
    } finally {
      clearStorage();
    }
  });

  it("выбирает более новый черновик пары, даже если старый остался последним ключом", () => {
    const oldDraft = {
      professionSlug: "uxui",
      gradeCode: "designer",
      contentVersion: "v2",
      levels: { a: 1 },
      savedAt: "2026-12-28T10:00:00.000Z",
    };
    const newDraft = {
      ...oldDraft,
      levels: { a: 4 },
      savedAt: "2026-12-28T11:00:00.000Z",
    };
    const history = JSON.stringify([oldDraft, newDraft]);
    withStorage({
      [MATRIX_DRAFT_KEY]: JSON.stringify(oldDraft),
      [MATRIX_HISTORY_KEY]: history,
    });
    try {
      assert.deepEqual(readMatrixDraftFor("uxui", "designer")?.levels, { a: 4 });
      assert.deepEqual(resolveGuestMatrixDraft("uxui", "designer", "v2").draft?.levels, { a: 4 });
      assert.equal(window.localStorage.getItem(MATRIX_HISTORY_KEY), history);
    } finally {
      clearStorage();
    }
  });

  it("сохраняет уровень 0 при чтении и восстановлении", () => {
    withStorage();
    try {
      writeMatrixDraft({
        professionSlug: "uxui",
        gradeCode: "designer",
        contentVersion: "v2",
        levels: { a: 0, b: 2 },
        savedAt: "2026-12-28T10:00:00.000Z",
      });
      const draft = resolveGuestMatrixDraft("uxui", "designer", "v2").draft;
      assert.deepEqual(draft?.levels, { a: 0, b: 2 });
      assert.deepEqual(restoreAssessmentLevels(["a", "b", "c"], null, draft?.levels ?? {}), {
        a: 0,
        b: 2,
        c: undefined,
      });
    } finally {
      clearStorage();
    }
  });
});
