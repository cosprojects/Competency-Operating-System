import { z } from "zod";
import { ALLOWED_CHECK_MODES, METHODOLOGIST_VERDICTS } from "../learning-automation/constants.ts";
import {
  ATTEMPT_RESULT_VERSION,
  LEARNING_COMPONENT_FORMATS,
  LEARNING_COMPONENT_IDS,
} from "../learning-components/constants.ts";
import {
  DEFAULT_RETENTION_HYPOTHESIS,
  SELECTION_INPUT_SCHEMA_VERSION,
  SELECTION_LIMITS,
  VARIANT_KINDS,
} from "./constants.ts";

const nonEmpty = z.string().trim().min(1);
export const isoDateTime = z.string().datetime({ offset: true });

export const gradeSchema = z
  .object({
    gradeId: nonEmpty.max(120),
    level: z.number().int().min(1).max(4),
  })
  .strict();

export type SelectionGrade = z.infer<typeof gradeSchema>;

export const selfAssessmentSchema = z
  .object({
    // Самооценка не влияет на выбор и не меняется; допускаем только числовой
    // показатель, чтобы через результат не проходили произвольные ПДн.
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

export type SelectionSelfAssessment = z.infer<typeof selfAssessmentSchema>;

export const selectionObjectiveCandidateSchema = z
  .object({
    // Полный контракт DS-09.4 проверяется отдельно objectiveOutputSchema:
    // невалидная цель исключается с причиной OBJECTIVE_INVALID, а не роняет расчёт.
    objective: z.unknown(),
    gradeId: nonEmpty.max(120),
    gradeLevel: z.number().int().min(1).max(4),
    priority: z.number().int().min(0).max(100).default(50),
  })
  .strict();

export type SelectionObjectiveCandidate = z.infer<typeof selectionObjectiveCandidateSchema>;

export const selectionTaskCandidateSchema = z
  .object({
    // Задание DS-09.5 проверяется через validateLearningTask (версии, схемы,
    // безопасность, раздельный эталон), невалидное исключается с TASK_INVALID.
    task: z.unknown(),
    objectiveId: nonEmpty.max(200),
    objectiveVersion: z.number().int().min(1),
    variantKind: z.enum(VARIANT_KINDS),
    durationMinutes: z.number().int().min(1).max(240),
  })
  .strict();

export type SelectionTaskCandidate = z.infer<typeof selectionTaskCandidateSchema>;

export const selectionReviewSchema = z
  .object({
    reviewId: nonEmpty.max(200),
    targetKind: z.enum(["objective", "task"]),
    targetId: nonEmpty.max(200),
    targetVersion: z.number().int().min(1),
    verdict: z.enum(METHODOLOGIST_VERDICTS),
    independent: z.boolean(),
    reviewedAt: isoDateTime,
  })
  .strict();

export type SelectionReview = z.infer<typeof selectionReviewSchema>;

export const prerequisiteSchema = z
  .object({
    prerequisiteId: nonEmpty.max(200),
    dependentObjectiveId: nonEmpty.max(200),
    status: z.enum(["confirmed", "hypothesis"]),
    note: nonEmpty.max(500).optional(),
  })
  .strict();

export type SelectionPrerequisite = z.infer<typeof prerequisiteSchema>;

export const learnerGapSchema = z
  .object({
    gapId: nonEmpty.max(200),
    objectiveId: nonEmpty.max(200).optional(),
    competencyId: nonEmpty.max(200).optional(),
    kind: z.enum(["knowledge", "skill", "transfer"]),
    status: z.enum(["open", "closed"]),
    severity: z.enum(["low", "medium", "high"]),
    confirmed: z.boolean(),
  })
  .strict()
  .refine((value) => Boolean(value.objectiveId || value.competencyId), {
    message: "У пробела нужен objectiveId или competencyId",
  });

export type LearnerGap = z.infer<typeof learnerGapSchema>;

const attemptCheckSchema = z
  .object({
    code: nonEmpty.max(40),
    statement: nonEmpty.max(1200),
    checkModes: z.array(z.enum(ALLOWED_CHECK_MODES)).min(1).max(3),
    verdict: z.enum(["pass", "fail", "not_auto"]),
    reason: nonEmpty.max(2000),
  })
  .strict();

const attemptReviewRoutingSchema = z
  .object({
    required: z.literal(true),
    reviewer: z.enum(["human", "expert"]),
    rubric: z
      .array(
        z
          .object({
            code: nonEmpty.max(40),
            statement: nonEmpty.max(1200),
            guidance: nonEmpty.max(2000).optional(),
          })
          .strict(),
      )
      .min(1),
    reason: nonEmpty.max(2000),
  })
  .strict();

export const attemptEvaluationSchema = z
  .object({
    resultVersion: z.literal(ATTEMPT_RESULT_VERSION),
    taskId: nonEmpty.max(200),
    taskVersion: z.number().int().min(1),
    taskFormat: z.enum(LEARNING_COMPONENT_FORMATS),
    componentId: z.enum(LEARNING_COMPONENT_IDS),
    componentVersion: z.number().int().min(1),
    paramsVersion: nonEmpty.max(120),
    responseVersion: nonEmpty.max(120),
    attemptNumber: z.number().int().min(1),
    hintsUsed: z.number().int().min(0).max(4),
    supportLevel: z.enum(["independent", "with_hint", "assisted"]),
    checkPolicy: z.enum(["deterministic_auto", "expert_rubric"]),
    status: z.enum(["invalid_response", "failed", "passed", "pending_review", "pending_expert"]),
    checks: z.array(attemptCheckSchema).max(30),
    manualCriteria: z.array(nonEmpty.max(40)).max(30),
    reviewRouting: attemptReviewRoutingSchema.optional(),
    feedbackTitle: nonEmpty.max(300),
    feedbackText: nonEmpty.max(2000),
    issues: z.array(nonEmpty.max(1000)).max(30),
    retryAllowed: z.literal(true),
  })
  .strict();

export type SelectionAttemptEvaluation = z.infer<typeof attemptEvaluationSchema>;

/**
 * Запись попытки совпадает с реальным контрактом DS-09.5 LearningAttemptRecord.
 * Ответ и эталон в неё не входят: хранится только результат проверки.
 */
export const selectionAttemptSchema = z
  .object({
    attemptId: nonEmpty.max(200),
    taskId: nonEmpty.max(200),
    taskVersion: z.number().int().min(1),
    taskFormat: z.enum(LEARNING_COMPONENT_FORMATS),
    componentId: z.enum(LEARNING_COMPONENT_IDS),
    componentVersion: z.number().int().min(1),
    paramsVersion: nonEmpty.max(120),
    responseVersion: nonEmpty.max(120),
    attemptNumber: z.number().int().min(1),
    hintsUsed: z.number().int().min(0).max(4),
    // В выбор не передаётся содержимое ответа: только null (проекция без ПДн).
    response: z.null().optional(),
    status: z.enum([
      "draft",
      "auto_checked",
      "invalid_response",
      "passed",
      "failed",
      "pending_review",
      "pending_expert",
    ]),
    evaluation: attemptEvaluationSchema.nullable(),
    createdAt: isoDateTime,
    updatedAt: isoDateTime,
  })
  .strict();

export type SelectionAttempt = z.infer<typeof selectionAttemptSchema>;

export const hintEventSchema = z
  .object({
    hintId: nonEmpty.max(200),
    objectiveId: nonEmpty.max(200),
    taskId: nonEmpty.max(200).optional(),
    taskVersion: z.number().int().min(1).optional(),
    attemptId: nonEmpty.max(200).optional(),
    level: z.number().int().min(1).max(4),
    usedAt: isoDateTime,
    beforeAttempt: z.boolean().optional(),
  })
  .strict();

export type HintEvent = z.infer<typeof hintEventSchema>;

export const errorEventSchema = z
  .object({
    errorId: nonEmpty.max(200),
    objectiveId: nonEmpty.max(200),
    taskId: nonEmpty.max(200).optional(),
    taskVersion: z.number().int().min(1).optional(),
    code: nonEmpty.max(80),
    occurredAt: isoDateTime,
  })
  .strict();

export type ErrorEvent = z.infer<typeof errorEventSchema>;

export const skipEventSchema = z
  .object({
    skipId: nonEmpty.max(200),
    objectiveId: nonEmpty.max(200),
    taskId: nonEmpty.max(200).optional(),
    skippedAt: isoDateTime,
  })
  .strict();

export type SkipEvent = z.infer<typeof skipEventSchema>;

export const intervalPolicySchema = z
  .object({
    hypothesisId: nonEmpty.max(120),
    windowsDays: z.array(z.number().int().min(1).max(365)).min(1).max(10),
    status: z.literal("hypothesis"),
    source: nonEmpty.max(500),
  })
  .strict();

export type IntervalPolicy = z.infer<typeof intervalPolicySchema>;

export const selectionInputSchema = z
  .object({
    schemaVersion: z.literal(SELECTION_INPUT_SCHEMA_VERSION),
    synthetic: z.boolean(),
    computedAt: isoDateTime,
    professionId: nonEmpty.max(200),
    targetGrade: gradeSchema,
    availableTimeMinutes: z.number().int().min(0).max(1440),
    objectives: z
      .array(selectionObjectiveCandidateSchema)
      .max(SELECTION_LIMITS.objectivesMax)
      .default([]),
    tasks: z.array(selectionTaskCandidateSchema).max(SELECTION_LIMITS.tasksMax).default([]),
    prerequisites: z
      .array(prerequisiteSchema)
      .max(SELECTION_LIMITS.prerequisitesMax)
      .default([]),
    gaps: z.array(learnerGapSchema).max(SELECTION_LIMITS.gapsMax).default([]),
    attempts: z.array(selectionAttemptSchema).max(SELECTION_LIMITS.attemptsMax).default([]),
    errors: z.array(errorEventSchema).max(SELECTION_LIMITS.eventsMax).default([]),
    hints: z.array(hintEventSchema).max(SELECTION_LIMITS.eventsMax).default([]),
    skips: z.array(skipEventSchema).max(SELECTION_LIMITS.eventsMax).default([]),
    reviews: z.array(selectionReviewSchema).max(SELECTION_LIMITS.reviewsMax).default([]),
    selfAssessment: selfAssessmentSchema.nullable().optional(),
    currentGrade: gradeSchema.nullable().optional(),
    intervalPolicy: intervalPolicySchema.default({
      hypothesisId: DEFAULT_RETENTION_HYPOTHESIS.hypothesisId,
      windowsDays: [...DEFAULT_RETENTION_HYPOTHESIS.windowsDays],
      status: "hypothesis",
      source: DEFAULT_RETENTION_HYPOTHESIS.source,
    }),
  })
  .strict()
  .superRefine((value, ctx) => {
    const computedAtMs = Date.parse(value.computedAt);
    const checkNotFuture = (raw: string, path: (string | number)[], label: string) => {
      if (Date.parse(raw) > computedAtMs) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path,
          message: `${label}: событие позже явной даты расчёта computedAt`,
        });
      }
    };
    value.attempts.forEach((attempt, index) => {
      checkNotFuture(attempt.createdAt, ["attempts", index, "createdAt"], "Создание попытки");
      checkNotFuture(attempt.updatedAt, ["attempts", index, "updatedAt"], "Обновление попытки");
    });
    value.hints.forEach((hint, index) => {
      checkNotFuture(hint.usedAt, ["hints", index, "usedAt"], "Подсказка");
    });
    value.errors.forEach((error, index) => {
      checkNotFuture(error.occurredAt, ["errors", index, "occurredAt"], "Ошибка");
    });
    value.skips.forEach((skip, index) => {
      checkNotFuture(skip.skippedAt, ["skips", index, "skippedAt"], "Пропуск");
    });
    value.reviews.forEach((review, index) => {
      checkNotFuture(review.reviewedAt, ["reviews", index, "reviewedAt"], "Ревью");
    });
    if (value.selfAssessment?.updatedAt) {
      checkNotFuture(value.selfAssessment.updatedAt, ["selfAssessment", "updatedAt"], "Самооценка");
    }
    const uniqueWindows = new Set(value.intervalPolicy.windowsDays);
    if (uniqueWindows.size !== value.intervalPolicy.windowsDays.length) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["intervalPolicy", "windowsDays"],
        message: "Окна интервалов повторяются",
      });
    }
  });

