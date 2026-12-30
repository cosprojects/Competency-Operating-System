import { z } from "zod";
import {
  ALLOWED_CHECK_MODES,
  BLOCKING_REASON_CODES,
  DEFAULT_ORCHESTRATION_SETTINGS,
  GENERATOR_STATUSES,
  LEARNING_DRAFT_SCHEMA_VERSION,
  LEARNING_COMPONENT_WHITELIST,
  LEARNING_INPUT_SCHEMA_VERSION,
  LEARNING_REVIEW_SCHEMA_VERSION,
  METHODOLOGIST_VERDICTS,
} from "./constants.ts";

const nonEmpty = z.string().trim().min(1);

const checkModesSchema = z
  .array(z.enum(ALLOWED_CHECK_MODES))
  .min(1)
  .max(ALLOWED_CHECK_MODES.length);

function normalizeCriterion(value: unknown): unknown {
  if (!value || typeof value !== "object" || Array.isArray(value)) return value;
  const record = value as Record<string, unknown>;
  if (record.checkModes !== undefined) return value;
  if (typeof record.checkMode === "string") {
    const parts = record.checkMode
      .split("+")
      .map((part) => part.trim())
      .filter(Boolean);
    const { checkMode: _checkMode, ...rest } = record;
    return { ...rest, checkModes: parts };
  }
  return value;
}

export const criterionSchema = z.preprocess(
  normalizeCriterion,
  z
    .object({
      code: nonEmpty.max(40),
      statement: nonEmpty.max(1200),
      checkModes: checkModesSchema,
      autoCheck: nonEmpty.max(60).optional(),
    })
    .strict(),
);

export type Criterion = z.infer<typeof criterionSchema>;

export const blockerSchema = z.enum(BLOCKING_REASON_CODES);

export const sourceRightsSchema = z
  .object({
    registryAccess: nonEmpty,
    explicitLicense: nonEmpty.nullable(),
    state: z.enum(["confirmed", "unconfirmed", "missing"]),
    usage: nonEmpty,
  })
  .strict();

export const sourceFragmentSchema = z
  .object({
    quote: nonEmpty.nullable(),
    locator: nonEmpty.nullable(),
    retrievedAt: nonEmpty.nullable(),
    supports: nonEmpty.nullable(),
  })
  .strict();

export const allowedSourceInputSchema = z
  .object({
    sourceId: nonEmpty.max(200),
    url: nonEmpty.url(),
    title: nonEmpty.max(500).optional(),
    status: nonEmpty,
    discoveryOnly: z.boolean(),
    access: nonEmpty,
    authority: nonEmpty,
    lastChecked: nonEmpty,
    license: nonEmpty.nullable().optional(),
    reviewDecision: nonEmpty,
    rights: sourceRightsSchema,
    fragment: sourceFragmentSchema,
    rationale: nonEmpty.max(1200).optional(),
  })
  .strict();

export type AllowedSourceInput = z.infer<typeof allowedSourceInputSchema>;

export const snapshotSchema = z
  .object({
    modelVersion: nonEmpty,
    competenciesVersion: nonEmpty,
    registryVersion: nonEmpty,
    reviewVersion: nonEmpty,
    releaseId: nonEmpty,
    schemaVersion: nonEmpty.optional(),
    promptVersion: nonEmpty.optional(),
  })
  .strict();

export type SnapshotInput = z.infer<typeof snapshotSchema>;

export const budgetInputSchema = z
  .object({
    currency: z.string().trim().length(3).nullable(),
    limitRunAmount: z.number().nonnegative().nullable(),
    limitDayAmount: z.number().nonnegative().nullable(),
    limitMonthAmount: z.number().nonnegative().nullable(),
    tariffVersion: nonEmpty.nullable(),
  })
  .strict();

