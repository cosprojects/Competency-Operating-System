import { z } from "zod";
import {
  ANSWER_KEY_VERSIONS,
  AUTO_CHECK_KINDS,
  COMPONENT_CHECK_MODES,
  LEARNING_COMPONENT_FORMATS,
  LEARNING_COMPONENT_IDS,
  PARAMS_VERSIONS,
  TASK_COUNT_LIMITS,
} from "./constants.ts";

const nonEmpty = z.string().trim().min(1);

export const criterionSchema = z
  .object({
    code: nonEmpty.max(40),
    statement: nonEmpty.max(1200),
    checkModes: z
      .array(z.enum(COMPONENT_CHECK_MODES))
      .min(1)
      .max(COMPONENT_CHECK_MODES.length)
      .refine((modes) => new Set(modes).size === modes.length, "Режимы проверки повторяются"),
    autoCheck: z.enum(AUTO_CHECK_KINDS).optional(),
  })
  .strict();

export type LearningComponentCriterion = z.infer<typeof criterionSchema>;

const optionSchema = z
  .object({
    id: nonEmpty.max(60),
    label: nonEmpty.max(500),
  })
  .strict();

export type LearningOption = z.infer<typeof optionSchema>;

function uniqueBy<T>(items: T[], key: (item: T) => string): boolean {
  return new Set(items.map(key)).size === items.length;
}

/* ----------------------------- quiz ----------------------------- */

export const quizParamsSchema = z
  .object({
    paramsVersion: z.literal(PARAMS_VERSIONS.quiz),
    question: nonEmpty.max(1200),
    selectionMode: z.enum(["single", "multiple"]),
    options: z
      .array(optionSchema)
      .min(2)
      .max(8)
      .refine((items) => uniqueBy(items, (item) => item.id), "Идентификаторы вариантов повторяются"),
  })
  .strict();

export type QuizParams = z.infer<typeof quizParamsSchema>;

export const quizAnswerKeySchema = z
  .object({
    answerKeyVersion: z.literal(ANSWER_KEY_VERSIONS.quiz),
    correctOptionIds: z.array(nonEmpty.max(60)).min(1).max(8),
    rationale: nonEmpty.max(2000).optional(),
  })
  .strict();

export type QuizAnswerKey = z.infer<typeof quizAnswerKeySchema>;

export const quizResponseSchema = z
  .object({
    selectedOptionIds: z.array(nonEmpty.max(60)).max(8),
  })
  .strict();

export type QuizResponse = z.infer<typeof quizResponseSchema>;

/* -------------------------- comparison -------------------------- */

export const comparisonParamsSchema = z
  .object({
    paramsVersion: z.literal(PARAMS_VERSIONS.comparison),
    prompt: nonEmpty.max(1200),
    options: z
      .array(
        optionSchema
          .extend({
            summary: nonEmpty.max(800).optional(),
          })
          .strict(),
      )
      .min(2)
      .max(4)
      .refine((items) => uniqueBy(items, (item) => item.id), "Идентификаторы вариантов повторяются"),
    criteria: z
      .array(
        z
          .object({
            id: nonEmpty.max(60),
            label: nonEmpty.max(300),
            optionValues: z.record(z.string(), nonEmpty.max(800)),
          })
          .strict(),
      )
      .min(1)
      .max(6)
      .refine((items) => uniqueBy(items, (item) => item.id), "Идентификаторы критериев повторяются"),
  })
  .strict()
  .superRefine((value, ctx) => {
    const optionIds = value.options.map((option) => option.id);
    for (const criterion of value.criteria) {
      const keys = Object.keys(criterion.optionValues);
      const missing = optionIds.filter((id) => !keys.includes(id));
      const extra = keys.filter((key) => !optionIds.includes(key));
      if (missing.length > 0 || extra.length > 0) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["criteria", criterion.id, "optionValues"],
          message: "Значения сравнения должны приходиться ровно на варианты задания",
        });
      }
    }
  });

export type ComparisonParams = z.infer<typeof comparisonParamsSchema>;

export const comparisonAnswerKeySchema = z
  .object({
    answerKeyVersion: z.literal(ANSWER_KEY_VERSIONS.comparison),
    preferredOptionId: nonEmpty.max(60),
    acceptedOptionIds: z.array(nonEmpty.max(60)).min(1).max(4),
    rationale: nonEmpty.max(2000),
  })
  .strict();

export type ComparisonAnswerKey = z.infer<typeof comparisonAnswerKeySchema>;

