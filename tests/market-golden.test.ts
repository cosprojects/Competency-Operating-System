import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { buildP0Lexicon, loadGoldenFile } from "../src/methodology/v1/market/content-build.ts";
import { matchSegment } from "../src/methodology/v1/market/lexicon.ts";

const golden = loadGoldenFile();
const lexicon = buildP0Lexicon();

describe("market golden set", () => {
  it("сопоставляет размеченные фрагменты не хуже 90%", () => {
    const scored = golden.examples.filter((example) => example.expected.length > 0);
    let correct = 0;
    for (const example of scored) {
      const match = matchSegment(example.text, lexicon.index);
      if (match.competencyId && example.expected.includes(match.competencyId)) correct += 1;
    }
    assert.ok(correct / scored.length >= 0.9, `${correct}/${scored.length}`);
  });

  it("не превращает инструменты и квалификацию в компетенции", () => {
    assert.equal(matchSegment("Уверенное владение Figma", lexicon.index).bucket, "tool");
    assert.equal(matchSegment("Квалификация: Senior", lexicon.index).bucket, "unmapped");
  });
});
