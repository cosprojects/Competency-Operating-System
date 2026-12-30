import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { describe, it } from "node:test";
import {
  COMPONENT_REGISTRY_VERSION,
  FORMAT_COMPONENT_ID,
  LEARNING_COMPONENT_FORMATS,
  PARAMS_VERSIONS,
  RESPONSE_VERSIONS,
  ANSWER_KEY_VERSIONS,
} from "../src/methodology/v1/learning-components/constants.ts";
import {
  REGISTRY_COMPONENTS,
  getComponentEntry,
  getComponentEntryForFormat,
  getRegistrySnapshot,
} from "../src/methodology/v1/learning-components/registry.ts";
import { validateLearningTask, validateLearningResponse } from "../src/methodology/v1/learning-components/validation.ts";
import {
  hintForLevel,
  preparePublicTask,
  serializePublicTask,
  toPublicLearningTask,
} from "../src/methodology/v1/learning-components/public-view.ts";
import {
  createAttemptRecord,
  evaluateAttempt,
  retryAttempt,
  submitAttempt,
} from "../src/methodology/v1/learning-components/attempts.ts";
import {
  SYNTHETIC_COMPONENT_TASKS,
  syntheticAlternativeEnvelope,
  syntheticCorrectEnvelope,
  syntheticInvalidEnvelope,
  syntheticResponseEnvelope,
  syntheticTaskById,
  syntheticTaskFor,
  syntheticTasksForFormat,
  syntheticWrongEnvelope,
} from "../src/methodology/v1/learning-components/fixtures.ts";
import {
  answerKeyJsonForGenerator,
  componentRequestForLearningTask,
  learningTaskFromGeneratorOutput,
  validateGeneratorTaskRegistry,
} from "../src/methodology/v1/learning-components/integration.ts";
import {
  deepClone,
  syntheticFocusDraft,
  syntheticFocusInput,
} from "../src/methodology/v1/learning-automation/fixtures.ts";
import { validateGeneratorOutput } from "../src/methodology/v1/learning-automation/validators.ts";
import { loadSourceAuthority, loadTrackedSnapshot } from "../src/methodology/v1/learning-automation/tracked.ts";
import type { LearningTaskDefinition } from "../src/methodology/v1/learning-components/types.ts";

const root = process.cwd();
const snapshot = await loadTrackedSnapshot(root);
const authority = await loadSourceAuthority(root);

function fixture(format: (typeof LEARNING_COMPONENT_FORMATS)[number], profession: "it.uxui" | "it.graphic") {
  return syntheticTaskFor(format, profession);
}

function mutateRaw<T>(task: T, mutate: (copy: any) => void): unknown {
  const copy = deepClone(task);
  mutate(copy);
  return copy;
}

function answerKeyProse(task: LearningTaskDefinition): string[] {
  const key = task.answerKey as Record<string, unknown>;
  const proseFields = new Set([
    "rationale",
    "referenceSolution",
    "confidenceBoundaries",
    "expertInstructions",
  ]);
  return Object.entries(key)
    .filter(([field, value]) => proseFields.has(field) && typeof value === "string")
    .map(([, value]) => value as string);
}