export const comparisonResponseSchema = z
  .object({
    selectedOptionId: z.string().max(60),
  })
  .strict();

export type ComparisonResponse = z.infer<typeof comparisonResponseSchema>;

/* ------------------------- error_finding ------------------------ */

const artifactItemSchema = z
  .object({
    id: nonEmpty.max(60),
    label: nonEmpty.max(500),
    detail: nonEmpty.max(800).optional(),
  })
  .strict();

export const errorFindingParamsSchema = z
  .object({
    paramsVersion: z.literal(PARAMS_VERSIONS.error_finding),
    prompt: nonEmpty.max(1200),
    artifactTitle: nonEmpty.max(200),
    items: z
      .array(artifactItemSchema)
      .min(2)
      .max(8)
      .refine((items) => uniqueBy(items, (item) => item.id), "Идентификаторы элементов повторяются"),
    allowMultipleErrors: z.boolean(),
    fixes: z
      .array(optionSchema)
      .min(2)
      .max(6)
      .refine((items) => uniqueBy(items, (item) => item.id), "Идентификаторы исправлений повторяются"),
  })
  .strict();

export type ErrorFindingParams = z.infer<typeof errorFindingParamsSchema>;

export const errorFindingAnswerKeySchema = z
  .object({
    answerKeyVersion: z.literal(ANSWER_KEY_VERSIONS.error_finding),
    correctErrorItemIds: z.array(nonEmpty.max(60)).min(1).max(8),
    correctFixId: nonEmpty.max(60),
    rationale: nonEmpty.max(2000),
  })
  .strict();

export type ErrorFindingAnswerKey = z.infer<typeof errorFindingAnswerKeySchema>;

export const errorFindingResponseSchema = z
  .object({
    errorItemIds: z.array(nonEmpty.max(60)).max(8),
    fixId: z.string().max(60),
  })
  .strict();

export type ErrorFindingResponse = z.infer<typeof errorFindingResponseSchema>;

/* --------------------------- sequence --------------------------- */

export const sequenceParamsSchema = z
  .object({
    paramsVersion: z.literal(PARAMS_VERSIONS.sequence),
    prompt: nonEmpty.max(1200),
    items: z
      .array(
        z
          .object({
            id: nonEmpty.max(60),
            label: nonEmpty.max(500),
            detail: nonEmpty.max(800).optional(),
          })
          .strict(),
      )
      .min(2)
      .max(8)
      .refine((items) => uniqueBy(items, (item) => item.id), "Идентификаторы шагов повторяются"),
  })
  .strict();

export type SequenceParams = z.infer<typeof sequenceParamsSchema>;

export const sequenceAnswerKeySchema = z
  .object({
    answerKeyVersion: z.literal(ANSWER_KEY_VERSIONS.sequence),
    correctOrder: z.array(nonEmpty.max(60)).min(2).max(8),
    acceptedOrders: z
      .array(z.array(nonEmpty.max(60)).min(2).max(8))
      .max(4)
      .optional(),
    rationale: nonEmpty.max(2000),
  })
  .strict();

export type SequenceAnswerKey = z.infer<typeof sequenceAnswerKeySchema>;

export const sequenceResponseSchema = z
  .object({
    orderedIds: z.array(nonEmpty.max(60)).max(8),
  })
  .strict();

export type SequenceResponse = z.infer<typeof sequenceResponseSchema>;

/* ------------------------ open_solution ------------------------- */

export const openSolutionRubricItemSchema = z
  .object({
    code: nonEmpty.max(40),
    statement: nonEmpty.max(800),
    guidance: nonEmpty.max(1200),
  })
  .strict();

export type OpenSolutionRubricItem = z.infer<typeof openSolutionRubricItemSchema>;

export const openSolutionParamsSchema = z
  .object({
    paramsVersion: z.literal(PARAMS_VERSIONS.open_solution),
    prompt: nonEmpty.max(1200),
    responseKind: z.enum(["short", "long"]),
    minLength: z.number().int().min(1).max(5000),
    maxLength: z.number().int().min(1).max(8000),
    rubric: z
      .array(openSolutionRubricItemSchema)
      .min(1)
      .max(8)
      .refine((items) => uniqueBy(items, (item) => item.code), "Коды рубрики повторяются"),
  })
  .strict()
  .superRefine((value, ctx) => {
    if (value.maxLength < value.minLength) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["maxLength"],
        message: "Максимальная длина меньше минимальной",
      });
    }
  });

export type OpenSolutionParams = z.infer<typeof openSolutionParamsSchema>;