export const learningInputSchema = z
  .object({
    schemaVersion: z.literal(LEARNING_INPUT_SCHEMA_VERSION),
    synthetic: z.boolean(),
    cycle: z
      .object({
        runId: nonEmpty.max(200),
        runKey: nonEmpty.max(300).optional(),
        trigger: z.enum(["manual", "schedule", "event"]),
        requestedBy: nonEmpty.max(200),
        mode: z.enum(["fixture", "dry_run", "live"]),
        publishTarget: z.enum(["test_catalog_only", "disabled"]),
        snapshot: snapshotSchema,
        budget: budgetInputSchema.optional(),
      })
      .strict(),
    scope: z
      .object({
        professionId: nonEmpty.max(200),
        // Пакетный запуск не поддерживается: неподдержанная область из
        // нескольких элементов отклоняется целиком, а не обрезается молча.
        competencyIds: z.array(nonEmpty.max(200)).min(1).max(1),
        descriptorLevels: z.array(z.number().int().min(1).max(4)).min(1).max(1),
        descriptorPart: nonEmpty.max(200),
        mode: z.enum(["objective_extract", "task_generate", "recheck"]),
        forceReReview: z.boolean().default(false),
      })
      .strict(),
    entities: z
      .object({
        competency: z
          .object({
            id: nonEmpty.max(200),
            descriptorL2: nonEmpty.max(2000).optional(),
            descriptorPart: nonEmpty.max(200).optional(),
            grade: z.record(z.string()).optional(),
          })
          .strict(),
        knowledgeIds: z.array(nonEmpty.max(200)).default([]),
        skillBindingsExisting: z
          .array(
            z
              .object({
                id: nonEmpty.max(200),
                relation: nonEmpty.max(100),
              })
              .strict(),
          )
          .default([]),
        missingSkill: z
          .object({
            proposedId: nonEmpty.max(200),
            idStatus: z.enum(["real", "project_placeholder"]),
            status: nonEmpty.max(100),
          })
          .strict()
          .nullable()
          .optional(),
        prerequisites: z
          .array(
            z
              .object({
                id: nonEmpty.max(200),
                status: nonEmpty.max(100),
                note: nonEmpty.max(500).optional(),
              })
              .strict(),
          )
          .default([]),
        blockConflict: z
          .object({
            blockId: nonEmpty.max(200),
            professionIdsCount: z.number().int().min(0),
            publicationProfessionsCount: z.number().int().min(0),
            status: nonEmpty.max(100),
          })
          .strict()
          .nullable()
          .optional(),
        existingObjectives: z.array(z.unknown()).default([]),
        existingTasks: z.array(z.unknown()).default([]),
        grades: z.record(z.string()).optional(),
        professionExists: z.boolean().optional(),
        descriptor: nonEmpty.max(2000).optional(),
        openCase: z.boolean().optional(),
      })
      .strict(),
    allowedSources: z.array(allowedSourceInputSchema).max(50),
    policies: z
      .object({
        allowPaidCalls: z.boolean(),
        publication: z.enum(["forbidden", "simulation_only", "test_catalog_only"]),
        discoveryOnlyForbidden: z.boolean(),
        answerKeySeparate: z.boolean(),
        executableCodeForbidden: z.boolean(),
      })
      .strict(),
  })
  .strict();

export type LearningInput = z.infer<typeof learningInputSchema>;

export const testExampleSchema = z
  .object({
    id: nonEmpty.max(120).optional(),
    answer: nonEmpty.max(4000),
    expected: z.enum(["pass", "fail", "accept_alternative"]),
    criteria: z.array(nonEmpty.max(40)).min(1),
    explanation: nonEmpty.max(2000),
  })
  .strict();

export type TestExample = z.infer<typeof testExampleSchema>;

