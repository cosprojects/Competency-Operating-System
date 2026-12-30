import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { describe, it } from "node:test";
import {
  BRANCH_REASON_CODE,
  SELECTION_DECISION_VERSION,
  SELECTION_ENGINE_MODULE,
  SELECTION_POLICY,
  SELECTION_POLICY_VERSION,
  SELECTION_REASON_CODES,
  cloneSelectionInput,
  getSelectionPolicySnapshot,
  parseSelectionInput,
  selectNextLearningObjective,
  selectNextLearningObjectiveSafe,
  dueRetentionWindow,
  syntheticAttempt,
  syntheticObjective,
  syntheticRetryAttempt,
  syntheticReview,
  syntheticSelectionInput,
  syntheticTaskCandidate,
  syntheticTaskOf,
  type SelectionInput,
  type SelectionReasonCode,
} from "../src/methodology/v1/learning-selection/index.ts";
import { validateLearningTask } from "../src/methodology/v1/learning-components/validation.ts";
import type {
  LearningAttemptRecord,
  LearningTaskDefinition,
} from "../src/methodology/v1/learning-components/types.ts";
import { objectiveOutputSchema } from "../src/methodology/v1/learning-automation/schemas.ts";
import { COMPONENT_REGISTRY_VERSION } from "../src/methodology/v1/learning-components/constants.ts";

const ATT_1 = "2026-12-26T10:00:00.000Z";
const ATT_2 = "2026-12-27T10:00:00.000Z";
const ATT_3 = "2026-12-28T10:00:00.000Z";

function fresh(
  profession: "it.uxui" | "it.graphic" = "it.uxui",
  options: {
    computedAt?: string;
    availableTimeMinutes?: number;
    includeSecondary?: boolean;
    objectivePriority?: number;
  } = {},
): SelectionInput {
  return cloneSelectionInput(syntheticSelectionInput(profession, options));
}

function ids(profession: "it.uxui" | "it.graphic") {
  if (profession === "it.uxui") {
    return {
      primaryObjective: "SYNTH-OBJ-UXUI-FOCUS",
      secondaryObjective: "SYNTH-OBJ-UXUI-COLOR",
      diagnostic: "SYNTH-QUIZ-UXUI-DIAG",
      practice: "SYNTH-QUIZ-UXUI-PRAC",
      practice2: "SYNTH-COMPARISON-UXUI-PRAC",
      transfer: "SYNTH-ERROR-UXUI-TRANSFER",
      retention: "SYNTH-SEQUENCE-UXUI-RETENTION",
      secondaryDiagnostic: "SYNTH-COMPARISON-UXUI-COLOR-DIAG",
    };
  }
  return {
    primaryObjective: "SYNTH-OBJ-GRAPHIC-CONTRAST",
    secondaryObjective: "SYNTH-OBJ-GRAPHIC-COLOR",
    diagnostic: "SYNTH-QUIZ-GRAPHIC-DIAG",
    practice: "SYNTH-QUIZ-GRAPHIC-PRAC",
    practice2: "SYNTH-COMPARISON-GRAPHIC-PRAC",
    transfer: "SYNTH-ERROR-GRAPHIC-TRANSFER",
    retention: "SYNTH-SEQUENCE-GRAPHIC-RETENTION",
    secondaryDiagnostic: "SYNTH-COMPARISON-GRAPHIC-COLOR-DIAG",
  };
}

function taskCandidateRecord(
  input: SelectionInput,
  taskId: string,
  taskVersion = 1,
): Record<string, unknown> {
  const candidate = input.tasks.find((item) => {
    const task = item.task as Record<string, unknown> | null;
    return task?.taskId === taskId && task?.taskVersion === taskVersion;
  });
  assert.ok(candidate, `Нет задания ${taskId}@v${taskVersion}`);
  return candidate as unknown as Record<string, unknown>;
}

function taskDefinition(input: SelectionInput, taskId: string, version = 1): LearningTaskDefinition {
  return syntheticTaskOf(input, taskId, version);
}

function objectiveRecord(input: SelectionInput, objectiveId: string): Record<string, unknown> {
  const candidate = input.objectives.find((item) => {
    if (!item.objective || typeof item.objective !== "object") return false;
    return (item.objective as Record<string, unknown>).objectiveId === objectiveId;
  });
  assert.ok(candidate, `Нет цели ${objectiveId}`);
  return candidate as unknown as Record<string, unknown>;
}

function objectiveOutputRecord(input: SelectionInput, objectiveId: string): Record<string, unknown> {
  const candidate = objectiveRecord(input, objectiveId);
  return candidate.objective as Record<string, unknown>;
}

function addTaskCandidate(
  input: SelectionInput,
  params: Parameters<typeof syntheticTaskCandidate>[0],
): LearningTaskDefinition {
  const candidate = syntheticTaskCandidate(params);
  input.tasks.push(candidate as unknown as SelectionInput["tasks"][number]);
  input.reviews.push(
    syntheticReview({
      targetKind: "task",
      targetId: candidate.task.taskId,
      targetVersion: candidate.task.taskVersion,
    }) as unknown as SelectionInput["reviews"][number],
  );
  return candidate.task;
}

function removeTask(input: SelectionInput, taskId: string, version = 1): void {
  input.tasks = input.tasks.filter((item) => {
    const task = item.task as Record<string, unknown> | null;
    return !(task?.taskId === taskId && task?.taskVersion === version);
  }) as SelectionInput["tasks"];
  input.reviews = input.reviews.filter(
    (review) =>
      !(review.targetKind === "task" && review.targetId === taskId && review.targetVersion === version),
  ) as SelectionInput["reviews"];
}

function mutateTask(
  input: SelectionInput,
  taskId: string,
  mutator: (task: Record<string, unknown>) => void,
  version = 1,
): void {
  const candidate = taskCandidateRecord(input, taskId, version);
  const task = candidate.task as Record<string, unknown>;
  mutator(task);
}

function reviewReasons(input: SelectionInput, objectiveId: string): SelectionReasonCode[] {
  const decision = selectNextLearningObjective(input);
  return (
    decision.audit.objectives.find((entry) => entry.objectiveId === objectiveId)
      ?.reasonCodes ?? []
  );
}

function allResultText(decision: ReturnType<typeof selectNextLearningObjective>): string {
  return JSON.stringify(decision);
}