describe("DS-09.5: версионируемый реестр компонентов", () => {
  it("R-01: зарегистрированы ровно пять форматов и пять компонентов", () => {
    assert.equal(REGISTRY_COMPONENTS.length, 5);
    assert.deepEqual(
      REGISTRY_COMPONENTS.map((entry) => entry.format),
      [...LEARNING_COMPONENT_FORMATS],
    );
    for (const format of LEARNING_COMPONENT_FORMATS) {
      const entry = getComponentEntryForFormat(format);
      assert.equal(entry.registryVersion, COMPONENT_REGISTRY_VERSION);
      assert.equal(entry.componentId, FORMAT_COMPONENT_ID[format]);
      assert.equal(entry.componentVersion, 1);
      assert.equal(entry.paramsVersion, PARAMS_VERSIONS[format]);
      assert.equal(entry.responseVersion, RESPONSE_VERSIONS[format]);
      assert.equal(entry.answerKeyVersion, ANSWER_KEY_VERSIONS[format]);
      assert.equal(entry.capabilities.keyboard, true);
      assert.equal(entry.capabilities.mobileInput, true);
      assert.equal(entry.capabilities.hintLevels, 4);
      if (format === "open_solution") {
        assert.equal(entry.checkPolicy, "expert_rubric");
        assert.equal(entry.capabilities.expertReview, true);
        assert.deepEqual(entry.supportedCheckModes, ["human", "expert"]);
      } else {
        assert.equal(entry.checkPolicy, "deterministic_auto");
        assert.ok(entry.supportedCheckModes.includes("auto"));
      }
      if (format === "sequence") assert.equal(entry.capabilities.dragAlternative, true);
    }
    assert.equal(getComponentEntry("unknown-component"), null);
  });

  it("R-02: снимок реестра версионирован, неизвестная версия блокируется", () => {
    const current = getRegistrySnapshot();
    assert.ok(current);
    assert.equal(current!.registryVersion, COMPONENT_REGISTRY_VERSION);
    assert.equal(current!.components.length, 5);
    assert.equal(getRegistrySnapshot("ds09.5.registry/0.9"), null);
    const unknown = validateLearningTask(fixture("quiz", "it.uxui"), { registryVersion: "ds09.5.registry/0.9" });
    assert.equal(unknown.ok, false);
    assert.ok(unknown.codes.includes("UNKNOWN_REGISTRY_VERSION"));
  });

  it("R-03: неизвестные компонент, версии параметров, эталона и ответа блокируются", () => {
    const quiz = fixture("quiz", "it.uxui");

    const unknownComponent = validateLearningTask(mutateRaw(quiz, (copy) => {
      copy.componentId = "eval-code-runner";
    }));
    assert.equal(unknownComponent.ok, false);
    assert.ok(unknownComponent.codes.includes("UNKNOWN_COMPONENT"));

    const unknownComponentVersion = validateLearningTask(mutateRaw(quiz, (copy) => {
      copy.componentVersion = 2;
    }));
    assert.equal(unknownComponentVersion.ok, false);
    assert.ok(unknownComponentVersion.codes.includes("UNKNOWN_COMPONENT_VERSION"));

    const unknownParamsVersion = validateLearningTask(mutateRaw(quiz, (copy) => {
      copy.params.paramsVersion = "ds09.5-quiz-params/0";
    }));
    assert.equal(unknownParamsVersion.ok, false);
    assert.ok(unknownParamsVersion.codes.includes("UNKNOWN_PARAMS_VERSION"));

    const unknownAnswerVersion = validateLearningTask(mutateRaw(quiz, (copy) => {
      copy.answerKey.answerKeyVersion = "ds09.5-quiz-answer/0";
    }));
    assert.equal(unknownAnswerVersion.ok, false);
    assert.ok(unknownAnswerVersion.codes.includes("UNKNOWN_ANSWER_KEY_VERSION"));

    const valid = validateLearningTask(quiz);
    assert.equal(valid.ok, true, valid.issues.join("; "));

    const unknownResponse = validateLearningResponse({
      task: valid.task!,
      raw: mutateRaw(syntheticCorrectEnvelope(quiz), (copy) => {
        copy.responseVersion = "ds09.5-quiz-response/0";
      }),
    });
    assert.equal(unknownResponse.ok, false);
    assert.ok(unknownResponse.codes.includes("UNKNOWN_RESPONSE_VERSION"));

    const staleParamsVersion = validateLearningResponse({
      task: valid.task!,
      raw: mutateRaw(syntheticCorrectEnvelope(quiz), (copy) => {
        copy.paramsVersion = "ds09.5-quiz-params/0";
      }),
    });
    assert.equal(staleParamsVersion.ok, false);
    assert.ok(staleParamsVersion.codes.includes("UNKNOWN_PARAMS_VERSION"));

    const staleTaskVersion = validateLearningResponse({
      task: valid.task!,
      raw: mutateRaw(syntheticCorrectEnvelope(quiz), (copy) => {
        copy.taskVersion = 2;
      }),
    });
    assert.equal(staleTaskVersion.ok, false);
    assert.ok(staleTaskVersion.codes.includes("RESPONSE_VERSION_MISMATCH"));
  });

  it("P-01: схемы параметров строгие, лишние и недостающие поля блокируются", () => {
    const quiz = fixture("quiz", "it.uxui");
    const extra = validateLearningTask(mutateRaw(quiz, (copy) => {
      copy.params.extra = "лишнее";
    }));
    assert.equal(extra.ok, false);
    assert.ok(extra.codes.includes("PARAMS_INVALID"));

    const missing = validateLearningTask(mutateRaw(quiz, (copy) => {
      delete copy.params.options;
    }));
    assert.equal(missing.ok, false);
    assert.ok(missing.codes.includes("PARAMS_INVALID"));

    const badOptionReference = validateLearningTask(mutateRaw(quiz, (copy) => {
      copy.answerKey.correctOptionIds = ["opt-unknown"];
    }));
    assert.equal(badOptionReference.ok, false);
    assert.ok(badOptionReference.codes.includes("ANSWER_KEY_INVALID"));

    const badRubric = validateLearningTask(mutateRaw(fixture("open_solution", "it.uxui"), (copy) => {
      copy.params.rubric = [];
    }));
    assert.equal(badRubric.ok, false);
    assert.ok(badRubric.codes.includes("PARAMS_INVALID"));
  });

  it("P-02: ответы валидируются по формату и не принимают чужие элементы", () => {
    const quiz = validateLearningTask(fixture("quiz", "it.uxui")).task!;
    const emptyQuiz = validateLearningResponse({
      task: quiz,
      raw: syntheticInvalidEnvelope(fixture("quiz", "it.uxui")),
    });
    assert.equal(emptyQuiz.ok, false);
    assert.ok(emptyQuiz.issues.some((issue) => issue.includes("Выбери один вариант")));

    const sequence = validateLearningTask(fixture("sequence", "it.uxui")).task!;
    const badOrder = validateLearningResponse({
      task: sequence,
      raw: syntheticResponseEnvelope(sequence, { orderedIds: ["s-tab", "s-tab"] }),
    });
    assert.equal(badOrder.ok, false);
    assert.ok(badOrder.issues.some((issue) => issue.includes("все шаги")));

    const open = validateLearningTask(fixture("open_solution", "it.uxui")).task!;
    const shortOpen = validateLearningResponse({
      task: open,
      raw: syntheticResponseEnvelope(open, { text: "мало" }),
    });
    assert.equal(shortOpen.ok, false);
    assert.ok(shortOpen.issues.some((issue) => issue.includes("минимум")));
  });
});

