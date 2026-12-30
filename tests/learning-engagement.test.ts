import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  ANALYTICS_CONSENT_SCOPE,
  ENGAGEMENT_ANALYTICS_EVENT_SCHEMA_VERSION,
  ENGAGEMENT_ANALYTICS_INPUT_SCHEMA_VERSION,
  ENGAGEMENT_BATCH_INPUT_SCHEMA_VERSION,
  ENGAGEMENT_POLICY_VERSION,
  ENGAGEMENT_SCENARIO_INPUT_SCHEMA_VERSION,
  addSyntheticOpenTask,
  achievementIssuanceSchema,
  computeLearningAnalytics,
  computeLearningAnalyticsSafe,
  engagementAnalyticsInputSchema,
  evaluateCompositeCase,
  evaluateAchievements,
  evaluateEngagementBatch,
  evaluateEngagementBatchSafe,
  evaluateReturnScenario,
  evaluateReturnScenarioSafe,
  findForbiddenKeys,
  isValidTimeZone,
  localDateKey,
  projectAttemptEvidence,
  readPrimaryObjectiveId,
  readPrimaryPracticeTaskId,
  readPrimaryTransferTaskId,
  syntheticAchievementIssuance,
  syntheticAnalyticsConsent,
  syntheticAnalyticsInput,
  syntheticAttemptEvidence,
  syntheticBaseContext,
  syntheticCompositeCase,
  syntheticBatchFromScenarios,
  syntheticEngagementScenario,
  syntheticGoalCreateAction,
  syntheticLearnerRef,
  syntheticSavedStep,
  syntheticScenarioCoreFromFull,
  syntheticSelectionForScenario,
  syntheticTransferContext,
  weekBounds,
  weekKey,
  type AchievementIssuance,
  type AnalyticsEventInput,
  type AttemptEvidence,
  type EngagementAnalyticsInput,
  type EngagementScenarioInput,
  type GoalAction,
  type ScenarioCore,
} from "../src/methodology/v1/learning-engagement/index.ts";
import {
  selectNextLearningObjective,
  syntheticAttempt,
  syntheticTaskOf,
  type SelectionInput,
} from "../src/methodology/v1/learning-selection/index.ts";
import { createAttemptRecord, submitAttempt } from "../src/methodology/v1/learning-components/attempts.ts";
import { syntheticCorrectEnvelope } from "../src/methodology/v1/learning-components/fixtures.ts";

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

function freshSelection(
  profession: "it.uxui" | "it.graphic" = "it.uxui",
  options: Parameters<typeof syntheticSelectionForScenario>[1] = {},
): SelectionInput {
  return syntheticSelectionForScenario(profession, options);
}

function evidence(params: {
  profession?: "it.uxui" | "it.graphic";
  selectionInput: SelectionInput;
  taskId: string;
  kind?: "correct" | "wrong" | "alternative" | "invalid" | "draft";
  at: string;
  hintsUsed?: number;
  attemptId?: string;
  attemptNumber?: number;
}): AttemptEvidence {
  const profession = params.profession ?? "it.uxui";
  return syntheticAttemptEvidence({
    professionId: profession,
    selectionInput: params.selectionInput,
    taskId: params.taskId,
    kind: params.kind ?? "correct",
    at: params.at,
    hintsUsed: params.hintsUsed,
    attemptId: params.attemptId,
    attemptNumber: params.attemptNumber,
  });
}

function scenarioWith(
  profession: "it.uxui" | "it.graphic",
  options: Parameters<typeof syntheticEngagementScenario>[1] = {},
): EngagementScenarioInput {
  return syntheticEngagementScenario(profession, options);
}

function action(params: Partial<GoalAction> & Pick<GoalAction, "actionId" | "goalId" | "sequence" | "occurredAt" | "type">): GoalAction {
  return {
    actionVersion: 1,
    ...params,
  } as GoalAction;
}

function primaryObjectiveObject(input: SelectionInput): Record<string, unknown> {
  const objectiveId = readPrimaryObjectiveId(input);
  const candidate = input.objectives.find((item) => {
    const objective = item.objective as Record<string, unknown>;
    return objective.objectiveId === objectiveId;
  });
  assert.ok(candidate);
  return candidate.objective as Record<string, unknown>;
}

function makeUnconfirmedPrimary(input: SelectionInput): SelectionInput {
  const cloned = clone(input);
  const objective = primaryObjectiveObject(cloned);
  const evidenceList = objective.sourceEvidence as Array<Record<string, unknown>>;
  evidenceList[0]!.rightsState = "unconfirmed";
  return cloned;
}

function setSelectionGrade(input: SelectionInput, gradeId: string, level: number): SelectionInput {
  const cloned = clone(input);
  cloned.targetGrade = { gradeId, level };
  for (const candidate of cloned.objectives) {
    candidate.gradeId = gradeId;
    candidate.gradeLevel = level;
  }
  return cloned;
}

function archiveAllObjectives(input: SelectionInput): EngagementScenarioInput["archived"] {
  const ids = input.objectives.map((candidate) => {
    const objective = candidate.objective as Record<string, unknown>;
    return String(objective.objectiveId);
  });
  return { objectiveIds: [...new Set(ids)], tasks: [] };
}

const PRACTICE_UXUI = "SYNTH-QUIZ-UXUI-PRAC";
const TRANSFER_UXUI = "SYNTH-ERROR-UXUI-TRANSFER";

function eventBase(params: {
  eventId: string;
  eventType: AnalyticsEventInput["eventType"];
  occurredAt: string;
  timezone?: string;
  scope: { learnerRef: string; professionId: string; grade: { gradeId: string; level: number } };
  eventVersion?: number;
}) {
  return {
    schemaVersion: ENGAGEMENT_ANALYTICS_EVENT_SCHEMA_VERSION,
    eventId: params.eventId,
    eventVersion: params.eventVersion ?? 1,
    occurredAt: params.occurredAt,
    timezone: params.timezone ?? "Europe/Moscow",
    eventType: params.eventType,
    scope: params.scope,
  };
}

function taskFields(profession: "it.uxui" | "it.graphic" = "it.uxui") {
  const input = freshSelection(profession, { includeSecondary: false });
  return {
    taskId: readPrimaryPracticeTaskId(input),
    taskVersion: 1,
    objectiveId: readPrimaryObjectiveId(input),
    objectiveVersion: 1,
    contextId: syntheticBaseContext(profession),
    variantKind: "practice" as const,
  };
}

function analyticsInput(
  events: unknown[],
  consentRecords: unknown[],
  computedAt = "2027-02-15T12:00:00.000Z",
): EngagementAnalyticsInput {
  return engagementAnalyticsInputSchema.parse({
    schemaVersion: ENGAGEMENT_ANALYTICS_INPUT_SCHEMA_VERSION,
    synthetic: true,
    computedAt,
    events,
    consentRecords,
  });
}

function scope(learnerRef: string, professionId: "it.uxui" | "it.graphic" = "it.uxui") {
  return { learnerRef, professionId, grade: { gradeId: "designer", level: 2 } };
}

describe("DS-09.7 · время, часовой пояс и границы недели", () => {
  it("неделя считается по понедельнику локального часового пояса и различает UTC-момент", () => {
    const instant = "2026-12-27T22:30:00.000Z";
    assert.equal(localDateKey(instant, "Europe/Moscow"), "2026-12-28");
    assert.equal(weekKey(instant, "Europe/Moscow"), "2026-12-28");
    assert.equal(localDateKey(instant, "America/Los_Angeles"), "2026-12-27");
    assert.equal(weekKey(instant, "America/Los_Angeles"), "2026-12-21");
    assert.equal(weekKey(instant, "UTC"), "2026-12-21");
    assert.equal(isValidTimeZone("Europe/Moscow"), true);
    assert.equal(isValidTimeZone("+03:00"), false);
    assert.equal(isValidTimeZone("Mars/Olympus"), false);
  });

  it("границы недели в UTC учитывают смещение и переход на летнее время", () => {
    const moscow = weekBounds("2026-12-27T22:30:00.000Z", "Europe/Moscow");
    assert.equal(new Date(moscow.startMs).toISOString(), "2026-12-27T21:00:00.000Z");
    assert.equal(new Date(moscow.endMs).toISOString(), "2027-01-03T21:00:00.000Z");
    const newYork = weekBounds("2026-03-05T12:00:00.000Z", "America/New_York");
    assert.equal(newYork.weekKey, "2026-03-02");
    assert.equal(new Date(newYork.startMs).toISOString(), "2026-03-02T05:00:00.000Z");
    assert.equal(new Date(newYork.endMs).toISOString(), "2026-03-09T04:00:00.000Z");
  });
});

