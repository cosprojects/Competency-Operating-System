/**
 * Регрессия сопоставления на золотом наборе.
 *
 *   npm run market:benchmark
 *
 * Это не «оценка качества рынка», а проверка, что словарь и правила не
 * разъехались: precision на размеченных примерах должна быть не ниже порога.
 */
import { buildP0Lexicon, loadGoldenFile } from "../content-build.ts";
import { matchSegment } from "../lexicon.ts";

const MIN_PRECISION = 0.9;
const golden = loadGoldenFile();
const lexicon = buildP0Lexicon();

interface Result {
  text: string;
  expected: string[];
  predicted: string;
  ok: boolean;
}

const results: Result[] = golden.examples.map((example) => {
  const match = matchSegment(example.text, lexicon.index);
  const predicted =
    match.bucket === "matrix" && match.competencyId
      ? match.competencyId
      : match.bucket === "tool"
        ? "tool"
        : match.bucket === "ambiguous"
          ? "ambiguous"
          : "unmapped";
  let ok = false;
  if (example.tool) ok = predicted === "tool";
  else if (example.bucket) ok = predicted === example.bucket;
  else if (example.expected.length > 0) ok = example.expected.includes(predicted);
  else ok = predicted === "unmapped" || predicted === "ambiguous";
  return { text: example.text, expected: example.expected, predicted, ok };
});

const scored = results.filter((result) => result.expected.length > 0);
const correct = scored.filter((result) => result.ok).length;
const precision = scored.length === 0 ? 1 : correct / scored.length;
const special = results.filter((result) => result.expected.length === 0);
const specialCorrect = special.filter((result) => result.ok).length;

console.log(
  `market:benchmark: ${correct}/${scored.length} (${Math.round(precision * 100)}%) ` +
    `компетенций; ${specialCorrect}/${special.length} бакетов (tool/unmapped)`,
);
for (const result of results.filter((item) => !item.ok)) {
  console.log(
    `  ✗ «${result.text}» → ${result.predicted}; ожидалось ${
      result.expected.join(" | ") || "бакет"
    }`,
  );
}

if (precision < MIN_PRECISION) {
  console.error(`market:benchmark: FAIL: precision ${precision.toFixed(3)} < ${MIN_PRECISION}`);
  process.exit(1);
}
console.log(`market:benchmark: PASS (порог ${MIN_PRECISION})`);