describe("DS-09.6: версия, политика и строгий вход", () => {
  it("P-01: политика версионирована, детерминирована и без LLM/сети", async () => {
    assert.equal(SELECTION_POLICY_VERSION, "ds09.6-policy/1.0");
    assert.equal(SELECTION_DECISION_VERSION, "ds09.6-decision/1");
    assert.equal(SELECTION_ENGINE_MODULE.deterministic, true);
    assert.equal(SELECTION_ENGINE_MODULE.llmCalls, false);
    assert.equal(SELECTION_ENGINE_MODULE.networkCalls, false);
    assert.ok(SELECTION_POLICY.branchPriority.expert_review > SELECTION_POLICY.branchPriority.resume_draft);
    assert.ok(SELECTION_POLICY.branchPriority.resume_draft > SELECTION_POLICY.branchPriority.cold_start);
    assert.equal(SELECTION_POLICY.branchPriority.transfer > SELECTION_POLICY.branchPriority.cold_start, true);
    assert.deepEqual(getSelectionPolicySnapshot().branchPriority, SELECTION_POLICY.branchPriority);
    assert.equal(SELECTION_POLICY.safety.allowUnconfirmedMaterials, false);
    assert.equal(SELECTION_POLICY.defaultRetentionHypothesis.status, "hypothesis");
    const engineSource = await readFile(
      "src/methodology/v1/learning-selection/engine.ts",
      "utf8",
    );
    const historySource = await readFile(
      "src/methodology/v1/learning-selection/history.ts",
      "utf8",
    );
    for (const source of [engineSource, historySource]) {
      assert.equal(source.includes("fetch("), false);
      assert.equal(source.includes("Date.now"), false);
      assert.equal(source.includes("Math.random"), false);
      assert.equal(source.includes("deepseek"), false);
    }
  });

  it("P-02: вход строгий — дата, время, версии, будущее и лишние поля отклоняются", () => {
    const valid = fresh();
    assert.equal(parseSelectionInput(valid).ok, true);

    const noDate = cloneSelectionInput(valid) as unknown as Record<string, unknown>;
    delete noDate.computedAt;
    assert.equal(parseSelectionInput(noDate).ok, false);

    const badVersion = { ...cloneSelectionInput(valid), schemaVersion: "ds09.6-input/999" };
    assert.equal(parseSelectionInput(badVersion).ok, false);

    const badTime = { ...cloneSelectionInput(valid), availableTimeMinutes: -1 };
    assert.equal(parseSelectionInput(badTime).ok, false);

    const badDate = { ...cloneSelectionInput(valid), computedAt: "2026-12-29 12:00:00" };
    assert.equal(parseSelectionInput(badDate).ok, false);

    const extraField = { ...cloneSelectionInput(valid), email: "person@example.test" };
    assert.equal(parseSelectionInput(extraField).ok, false);

    const badGrade = { ...cloneSelectionInput(valid), targetGrade: { gradeId: "designer", level: 9 } };
    assert.equal(parseSelectionInput(badGrade).ok, false);

    const badSelf = {
      ...cloneSelectionInput(valid),
      selfAssessment: { value: "Иван", scale: "1-5" },
    };
    assert.equal(parseSelectionInput(badSelf).ok, false);

    const futureAttempt = cloneSelectionInput(valid);
    futureAttempt.attempts.push({
      attemptId: "FUTURE-1",
      taskId: ids("it.uxui").practice,
      taskVersion: 1,
      taskFormat: "quiz",
      componentId: "learning-quiz",
      componentVersion: 1,
      paramsVersion: "x",
      responseVersion: "y",
      attemptNumber: 1,
      hintsUsed: 0,
      response: null,
      status: "draft",
      evaluation: null,
      createdAt: "2027-01-01T00:00:00.000Z",
      updatedAt: "2027-01-01T00:00:00.000Z",
    });
    const futureResult = parseSelectionInput(futureAttempt);
    assert.equal(futureResult.ok, false);
    if (!futureResult.ok) {
      assert.ok(futureResult.issues.some((issue) => issue.includes("computedAt")));
    }

    const duplicateWindows = {
      ...cloneSelectionInput(valid),
      intervalPolicy: {
        hypothesisId: "dup",
        windowsDays: [1, 1, 7],
        status: "hypothesis",
        source: "test",
      },
    };
    assert.equal(parseSelectionInput(duplicateWindows).ok, false);

    const safe = selectNextLearningObjectiveSafe(extraField);
    assert.equal(safe.ok, false);
    if (!safe.ok) assert.ok(safe.issues.length > 0);
  });
});

