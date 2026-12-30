import {
  SYNTHETIC_COMPUTED_AT,
  SYNTHETIC_PROFESSION_CONTEXTS,
  syntheticAttempt,
  syntheticReview,
  syntheticSelectionInput,
  syntheticTaskCandidate,
  syntheticTaskOf,
  type SyntheticSelectionProfession,
} from "../learning-selection/fixtures.ts";
import {
  cloneSelectionInput,
  type SelectionInput,
} from "../learning-selection/index.ts";
import type { TaskVariantKind } from "../learning-selection/constants.ts";
import {
  COMPONENT_REGISTRY_VERSION,
  type LearningAttemptRecord,
} from "../learning-components/index.ts";
import type { LearningAttemptRecord as AttemptRecord } from "../learning-components/types.ts";
import {
  ANALYTICS_CONSENT_SCOPE,
  ANALYTICS_CONSENT_VERSION,
  ENGAGEMENT_ANALYTICS_EVENT_SCHEMA_VERSION,
  ENGAGEMENT_ANALYTICS_INPUT_SCHEMA_VERSION,
  ENGAGEMENT_POLICY_VERSION,
  ENGAGEMENT_SCENARIO_INPUT_SCHEMA_VERSION,
} from "./constants.ts";
import {
  compositeCaseSchema,
  achievementIssuanceSchema,
  analyticsConsentRecordSchema,
  analyticsEventSchema,
  attemptEvidenceSchema,
  engagementAnalyticsInputSchema,
  engagementBatchInputSchema,
  engagementScenarioInputSchema,
  type AchievementIssuance,
  type AnalyticsConsentRecord,
  type AnalyticsEventInput,
  type AttemptEvidence,
  type EngagementAnalyticsInput,
  type EngagementBatchInput,
  type EngagementScope,
  type EngagementScenarioInput,
  type GoalAction,
  type ScenarioCore,
} from "./schemas.ts";

export const SYNTHETIC_ENGAGEMENT_PROFESSIONS = ["it.uxui", "it.graphic"] as const;
export type SyntheticEngagementProfession = (typeof SYNTHETIC_ENGAGEMENT_PROFESSIONS)[number];

export const SYNTHETIC_ENGAGEMENT_COMPUTED_AT = SYNTHETIC_COMPUTED_AT;
export const SYNTHETIC_ENGAGEMENT_ANALYTICS_COMPUTED_AT = "2027-02-15T12:00:00.000Z";

export const SYNTHETIC_ENGAGEMENT_TIMEZONES = {
  moscow: "Europe/Moscow",
  vladivostok: "Asia/Vladivostok",
  losAngeles: "America/Los_Angeles",
  utc: "UTC",
} as const;

function slug(professionId: SyntheticEngagementProfession): string {
  return professionId === "it.uxui" ? "uxui" : "graphic";
}

export function syntheticLearnerRef(
  professionId: SyntheticEngagementProfession,
  suffix: "a" | "b" | "c" = "a",
): string {
  return `learn-${slug(professionId)}-${suffix}`;
}

export function syntheticBaseContext(professionId: SyntheticEngagementProfession): string {
  return SYNTHETIC_PROFESSION_CONTEXTS[professionId].contextId;
}

export function syntheticTransferContext(professionId: SyntheticEngagementProfession): string {
  return SYNTHETIC_PROFESSION_CONTEXTS[professionId].transferContextId;
}

export function syntheticRetentionContext(professionId: SyntheticEngagementProfession): string {
  return SYNTHETIC_PROFESSION_CONTEXTS[professionId].retentionContextId;
}

export function syntheticSelectionForScenario(
  professionId: SyntheticEngagementProfession,
  options: {
    computedAt?: string;
    availableTimeMinutes?: number;
    includeSecondary?: boolean;
    objectivePriority?: number;
  } = {},
): SelectionInput {
  return cloneSelectionInput(
    syntheticSelectionInput(professionId, {
      computedAt: options.computedAt ?? SYNTHETIC_ENGAGEMENT_COMPUTED_AT,
      availableTimeMinutes: options.availableTimeMinutes ?? 30,
      includeSecondary: options.includeSecondary,
      objectivePriority: options.objectivePriority,
    }),
  );
}