describe("DS-09.7 · добровольная недельная цель", () => {
  it("создаёт цель, считает подтверждённые действия и не начисляет награду за клики или помощь", () => {
    const sel = freshSelection("it.uxui");
    const practice = readPrimaryPracticeTaskId(sel);
    const sc = scenarioWith("it.uxui", {
      selectionInput: sel,
      goalActions: [
        syntheticGoalCreateAction({
          professionId: "it.uxui",
          target: 1,
          at: "2026-12-28T06:00:00.000Z",
        }),
      ],
      attempts: [
        evidence({ selectionInput: sel, taskId: practice, kind: "draft", at: "2026-12-29T08:00:00.000Z", attemptId: "a-draft" }),
        evidence({ selectionInput: sel, taskId: practice, kind: "wrong", at: "2026-12-29T08:30:00.000Z", attemptId: "a-wrong" }),
        evidence({ selectionInput: sel, taskId: practice, kind: "correct", at: "2026-12-29T09:00:00.000Z", hintsUsed: 2, attemptId: "a-hint" }),
        evidence({ selectionInput: sel, taskId: practice, kind: "correct", at: "2026-12-29T10:00:00.000Z", attemptId: "a-pass" }),
      ],
    });
    const result = evaluateReturnScenario(sc);
    assert.equal(result.goal?.state, "active");
    assert.equal(result.goal?.currentWeekProgress, 1);
    assert.equal(result.goal?.completedWeeks, 1);
    assert.equal(result.goal?.cumulativeConfirmedActions, 1);
    assert.equal(result.attemptClassification.counts.draft, 1);
    assert.equal(result.attemptClassification.counts.failed, 1);
    assert.equal(result.attemptClassification.counts.assisted, 1);
    assert.equal(result.attemptClassification.counts.independent, 1);
    const issued = result.achievements.newlyIssued.map((item) => item.achievementId).sort();
    assert.deepEqual(issued, ["first_independent_solution", "weekly_goal_completed"]);
    assert.equal(result.unchangedState.changed.grade, false);
    assert.equal(result.unchangedState.changed.selfAssessment, false);
  });

  it("изменение цели сохраняет прогресс, пауза замораживает недельный счёт, продолжение возобновляет", () => {
    const computedAt = "2026-12-29T14:00:00.000Z";
    const sel = freshSelection("it.uxui", { computedAt });
    const practice = readPrimaryPracticeTaskId(sel);
    const goalId = "goal-lifecycle";
    const actions: GoalAction[] = [
      action({ actionId: "g1", goalId, sequence: 1, occurredAt: "2026-12-28T06:00:00.000Z", type: "create", targetMeaningfulActions: 2 }),
      action({ actionId: "g2", goalId, sequence: 2, occurredAt: "2026-12-29T10:15:00.000Z", type: "change_target", targetMeaningfulActions: 3 }),
      action({ actionId: "g3", goalId, sequence: 3, occurredAt: "2026-12-29T11:00:00.000Z", type: "pause" }),
      action({ actionId: "g4", goalId, sequence: 4, occurredAt: "2026-12-29T12:00:00.000Z", type: "resume" }),
    ];
    const sc = scenarioWith("it.uxui", {
      computedAt,
      selectionInput: sel,
      goalActions: actions,
      attempts: [
        evidence({ selectionInput: sel, taskId: practice, at: "2026-12-29T09:00:00.000Z", attemptId: "p1" }),
        evidence({ selectionInput: sel, taskId: practice, at: "2026-12-29T11:30:00.000Z", attemptId: "p2" }),
        evidence({ selectionInput: sel, taskId: practice, at: "2026-12-29T12:30:00.000Z", attemptId: "p3" }),
      ],
    });
    const result = evaluateReturnScenario(sc);
    assert.equal(result.goal?.revision, 4);
    assert.equal(result.goal?.targetMeaningfulActions, 3);
    assert.equal(result.goal?.currentWeekProgress, 2);
    assert.equal(result.goal?.cumulativeConfirmedActions, 3);
    assert.equal(result.goal?.completedWeeks, 0);
    assert.equal(result.goal?.state, "active");
    assert.ok(result.goal?.history.some((entry) => entry.type === "change_target"));
    assert.ok(result.reasonCodes.includes("GOAL_CHANGED"));
    assert.ok(result.reasonCodes.includes("GOAL_PAUSED"));
    assert.ok(result.reasonCodes.includes("GOAL_RESUMED"));
  });

  it("отключение цели останавливает недельный счёт, но не обнуляет накопленный прогресс", () => {
    const sel = freshSelection("it.uxui");
    const practice = readPrimaryPracticeTaskId(sel);
    const goalId = "goal-disable";
    const sc = scenarioWith("it.uxui", {
      selectionInput: sel,
      goalActions: [
        action({ actionId: "d1", goalId, sequence: 1, occurredAt: "2026-12-28T06:00:00.000Z", type: "create", targetMeaningfulActions: 2 }),
        action({ actionId: "d2", goalId, sequence: 2, occurredAt: "2026-12-29T10:00:00.000Z", type: "disable" }),
        action({ actionId: "d3", goalId, sequence: 3, occurredAt: "2026-12-29T10:30:00.000Z", type: "change_target", targetMeaningfulActions: 4 }),
        action({ actionId: "d4", goalId, sequence: 4, occurredAt: "2026-12-29T10:40:00.000Z", type: "resume" }),
      ],
      attempts: [
        evidence({ selectionInput: sel, taskId: practice, at: "2026-12-29T09:00:00.000Z", attemptId: "d-att-1" }),
        evidence({ selectionInput: sel, taskId: practice, at: "2026-12-29T11:00:00.000Z", attemptId: "d-att-2" }),
      ],
    });
    const result = evaluateReturnScenario(sc);
    assert.equal(result.goal?.state, "disabled");
    assert.equal(result.goal?.currentWeekProgress, 1);
    assert.equal(result.goal?.cumulativeConfirmedActions, 2);
    assert.equal(result.goal?.progressZeroed, false);
    assert.equal(result.goal?.penaltyApplied, false);
    assert.equal(
      result.goalProcessing.rejected.filter(
        (item) => item.reasonCode === "GOAL_DISABLED_CANNOT_CHANGE",
      ).length,
      2,
    );
  });

  it("сворачивает дубли действий, разрешает версии и отклоняет конфликт одной версии", () => {
    const sel = freshSelection("it.uxui");
    const goalId = "goal-versions";
    const create = action({ actionId: "v1", goalId, sequence: 1, occurredAt: "2026-12-28T06:00:00.000Z", type: "create", targetMeaningfulActions: 2 });
    const changeV1 = action({ actionId: "v2", goalId, sequence: 2, occurredAt: "2026-12-29T08:00:00.000Z", type: "change_target", targetMeaningfulActions: 3 });
    const changeV2 = action({ actionId: "v2", goalId, sequence: 2, occurredAt: "2026-12-29T08:00:00.000Z", type: "change_target", targetMeaningfulActions: 4, actionVersion: 2 });
    const conflicting = action({ actionId: "v3", goalId, sequence: 3, occurredAt: "2026-12-29T09:00:00.000Z", type: "change_target", targetMeaningfulActions: 5 });
    const conflictingOther = action({ actionId: "v3", goalId, sequence: 3, occurredAt: "2026-12-29T09:00:00.000Z", type: "change_target", targetMeaningfulActions: 6 });
    const future = action({ actionId: "v4", goalId, sequence: 4, occurredAt: "2026-12-30T09:00:00.000Z", type: "disable" });
    const sc = scenarioWith("it.uxui", {
      selectionInput: sel,
      goalActions: [create, create, changeV1, changeV2, conflicting, conflictingOther, future],
    });
    const result = evaluateReturnScenario(sc);
    assert.equal(result.goal?.targetMeaningfulActions, 4);
    assert.equal(result.goalProcessing.duplicatesCollapsed, 1);
    assert.equal(result.goalProcessing.versionSuperseded, 1);
    assert.equal(result.goalProcessing.versionConflicts, 2);
    assert.equal(result.goalProcessing.afterComputedAt, 1);
    assert.ok(result.reasonCodes.includes("GOAL_ACTION_DUPLICATE_COLLAPSED"));
    assert.ok(result.reasonCodes.includes("GOAL_ACTION_VERSION_SUPERSEDED"));
    assert.ok(result.reasonCodes.includes("GOAL_ACTION_VERSION_CONFLICT"));
    assert.ok(result.reasonCodes.includes("GOAL_ACTION_AFTER_COMPUTED_AT"));
  });

  it("отклоняет негативные переходы: повторную паузу, резюме без паузы и действие до создания", () => {
    const sel = freshSelection("it.uxui");
    const goalId = "goal-negative";
    const sc = scenarioWith("it.uxui", {
      selectionInput: sel,
      goalActions: [
        action({ actionId: "n0", goalId, sequence: 1, occurredAt: "2026-12-28T05:00:00.000Z", type: "pause" }),
        action({ actionId: "n1", goalId, sequence: 2, occurredAt: "2026-12-28T06:00:00.000Z", type: "create", targetMeaningfulActions: 2 }),
        action({ actionId: "n2", goalId, sequence: 3, occurredAt: "2026-12-28T06:30:00.000Z", type: "resume" }),
        action({ actionId: "n3", goalId, sequence: 4, occurredAt: "2026-12-28T07:00:00.000Z", type: "pause" }),
        action({ actionId: "n4", goalId, sequence: 5, occurredAt: "2026-12-28T08:00:00.000Z", type: "pause" }),
        action({ actionId: "n5", goalId, sequence: 6, occurredAt: "2026-12-28T09:00:00.000Z", type: "change_target", targetMeaningfulActions: 2 }),
      ],
    });
    const result = evaluateReturnScenario(sc);
    const rejectedCodes = result.goalProcessing.rejected.map((item) => item.reasonCode);
    assert.ok(rejectedCodes.includes("GOAL_ACTION_UNKNOWN_GOAL"));
    assert.ok(rejectedCodes.includes("GOAL_NOT_PAUSED"));
    assert.ok(rejectedCodes.includes("GOAL_ALREADY_PAUSED"));
    assert.ok(rejectedCodes.includes("GOAL_TARGET_UNCHANGED"));
    assert.equal(result.goal?.state, "paused");
  });

  it("возврат после пропущенной недели не штрафует и сохраняет накопленный прогресс и шаг", () => {
    const computedAt = "2027-01-05T12:00:00.000Z";
    const sel = freshSelection("it.uxui", { computedAt });
    const practice = readPrimaryPracticeTaskId(sel);
    const saved = syntheticSavedStep({
      selectionInput: sel,
      taskId: practice,
      savedAt: "2026-12-29T10:00:00.000Z",
      stepIndex: 2,
      totalSteps: 4,
    });
    const sc = scenarioWith("it.uxui", {
      computedAt,
      selectionInput: sel,
      savedStep: saved,
      goalActions: [
        syntheticGoalCreateAction({
          professionId: "it.uxui",
          target: 2,
          at: "2026-12-28T06:00:00.000Z",
        }),
      ],
      attempts: [
        evidence({ selectionInput: sel, taskId: practice, at: "2027-01-05T09:00:00.000Z", attemptId: "return-1" }),
      ],
    });
    const result = evaluateReturnScenario(sc);
    assert.equal(result.goal?.missedWeeks, 1);
    assert.equal(result.goal?.currentWeekProgress, 1);
    assert.equal(result.goal?.cumulativeConfirmedActions, 1);
    assert.equal(result.goal?.penaltyApplied, false);
    assert.equal(result.goal?.progressZeroed, false);
    assert.equal(result.returnPlan.returnedAfterBreak, true);
    assert.equal(result.returnPlan.penaltyApplied, false);
    assert.equal(result.returnPlan.progressPreserved, true);
    assert.equal(result.returnPlan.savedStepPreserved, true);
    assert.equal(result.returnPlan.mode, "resume_saved_step");
    assert.equal(result.returnPlan.restartFromBeginning, false);
    assert.equal(result.returnPlan.savedStep?.stepIndex, 2);
    assert.ok(result.reasonCodes.includes("MISSED_WEEK_NO_PENALTY"));
    assert.ok(result.reasonCodes.includes("PENALTY_NOT_APPLIED"));
    assert.ok(result.reasonCodes.includes("PROGRESS_PRESERVED"));
    assert.ok(result.reasonCodes.includes("RETURN_AFTER_BREAK"));
  });

  it("одна и та же дата попадает в разные недели в зависимости от часового пояса", () => {
    const at = "2026-12-27T22:30:00.000Z";
    const computedAt = "2026-12-29T12:00:00.000Z";
    const sel = freshSelection("it.uxui", { computedAt });
    const practice = readPrimaryPracticeTaskId(sel);
    const actions = [
      syntheticGoalCreateAction({
        professionId: "it.uxui",
        target: 1,
        at: "2026-12-21T12:00:00.000Z",
      }),
    ];
    const attempts = [
      evidence({ selectionInput: sel, taskId: practice, at, attemptId: "tz-1" }),
    ];
    const moscow = evaluateReturnScenario(
      scenarioWith("it.uxui", {
        computedAt,
        selectionInput: sel,
        timezone: "Europe/Moscow",
        goalActions: actions,
        attempts,
      }),
    );
    const losAngeles = evaluateReturnScenario(
      scenarioWith("it.uxui", {
        computedAt,
        selectionInput: sel,
        timezone: "America/Los_Angeles",
        goalActions: actions,
        attempts,
      }),
    );
    assert.equal(moscow.goal?.currentWeekKey, "2026-12-28");
    assert.equal(moscow.goal?.currentWeekProgress, 1);
    assert.equal(losAngeles.goal?.currentWeekKey, "2026-12-28");
    assert.equal(losAngeles.goal?.currentWeekProgress, 0);
    assert.equal(losAngeles.goal?.weekly.find((week) => week.weekKey === "2026-12-21")?.progress, 1);
    assert.equal(moscow.goal?.cumulativeConfirmedActions, 1);
    assert.equal(losAngeles.goal?.cumulativeConfirmedActions, 1);
  });
});