describe("DS-09.6: холодный старт, черновик, ошибки и подсказки", () => {
  it("B-01: холодный старт в двух профессиях выбирает диагностику и не меняет самооценку/грейд", () => {
    for (const profession of ["it.uxui", "it.graphic"] as const) {
      const input = fresh(profession);
      const idSet = ids(profession);
      const decision = selectNextLearningObjective(input);
      assert.equal(decision.outcome, "selected");
      assert.ok(decision.selected);
      assert.equal(decision.selected.branch, "cold_start");
      assert.equal(decision.selected.objectiveId, idSet.primaryObjective);
      assert.equal(decision.selected.taskId, idSet.diagnostic);
      assert.equal(decision.selected.durationMinutes, 5);
      assert.equal(decision.selected.expertReviewRequired, false);
      assert.equal(decision.reasonCodes.includes("COLD_START"), true);
      assert.equal(decision.reasonCodes.includes("BRANCH_COLD_START"), true);
      assert.equal(decision.reasonCodes.includes("SELF_ASSESSMENT_UNCHANGED"), true);
      assert.equal(decision.reasonCodes.includes("GRADE_UNCHANGED"), true);
      assert.deepEqual(decision.unchangedState.selfAssessment, input.selfAssessment);
      assert.deepEqual(decision.unchangedState.grade, input.currentGrade);
      assert.equal(decision.unchangedState.changed.selfAssessment, false);
      assert.equal(decision.unchangedState.changed.grade, false);
      assert.equal(decision.safety.answerKeyIncluded, false);
      assert.equal(decision.safety.personalDataIncluded, false);
      assert.equal(decision.safety.unconfirmedMaterialsAllowed, false);
      assert.ok(decision.explanation.length <= 700);
      assert.equal(decision.policyVersion, SELECTION_POLICY_VERSION);
      const serialized = allResultText(decision);
      assert.equal(serialized.includes("\"answerKey\":"), false);
      assert.equal(serialized.includes("referenceSolution"), false);
      assert.equal(serialized.includes("correctOptionIds"), false);
      assert.equal(serialized.includes("rationale"), false);
      assert.ok(decision.selected.publicTask);
      assert.equal("answerKey" in (decision.selected.publicTask as unknown as Record<string, unknown>), false);
      // Самооценка 4 не считается доказательством: при отсутствии попыток всё равно холодный старт.
      assert.equal(decision.evidence.confirmed.some((fact) => fact.code === "ATTEMPT_INDEPENDENT_PASSED"), false);
    }
  });

  it("B-02: черновик возобновляется и не считается самостоятельным успехом", () => {
    for (const profession of ["it.uxui", "it.graphic"] as const) {
      const input = fresh(profession);
      const idSet = ids(profession);
      const practiceTask = taskDefinition(input, idSet.practice);
      input.attempts.push(
        syntheticAttempt({
          task: practiceTask,
          kind: "draft",
          at: ATT_3,
          attemptId: "ATT-DRAFT",
        }) as unknown as SelectionInput["attempts"][number],
      );
      const decision = selectNextLearningObjective(input);
      assert.ok(decision.selected);
      assert.equal(decision.selected.branch, "resume_draft");
      assert.equal(decision.selected.taskId, idSet.practice);
      assert.equal(decision.reasonCodes.includes("DRAFT_RESUMED"), true);
      const draftFact = decision.evidence.confirmed.find((fact) => fact.code === "DRAFT_ATTEMPT");
      assert.ok(draftFact);
      assert.equal(
        decision.evidence.confirmed.some((fact) => fact.code === "ATTEMPT_INDEPENDENT_PASSED"),
        false,
      );
      assert.equal(decision.evidence.confirmed.some((fact) => fact.statement.includes("засчитана самостоятельно")), false);
    }
  });

  it("B-03: недоступный черновик фиксируется и не блокирует допустимую ветку", () => {
    const input = fresh("it.uxui", { includeSecondary: false });
    const idSet = ids("it.uxui");
    const practiceTask = taskDefinition(input, idSet.practice);
    input.attempts.push(
      syntheticAttempt({
        task: practiceTask,
        kind: "draft",
        at: ATT_3,
        attemptId: "ATT-DRAFT-MISSING",
      }) as unknown as SelectionInput["attempts"][number],
    );
    input.reviews = input.reviews.filter(
      (review) =>
        !(
          review.targetKind === "task" &&
          review.targetId === ids("it.uxui").practice &&
          review.targetVersion === 1
        ),
    ) as SelectionInput["reviews"];
    const decision = selectNextLearningObjective(input);
    assert.equal(decision.outcome, "selected");
    assert.ok(decision.selected);
    assert.equal(decision.selected.branch, "cold_start");
    assert.equal(decision.selected.taskId, idSet.diagnostic);
    assert.equal(decision.reasonCodes.includes("DRAFT_TASK_UNAVAILABLE"), true);
    const taskAudit = decision.audit.tasks.find((item) => item.taskId === idSet.practice);
    assert.ok(taskAudit);
    assert.equal(taskAudit.reasonCodes.includes("REVIEW_MISSING"), true);
  });

  it("B-04: повтор ошибки ведёт на практику другого задания, а не на повтор подсказки", () => {
    for (const profession of ["it.uxui", "it.graphic"] as const) {
      const input = fresh(profession);
      const idSet = ids(profession);
      const practiceTask = taskDefinition(input, idSet.practice);
      const first = syntheticAttempt({
        task: practiceTask,
        kind: "wrong",
        at: ATT_2,
        attemptNumber: 1,
        attemptId: "ATT-WRONG-1",
      });
      const second = syntheticRetryAttempt({
        task: practiceTask,
        previous: first,
        kind: "wrong",
        at: ATT_3,
        attemptId: "ATT-WRONG-2",
      });
      input.attempts.push(
        first as unknown as SelectionInput["attempts"][number],
        second as unknown as SelectionInput["attempts"][number],
      );
      const decision = selectNextLearningObjective(input);
      assert.ok(decision.selected);
      assert.equal(decision.selected.branch, "repeat_error");
      assert.equal(decision.selected.objectiveId, idSet.primaryObjective);
      assert.equal(decision.selected.taskId, idSet.practice2);
      assert.equal(decision.selected.taskId === idSet.practice, false);
      assert.equal(decision.reasonCodes.includes("REPEATED_ERROR"), true);
      assert.equal(decision.reasonCodes.includes("BRANCH_REPEATED_ERROR"), true);
      assert.equal(decision.reasonCodes.includes("HINT_NOT_INDEPENDENT"), false);
      const failedFacts = decision.evidence.confirmed.filter((fact) => fact.code === "ATTEMPT_FAILED");
      assert.equal(failedFacts.length, 2);
    }
  });

  it("B-05: одна ошибка — повторная практика, три повтора ошибки — экспертная эскалация", () => {
    const input = fresh("it.uxui", { includeSecondary: false });
    const idSet = ids("it.uxui");
    const practiceTask = taskDefinition(input, idSet.practice);
    const first = syntheticAttempt({
      task: practiceTask,
      kind: "wrong",
      at: ATT_2,
      attemptNumber: 1,
      attemptId: "ATT-ONE",
    });
    input.attempts.push(first as unknown as SelectionInput["attempts"][number]);
    let decision = selectNextLearningObjective(input);
    assert.ok(decision.selected);
    assert.equal(decision.selected.branch, "practice");
    assert.equal(decision.reasonCodes.includes("RETRY_AFTER_ERROR"), true);
    assert.equal(decision.reasonCodes.includes("REPEATED_ERROR"), false);

    const escalated = fresh("it.uxui", { includeSecondary: false });
    const second = syntheticRetryAttempt({
      task: practiceTask,
      previous: first,
      kind: "wrong",
      at: ATT_3,
      attemptId: "ATT-TWO",
    });
    const third = syntheticRetryAttempt({
      task: practiceTask,
      previous: second,
      kind: "wrong",
      at: "2026-12-28T11:00:00.000Z",
      attemptId: "ATT-THREE",
    });
    escalated.attempts.push(
      first as unknown as SelectionInput["attempts"][number],
      second as unknown as SelectionInput["attempts"][number],
      third as unknown as SelectionInput["attempts"][number],
    );
    decision = selectNextLearningObjective(escalated);
    assert.equal(decision.outcome, "await_expert_review");
    assert.equal(decision.selected, null);
    assert.equal(decision.reasonCodes.includes("REPEATED_ERROR_ESCALATION"), true);
    assert.equal(decision.reasonCodes.includes("EXPERT_REVIEW_PENDING"), true);
    assert.equal(decision.reasonCodes.includes("AWAITING_EXPERT_REVIEW"), true);

    const explicitErrors = fresh("it.uxui", { includeSecondary: false });
    explicitErrors.errors.push(
      {
        errorId: "ERR-1",
        objectiveId: idSet.primaryObjective,
        code: "FOCUS-HOVER",
        occurredAt: ATT_2,
      },
      {
        errorId: "ERR-2",
        objectiveId: idSet.primaryObjective,
        code: "FOCUS-HOVER",
        occurredAt: ATT_3,
      },
    );
    decision = selectNextLearningObjective(explicitErrors);
    assert.ok(decision.selected);
    assert.equal(decision.selected.branch, "repeat_error");
    assert.equal(decision.reasonCodes.includes("REPEATED_ERROR"), true);
    assert.equal(decision.evidence.confirmed.filter((fact) => fact.code === "ERROR_EVENT").length, 2);
  });

  it("B-06: подсказка не считается самостоятельным успехом, нужен повтор без подсказки", () => {
    for (const profession of ["it.uxui", "it.graphic"] as const) {
      const input = fresh(profession);
      const idSet = ids(profession);
      const practiceTask = taskDefinition(input, idSet.practice);
      input.attempts.push(
        syntheticAttempt({
          task: practiceTask,
          kind: "correct",
          hintsUsed: 2,
          at: ATT_3,
          attemptId: "ATT-HINT",
        }) as unknown as SelectionInput["attempts"][number],
      );
      const decision = selectNextLearningObjective(input);
      assert.ok(decision.selected);
      assert.equal(decision.selected.branch, "retry_without_hint");
      assert.equal(decision.selected.objectiveId, idSet.primaryObjective);
      assert.equal(decision.reasonCodes.includes("HINT_NOT_INDEPENDENT"), true);
      assert.equal(decision.reasonCodes.includes("HINT_RECORDED_NOT_SUCCESS"), true);
      assert.equal(decision.reasonCodes.includes("INDEPENDENT_SUCCESS_CONFIRMED"), false);
      const fact = decision.evidence.confirmed.find((item) => item.code === "ATTEMPT_PASSED_WITH_HINT");
      assert.ok(fact);
      assert.equal(fact.statement.includes("самостоятельный успех не подтверждён"), true);
    }
  });

  it("B-07: H4 даёт assisted, а отдельное событие подсказки тоже отменяет самостоятельность", () => {
    const input = fresh("it.uxui", { includeSecondary: false });
    const idSet = ids("it.uxui");
    const practiceTask = taskDefinition(input, idSet.practice);
    input.attempts.push(
      syntheticAttempt({
        task: practiceTask,
        kind: "correct",
        hintsUsed: 4,
        at: ATT_3,
        attemptId: "ATT-H4",
      }) as unknown as SelectionInput["attempts"][number],
    );
    let decision = selectNextLearningObjective(input);
    assert.ok(decision.selected);
    assert.equal(decision.selected.branch, "retry_without_hint");
    assert.equal(decision.evidence.confirmed.some((fact) => fact.statement.includes("уровень 4")), true);

    const withHintEvent = fresh("it.uxui", { includeSecondary: false });
    withHintEvent.hints.push({
      hintId: "HINT-EVENT-1",
      objectiveId: idSet.primaryObjective,
      taskId: idSet.practice,
      taskVersion: 1,
      level: 2,
      usedAt: "2026-12-28T09:00:00.000Z",
    });
    withHintEvent.attempts.push(
      syntheticAttempt({
        task: taskDefinition(withHintEvent, idSet.practice),
        kind: "correct",
        hintsUsed: 0,
        at: ATT_3,
        attemptId: "ATT-HINT-EVENT",
      }) as unknown as SelectionInput["attempts"][number],
    );
    decision = selectNextLearningObjective(withHintEvent);
    assert.ok(decision.selected);
    assert.equal(decision.selected.branch, "retry_without_hint");
    assert.equal(decision.reasonCodes.includes("HINT_NOT_INDEPENDENT"), true);
  });
});