export function syntheticGoalCreateAction(params: {
  professionId: SyntheticEngagementProfession;
  target?: number;
  at?: string;
  goalId?: string;
  sequence?: number;
}): GoalAction {
  return {
    actionId: `SYNTH-GOAL-ACTION-${slug(params.professionId).toUpperCase()}-CREATE`,
    goalId: params.goalId ?? `SYNTH-GOAL-${slug(params.professionId).toUpperCase()}-01`,
    actionVersion: 1,
    sequence: params.sequence ?? 1,
    occurredAt: params.at ?? "2026-12-28T06:00:00.000Z",
    type: "create",
    targetMeaningfulActions: params.target ?? 2,
  };
}

export function projectAttemptEvidence(params: {
  record: AttemptRecord;
  objectiveId: string;
  objectiveVersion: number;
  contextId: string;
  baseContextId: string;
  variantKind: TaskVariantKind;
}): AttemptEvidence {
  const record = params.record;
  const evaluation = record.evaluation;
  let status: AttemptEvidence["status"];
  if (record.status === "draft") {
    status = "draft";
  } else if (evaluation) {
    status = evaluation.status;
  } else if (record.status === "auto_checked") {
    status = "invalid_response";
  } else {
    status = record.status;
  }
  const supportLevel =
    evaluation?.supportLevel ??
    (record.hintsUsed >= 4
      ? "assisted"
      : record.hintsUsed > 0
        ? "with_hint"
        : "independent");
  const errorCodes = evaluation
    ? [
        ...new Set(
          evaluation.checks
            .filter((check) => check.verdict === "fail")
            .map((check) => check.code),
        ),
      ].sort()
    : [];
  const evidence: AttemptEvidence = {
    attemptId: record.attemptId,
    taskId: record.taskId,
    taskVersion: record.taskVersion,
    objectiveId: params.objectiveId,
    objectiveVersion: params.objectiveVersion,
    contextId: params.contextId,
    baseContextId: params.baseContextId,
    variantKind: params.variantKind,
    attemptNumber: record.attemptNumber,
    status,
    supportLevel,
    hintsUsed: record.hintsUsed,
    errorCodes,
    occurredAt: record.updatedAt,
  };
  return attemptEvidenceSchema.parse(evidence);
}

function findTaskCandidate(input: SelectionInput, taskId: string, variantKind?: TaskVariantKind) {
  const candidate = input.tasks.find((item) => {
    if (!item.task || typeof item.task !== "object" || Array.isArray(item.task)) return false;
    const task = item.task as Record<string, unknown>;
    if (task.taskId !== taskId) return false;
    if (variantKind && item.variantKind !== variantKind) return false;
    return true;
  });
  if (!candidate) throw new Error(`Нет задания ${taskId} в синтетическом входе`);
  const task = candidate.task as Record<string, unknown>;
  const context = task.context as Record<string, unknown>;
  return {
    objectiveId: candidate.objectiveId,
    objectiveVersion: candidate.objectiveVersion,
    variantKind: candidate.variantKind,
    contextId: String(context.contextId),
  };
}

export function syntheticAttemptEvidence(params: {
  professionId: SyntheticEngagementProfession;
  selectionInput: SelectionInput;
  taskId: string;
  kind: "correct" | "wrong" | "alternative" | "invalid" | "draft";
  at: string;
  hintsUsed?: number;
  attemptNumber?: number;
  attemptId?: string;
}): AttemptEvidence {
  const candidate = findTaskCandidate(params.selectionInput, params.taskId);
  const task = syntheticTaskOf(params.selectionInput, params.taskId, 1);
  const record: AttemptRecord = syntheticAttempt({
    task,
    kind: params.kind,
    at: params.at,
    hintsUsed: params.hintsUsed,
    attemptNumber: params.attemptNumber,
    attemptId: params.attemptId,
  });
  return projectAttemptEvidence({
    record,
    objectiveId: candidate.objectiveId,
    objectiveVersion: candidate.objectiveVersion,
    contextId: candidate.contextId,
    baseContextId: syntheticBaseContext(params.professionId),
    variantKind: candidate.variantKind,
  });
}

