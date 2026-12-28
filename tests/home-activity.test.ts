import assert from "node:assert/strict";
import { test } from "node:test";
import {
  compareAssessments,
  SELF_ASSESSMENT_COMPARISON_NOTE,
} from "../apps/web/src/lib/home-activity.ts";
import { readMatrixDraftFor, writeMatrixDraft } from "../apps/web/src/lib/matrix-draft.ts";

const rows = ["a", "b"].map(id => ({id, title: id, targetLevel: 2}));
const first = { professionSlug: "uxui", gradeCode: "designer", contentVersion: "v1",
  savedAt: "2026-11-30T00:00:00Z", levels: { a: 1, b: 2 } };
const last = { ...first, savedAt: "2026-12-10T00:00:00Z", levels: {a: 2, b: 1} };

test("одинаковый итог не скрывает разнонаправленные изменения", () => {
  const result = compareAssessments(rows, last, first, "v1");
  assert.equal(result?.before, 1);
  assert.equal(result?.after, 1);
  assert.deepEqual(result?.changes.map(c=>[c.before,c.after]), [[1,2],[2,1]]);
});
test("без изменений и без предыдущей оценки — разные случаи", () => {
  assert.deepEqual(compareAssessments(rows, {...last,levels:first.levels},first,"v1")?.changes, []);
  assert.equal(compareAssessments(rows,last,undefined,"v1"), undefined);
});
test("нет сравнения разных матриц, версий, неполных и некорректных ответов", () => {
  for (const overrides of [{professionSlug:"graphic"},{gradeCode:"lead"},{contentVersion:"v0"},
    {contentVersion:undefined},{levels:{a:1} as Record<string, number>},{levels:{a:5,b:2}},{savedAt:last.savedAt}]) {
    assert.equal(compareAssessments(rows,last,{...first,...overrides},"v1"),undefined);
  }
});
test("новая оценка после прежней версии не строит динамику", () => {
  const current = { ...last, contentVersion: "v2" };
  assert.equal(compareAssessments(rows, current, first, "v2"), undefined);
  assert.equal(compareAssessments(rows, current, first, "v1"), undefined);
});
test("запись без версии не считается совместимой ни как текущая, ни как прошлая", () => {
  assert.equal(
    compareAssessments(rows, { ...last, contentVersion: undefined }, first, "v1"),
    undefined,
  );
  assert.equal(
    compareAssessments(rows, last, { ...first, contentVersion: undefined }, "v1"),
    undefined,
  );
});
test("ноль — полноценный ответ в сравнении, пропуск — нет", () => {
  const zeroFirst = { ...first, levels: { a: 0, b: 2 } };
  const zeroLast = { ...zeroFirst, savedAt: last.savedAt, levels: { a: 1, b: 2 } };
  const result = compareAssessments(rows, zeroLast, zeroFirst, "v1");
  assert.deepEqual(result?.changes.map((c) => [c.id, c.before, c.after]), [["a", 0, 1]]);
  assert.equal(
    compareAssessments(rows, { ...zeroLast, levels: { a: 1 } }, zeroFirst, "v1"),
    undefined,
  );
});
test("подпись истории не выдаёт самооценку за подтверждённый рост", () => {
  assert.match(SELF_ASSESSMENT_COMPARISON_NOTE, /сравнение твоих ответов/);
  assert.match(SELF_ASSESSMENT_COMPARISON_NOTE, /не подтверждённый рост/);
});
test("в браузере остаётся ровно один прошлый снимок своей пары", () => {
  const map = new Map<string,string>();
  Object.defineProperty(globalThis,"window",{ configurable:true,value:{localStorage:{
    setItem:(key:string,value:string)=>map.set(key,value),getItem:(key:string)=>map.get(key) ?? null,
  }}});
  try {
    writeMatrixDraft(first);
    writeMatrixDraft({...first,professionSlug:"graphic"});
    writeMatrixDraft(last);
    writeMatrixDraft({...first,professionSlug:"graphic",savedAt:"2026-12-11T00:00:00Z"});
    assert.deepEqual(readMatrixDraftFor("uxui","designer")?.previous,first);
    writeMatrixDraft({...first,savedAt:"2026-12-12T00:00:00Z"});
    assert.deepEqual(readMatrixDraftFor("uxui","designer")?.previous,last);
  } finally { Reflect.deleteProperty(globalThis,"window"); }
});
