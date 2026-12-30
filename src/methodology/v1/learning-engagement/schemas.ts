import { z } from "zod";
import { VARIANT_KINDS } from "../learning-selection/constants.ts";
import {
  ANALYTICS_CONSENT_SCOPE,
  ANALYTICS_EVENT_STATUSES,
  ANALYTICS_EVENT_TYPES,
  ATTEMPT_SUPPORT_LEVELS,
  ENGAGEMENT_ANALYTICS_EVENT_SCHEMA_VERSION,
  ENGAGEMENT_ANALYTICS_INPUT_SCHEMA_VERSION,
  ENGAGEMENT_BATCH_INPUT_SCHEMA_VERSION,
  ENGAGEMENT_LIMITS,
  ENGAGEMENT_SCENARIO_INPUT_SCHEMA_VERSION,
  GOAL_ACTION_TYPES,
  type AchievementId,
} from "./constants.ts";
import { isValidTimeZone } from "./time.ts";

const nonEmpty = z.string().trim().min(1);
const isoDateTime = z.string().datetime({ offset: true });
const timezoneSchema = z
  .string()
  .trim()
  .min(1)
  .max(80)
  .refine((value) => isValidTimeZone(value), {
    message: "Неизвестный часовой пояс IANA",
  });

/**
 * Опаковый локальный идентификатор участника. Это не имя, не email и не
 * телефон: строгий формат запрещает @, пробелы и точки.
 */
export const opaqueLearnerRefSchema = z
  .string()
  .trim()
  .min(3)
  .max(64)
  .regex(/^[A-Za-z0-9][A-Za-z0-9_-]*$/, {
    message: "learnerRef должен быть опаковым ID без персональных данных",
  });

export const engagementGradeSchema = z
  .object({
    gradeId: nonEmpty.max(120),
    level: z.number().int().min(1).max(4),
  })
  .strict();
export type EngagementGrade = z.infer<typeof engagementGradeSchema>;

export const engagementScopeSchema = z
  .object({
    learnerRef: opaqueLearnerRefSchema,
    professionId: nonEmpty.max(200),
    grade: engagementGradeSchema,
  })
  .strict();
export type EngagementScope = z.infer<typeof engagementScopeSchema>;

export const engagementSelfAssessmentSchema = z
  .object({
    value: z.number().finite().min(0).max(100),
    scale: z
      .string()
      .trim()
      .max(16)
      .regex(/^[a-z0-9-]+$/i)
      .optional(),
    updatedAt: isoDateTime.optional(),
  })
  .strict();
export type EngagementSelfAssessment = z.infer<typeof engagementSelfAssessmentSchema>;

const errorCodeSchema = z
  .string()
  .trim()
  .min(1)
  .max(80)
  .regex(/^[A-Za-z0-9_.:-]+$/);

export const attemptEvidenceSchema = z
  .object({
    attemptId: nonEmpty.max(200),
    taskId: nonEmpty.max(200),
    taskVersion: z.number().int().min(1),
    objectiveId: nonEmpty.max(200),
    objectiveVersion: z.number().int().min(1),
    contextId: nonEmpty.max(200),
    baseContextId: nonEmpty.max(200),
    variantKind: z.enum(VARIANT_KINDS),
    attemptNumber: z.number().int().min(1),
    status: z.enum([
      "draft",
      "failed",
      "passed",
      "pending_review",
      "pending_expert",
      "invalid_response",
    ]),
    supportLevel: z.enum(ATTEMPT_SUPPORT_LEVELS),
    hintsUsed: z.number().int().min(0).max(4),
    errorCodes: z.array(errorCodeSchema).max(ENGAGEMENT_LIMITS.errorCodesMax).default([]),
    occurredAt: isoDateTime,
  })
  .strict()
  .superRefine((value, ctx) => {
    if (value.supportLevel === "independent" && value.hintsUsed > 0) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["hintsUsed"],
        message: "Независимая попытка не может содержать использованные подсказки",
      });
    }
  });
export type AttemptEvidence = z.infer<typeof attemptEvidenceSchema>;