export function addSyntheticOpenTask(
  input: SelectionInput,
  professionId: SyntheticEngagementProfession,
  objectiveId?: string,
): SelectionInput {
  const cloned = cloneSelectionInput(input);
  const targetObjectiveId =
    objectiveId ?? readPrimaryObjectiveId(cloned);
  const candidate = syntheticTaskCandidate({
    professionId,
    format: "open_solution",
    taskId: `SYNTH-OPEN-${slug(professionId).toUpperCase()}-PRAC`,
    objectiveId: targetObjectiveId,
    objectiveVersion: 1,
    variantKind: "practice",
    durationMinutes: 15,
  });
  cloned.tasks.push(candidate as unknown as SelectionInput["tasks"][number]);
  cloned.reviews.push(
    syntheticReview({
      targetKind: "task",
      targetId: candidate.task.taskId,
      targetVersion: candidate.task.taskVersion,
    }) as unknown as SelectionInput["reviews"][number],
  );
  return cloned;
}

export function readPrimaryObjectiveId(input: SelectionInput): string {
  const first = input.objectives[0];
  if (!first || !first.objective || typeof first.objective !== "object") {
    throw new Error("В синтетическом входе нет цели");
  }
  const objective = first.objective as Record<string, unknown>;
  if (typeof objective.objectiveId !== "string") {
    throw new Error("У синтетической цели нет objectiveId");
  }
  return objective.objectiveId;
}

export function readPrimaryPracticeTaskId(input: SelectionInput): string {
  const candidate = input.tasks.find(
    (item) => item.variantKind === "practice" && item.objectiveId === readPrimaryObjectiveId(input),
  );
  if (!candidate) throw new Error("В синтетическом входе нет практического задания");
  const task = candidate.task as Record<string, unknown>;
  return String(task.taskId);
}

export function readPrimaryTransferTaskId(input: SelectionInput): string {
  const candidate = input.tasks.find(
    (item) => item.variantKind === "transfer" && item.objectiveId === readPrimaryObjectiveId(input),
  );
  if (!candidate) throw new Error("В синтетическом входе нет задания переноса");
  const task = candidate.task as Record<string, unknown>;
  return String(task.taskId);
}

export function syntheticEngagementScenario(
  professionId: SyntheticEngagementProfession = "it.uxui",
  options: {
    computedAt?: string;
    timezone?: string;
    learnerRef?: string;
    selectionInput?: SelectionInput;
    availableTimeMinutes?: number;
    includeSecondary?: boolean;
    goalActions?: GoalAction[];
    savedStep?: EngagementScenarioInput["savedStep"];
    attempts?: AttemptEvidence[];
    achievementLedger?: AchievementIssuance[];
    archived?: EngagementScenarioInput["archived"];
    currentGrade?: EngagementScenarioInput["currentGrade"];
    selfAssessment?: EngagementScenarioInput["selfAssessment"];
    targetGrade?: EngagementScenarioInput["targetGrade"];
  } = {},
): EngagementScenarioInput {
  const computedAt = options.computedAt ?? SYNTHETIC_ENGAGEMENT_COMPUTED_AT;
  const selectionInput =
    options.selectionInput ??
    syntheticSelectionForScenario(professionId, {
      computedAt,
      availableTimeMinutes: options.availableTimeMinutes,
      includeSecondary: options.includeSecondary,
    });
  const raw = {
    schemaVersion: ENGAGEMENT_SCENARIO_INPUT_SCHEMA_VERSION,
    synthetic: true,
    computedAt,
    learnerRef: options.learnerRef ?? syntheticLearnerRef(professionId, "a"),
    professionId,
    targetGrade: options.targetGrade ?? { gradeId: "designer", level: 2 },
    timezone: options.timezone ?? SYNTHETIC_ENGAGEMENT_TIMEZONES.moscow,
    selectionInput,
    goalActions: options.goalActions ?? [
      syntheticGoalCreateAction({ professionId, at: options.computedAt ? undefined : "2026-12-28T06:00:00.000Z" }),
    ],
    savedStep: options.savedStep ?? null,
    attempts: options.attempts ?? [],
    achievementLedger: options.achievementLedger ?? [],
    archived: options.archived ?? { objectiveIds: [], tasks: [] },
    currentGrade: options.currentGrade ?? { gradeId: "junior", level: 1 },
    selfAssessment: options.selfAssessment ?? {
      value: 4,
      scale: "1-5",
      updatedAt: "2026-12-20T00:00:00.000Z",
    },
  };
  return engagementScenarioInputSchema.parse(raw);
}