describe("DS-09.7 · возврат, сохранённый шаг, перенос и допуск", () => {
  it("продолжает с сохранённого шага и не возвращает эталон или содержимое ответа", () => {
    const sel = freshSelection("it.uxui");
    const practice = readPrimaryPracticeTaskId(sel);
    const saved = syntheticSavedStep({
      selectionInput: sel,
      taskId: practice,
      stepIndex: 3,
      totalSteps: 4,
      stepId: "step-dev-note",
    });
    const sc = scenarioWith("it.uxui", { selectionInput: sel, savedStep: saved });
    const result = evaluateReturnScenario(sc);
    assert.equal(result.returnPlan.mode, "resume_saved_step");
    assert.equal(result.returnPlan.savedStepStatus, "valid");
    assert.equal(result.returnPlan.restartFromBeginning, false);
    assert.equal(result.returnPlan.nextTask?.source, "saved_step");
    assert.equal(result.returnPlan.nextTask?.taskId, practice);
    assert.equal(result.returnPlan.nextTask?.publicTask.context.contextId, syntheticBaseContext("it.uxui"));
    assert.equal(result.returnPlan.savedStep?.stepIndex, 3);
    const serialized = JSON.stringify(result);
    assert.equal(serialized.includes("\"answerKey\":"), false);
    assert.equal(serialized.includes("correctOptionIds"), false);
    assert.equal(serialized.includes("referenceSolution"), false);
    assert.deepEqual(findForbiddenKeys(result), []);
    assert.equal(result.safety.answerKeyIncluded, false);
    assert.equal(result.safety.answerContentIncluded, false);
  });

  it("не возобновляет архивный сохранённый шаг и не рекомендует архивную цель", () => {
    const sel = freshSelection("it.uxui");
    const practice = readPrimaryPracticeTaskId(sel);
    const saved = syntheticSavedStep({ selectionInput: sel, taskId: practice });
    const archivedPrimary = evaluateReturnScenario(
      scenarioWith("it.uxui", {
        selectionInput: sel,
        savedStep: saved,
        archived: { objectiveIds: [readPrimaryObjectiveId(sel)], tasks: [] },
      }),
    );
    assert.equal(archivedPrimary.returnPlan.savedStepStatus, "archived");
    assert.ok(archivedPrimary.returnPlan.savedStepReasonCodes.includes("SAVED_STEP_ARCHIVED"));
    assert.equal(archivedPrimary.selection.selected?.objectiveId, "SYNTH-OBJ-UXUI-COLOR");
    assert.ok(archivedPrimary.reasonCodes.includes("OBJECTIVE_ARCHIVED_EXCLUDED"));

    const archivedAll = evaluateReturnScenario(
      scenarioWith("it.uxui", {
        selectionInput: sel,
        savedStep: saved,
        archived: archiveAllObjectives(sel),
      }),
    );
    assert.equal(archivedAll.selection.outcome, "no_action");
    assert.equal(archivedAll.returnPlan.mode, "no_action");
    assert.equal(archivedAll.selection.selected, null);
    assert.ok(archivedAll.selection.archivedExcluded.objectiveIds.includes(readPrimaryObjectiveId(sel)));
  });

  it("не возобновляет шаг с неподтверждённым материалом и выбирает допустимую альтернативу", () => {
    const sel = freshSelection("it.uxui");
    const practice = readPrimaryPracticeTaskId(sel);
    const unconfirmed = makeUnconfirmedPrimary(sel);
    const saved = syntheticSavedStep({ selectionInput: unconfirmed, taskId: practice });
    const result = evaluateReturnScenario(
      scenarioWith("it.uxui", {
        selectionInput: unconfirmed,
        savedStep: saved,
      }),
    );
    assert.equal(result.returnPlan.savedStepStatus, "unconfirmed");
    assert.ok(result.returnPlan.savedStepReasonCodes.includes("SAVED_STEP_UNCONFIRMED"));
    assert.equal(result.selection.selected?.objectiveId, "SYNTH-OBJ-UXUI-COLOR");
    assert.ok(
      result.selection.exclusions.objectives.some(
        (item) =>
          item.objectiveId === readPrimaryObjectiveId(sel) &&
          item.reasonCodes.includes("MATERIAL_UNCONFIRMED"),
      ),
    );
  });

  it("отклоняет сохранённый шаг другой версии, контекста, будущего и нехватки времени", () => {
    const sel = freshSelection("it.uxui");
    const practice = readPrimaryPracticeTaskId(sel);
    const baseSaved = syntheticSavedStep({ selectionInput: sel, taskId: practice });
    const versionMismatch = evaluateReturnScenario(
      scenarioWith("it.uxui", {
        selectionInput: sel,
        savedStep: { ...baseSaved, taskVersion: 2 },
      }),
    );
    assert.equal(versionMismatch.returnPlan.savedStepStatus, "version_mismatch");
    assert.ok(versionMismatch.returnPlan.savedStepReasonCodes.includes("SAVED_STEP_VERSION_MISMATCH"));
    assert.equal(versionMismatch.returnPlan.mode, "next_selection");

    const contextMismatch = evaluateReturnScenario(
      scenarioWith("it.uxui", {
        selectionInput: sel,
        savedStep: { ...baseSaved, contextId: "PRJ-CTX-OTHER" },
      }),
    );
    assert.equal(contextMismatch.returnPlan.savedStepStatus, "unavailable");
    assert.ok(contextMismatch.returnPlan.savedStepReasonCodes.includes("SAVED_STEP_CONTEXT_MISMATCH"));

    const future = evaluateReturnScenario(
      scenarioWith("it.uxui", {
        selectionInput: sel,
        savedStep: { ...baseSaved, savedAt: "2026-12-30T00:00:00.000Z" },
      }),
    );
    assert.equal(future.returnPlan.savedStepStatus, "unavailable");
    assert.ok(future.returnPlan.savedStepReasonCodes.includes("SAVED_STEP_FUTURE"));

    const tightSel = freshSelection("it.uxui", { availableTimeMinutes: 4 });
    const tightSaved = syntheticSavedStep({ selectionInput: tightSel, taskId: practice });
    const tight = evaluateReturnScenario(
      scenarioWith("it.uxui", {
        selectionInput: tightSel,
        savedStep: tightSaved,
      }),
    );
    assert.equal(tight.returnPlan.savedStepStatus, "unavailable");
    assert.ok(tight.returnPlan.savedStepReasonCodes.includes("SAVED_STEP_INSUFFICIENT_TIME"));
    assert.equal(tight.selection.outcome, "no_action");
    assert.ok(tight.selection.reasonCodes.includes("INSUFFICIENT_TIME"));
  });

  it("берёт следующую цель из алгоритма DS-09.6 без дублирования ранжирования", () => {
    const sel = freshSelection("it.uxui");
    const practice = readPrimaryPracticeTaskId(sel);
    const sc = scenarioWith("it.uxui", {
      selectionInput: sel,
      attempts: [
        evidence({ selectionInput: sel, taskId: practice, at: "2026-12-29T09:00:00.000Z", attemptId: "sel-1" }),
      ],
    });
    const result = evaluateReturnScenario(sc);
    const direct = selectNextLearningObjective(sel);
    assert.equal(result.selection.outcome, direct.outcome);
    assert.equal(result.selection.selected?.taskId, direct.selected?.taskId);
    assert.equal(result.selection.selected?.branch, direct.selected?.branch);
    assert.equal(result.selection.selected?.priorityScore, direct.selected?.priorityScore);
    assert.equal(result.returnPlan.mode, "next_selection");
    assert.equal(result.returnPlan.restartFromBeginning, true);
    assert.equal(result.returnPlan.nextTask?.source, "selection");
    assert.equal(result.returnPlan.nextTask?.publicTask.taskId, direct.selected?.taskId);
  });

  it("перенос требует новый контекст и отделяется от самостоятельной практики", () => {
    const sel = freshSelection("it.graphic");
    const practice = readPrimaryPracticeTaskId(sel);
    const transfer = readPrimaryTransferTaskId(sel);
    sel.attempts.push(
      syntheticAttempt({
        task: syntheticTaskOf(sel, practice),
        kind: "correct",
        at: "2026-12-29T08:00:00.000Z",
      }) as unknown as SelectionInput["attempts"][number],
    );
    const sc = scenarioWith("it.graphic", {
      selectionInput: sel,
      attempts: [
        evidence({ profession: "it.graphic", selectionInput: sel, taskId: practice, at: "2026-12-29T08:00:00.000Z", attemptId: "g-practice" }),
        evidence({ profession: "it.graphic", selectionInput: sel, taskId: transfer, at: "2026-12-29T09:00:00.000Z", attemptId: "g-transfer" }),
      ],
    });
    const result = evaluateReturnScenario(sc);
    const classes = Object.fromEntries(
      result.attemptClassification.items.map((item) => [item.attemptId, item.classification]),
    );
    assert.equal(classes["g-practice"], "independent");
    assert.equal(classes["g-transfer"], "transfer");
    assert.equal(result.attemptClassification.counts.transfer, 1);
    assert.equal(result.attemptClassification.counts.independent, 1);
    assert.ok(result.reasonCodes.includes("TRANSFER_CONFIRMED"));
    assert.equal(result.selection.selected?.branch, "transfer");
    assert.notEqual(
      result.selection.selected?.publicTask.context.contextId,
      syntheticBaseContext("it.graphic"),
    );

    // Тот же контекст не становится переносом, даже если вариант помечен transfer.
    const sameContextSel = clone(sel);
    const transferCandidate = sameContextSel.tasks.find((item) => {
      const task = item.task as Record<string, unknown>;
      return task.taskId === transfer;
    });
    assert.ok(transferCandidate);
    const taskRecord = transferCandidate!.task as Record<string, unknown>;
    (taskRecord.context as Record<string, unknown>).contextId = syntheticBaseContext("it.graphic");
    const sameContextEvidence = evidence({
      profession: "it.graphic",
      selectionInput: sameContextSel,
      taskId: transfer,
      at: "2026-12-29T09:00:00.000Z",
      attemptId: "g-same",
    });
    const sameContextResult = evaluateReturnScenario(
      scenarioWith("it.graphic", {
        selectionInput: sameContextSel,
        attempts: [sameContextEvidence],
      }),
    );
    const sameItem = sameContextResult.attemptClassification.items[0]!;
    assert.equal(sameItem.transferContextValid, false);
    assert.equal(sameItem.successConfirmed, false);
    assert.equal(sameItem.classification, "unverified");
    assert.ok(sameItem.reasonCodes.includes("ATTEMPT_INCOMPATIBLE_TASK"));
    assert.equal(sameContextResult.achievements.newlyIssued.some((item) => item.achievementId === "first_transfer"), false);
  });

  it("отделяет попытку с помощью, самостоятельную, перенос и ожидание эксперта", () => {
    const sel = addSyntheticOpenTask(freshSelection("it.uxui"), "it.uxui");
    const practice = readPrimaryPracticeTaskId(sel);
    const transfer = readPrimaryTransferTaskId(sel);
    const openTask = "SYNTH-OPEN-UXUI-PRAC";
    const sc = scenarioWith("it.uxui", {
      selectionInput: sel,
      attempts: [
        evidence({ selectionInput: sel, taskId: practice, at: "2026-12-29T08:00:00.000Z", attemptId: "c-ind" }),
        evidence({ selectionInput: sel, taskId: practice, at: "2026-12-29T08:10:00.000Z", attemptId: "c-hint", hintsUsed: 2 }),
        evidence({ selectionInput: sel, taskId: practice, at: "2026-12-29T08:20:00.000Z", attemptId: "c-wrong", kind: "wrong" }),
        evidence({ selectionInput: sel, taskId: practice, at: "2026-12-29T08:30:00.000Z", attemptId: "c-invalid", kind: "invalid" }),
        evidence({ selectionInput: sel, taskId: practice, at: "2026-12-29T08:40:00.000Z", attemptId: "c-draft", kind: "draft" }),
        evidence({ selectionInput: sel, taskId: transfer, at: "2026-12-29T08:50:00.000Z", attemptId: "c-transfer" }),
        evidence({ selectionInput: sel, taskId: transfer, at: "2026-12-29T09:00:00.000Z", attemptId: "c-transfer-hint", hintsUsed: 1 }),
        evidence({ selectionInput: sel, taskId: openTask, at: "2026-12-29T09:10:00.000Z", attemptId: "c-open" }),
      ],
    });
    const result = evaluateReturnScenario(sc);
    const classes = Object.fromEntries(
      result.attemptClassification.items.map((item) => [item.attemptId, item.classification]),
    );
    assert.equal(classes["c-ind"], "independent");
    assert.equal(classes["c-hint"], "assisted");
    assert.equal(classes["c-wrong"], "failed");
    assert.equal(classes["c-invalid"], "invalid_response");
    assert.equal(classes["c-draft"], "draft");
    assert.equal(classes["c-transfer"], "transfer");
    assert.equal(classes["c-transfer-hint"], "assisted");
    assert.equal(classes["c-open"], "awaiting_expert");
    assert.equal(result.attemptClassification.counts.independent, 1);
    assert.equal(result.attemptClassification.counts.transfer, 1);
    assert.equal(result.attemptClassification.counts.assisted, 2);
    assert.equal(result.attemptClassification.counts.awaiting_expert, 1);
    const open = result.attemptClassification.items.find((item) => item.attemptId === "c-open")!;
    assert.equal(open.successConfirmed, false);
    assert.ok(open.reasonCodes.includes("AWAITING_EXPERT_NOT_SUCCESS"));
    const hint = result.attemptClassification.items.find((item) => item.attemptId === "c-hint")!;
    assert.equal(hint.successConfirmed, false);
    assert.ok(hint.reasonCodes.includes("HELP_ATTEMPT_NOT_SUCCESS"));
    // Ожидание эксперта и помощь не дают самостоятельного успеха и достижений за них.
    assert.equal(result.goal?.currentWeekProgress, 2);
    assert.equal(result.achievements.newlyIssued.some((item) => item.achievementId === "first_independent_solution"), true);
  });

  it("помечает попытки вне каталога, архивные, неподтверждённые, будущие и конфликтные как unverified", () => {
    const sel = freshSelection("it.uxui");
    const practice = readPrimaryPracticeTaskId(sel);
    const unconfirmed = makeUnconfirmedPrimary(sel);
    const unconfirmedAttempt = evidence({
      selectionInput: unconfirmed,
      taskId: practice,
      at: "2026-12-29T08:00:00.000Z",
      attemptId: "u-unconfirmed",
    });
    const good = evidence({
      selectionInput: sel,
      taskId: practice,
      at: "2026-12-29T08:10:00.000Z",
      attemptId: "u-good",
    });
    assert.ok(unconfirmedAttempt.objectiveId === good.objectiveId);
    const sc = scenarioWith("it.uxui", {
        selectionInput: sel,
        archived: { objectiveIds: [], tasks: [] },
        attempts: [
          { ...good, attemptId: "u-unknown", taskId: "SYNTH-UNKNOWN-TASK" },
          good,
          good,
          { ...good, attemptId: "u-future", occurredAt: "2026-12-30T08:00:00.000Z" },
        ],
      });
    const result = evaluateReturnScenario(sc);
    const byId = new Map(result.attemptClassification.items.map((item) => [item.attemptId, item]));
    assert.equal(byId.get("u-unknown")?.classification, "unverified");
    assert.ok(byId.get("u-unknown")?.reasonCodes.includes("ATTEMPT_UNKNOWN_TASK"));
    assert.equal(byId.get("u-good")?.classification, "independent");
    assert.equal(byId.get("u-future")?.classification, "unverified");
    assert.ok(byId.get("u-future")?.reasonCodes.includes("ATTEMPT_FUTURE_EXCLUDED"));
    assert.equal(result.attemptClassification.duplicatesCollapsed, 1);
    assert.equal(result.goal?.cumulativeConfirmedActions, 1);

    // Конфликт одного attemptId с разным содержимым.
    const conflict = evaluateReturnScenario(
      scenarioWith("it.uxui", {
        selectionInput: sel,
        attempts: [
          { ...good, attemptId: "u-dup-conflict", status: "passed" },
          { ...good, attemptId: "u-dup-conflict", status: "failed" },
        ],
      }),
    );
    assert.equal(conflict.attemptClassification.counts.unverified, 1);
    assert.equal(conflict.attemptClassification.items.length, 1);
    assert.ok(
      conflict.attemptClassification.items.every((item) =>
        item.reasonCodes.includes("ATTEMPT_DUPLICATE_CONFLICT"),
      ),
    );

    // Попытка по цели с неподтверждённым материалом не подтверждает прогресс.
    const unconfirmedScenario = scenarioWith("it.uxui", {
      selectionInput: unconfirmed,
      attempts: [unconfirmedAttempt],
    });
    const unconfirmedResult = evaluateReturnScenario(unconfirmedScenario);
    const item = unconfirmedResult.attemptClassification.items[0]!;
    assert.equal(item.classification, "unverified");
    assert.ok(item.reasonCodes.includes("ATTEMPT_UNCONFIRMED_TASK"));
    assert.equal(unconfirmedResult.goal?.cumulativeConfirmedActions, 0);

    const archivedScenario = scenarioWith("it.uxui", {
      selectionInput: sel,
      archived: { objectiveIds: [], tasks: [{ taskId: practice, taskVersion: 1 }] },
      attempts: [evidence({ selectionInput: sel, taskId: practice, at: "2026-12-29T08:00:00.000Z", attemptId: "u-arch" })],
    });
    const archivedResult = evaluateReturnScenario(archivedScenario);
    assert.equal(archivedResult.attemptClassification.items[0]?.classification, "unverified");
    assert.ok(archivedResult.attemptClassification.items[0]?.reasonCodes.includes("ATTEMPT_ARCHIVED_TASK"));
  });

  it("проверяет область и дату расчёта до вызова DS-09.6", () => {
    const sel = freshSelection("it.uxui");
    const wrongProfession = scenarioWith("it.graphic", { selectionInput: sel });
    const mismatch = evaluateReturnScenarioSafe(wrongProfession);
    assert.equal(mismatch.ok, false);
    if (!mismatch.ok) {
      assert.ok(mismatch.issues.some((issue) => issue.includes("SCOPE_MISMATCH")));
    }
    const wrongDate = scenarioWith("it.uxui", {
      computedAt: "2026-12-30T12:00:00.000Z",
      selectionInput: sel,
    });
    const dateMismatch = evaluateReturnScenarioSafe(wrongDate);
    assert.equal(dateMismatch.ok, false);
    if (!dateMismatch.ok) {
      assert.ok(dateMismatch.issues.some((issue) => issue.includes("COMPUTED_AT_MISMATCH")));
    }
  });
});

