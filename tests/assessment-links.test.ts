import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { assessmentHref } from "../apps/web/src/lib/assessment-links.ts";

describe("адрес анкеты", () => {
  it("строит обычный вход и переход со схемы", () => {
    assert.equal(
      assessmentHref("uxui", "designer"),
      "/plan/assess?profession=uxui&grade=designer",
    );
    assert.equal(
      assessmentHref("product", "junior", { focus: "ui-layout" }),
      "/plan/assess?profession=product&grade=junior&focus=ui-layout",
    );
  });

  it("resume явно отделён от focus и имеет приоритет", () => {
    const href = assessmentHref("graphic", "designer", {
      focus: "ui-color",
      resume: true,
    });
    const url = new URL(href, "https://example.test");
    assert.equal(url.searchParams.get("resume"), "1");
    assert.equal(url.searchParams.get("focus"), null);
    assert.equal(url.searchParams.get("profession"), "graphic");
    assert.equal(url.searchParams.get("grade"), "designer");
  });
});