export const savedStepSchema = z
  .object({
    taskId: nonEmpty.max(200),
    taskVersion: z.number().int().min(1),
    objectiveId: nonEmpty.max(200),
    objectiveVersion: z.number().int().min(1),
    contextId: nonEmpty.max(200),
    variantKind: z.enum(VARIANT_KINDS),
    stepId: nonEmpty.max(200),
    stepIndex: z.number().int().min(1),
    totalSteps: z.number().int().min(1),
    savedAt: isoDateTime,
  })
  .strict()
  .superRefine((value, ctx) => {
    if (value.stepIndex > value.totalSteps) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["stepIndex"],
        message: "Номер шага больше общего числа шагов",
      });
    }
  });
export type SavedStep = z.infer<typeof savedStepSchema>;

export const goalActionSchema = z
  .object({
    actionId: nonEmpty.max(200),
    goalId: nonEmpty.max(200),
    actionVersion: z.number().int().min(1).default(1),
    sequence: z.number().int().min(1),
    occurredAt: isoDateTime,
    type: z.enum(GOAL_ACTION_TYPES),
    targetMeaningfulActions: z.number().int().min(1).max(50).optional(),
  })
  .strict()
  .superRefine((value, ctx) => {
    if (value.type === "create" || value.type === "change_target") {
      if (value.targetMeaningfulActions === undefined) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["targetMeaningfulActions"],
          message: "Для создания или изменения цели нужна цель по действиям",
        });
      }
    } else if (value.targetMeaningfulActions !== undefined) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["targetMeaningfulActions"],
        message: "Это действие не задаёт цель по действиям",
      });
    }
  });
export type GoalAction = z.infer<typeof goalActionSchema>;

export const archivedSchema = z
  .object({
    objectiveIds: z.array(nonEmpty.max(200)).max(500).default([]),
    tasks: z
      .array(
        z
          .object({
            taskId: nonEmpty.max(200),
            taskVersion: z.number().int().min(1),
          })
          .strict(),
      )
      .max(1000)
      .default([]),
  })
  .strict();
export type ArchivedRefs = z.infer<typeof archivedSchema>;

export const achievementIssuanceSchema = z
  .object({
    issuanceId: nonEmpty.max(260),
    achievementId: nonEmpty.max(120),
    achievementVersion: z.number().int().min(1),
    policyVersion: nonEmpty.max(80),
    scope: engagementScopeSchema,
    objectiveId: nonEmpty.max(200).optional(),
    issuedAt: isoDateTime,
    evidenceAttemptIds: z.array(nonEmpty.max(200)).max(ENGAGEMENT_LIMITS.evidenceAttemptIdsMax),
    evidenceGoalId: nonEmpty.max(200).optional(),
    evidenceWeekKey: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
    gradeChanged: z.literal(false),
  })
  .strict();
export type AchievementIssuance = z.infer<typeof achievementIssuanceSchema>;

const scenarioCoreShape = {
  learnerRef: opaqueLearnerRefSchema,
  professionId: nonEmpty.max(200),
  targetGrade: engagementGradeSchema,
  timezone: timezoneSchema,
  selectionInput: z.unknown(),
  goalActions: z.array(goalActionSchema).max(ENGAGEMENT_LIMITS.goalActionsMax).default([]),
  savedStep: savedStepSchema.nullable().optional(),
  attempts: z.array(attemptEvidenceSchema).max(ENGAGEMENT_LIMITS.attemptsMax).default([]),
  achievementLedger: z
    .array(achievementIssuanceSchema)
    .max(ENGAGEMENT_LIMITS.ledgerMax)
    .default([]),
  archived: archivedSchema.default({ objectiveIds: [], tasks: [] }),
  currentGrade: engagementGradeSchema.nullable().optional(),
  selfAssessment: engagementSelfAssessmentSchema.nullable().optional(),
};

export const scenarioCoreSchema = z.object(scenarioCoreShape).strict();
export type ScenarioCore = z.infer<typeof scenarioCoreSchema>;