describe("DS-09.7 · достижения", () => {
  it("выдаёт достижение однократно и не меняет грейд или самооценку", () => {
    const sel = freshSelection("it.uxui");
    const practice = readPrimaryPracticeTaskId(sel);
    const sc = scenarioWith("it.uxui", {
      selectionInput: sel,
      goalActions: [
        syntheticGoalCreateAction({ professionId: "it.uxui", target: 3, at: "2026-12-28T06:00:00.000Z" }),
      ],
      attempts: [evidence({ selectionInput: sel, taskId: practice, at: "2026-12-29T09:00:00.000Z", attemptId: "ach-1" })],
    });
    const first = evaluateReturnScenario(sc);
    const issued = first.achievements.newlyIssued;
    assert.equal(issued.length, 1);
    assert.equal(issued[0]!.achievementId, "first_independent_solution");
    assert.equal(issued[0]!.gradeChanged, false);
    assert.equal(issued[0]!.evidenceAttemptIds[0], "ach-1");
    assert.equal(first.unchangedState.grade?.gradeId, "junior");
    assert.equal(first.unchangedState.selfAssessment?.value, 4);

    const second = evaluateReturnScenario({ ...sc, achievementLedger: clone(issued) });
    assert.equal(second.achievements.newlyIssued.length, 0);
    assert.ok(second.achievements.alreadyIssued.some((item) => item.achievementId === "first_independent_solution"));
    assert.deepEqual(second.achievements.ledger, issued);
    assert.equal(sc.currentGrade?.gradeId, "junior");
  });

  it("не выдаёт награду за клики, черновик, помощь, ошибку и ожидание эксперта", () => {
    const sel = addSyntheticOpenTask(freshSelection("it.uxui"), "it.uxui");
    const practice = readPrimaryPracticeTaskId(sel);
    const openTask = "SYNTH-OPEN-UXUI-PRAC";
    const baseGoal = [
      syntheticGoalCreateAction({ professionId: "it.uxui", target: 5, at: "2026-12-28T06:00:00.000Z" }),
    ];
    const attempts = [
      evidence({ selectionInput: sel, taskId: practice, kind: "draft", at: "2026-12-29T08:00:00.000Z", attemptId: "n-draft" }),
      evidence({ selectionInput: sel, taskId: practice, kind: "wrong", at: "2026-12-29T08:10:00.000Z", attemptId: "n-wrong" }),
      evidence({ selectionInput: sel, taskId: practice, kind: "correct", hintsUsed: 2, at: "2026-12-29T08:20:00.000Z", attemptId: "n-hint" }),
      evidence({ selectionInput: sel, taskId: openTask, at: "2026-12-29T08:30:00.000Z", attemptId: "n-open" }),
    ];
    const result = evaluateReturnScenario(
      scenarioWith("it.uxui", { selectionInput: sel, goalActions: baseGoal, attempts }),
    );
    assert.equal(result.achievements.newlyIssued.length, 0);
    assert.equal(result.goal?.currentWeekProgress, 0);
  });

  it("выдаёт достижение за возврат после двух повторяющихся ошибок и не выдаёт после одной", () => {
    const sel = freshSelection("it.uxui");
    const practice = readPrimaryPracticeTaskId(sel);
    const wrong1 = evidence({ selectionInput: sel, taskId: practice, kind: "wrong", at: "2026-12-29T08:00:00.000Z", attemptId: "err-1" });
    const wrong2 = evidence({ selectionInput: sel, taskId: practice, kind: "wrong", at: "2026-12-29T08:10:00.000Z", attemptId: "err-2" });
    const pass = evidence({ selectionInput: sel, taskId: practice, kind: "correct", at: "2026-12-29T08:20:00.000Z", attemptId: "err-pass" });
    const recovered = evaluateReturnScenario(
      scenarioWith("it.uxui", {
        selectionInput: sel,
        goalActions: [syntheticGoalCreateAction({ professionId: "it.uxui", target: 5 })],
        attempts: [wrong1, wrong2, pass],
      }),
    );
    const recovery = recovered.achievements.newlyIssued.find((item) => item.achievementId === "error_recovery");
    assert.ok(recovery);
    assert.equal(recovery!.objectiveId, readPrimaryObjectiveId(sel));
    assert.ok(recovery!.evidenceAttemptIds.includes("err-pass"));
    assert.equal(recovered.repeatedErrors.repeatedObjectiveIds.length, 1);

    const once = evaluateReturnScenario(
      scenarioWith("it.uxui", {
        selectionInput: sel,
        goalActions: [syntheticGoalCreateAction({ professionId: "it.uxui", target: 5 })],
        attempts: [wrong1, pass],
      }),
    );
    assert.equal(once.achievements.newlyIssued.some((item) => item.achievementId === "error_recovery"), false);
    assert.equal(once.repeatedErrors.repeatedObjectiveIds.length, 0);
  });

  it("игнорирует записи журнала чужой области и не даёт им блокировать достижение", () => {
    const sel = freshSelection("it.uxui");
    const practice = readPrimaryPracticeTaskId(sel);
    const foreign = syntheticAchievementIssuance({
      achievementId: "first_independent_solution",
      professionId: "it.uxui",
      learnerRef: syntheticLearnerRef("it.uxui", "b"),
      evidenceAttemptIds: ["foreign-attempt"],
    });
    const result = evaluateReturnScenario(
      scenarioWith("it.uxui", {
        selectionInput: sel,
        achievementLedger: [foreign],
        attempts: [evidence({ selectionInput: sel, taskId: practice, at: "2026-12-29T09:00:00.000Z", attemptId: "own-1" })],
      }),
    );
    assert.equal(result.achievements.foreignLedgerEntriesIgnored, 1);
    assert.equal(result.achievements.newlyIssued.some((item) => item.achievementId === "first_independent_solution"), true);
    assert.ok(result.reasonCodes.includes("ACHIEVEMENT_FOREIGN_SCOPE_IGNORED"));
  });

  it("подтверждает перенос отдельным достижением только в новом контексте", () => {
    const sel = freshSelection("it.graphic");
    const practice = readPrimaryPracticeTaskId(sel);
    const transfer = readPrimaryTransferTaskId(sel);
    const result = evaluateReturnScenario(
      scenarioWith("it.graphic", {
        selectionInput: sel,
        goalActions: [syntheticGoalCreateAction({ professionId: "it.graphic", target: 5 })],
        attempts: [
          evidence({ profession: "it.graphic", selectionInput: sel, taskId: practice, at: "2026-12-29T08:00:00.000Z", attemptId: "tr-practice" }),
          evidence({ profession: "it.graphic", selectionInput: sel, taskId: transfer, at: "2026-12-29T09:00:00.000Z", attemptId: "tr-transfer" }),
        ],
      }),
    );
    const ids = result.achievements.newlyIssued.map((item) => item.achievementId).sort();
    assert.deepEqual(ids, ["first_independent_solution", "first_transfer"]);
  });
});

