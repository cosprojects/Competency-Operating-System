import test from "node:test";
import assert from "node:assert/strict";
import { orderRows, type Row, type Demand } from "../apps/web/src/lib/result-order.ts";
const d = (s: string): Record<"1" | "2" | "3" | "4", string> => ({ "1": s, "2": s, "3": s, "4": s });
const rows: Row[] = [{ id: "a", title: "Альфа", targetLevel: 3, descriptors: d("a") }, { id: "b", title: "Бета", targetLevel: 2, descriptors: d("b") }, { id: "c", title: "Век", targetLevel: 1, descriptors: d("c") }];
const levels = { a: 1, b: 2 };
test("gap mode gaps then strengths", () => { const r = orderRows(rows, levels, null, "gap"); assert.deepEqual(r.map(x => x.id), ["a", "c", "b"]); assert.equal(r[0]?.gap, 2); assert.equal(r[2]?.gap, 0); });
test("market mode frequency and unknown last", () => { const market: Record<string, Demand> = { c: { mentions: 10, sample: 50, share: .2 }, a: { mentions: 5, sample: 50, share: .1 }, b: { mentions: 1, sample: 5, share: .2 } }; const r = orderRows(rows, levels, market, "market"); assert.deepEqual(r.map(x => x.id), ["c", "a", "b"]); assert.equal(r[2]?.demand, null); });
test("closed popular never leads over gap", () => { const market: Record<string, Demand> = { b: { mentions: 500, sample: 500, share: 1 }, a: { mentions: 1, sample: 20, share: .05 } }; const r = orderRows(rows, levels, market, "market"); assert.equal(r[0]?.id, "a"); });
test("missing market demand last in group; ties ru", () => { const m: Record<string, Demand> = {}; const r = orderRows(rows, levels, m, "market"); assert.deepEqual(r.map(x => x.id), ["a", "c", "b"]); assert.equal(r[2]?.demand, null); });
test("no gaps sorts strength by frequency", () => { const lv = { a: 3, b: 2, c: 1 }; const m: Record<string, Demand> = { a: { mentions: 1, sample: 100, share: .01 }, b: { mentions: 9, sample: 100, share: .09 }, c: { mentions: 2, sample: 100, share: .02 } }; const r = orderRows(rows, lv, m, "market"); assert.deepEqual(r.map(x => x.id), ["b", "c", "a"]); });
test("no mutation", () => { const input = [...rows]; const copy = JSON.parse(JSON.stringify(input)); const lv = { ...levels }; orderRows(input, lv, null, "gap"); assert.deepEqual(input, copy); assert.deepEqual(lv, levels); });
test("frequency ties use gap and then title", () => {
    const same = { mentions: 5, sample: 20, share: .25 };
    const m = { a: same, b: same, c: same };
    const result = orderRows([...rows].reverse(), { a: 2, b: 0, c: 0 }, m, "market");
    assert.deepEqual(result.map(x => x.id), ["b", "a", "c"]);
});
test("missing and undersized samples do not imply low demand", () => {
    const result = orderRows(rows, {}, { b: { mentions: 0, sample: 20, share: 0 }, a: { mentions: 19, sample: 19, share: 1 } }, "market");
    assert.deepEqual(result.map(x => x.id), ["b", "a", "c"]);
    assert.equal(result[1]?.demand, null);
});