export const sourceEvidenceOutputSchema = z
  .object({
    sourceId: nonEmpty.max(200),
    url: nonEmpty.url(),
    quote: nonEmpty.nullable(),
    locator: nonEmpty.nullable(),
    retrievedAt: nonEmpty.nullable(),
    lastChecked: nonEmpty.nullable(),
    license: nonEmpty.nullable(),
    rightsState: z.enum(["confirmed", "unconfirmed", "missing"]),
    reviewDecision: nonEmpty,
    supports: nonEmpty.nullable(),
  })
  .strict();

export const professionVariantSchema = z
  .object({
    contextId: nonEmpty.max(200),
    professionId: nonEmpty.max(200),
    roleContext: nonEmpty.max(1200),
    taskConstraints: z.array(nonEmpty.max(500)).min(1).max(20),
    deviceMode: nonEmpty.max(500),
    assistancePolicy: nonEmpty.max(800),
  })
  .strict();

export const skillBindingSchema = z
  .object({
    id: nonEmpty.max(200).optional(),
    proposedId: nonEmpty.max(200).optional(),
    idStatus: z.enum(["real", "project_placeholder"]).optional(),
    relation: nonEmpty.max(100).optional(),
    note: nonEmpty.max(500).optional(),
    status: nonEmpty.max(100).optional(),
  })
  .strict()
  .refine((value) => Boolean(value.id || value.proposedId), {
    message: "У привязки навыка нужен id или proposedId",
  });

export const typicalErrorSchema = z
  .object({
    error: nonEmpty.max(1200),
    why: nonEmpty.max(1200),
    sourceBacked: z.union([z.boolean(), z.literal("partial")]),
  })
  .strict();

export const prerequisiteSchema = z
  .object({
    id: nonEmpty.max(200),
    status: nonEmpty.max(100),
    note: nonEmpty.max(500).optional(),
  })
  .strict();

export const objectiveOutputSchema = z
  .object({
    objectiveId: nonEmpty.max(200),
    idStatus: z.enum(["real", "project_placeholder"]),
    version: z.number().int().min(1),
    status: z.enum(GENERATOR_STATUSES),
    competencyId: nonEmpty.max(200),
    descriptorLevel: z.number().int().min(1).max(4),
    descriptorPart: nonEmpty.max(200),
    descriptorText: nonEmpty.max(2000),
    professionVariants: z.array(professionVariantSchema).min(1).max(10),
    knowledgeIds: z.array(nonEmpty.max(200)),
    skillBindings: z.array(skillBindingSchema).min(1),
    prerequisites: z.array(prerequisiteSchema),
    observableAction: nonEmpty.max(2000),
    conditions: nonEmpty.max(2000),
    result: nonEmpty.max(2000),
    criteria: z.array(criterionSchema).min(1).max(30),
    alternatives: z.array(nonEmpty.max(1000)).min(1),
    typicalErrors: z.array(typicalErrorSchema).min(1),
    guessRisk: nonEmpty.max(1200),
    sourceEvidence: z.array(sourceEvidenceOutputSchema).min(1),
    confidence: z.enum(["low", "medium", "high"]),
    gaps: z.array(nonEmpty.max(1000)),
    conflicts: z.array(nonEmpty.max(1000)),
    blockingReasons: z.array(blockerSchema),
    review: z.null(),
  })
  .strict();

export type ObjectiveOutput = z.infer<typeof objectiveOutputSchema>;
export type ProfessionVariant = z.infer<typeof professionVariantSchema>;

export const componentRequestSchema = z
  .object({
    componentId: z.enum(LEARNING_COMPONENT_WHITELIST).nullable(),
    componentVersion: z.number().int().min(1).nullable().optional(),
    neededInteraction: nonEmpty.max(500),
    expectedCoverage: nonEmpty.max(500),
  })
  .strict();

export const hintsSchema = z
  .object({
    H1: nonEmpty.max(1000),
    H2: nonEmpty.max(1000),
    H3: nonEmpty.max(1000),
    H4: nonEmpty.max(1000),
  })
  .strict();

