import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  isMatrixContentVersionCompatible,
  matrixContentVersionOf,
  type MatrixContentVersionParts,
} from "../src/methodology/v1/matrix/content-version.ts";

const base: MatrixContentVersionParts = {
  levelsVersion: "levels-1",
  professionsVersion: "professions-1",
  competenciesVersion: "competencies-1",
  fitVersion: "fit-1",
  gradeVersions: ["uxui-1"],
};

describe("единое правило версии матрицы", () => {
  it("совместима только известная и точно совпадающая версия", () => {
    const current = matrixContentVersionOf(base);
    assert.equal(isMatrixContentVersionCompatible(current, current), true);
    assert.equal(isMatrixContentVersionCompatible("test-old", current), false);
    assert.equal(isMatrixContentVersionCompatible(undefined, current), false);
    assert.equal(isMatrixContentVersionCompatible(null, current), false);
    assert.equal(isMatrixContentVersionCompatible("", current), false);
  });

  it("добавление и удаление компетенции меняют версию и делают оценку несовместимой", () => {
    const current = matrixContentVersionOf(base);
    const added = matrixContentVersionOf({ ...base, competenciesVersion: "competencies-2" });
    const removed = matrixContentVersionOf({ ...base, competenciesVersion: "competencies-0" });
    assert.notEqual(added, current);
    assert.notEqual(removed, current);
    assert.equal(isMatrixContentVersionCompatible(current, added), false);
    assert.equal(isMatrixContentVersionCompatible(current, removed), false);
  });

  it("изменение целевого уровня меняет версию при том же числе требований", () => {
    const current = matrixContentVersionOf(base);
    const targetChanged = matrixContentVersionOf({ ...base, gradeVersions: ["uxui-2"] });
    assert.notEqual(targetChanged, current);
    assert.equal(isMatrixContentVersionCompatible(current, targetChanged), false);
  });

  it("число требований совпадает, но версия изменилась — это всё равно другая версия", () => {
    const current = matrixContentVersionOf(base);
    const sameCountNewVersion = matrixContentVersionOf({
      ...base,
      gradeVersions: ["uxui-1.1"],
    });
    assert.equal(base.gradeVersions.length, 1);
    assert.equal(current.split("+").length, sameCountNewVersion.split("+").length);
    assert.notEqual(sameCountNewVersion, current);
    assert.equal(isMatrixContentVersionCompatible(current, sameCountNewVersion), false);
  });
});
