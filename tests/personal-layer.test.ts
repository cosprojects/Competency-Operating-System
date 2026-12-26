import test from "node:test";
import assert from "node:assert/strict";
import {
  personalLayer,
  rankItems,
} from "../apps/web/src/lib/personal-layer.ts";
import type { Grade, Item } from "../apps/web/src/lib/personal-layer.ts";

const grades: Grade[] = [
  {
    code: "junior",
    title: "Джуниор",
    requirements: [
      { competencyId: "c1", targetLevel: 2 },
      { competencyId: "c2", targetLevel: 3 },
    ],
  },
  {
    code: "middle",
    title: "Ми́дл",
    requirements: [
      { competencyId: "c1", targetLevel: 3 },
      { competencyId: "c2", targetLevel: 4 },
    ],
  },
  {
    code: "lead",
    title: "Лид",
    requirements: [{ competencyId: "c1", targetLevel: 4 }],
  },
];

const names = new Map([
  ["c1", "Исследования"],
  ["c2", "Прототипы"],
]);

const market = new Map([
  ["c1", { mentions: 10, sample: 100 }],
  ["c2", { mentions: 5, sample: 100 }],
]);

function item(partial: Partial<Item> & { id: string }): Item {
  return {
    id: partial.id,
    title: partial.title ?? partial.id,
    current: partial.current ?? 0,
    target: partial.target ?? 3,
    gap: partial.gap ?? 3,
    mentions: partial.mentions ?? null,
    sample: partial.sample ?? null,
  };
}

test("incomplete snapshot returns null, zero is valid", () => {
  const incomplete = personalLayer(
    grades,
    {
      professionSlug: "uxui",
      gradeCode: "junior",
      levels: { c1: 1 },
    },
    names,
    market,
  );
  assert.equal(incomplete, null);

  const zero = personalLayer(
    grades,
    {
      professionSlug: "uxui",
      gradeCode: "junior",
      levels: { c1: 0, c2: 0 },
    },
    names,
    market,
  );
  assert.ok(zero);
  assert.equal(zero.items.length, 2);
  assert.equal(zero.items[0]?.current, 0);
});

test("stale snapshot returns null", () => {
  assert.equal(
    personalLayer(
      grades,
      {
        professionSlug: "uxui",
        gradeCode: "junior",
        levels: { c1: 1, c2: 1 },
        stale: true,
      },
      names,
      market,
    ),
    null,
  );
});

test("wrong profession returns null", () => {
  assert.equal(
    personalLayer(
      grades,
      {
        professionSlug: "frontend",
        gradeCode: "junior",
        levels: { c1: 1, c2: 1 },
      },
      names,
      market,
    ),
    null,
  );
});

test("unknown grade returns null", () => {
  assert.equal(
    personalLayer(
      grades,
      {
        professionSlug: "uxui",
        gradeCode: "senior",
        levels: { c1: 1, c2: 1 },
      },
      names,
      market,
    ),
    null,
  );
});

test("out of range level returns null", () => {
  assert.equal(
    personalLayer(
      grades,
      {
        professionSlug: "uxui",
        gradeCode: "junior",
        levels: { c1: 5, c2: 1 },
      },
      names,
      market,
    ),
    null,
  );
  assert.equal(
    personalLayer(
      grades,
      {
        professionSlug: "uxui",
        gradeCode: "junior",
        levels: { c1: 1, c2: 1.5 },
      },
      names,
      market,
    ),
    null,
  );
});

test("name fallback and missing market are null", () => {
  const res = personalLayer(
    grades,
    {
      professionSlug: "uxui",
      gradeCode: "junior",
      levels: { c1: 2, c2: 0 },
    },
    new Map(),
    null,
  );
  assert.ok(res);
  assert.equal(res.items[0]?.title, "c1");
  assert.equal(res.items[0]?.mentions, null);
  assert.equal(res.items[0]?.sample, null);
  assert.equal(res.met, 1);
});

test("gap never negative and met counted", () => {
  const res = personalLayer(
    grades,
    {
      professionSlug: "uxui",
      gradeCode: "junior",
      levels: { c1: 4, c2: 1 },
    },
    names,
    market,
  );
  assert.ok(res);
  assert.equal(res.items[0]?.gap, 0);
  assert.equal(res.items[1]?.gap, 2);
  assert.equal(res.met, 1);
});

test("ties are stable by title ru", () => {
  const input: Item[] = [
    item({ id: "b", title: "Б", gap: 2 }),
    item({ id: "a", title: "А", gap: 2 }),
  ];
  const byGap = rankItems(input, "gap");
  assert.deepEqual(
    byGap.map((i) => i.id),
    ["a", "b"],
  );
  assert.deepEqual(
    input.map((i) => i.id),
    ["b", "a"],
  );
});

test("known zero frequency sorts before no sample", () => {
  const input: Item[] = [
    item({ id: "none", mentions: null, sample: null }),
    item({ id: "zero", mentions: 0, sample: 10 }),
  ];
  const res = rankItems(input, "market");
  assert.deepEqual(
    res.map((i) => i.id),
    ["zero", "none"],
  );
});

test("met items go last", () => {
  const input: Item[] = [
    item({ id: "met", gap: 0, mentions: 100, sample: 100 }),
    item({ id: "open", gap: 1, mentions: null, sample: null }),
  ];
  const res = rankItems(input, "market");
  assert.deepEqual(
    res.map((i) => i.id),
    ["open", "met"],
  );
});

test("market mode frequency desc, gap desc within ties, title ru", () => {
  const input: Item[] = [
    item({ id: "a", title: "Б", gap: 1, mentions: 10, sample: 100 }),
    item({ id: "b", title: "А", gap: 3, mentions: 10, sample: 100 }),
    item({ id: "c", title: "В", gap: 2, mentions: 20, sample: 100 }),
  ];
  const res = rankItems(input, "market");
  assert.deepEqual(
    res.map((i) => i.id),
    ["c", "b", "a"],
  );
});

test("gap priority ignores missing samples and market priority compares proportions", () => {
  const rows = [
    item({id:"a", gap:1, mentions:10, sample:100}),
    item({id:"b", gap:2, mentions:9, sample:20}),
    item({id:"c", gap:3}),
  ];
  assert.deepEqual(rankItems(rows,"gap").map(r=>r.id), ["c","b","a"]);
  assert.deepEqual(rankItems(rows,"market").map(r=>r.id), ["b","a","c"]);
});