export function syntheticSavedStep(params: {
  selectionInput: SelectionInput;
  taskId: string;
  stepId?: string;
  stepIndex?: number;
  totalSteps?: number;
  savedAt?: string;
}): NonNullable<EngagementScenarioInput["savedStep"]> {
  const candidate = findTaskCandidate(params.selectionInput, params.taskId);
  const task = syntheticTaskOf(params.selectionInput, params.taskId, 1);
  return {
    taskId: task.taskId,
    taskVersion: task.taskVersion,
    objectiveId: candidate.objectiveId,
    objectiveVersion: candidate.objectiveVersion,
    contextId: candidate.contextId,
    variantKind: candidate.variantKind,
    stepId: params.stepId ?? "step-note",
    stepIndex: params.stepIndex ?? 2,
    totalSteps: params.totalSteps ?? 4,
    savedAt: params.savedAt ?? "2026-12-28T12:00:00.000Z",
  };
}

export function syntheticBatchFromScenarios(
  scenarios: EngagementScenarioInput[],
  options: { computedAt?: string; synthetic?: boolean } = {},
): EngagementBatchInput {
  const computedAt = options.computedAt ?? scenarios[0]?.computedAt ?? SYNTHETIC_ENGAGEMENT_COMPUTED_AT;
  const cores: ScenarioCore[] = scenarios.map((scenario) => ({
    learnerRef: scenario.learnerRef,
    professionId: scenario.professionId,
    targetGrade: scenario.targetGrade,
    timezone: scenario.timezone,
    selectionInput: scenario.selectionInput,
    goalActions: scenario.goalActions,
    savedStep: scenario.savedStep,
    attempts: scenario.attempts,
    achievementLedger: scenario.achievementLedger,
    archived: scenario.archived,
    currentGrade: scenario.currentGrade,
    selfAssessment: scenario.selfAssessment,
  }));
  return engagementBatchInputSchema.parse({
    schemaVersion: "ds09.7-batch-input/1",
    synthetic: options.synthetic ?? true,
    computedAt,
    scenarios: cores,
  });
}

function analyticsScope(
  professionId: SyntheticEngagementProfession,
  learnerRef: string,
  gradeId = "designer",
  gradeLevel = 2,
): EngagementScope {
  return {
    learnerRef,
    professionId,
    grade: { gradeId, level: gradeLevel },
  };
}

function eventBase(params: {
  eventId: string;
  eventType: AnalyticsEventInput["eventType"];
  occurredAt: string;
  timezone: string;
  scope: EngagementScope;
  eventVersion?: number;
}) {
  return {
    schemaVersion: ENGAGEMENT_ANALYTICS_EVENT_SCHEMA_VERSION,
    eventId: params.eventId,
    eventVersion: params.eventVersion ?? 1,
    occurredAt: params.occurredAt,
    timezone: params.timezone,
    eventType: params.eventType,
    scope: params.scope,
  };
}

interface TaskRef {
  objectiveId: string;
  objectiveVersion: number;
  taskId: string;
  taskVersion: number;
  baseContextId: string;
  transferContextId: string;
}

function taskRefs(professionId: SyntheticEngagementProfession): TaskRef {
  const input = syntheticSelectionForScenario(professionId, { includeSecondary: false });
  const objectiveId = readPrimaryObjectiveId(input);
  const practice = readPrimaryPracticeTaskId(input);
  const transfer = readPrimaryTransferTaskId(input);
  const practiceCandidate = findTaskCandidate(input, practice);
  const transferCandidate = findTaskCandidate(input, transfer);
  return {
    objectiveId,
    objectiveVersion: 1,
    taskId: practice,
    taskVersion: 1,
    baseContextId: syntheticBaseContext(professionId),
    transferContextId: transferCandidate.contextId,
  };
}