describe("DS-09.7 · комплексный кейс и разделение областей", () => {
  it("обрабатывает несколько целей, профессий, пользователей и грейдов без смешения", () => {
    const uxuiSel = freshSelection("it.uxui", { includeSecondary: false });
    const graphicSel = freshSelection("it.graphic", { includeSecondary: false });
    const leadSel = setSelectionGrade(uxuiSel, "lead", 3);
    const uxuiPractice = readPrimaryPracticeTaskId(uxuiSel);
    const graphicPractice = readPrimaryPracticeTaskId(graphicSel);
    const leadPractice = readPrimaryPracticeTaskId(leadSel);
    const scenarios = [
      scenarioWith("it.uxui", {
        learnerRef: "user-alpha",
        selectionInput: uxuiSel,
        goalActions: [syntheticGoalCreateAction({ professionId: "it.uxui", target: 1 })],
        attempts: [evidence({ selectionInput: uxuiSel, taskId: uxuiPractice, at: "2026-12-29T09:00:00.000Z", attemptId: "alpha-u" })],
        currentGrade: { gradeId: "junior", level: 1 },
      }),
      scenarioWith("it.uxui", {
        learnerRef: "user-beta",
        selectionInput: uxuiSel,
        goalActions: [syntheticGoalCreateAction({ professionId: "it.uxui", target: 1 })],
        attempts: [evidence({ selectionInput: uxuiSel, taskId: uxuiPractice, kind: "wrong", at: "2026-12-29T09:00:00.000Z", attemptId: "beta-u" })],
      }),
      scenarioWith("it.graphic", {
        learnerRef: "user-alpha",
        selectionInput: graphicSel,
        goalActions: [syntheticGoalCreateAction({ professionId: "it.graphic", target: 1 })],
        attempts: [evidence({ profession: "it.graphic", selectionInput: graphicSel, taskId: graphicPractice, at: "2026-12-29T09:00:00.000Z", attemptId: "alpha-g" })],
      }),
      scenarioWith("it.uxui", {
        learnerRef: "user-alpha",
        selectionInput: leadSel,
        targetGrade: { gradeId: "lead", level: 3 },
        goalActions: [syntheticGoalCreateAction({ professionId: "it.uxui", target: 1 })],
        attempts: [evidence({ selectionInput: leadSel, taskId: leadPractice, at: "2026-12-29T09:00:00.000Z", attemptId: "alpha-lead" })],
      }),
    ];
    const batch = syntheticBatchFromScenarios(scenarios);
    const result = evaluateEngagementBatch(batch);
    assert.equal(result.scenariosSeparated, true);
    assert.equal(result.results.length, 4);
    assert.equal(new Set(result.scopeKeys).size, 4);
    const byKey = new Map(
      result.results.map((item) => [
        `${item.scope.learnerRef}|${item.scope.professionId}|${item.scope.grade.gradeId}:${item.scope.grade.level}`,
        item,
      ]),
    );
    assert.equal(byKey.get("user-alpha|it.uxui|designer:2")?.attemptClassification.counts.independent, 1);
    assert.equal(byKey.get("user-beta|it.uxui|designer:2")?.attemptClassification.counts.failed, 1);
    assert.equal(byKey.get("user-beta|it.uxui|designer:2")?.attemptClassification.counts.independent, 0);
    assert.equal(byKey.get("user-alpha|it.graphic|designer:2")?.attemptClassification.counts.independent, 1);
    assert.equal(byKey.get("user-alpha|it.uxui|lead:3")?.attemptClassification.counts.independent, 1);
    assert.equal(byKey.get("user-alpha|it.uxui|designer:2")?.achievements.newlyIssued.length, 2);
    assert.equal(byKey.get("user-beta|it.uxui|designer:2")?.achievements.newlyIssued.length, 0);

    // Перестановка сценариев не меняет результат.
    const reversed = evaluateEngagementBatch(
      syntheticBatchFromScenarios([...scenarios].reverse()),
    );
    assert.deepEqual(reversed, result);
  });

  it("отклоняет дубль области в пакете и некорректный опаковый идентификатор", () => {
    const sel = freshSelection("it.uxui");
    const base = scenarioWith("it.uxui", { selectionInput: sel });
    const batch = syntheticBatchFromScenarios([
      base,
      { ...clone(base), attempts: [] },
    ]);
    const duplicate = evaluateEngagementBatchSafe(batch);
    assert.equal(duplicate.ok, false);
    if (!duplicate.ok) {
      assert.ok(duplicate.issues.some((issue) => issue.includes("повторяется область")));
    }
    const invalidRef = evaluateReturnScenarioSafe({
      ...base,
      learnerRef: "user@example.com",
    });
    assert.equal(invalidRef.ok, false);
    const raw = clone(base) as unknown as Record<string, unknown>;
    assert.equal(raw.schemaVersion, ENGAGEMENT_SCENARIO_INPUT_SCHEMA_VERSION);
    const batchRaw = {
      schemaVersion: ENGAGEMENT_BATCH_INPUT_SCHEMA_VERSION,
      synthetic: true,
      computedAt: base.computedAt,
      scenarios: [syntheticScenarioCoreFromFull(base)],
    };
    assert.equal(evaluateEngagementBatchSafe(batchRaw).ok, true);
  });

  it("не мутирует вход и возвращает неизменные грейд и самооценку", () => {
    const sel = freshSelection("it.uxui");
    const sc = scenarioWith("it.uxui", {
      selectionInput: sel,
      currentGrade: { gradeId: "junior", level: 1 },
      selfAssessment: { value: 4, scale: "1-5", updatedAt: "2026-12-20T00:00:00.000Z" },
    });
    const before = JSON.stringify(sc);
    const result = evaluateReturnScenario(sc);
    assert.equal(JSON.stringify(sc), before);
    assert.deepEqual(result.unchangedState.grade, { gradeId: "junior", level: 1 });
    assert.deepEqual(result.unchangedState.selfAssessment, {
      value: 4,
      scale: "1-5",
      updatedAt: "2026-12-20T00:00:00.000Z",
    });
    assert.equal(result.unchangedState.changed.grade, false);
    assert.equal(result.unchangedState.changed.selfAssessment, false);
  });
});