describe("DS-09.5: безопасность и разделение данных", () => {
  it("S-01: HTML и исполняемый код блокируются в условии, параметрах, подсказках и эталоне", () => {
    const quiz = fixture("quiz", "it.uxui");
    const variants: Array<[string, (copy: any) => void]> = [
      ["conditionPublic", (copy) => { copy.conditionPublic = "Пройди форму <script>alert(1)</script>"; }],
      ["params", (copy) => { copy.params.options[0].label = "<div>вариант</div>"; }],
      ["hints", (copy) => { copy.hints[0] = "нажми javascript:alert(1)"; }],
      ["answerKey", (copy) => { copy.answerKey.rationale = "<iframe src=x></iframe>"; }],
    ];
    for (const [name, mutate] of variants) {
      const result = validateLearningTask(mutateRaw(quiz, mutate));
      assert.equal(result.ok, false, name);
      assert.ok(result.codes.includes("UNSAFE_CONTENT"), name);
    }
    const responseWithScript = validateLearningResponse({
      task: validateLearningTask(fixture("open_solution", "it.uxui")).task!,
      raw: syntheticResponseEnvelope(fixture("open_solution", "it.uxui"), {
        text: "Ответ с <script>alert(1)</script> внутри длинного текста.",
      }),
    });
    assert.equal(responseWithScript.ok, false);
    assert.ok(responseWithScript.codes.includes("UNSAFE_CONTENT"));
  });

  it("S-02: эталон отделён от публичного задания и не попадает в ответ проверки", () => {
    for (const task of SYNTHETIC_COMPONENT_TASKS) {
      const valid = validateLearningTask(task);
      assert.equal(valid.ok, true, `${task.taskId}: ${valid.issues.join("; ")}`);
      const publicTask = preparePublicTask(task).publicTask!;
      assert.equal("answerKey" in publicTask, false, task.taskId);
      const publicJson = serializePublicTask(publicTask);
      assert.equal(publicJson.includes("answerKey"), false, task.taskId);
      for (const prose of answerKeyProse(task)) {
        assert.equal(publicJson.includes(prose), false, `${task.taskId}: эталон утёк в public`);
      }

      const evaluation = evaluateAttempt({
        task,
        rawResponse: syntheticCorrectEnvelope(task),
      });
      const evaluationJson = JSON.stringify(evaluation);
      assert.equal(evaluationJson.includes("answerKey"), false, task.taskId);
      for (const prose of answerKeyProse(task)) {
        assert.equal(evaluationJson.includes(prose), false, `${task.taskId}: эталон утёк в результат`);
      }
    }
  });

  it("S-03: утечка эталона в публичное поле блокируется", () => {
    const quiz = fixture("quiz", "it.uxui");
    const leaked = validateLearningTask(mutateRaw(quiz, (copy) => {
      copy.conditionPublic = `${copy.conditionPublic} ${copy.answerKey.rationale}`;
    }));
    assert.equal(leaked.ok, false);
    assert.ok(leaked.codes.includes("ANSWER_KEY_LEAK"));

    const reservedKey = validateLearningTask(mutateRaw(quiz, (copy) => {
      copy.params.answerKey = { correctOptionIds: ["opt-toggle"] };
    }));
    assert.equal(reservedKey.ok, false);
    assert.ok(reservedKey.codes.includes("PARAMS_INVALID"));
  });
});