export function syntheticAnalyticsConsent(params: {
  learnerRef: string;
  status?: "granted" | "revoked";
  effectiveAt?: string;
  consentId?: string;
  consentVersion?: number;
}): AnalyticsConsentRecord {
  return analyticsConsentRecordSchema.parse({
    consentId: params.consentId ?? `SYNTH-CONSENT-${params.learnerRef}`,
    consentVersion: params.consentVersion ?? 1,
    learnerRef: params.learnerRef,
    scope: ANALYTICS_CONSENT_SCOPE,
    status: params.status ?? "granted",
    effectiveAt: params.effectiveAt ?? "2027-01-01T00:00:00.000Z",
  });
}

export function syntheticAnalyticsInput(
  professionId: SyntheticEngagementProfession = "it.uxui",
  options: {
    computedAt?: string;
    timezone?: string;
  } = {},
): EngagementAnalyticsInput {
  const computedAt = options.computedAt ?? SYNTHETIC_ENGAGEMENT_ANALYTICS_COMPUTED_AT;
  const timezone = options.timezone ?? SYNTHETIC_ENGAGEMENT_TIMEZONES.moscow;
  const refs = taskRefs(professionId);
  const suffix = slug(professionId).toUpperCase();
  const a = analyticsScope(professionId, syntheticLearnerRef(professionId, "a"));
  const b = analyticsScope(professionId, syntheticLearnerRef(professionId, "b"));

  const taskFields = {
    taskId: refs.taskId,
    taskVersion: refs.taskVersion,
    objectiveId: refs.objectiveId,
    objectiveVersion: refs.objectiveVersion,
    contextId: refs.baseContextId,
    variantKind: "practice" as const,
  };
  const transferTaskFields = {
    taskId: "SYNTH-ERROR-" + suffix + "-TRANSFER",
    taskVersion: 1,
    objectiveId: refs.objectiveId,
    objectiveVersion: refs.objectiveVersion,
    contextId: refs.transferContextId,
    variantKind: "transfer" as const,
  };
  const events: AnalyticsEventInput[] = [];
  const push = (event: unknown) => {
    events.push(analyticsEventSchema.parse(event));
  };

  // Участник A: ошибки, черновик, самостоятельный успех, перенос через эксперта,
  // осмысленный D1, помощь на D7 и ошибка на D30.
  push({
    ...eventBase({
      eventId: `SYNTH-EV-${suffix}-A-OPEN`,
      eventType: "task_opened",
      occurredAt: "2027-01-04T09:55:00.000Z",
      timezone,
      scope: a,
    }),
    ...taskFields,
  });
  push({
    ...eventBase({
      eventId: `SYNTH-EV-${suffix}-A-DRAFT-SAVED`,
      eventType: "draft_saved",
      occurredAt: "2027-01-04T09:56:00.000Z",
      timezone,
      scope: a,
    }),
    ...taskFields,
    savedStep: { stepId: "step-note", stepIndex: 2, totalSteps: 4 },
  });
  push({
    ...eventBase({
      eventId: `SYNTH-EV-${suffix}-A-DRAFT-RESUMED`,
      eventType: "draft_resumed",
      occurredAt: "2027-01-04T09:57:00.000Z",
      timezone,
      scope: a,
    }),
    ...taskFields,
    savedStep: { stepId: "step-note", stepIndex: 2, totalSteps: 4 },
    draftSavedEventId: `SYNTH-EV-${suffix}-A-DRAFT-SAVED`,
  });
  push({
    ...eventBase({
      eventId: `SYNTH-EV-${suffix}-A-ATT-1`,
      eventType: "attempt_submitted",
      occurredAt: "2027-01-04T09:58:00.000Z",
      timezone,
      scope: a,
    }),
    ...taskFields,
    baseContextId: refs.baseContextId,
    attemptId: `SYNTH-ATT-${suffix}-A-1`,
    attemptNumber: 1,
    status: "failed",
    supportLevel: "independent",
    hintsUsed: 0,
    errorCodes: ["C1"],
  });
  push({
    ...eventBase({
      eventId: `SYNTH-EV-${suffix}-A-ATT-2`,
      eventType: "attempt_submitted",
      occurredAt: "2027-01-04T10:00:00.000Z",
      timezone,
      scope: a,
    }),
    ...taskFields,
    baseContextId: refs.baseContextId,
    attemptId: `SYNTH-ATT-${suffix}-A-2`,
    attemptNumber: 2,
    status: "failed",
    supportLevel: "independent",
    hintsUsed: 0,
    errorCodes: ["C1"],
  });
  push({
    ...eventBase({
      eventId: `SYNTH-EV-${suffix}-A-ATT-3`,
      eventType: "attempt_submitted",
      occurredAt: "2027-01-04T10:05:00.000Z",
      timezone,
      scope: a,
    }),
    ...taskFields,
    baseContextId: refs.baseContextId,
    attemptId: `SYNTH-ATT-${suffix}-A-3`,
    attemptNumber: 3,
    status: "passed",
    supportLevel: "independent",
    hintsUsed: 0,
    errorCodes: [],
  });
  push({
    ...eventBase({
      eventId: `SYNTH-EV-${suffix}-A-TRANSFER-SUBMIT`,
      eventType: "attempt_submitted",
      occurredAt: "2027-01-05T09:05:00.000Z",
      timezone,
      scope: a,
    }),
    ...transferTaskFields,
    baseContextId: refs.baseContextId,
    attemptId: `SYNTH-ATT-${suffix}-A-TRANSFER`,
    attemptNumber: 1,
    status: "pending_expert",
    supportLevel: "independent",
    hintsUsed: 0,
    errorCodes: [],
  });
  push({
    ...eventBase({
      eventId: `SYNTH-EV-${suffix}-A-TRANSFER-RESOLVED`,
      eventType: "attempt_resolved",
      occurredAt: "2027-01-05T09:30:00.000Z",
      timezone,
      scope: a,
    }),
    attemptId: `SYNTH-ATT-${suffix}-A-TRANSFER`,
    resolution: "confirmed",
  });
  push({
    ...eventBase({
      eventId: `SYNTH-EV-${suffix}-A-D1-PASS`,
      eventType: "attempt_submitted",
      occurredAt: "2027-01-05T11:00:00.000Z",
      timezone,
      scope: a,
    }),
    ...taskFields,
    baseContextId: refs.baseContextId,
    attemptId: `SYNTH-ATT-${suffix}-A-D1`,
    attemptNumber: 4,
    status: "passed",
    supportLevel: "independent",
    hintsUsed: 0,
    errorCodes: [],
  });
  push({
    ...eventBase({
      eventId: `SYNTH-EV-${suffix}-A-D7-HINT`,
      eventType: "attempt_submitted",
      occurredAt: "2027-01-11T12:00:00.000Z",
      timezone,
      scope: a,
    }),
    ...taskFields,
    baseContextId: refs.baseContextId,
    attemptId: `SYNTH-ATT-${suffix}-A-D7`,
    attemptNumber: 5,
    status: "passed",
    supportLevel: "with_hint",
    hintsUsed: 1,
    errorCodes: [],
  });
  push({
    ...eventBase({
      eventId: `SYNTH-EV-${suffix}-A-D30-FAIL`,
      eventType: "attempt_submitted",
      occurredAt: "2027-02-03T12:00:00.000Z",
      timezone,
      scope: a,
    }),
    ...taskFields,
    baseContextId: refs.baseContextId,
    attemptId: `SYNTH-ATT-${suffix}-A-D30`,
    attemptNumber: 6,
    status: "failed",
    supportLevel: "independent",
    hintsUsed: 0,
    errorCodes: ["C2"],
  });

  // Участник B: самостоятельный успех, осмысленные D1 и D30, отсутствие D7,
  // черновик без возврата и попытка «переноса» в том же контексте.
  push({
    ...eventBase({
      eventId: `SYNTH-EV-${suffix}-B-OPEN`,
      eventType: "task_opened",
      occurredAt: "2027-01-04T10:50:00.000Z",
      timezone,
      scope: b,
    }),
    ...taskFields,
  });
  push({
    ...eventBase({
      eventId: `SYNTH-EV-${suffix}-B-DRAFT-SAVED`,
      eventType: "draft_saved",
      occurredAt: "2027-01-04T10:55:00.000Z",
      timezone,
      scope: b,
    }),
    ...taskFields,
    savedStep: { stepId: "step-note", stepIndex: 2, totalSteps: 4 },
  });
  push({
    ...eventBase({
      eventId: `SYNTH-EV-${suffix}-B-ATT-1`,
      eventType: "attempt_submitted",
      occurredAt: "2027-01-04T11:10:00.000Z",
      timezone,
      scope: b,
    }),
    ...taskFields,
    baseContextId: refs.baseContextId,
    attemptId: `SYNTH-ATT-${suffix}-B-1`,
    attemptNumber: 1,
    status: "passed",
    supportLevel: "independent",
    hintsUsed: 0,
    errorCodes: [],
  });
  push({
    ...eventBase({
      eventId: `SYNTH-EV-${suffix}-B-D1-PASS`,
      eventType: "attempt_submitted",
      occurredAt: "2027-01-05T13:00:00.000Z",
      timezone,
      scope: b,
    }),
    ...taskFields,
    baseContextId: refs.baseContextId,
    attemptId: `SYNTH-ATT-${suffix}-B-D1`,
    attemptNumber: 2,
    status: "passed",
    supportLevel: "independent",
    hintsUsed: 0,
    errorCodes: [],
  });
  push({
    ...eventBase({
      eventId: `SYNTH-EV-${suffix}-B-D30-PASS`,
      eventType: "attempt_submitted",
      occurredAt: "2027-02-03T13:00:00.000Z",
      timezone,
      scope: b,
    }),
    ...taskFields,
    baseContextId: refs.baseContextId,
    attemptId: `SYNTH-ATT-${suffix}-B-D30`,
    attemptNumber: 3,
    status: "passed",
    supportLevel: "independent",
    hintsUsed: 0,
    errorCodes: [],
  });
  push({
    ...eventBase({
      eventId: `SYNTH-EV-${suffix}-B-TRANSFER-SAME-CONTEXT`,
      eventType: "attempt_submitted",
      occurredAt: "2027-01-06T12:00:00.000Z",
      timezone,
      scope: b,
    }),
    ...taskFields,
    variantKind: "transfer",
    baseContextId: refs.baseContextId,
    attemptId: `SYNTH-ATT-${suffix}-B-TRANSFER-SAME`,
    attemptNumber: 1,
    status: "passed",
    supportLevel: "independent",
    hintsUsed: 0,
    errorCodes: [],
  });

  const consentRecords = [
    syntheticAnalyticsConsent({ learnerRef: a.learnerRef }),
    syntheticAnalyticsConsent({ learnerRef: b.learnerRef }),
  ];

  const raw = {
    schemaVersion: ENGAGEMENT_ANALYTICS_INPUT_SCHEMA_VERSION,
    synthetic: true,
    computedAt,
    events,
    consentRecords,
  };
  return engagementAnalyticsInputSchema.parse(raw);
}