export const taskOutputSchema = z
  .object({
    taskId: nonEmpty.max(200),
    objectiveId: nonEmpty.max(200),
    contextId: nonEmpty.max(200),
    version: z.number().int().min(1),
    componentRequest: componentRequestSchema,
    params: z.record(z.unknown()),
    complexity: z.enum(["low", "medium", "high"]),
    conditionPublic: nonEmpty.max(8000),
    materials: z.array(nonEmpty.max(2000)),
    answerKey: z
      .object({
        storedSeparately: z.literal(true),
        value: nonEmpty.max(8000),
      })
      .strict(),
    criteria: z.array(criterionSchema).min(1).max(30),
    alternatives: z.array(nonEmpty.max(1000)).min(1),
    typicalErrors: z.array(typicalErrorSchema).min(1),
    feedback: nonEmpty.max(2000),
    hints: hintsSchema,
    independentVariant: nonEmpty.max(2000),
    transferVariant: nonEmpty.max(2000),
    testExamples: z
      .object({
        correct: testExampleSchema,
        wrong: testExampleSchema,
        alternative: testExampleSchema,
      })
      .strict(),
    safety: nonEmpty.max(2000),
    accessibility: nonEmpty.max(2000),
    status: z.enum(GENERATOR_STATUSES),
  })
  .strict();

export type TaskOutput = z.infer<typeof taskOutputSchema>;

export const generatorOutputSchema = z
  .object({
    schemaVersion: z.literal(LEARNING_DRAFT_SCHEMA_VERSION),
    synthetic: z.boolean(),
    run: z
      .object({
        runId: nonEmpty.max(200),
        trigger: z.enum(["manual", "schedule", "event"]),
        mode: z.enum(["fixture", "dry_run", "live"]),
        publishTarget: z.enum(["test_catalog_only", "disabled"]),
        snapshot: snapshotSchema,
      })
      .strict(),
    objective: objectiveOutputSchema,
    task: taskOutputSchema,
  })
  .strict();

export type GeneratorOutput = z.infer<typeof generatorOutputSchema>;

export const methodologistOwnSolutionSchema = z
  .object({
    schemaVersion: nonEmpty,
    ownSolution: nonEmpty.max(8000),
    confidenceBoundaries: nonEmpty.max(2000),
  })
  .strict();

export type MethodologistOwnSolution = z.infer<typeof methodologistOwnSolutionSchema>;

const perCriterionReviewSchema = z
  .object({
    code: nonEmpty.max(40),
    verdict: z.enum(["pass", "fail", "uncertain"]),
    reason: nonEmpty.max(2000),
  })
  .strict();

const answerCheckSchema = z
  .object({
    verdict: z.enum(["accept", "accept_alternative", "reject_answer"]),
    reason: nonEmpty.max(2000),
  })
  .strict();

export const methodologistReviewSchema = z
  .object({
    schemaVersion: z.literal(LEARNING_REVIEW_SCHEMA_VERSION),
    synthetic: z.boolean(),
    reviewId: nonEmpty.max(200),
    independent: z.literal(true),
    separateSession: z.literal(true),
    authorSelfAssessmentVisible: z.literal(false),
    received: z
      .object({
        objectiveId: nonEmpty.max(200),
        competencyId: nonEmpty.max(200),
        descriptorPart: nonEmpty.max(200),
        sourceEvidence: nonEmpty.max(4000),
        conditionPublic: nonEmpty.max(8000),
        criteria: z.array(nonEmpty.max(40)).min(1),
      })
      .strict(),
    ownSolutionBeforeCompare: nonEmpty.max(8000),
    perCriterion: z.array(perCriterionReviewSchema).min(1).max(30),
    answerChecks: z
      .object({
        correct: answerCheckSchema,
        alternative: answerCheckSchema,
        wrong: answerCheckSchema,
      })
      .strict(),
    verdict: z.enum(METHODOLOGIST_VERDICTS),
    blockingReasons: z.array(blockerSchema),
    requiredChanges: z.array(nonEmpty.max(2000)),
    disputedInterpretation: nonEmpty.max(4000).nullable(),
  })
  .strict();