describe("DS-09.5: политика автопроверки и открытое решение", () => {
  it("C-01: автопроверка только для детерминированных критериев; открытое решение уходит эксперту с рубрикой", () => {
    const open = validateLearningTask(fixture("open_solution", "it.uxui")).task!;
    assert.equal(open.format, "open_solution");
    const evaluation = evaluateAttempt({
      task: open,
      rawResponse: syntheticCorrectEnvelope(open),
      attemptNumber: 1,
    });
    assert.equal(evaluation.status, "pending_expert");
    assert.equal(evaluation.checkPolicy, "expert_rubric");
    assert.equal(evaluation.reviewRouting?.required, true);
    assert.equal(evaluation.reviewRouting?.reviewer, "expert");
    assert.deepEqual(
      evaluation.reviewRouting?.rubric.map((item) => item.code),
      ["R1", "R2", "R3"],
    );
    assert.deepEqual(evaluation.manualCriteria, ["C0", "C1", "C2"]);
    assert.equal(evaluation.checks[0]?.verdict, "pass");
    assert.equal(evaluation.checks[1]?.verdict, "not_auto");
    assert.equal(evaluation.retryAllowed, true);
    assert.equal(evaluation.supportLevel, "independent");

    const withHints = evaluateAttempt({
      task: open,
      rawResponse: syntheticCorrectEnvelope(open, 4),
    });
    assert.equal(withHints.supportLevel, "assisted");
    assert.equal(withHints.hintsUsed, 4);
  });

  it("C-02: открытое решение без экспертного режима или с недопустимым autoCheck блокируется", () => {
    const open = fixture("open_solution", "it.uxui");
    const autoOnly = validateLearningTask(mutateRaw(open, (copy) => {
      copy.criteria = [
        { code: "C1", statement: "Авто-критерий", checkModes: ["auto"], autoCheck: "response_within_limits" },
      ];
    }));
    assert.equal(autoOnly.ok, false);
    assert.ok(autoOnly.codes.includes("CHECK_POLICY_VIOLATION"));

    const wrongRule = validateLearningTask(mutateRaw(open, (copy) => {
      copy.criteria[1].checkModes = ["auto"];
      copy.criteria[1].autoCheck = "selection_matches_key";
    }));
    assert.equal(wrongRule.ok, false);
    assert.ok(wrongRule.codes.includes("CHECK_POLICY_VIOLATION"));
  });

  it("C-03: детерминированный формат требует autoCheck для auto-критерия", () => {
    const quiz = fixture("quiz", "it.uxui");
    const noRule = validateLearningTask(mutateRaw(quiz, (copy) => {
      delete copy.criteria[0].autoCheck;
    }));
    assert.equal(noRule.ok, false);
    assert.ok(noRule.codes.includes("CHECK_POLICY_VIOLATION"));

    const noAuto = validateLearningTask(mutateRaw(quiz, (copy) => {
      copy.criteria = [{ code: "C1", statement: "Ручной критерий", checkModes: ["expert"] }];
    }));
    assert.equal(noAuto.ok, false);
    assert.ok(noAuto.codes.includes("CHECK_POLICY_VIOLATION"));
  });
});