export function syntheticAchievementIssuance(params: {
  achievementId: "first_independent_solution" | "first_transfer" | "error_recovery" | "weekly_goal_completed";
  professionId: SyntheticEngagementProfession;
  learnerRef?: string;
  objectiveId?: string;
  issuedAt?: string;
  evidenceAttemptIds?: string[];
}): AchievementIssuance {
  const suffix = slug(params.professionId).toUpperCase();
  return achievementIssuanceSchema.parse({
    issuanceId: `ACH-SYNTH-${params.achievementId.toUpperCase()}-${suffix}`,
    achievementId: params.achievementId,
    achievementVersion: 1,
    policyVersion: ENGAGEMENT_POLICY_VERSION,
    scope: analyticsScope(
      params.professionId,
      params.learnerRef ?? syntheticLearnerRef(params.professionId, "a"),
    ),
    ...(params.objectiveId ? { objectiveId: params.objectiveId } : {}),
    issuedAt: params.issuedAt ?? SYNTHETIC_ENGAGEMENT_COMPUTED_AT,
    evidenceAttemptIds: params.evidenceAttemptIds ?? [`SYNTH-ATT-${suffix}-SEED`],
    gradeChanged: false,
  });
}

export function syntheticLearningAttemptRecord(params: {
  task: Parameters<typeof syntheticAttempt>[0]["task"];
  kind: "correct" | "wrong" | "draft" | "alternative" | "invalid";
  at: string;
  hintsUsed?: number;
  attemptId?: string;
}): LearningAttemptRecord {
  return syntheticAttempt({
    task: params.task,
    kind: params.kind,
    at: params.at,
    hintsUsed: params.hintsUsed,
    attemptId: params.attemptId,
  });
}