export const engagementScenarioInputSchema = z
  .object({
    schemaVersion: z.literal(ENGAGEMENT_SCENARIO_INPUT_SCHEMA_VERSION),
    synthetic: z.boolean(),
    computedAt: isoDateTime,
    ...scenarioCoreShape,
  })
  .strict();
export type EngagementScenarioInput = z.infer<typeof engagementScenarioInputSchema>;

export const engagementBatchInputSchema = z
  .object({
    schemaVersion: z.literal(ENGAGEMENT_BATCH_INPUT_SCHEMA_VERSION),
    synthetic: z.boolean(),
    computedAt: isoDateTime,
    scenarios: z.array(scenarioCoreSchema).min(1).max(ENGAGEMENT_LIMITS.scenariosMax),
  })
  .strict();
export type EngagementBatchInput = z.infer<typeof engagementBatchInputSchema>;

const draftStepSchema = z
  .object({
    stepId: nonEmpty.max(200),
    stepIndex: z.number().int().min(1),
    totalSteps: z.number().int().min(1),
  })
  .strict()
  .superRefine((value, ctx) => {
    if (value.stepIndex > value.totalSteps) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["stepIndex"],
        message: "Номер шага больше общего числа шагов",
      });
    }
  });

const analyticsEventBaseShape = {
  schemaVersion: z.literal(ENGAGEMENT_ANALYTICS_EVENT_SCHEMA_VERSION),
  eventId: nonEmpty.max(200),
  eventVersion: z.number().int().min(1).default(1),
  occurredAt: isoDateTime,
  timezone: timezoneSchema,
  scope: engagementScopeSchema,
};

const taskEventBaseShape = {
  taskId: nonEmpty.max(200),
  taskVersion: z.number().int().min(1),
  objectiveId: nonEmpty.max(200),
  objectiveVersion: z.number().int().min(1),
  contextId: nonEmpty.max(200),
  variantKind: z.enum(VARIANT_KINDS),
};

const taskOpenedEventSchema = z
  .object({
    ...analyticsEventBaseShape,
    eventType: z.literal("task_opened"),
    ...taskEventBaseShape,
  })
  .strict();

const draftSavedEventSchema = z
  .object({
    ...analyticsEventBaseShape,
    eventType: z.literal("draft_saved"),
    ...taskEventBaseShape,
    savedStep: draftStepSchema,
  })
  .strict();

const draftResumedEventSchema = z
  .object({
    ...analyticsEventBaseShape,
    eventType: z.literal("draft_resumed"),
    ...taskEventBaseShape,
    savedStep: draftStepSchema,
    draftSavedEventId: nonEmpty.max(200).optional(),
  })
  .strict();

const attemptSubmittedEventSchema = z
  .object({
    ...analyticsEventBaseShape,
    eventType: z.literal("attempt_submitted"),
    ...taskEventBaseShape,
    baseContextId: nonEmpty.max(200),
    attemptId: nonEmpty.max(200),
    attemptNumber: z.number().int().min(1),
    status: z.enum(ANALYTICS_EVENT_STATUSES),
    supportLevel: z.enum(ATTEMPT_SUPPORT_LEVELS),
    hintsUsed: z.number().int().min(0).max(4),
    errorCodes: z.array(errorCodeSchema).max(ENGAGEMENT_LIMITS.errorCodesMax).default([]),
  })
  .strict();

const attemptResolvedEventSchema = z
  .object({
    ...analyticsEventBaseShape,
    eventType: z.literal("attempt_resolved"),
    attemptId: nonEmpty.max(200),
    resolution: z.enum(["confirmed", "rejected"]),
  })
  .strict();

const goalTargetEventSchema = z
  .object({
    ...analyticsEventBaseShape,
    eventType: z.literal("goal_created"),
    goalId: nonEmpty.max(200),
    targetMeaningfulActions: z.number().int().min(1).max(50),
  })
  .strict();

const goalChangedEventSchema = z
  .object({
    ...analyticsEventBaseShape,
    eventType: z.literal("goal_changed"),
    goalId: nonEmpty.max(200),
    targetMeaningfulActions: z.number().int().min(1).max(50),
  })
  .strict();

