import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  LEARNING_INPUT_SCHEMA_VERSION,
  type BlockingReasonCode,
} from "../src/methodology/v1/learning-automation/constants.ts";
import {
  deepClone,
  syntheticFocusDraft,
  syntheticFocusInput,
} from "../src/methodology/v1/learning-automation/fixtures.ts";
import {
  checkSnapshotPinned,
  parseLearningInput,
  validateGeneratorOutput,
} from "../src/methodology/v1/learning-automation/validators.ts";
import {
  loadSourceAuthority,
  loadTrackedSnapshot,
  normalizeSourceReviewDecisions,
} from "../src/methodology/v1/learning-automation/tracked.ts";
import { filterAllowedSources } from "../src/methodology/v1/learning-automation/sources.ts";
import { computeLevelCoverage, dedupeAcceptedCount, parseDescriptorParts } from "../src/methodology/v1/learning-automation/coverage.ts";
import { contrastRatio, evaluateResearchCompletion, evaluateTextContrast } from "../src/methodology/v1/learning-automation/numeric-checks.ts";
import { validateMethodologistReview, validateTestExamples } from "../src/methodology/v1/learning-automation/validators.ts";
import { syntheticReviewRaw } from "../src/methodology/v1/learning-automation/fixtures.ts";

const root = process.cwd();
const snapshot = await loadTrackedSnapshot(root);
const authority = await loadSourceAuthority(root);

function inputFixture(overrides: (input: ReturnType<typeof syntheticFocusInput>) => void = () => {}) {
  const input = syntheticFocusInput(snapshot);
  overrides(input);
  return input;
}

function draftFixture(overrides: (draft: any) => void = () => {}): { input: ReturnType<typeof syntheticFocusInput>; draft: any } {
  const input = syntheticFocusInput(snapshot);
  const draft = syntheticFocusDraft(input);
  overrides(draft);
  return { input, draft };
}