export function syntheticScenarioCoreFromFull(scenario: EngagementScenarioInput): ScenarioCore {
  return {
    learnerRef: scenario.learnerRef,
    professionId: scenario.professionId,
    targetGrade: scenario.targetGrade,
    timezone: scenario.timezone,
    selectionInput: scenario.selectionInput,
    goalActions: scenario.goalActions,
    savedStep: scenario.savedStep,
    attempts: scenario.attempts,
    achievementLedger: scenario.achievementLedger,
    archived: scenario.archived,
    currentGrade: scenario.currentGrade,
    selfAssessment: scenario.selfAssessment,
  };
}

export { COMPONENT_REGISTRY_VERSION };
export type { LearningAttemptRecord };

/** Synthetic assessment only. Keep the private task definitions on the evaluator side. */
export function syntheticCompositeCase(professionId: SyntheticEngagementProfession = "it.uxui") {
  const selectionInput = syntheticSelectionForScenario(professionId, { includeSecondary: true });
  const ux = professionId === "it.uxui";
  const prefix = "SYNTH-CASE-" + slug(professionId).toUpperCase();
  const primary = readPrimaryObjectiveId(selectionInput);
  const secondary = selectionInput.tasks.find(t => t.objectiveId !== primary)!.objectiveId;
  const specs = [
    ["detect", "quiz", primary],
    ["consequence", "quiz", primary],
    ["correct", ux ? "comparison" : "error_finding", secondary],
    ["verify", "sequence", secondary],
  ] as const;
  const actions = specs.map(([actionId, format, objectiveId], index) => {
    const taskId = prefix + "-" + actionId.toUpperCase();
    const candidate = syntheticTaskCandidate({
      professionId, taskId, objectiveId, format, variantKind: index ? "practice" : "diagnostic",
      durationMinutes: [5, 5, 9, 10][index]!,
    });
    const task = candidate.task;
    if (actionId === "consequence" && task.format === "quiz") {
      task.conditionPublic = ux
        ? "При переходе клавишей Tab кнопка получает фокус, но рамка вокруг неё не появляется."
        : "Подпись под работой слабо отличается по цвету от фона. Размер и положение текста не менялись.";
      task.params.question = "Как это повлияет на человека?";
      const labels = ux ? [
        "Кнопка пропадёт из порядка перехода по Tab",
        "Станет трудно понять, какая кнопка сработает при нажатии Enter",
        "Кнопка перестанет реагировать на нажатие мышью",
      ] : [
        "Подпись окажется за границей экрана",
        "Станет труднее прочитать подпись при ярком свете",
        "Подпись изменит порядок чтения блоков",
      ];
      task.params.options = labels.map((label, i) => ({ id: "effect-" + i, label }));
      task.answerKey.correctOptionIds = ["effect-1"];
      task.answerKey.rationale = ux
        ? "Без индикатора трудно увидеть, где находится фокус. Сама кнопка остаётся доступной."
        : "При низком контрасте труднее различить буквы и фон.";
      task.criteria[0]!.statement = "Выбрано прямое последствие дефекта";
      task.feedback = ux ? "Раздели видимость фокуса и работу кнопки." : "Сравни цвет букв с фоном.";
      task.hints = [task.feedback];
    }
    selectionInput.tasks.push(candidate);
    selectionInput.reviews.push(syntheticReview({ targetKind: "task", targetId: taskId, targetVersion: 1 }));
    return { actionId, objectiveId, objectiveVersion: 1, taskId, taskVersion: 1 };
  });
  const scenario = syntheticEngagementScenario(professionId, { selectionInput });
  const definition = compositeCaseSchema.parse({
    schemaVersion: "ds09.7-case/1", caseId: prefix, caseVersion: 1,
    scope: { learnerRef: scenario.learnerRef, professionId, grade: scenario.targetGrade },
    contextId: syntheticBaseContext(professionId), startedAt: "2026-12-28T10:00:00Z",
    actions, attemptIds: [],
  });
  return { selectionInput, scenario, definition };
}
