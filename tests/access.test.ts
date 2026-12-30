import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  capabilitiesForOwner,
  capabilitiesForRoles,
  hasCapability,
} from "../apps/web/src/lib/access-core.ts";

describe("access capabilities", () => {
  it("даёт OWNER полный набор capabilities, включая обучение", () => {
    const caps = capabilitiesForOwner(true);
    assert.ok(caps.includes("feedback:read"));
    assert.ok(caps.includes("users:manage"));
    assert.ok(caps.includes("audit:read"));
    assert.ok(caps.includes("learning:read"));
    assert.ok(caps.includes("learning:settings"));
    assert.ok(caps.includes("learning:run"));
    assert.ok(caps.includes("learning:review"));
    assert.ok(caps.includes("learning:publish"));
  });

  it("не даёт обычному пользователю админ-права", () => {
    assert.deepEqual(capabilitiesForOwner(false), ["account:self", "feedback:create"]);
    assert.deepEqual(capabilitiesForRoles(false, []), ["account:self", "feedback:create"]);
  });

  it("разделяет права настройки, запуска, ревью и публикации", () => {
    const operator = capabilitiesForRoles(false, ["operator"]);
    assert.equal(hasCapability(operator, "learning:run"), true);
    assert.equal(hasCapability(operator, "learning:publish"), false);
    assert.equal(hasCapability(operator, "learning:settings"), false);
    assert.equal(hasCapability(operator, "learning:review"), false);

    const publisher = capabilitiesForRoles(false, ["publisher"]);
    assert.equal(hasCapability(publisher, "learning:publish"), true);
    assert.equal(hasCapability(publisher, "learning:run"), false);
    assert.equal(hasCapability(publisher, "learning:settings"), false);

    const methodologist = capabilitiesForRoles(false, ["methodologist"]);
    assert.equal(hasCapability(methodologist, "learning:review"), true);
    assert.equal(hasCapability(methodologist, "learning:publish"), false);
    assert.equal(hasCapability(methodologist, "learning:run"), false);

    const settingsManager = capabilitiesForRoles(false, ["settings_manager"]);
    assert.equal(hasCapability(settingsManager, "learning:settings"), true);
    assert.equal(hasCapability(settingsManager, "learning:run"), false);

    const viewer = capabilitiesForRoles(false, ["viewer"]);
    assert.equal(hasCapability(viewer, "learning:read"), true);
    assert.equal(hasCapability(viewer, "learning:run"), false);
    assert.equal(hasCapability(viewer, "learning:settings"), false);
  });
});