describe("DS-09.6: самостоятельное решение, перенос, закрепление и эксперт", () => {
  it("B-08: самостоятельная практика ведёт к переносу в новый контекст", () => {
    for (const profession of ["it.uxui", "it.graphic"] as const) {
      const input = fresh(profession);
      const idSet = ids(profession);
      const practiceTask = taskDefinition(input, idSet.practice);
      input.attempts.push(
        syntheticAttempt({
          task: practiceTask,
          kind: "correct",
          at: ATT_3,
          attemptId: "ATT-PRACTICE-PASS",
        }) as unknown as SelectionInput["attempts"][number],
      );
      const decision = selectNextLearningObjective(input);
      assert.ok(decision.selected);
      assert.equal(decision.selected.branch, "transfer");
      assert.equal(decision.selected.objectiveId, idSet.primaryObjective);
      assert.equal(decision.selected.taskId, idSet.transfer);
      assert.equal(decision.reasonCodes.includes("INDEPENDENT_SUCCESS_CONFIRMED"), true);
      assert.equal(decision.reasonCodes.includes("BRANCH_TRANSFER"), true);
      assert.equal(decision.evidence.confirmed.some((fact) => fact.code === "ATTEMPT_INDEPENDENT_PASSED"), true);
      const baseContext =
        profession === "it.uxui" ? "PRJ-CTX-UXUI-FORM" : "PRJ-CTX-GRAPHIC-PORTFOLIO";
      const transferContext =
        profession === "it.uxui" ? "PRJ-CTX-UXUI-TRANSFER" : "PRJ-CTX-GRAPHIC-TRANSFER";
      assert.equal(decision.selected.publicTask.context.contextId, transferContext);
      assert.equal(
        (decision.selected.publicTask.context.contextId as string) === (baseContext as string),
        false,
      );
    }
  });

  it("B-09: перенос в том же контексте отклоняется, а отсутствие задания переноса блокирует цель", () => {
    const sameContext = fresh("it.uxui", { includeSecondary: false });
    const idSet = ids("it.uxui");
    const practiceTask = taskDefinition(sameContext, idSet.practice);
    sameContext.attempts.push(
      syntheticAttempt({
        task: practiceTask,
        kind: "correct",
        at: ATT_3,
        attemptId: "ATT-PRACTICE-PASS",
      }) as unknown as SelectionInput["attempts"][number],
    );
    mutateTask(sameContext, idSet.transfer, (task) => {
      (task.context as Record<string, unknown>).contextId = "PRJ-CTX-UXUI-FORM";
    });
    let decision = selectNextLearningObjective(sameContext);
    assert.equal(decision.outcome, "no_action");
    assert.equal(decision.reasonCodes.includes("NO_AVAILABLE_TASK"), true);
    assert.equal(decision.reasonCodes.includes("TRANSFER_TASK_UNAVAILABLE"), true);
    const transferAudit = decision.audit.tasks.find((item) => item.taskId === idSet.transfer);
    assert.ok(transferAudit);
    assert.equal(transferAudit.reasonCodes.includes("TRANSFER_CONTEXT_NOT_NEW"), true);

    const noTask = fresh("it.uxui", { includeSecondary: false });
    const noTaskPractice = taskDefinition(noTask, idSet.practice);
    noTask.attempts.push(
      syntheticAttempt({
        task: noTaskPractice,
        kind: "correct",
        at: ATT_3,
        attemptId: "ATT-PRACTICE-PASS",
      }) as unknown as SelectionInput["attempts"][number],
    );
    removeTask(noTask, idSet.transfer);
    decision = selectNextLearningObjective(noTask);
    assert.equal(decision.outcome, "no_action");
    assert.equal(decision.reasonCodes.includes("TRANSFER_TASK_UNAVAILABLE"), true);
  });

  it("B-10: после переноса окно D1 — гипотеза интервалов, а не подтверждённое сохранение", () => {
    for (const profession of ["it.uxui", "it.graphic"] as const) {
      const input = fresh(profession, { computedAt: "2026-12-29T12:00:00.000Z" });
      const idSet = ids(profession);
      input.attempts.push(
        syntheticAttempt({
          task: taskDefinition(input, idSet.practice),
          kind: "correct",
          at: "2026-12-25T10:00:00.000Z",
          attemptId: "ATT-PRACTICE",
        }) as unknown as SelectionInput["attempts"][number],
        syntheticAttempt({
          task: taskDefinition(input, idSet.transfer),
          kind: "correct",
          at: "2026-12-27T10:00:00.000Z",
          attemptId: "ATT-TRANSFER",
        }) as unknown as SelectionInput["attempts"][number],
      );
      const decision = selectNextLearningObjective(input);
      assert.ok(decision.selected);
      assert.equal(decision.selected.branch, "consolidation");
      assert.equal(decision.selected.taskId, idSet.retention);
      assert.equal(decision.reasonCodes.includes("INTERVAL_HYPOTHESIS_NOT_CONFIRMED"), true);
      assert.equal(decision.reasonCodes.includes("CONSOLIDATION_DUE_HYPOTHESIS"), true);
      assert.equal(decision.reasonCodes.includes("RETENTION_WINDOW_DUE"), true);
      assert.equal(decision.explanation.includes("гипотеза"), true);
      const intervalHypothesis = decision.evidence.hypotheses.find(
        (item) => item.hypothesisId === "ds09.2-d1-d7-d30",
      );
      assert.ok(intervalHypothesis);
      assert.equal(intervalHypothesis.status, "hypothesis");
      assert.deepEqual(intervalHypothesis.windowsDays, [1, 7, 30]);
      const retentionHypothesis = decision.evidence.hypotheses.find(
        (item) => item.hypothesisId === "retention-window-hypothesis",
      );
      assert.ok(retentionHypothesis);
      assert.equal(retentionHypothesis.status, "hypothesis");
      assert.equal(
        decision.evidence.confirmed.some(
          (fact) =>
            fact.statement.toLowerCase().includes("сохранение подтверждено") ||
            fact.statement.toLowerCase().includes("retention_confirmed"),
        ),
        false,
      );
      assert.equal(decision.evidence.hypotheses.every((item) => item.status === "hypothesis"), true);
    }
  });

  it("B-11: без наступившего окна цель освоена и не выбирается повторно", () => {
    const input = fresh("it.uxui", {
      includeSecondary: false,
      computedAt: "2026-12-27T12:00:00.000Z",
    });
    const idSet = ids("it.uxui");
    input.attempts.push(
      syntheticAttempt({
        task: taskDefinition(input, idSet.practice),
        kind: "correct",
        at: "2026-12-27T09:00:00.000Z",
        attemptId: "ATT-PRACTICE",
      }) as unknown as SelectionInput["attempts"][number],
      syntheticAttempt({
        task: taskDefinition(input, idSet.transfer),
        kind: "correct",
        at: "2026-12-27T10:00:00.000Z",
        attemptId: "ATT-TRANSFER",
      }) as unknown as SelectionInput["attempts"][number],
    );
    const decision = selectNextLearningObjective(input);
    assert.equal(decision.outcome, "no_action");
    assert.equal(decision.reasonCodes.includes("ALL_OBJECTIVES_MASTERED"), true);
    const objectiveAudit = decision.audit.objectives.find(
      (item) => item.objectiveId === idSet.primaryObjective,
    );
    assert.ok(objectiveAudit);
    assert.equal(objectiveAudit.reasonCodes.includes("OBJECTIVE_MASTERED"), true);
    assert.equal(objectiveAudit.reasonCodes.includes("RETENTION_NOT_DUE"), true);
  });

  it("B-12: после D1 следующее окно D7 снова требует закрепления по гипотезе", () => {
    const input = fresh("it.uxui", { includeSecondary: false });
    input.computedAt = "2027-01-04T12:00:00.000Z";
    const idSet = ids("it.uxui");
    input.attempts.push(
      syntheticAttempt({
        task: taskDefinition(input, idSet.practice),
        kind: "correct",
        at: "2026-12-25T10:00:00.000Z",
        attemptId: "ATT-PRACTICE",
      }) as unknown as SelectionInput["attempts"][number],
      syntheticAttempt({
        task: taskDefinition(input, idSet.transfer),
        kind: "correct",
        at: "2026-12-26T10:00:00.000Z",
        attemptId: "ATT-TRANSFER",
      }) as unknown as SelectionInput["attempts"][number],
      syntheticAttempt({
        task: taskDefinition(input, idSet.retention),
        kind: "correct",
        at: "2026-12-27T10:00:00.000Z",
        attemptId: "ATT-RETENTION-D1",
      }) as unknown as SelectionInput["attempts"][number],
    );
    const decision = selectNextLearningObjective(input);
    assert.ok(decision.selected);
    assert.equal(decision.selected.branch, "consolidation");
    assert.equal(decision.selected.taskId, idSet.retention);
    assert.equal(decision.selected.facts.some((fact) => fact.includes("D7")), true);
    assert.equal(dueRetentionWindow({
      anchorMs: Date.parse("2026-12-26T10:00:00.000Z"),
      retentionPassedTimesMs: [Date.parse("2026-12-27T10:00:00.000Z")],
      windowsDays: [1, 7, 30],
      computedAtMs: Date.parse("2027-01-04T12:00:00.000Z"),
    }), 7);
    assert.equal(dueRetentionWindow({
      anchorMs: Date.parse("2026-12-26T10:00:00.000Z"),
      retentionPassedTimesMs: [
        Date.parse("2026-12-27T10:00:00.000Z"),
        Date.parse("2027-01-03T10:00:00.000Z"),
      ],
      windowsDays: [1, 7, 30],
      computedAtMs: Date.parse("2027-01-04T12:00:00.000Z"),
    }), null);
  });

  it("B-13: открытое решение ждёт эксперта и не считается самостоятельным успехом", () => {
    for (const profession of ["it.uxui", "it.graphic"] as const) {
      const input = fresh(profession, { includeSecondary: false });
      const idSet = ids(profession);
      const objectiveId = idSet.primaryObjective;
      input.tasks = [];
      input.reviews = [
        syntheticReview({
          targetKind: "objective",
          targetId: objectiveId,
          targetVersion: 1,
        }) as unknown as SelectionInput["reviews"][number],
      ];
      const openTask = addTaskCandidate(input, {
        professionId: profession,
        format: "open_solution",
        taskId: `SYNTH-OPEN-${profession}-PRAC`,
        objectiveId,
        variantKind: "practice",
        durationMinutes: 15,
      });
      const attempt = syntheticAttempt({
        task: openTask,
        kind: "correct",
        at: ATT_3,
        attemptId: "ATT-EXPERT",
      });
      assert.equal(attempt.evaluation?.status, "pending_expert");
      input.attempts.push(attempt as unknown as SelectionInput["attempts"][number]);
      const decision = selectNextLearningObjective(input);
      assert.equal(decision.outcome, "await_expert_review");
      assert.equal(decision.selected, null);
      assert.equal(decision.reasonCodes.includes("EXPERT_REVIEW_PENDING"), true);
      assert.equal(decision.reasonCodes.includes("BRANCH_EXPERT_REVIEW"), true);
      assert.equal(decision.reasonCodes.includes("AWAITING_EXPERT_REVIEW"), true);
      assert.equal(
        decision.evidence.confirmed.some((fact) => fact.code === "ATTEMPT_PENDING_EXPERT_REVIEW"),
        true,
      );
      assert.equal(
        decision.evidence.confirmed.some((fact) => fact.code === "ATTEMPT_INDEPENDENT_PASSED"),
        false,
      );
      const objectiveAudit = decision.audit.objectives.find((item) => item.objectiveId === objectiveId);
      assert.ok(objectiveAudit);
      assert.equal(objectiveAudit.decision, "pending");
    }
  });

  it("B-14: выбор открытого задания помечает необходимость экспертной проверки", () => {
    const input = fresh("it.uxui", { includeSecondary: false });
    const idSet = ids("it.uxui");
    input.tasks = [];
    input.reviews = [
      syntheticReview({
        targetKind: "objective",
        targetId: idSet.primaryObjective,
        targetVersion: 1,
      }) as unknown as SelectionInput["reviews"][number],
    ];
    addTaskCandidate(input, {
      professionId: "it.uxui",
      format: "open_solution",
      taskId: "SYNTH-OPEN-UXUI-ONLY",
      objectiveId: idSet.primaryObjective,
      variantKind: "practice",
      durationMinutes: 15,
    });
    const decision = selectNextLearningObjective(input);
    assert.ok(decision.selected);
    assert.equal(decision.selected.taskId, "SYNTH-OPEN-UXUI-ONLY");
    assert.equal(decision.selected.branch, "cold_start");
    assert.equal(decision.selected.expertReviewRequired, true);
    assert.equal(decision.reasonCodes.includes("TASK_EXPERT_REVIEW_REQUIRED"), true);
    assert.equal(allResultText(decision).includes("referenceSolution"), false);
  });

  it("B-15: невалидный ответ не считается ошибкой понимания и ведёт к холодному старту с пометкой", () => {
    const input = fresh("it.uxui", { includeSecondary: false });
    const idSet = ids("it.uxui");
    input.attempts.push(
      syntheticAttempt({
        task: taskDefinition(input, idSet.practice),
        kind: "invalid",
        at: ATT_3,
        attemptId: "ATT-INVALID",
      }) as unknown as SelectionInput["attempts"][number],
    );
    const decision = selectNextLearningObjective(input);
    assert.ok(decision.selected);
    assert.equal(decision.selected.branch, "cold_start");
    assert.equal(decision.reasonCodes.includes("INVALID_RESPONSE_PRESENT"), true);
    assert.equal(decision.evidence.confirmed.some((fact) => fact.code === "ATTEMPT_INVALID_RESPONSE"), true);
    assert.equal(decision.evidence.confirmed.some((fact) => fact.code === "ATTEMPT_FAILED"), false);
  });
});

