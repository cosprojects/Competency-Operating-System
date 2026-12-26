import test from "node:test";
import assert from "node:assert/strict";
import { collectHh } from "../src/methodology/v1/market/sources/hh.ts";
import { buildP0Lexicon } from "../src/methodology/v1/market/content-build.ts";
import { mapRawVacancies } from "../src/methodology/v1/market/map.ts";
import { matchSegment } from "../src/methodology/v1/market/lexicon.ts";
const { index } = buildP0Lexicon();

test("HH filters title, country and period; a city is not a country", async () => {
  const result = await collectHh({ professionId: "uxui", queries: ["UX"], token: "fixture",
    fetchImpl: async url => {
      const query = new URL(url).searchParams;
      assert.equal(query.get("area"), "113");
      assert.equal(query.get("period"), "30");
      assert.equal(query.get("search_field"), "name");
      return { ok: true, status: 200, text: async () => "", json: async () => ({ items: [
        { id: "1", name: "UX", area: { name: "Москва" }, snippet: { requirement: "Пользовательские сценарии" } },
      ] }) };
    } });
  assert.equal(result.error, undefined);
  const original = result.vacancies[0]!;
  const mapped = mapRawVacancies([original, original, { ...original, professionId: "product" }], index);
  assert.equal(mapped.length, 2);
  assert.equal(mapped[0]?.region, "cis");
  assert.equal(mapped[0]?.segments[0]?.competencyId, "ux-user-flows");
});

test("Generic design and job availability do not imply specialist skills", () => {
  assert.notEqual(matchSegment("Опыт дизайна интерфейсов", index).competencyId, "ux-design-thinking");
  assert.notEqual(matchSegment("Отбор на доступные в компании позиции", index).competencyId, "ui-accessibility");
});
