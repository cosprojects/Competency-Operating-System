import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { resolveFocusTrapTarget } from "../apps/web/src/lib/dialog-focus.ts";

describe("цикл фокуса в модальном диалоге", () => {
  it("переводит фокус с последнего элемента на первый и обратно", () => {
    assert.equal(
      resolveFocusTrapTarget({ activeIndex: 3, count: 4, shiftKey: false }),
      "first",
    );
    assert.equal(
      resolveFocusTrapTarget({ activeIndex: 0, count: 4, shiftKey: true }),
      "last",
    );
  });

  it("оставляет обычный переход внутри списка браузеру", () => {
    for (const input of [
      { activeIndex: 1, count: 4, shiftKey: false },
      { activeIndex: 2, count: 4, shiftKey: true },
      { activeIndex: 0, count: 4, shiftKey: false },
    ]) {
      assert.equal(resolveFocusTrapTarget(input), null);
    }
  });

  it("возвращает фокус в диалог, если он оказался вне списка", () => {
    assert.equal(
      resolveFocusTrapTarget({ activeIndex: -1, count: 3, shiftKey: false }),
      "first",
    );
    assert.equal(
      resolveFocusTrapTarget({ activeIndex: -1, count: 3, shiftKey: true }),
      "last",
    );
    assert.equal(
      resolveFocusTrapTarget({ activeIndex: 3, count: 3, shiftKey: false }),
      "first",
    );
  });

  it("работает с единственным доступным элементом и пустым списком", () => {
    assert.equal(
      resolveFocusTrapTarget({ activeIndex: 0, count: 1, shiftKey: false }),
      "first",
    );
    assert.equal(
      resolveFocusTrapTarget({ activeIndex: 0, count: 1, shiftKey: true }),
      "last",
    );
    assert.equal(
      resolveFocusTrapTarget({ activeIndex: 0, count: 0, shiftKey: false }),
      null,
    );
  });
});