describe("DS-09.7 · события, версии, согласие и приватность аналитики", () => {
  it("строит воронку, возврат к черновику, активность, ошибки, перенос и ретеншен по двум профессиям", () => {
    for (const profession of ["it.uxui", "it.graphic"] as const) {
      const result = computeLearningAnalytics(syntheticAnalyticsInput(profession));
      assert.equal(result.cohorts.length, 1);
      const cohort = result.cohorts[0]!;
      assert.equal(cohort.cohort.professionId, profession);
      assert.equal(cohort.learnerCount, 2);
      assert.equal(cohort.funnel.enteredLearners, 2);
      assert.equal(cohort.funnel.submittedLearners, 2);
      assert.equal(cohort.funnel.independentPassedLearners, 2);
      assert.equal(cohort.funnel.rates.entryToSubmit.rate, 1);
      assert.equal(cohort.funnel.rates.practiceToTransfer.rate, 0.5);
      assert.equal(cohort.drafts.returnRate.rate, 0.5);
      assert.equal(cohort.drafts.stepReturnRate.rate, 0.5);
      assert.equal(cohort.errors.learnersWithRepeatedError, 1);
      assert.equal(cohort.errors.repeatedErrorRate.rate, 1);
      assert.equal(cohort.errors.repeatedGroups[0]?.code, "C1");
      assert.equal(cohort.errors.repeatedGroups[0]?.attemptCount, 2);
      assert.equal(cohort.transfer.confirmedTransfers, 1);
      assert.equal(cohort.transfer.independentTransferAttempts, 1);
      assert.equal(cohort.transfer.sameContextRejected, 1);
      assert.equal(cohort.transfer.transferSuccessRate.rate, 1);
      assert.equal(cohort.transfer.eligibilityRate.rate, 0.5);
      const sameContextAttempt = result.learners
        .flatMap((learner) => learner.attempts.items)
        .find((item) => item.attemptId === `SYNTH-ATT-${profession === "it.uxui" ? "UXUI" : "GRAPHIC"}-B-TRANSFER-SAME`);
      assert.equal(sameContextAttempt?.classification, "independent");
      assert.equal(sameContextAttempt?.transferContextValid, false);
      assert.ok(sameContextAttempt?.reasonCodes.includes("TRANSFER_CONTEXT_NOT_NEW"));
      assert.equal(cohort.retention.status, "hypothesis");
      assert.equal(cohort.retention.hypothesisId, "ds09.2-d1-d7-d30");
      const d1 = cohort.retention.windows.find((window) => window.windowCode === "D1")!;
      const d7 = cohort.retention.windows.find((window) => window.windowCode === "D7")!;
      const d30 = cohort.retention.windows.find((window) => window.windowCode === "D30")!;
      assert.equal(d1.matureEntries, 2);
      assert.equal(d1.meaningfulReturns, 2);
      assert.equal(d1.meaningfulReturnRate.rate, 1);
      assert.equal(d7.matureEntries, 2);
      assert.equal(d7.noData, 1);
      assert.equal(d7.assistedReturns, 1);
      assert.equal(d7.meaningfulReturnRate.rate, 0);
      assert.equal(d7.qualityAmongActive.rate, 0);
      assert.equal(cohort.retention.noDataIsNotFailure, true);
      assert.equal(d30.matureEntries, 2);
      assert.equal(d30.meaningfulReturns, 1);
      assert.equal(d30.failedReturns, 1);
      assert.equal(d30.meaningfulReturnRate.rate, 0.5);
      assert.equal(cohort.learningQuality.independentSuccessRate.rate, 0.625);
      assert.equal(cohort.learningQuality.assistedAttempts, 1);
      assert.equal(cohort.learningQuality.awaitingExpertAttempts, 0);
      assert.ok(cohort.reasonCodes.includes("RETENTION_HYPOTHESIS"));
      assert.ok(cohort.reasonCodes.includes("LEARNING_QUALITY_SEPARATE"));
      assert.equal(result.safety.answerContentIncluded, false);
      assert.equal(result.safety.personalDataIncluded, false);
      assert.equal(result.safety.rawEventPayloadReturned, false);
      assert.equal(result.safety.notificationsSent, false);
    }
  });

  it("сворачивает дубли событий, разрешает версии, отклоняет конфликт и будущие события", () => {
    const base = clone(syntheticAnalyticsInput("it.uxui"));
    const first = base.events[0]!;
    const duplicateSource = base.events[1]!;
    const duplicate = clone(duplicateSource);
    const duplicateOnly = { ...clone(duplicateSource), eventId: "SYNTH-EV-DUP-ONLY" };
    const duplicateOnlyCopy = clone(duplicateOnly);
    const version1 = { ...clone(first), eventId: "SYNTH-EV-VERSIONED" };
    const version2 = {
      ...clone(version1),
      eventVersion: 2,
      taskId: readPrimaryPracticeTaskId(freshSelection("it.uxui", { includeSecondary: false })),
    };
    const conflictBase = { ...clone(first), eventId: "SYNTH-EV-CONFLICT" };
    const conflict = { ...clone(conflictBase), occurredAt: "2027-01-04T09:56:00.000Z" };
    const future = {
      ...clone(first),
      eventId: "SYNTH-EV-FUTURE",
      occurredAt: "2030-01-01T00:00:00.000Z",
    };
    base.events = [
      duplicate,
      ...base.events,
      duplicateOnly,
      duplicateOnlyCopy,
      version1,
      version2,
      conflictBase,
      conflict,
      future,
    ];
    const result = computeLearningAnalytics(engagementAnalyticsInputSchema.parse(base));
    assert.equal(result.eventProcessing.inputEvents, base.events.length);
    assert.ok(result.eventProcessing.duplicatesCollapsed >= 1);
    assert.equal(result.eventProcessing.versionSuperseded, 1);
    assert.equal(result.eventProcessing.conflictsRejected, 2);
    assert.equal(result.eventProcessing.futureEventsExcluded, 1);
    assert.ok(result.reasonCodes.includes("EVENT_DUPLICATE_COLLAPSED"));
    assert.ok(result.reasonCodes.includes("EVENT_VERSION_SUPERSEDED"));
    assert.ok(result.reasonCodes.includes("EVENT_VERSION_CONFLICT"));
    assert.ok(result.reasonCodes.includes("EVENT_AFTER_COMPUTED_AT"));
    assert.ok(
      result.eventProcessing.rejectedEvents.some((item) => item.reasonCode === "EVENT_VERSION_CONFLICT"),
    );

    // Неизвестная версия схемы события отклоняется до расчёта.
    const badSchema = clone(syntheticAnalyticsInput("it.uxui"));
    (badSchema.events[0] as unknown as Record<string, unknown>).schemaVersion = "ds09.7-analytics-event/99";
    const parsed = engagementAnalyticsInputSchema.safeParse(badSchema);
    assert.equal(parsed.success, false);
    const safe = computeLearningAnalyticsSafe(badSchema);
    assert.equal(safe.ok, false);
  });

  it("исключает события без согласия и после отзыва, не смешивая пользователей", () => {
    const missingBase = clone(syntheticAnalyticsInput("it.uxui"));
    missingBase.consentRecords = missingBase.consentRecords.filter(
      (record) => record.learnerRef !== syntheticLearnerRef("it.uxui", "b"),
    );
    const missing = computeLearningAnalytics(engagementAnalyticsInputSchema.parse(missingBase));
    assert.ok(missing.eventProcessing.consentMissing > 0);
    assert.equal(missing.cohorts[0]!.learnerCount, 1);
    assert.equal(missing.cohorts[0]!.funnel.enteredLearners, 1);
    assert.ok(missing.reasonCodes.includes("EVENT_CONSENT_MISSING"));

    const revokedBase = clone(syntheticAnalyticsInput("it.uxui"));
    revokedBase.consentRecords.push(
      syntheticAnalyticsConsent({
        learnerRef: syntheticLearnerRef("it.uxui", "a"),
        status: "revoked",
        effectiveAt: "2027-01-10T00:00:00.000Z",
        consentId: "SYNTH-CONSENT-REVOKE",
        consentVersion: 2,
      }),
    );
    const revoked = computeLearningAnalytics(engagementAnalyticsInputSchema.parse(revokedBase));
    assert.equal(revoked.eventProcessing.consentRevoked, 2);
    assert.equal(revoked.cohorts[0]!.funnel.enteredLearners, 2);
    assert.ok(revoked.reasonCodes.includes("EVENT_CONSENT_REVOKED"));
    // События до отзыва остаются в расчёте.
    assert.equal(revoked.learners.find((item) => item.scope.learnerRef === syntheticLearnerRef("it.uxui", "a"))?.attempts.submittedAttempts, 5);
  });

  it("дата расчёта отсекает будущую версию события до разрешения версий", () => {
    const first = syntheticAnalyticsInput("it.uxui").events[0]!;
    const past = {
      ...clone(first),
      eventId: "SYNTH-EV-POINT-IN-TIME",
      occurredAt: "2027-01-04T09:55:00.000Z",
    };
    const futureVersion = {
      ...clone(past),
      eventVersion: 2,
      occurredAt: "2030-01-01T00:00:00.000Z",
    };
    const result = computeLearningAnalytics(
      analyticsInput(
        [past, futureVersion],
        [syntheticAnalyticsConsent({ learnerRef: first.scope.learnerRef })],
        "2027-02-15T12:00:00.000Z",
      ),
    );
    assert.equal(result.eventProcessing.futureEventsExcluded, 1);
    assert.equal(result.eventProcessing.versionSuperseded, 0);
    assert.equal(result.eventProcessing.acceptedEvents, 1);
    assert.equal(result.cohorts[0]?.funnel.enteredLearners, 1);
  });

  it("разделяет когорты по профессии и грейду и не сворачивает события разных пользователей", () => {
    const uxui = clone(syntheticAnalyticsInput("it.uxui"));
    const graphic = clone(syntheticAnalyticsInput("it.graphic"));
    const sameId = {
      ...clone(uxui.events[0]!),
      scope: scope("learn-third", "it.uxui"),
    };
    const raw = {
      schemaVersion: ENGAGEMENT_ANALYTICS_INPUT_SCHEMA_VERSION,
      synthetic: true,
      computedAt: uxui.computedAt,
      events: [...uxui.events, ...graphic.events, sameId],
      consentRecords: [
        ...uxui.consentRecords,
        ...graphic.consentRecords,
        syntheticAnalyticsConsent({ learnerRef: "learn-third" }),
      ],
    };
    const combined = computeLearningAnalytics(engagementAnalyticsInputSchema.parse(raw));
    assert.equal(combined.cohorts.length, 2);
    assert.equal(combined.eventProcessing.duplicatesCollapsed, 0);
    const byProfession = new Map(combined.cohorts.map((item) => [item.cohort.professionId, item]));
    assert.equal(byProfession.get("it.uxui")?.learnerCount, 3);
    assert.equal(byProfession.get("it.graphic")?.learnerCount, 2);
    assert.equal(byProfession.get("it.uxui")?.learningQuality.independentSuccessRate.rate, 0.625);

    const gradeBase = clone(syntheticAnalyticsInput("it.uxui"));
    const seniorEvents = gradeBase.events.slice(0, 3).map((event) => ({
      ...clone(event),
      eventId: `${event.eventId}-SENIOR`,
      scope: {
        learnerRef: "learn-senior",
        professionId: "it.uxui",
        grade: { gradeId: "designer", level: 3 },
      },
    }));
    gradeBase.events.push(...seniorEvents);
    gradeBase.consentRecords.push(syntheticAnalyticsConsent({ learnerRef: "learn-senior" }));
    const graded = computeLearningAnalytics(engagementAnalyticsInputSchema.parse(gradeBase));
    assert.equal(graded.cohorts.length, 2);
    const levels = graded.cohorts.map((item) => item.cohort.gradeLevel).sort();
    assert.deepEqual(levels, [2, 3]);
    assert.ok(graded.cohorts.every((item) => item.cohort.professionId === "it.uxui"));
  });

  it("явно задаёт знаменатели и возвращает недостаток данных вместо нулевого знаменателя", () => {
    const empty = computeLearningAnalytics(
      analyticsInput([], [], "2027-02-15T12:00:00.000Z"),
    );
    assert.equal(empty.cohorts.length, 0);
    assert.ok(empty.reasonCodes.includes("NO_DATA"));
    assert.equal(empty.eventProcessing.acceptedEvents, 0);

    const fields = taskFields("it.uxui");
    const learner = scope("learn-single");
    const opened = {
      ...eventBase({
        eventId: "ev-open-only",
        eventType: "task_opened",
        occurredAt: "2027-01-04T10:00:00.000Z",
        scope: learner,
      }),
      ...fields,
    };
    const result = computeLearningAnalytics(
      analyticsInput([opened], [syntheticAnalyticsConsent({ learnerRef: "learn-single" })], "2027-01-05T12:00:00.000Z"),
    );
    const cohort = result.cohorts[0]!;
    assert.equal(cohort.funnel.enteredLearners, 1);
    assert.equal(cohort.funnel.submittedLearners, 0);
    assert.equal(cohort.funnel.rates.entryToSubmit.rate, 0);
    assert.equal(cohort.funnel.rates.submitToIndependent.rate, null);
    assert.equal(cohort.funnel.rates.submitToIndependent.status, "insufficient_data");
    assert.deepEqual(cohort.funnel.rates.submitToIndependent.reasonCodes, ["INSUFFICIENT_DATA"]);
    assert.equal(cohort.drafts.returnRate.rate, null);
    assert.equal(cohort.errors.repeatedErrorRate.rate, null);
    assert.equal(cohort.transfer.transferSuccessRate.rate, null);
    assert.equal(cohort.learningQuality.independentSuccessRate.rate, null);
    assert.equal(cohort.retention.windows[0]?.matureEntries, 0);
    assert.equal(cohort.retention.windows[0]?.meaningfulReturnRate.rate, null);
    assert.ok(cohort.reasonCodes.includes("INSUFFICIENT_DATA"));
  });

  it("считает возврат к черновику только для того же сохранённого шага и помечает сиротские продолжения", () => {
    const base = clone(syntheticAnalyticsInput("it.uxui"));
    const resume = base.events.find(
      (event) =>
        event.eventType === "draft_resumed" &&
        event.scope.learnerRef === syntheticLearnerRef("it.uxui", "a"),
    );
    assert.ok(resume && resume.eventType === "draft_resumed");
    (resume as { savedStep: { stepId: string; stepIndex: number; totalSteps: number } }).savedStep.stepId = "other-step";
    const result = computeLearningAnalytics(engagementAnalyticsInputSchema.parse(base));
    const cohort = result.cohorts[0]!;
    assert.equal(cohort.drafts.returnRate.rate, 0);
    assert.equal(cohort.drafts.draftResumedLearners, 0);
    assert.equal(result.eventProcessing.orphanResumes, 1);
    assert.ok(result.learners.some((item) => item.reasonCodes.includes("DRAFT_NOT_RETURNED")));
  });

  it("считает активность по локальной дате события и отделяет осмысленную активность", () => {
    const fields = taskFields("it.uxui");
    const mos = scope("learn-mos");
    const la = scope("learn-la");
    const events = [
      {
        ...eventBase({
          eventId: "act-mos-open",
          eventType: "task_opened",
          occurredAt: "2026-12-27T22:30:00.000Z",
          timezone: "Europe/Moscow",
          scope: mos,
        }),
        ...fields,
      },
      {
        ...eventBase({
          eventId: "act-mos-pass",
          eventType: "attempt_submitted",
          occurredAt: "2026-12-27T22:35:00.000Z",
          timezone: "Europe/Moscow",
          scope: mos,
        }),
        ...fields,
        baseContextId: syntheticBaseContext("it.uxui"),
        attemptId: "act-mos-att",
        attemptNumber: 1,
        status: "passed",
        supportLevel: "independent",
        hintsUsed: 0,
        errorCodes: [],
      },
      {
        ...eventBase({
          eventId: "act-la-open",
          eventType: "task_opened",
          occurredAt: "2026-12-27T22:30:00.000Z",
          timezone: "America/Los_Angeles",
          scope: la,
        }),
        ...fields,
      },
      {
        ...eventBase({
          eventId: "act-la-pass",
          eventType: "attempt_submitted",
          occurredAt: "2026-12-27T22:35:00.000Z",
          timezone: "America/Los_Angeles",
          scope: la,
        }),
        ...fields,
        baseContextId: syntheticBaseContext("it.uxui"),
        attemptId: "act-la-att",
        attemptNumber: 1,
        status: "passed",
        supportLevel: "independent",
        hintsUsed: 0,
        errorCodes: [],
      },
    ];
    const result = computeLearningAnalytics(
      analyticsInput(
        events,
        [
          syntheticAnalyticsConsent({ learnerRef: "learn-mos", effectiveAt: "2026-12-01T00:00:00.000Z" }),
          syntheticAnalyticsConsent({ learnerRef: "learn-la", effectiveAt: "2026-12-01T00:00:00.000Z" }),
        ],
        "2026-12-29T12:00:00.000Z",
      ),
    );
    const mosResult = result.learners.find((item) => item.scope.learnerRef === "learn-mos")!;
    const laResult = result.learners.find((item) => item.scope.learnerRef === "learn-la")!;
    assert.deepEqual(mosResult.activity.activeDates, ["2026-12-28"]);
    assert.deepEqual(laResult.activity.activeDates, ["2026-12-27"]);
    assert.deepEqual(mosResult.activity.meaningfulDates, ["2026-12-28"]);
    assert.deepEqual(laResult.activity.meaningfulDates, ["2026-12-27"]);
    const cohort = result.cohorts[0]!;
    assert.equal(cohort.activity.activeLearners, 2);
    assert.equal(cohort.activity.meaningfulActiveLearners, 2);
    assert.ok(cohort.reasonCodes.includes("ACTIVITY_SEPARATE_FROM_QUALITY"));
  });

  it("отделяет повторные ошибки от подсказок и считает перенос без помощи и ожидания эксперта", () => {
    const base = clone(syntheticAnalyticsInput("it.uxui"));
    const hintWrong = base.events.find(
      (event) =>
        event.eventType === "attempt_submitted" &&
        event.attemptId === "SYNTH-ATT-UXUI-A-1",
    );
    assert.ok(hintWrong && hintWrong.eventType === "attempt_submitted");
    (hintWrong as { supportLevel: string; hintsUsed: number }).supportLevel = "with_hint";
    (hintWrong as { supportLevel: string; hintsUsed: number }).hintsUsed = 1;
    const baseResult = computeLearningAnalytics(engagementAnalyticsInputSchema.parse(base));
    const cohort = baseResult.cohorts[0]!;
    assert.equal(cohort.errors.learnersWithRepeatedError, 0);
    assert.equal(cohort.errors.learnersWithErrorAttempts, 1);
    assert.equal(cohort.errors.repeatedErrorRate.rate, 0);
    assert.deepEqual(cohort.errors.repeatedGroups, []);
    assert.ok(cohort.reasonCodes.includes("ASSISTED_NOT_SUCCESS"));

    // Добавляем неудачный перенос, перенос с подсказкой и ожидающий эксперта.
    const extra = clone(syntheticAnalyticsInput("it.uxui"));
    const fields = taskFields("it.uxui");
    const transferFields = {
      ...fields,
      contextId: syntheticTransferContext("it.uxui"),
      variantKind: "transfer" as const,
    };
    const b = scope(syntheticLearnerRef("it.uxui", "b"));
    const failedTransfer = {
      ...eventBase({
        eventId: "ev-transfer-fail",
        eventType: "attempt_submitted",
        occurredAt: "2027-01-07T12:00:00.000Z",
        scope: b,
      }),
      ...transferFields,
      baseContextId: syntheticBaseContext("it.uxui"),
      attemptId: "att-transfer-fail",
      attemptNumber: 2,
      status: "failed" as const,
      supportLevel: "independent" as const,
      hintsUsed: 0,
      errorCodes: ["C1"],
    };
    const assistedTransfer = {
      ...eventBase({
        eventId: "ev-transfer-assisted",
        eventType: "attempt_submitted",
        occurredAt: "2027-01-07T13:00:00.000Z",
        scope: b,
      }),
      ...transferFields,
      baseContextId: syntheticBaseContext("it.uxui"),
      attemptId: "att-transfer-assisted",
      attemptNumber: 3,
      status: "passed" as const,
      supportLevel: "with_hint" as const,
      hintsUsed: 1,
      errorCodes: [],
    };
    const awaitingTransfer = {
      ...eventBase({
        eventId: "ev-transfer-awaiting",
        eventType: "attempt_submitted",
        occurredAt: "2027-01-07T14:00:00.000Z",
        scope: b,
      }),
      ...transferFields,
      baseContextId: syntheticBaseContext("it.uxui"),
      attemptId: "att-transfer-awaiting",
      attemptNumber: 4,
      status: "pending_expert" as const,
      supportLevel: "independent" as const,
      hintsUsed: 0,
      errorCodes: [],
    };
    extra.events.push(
      ...[failedTransfer, assistedTransfer, awaitingTransfer] as unknown as AnalyticsEventInput[],
    );
    const transferResult = computeLearningAnalytics(engagementAnalyticsInputSchema.parse(extra));
    const transferCohort = transferResult.cohorts[0]!;
    assert.equal(transferCohort.transfer.independentTransferAttempts, 2);
    assert.equal(transferCohort.transfer.confirmedTransfers, 1);
    assert.equal(transferCohort.transfer.failedTransfers, 1);
    assert.equal(transferCohort.transfer.transferSuccessRate.rate, 0.5);
    assert.equal(transferCohort.transfer.assistedTransferAttempts, 1);
    assert.equal(transferCohort.transfer.awaitingExpertTransferAttempts, 1);
    assert.equal(transferCohort.learningQuality.awaitingExpertAttempts, 1);
    assert.equal(transferCohort.learningQuality.assistedAttempts, 2);
    assert.ok(transferCohort.reasonCodes.includes("TRANSFER_SAME_CONTEXT_REJECTED"));
  });

  it("считает D1/D7/D30 только по зрелым когортам и отделяет отсутствие данных от провала", () => {
    const base = clone(syntheticAnalyticsInput("it.uxui"));
    const early = computeLearningAnalytics(
      engagementAnalyticsInputSchema.parse({
        ...base,
        computedAt: "2027-01-20T12:00:00.000Z",
      }),
    );
    const earlyCohort = early.cohorts[0]!;
    const d1 = earlyCohort.retention.windows.find((window) => window.windowCode === "D1")!;
    const d7 = earlyCohort.retention.windows.find((window) => window.windowCode === "D7")!;
    const d30 = earlyCohort.retention.windows.find((window) => window.windowCode === "D30")!;
    assert.equal(d1.matureEntries, 2);
    assert.equal(d7.matureEntries, 2);
    assert.equal(d30.matureEntries, 0);
    assert.equal(d30.immatureEntries, 2);
    assert.equal(d30.meaningfulReturnRate.rate, null);
    assert.equal(d30.meaningfulReturnRate.status, "insufficient_data");
    assert.ok(d30.reasonCodes.includes("IMMATURE_ENTRY"));
    assert.ok(d30.reasonCodes.includes("INSUFFICIENT_DATA"));

    // Граница зрелости: ровно entry + 2 суток для D1 делает запись зрелой.
    const boundary = clone(syntheticAnalyticsInput("it.uxui"));
    const boundaryResult = computeLearningAnalytics(
      engagementAnalyticsInputSchema.parse({
        ...boundary,
        computedAt: "2027-01-06T10:05:00.000Z",
      }),
    );
    const boundaryD1 = boundaryResult.cohorts[0]!.retention.windows.find(
      (window) => window.windowCode === "D1",
    )!;
    assert.equal(boundaryD1.matureEntries, 1);
    assert.equal(boundaryD1.immatureEntries, 1);
    assert.equal(boundaryD1.meaningfulReturns, 1);

    // Ретеншен и качество обучения — отдельные блоки, без единого балла.
    const full = computeLearningAnalytics(syntheticAnalyticsInput("it.uxui"));
    const cohort = full.cohorts[0]!;
    assert.notEqual(
      cohort.retention.windows[0]!.meaningfulReturnRate.rate,
      cohort.learningQuality.independentSuccessRate.rate,
    );
    assert.equal("score" in cohort, false);
    assert.ok(cohort.retention.reasonCodes.includes("RETENTION_HYPOTHESIS"));
  });

  it("не принимает содержимое ответа, эталон и персональные данные, но принимает проекцию реальной попытки", () => {
    const base = clone(syntheticAnalyticsInput("it.uxui"));
    const withResponse = clone(base) as unknown as { events: Array<Record<string, unknown>> };
    withResponse.events[0]!.response = "SYNTHETIC_RESPONSE_MARKER";
    assert.equal(computeLearningAnalyticsSafe(withResponse).ok, false);

    const withAnswerKey = clone(base) as unknown as { events: Array<Record<string, unknown>> };
    withAnswerKey.events[0]!.answerKey = { correctOptionIds: ["opt-toggle"] };
    assert.equal(computeLearningAnalyticsSafe(withAnswerKey).ok, false);

    const withEmail = clone(base) as unknown as {
      events: Array<Record<string, unknown>>;
    };
    withEmail.events[0]!.scope = { ...scope("user"), learnerRef: "user@example.com" };
    assert.equal(computeLearningAnalyticsSafe(withEmail).ok, false);

    // Реальная попытка DS-09.5 с ответом проецируется без ответа и эталона.
    const sel = freshSelection("it.uxui");
    const practice = readPrimaryPracticeTaskId(sel);
    const task = syntheticTaskOf(sel, practice);
    const record = createAttemptRecord({
      task,
      attemptNumber: 1,
      hintsUsed: 0,
      now: new Date("2026-12-29T09:00:00.000Z"),
      attemptId: "real-attempt-1",
    });
    const submitted = submitAttempt({
      task,
      attempt: record,
      rawResponse: syntheticCorrectEnvelope(task, 0),
      now: new Date("2026-12-29T09:01:00.000Z"),
    }).attempt;
    const projected = projectAttemptEvidence({
      record: submitted,
      objectiveId: readPrimaryObjectiveId(sel),
      objectiveVersion: 1,
      contextId: syntheticBaseContext("it.uxui"),
      baseContextId: syntheticBaseContext("it.uxui"),
      variantKind: "practice",
    });
    assert.equal("response" in projected, false);
    assert.equal(JSON.stringify(projected).includes("opt-toggle"), false);
    assert.equal(JSON.stringify(projected).includes("SYNTH"), true);
    const scenario = evaluateReturnScenario(
      scenarioWith("it.uxui", { selectionInput: sel, attempts: [projected] }),
    );
    const serialized = JSON.stringify(scenario);
    assert.equal(serialized.includes("correctOptionIds"), false);
    assert.equal(serialized.includes("\"rationale\":"), false);
    assert.equal(serialized.includes("рациональное"), false);
    assert.deepEqual(findForbiddenKeys(scenario), []);
  });

  it("помечает сиротские разрешения эксперта и дубли отправки одной попытки", () => {
    const fields = taskFields("it.uxui");
    const learner = scope("learn-dedup");
    const submit = {
      ...eventBase({
        eventId: "ev-attempt-1",
        eventType: "attempt_submitted",
        occurredAt: "2027-01-04T10:00:00.000Z",
        scope: learner,
      }),
      ...fields,
      baseContextId: syntheticBaseContext("it.uxui"),
      attemptId: "att-once",
      attemptNumber: 1,
      status: "pending_expert",
      supportLevel: "independent",
      hintsUsed: 0,
      errorCodes: [],
    };
    const duplicateSubmit = {
      ...clone(submit),
      eventId: "ev-attempt-1-replay",
      occurredAt: "2027-01-04T10:01:00.000Z",
    };
    const resolved = {
      ...eventBase({
        eventId: "ev-attempt-1-resolved",
        eventType: "attempt_resolved",
        occurredAt: "2027-01-04T10:05:00.000Z",
        scope: learner,
      }),
      attemptId: "att-once",
      resolution: "confirmed",
    };
    const orphan = {
      ...eventBase({
        eventId: "ev-attempt-orphan-resolved",
        eventType: "attempt_resolved",
        occurredAt: "2027-01-04T10:06:00.000Z",
        scope: learner,
      }),
      attemptId: "att-missing",
      resolution: "confirmed",
    };
    const result = computeLearningAnalytics(
      analyticsInput(
        [submit, duplicateSubmit, resolved, orphan],
        [syntheticAnalyticsConsent({ learnerRef: "learn-dedup" })],
        "2027-02-15T12:00:00.000Z",
      ),
    );
    assert.equal(result.eventProcessing.duplicateAttemptSubmissions, 1);
    assert.equal(result.eventProcessing.resolutionsApplied, 1);
    assert.equal(result.eventProcessing.orphanResolutions, 1);
    assert.equal(result.cohorts[0]!.learningQuality.submittedAttempts, 1);
    assert.equal(result.cohorts[0]!.learningQuality.awaitingExpertAttempts, 0);
    assert.equal(result.learners[0]!.attempts.items[0]?.classification, "independent");
    assert.equal(result.learners[0]!.attempts.items[0]?.resolutionApplied, true);
  });

  it("подтверждает неизменность политики и отсутствие уведомлений и реальных отправок", () => {
    const result = computeLearningAnalytics(syntheticAnalyticsInput("it.graphic"));
    assert.equal(result.policyVersion, ENGAGEMENT_POLICY_VERSION);
    assert.equal(result.definitions.consent.scope, ANALYTICS_CONSENT_SCOPE);
    assert.deepEqual(result.definitions.consent.contentFieldsStored, []);
    assert.equal(result.safety.notificationsSent, false);
    assert.equal(result.safety.answerKeyIncluded, false);
    assert.equal(result.safety.personalDataIncluded, false);
    assert.ok(result.reasonCodes.includes("NOTIFICATIONS_DISABLED"));

    const scenario = evaluateReturnScenario(scenarioWith("it.graphic"));
    assert.equal(scenario.safety.notificationsSent, false);
    assert.ok(scenario.reasonCodes.includes("NOTIFICATIONS_DISABLED"));
    assert.equal(scenario.goal?.penaltyApplied, false);
  });

  it("не мутирует журнал достижений и корректно работает без целей", () => {
    const sel = freshSelection("it.uxui");
    const practice = readPrimaryPracticeTaskId(sel);
    const ledger: AchievementIssuance[] = [
      syntheticAchievementIssuance({
        achievementId: "first_independent_solution",
        professionId: "it.uxui",
        evidenceAttemptIds: ["seed-1"],
      }),
    ];
    const result = evaluateReturnScenario(
      scenarioWith("it.uxui", {
        selectionInput: sel,
        goalActions: [],
        achievementLedger: ledger,
        attempts: [evidence({ selectionInput: sel, taskId: practice, at: "2026-12-29T09:00:00.000Z", attemptId: "no-goal-1" })],
      }),
    );
    assert.equal(result.goal, null);
    assert.ok(result.reasonCodes.includes("GOAL_NO_GOAL"));
    assert.equal(result.achievements.newlyIssued.length, 0);
    assert.equal(result.achievements.alreadyIssued.some((item) => item.achievementId === "first_independent_solution"), true);
    assert.equal(ledger.length, 1);
    assert.equal(achievementIssuanceSchema.safeParse(ledger[0]).success, true);
    const pure = evaluateAchievements({
      scope: {
        learnerRef: syntheticLearnerRef("it.uxui", "a"),
        professionId: "it.uxui",
        grade: { gradeId: "designer", level: 2 },
      },
      computedAt: "2026-12-29T12:00:00.000Z",
      ledger: [],
      attempts: [],
      goal: null,
    });
    assert.equal(pure.newlyIssued.length, 0);
  });
});