describe("DS-09.4: нормализованная схема и tracked-снимок", () => {
  it("C01: снимок берётся из tracked-файлов и совпадает с входом", () => {
    assert.equal(snapshot.releaseId, "beta-1");
    assert.equal(snapshot.releaseStatus, "ready");
    assert.equal(snapshot.modelVersion, "1.0.0");
    assert.equal(snapshot.competenciesVersion, "1.0.0");
    assert.equal(snapshot.registryVersion, "1.0.0");
    assert.equal(snapshot.reviewVersion, "1.0.0");
    const input = inputFixture();
    assert.deepEqual(checkSnapshotPinned(input.cycle.snapshot, snapshot).reasons, []);
    input.cycle.snapshot.modelVersion = "draft-local";
    const mismatch = checkSnapshotPinned(input.cycle.snapshot, snapshot);
    assert.equal(mismatch.ok, false);
    assert.deepEqual(mismatch.reasons, ["VERSION_CONFLICT"]);
  });

  it("C02: строгий вход не содержит answerKey и самооценку автора", () => {
    const input = inputFixture();
    const ok = parseLearningInput(input);
    assert.equal(ok.ok, true);
    const withAnswer = deepClone(input) as unknown as Record<string, unknown>;
    withAnswer.answerKey = { value: "эталон" };
    const rejectedAnswer = parseLearningInput(withAnswer);
    assert.equal(rejectedAnswer.ok, false);
    const withSelf = deepClone(input) as unknown as Record<string, unknown>;
    (withSelf.entities as Record<string, unknown>).authorSelfAssessment = "я молодец";
    const rejectedSelf = parseLearningInput(withSelf);
    assert.equal(rejectedSelf.ok, false);
    const wrongVersion = deepClone(input) as unknown as Record<string, unknown>;
    wrongVersion.schemaVersion = "ds09.4-input/0.0";
    assert.equal(parseLearningInput(wrongVersion).ok, false);
  });

  it("C03: checkMode нормализуется в checkModes, неизвестный режим и булевы testExamples отклоняются", () => {
    const { input, draft } = draftFixture();
    draft.objective.criteria[0] = { code: "C1", statement: "локализован элемент", checkMode: "auto+expert" };
    draft.task.criteria = draft.objective.criteria;
    const normalized = validateGeneratorOutput({ raw: draft, input, authority, tracked: snapshot });
    assert.equal(normalized.valid, true);
    assert.deepEqual(normalized.parsed?.objective.criteria[0]?.checkModes, ["auto", "expert"]);

    const badMode = deepClone(draft);
    badMode.task.criteria[0] = { code: "C1", statement: "локализован элемент", checkMode: "auto+magic" };
    badMode.objective.criteria = badMode.task.criteria;
    const badModeResult = validateGeneratorOutput({ raw: badMode, input, authority, tracked: snapshot });
    assert.equal(badModeResult.valid, false);
    assert.ok(badModeResult.blockingReasons.includes("SCHEMA_INVALID"));

    const boolExamples = deepClone(draft);
    boolExamples.task.testExamples = { correct: true, wrong: true, alternative: true };
    const boolResult = validateGeneratorOutput({ raw: boolExamples, input, authority, tracked: snapshot });
    assert.equal(boolResult.valid, false);
    assert.ok(boolResult.blockingReasons.includes("SCHEMA_INVALID"));
  });

  it("C03: невалидный ответ не создаёт версию и блокируется SCHEMA_INVALID", () => {
    const { input, draft } = draftFixture();
    const missing = deepClone(draft);
    delete (missing.task as Record<string, unknown>).feedback;
    const result = validateGeneratorOutput({ raw: missing, input, authority, tracked: snapshot });
    assert.equal(result.parsed, null);
    assert.equal(result.valid, false);
    assert.deepEqual(result.blockingReasons, ["SCHEMA_INVALID"]);
  });

  it("C03: PRJ-* допустим только с idStatus=project_placeholder", () => {
    const { input, draft } = draftFixture();
    draft.objective.idStatus = "real";
    const result = validateGeneratorOutput({ raw: draft, input, authority, tracked: snapshot });
    assert.equal(result.valid, false);
    assert.ok(result.blockingReasons.includes("SCHEMA_INVALID"));
    assert.ok(result.blockingReasons.includes("ID_MISSING"));
  });

  it("C05: выдуманный реальный ID знания/навыка блокируется", () => {
    const { input, draft } = draftFixture();
    draft.objective.skillBindings.push({ id: "tag_deadbeef0000", relation: "related", note: "выдумка" });
    const result = validateGeneratorOutput({ raw: draft, input, authority, tracked: snapshot });
    assert.ok(result.blockingReasons.includes("ID_MISSING"));
    assert.ok(result.issues.some((issue) => issue.includes("tag_deadbeef0000")));
  });

  it("C03: LEAK_ANSWER ловит эталон в условии, params и materials", () => {
    for (const field of ["conditionPublic", "params", "materials"] as const) {
      const { input, draft } = draftFixture();
      const answer = draft.task.answerKey.value as string;
      if (field === "conditionPublic") draft.task.conditionPublic = `${draft.task.conditionPublic} ${answer}`;
      if (field === "params") draft.task.params = { ...draft.task.params, note: answer };
      if (field === "materials") draft.task.materials = [...draft.task.materials, answer];
      const result = validateGeneratorOutput({ raw: draft, input, authority, tracked: snapshot });
      assert.equal(result.valid, false, field);
      assert.ok(result.blockingReasons.includes("LEAK_ANSWER"), field);
    }
    const { input, draft } = draftFixture();
    draft.task.params = { ...draft.task.params, answerKey: "секрет" };
    const paramsKey = validateGeneratorOutput({ raw: draft, input, authority, tracked: snapshot });
    assert.ok(paramsKey.blockingReasons.includes("LEAK_ANSWER"));
  });

  it("C03/SAFETY: HTML-разметка и script блокируются", () => {
    for (const payload of ["<script>alert(1)</script>", "<div>разметка</div>", "javascript:alert(1)"]) {
      const { input, draft } = draftFixture();
      draft.task.conditionPublic = `${draft.task.conditionPublic} ${payload}`;
      const result = validateGeneratorOutput({ raw: draft, input, authority, tracked: snapshot });
      assert.equal(result.valid, false, payload);
      assert.ok(result.blockingReasons.includes("SAFETY_FAIL"), payload);
    }
  });

  it("C03: componentId только из белого списка", () => {
    const { input, draft } = draftFixture();
    draft.task.componentRequest.componentId = "eval-code-runner";
    const result = validateGeneratorOutput({ raw: draft, input, authority, tracked: snapshot });
    assert.equal(result.valid, false);
    assert.ok(result.blockingReasons.includes("SCHEMA_INVALID"));
  });
});