const goalLifecycleEventSchema = (eventType: "goal_paused" | "goal_resumed" | "goal_disabled") =>
  z
    .object({
      ...analyticsEventBaseShape,
      eventType: z.literal(eventType),
      goalId: nonEmpty.max(200),
    })
    .strict();

const achievementIssuedEventSchema = z
  .object({
    ...analyticsEventBaseShape,
    eventType: z.literal("achievement_issued"),
    achievementId: nonEmpty.max(120),
    achievementVersion: z.number().int().min(1),
    evidenceAttemptIds: z
      .array(nonEmpty.max(200))
      .max(ENGAGEMENT_LIMITS.evidenceAttemptIdsMax),
    evidenceGoalId: nonEmpty.max(200).optional(),
    evidenceWeekKey: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  })
  .strict();

export const analyticsEventSchema = z.discriminatedUnion("eventType", [
  taskOpenedEventSchema,
  draftSavedEventSchema,
  draftResumedEventSchema,
  attemptSubmittedEventSchema,
  attemptResolvedEventSchema,
  goalTargetEventSchema,
  goalChangedEventSchema,
  goalLifecycleEventSchema("goal_paused"),
  goalLifecycleEventSchema("goal_resumed"),
  goalLifecycleEventSchema("goal_disabled"),
  achievementIssuedEventSchema,
]);
export type AnalyticsEventInput = z.infer<typeof analyticsEventSchema>;

export const analyticsConsentRecordSchema = z
  .object({
    consentId: nonEmpty.max(200),
    consentVersion: z.number().int().min(1).default(1),
    learnerRef: opaqueLearnerRefSchema,
    scope: z.literal(ANALYTICS_CONSENT_SCOPE),
    status: z.enum(["granted", "revoked"]),
    effectiveAt: isoDateTime,
  })
  .strict();
export type AnalyticsConsentRecord = z.infer<typeof analyticsConsentRecordSchema>;

export const engagementAnalyticsInputSchema = z
  .object({
    schemaVersion: z.literal(ENGAGEMENT_ANALYTICS_INPUT_SCHEMA_VERSION),
    synthetic: z.boolean(),
    computedAt: isoDateTime,
    events: z.array(analyticsEventSchema).max(ENGAGEMENT_LIMITS.eventsMax).default([]),
    consentRecords: z
      .array(analyticsConsentRecordSchema)
      .max(ENGAGEMENT_LIMITS.consentRecordsMax)
      .default([]),
  })
  .strict()
  .superRefine((value, ctx) => {
    value.events.forEach((event, index) => {
      if (
        event.eventType === "attempt_submitted" &&
        event.supportLevel === "independent" &&
        event.hintsUsed > 0
      ) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["events", index, "hintsUsed"],
          message: "Независимая попытка не может содержать подсказки",
        });
      }
    });
  });
export type EngagementAnalyticsInput = z.infer<typeof engagementAnalyticsInputSchema>;

// Маска запрещённых ключей для результата и событий. Используется как
// дополнительная защита после строгих схем: содержимое ответа, эталон,
// персональные данные и текст обратной связи не должны попадать в результат.
const FORBIDDEN_KEY_EXACT = new Set(
  [
    "answer",
    "answerkey",
    "answers",
    "correctoptionids",
    "correctorder",
    "correcterroritemids",
    "correctfixid",
    "acceptedoptionids",
    "referencesolution",
    "expertinstructions",
    "rationale",
    "response",
    "rawresponse",
    "feedbacktext",
    "rubric",
    "email",
    "phone",
    "fullname",
    "firstname",
    "lastname",
    "password",
    "passport",
    "address",
    "token",
    "secret",
  ].map((key) => key.toLowerCase()),
);

export function findForbiddenKeys(value: unknown, path = ""): string[] {
  const found: string[] = [];
  if (value === null || value === undefined) return found;
  if (Array.isArray(value)) {
    value.forEach((item, index) => {
      found.push(...findForbiddenKeys(item, `${path}[${index}]`));
    });
    return found;
  }
  if (typeof value === "object") {
    for (const [key, child] of Object.entries(value as Record<string, unknown>)) {
      const normalized = key.toLowerCase();
      const nextPath = path ? `${path}.${key}` : key;
      if (FORBIDDEN_KEY_EXACT.has(normalized) || /^answer.*key$/i.test(key)) {
        found.push(nextPath);
      }
      found.push(...findForbiddenKeys(child, nextPath));
    }
  }
  return found;
}