describe("DS-09.5: состояния, повторы и переиспользование", () => {
  it("F-01: для каждого формата есть синтетические примеры в двух профессиях", () => {
    for (const format of LEARNING_COMPONENT_FORMATS) {
      const tasks = syntheticTasksForFormat(format);
      assert.equal(tasks.length, 2, format);
      const uxui = fixture(format, "it.uxui");
      const graphic = fixture(format, "it.graphic");
      assert.equal(uxui.componentId, graphic.componentId, format);
      assert.equal(uxui.componentVersion, graphic.componentVersion, format);
      assert.equal(uxui.params.paramsVersion, graphic.params.paramsVersion, format);
      assert.equal(uxui.responseVersion, graphic.responseVersion, format);
      assert.equal(getComponentEntryForFormat(format).rendererKey, getComponentEntryForFormat(format).rendererKey);
      assert.notEqual(uxui.taskId, graphic.taskId);
      assert.notEqual(uxui.context.professionId, graphic.context.professionId);
      assert.notEqual(uxui.conditionPublic, graphic.conditionPublic);
      assert.equal(uxui.hints.length, 4);
      assert.equal(hintForLevel(uxui, 1), uxui.hints[0]);
      assert.equal(hintForLevel(uxui, 5), null);
      for (const task of [uxui, graphic]) {
        const result = validateLearningTask(task);
        assert.equal(result.ok, true, `${task.taskId}: ${result.issues.join("; ")}`);
      }
    }
  });

  it("F-02: верный ответ проходит, ошибочный даёт ошибку и повтор, альтернатива принимается", () => {
    const formats = LEARNING_COMPONENT_FORMATS.filter((format) => format !== "open_solution");
    for (const format of formats) {
      const task = fixture(format, "it.uxui");

      const correct = evaluateAttempt({ task, rawResponse: syntheticCorrectEnvelope(task) });
      assert.equal(correct.status, "passed", format);
      assert.equal(correct.checks.every((check) => check.verdict === "pass"), true, format);
      assert.equal(correct.manualCriteria.length, 0, format);
      assert.equal(correct.retryAllowed, true, format);

      const wrong = evaluateAttempt({ task, rawResponse: syntheticWrongEnvelope(task) });
      assert.equal(wrong.status, "failed", format);
      assert.ok(wrong.checks.some((check) => check.verdict === "fail"), format);
      assert.equal(wrong.feedbackTitle, "Ответ не прошёл проверку", format);

      const alternative = syntheticAlternativeEnvelope(task);
      if (format === "comparison" || format === "sequence") {
        assert.ok(alternative, format);
        const altEval = evaluateAttempt({ task, rawResponse: alternative });
        assert.equal(altEval.status, "passed", format);
      } else {
        assert.equal(alternative, null, format);
      }

      const invalid = evaluateAttempt({ task, rawResponse: syntheticInvalidEnvelope(task) });
      assert.equal(invalid.status, "invalid_response", format);
      assert.ok(invalid.issues.length > 0, format);

      const attempt = createAttemptRecord({ task, attemptNumber: 1, attemptId: "attempt-1" });
      assert.equal(attempt.status, "draft");
      const submitted = submitAttempt({
        task,
        attempt,
        rawResponse: syntheticWrongEnvelope(task, 2),
      });
      assert.equal(submitted.attempt.status, "auto_checked");
      assert.equal(submitted.evaluation.status, "failed");
      assert.equal(submitted.evaluation.supportLevel, "with_hint");
      assert.equal("answerKey" in submitted.attempt, false);
      const retried = retryAttempt({ task, previous: submitted.attempt, attemptId: "attempt-2" });
      assert.equal(retried.attemptNumber, 2);
      assert.equal(retried.status, "draft");
      assert.equal(retried.hintsUsed, 0);
      assert.equal(retried.response, null);
      assert.equal(retried.evaluation, null);
      assert.ok(task.taskId.startsWith("SYNTH-"));
    }
  });

  it("F-03: один и тот же синтетический пример доступен по ID и не зависит от отображения", () => {
    const task = syntheticTaskById("SYNTH-ERROR-UXUI-01");
    assert.ok(task);
    const publicTask = toPublicLearningTask(task!);
    assert.equal(publicTask.taskId, task!.taskId);
    assert.equal(publicTask.format, "error_finding");
    assert.equal(publicTask.context.professionLabel, "UX/UI-дизайнер");
    const second = syntheticTaskFor("error_finding", "it.graphic");
    assert.equal(second.componentId, publicTask.componentId);
  });
});