describe("DS-09.4: источники, права, дедупликация и блокировки", () => {
  it("C04: discoveryOnly блокируется как SRC_DISCOVERY_ONLY", () => {
    const input = inputFixture((draft) => {
      draft.allowedSources[0]!.sourceId = "webdev-accessibility";
      draft.allowedSources[0]!.url = "https://web.dev/learn/accessibility/";
      draft.allowedSources[0]!.discoveryOnly = true;
    });
    const result = filterAllowedSources({ sources: input.allowedSources, competencyId: "ui-accessibility", authority });
    assert.equal(result.accepted.length, 0);
    assert.ok(result.blockingReasons.includes("SRC_DISCOVERY_ONLY"));
    assert.equal(result.searchRequest, true);
  });

  it("C04: URL вне реестра не является основанием", () => {
    const input = inputFixture((draft) => {
      draft.allowedSources[0]!.sourceId = "codechick.io";
      draft.allowedSources[0]!.url = "https://codechick.io/tutorials/accessibility";
    });
    const result = filterAllowedSources({ sources: input.allowedSources, competencyId: "ui-accessibility", authority });
    assert.equal(result.accepted.length, 0);
    assert.ok(result.blockingReasons.includes("SRC_NOT_ALLOWED"));
    assert.equal(result.searchRequest, true);
  });

  it("C04: нет фрагмента — search_request без генерации по памяти", () => {
    const input = inputFixture((draft) => {
      draft.allowedSources[0]!.fragment = { quote: null, locator: null, retrievedAt: null, supports: null };
    });
    const result = filterAllowedSources({ sources: input.allowedSources, competencyId: "ui-accessibility", authority });
    assert.equal(result.accepted.length, 0);
    assert.ok(result.blockingReasons.includes("SRC_NO_FRAGMENT"));
    assert.equal(result.searchRequest, true);
  });

  it("C04: права wybex unconfirmed сохраняются и блокируют тестовую публикацию", () => {
    const input = inputFixture();
    const result = filterAllowedSources({ sources: input.allowedSources, competencyId: "ui-accessibility", authority });
    assert.equal(result.accepted.length, 1);
    assert.ok(result.blockingReasons.includes("RIGHTS_UNCONFIRMED"));
  });

  it("C04/T-GEN-15: выдуманная цитата отклоняется", () => {
    const { input, draft } = draftFixture();
    draft.objective.sourceEvidence[0].quote = "Выдуманная цитата";
    const result = validateGeneratorOutput({ raw: draft, input, authority, tracked: snapshot });
    assert.equal(result.valid, false);
    assert.ok(result.blockingReasons.includes("SRC_NO_FRAGMENT"));
  });

  it("C04: discoveryOnly во входе генерации не даёт основание", () => {
    const input = inputFixture((draft) => {
      draft.allowedSources[0]!.sourceId = "webdev-accessibility";
      draft.allowedSources[0]!.url = "https://web.dev/learn/accessibility/";
      draft.allowedSources[0]!.discoveryOnly = true;
    });
    const draft = syntheticFocusDraft(input);
    const result = validateGeneratorOutput({ raw: draft, input, authority, tracked: snapshot });
    assert.equal(result.valid, false);
    assert.ok(result.blockingReasons.includes("SRC_DISCOVERY_ONLY"));
  });

  it("T-RERUN-05/06: одинаковые accepted-строки дают 1 основание, конфликтная пара фиксируется", () => {
    const rows = Array.from({ length: 8 }, (_, index) => ({
      professionId: "it.uxui",
      competencyId: "ui-accessibility",
      sourceId: "wybex-keyboard-accessibility",
      decision: "accepted",
      reviewedBy: "sources-gate-v1",
      reviewedAt: `2026-11-1${index % 9}`,
    }));
    const normalized = normalizeSourceReviewDecisions(rows);
    assert.equal(normalized.duplicateGroups[0]?.rows, 8);
    assert.equal(normalized.conflicts.length, 0);
    const pair = normalized.pairs.get("ui-accessibility|wybex-keyboard-accessibility");
    assert.equal(pair?.acceptedRows, 8);
    assert.equal(dedupeAcceptedCount(rows), 1);
    const pairRows = [
      { competencyId: "ai-model-landscape", sourceId: "practicum-design-catalog", decision: "accepted" },
      { competencyId: "ai-model-landscape", sourceId: "practicum-design-catalog", decision: "excluded" },
    ];
    const conflict = normalizeSourceReviewDecisions(pairRows);
    assert.equal(conflict.conflicts.length, 1);
    assert.equal(conflict.pairs.get("ai-model-landscape|practicum-design-catalog")?.conflict, true);
  });

  it("T-GEN-13: it.frontend без профиля/грейда — EDGE_NO_PROFILE", () => {
    const input = inputFixture((draft) => {
      draft.scope.professionId = "it.frontend";
    });
    const draft = syntheticFocusDraft(input);
    const result = validateGeneratorOutput({ raw: draft, input, authority, tracked: snapshot });
    assert.ok(result.blockingReasons.includes("EDGE_NO_PROFILE"));
  });
});