const FORBIDDEN_SERIALIZED_MARKERS = [
  "\"answerKey\":",
  "\"referenceSolution\":",
  "\"correctOptionIds\":",
  "\"acceptedOptionIds\":",
  "\"correctErrorItemIds\":",
  "\"correctFixId\":",
  "\"correctOrder\":",
  "\"expertInstructions\":",
  "\"rawResponse\":",
  "\"feedbackText\":",
] as const;

export function findForbiddenSerializedMarkers(serialized: string): string[] {
  const found: string[] = [];
  for (const marker of FORBIDDEN_SERIALIZED_MARKERS) {
    if (serialized.includes(marker)) found.push(marker);
  }
  return found;
}

export function assertNoForbiddenOutputKeys(value: unknown, label: string): void {
  const forbidden = findForbiddenKeys(value);
  if (forbidden.length > 0) {
    throw new Error(`DS-09.7 (${label}): запрещённые поля в результате: ${forbidden.join(", ")}`);
  }
  const markers = findForbiddenSerializedMarkers(JSON.stringify(value));
  if (markers.length > 0) {
    throw new Error(`DS-09.7 (${label}): запрещённые маркеры эталона в результате: ${markers.join(", ")}`);
  }
}

function formatZodIssues(error: z.ZodError): string[] {
  return error.issues.map((issue) => `${issue.path.join(".") || "root"}: ${issue.message}`);
}

export interface SchemaParseFailure {
  ok: false;
  issues: string[];
}

export function parseEngagementScenarioInput(raw: unknown):
  | { ok: true; input: EngagementScenarioInput }
  | SchemaParseFailure {
  const parsed = engagementScenarioInputSchema.safeParse(raw);
  if (!parsed.success) return { ok: false, issues: formatZodIssues(parsed.error) };
  return { ok: true, input: parsed.data };
}

export function parseEngagementBatchInput(raw: unknown):
  | { ok: true; input: EngagementBatchInput }
  | SchemaParseFailure {
  const parsed = engagementBatchInputSchema.safeParse(raw);
  if (!parsed.success) return { ok: false, issues: formatZodIssues(parsed.error) };
  return { ok: true, input: parsed.data };
}

export function parseEngagementAnalyticsInput(raw: unknown):
  | { ok: true; input: EngagementAnalyticsInput }
  | SchemaParseFailure {
  const parsed = engagementAnalyticsInputSchema.safeParse(raw);
  if (!parsed.success) return { ok: false, issues: formatZodIssues(parsed.error) };
  return { ok: true, input: parsed.data };
}

export type KnownAchievementId = AchievementId;

// One case instance binds its evidence to one learner and one shared situation.
export const compositeCaseSchema = z.object({
  schemaVersion: z.literal("ds09.7-case/1"),
  caseId: nonEmpty.max(200),
  caseVersion: z.number().int().positive(),
  scope: engagementScopeSchema,
  contextId: nonEmpty.max(200),
  startedAt: isoDateTime,
  attemptIds: z.array(nonEmpty.max(200)),
  actions: z.array(z.object({
    actionId: nonEmpty.max(200),
    objectiveId: nonEmpty.max(200),
    objectiveVersion: z.number().int().positive(),
    taskId: nonEmpty.max(200),
    taskVersion: z.number().int().positive(),
  }).strict()).min(2),
}).strict().superRefine(({ actions }, ctx) => {
  const unique = (field: "actionId" | "objectiveId" | "taskId") =>
    new Set(actions.map(a => a[field])).size;
  if (unique("objectiveId") < 2 || unique("actionId") !== actions.length ||
      unique("taskId") !== actions.length) {
    ctx.addIssue({ code: "custom", path: ["actions"], message: "CASE_ACTIONS_INVALID" });
  }
});
export type CompositeCase = z.infer<typeof compositeCaseSchema>;