export type MethodologistReview = z.infer<typeof methodologistReviewSchema>;

export const orchestrationSettingsSchema = z
  .object({
    scheduleEnabled: z.boolean().default(DEFAULT_ORCHESTRATION_SETTINGS.scheduleEnabled),
    timezone: z
      .string()
      .trim()
      .min(1)
      .max(80)
      .refine((value) => {
        try {
          new Intl.DateTimeFormat("en-US", { timeZone: value }).format(new Date());
          return true;
        } catch {
          return false;
        }
      }, "Неизвестный часовой пояс")
      .default(DEFAULT_ORCHESTRATION_SETTINGS.timezone),
    scheduleFrequencyMinutes: z.number().int().min(5).max(60 * 24 * 30).nullable().default(null),
    maxRevisionsPerTask: z
      .number()
      .int()
      .min(0)
      .max(10)
      .default(DEFAULT_ORCHESTRATION_SETTINGS.maxRevisionsPerTask),
    maxRetryAttempts: z
      .number()
      .int()
      .min(0)
      .max(5)
      .default(DEFAULT_ORCHESTRATION_SETTINGS.maxRetryAttempts),
    timeoutMs: z
      .number()
      .int()
      .min(1000)
      .max(600_000)
      .default(DEFAULT_ORCHESTRATION_SETTINGS.timeoutMs),
    parallelism: z
      .number()
      .int()
      .min(1)
      .max(8)
      .default(DEFAULT_ORCHESTRATION_SETTINGS.parallelism),
    batchSize: z
      .number()
      .int()
      .min(1)
      .max(50)
      .default(DEFAULT_ORCHESTRATION_SETTINGS.batchSize),
    maxCallsPerRun: z
      .number()
      .int()
      .min(1)
      .max(100)
      .default(DEFAULT_ORCHESTRATION_SETTINGS.maxCallsPerRun),
    limitRunAmount: z.number().nonnegative().nullable().default(null),
    limitDayAmount: z.number().nonnegative().nullable().default(null),
    limitMonthAmount: z.number().nonnegative().nullable().default(null),
    currency: z.string().trim().length(3).nullable().default(null),
    tariffVersion: nonEmpty.nullable().default(null),
    liveCallsEnabled: z.boolean().default(false),
    publicAutopublishEnabled: z.boolean().default(false),
  })
  .strict();

export type OrchestrationSettings = z.infer<typeof orchestrationSettingsSchema>;

export const agentConfigSchema = z
  .object({
    agent: z.enum(["generator", "methodologist"]),
    name: nonEmpty.max(100),
    model: nonEmpty.max(120).nullable(),
    promptVersion: nonEmpty.max(200),
    enabled: z.boolean(),
    order: z.number().int().min(1).max(10),
    dependsOn: z.array(z.enum(["generator", "methodologist"])).max(2),
  })
  .strict();

export type AgentConfig = z.infer<typeof agentConfigSchema>;

export function validateAgentOrder(configs: AgentConfig[]): string[] {
  const issues: string[] = [];
  const byAgent = new Map(configs.map((config) => [config.agent, config]));
  const generator = byAgent.get("generator");
  const methodologist = byAgent.get("methodologist");
  if (!generator || !methodologist) {
    issues.push("Нужны оба агента: генератор и методолог");
    return issues;
  }
  if (methodologist.order <= generator.order) {
    issues.push("Методолог идёт после генератора");
  }
  if (!methodologist.dependsOn.includes("generator")) {
    issues.push("Методолог зависит от генератора");
  }
  if (generator.dependsOn.includes("methodologist")) {
    issues.push("Генератор не может зависеть от методолога");
  }
  return issues;
}