describe("DS-09.6: допуск целей, предпосылки, версии, материалы и приоритеты", () => {
  it("G-01: предпосылки — невыполненная, пропущенная, отсутствующая и цикл", () => {
    const input = fresh("it.uxui");
    const idSet = ids("it.uxui");
    input.prerequisites = [
      {
        prerequisiteId: idSet.primaryObjective,
        dependentObjectiveId: idSet.secondaryObjective,
        status: "confirmed",
      },
    ];
    let decision = selectNextLearningObjective(input);
    assert.ok(decision.selected);
    assert.equal(decision.selected.objectiveId, idSet.primaryObjective);
    assert.equal(reviewReasons(input, idSet.secondaryObjective).includes("PREREQUISITE_UNMET"), true);
    assert.deepEqual(decision.audit.prerequisites.unmet, [
      `${idSet.secondaryObjective}<-${idSet.primaryObjective}`,
    ]);

    input.skips.push({
      skipId: "SKIP-PREREQ",
      objectiveId: idSet.primaryObjective,
      skippedAt: ATT_3,
    });
    decision = selectNextLearningObjective(input);
    assert.equal(reviewReasons(input, idSet.secondaryObjective).includes("PREREQUISITE_SKIPPED"), true);
    assert.deepEqual(decision.audit.prerequisites.skipped, [
      `${idSet.secondaryObjective}<-${idSet.primaryObjective}`,
    ]);
    assert.equal(decision.reasonCodes.includes("SKIP_RECORDED_NOT_MASTERY"), true);

    const missing = fresh("it.uxui");
    missing.prerequisites = [
      {
        prerequisiteId: "MISSING-OBJ",
        dependentObjectiveId: idSet.secondaryObjective,
        status: "confirmed",
      },
    ];
    decision = selectNextLearningObjective(missing);
    assert.equal(reviewReasons(missing, idSet.secondaryObjective).includes("PREREQUISITE_MISSING"), true);
    assert.ok(decision.audit.prerequisites.missing.includes(`${idSet.secondaryObjective}<-MISSING-OBJ`));

    const cycle = fresh("it.uxui");
    cycle.prerequisites = [
      {
        prerequisiteId: idSet.primaryObjective,
        dependentObjectiveId: idSet.secondaryObjective,
        status: "confirmed",
      },
      {
        prerequisiteId: idSet.secondaryObjective,
        dependentObjectiveId: idSet.primaryObjective,
        status: "hypothesis",
      },
    ];
    decision = selectNextLearningObjective(cycle);
    assert.equal(decision.outcome, "no_action");
    assert.equal(decision.reasonCodes.includes("NO_ADMISSIBLE_OBJECTIVES"), true);
    assert.equal(decision.reasonCodes.includes("PREREQUISITE_CYCLE"), true);
    assert.deepEqual(decision.audit.prerequisites.cycles, [
      [idSet.primaryObjective, idSet.secondaryObjective].sort(),
    ]);
    assert.equal(reviewReasons(cycle, idSet.primaryObjective).includes("PREREQUISITE_CYCLE"), true);
    assert.equal(reviewReasons(cycle, idSet.secondaryObjective).includes("PREREQUISITE_CYCLE"), true);
  });

  it("G-02: гипотеза предпосылки не блокирует и остаётся гипотезой в объяснении", () => {
    const input = fresh("it.uxui");
    const idSet = ids("it.uxui");
    input.prerequisites = [
      {
        prerequisiteId: "MISSING-HYPOTHESIS",
        dependentObjectiveId: idSet.secondaryObjective,
        status: "hypothesis",
      },
    ];
    const decision = selectNextLearningObjective(input);
    assert.equal(decision.outcome, "selected");
    assert.ok(decision.selected);
    assert.equal(decision.selected.objectiveId, idSet.primaryObjective);
    const secondaryAudit = decision.audit.objectives.find(
      (item) => item.objectiveId === idSet.secondaryObjective,
    );
    assert.ok(secondaryAudit);
    assert.equal(secondaryAudit.decision, "alternative");
    assert.equal(secondaryAudit.reasonCodes.includes("PREREQUISITE_HYPOTHESIS_NOT_CONFIRMED"), true);
    assert.equal(secondaryAudit.reasonCodes.includes("PREREQUISITE_MISSING"), false);
    assert.equal(
      decision.evidence.hypotheses.some((item) =>
        item.hypothesisId.includes("MISSING-HYPOTHESIS"),
      ),
      true,
    );
  });

  it("G-03: профессия и грейд не смешиваются, чужие цели и задания отклоняются", () => {
    const input = fresh("it.uxui", { includeSecondary: false });
    const idSet = ids("it.uxui");
    objectiveRecord(input, idSet.primaryObjective).gradeLevel = 3;
    const decision = selectNextLearningObjective(input);
    assert.equal(decision.outcome, "no_action");
    assert.equal(decision.reasonCodes.includes("GRADE_MISMATCH"), true);
    assert.equal(reviewReasons(input, idSet.primaryObjective).includes("GRADE_MISMATCH"), true);
    assert.equal(decision.selected, null);

    const wrongProfession = fresh("it.uxui", { includeSecondary: false });
    const objective = objectiveOutputRecord(wrongProfession, idSet.primaryObjective);
    (objective.professionVariants as Array<Record<string, unknown>>)[0]!.professionId = "it.graphic";
    const decision2 = selectNextLearningObjective(wrongProfession);
    assert.equal(decision2.reasonCodes.includes("PROFESSION_MISMATCH"), true);
    assert.equal(decision2.selected, null);

    const wrongTaskProfession = fresh("it.uxui", { includeSecondary: false });
    for (const candidate of wrongTaskProfession.tasks) {
      const task = candidate.task as Record<string, unknown>;
      (task.context as Record<string, unknown>).professionId = "it.graphic";
    }
    const decision3 = selectNextLearningObjective(wrongTaskProfession);
    assert.equal(decision3.outcome, "no_action");
    assert.equal(decision3.reasonCodes.includes("NO_AVAILABLE_TASK"), true);
    const taskAudit = decision3.audit.tasks.find((item) => item.taskId === idSet.diagnostic);
    assert.ok(taskAudit);
    assert.equal(taskAudit.reasonCodes.includes("TASK_PROFESSION_MISMATCH"), true);
  });

  it("G-04: неподтверждённые материалы и блокеры не допускаются даже в синтетической рекомендации", () => {
    const cases: Array<{
      name: string;
      mutate: (objective: Record<string, unknown>) => void;
      expected: SelectionReasonCode[];
    }> = [
      {
        name: "unconfirmed rights",
        mutate: (objective) => {
          (objective.sourceEvidence as Array<Record<string, unknown>>)[0]!.rightsState = "unconfirmed";
        },
        expected: ["MATERIAL_UNCONFIRMED"],
      },
      {
        name: "discovery only",
        mutate: (objective) => {
          (objective.sourceEvidence as Array<Record<string, unknown>>)[0]!.reviewDecision = "discovery_only";
        },
        expected: ["MATERIAL_DISCOVERY_ONLY"],
      },
      {
        name: "not accepted",
        mutate: (objective) => {
          (objective.sourceEvidence as Array<Record<string, unknown>>)[0]!.reviewDecision = "rejected";
        },
        expected: ["MATERIAL_NOT_ACCEPTED"],
      },
      {
        name: "missing fragment",
        mutate: (objective) => {
          (objective.sourceEvidence as Array<Record<string, unknown>>)[0]!.quote = null;
        },
        expected: ["MATERIAL_FRAGMENT_MISSING"],
      },
      {
        name: "blocking reason",
        mutate: (objective) => {
          objective.blockingReasons = ["RIGHTS_UNCONFIRMED"];
        },
        expected: ["OBJECTIVE_BLOCKED", "MATERIAL_UNCONFIRMED"],
      },
    ];
    for (const testCase of cases) {
      const input = fresh("it.uxui", { includeSecondary: false });
      const idSet = ids("it.uxui");
      testCase.mutate(objectiveOutputRecord(input, idSet.primaryObjective));
      const decision = selectNextLearningObjective(input);
      assert.equal(decision.outcome, "no_action", testCase.name);
      assert.equal(decision.selected, null, testCase.name);
      assert.equal(decision.reasonCodes.includes("NO_ADMISSIBLE_OBJECTIVES"), true, testCase.name);
      const reasons = reviewReasons(input, idSet.primaryObjective);
      for (const expected of testCase.expected) {
        assert.equal(reasons.includes(expected), true, `${testCase.name}: ${expected}`);
      }
    }
  });

  it("G-05: в реальном режиме PLACEHOLDER-ID блокируется, а подтверждённые материалы без placeholder допустимы", () => {
    const placeholder = fresh("it.uxui", { includeSecondary: false });
    placeholder.synthetic = false;
    let decision = selectNextLearningObjective(placeholder);
    assert.equal(decision.outcome, "no_action");
    assert.equal(decision.reasonCodes.includes("PLACEHOLDER_ID_NOT_ALLOWED"), true);

    const real = fresh("it.uxui", { includeSecondary: false });
    real.synthetic = false;
    const idSet = ids("it.uxui");
    const objectiveId = "REAL-OBJ-UXUI-FOCUS";
    const candidate = objectiveRecord(real, idSet.primaryObjective);
    const objective = objectiveOutputRecord(real, idSet.primaryObjective);
    objective.objectiveId = objectiveId;
    objective.idStatus = "real";
    objective.knowledgeIds = ["KNOW-REAL-01"];
    objective.skillBindings = [{ id: "SKILL-REAL-01", relation: "related" }];
    candidate.objective = objective;
    real.reviews.forEach((review) => {
      if (review.targetKind === "objective" && review.targetId === idSet.primaryObjective) {
        review.targetId = objectiveId;
      }
    });
    const taskCandidates = real.tasks.filter((item) => item.objectiveId === idSet.primaryObjective);
    for (const taskCandidate of taskCandidates) {
      taskCandidate.objectiveId = objectiveId;
    }
    decision = selectNextLearningObjective(real);
    assert.equal(decision.outcome, "selected");
    assert.ok(decision.selected);
    assert.equal(decision.selected.objectiveId, objectiveId);
    assert.equal(decision.reasonCodes.includes("PLACEHOLDER_ID_NOT_ALLOWED"), false);
    assert.equal(decision.reasonCodes.includes("SYNTHETIC_FIXTURE"), false);
  });

  it("G-06: ревью обязательно — нет, не независимо, revise/reject/send_to_human блокируют", () => {
    const variants: Array<{ override?: Partial<Parameters<typeof syntheticReview>[0]>; expected: SelectionReasonCode }> = [
      { expected: "REVIEW_MISSING" },
      { override: { independent: false }, expected: "REVIEW_NOT_INDEPENDENT" },
      { override: { verdict: "revise" }, expected: "REVIEW_REVISE" },
      { override: { verdict: "reject" }, expected: "REVIEW_REJECTED" },
      { override: { verdict: "send_to_human" }, expected: "REVIEW_SENT_TO_HUMAN" },
    ];
    for (const variant of variants) {
      const input = fresh("it.uxui", { includeSecondary: false });
      const idSet = ids("it.uxui");
      if (!variant.override) {
        input.reviews = input.reviews.filter(
          (review) =>
            !(review.targetKind === "objective" && review.targetId === idSet.primaryObjective),
        ) as SelectionInput["reviews"];
      } else {
        input.reviews = input.reviews.map((review) =>
          review.targetKind === "objective" && review.targetId === idSet.primaryObjective
            ? syntheticReview({
                targetKind: "objective",
                targetId: idSet.primaryObjective,
                targetVersion: 1,
                ...variant.override,
              })
            : review,
        ) as SelectionInput["reviews"];
      }
      const decision = selectNextLearningObjective(input);
      assert.equal(decision.outcome, "no_action");
      assert.equal(decision.reasonCodes.includes(variant.expected), true);
      assert.equal(reviewReasons(input, idSet.primaryObjective).includes(variant.expected), true);
    }
  });

  it("G-07: дубли, конфликты и версии обрабатываются без смешивания", () => {
    const deduped = fresh("it.uxui", { includeSecondary: false });
    const idSet = ids("it.uxui");
    const objectiveCandidate = structuredClone(
      objectiveRecord(deduped, idSet.primaryObjective),
    ) as unknown as SelectionInput["objectives"][number];
    deduped.objectives.push(objectiveCandidate);
    const taskCandidate = structuredClone(
      taskCandidateRecord(deduped, idSet.diagnostic),
    ) as unknown as SelectionInput["tasks"][number];
    deduped.tasks.push(taskCandidate);
    let decision = selectNextLearningObjective(deduped);
    assert.equal(decision.outcome, "selected");
    assert.ok(decision.selected);
    assert.equal(decision.selected.taskId, idSet.diagnostic);
    assert.equal(
      decision.audit.duplicates.some(
        (item) => item.targetKind === "objective" && item.action === "deduplicated",
      ),
      true,
    );
    assert.equal(
      decision.audit.duplicates.some(
        (item) => item.targetKind === "task" && item.action === "deduplicated",
      ),
      true,
    );

    const conflict = fresh("it.uxui", { includeSecondary: false });
    const conflictingObjective = objectiveRecord(conflict, idSet.primaryObjective);
    const copy = structuredClone(conflictingObjective) as unknown as SelectionInput["objectives"][number];
    copy.priority = 1;
    conflict.objectives.push(copy);
    decision = selectNextLearningObjective(conflict);
    assert.equal(decision.outcome, "no_action");
    assert.equal(decision.reasonCodes.includes("OBJECTIVE_DUPLICATE_CONFLICT"), true);
    assert.equal(
      decision.audit.duplicates.some(
        (item) => item.targetKind === "objective" && item.action === "conflict",
      ),
      true,
    );

    const versions = fresh("it.uxui", { includeSecondary: false });
    const objectiveV2 = structuredClone(objectiveOutputRecord(versions, idSet.primaryObjective));
    objectiveV2.version = 2;
    const candidateV2 = {
      ...structuredClone(objectiveRecord(versions, idSet.primaryObjective)),
      objective: objectiveV2,
    } as unknown as SelectionInput["objectives"][number];
    versions.objectives.push(candidateV2);
    versions.reviews.push(
      syntheticReview({
        targetKind: "objective",
        targetId: idSet.primaryObjective,
        targetVersion: 2,
      }) as unknown as SelectionInput["reviews"][number],
    );
    const taskV2 = syntheticTaskCandidate({
      professionId: "it.uxui",
      format: "quiz",
      taskId: idSet.diagnostic,
      taskVersion: 2,
      objectiveId: idSet.primaryObjective,
      objectiveVersion: 2,
      variantKind: "diagnostic",
      durationMinutes: 4,
    });
    versions.tasks.push(taskV2 as unknown as SelectionInput["tasks"][number]);
    versions.reviews.push(
      syntheticReview({
        targetKind: "task",
        targetId: idSet.diagnostic,
        targetVersion: 2,
      }) as unknown as SelectionInput["reviews"][number],
    );
    versions.tasks = versions.tasks.filter((item) => {
      const task = item.task as Record<string, unknown>;
      if (item.objectiveVersion === 1 && item.objectiveId === idSet.primaryObjective) return false;
      return true;
    }) as SelectionInput["tasks"];
    decision = selectNextLearningObjective(versions);
    assert.equal(decision.outcome, "selected");
    assert.ok(decision.selected);
    assert.equal(decision.selected.objectiveVersion, 2);
    assert.equal(decision.selected.taskVersion, 2);
    const oldObjectiveAudit = decision.audit.objectives.find(
      (item) => item.objectiveId === idSet.primaryObjective && item.objectiveVersion === 1,
    );
    assert.ok(oldObjectiveAudit);
    assert.equal(oldObjectiveAudit.reasonCodes.includes("OBJECTIVE_OLD_VERSION"), true);

    const oldTaskVersion = fresh("it.uxui", { includeSecondary: false });
    const latestTask = addTaskCandidate(oldTaskVersion, {
      professionId: "it.uxui",
      format: "quiz",
      taskId: idSet.diagnostic,
      taskVersion: 2,
      objectiveId: idSet.primaryObjective,
      objectiveVersion: 1,
      variantKind: "diagnostic",
      durationMinutes: 4,
    });
    assert.equal(latestTask.taskVersion, 2);
    decision = selectNextLearningObjective(oldTaskVersion);
    assert.ok(decision.selected);
    assert.equal(decision.selected.taskId, idSet.diagnostic);
    assert.equal(decision.selected.taskVersion, 2);
    const oldTaskAudit = decision.audit.tasks.find(
      (item) => item.taskId === idSet.diagnostic && item.taskVersion === 1,
    );
    assert.ok(oldTaskAudit);
    assert.equal(oldTaskAudit.reasonCodes.includes("TASK_OLD_VERSION"), true);

    const mismatch = fresh("it.uxui", { includeSecondary: false });
    for (const candidate of mismatch.tasks) {
      candidate.objectiveVersion = 2;
    }
    decision = selectNextLearningObjective(mismatch);
    assert.equal(decision.outcome, "no_action");
    const mismatchAudit = decision.audit.tasks.find((item) => item.taskId === idSet.diagnostic);
    assert.ok(mismatchAudit);
    assert.equal(mismatchAudit.reasonCodes.includes("TASK_OBJECTIVE_VERSION_MISMATCH"), true);
  });

  it("G-08: приоритеты, границы и стабильность при перестановке входа", () => {
    const defaultInput = fresh("it.uxui");
    let decision = selectNextLearningObjective(defaultInput);
    assert.ok(decision.selected);
    assert.equal(decision.selected.objectiveId, ids("it.uxui").primaryObjective);
    const secondaryAudit = decision.audit.objectives.find(
      (item) => item.objectiveId === ids("it.uxui").secondaryObjective,
    );
    assert.ok(secondaryAudit);
    assert.equal(secondaryAudit.decision, "alternative");
    assert.equal(secondaryAudit.reasonCodes.includes("LOWER_PRIORITY"), true);
    assert.equal(decision.selected.scoreBreakdown.branchPriority, SELECTION_POLICY.branchPriority.cold_start);
    assert.equal(decision.selected.scoreBreakdown.objectivePriority, 70);
    assert.equal(decision.selected.scoreBreakdown.total, 130);

    const lowPriority = fresh("it.uxui", { objectivePriority: 0 });
    decision = selectNextLearningObjective(lowPriority);
    assert.ok(decision.selected);
    assert.equal(decision.selected.objectiveId, ids("it.uxui").secondaryObjective);
    assert.equal(decision.selected.scoreBreakdown.total, 110);

    const tie = fresh("it.uxui", { objectivePriority: 50 });
    decision = selectNextLearningObjective(tie);
    assert.ok(decision.selected);
    assert.equal(decision.selected.objectiveId, "SYNTH-OBJ-UXUI-COLOR");
    assert.equal(decision.selected.priorityScore, 110);

    const gapInput = fresh("it.uxui", { objectivePriority: 50 });
    gapInput.gaps.push(
      {
        gapId: "GAP-CONFIRMED-HIGH",
        competencyId: "ui-accessibility",
        kind: "skill",
        status: "open",
        severity: "high",
        confirmed: true,
      },
      {
        gapId: "GAP-UNCONFIRMED",
        competencyId: "ui-color",
        kind: "knowledge",
        status: "open",
        severity: "high",
        confirmed: false,
      },
      {
        gapId: "GAP-CLOSED",
        competencyId: "ui-color",
        kind: "knowledge",
        status: "closed",
        severity: "high",
        confirmed: true,
      },
    );
    decision = selectNextLearningObjective(gapInput);
    assert.ok(decision.selected);
    assert.equal(decision.selected.objectiveId, ids("it.uxui").primaryObjective);
    assert.equal(decision.selected.scoreBreakdown.gapBonus, 15);
    assert.deepEqual(decision.selected.gapsMatched, ["GAP-CONFIRMED-HIGH"]);
    assert.equal(decision.reasonCodes.includes("GAP_PRIORITY_APPLIED"), true);
    assert.equal(
      decision.evidence.hypotheses.some((item) => item.hypothesisId === "gap:GAP-UNCONFIRMED"),
      true,
    );
    assert.equal(
      decision.evidence.confirmed.some((fact) => fact.statement.includes("GAP-CLOSED")),
      false,
    );

    // Стабильность: перестановка всех входных массивов не меняет результат.
    const stable = fresh("it.uxui");
    stable.prerequisites = [
      {
        prerequisiteId: ids("it.uxui").primaryObjective,
        dependentObjectiveId: ids("it.uxui").secondaryObjective,
        status: "hypothesis",
      },
    ];
    stable.gaps.push(
      {
        gapId: "GAP-STABLE",
        competencyId: "ui-accessibility",
        kind: "skill",
        status: "open",
        severity: "medium",
        confirmed: true,
      },
      {
        gapId: "GAP-HYP",
        competencyId: "ui-color",
        kind: "transfer",
        status: "open",
        severity: "low",
        confirmed: false,
      },
    );
    stable.attempts.push(
      syntheticAttempt({
        task: taskDefinition(stable, ids("it.uxui").practice),
        kind: "wrong",
        at: ATT_2,
        attemptId: "ATT-S-1",
      }) as unknown as SelectionInput["attempts"][number],
      syntheticAttempt({
        task: taskDefinition(stable, ids("it.uxui").practice),
        kind: "wrong",
        at: ATT_3,
        attemptId: "ATT-S-2",
      }) as unknown as SelectionInput["attempts"][number],
    );
    stable.errors.push({
      errorId: "ERR-S-1",
      objectiveId: ids("it.uxui").primaryObjective,
      code: "C1",
      occurredAt: ATT_3,
    });
    stable.hints.push({
      hintId: "HINT-S-1",
      objectiveId: ids("it.uxui").primaryObjective,
      level: 1,
      usedAt: ATT_2,
    });
    stable.skips.push({
      skipId: "SKIP-S-1",
      objectiveId: ids("it.uxui").secondaryObjective,
      skippedAt: ATT_3,
    });
    const beforeSnapshot = JSON.stringify(stable);
    const originalDecision = selectNextLearningObjective(stable);
    assert.equal(JSON.stringify(stable), beforeSnapshot, "вход не должен мутироваться");

    const shuffled = cloneSelectionInput(stable);
    shuffled.objectives.reverse();
    shuffled.tasks.reverse();
    shuffled.reviews.reverse();
    shuffled.attempts.reverse();
    shuffled.errors.reverse();
    shuffled.hints.reverse();
    shuffled.skips.reverse();
    shuffled.gaps.reverse();
    shuffled.prerequisites.reverse();
    const shuffledDecision = selectNextLearningObjective(shuffled);
    assert.deepEqual(shuffledDecision, originalDecision);
  });

  it("G-09: границы времени и отсутствие доступного задания", () => {
    const exact = fresh("it.uxui", { includeSecondary: false, availableTimeMinutes: 5 });
    let decision = selectNextLearningObjective(exact);
    assert.equal(decision.outcome, "selected");
    assert.ok(decision.selected);
    assert.equal(decision.selected.durationMinutes, 5);

    const shortTime = fresh("it.uxui", { includeSecondary: false, availableTimeMinutes: 4 });
    decision = selectNextLearningObjective(shortTime);
    assert.equal(decision.outcome, "no_action");
    assert.equal(decision.reasonCodes.includes("INSUFFICIENT_TIME"), true);
    assert.equal(decision.reasonCodes.includes("NO_ACTION"), true);
    assert.equal(
      decision.audit.tasks.some((item) => item.reasonCodes.includes("TASK_TOO_LONG")),
      true,
    );

    const zeroTime = fresh("it.graphic", { includeSecondary: false, availableTimeMinutes: 0 });
    decision = selectNextLearningObjective(zeroTime);
    assert.equal(decision.outcome, "no_action");
    assert.equal(decision.reasonCodes.includes("INSUFFICIENT_TIME"), true);
    assert.equal(decision.selected, null);

    const noTasks = fresh("it.uxui", { includeSecondary: false });
    noTasks.tasks = [];
    decision = selectNextLearningObjective(noTasks);
    assert.equal(decision.outcome, "no_action");
    assert.equal(decision.reasonCodes.includes("NO_AVAILABLE_TASK"), true);
    assert.equal(decision.reasonCodes.includes("NO_TASKS_FOR_OBJECTIVE"), true);

    const invalidTask = fresh("it.uxui", { includeSecondary: false });
    invalidTask.tasks = [];
    const broken = structuredClone(taskCandidateRecord(fresh(), ids("it.uxui").diagnostic));
    (broken.task as Record<string, unknown>).registryVersion = "unknown-registry/9";
    invalidTask.tasks.push(broken as unknown as SelectionInput["tasks"][number]);
    decision = selectNextLearningObjective(invalidTask);
    assert.equal(decision.outcome, "no_action");
    assert.equal(decision.reasonCodes.includes("NO_AVAILABLE_TASK"), true);
    const brokenAudit = decision.audit.tasks.find((item) => item.taskId === ids("it.uxui").diagnostic);
    assert.ok(brokenAudit);
    assert.equal(brokenAudit.reasonCodes.includes("TASK_VERSION_INCOMPATIBLE"), true);

    const noObjectives = fresh("it.uxui");
    noObjectives.objectives = [];
    noObjectives.tasks = [];
    noObjectives.reviews = [];
    decision = selectNextLearningObjective(noObjectives);
    assert.equal(decision.outcome, "no_action");
    assert.equal(decision.reasonCodes.includes("NO_OBJECTIVES"), true);
  });

  it("G-10: неизвестная попытка не ломает расчёт и не учитывается как прогресс", () => {
    const input = fresh("it.uxui", { includeSecondary: false });
    const fake = syntheticAttempt({
      task: taskDefinition(input, ids("it.uxui").practice),
      kind: "correct",
      at: ATT_3,
      attemptId: "ATT-UNKNOWN",
    });
    fake.taskId = "UNKNOWN-TASK";
    input.attempts.push(fake as unknown as SelectionInput["attempts"][number]);
    const decision = selectNextLearningObjective(input);
    assert.ok(decision.selected);
    assert.equal(decision.selected.branch, "cold_start");
    assert.equal(
      decision.evidence.confirmed.some((fact) => fact.code === "UNKNOWN_ATTEMPT_TASK"),
      true,
    );
    assert.equal(decision.evidence.confirmed.some((fact) => fact.code === "ATTEMPT_INDEPENDENT_PASSED"), false);
  });
});