describe("DS-09.5: интеграция с контрактами DS-09.4", () => {
  function draftWithTask(task: LearningTaskDefinition) {
    const input = syntheticFocusInput(snapshot);
    const draft = syntheticFocusDraft(input) as any;
    draft.objective.criteria = deepClone(task.criteria);
    draft.task.criteria = deepClone(task.criteria);
    draft.task.componentRequest = componentRequestForLearningTask(task);
    draft.task.params = deepClone(task.params) as Record<string, unknown>;
    draft.task.conditionPublic = task.conditionPublic;
    draft.task.feedback = task.feedback;
    draft.task.materials = [...task.materials];
    draft.task.hints = {
      H1: task.hints[0]!,
      H2: task.hints[1]!,
      H3: task.hints[2]!,
      H4: task.hints[3]!,
    };
    draft.task.answerKey = {
      storedSeparately: true,
      value: answerKeyJsonForGenerator(task.answerKey),
    };
    const criterionCodes = task.criteria.map((criterion) => criterion.code);
    draft.task.testExamples = {
      correct: {
        answer: "Верный ответ по условию",
        expected: "pass",
        criteria: criterionCodes,
        explanation: "Проходит все критерии.",
      },
      alternative: {
        answer: "Допустимый альтернативный ответ",
        expected: "accept_alternative",
        criteria: criterionCodes,
        explanation: "Альтернатива проходит критерии.",
      },
      wrong: {
        answer: "Ошибочный ответ",
        expected: "fail",
        criteria: [criterionCodes[0] ?? "C1"],
        explanation: "Не проходит критерий.",
      },
    };
    return { input, draft };
  }

  it("I-01: валидное задание DS-09.5 проходит проверку 09.4 без изменения политики", () => {
    const task = fixture("quiz", "it.uxui");
    const { input, draft } = draftWithTask(task);
    const result = validateGeneratorOutput({ raw: draft, input, authority, tracked: snapshot });
    assert.equal(result.parsed !== null, true, result.issues.join("; "));
    assert.equal(result.valid, true, result.issues.join("; "));
    assert.equal(result.blockingReasons.includes("SCHEMA_INVALID"), false);
    assert.equal(result.blockingReasons.includes("SAFETY_FAIL"), false);
    assert.equal(result.blockingReasons.includes("LEAK_ANSWER"), false);

    const extracted = learningTaskFromGeneratorOutput({ output: result.parsed!, professionId: "it.uxui" });
    assert.equal(extracted.ok, true);
    if (extracted.ok) {
      const registry = validateGeneratorTaskRegistry({ output: result.parsed!, professionId: "it.uxui" });
      assert.equal(registry.valid, true, registry.issues.join("; "));
    }
  });

  it("I-02: неизвестные версии, параметры, HTML и утечка блокируются на уровне 09.4", () => {
    const task = fixture("quiz", "it.uxui");

    const badVersion = draftWithTask(task);
    (badVersion.draft.task.componentRequest as Record<string, unknown>).componentVersion = 2;
    const versionResult = validateGeneratorOutput({ raw: badVersion.draft, input: badVersion.input, authority, tracked: snapshot });
    assert.equal(versionResult.valid, false);
    assert.ok(versionResult.blockingReasons.includes("SCHEMA_INVALID"));

    const badParams = draftWithTask(task);
    (badParams.draft.task.params as Record<string, unknown>).paramsVersion = "ds09.5-quiz-params/0";
    const paramsResult = validateGeneratorOutput({ raw: badParams.draft, input: badParams.input, authority, tracked: snapshot });
    assert.equal(paramsResult.valid, false);
    assert.ok(paramsResult.blockingReasons.includes("SCHEMA_INVALID"));

    const badMarkup = draftWithTask(task);
    (badMarkup.draft.task.params as Record<string, unknown>).question = "<script>alert(1)</script>";
    const markupResult = validateGeneratorOutput({ raw: badMarkup.draft, input: badMarkup.input, authority, tracked: snapshot });
    assert.equal(markupResult.valid, false);
    assert.ok(markupResult.blockingReasons.includes("SAFETY_FAIL"));

    const leak = draftWithTask(task);
    leak.draft.task.conditionPublic = `${leak.draft.task.conditionPublic} ${answerKeyProse(task)[0] ?? ""}`;
    const leakResult = validateGeneratorOutput({ raw: leak.draft, input: leak.input, authority, tracked: snapshot });
    assert.equal(leakResult.valid, false);
    assert.ok(leakResult.blockingReasons.includes("LEAK_ANSWER"));
  });

  it("I-03: минимальный формат 09.4 с componentId=null продолжает проходить", () => {
    const input = syntheticFocusInput(snapshot);
    const draft = syntheticFocusDraft(input);
    const result = validateGeneratorOutput({ raw: draft, input, authority, tracked: snapshot });
    assert.equal(result.parsed !== null, true, result.issues.join("; "));
    assert.equal(result.valid, true, result.issues.join("; "));
  });
});

