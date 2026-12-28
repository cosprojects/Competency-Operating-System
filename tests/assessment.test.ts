// tests/assessment.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  nextMissing,
  parseProgress,
  progressKey,
  restoreAssessmentLevels,
} from "../apps/web/src/lib/assessment.ts";


test("progressKey: encodes parts collision-free", () => {
  const a = progressKey("u1", "dev", "g1", "v2");
  const b = progressKey("u1", "dev", "g1", "v2");
  assert.equal(a, b);
  assert.match(a, /^axiona\.assessment\.v1\./);
  assert.notEqual(progressKey("u:1", "dev", "g", "v"), progressKey("u", "1:dev", "g", "v"));
  assert.notEqual(progressKey(null, "dev", "g", "v"), progressKey("", "dev", "g", "v"));
  assert.notEqual(progressKey("a", "bc", "d", "e"), progressKey("ab", "c", "d", "e"));
});

test("progressKey: empty and null distinct", () => {
  assert.notEqual(progressKey(null, "p", "g", "v"), progressKey("-", "p", "g", "v"));
  assert.notEqual(progressKey("", "", "", ""), progressKey(null, "", "", ""));
});

test("parseProgress: null/empty/malformed ignored", () => {
  const ids = ["a", "b"];
  assert.equal(parseProgress(null, ids, 0), null);
  assert.equal(parseProgress("", ids, 0), null);
  assert.equal(parseProgress("not json", ids, 0), null);
  assert.equal(parseProgress("[]", ids, 0), null);
  assert.equal(parseProgress("null", ids, 0), null);
  assert.equal(parseProgress("{}", ids, 0), null);
  assert.equal(parseProgress(JSON.stringify({ levels: [], savedAt: 5 }), ids, 0), null);
  assert.equal(parseProgress(JSON.stringify({ levels: {}, savedAt: 5 }), ids, 0), null);
});

const ids = ['a', 'b', 'c'];

test('parseProgress filters allowed ids and integer levels', () => {
  const raw = JSON.stringify({ savedAt: 10, levels: { a: 2, b: 5, z: 1, c: 0, d: 1.5 } });
  assert.deepEqual(parseProgress(raw, ids, 5), { a: 2, c: 0 });
});

test('parseProgress timestamp boundary', () => {
  const eq = JSON.stringify({ savedAt: 5, levels: { a: 1 } });
  const gt = JSON.stringify({ savedAt: 6, levels: { a: 1 } });
  assert.equal(parseProgress(eq, ids, 5), null);
  assert.deepEqual(parseProgress(gt, ids, 5), { a: 1 });
});

test('parseProgress rejects malformed, empty, and stale', () => {
  assert.equal(parseProgress(null, ids, 0), null);
  assert.equal(parseProgress('{bad', ids, 0), null);
  assert.equal(parseProgress(JSON.stringify({ savedAt: 1, levels: {} }), ids, 0), null);
  assert.equal(parseProgress(JSON.stringify({ savedAt: 1, levels: { a: 1 } }), [], 0), null);
});

test('parseProgress zero counts and is kept', () => {
  const raw = JSON.stringify({ savedAt: 1, levels: { a: 0 } });
  assert.deepEqual(parseProgress(raw, ids, 0), { a: 0 });
});

test('nextMissing finds first missing after cursor', () => {
  assert.equal(nextMissing(ids, { a: 0 }, 'a'), 'b');
  assert.equal(nextMissing(ids, { a: 1, c: 0 }, null), 'b');
});

test('nextMissing wraps around', () => {
  assert.equal(nextMissing(ids, { b: 1, c: 0 }, 'b'), 'a');
  assert.equal(nextMissing(ids, { b: 1 }, 'c'), 'a');
});

test('nextMissing all complete returns undefined', () => {
  assert.equal(nextMissing(ids, { a: 0, b: 0, c: 0 }, 'b'), undefined);
  assert.equal(nextMissing([], {}, null), undefined);
});

test('nextMissing missing cursor and unknown cursor', () => {
  assert.equal(nextMissing(ids, {}, null), 'a');
  assert.equal(nextMissing(ids, {}, 'nope'), 'a');
});

test('restoreAssessmentLevels: новый прогресс не смешивается с прошлой матрицей', () => {
  const previous = { a: 4, b: 4, c: 4 };
  assert.deepEqual(restoreAssessmentLevels(ids, { a: 1, c: 0 }, previous), {
    a: 1,
    b: undefined,
    c: 0,
  });
});

test('restoreAssessmentLevels: без нового прогресса используется прошлая матрица', () => {
  assert.deepEqual(restoreAssessmentLevels(ids, null, { a: 3, c: 0 }), {
    a: 3,
    b: undefined,
    c: 0,
  });
});

test('более свежий незавершённый прогресс важнее завершённого черновика', () => {
  const draftSavedAt = Date.parse('2026-12-28T10:00:00.000Z');
  const newer = JSON.stringify({
    savedAt: draftSavedAt + 1000,
    levels: { a: 0, b: 1 },
  });
  const older = JSON.stringify({
    savedAt: draftSavedAt - 1000,
    levels: { a: 4, b: 4 },
  });
  const completed = { a: 2, b: 2, c: 0 };

  assert.deepEqual(parseProgress(newer, ids, draftSavedAt), { a: 0, b: 1 });
  assert.equal(parseProgress(older, ids, draftSavedAt), null);
  assert.deepEqual(
    restoreAssessmentLevels(ids, parseProgress(newer, ids, draftSavedAt), completed),
    { a: 0, b: 1, c: undefined },
  );
  assert.deepEqual(
    restoreAssessmentLevels(ids, parseProgress(older, ids, draftSavedAt), completed),
    completed,
  );
});