describe("DS-09.4: покрытие, дедупликация и числовые проверки", () => {
  it("T-GEN-09: ui-accessibility L2, один focus → focus 1/1 и 1/3 = 33,3%", () => {
    const descriptor = "Проверяет контраст, фокус, alt (1+ пример)";
    const parts = parseDescriptorParts(descriptor);
    assert.deepEqual(parts.map((part) => part.id), ["contrast", "focus", "alt"]);
    const coverage = computeLevelCoverage({
      descriptor,
      descriptorLevel: 2,
      artifacts: [
        { id: "obj-1", targetId: "PRJ-OBJ-A11Y-FOCUS-01", targetVersion: 1, status: "published_test", kind: "goal", part: "focus" },
        { id: "draft-1", targetId: "PRJ-OBJ-A11Y-FOCUS-02", targetVersion: 1, status: "draft", kind: "goal", part: "contrast" },
        { id: "attempt-1", targetId: "PRJ-OBJ-A11Y-FOCUS-03", targetVersion: 1, status: "attempt", kind: "attempt", part: "alt" },
        { id: "grade-1", targetId: "PRJ-OBJ-A11Y-FOCUS-04", targetVersion: 1, status: "published_test", kind: "grade", part: "alt" },
        { id: "self-1", targetId: "PRJ-OBJ-A11Y-FOCUS-05", targetVersion: 1, status: "published_test", kind: "self_assessment", part: "alt" },
      ],
    });
    assert.equal(coverage.parts.find((part) => part.partId === "focus")?.completed, 1);
    assert.equal(coverage.parts.find((part) => part.partId === "contrast")?.completed, 0);
    assert.equal(coverage.parts.find((part) => part.partId === "alt")?.completed, 0);
    assert.equal(coverage.coveredParts, 1);
    assert.equal(coverage.totalParts, 3);
    assert.equal(coverage.percentage, 33.3);
    assert.equal(coverage.notCovered, false);
  });

  it("T-GEN-10/11/12: цвет, исследования и открытый кейс не закрывают уровень целиком", () => {
    const color = computeLevelCoverage({
      descriptor: "Собирает палитру под задачу (3+ примера)",
      descriptorLevel: 2,
      artifacts: [{ id: "c1", targetId: "PRJ-COLOR-1", targetVersion: 1, status: "published_test", kind: "example", part: "палитра" }],
    });
    assert.equal(color.percentage, 33.3);
    const wire = computeLevelCoverage({
      descriptor: "Собрал вайрфреймы по задаче (3+ примера)",
      descriptorLevel: 2,
      artifacts: [{ id: "w1", targetId: "PRJ-WIRE-1", targetVersion: 1, status: "published_test", kind: "goal", part: "вайрфреймы" }],
    });
    assert.equal(wire.percentage, 33.3);
    const research = computeLevelCoverage({
      descriptor: "Провёл интервью или анализ по готовому гайду (1+ пример)",
      descriptorLevel: 2,
      artifacts: [{ id: "r1", targetId: "PRJ-RESEARCH-1", targetVersion: 1, status: "draft", kind: "goal", part: "интервью" }],
    });
    assert.equal(research.totalParts, 2);
    assert.equal(research.coveredParts, 0);
    assert.equal(research.percentage, 0);
  });

  it("T-GEN-11: контраст 7,44:1 проходит, 2,35:1 не проходит, порог 3:1 для обычного текста — ошибка", () => {
    const dark = contrastRatio("#A32323", "#FFFFFF");
    const light = contrastRatio("#DF9696", "#FFFFFF");
    assert.ok(dark !== null && Math.abs(dark - 7.44) < 0.02, `dark=${dark}`);
    assert.ok(light !== null && Math.abs(light - 2.35) < 0.02, `light=${light}`);
    const ok = evaluateTextContrast({ foreground: "#A32323", background: "#FFFFFF", textType: "normal", reportedThreshold: 4.5 });
    assert.equal(ok.passes, true);
    const fail = evaluateTextContrast({ foreground: "#DF9696", background: "#FFFFFF", textType: "normal", reportedThreshold: 4.5 });
    assert.equal(fail.passes, false);
    const wrongThreshold = evaluateTextContrast({ foreground: "#A32323", background: "#FFFFFF", textType: "normal", reportedThreshold: 3 });
    assert.equal(wrongThreshold.passes, false);
    assert.ok(wrongThreshold.errors.some((error) => error.includes("Порог")));
  });

  it("T-GEN-12: 10 сырых стартов / 8 уникальных / 5 завершений → 5/8 = 62,5%, а не 5/10", () => {
    const result = evaluateResearchCompletion({
      rawStarts: 10,
      uniqueStarts: 8,
      completed: 5,
      reportedAnswer: "5/8 = 62,5 %",
      reportedPercentage: 62.5,
    });
    assert.equal(result.percentageUnique, 62.5);
    assert.equal(result.ruleStatus, "project_rule");
    assert.deepEqual(result.errors, []);
    const wrong = evaluateResearchCompletion({
      rawStarts: 10,
      uniqueStarts: 8,
      completed: 5,
      reportedAnswer: "5/10 = 50 %",
      reportedPercentage: 50,
    });
    assert.ok(wrong.errors.length >= 2);
    const cause = evaluateResearchCompletion({ rawStarts: 10, uniqueStarts: 8, completed: 5, usesCauseAsNumerator: true });
    assert.ok(cause.errors.some((error) => error.includes("Причина ухода")));
  });
});