describe("DS-09.7 · повторная проверка событий", () => {
  function expertTimeline(submitted: string, resolved: string) {
    const input = syntheticAnalyticsInput("it.uxui");
    input.events = input.events.filter(e => e.eventId.endsWith("-A-ATT-3") ||
      e.eventId.endsWith("-A-TRANSFER-SUBMIT") || e.eventType === "attempt_resolved");
    assert.equal(input.events.length, 3);
    for (const e of input.events) {
      if (e.eventType === "attempt_resolved") e.occurredAt = resolved;
      if (e.eventType === "attempt_submitted" && e.status === "pending_expert") e.occurredAt = submitted;
    }
    return computeLearningAnalytics(input);
  }

  it("вердикт в D1 не создаёт возврат ученика", () => {
    const r = expertTimeline("2027-01-04T11:00:00Z", "2027-01-05T12:00:00Z");
    assert.equal(r.cohorts[0]!.retention.windows[0]!.activeReturns, 0);
    assert.equal(r.learners[0]!.activity.activeDays, 1);
    assert.equal(r.learners[0]!.activity.meaningfulActiveDays, 1);
  });

  it("поздний вердикт подтверждает действие в исходном окне D1", () => {
    const r = expertTimeline("2027-01-05T11:00:00Z", "2027-01-11T12:00:00Z");
    assert.equal(r.cohorts[0]!.retention.windows[0]!.meaningfulReturns, 1);
    assert.equal(r.cohorts[0]!.retention.windows[1]!.activeReturns, 0);
  });

  it("вердикт раньше отправки не подтверждает попытку", () => {
    const r = expertTimeline("2027-01-05T11:00:00Z", "2027-01-04T12:00:00Z");
    assert.equal(r.eventProcessing.resolutionsApplied, 0);
    assert.equal(r.cohorts[0]!.learningQuality.awaitingExpertAttempts, 1);
  });

  it("при конфликте согласия одной версии отзыв имеет приоритет независимо от порядка", () => {
    const input = syntheticAnalyticsInput("it.graphic");
    const consent = input.consentRecords[0]!;
    input.consentRecords.push({ ...consent, status: "revoked" });
    for (const records of [input.consentRecords, [...input.consentRecords].reverse()]) {
      const r = computeLearningAnalytics({ ...input, consentRecords: records });
      assert.ok(!r.learners.some(l => l.scope.learnerRef === consent.learnerRef));
    }
  });

  it("восстанавливает повторное сохранение по ссылке и разделяет версии целей", () => {
    const input = syntheticAnalyticsInput("it.graphic");
    const saved = input.events.find(e => e.eventType === "draft_saved")!;
    const resume = input.events.find(e => e.eventType === "draft_resumed")!;
    const later = { ...saved, eventId: "later-save", occurredAt: "2027-01-04T09:56:30Z" };
    input.events = [saved, later, { ...resume, draftSavedEventId: later.eventId }];
    assert.deepEqual(computeLearningAnalytics(input).learners[0]!.draftReturn,
      { savedSteps: 1, resumedSteps: 1, orphanResumes: 0 });
    input.events = [saved, { ...resume, objectiveVersion: 2 }];
    assert.equal(computeLearningAnalytics(input).eventProcessing.orphanResumes, 1);
  });
});