export const openSolutionAnswerKeySchema = z
  .object({
    answerKeyVersion: z.literal(ANSWER_KEY_VERSIONS.open_solution),
    referenceSolution: nonEmpty.max(8000),
    confidenceBoundaries: nonEmpty.max(2000),
    expertInstructions: nonEmpty.max(2000),
  })
  .strict();

export type OpenSolutionAnswerKey = z.infer<typeof openSolutionAnswerKeySchema>;

export const openSolutionResponseSchema = z
  .object({
    text: z.string(),
  })
  .strict();

export type OpenSolutionResponse = z.infer<typeof openSolutionResponseSchema>;

/* --------------------- task & response envelope ------------------ */

export const learningTaskContextSchema = z
  .object({
    professionId: nonEmpty.max(120),
    professionLabel: nonEmpty.max(200),
    contextId: nonEmpty.max(200),
    roleContext: nonEmpty.max(1200),
  })
  .strict();

export type LearningTaskContext = z.infer<typeof learningTaskContextSchema>;

export const learningTaskBaseSchema = z
  .object({
    taskId: nonEmpty.max(200),
    taskVersion: z.number().int().min(1),
    registryVersion: nonEmpty.max(120),
    componentId: z.enum(LEARNING_COMPONENT_IDS),
    componentVersion: z.number().int().min(1),
    responseVersion: nonEmpty.max(120),
    format: z.enum(LEARNING_COMPONENT_FORMATS),
    context: learningTaskContextSchema,
    conditionPublic: nonEmpty.max(8000),
    materials: z.array(nonEmpty.max(2000)).max(TASK_COUNT_LIMITS.materials),
    hints: z
      .array(nonEmpty.max(1000))
      .min(TASK_COUNT_LIMITS.hintsMin)
      .max(TASK_COUNT_LIMITS.hintsMax),
    feedback: nonEmpty.max(2000),
    criteria: z.array(criterionSchema).min(1).max(TASK_COUNT_LIMITS.criteriaMax),
    params: z.record(z.string(), z.unknown()),
    answerKey: z.unknown(),
    safety: nonEmpty.max(2000),
    accessibility: nonEmpty.max(2000),
  })
  .strict();

export const learningResponseEnvelopeSchema = z
  .object({
    taskId: nonEmpty.max(200),
    taskVersion: z.number().int().min(1),
    componentId: z.enum(LEARNING_COMPONENT_IDS),
    componentVersion: z.number().int().min(1),
    paramsVersion: nonEmpty.max(120),
    responseVersion: nonEmpty.max(120),
    format: z.enum(LEARNING_COMPONENT_FORMATS),
    hintsUsed: z.number().int().min(0).max(TASK_COUNT_LIMITS.hintsMax),
    response: z.unknown(),
  })
  .strict();

export type LearningResponseEnvelope = z.infer<typeof learningResponseEnvelopeSchema>;

export const PARAMS_SCHEMA_BY_FORMAT = {
  quiz: quizParamsSchema,
  comparison: comparisonParamsSchema,
  error_finding: errorFindingParamsSchema,
  sequence: sequenceParamsSchema,
  open_solution: openSolutionParamsSchema,
} as const;

export const ANSWER_KEY_SCHEMA_BY_FORMAT = {
  quiz: quizAnswerKeySchema,
  comparison: comparisonAnswerKeySchema,
  error_finding: errorFindingAnswerKeySchema,
  sequence: sequenceAnswerKeySchema,
  open_solution: openSolutionAnswerKeySchema,
} as const;

export const RESPONSE_SCHEMA_BY_FORMAT = {
  quiz: quizResponseSchema,
  comparison: comparisonResponseSchema,
  error_finding: errorFindingResponseSchema,
  sequence: sequenceResponseSchema,
  open_solution: openSolutionResponseSchema,
} as const;

export type FormatParams<F extends keyof typeof PARAMS_SCHEMA_BY_FORMAT> = z.infer<
  (typeof PARAMS_SCHEMA_BY_FORMAT)[F]
>;
export type FormatAnswerKey<F extends keyof typeof ANSWER_KEY_SCHEMA_BY_FORMAT> = z.infer<
  (typeof ANSWER_KEY_SCHEMA_BY_FORMAT)[F]
>;
export type FormatResponsePayload<F extends keyof typeof RESPONSE_SCHEMA_BY_FORMAT> = z.infer<
  (typeof RESPONSE_SCHEMA_BY_FORMAT)[F]
>;

export type LearningTaskContextShape = LearningTaskContext;