describe("DS-09.6: результат, коды причин и отсутствие утечек", () => {
  it("R-01: все коды результата входят в опубликованный каталог причин", () => {
    assert.ok(SELECTION_REASON_CODES.length > 40);
    const input = fresh("it.uxui");
    const decision = selectNextLearningObjective(input);
    for (const code of decision.reasonCodes) {
      assert.equal(SELECTION_REASON_CODES.includes(code), true, code);
    }
    for (const entry of decision.audit.objectives) {
      for (const code of entry.reasonCodes) {
        assert.equal(SELECTION_REASON_CODES.includes(code), true, code);
      }
    }
    for (const entry of decision.audit.tasks) {
      for (const code of entry.reasonCodes) {
        assert.equal(SELECTION_REASON_CODES.includes(code), true, code);
      }
    }
    assert.equal(BRANCH_REASON_CODE.cold_start, "BRANCH_COLD_START");
    assert.equal(decision.resultVersion, SELECTION_DECISION_VERSION);
  });

  it("R-02: единый синтетический контракт задания валиден по DS-09.5 в обеих профессиях", () => {
    for (const profession of ["it.uxui", "it.graphic"] as const) {
      const input = fresh(profession);
      for (const candidate of input.tasks) {
        const validation = validateLearningTask(candidate.task);
        assert.equal(validation.ok, true, validation.issues.join("; "));
        assert.equal(validation.task?.registryVersion, COMPONENT_REGISTRY_VERSION);
      }
      for (const objective of input.objectives) {
        assert.equal(objectiveOutputSchema.safeParse(objective.objective).success, true);
      }
      const decision = selectNextLearningObjective(input);
      assert.equal(decision.safety.answerKeyIncluded, false);
      const serialized = allResultText(decision);
      for (const marker of [
        "referenceSolution",
        "rationale",
        "expertInstructions",
        "correctOptionIds",
        "correctOrder",
        "correctFixId",
      ]) {
        assert.equal(serialized.includes(marker), false, `${profession}: ${marker}`);
      }
    }
  });

  it("R-03: ответ попытки с условными ПДн и значения эталона не попадают в результат", () => {
    const input = fresh("it.uxui", { includeSecondary: false });
    const task = taskDefinition(input, ids("it.uxui").practice);
    const attempt = syntheticAttempt({
      task,
      kind: "wrong",
      at: ATT_3,
      attemptId: "ATT-PII",
    });
    attempt.response = {
      selectedOptionIds: ["PII-SECRET-EMAIL@example.test"],
      note: "PII-SECRET-NAME",
    } as unknown as LearningAttemptRecord["response"];
    input.attempts.push(attempt as unknown as SelectionInput["attempts"][number]);
    const decision = selectNextLearningObjective(input);
    const serialized = allResultText(decision);
    assert.equal(serialized.includes("PII-SECRET-EMAIL@example.test"), false);
    assert.equal(serialized.includes("PII-SECRET-NAME"), false);
    const answerKey = (task as unknown as { answerKey?: unknown }).answerKey;
    assert.ok(answerKey);
    const answerKeyText = JSON.stringify(answerKey);
    const rationale = (answerKey as { rationale?: string }).rationale;
    assert.ok(rationale);
    assert.equal(answerKeyText.length > 0, true);
    assert.equal(serialized.includes(rationale), false);
    assert.equal(serialized.includes("\"correctOptionIds\":"), false);
  });
});