describe("DS-09.7 · последовательность воронки", () => {
  it("не включает участника без открытия в конверсию и сохраняет его результаты", () => {
    for (const profession of ["it.uxui", "it.graphic"] as const) {
      const input = syntheticAnalyticsInput(profession);
      const before = computeLearningAnalytics(input).cohorts[0]!;
      input.events = input.events.filter(e => !e.eventId.endsWith("-A-OPEN")).reverse();
      const after = computeLearningAnalytics(input).cohorts[0]!;
      assert.equal(after.funnel.enteredLearners, 1);
      assert.equal(after.funnel.submittedLearners, 1);
      assert.equal(after.funnel.submittedWithoutMatchingOpenLearners, 1);
      assert.equal(after.funnel.rates.entryToSubmit.rate, 1);
      assert.equal(after.funnel.rates.entryToIndependent.rate, 1);
      assert.deepEqual(after.learningQuality, before.learningQuality);
      input.events = input.events.filter(e => e.eventType !== "task_opened");
      assert.equal(computeLearningAnalytics(input).cohorts[0]!.funnel.rates.entryToSubmit.rate, null);
    }
  });

  it("не засчитывает позднее открытие или другую версию", () => {
    const input = syntheticAnalyticsInput("it.uxui");
    for (const e of input.events) {
      if (e.eventType !== "task_opened") continue;
      if (e.eventId.endsWith("-A-OPEN")) e.taskVersion++;
      else e.occurredAt = "2027-02-10T00:00:00Z";
    }
    const f = computeLearningAnalytics(input).cohorts[0]!.funnel;
    assert.equal(f.enteredLearners, 2);
    assert.equal(f.submittedLearners, 0);
    assert.equal(f.rates.entryToSubmit.rate, 0);
    assert.equal(f.rates.submitToIndependent.rate, null);
  });

  it("перенос до самостоятельного решения не завершает воронку", () => {
    const input = syntheticAnalyticsInput("it.uxui");
    const transfer = input.events.find(e => e.eventId.endsWith("-A-TRANSFER-SUBMIT"))!;
    transfer.occurredAt = "2027-01-04T10:01:00Z";
    const c = computeLearningAnalytics(input).cohorts[0]!;
    assert.equal(c.transfer.confirmedTransfers, 1);
    assert.equal(c.funnel.practiceThenTransferLearners, 0);
  });
});

describe("DS-09.7 · один составной кейс", () => {
  function setup(profession: "it.uxui" | "it.graphic" = "it.uxui") {
    const { selectionInput, scenario, definition } = syntheticCompositeCase(profession);
    const attempts = definition.actions.map(({taskId}, i) => evidence({ profession, selectionInput, taskId,
      attemptId: `case-attempt-${i}`, at: `2026-12-29T09:0${i}:00Z` }));
    definition.attemptIds = attempts.map(a => a.attemptId);
    return { scenario, selectionInput, definition, attempts };
  }

  for (const profession of ["it.uxui", "it.graphic"] as const) {
    it(`${profession} · частичный успех, ошибка, повтор и завершение четырёх действий`, () => {
      const { scenario, definition, attempts, selectionInput } = setup(profession);
      const initial = evaluateCompositeCase(scenario, definition);
      assert.equal(initial.completedActions, 0);
      assert.equal(initial.nextTask?.taskId, definition.actions[0]!.taskId);
      const last = attempts[3]!;
      const wrong = evidence({ profession, selectionInput, taskId: last.taskId, kind: "wrong",
        attemptId: "case-wrong", at: "2026-12-29T09:02:30Z" });
      definition.attemptIds.push(wrong.attemptId);
      scenario.attempts = [...attempts.slice(0, 3), wrong, attempts[0]!];
      const partial = evaluateCompositeCase(scenario, definition);
      assert.equal(partial.completedActions, 3);
      assert.equal(partial.completed, false);
      assert.equal(partial.actions[3]?.classification, "failed");
      assert.deepEqual(partial.objectives.map(o => o.remainingActionIds), [[], ["verify"]]);
      assert.equal(partial.nextTask?.taskId, last.taskId);
      scenario.attempts.unshift(last);
      const complete = evaluateCompositeCase(scenario, definition);
      assert.equal(complete.completed, true);
      assert.equal(complete.nextTask, null);
      assert.equal(complete.completedActions, 4);
      assert.deepEqual(findForbiddenKeys(complete), []);
    });
  }

  it("разделяет помощь, ожидание, чужую попытку и результат до старта", () => {
    const { scenario, definition, attempts } = setup();
    scenario.attempts = attempts;
    attempts[0]!.hintsUsed = 1;
    attempts[0]!.supportLevel = "with_hint";
    attempts[1]!.status = "pending_expert";
    definition.attemptIds.pop();
    attempts[2]!.occurredAt = "2026-12-28T09:00:00Z";
    const r = evaluateCompositeCase(scenario, definition);
    assert.equal(r.completedActions, 0);
    assert.deepEqual(r.actions.map(a => a.classification), ["assisted", "awaiting_expert", null, null]);
    assert.equal(r.actions[1]!.status, "awaiting_expert");
    assert.notEqual(r.nextTask?.taskId, attempts[1]!.taskId);
  });

  it("сохраняет шаг и блокирует архив, несовпадение версии, контекста и области", () => {
    const { scenario, selectionInput, definition, attempts } = setup();
    const taskId = attempts[1]!.taskId;
    scenario.savedStep = syntheticSavedStep({ selectionInput, taskId });
    assert.equal(evaluateCompositeCase(scenario, definition).nextTask?.source, "saved_step");
    assert.throws(() => evaluateCompositeCase(scenario, { ...definition, actions: definition.actions.slice(0, 2) }));
    assert.throws(() => evaluateCompositeCase(scenario, { ...definition,
      scope: scope("other-person") }), /CASE_SCOPE_MISMATCH/);
    assert.equal(evaluateCompositeCase(scenario, { ...definition, contextId: "other" }).nextTask, null);
    assert.equal(evaluateCompositeCase({ ...scenario, selectionInput: makeUnconfirmedPrimary(selectionInput) },
      definition).nextTask, null);
    scenario.archived = { objectiveIds: [], tasks: [{ taskId, taskVersion: 1 }] };
    assert.equal(evaluateCompositeCase(scenario, definition).nextTask, null);
    scenario.archived.tasks = [];
    definition.actions[1]!.taskVersion++;
    assert.equal(evaluateCompositeCase(scenario, definition).nextTask, null);
  });
});

it("DS-09.7 · проходит четыре разных действия кейса по рекомендациям DS-09.6", () => {
  for (const professionId of ["it.uxui", "it.graphic"] as const) {
    const { selectionInput, scenario, definition } = syntheticCompositeCase(professionId);
    const conditions = new Set<string>();
    for (const action of definition.actions) {
      const next = evaluateCompositeCase(scenario, definition).nextTask;
      assert.equal(next?.taskId, action.taskId);
      conditions.add(next!.publicTask.conditionPublic);
      const attempt = syntheticAttemptEvidence({ professionId, selectionInput, taskId: action.taskId,
        kind: "correct", at: "2026-12-29T09:00:00Z", attemptId: "run-" + action.actionId });
      scenario.attempts.push(attempt);
      definition.attemptIds.push(attempt.attemptId);
    }
    assert.equal(conditions.size, 4);
    assert.equal(evaluateCompositeCase(scenario, definition).completed, true);
  }
});

it("DS-09.7 · повтор отправки на следующий день не переносит начало когорты", () => {
  const input = syntheticAnalyticsInput("it.uxui");
  const event = input.events.find(e => e.eventId.endsWith("-A-ATT-3"))!;
  input.events = [{ ...event, eventId: "replayed", occurredAt: "2027-01-05T11:00:00Z" }, event];
  const result = computeLearningAnalytics(input);
  assert.equal(result.learners[0]!.retentionEntries[0]!.entryAt, event.occurredAt);
  assert.equal(result.learners[0]!.activity.activeDays, 1);
  assert.equal(result.eventProcessing.duplicateAttemptSubmissions, 1);
});