export type SelectionInput = z.infer<typeof selectionInputSchema>;

export interface ParseSelectionInputSuccess {
  ok: true;
  input: SelectionInput;
}

export interface ParseSelectionInputFailure {
  ok: false;
  issues: string[];
}

export type ParseSelectionInputResult = ParseSelectionInputSuccess | ParseSelectionInputFailure;

function formatZodIssues(error: z.ZodError): string[] {
  return error.issues.map((issue) => `${issue.path.join(".") || "root"}: ${issue.message}`);
}

/**
 * Строгий разбор входа: неизвестные поля, отсутствие явной даты расчёта,
 * события из будущего, неверные версии и типы отклоняются до расчёта.
 */
export function parseSelectionInput(raw: unknown): ParseSelectionInputResult {
  const parsed = selectionInputSchema.safeParse(raw);
  if (!parsed.success) return { ok: false, issues: formatZodIssues(parsed.error) };
  return { ok: true, input: parsed.data };
}

/**
 * Минимальная проверка формы результата для внешних потребителей.
 * Вложенный publicTask не содержит эталона по контракту DS-09.5.
 */
export const selectionDecisionSchema = z
  .object({
    resultVersion: nonEmpty,
    policyVersion: nonEmpty,
    computedAt: isoDateTime,
    synthetic: z.boolean(),
    outcome: z.enum(["selected", "no_action", "await_expert_review"]),
    selected: z.unknown().nullable(),
    reasonCodes: z.array(nonEmpty),
    explanation: nonEmpty.max(2000),
    audit: z
      .object({
        policyVersion: nonEmpty,
        objectives: z.array(z.unknown()),
        tasks: z.array(z.unknown()),
        duplicates: z.array(z.unknown()),
        prerequisites: z.record(z.unknown()),
      })
      .strict(),
    evidence: z
      .object({
        confirmed: z.array(z.unknown()),
        hypotheses: z.array(z.unknown()),
      })
      .strict(),
    unchangedState: z
      .object({
        selfAssessment: z.unknown().nullable(),
        grade: z.unknown().nullable(),
        changed: z
          .object({
            selfAssessment: z.literal(false),
            grade: z.literal(false),
          })
          .strict(),
      })
      .strict(),
    safety: z
      .object({
        answerKeyIncluded: z.literal(false),
        personalDataIncluded: z.literal(false),
        unconfirmedMaterialsAllowed: z.literal(false),
      })
      .strict(),
  })
  .strict();