describe("DS-09.5: UI и локальный стенд без утечки эталона", () => {
  it("UI-01: компонент не импортирует эталон и не использует произвольный HTML", async () => {
    const component = await readFile("apps/web/src/components/learning/LearningTask.tsx", "utf8");
    assert.equal(component.includes("dangerouslySetInnerHTML"), false);
    assert.equal(component.includes("learning-components/fixtures"), false);
    assert.equal(component.includes("learning-components/attempts"), false);
    assert.equal(component.includes("learning-components/validation"), false);
    assert.ok(component.includes('role="alert"'));
    assert.ok(component.includes('aria-live="polite"'));
    assert.ok(component.includes("Показать подсказку"));
    assert.ok(component.includes("Попробовать снова"));
    assert.ok(component.includes("Отправить эксперту"));
  });

  it("UI-02: CSS-модуль даёт фокус, мобильные цели и альтернативу перетаскиванию", async () => {
    const css = await readFile("apps/web/src/components/learning/LearningTask.module.css", "utf8");
    assert.ok(css.includes(":focus-visible"));
    assert.ok(css.includes(":focus"));
    assert.ok(css.includes("@media (max-width: 640px)"));
    assert.ok(css.includes("min-height: 44px"));
    assert.ok(css.includes(".dragHandle"));
    assert.ok(css.includes(".moveButtons"));
    const globalCss = await readFile("apps/web/src/app/globals.css", "utf8");
    assert.equal(globalCss.includes("LearningTask"), false);
  });

  it("UI-03: стенд закрыт в production и без явного флага, эталон не уходит клиенту", async () => {
    const page = await readFile("apps/web/src/app/dev/learning-components/page.tsx", "utf8");
    assert.ok(page.includes("NODE_ENV"));
    assert.ok(page.includes("LEARNING_STAND"));
    assert.ok(page.includes("notFound()"));
    assert.ok(page.includes("toPublicLearningTask"));
    assert.equal(page.includes("answerKey"), false);
    const action = await readFile("apps/web/src/app/dev/learning-components/actions.ts", "utf8");
    assert.ok(action.includes("ensureStandEnabled"));
    assert.ok(action.includes("evaluateAttempt"));
    assert.equal(action.includes("fetch("), false);
    assert.equal(action.includes("process.env."), true);
    const shell = await readFile("apps/web/src/components/AppShell.tsx", "utf8");
    assert.ok(shell.includes("/dev/learning-components"));
  });
});
