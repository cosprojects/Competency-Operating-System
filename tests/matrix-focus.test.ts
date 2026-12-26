import test from "node:test";
import assert from "node:assert/strict";
import { focusRows } from "../apps/web/src/lib/focus.ts";

type Row = { id: string; label: string };

test("focusRows moves a valid focused row first", () => {
  const rows: Row[] = [
    { id: "a", label: "A" },
    { id: "b", label: "B" },
    { id: "c", label: "C" },
  ];

  const result = focusRows(rows, "b");

  assert.equal(result.focusedId, "b");
  assert.deepEqual(
    result.rows.map((row) => row.id),
    ["b", "a", "c"],
  );
});

test("focusRows requires an exact id match", () => {
  const rows: Row[] = [
    { id: "Alpha", label: "A" },
    { id: "alpha", label: "a" },
  ];

  assert.equal(focusRows(rows, "Alph").focusedId, undefined);
  assert.deepEqual(
    focusRows(rows, "Alph").rows.map((row) => row.id),
    ["Alpha", "alpha"],
  );
});

test("focusRows leaves order unchanged for an invalid focus value", () => {
  const rows: Row[] = [
    { id: "a", label: "A" },
    { id: "b", label: "B" },
  ];

  for (const focus of [undefined, null, 42, {}, [], "missing"] as unknown[]) {
    const result = focusRows(rows, focus);
    assert.equal(result.focusedId, undefined);
    assert.deepEqual(
      result.rows.map((row) => row.id),
      ["a", "b"],
    );
  }
});

test("focusRows handles empty rows", () => {
  const rows: Row[] = [];
  const result = focusRows(rows, "a");

  assert.equal(result.focusedId, undefined);
  assert.deepEqual(result.rows, []);
});

test("focusRows does not mutate the input array", () => {
  const rows: Row[] = [
    { id: "a", label: "A" },
    { id: "b", label: "B" },
    { id: "c", label: "C" },
  ];
  const snapshot = rows.slice();

  const result = focusRows(rows, "c");

  assert.notEqual(result.rows, rows);
  assert.deepEqual(rows, snapshot);
  assert.deepEqual(
    rows.map((row) => row.id),
    ["a", "b", "c"],
  );
});
