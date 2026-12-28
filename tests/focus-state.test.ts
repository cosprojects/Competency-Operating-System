import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  decodeFocusCookie,
  encodeFocusCookie,
  nextFocus,
  parseFocus,
  sameFocus,
  serializeFocus,
} from "../apps/web/src/lib/focus-state.ts";

describe("фокус профессии", () => {
  it("кодирует и декодирует cookie с грейдом и без", () => {
    const withGrade = { professionSlug: "uxui", gradeCode: "designer" };
    assert.deepEqual(decodeFocusCookie(encodeFocusCookie(withGrade)), withGrade);
    const noGrade = { professionSlug: "product" };
    assert.deepEqual(decodeFocusCookie(encodeFocusCookie(noGrade)), noGrade);
  });

  it("принимает компактную и полную запись", () => {
    assert.deepEqual(parseFocus({ p: "uxui", g: "designer" }), {
      professionSlug: "uxui",
      gradeCode: "designer",
    });
    assert.deepEqual(parseFocus({ professionSlug: "product" }), { professionSlug: "product" });
    assert.deepEqual(parseFocus(serializeFocus({ professionSlug: "graphic" })), {
      professionSlug: "graphic",
    });
  });

  it("отклоняет мусор, пустые значения и опасные идентификаторы", () => {
    for (const value of [
      null,
      undefined,
      "",
      "not-json",
      [],
      {},
      { p: "" },
      { p: "UX/UI" },
      { p: "uxui", g: "bad grade" },
      { p: 42 },
      { p: "uxui", g: 3 },
    ]) {
      assert.equal(parseFocus(value), null, JSON.stringify(value));
    }
    assert.equal(decodeFocusCookie("%E0%A4%A"), null);
  });

  it("сравнивает фокус по профессии и грейду", () => {
    assert.equal(
      sameFocus({ professionSlug: "uxui" }, { professionSlug: "uxui", gradeCode: "designer" }),
      false,
    );
    assert.equal(
      sameFocus(
        { professionSlug: "uxui", gradeCode: "designer" },
        { professionSlug: "uxui", gradeCode: "designer" },
      ),
      true,
    );
    assert.equal(sameFocus(null, { professionSlug: "uxui" }), false);
  });

  it("сохраняет грейд только у той же профессии", () => {
    const current = { professionSlug: "uxui", gradeCode: "designer" };
    assert.deepEqual(nextFocus(current, "uxui"), current);
    assert.deepEqual(nextFocus(current, "product"), { professionSlug: "product" });
    assert.deepEqual(nextFocus(current, "product", "lead"), {
      professionSlug: "product",
      gradeCode: "lead",
    });
    assert.deepEqual(nextFocus(null, "uxui", "designer"), {
      professionSlug: "uxui",
      gradeCode: "designer",
    });
  });
});