describe("DS-09.4: независимый методолог — контракт", () => {
  it("T-REV-02/03: спорная трактовка не ведёт к автоматическому отказу", () => {
    const raw = syntheticReviewRaw({ verdict: "reject", disputedInterpretation: "Причина дефекта: CSS или разметка" });
    const result = validateMethodologistReview({
      raw,
      ownSolution: "собственное решение",
      objectiveCriteria: ["C1", "C2", "C3", "C4", "C5", "C6", "C7"].map((code) => ({ code, checkModes: ["auto"] })),
    });
    assert.equal(result.review?.verdict, "send_to_human");
    assert.ok(result.review?.blockingReasons.includes("METHODOLOGIST_SEND_HUMAN"));
  });

  it("T-REV-07: открытый кейс передаётся человеку и не принимается автоматически", () => {
    const raw = syntheticReviewRaw({ verdict: "accept_pilot" });
    const result = validateMethodologistReview({
      raw,
      ownSolution: "собственное решение",
      objectiveCriteria: ["C1"].map((code) => ({ code, checkModes: ["auto"] })),
      openCase: true,
    });
    assert.equal(result.review?.verdict, "send_to_human");
    assert.ok(result.review?.blockingReasons.includes("METHODOLOGIST_SEND_HUMAN"));
  });

  it("автоприёмка без прохождения критериев понижается до revise", () => {
    const raw = syntheticReviewRaw({
      perCriterion: [
        { code: "C1", verdict: "fail", reason: "не локализован элемент" },
      ],
    });
    const result = validateMethodologistReview({
      raw,
      ownSolution: "собственное решение",
      objectiveCriteria: [{ code: "C1", checkModes: ["auto"] }],
    });
    assert.equal(result.review?.verdict, "revise");
    assert.ok(result.review?.blockingReasons.includes("METHODOLOGIST_REVISE"));
  });

  it("testExamples не булевы и содержат expected/criteria", () => {
    const { draft } = draftFixture();
    const result = validateTestExamples(draft as any);
    assert.deepEqual(result, []);
  });
});
