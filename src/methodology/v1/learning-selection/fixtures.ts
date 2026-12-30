import {
  METHODOLOGIST_VERDICTS,
  type MethodologistVerdict,
} from "../learning-automation/constants.ts";
import {
  objectiveOutputSchema,
  type ObjectiveOutput,
  type ProfessionVariant,
} from "../learning-automation/schemas.ts";
import {
  COMPONENT_REGISTRY_VERSION,
  LEARNING_COMPONENT_FORMATS,
  type LearningComponentFormat,
} from "../learning-components/constants.ts";
import {
  createAttemptRecord,
  retryAttempt,
  submitAttempt,
} from "../learning-components/attempts.ts";
import {
  SYNTHETIC_COMPONENT_TASKS,
  syntheticAlternativeEnvelope,
  syntheticCorrectEnvelope,
  syntheticInvalidEnvelope,
  syntheticTaskFor,
  syntheticWrongEnvelope,
} from "../learning-components/fixtures.ts";
import type {
  LearningAttemptRecord,
  LearningTaskDefinition,
} from "../learning-components/types.ts";
import { validateLearningTask } from "../learning-components/validation.ts";
import {
  DEFAULT_RETENTION_HYPOTHESIS,
  SELECTION_INPUT_SCHEMA_VERSION,
} from "./constants.ts";
import { parseSelectionInput, type SelectionInput, type SelectionReview } from "./schemas.ts";

export const SYNTHETIC_SELECTION_PROFESSIONS = ["it.uxui", "it.graphic"] as const;
export type SyntheticSelectionProfession = (typeof SYNTHETIC_SELECTION_PROFESSIONS)[number];

export const SYNTHETIC_PROFESSION_CONTEXTS: Record<
  SyntheticSelectionProfession,
  { contextId: string; transferContextId: string; retentionContextId: string; label: string }
> = {
  "it.uxui": {
    contextId: "PRJ-CTX-UXUI-FORM",
    transferContextId: "PRJ-CTX-UXUI-TRANSFER",
    retentionContextId: "PRJ-CTX-UXUI-RETENTION",
    label: "UX/UI-дизайнер",
  },
  "it.graphic": {
    contextId: "PRJ-CTX-GRAPHIC-PORTFOLIO",
    transferContextId: "PRJ-CTX-GRAPHIC-TRANSFER",
    retentionContextId: "PRJ-CTX-GRAPHIC-RETENTION",
    label: "Графический дизайнер",
  },
};

export const SYNTHETIC_COMPUTED_AT = "2026-12-29T12:00:00.000Z";

function cloneJson<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

export function cloneSelectionInput(input: SelectionInput): SelectionInput {
  return cloneJson(input);
}

export function syntheticObjective(params: {
  objectiveId: string;
  professionId: SyntheticSelectionProfession;
  version?: number;
  competencyId: string;
  descriptorPart: string;
  priority?: number;
  gradeId?: string;
  gradeLevel?: number;
  contextId?: string;
  status?: ObjectiveOutput["status"];
  idStatus?: ObjectiveOutput["idStatus"];
  blockingReasons?: ObjectiveOutput["blockingReasons"];
  sourceOverrides?: Partial<ObjectiveOutput["sourceEvidence"][number]>;
  prerequisites?: ObjectiveOutput["prerequisites"];
  criteria?: ObjectiveOutput["criteria"];
  typicalErrors?: ObjectiveOutput["typicalErrors"];
}): {
  objective: ObjectiveOutput;
  gradeId: string;
  gradeLevel: number;
  priority: number;
} {
  const context = SYNTHETIC_PROFESSION_CONTEXTS[params.professionId];
  const variant: ProfessionVariant = {
    contextId: params.contextId ?? context.contextId,
    professionId: params.professionId,
    roleContext: `${context.label} проверяет учебный синтетический прототип`,
    taskConstraints: ["только синтетический пример", "без реальных данных"],
    deviceMode: "desktop; мобильный режим — явная симуляция",
    assistancePolicy: "H1–H3 допустимы; H4 переводит попытку в assisted",
  };
  const objective: ObjectiveOutput = {
    objectiveId: params.objectiveId,
    idStatus: params.idStatus ?? "project_placeholder",
    version: params.version ?? 1,
    status: params.status ?? "ready_for_review",
    competencyId: params.competencyId,
    descriptorLevel: 2,
    descriptorPart: params.descriptorPart,
    descriptorText: `Синтетический дескриптор L2: ${params.descriptorPart} (1+ пример).`,
    professionVariants: [variant],
    knowledgeIds: ["SYNTH-KNOW-01"],
    skillBindings: [
      {
        proposedId: `PRJ-SKILL-${params.professionId.replace(".", "-").toUpperCase()}-${params.descriptorPart.toUpperCase()}`,
        idStatus: "project_placeholder",
        status: "needs_new_id",
      },
    ],
    prerequisites: params.prerequisites ?? [{ id: "ui-responsive", status: "hypothesis", note: "связь не утверждена" }],
    observableAction: `Наблюдаемо выполнить учебное действие (${params.descriptorPart}) в синтетическом контексте.`,
    conditions: "Синтетический пример без реальных данных; HTML и исполняемый код запрещены.",
    result: "Наблюдаемый результат подтверждён критерием и проверен по правилам формата.",
    criteria: params.criteria ?? [
      {
        code: "C1",
        statement: "Результат соответствует синтетическому критерию",
        checkModes: ["auto", "expert"],
      },
    ],
    alternatives: ["Допустимая альтернатива: контрастный фон вместо контура."],
    typicalErrors: params.typicalErrors ?? [
      {
        error: "Спутать видимый фокус с наведением",
        why: "hover не заменяет focus",
        sourceBacked: "partial",
      },
    ],
    guessRisk: "Средний: один вопрос может угадываться, нужны практика и перенос.",
    sourceEvidence: [
      {
        sourceId: `SYNTH-SRC-${params.professionId.replace(".", "-").toUpperCase()}-${params.descriptorPart.toUpperCase()}`,
        url: "https://example.invalid/synthetic-learning-source",
        quote: "Синтетическая цитата для внутреннего тестового примера.",
        locator: "Синтетический раздел 1",
        retrievedAt: "2026-12-20",
        lastChecked: "2026-12-29",
        license: "synthetic-test-only",
        rightsState: "confirmed",
        reviewDecision: "accepted",
        supports: "yes_for_synthetic_check",
        ...params.sourceOverrides,
      },
    ],
    confidence: "medium",
    gaps: [],
    conflicts: [],
    blockingReasons: params.blockingReasons ?? [],
    review: null,
  };
  return {
    objective: objectiveOutputSchema.parse(objective) as ObjectiveOutput,
    gradeId: params.gradeId ?? "designer",
    gradeLevel: params.gradeLevel ?? 2,
    priority: params.priority ?? 50,
  };
}

export function syntheticTaskDefinition(params: {
  professionId: SyntheticSelectionProfession;
  format: LearningComponentFormat;
  taskId: string;
  taskVersion?: number;
  contextId?: string;
  roleContext?: string;
}): LearningTaskDefinition {
  const base = cloneJson(
    syntheticTaskFor(
      params.format,
      params.professionId as "it.uxui" | "it.graphic",
    ),
  );
  base.taskId = params.taskId;
  base.taskVersion = params.taskVersion ?? 1;
  base.registryVersion = COMPONENT_REGISTRY_VERSION;
  if (params.contextId) base.context.contextId = params.contextId;
  if (params.roleContext) base.context.roleContext = params.roleContext;
  const validation = validateLearningTask(base);
  if (!validation.ok || !validation.task) {
    throw new Error(
      `Синтетическое задание не прошло контракт DS-09.5: ${validation.issues.join("; ")}`,
    );
  }
  return validation.task;
}

export function syntheticTaskCandidate(params: {
  professionId: SyntheticSelectionProfession;
  format: LearningComponentFormat;
  taskId: string;
  taskVersion?: number;
  objectiveId: string;
  objectiveVersion?: number;
  variantKind: "diagnostic" | "practice" | "transfer" | "retention";
  durationMinutes: number;
  contextId?: string;
}): {
  task: LearningTaskDefinition;
  objectiveId: string;
  objectiveVersion: number;
  variantKind: "diagnostic" | "practice" | "transfer" | "retention";
  durationMinutes: number;
} {
  const context = SYNTHETIC_PROFESSION_CONTEXTS[params.professionId];
  const contextId =
    params.contextId ??
    (params.variantKind === "transfer"
      ? context.transferContextId
      : params.variantKind === "retention"
        ? context.retentionContextId
        : context.contextId);
  const task = syntheticTaskDefinition({
    professionId: params.professionId,
    format: params.format,
    taskId: params.taskId,
    taskVersion: params.taskVersion,
    contextId,
    roleContext:
      params.variantKind === "transfer"
        ? `${context.label} переносит действие в новый синтетический контекст`
        : params.variantKind === "retention"
          ? `${context.label} выполняет отложенное закрепление в синтетическом контексте`
          : undefined,
  });
  return {
    task,
    objectiveId: params.objectiveId,
    objectiveVersion: params.objectiveVersion ?? 1,
    variantKind: params.variantKind,
    durationMinutes: params.durationMinutes,
  };
}

export function syntheticReview(params: {
  targetKind: "objective" | "task";
  targetId: string;
  targetVersion?: number;
  verdict?: MethodologistVerdict;
  independent?: boolean;
  reviewedAt?: string;
  reviewId?: string;
}): SelectionReview {
  const verdict = params.verdict ?? "accept_pilot";
  if (!METHODOLOGIST_VERDICTS.includes(verdict)) {
    throw new Error(`Неизвестный вердикт методолога: ${verdict}`);
  }
  const targetVersion = params.targetVersion ?? 1;
  return {
    reviewId:
      params.reviewId ??
      `SYNTH-REVIEW-${params.targetKind.toUpperCase()}-${params.targetId}-V${targetVersion}`,
    targetKind: params.targetKind,
    targetId: params.targetId,
    targetVersion,
    verdict,
    independent: params.independent ?? true,
    reviewedAt: params.reviewedAt ?? "2026-12-20T00:00:00.000Z",
  };
}

function primaryObjective(professionId: SyntheticSelectionProfession) {
  if (professionId === "it.uxui") {
    return {
      objective: syntheticObjective({
        objectiveId: "SYNTH-OBJ-UXUI-FOCUS",
        professionId,
        competencyId: "ui-accessibility",
        descriptorPart: "focus",
        priority: 70,
      }),
      base: {
        diagnostic: { format: "quiz" as const, id: "SYNTH-QUIZ-UXUI-DIAG", minutes: 5 },
        practice: { format: "quiz" as const, id: "SYNTH-QUIZ-UXUI-PRAC", minutes: 8 },
        practice2: { format: "comparison" as const, id: "SYNTH-COMPARISON-UXUI-PRAC", minutes: 10 },
        transfer: { format: "error_finding" as const, id: "SYNTH-ERROR-UXUI-TRANSFER", minutes: 12 },
        retention: { format: "sequence" as const, id: "SYNTH-SEQUENCE-UXUI-RETENTION", minutes: 10 },
      },
    };
  }
  return {
    objective: syntheticObjective({
      objectiveId: "SYNTH-OBJ-GRAPHIC-CONTRAST",
      professionId,
      competencyId: "ui-accessibility",
      descriptorPart: "contrast",
      priority: 70,
    }),
    base: {
      diagnostic: { format: "quiz" as const, id: "SYNTH-QUIZ-GRAPHIC-DIAG", minutes: 5 },
      practice: { format: "quiz" as const, id: "SYNTH-QUIZ-GRAPHIC-PRAC", minutes: 8 },
      practice2: { format: "comparison" as const, id: "SYNTH-COMPARISON-GRAPHIC-PRAC", minutes: 10 },
      transfer: { format: "error_finding" as const, id: "SYNTH-ERROR-GRAPHIC-TRANSFER", minutes: 12 },
      retention: { format: "sequence" as const, id: "SYNTH-SEQUENCE-GRAPHIC-RETENTION", minutes: 10 },
    },
  };
}

function secondaryObjective(professionId: SyntheticSelectionProfession) {
  if (professionId === "it.uxui") {
    return {
      objective: syntheticObjective({
        objectiveId: "SYNTH-OBJ-UXUI-COLOR",
        professionId,
        competencyId: "ui-color",
        descriptorPart: "contrast",
        priority: 50,
      }),
      base: {
        diagnostic: { format: "comparison" as const, id: "SYNTH-COMPARISON-UXUI-COLOR-DIAG", minutes: 6 },
        practice: { format: "comparison" as const, id: "SYNTH-COMPARISON-UXUI-COLOR-PRAC", minutes: 9 },
        transfer: { format: "sequence" as const, id: "SYNTH-SEQUENCE-UXUI-COLOR-TRANSFER", minutes: 11 },
        retention: { format: "error_finding" as const, id: "SYNTH-ERROR-UXUI-COLOR-RETENTION", minutes: 9 },
      },
    };
  }
  return {
    objective: syntheticObjective({
      objectiveId: "SYNTH-OBJ-GRAPHIC-COLOR",
      professionId,
      competencyId: "ui-color",
      descriptorPart: "palette",
      priority: 50,
    }),
    base: {
      diagnostic: { format: "comparison" as const, id: "SYNTH-COMPARISON-GRAPHIC-COLOR-DIAG", minutes: 6 },
      practice: { format: "comparison" as const, id: "SYNTH-COMPARISON-GRAPHIC-COLOR-PRAC", minutes: 9 },
      transfer: { format: "sequence" as const, id: "SYNTH-SEQUENCE-GRAPHIC-COLOR-TRANSFER", minutes: 11 },
      retention: { format: "error_finding" as const, id: "SYNTH-ERROR-GRAPHIC-COLOR-RETENTION", minutes: 9 },
    },
  };
}

function buildTasksAndReviews(params: {
  professionId: SyntheticSelectionProfession;
  objectiveId: string;
  objectiveVersion: number;
  base: {
    diagnostic: { format: LearningComponentFormat; id: string; minutes: number };
    practice: { format: LearningComponentFormat; id: string; minutes: number };
    practice2?: { format: LearningComponentFormat; id: string; minutes: number };
    transfer: { format: LearningComponentFormat; id: string; minutes: number };
    retention: { format: LearningComponentFormat; id: string; minutes: number };
  };
}) {
  const tasks = [
    syntheticTaskCandidate({
      professionId: params.professionId,
      format: params.base.diagnostic.format,
      taskId: params.base.diagnostic.id,
      objectiveId: params.objectiveId,
      objectiveVersion: params.objectiveVersion,
      variantKind: "diagnostic",
      durationMinutes: params.base.diagnostic.minutes,
    }),
    syntheticTaskCandidate({
      professionId: params.professionId,
      format: params.base.practice.format,
      taskId: params.base.practice.id,
      objectiveId: params.objectiveId,
      objectiveVersion: params.objectiveVersion,
      variantKind: "practice",
      durationMinutes: params.base.practice.minutes,
    }),
    ...(params.base.practice2
      ? [
          syntheticTaskCandidate({
            professionId: params.professionId,
            format: params.base.practice2.format,
            taskId: params.base.practice2.id,
            objectiveId: params.objectiveId,
            objectiveVersion: params.objectiveVersion,
            variantKind: "practice",
            durationMinutes: params.base.practice2.minutes,
          }),
        ]
      : []),
    syntheticTaskCandidate({
      professionId: params.professionId,
      format: params.base.transfer.format,
      taskId: params.base.transfer.id,
      objectiveId: params.objectiveId,
      objectiveVersion: params.objectiveVersion,
      variantKind: "transfer",
      durationMinutes: params.base.transfer.minutes,
    }),
    syntheticTaskCandidate({
      professionId: params.professionId,
      format: params.base.retention.format,
      taskId: params.base.retention.id,
      objectiveId: params.objectiveId,
      objectiveVersion: params.objectiveVersion,
      variantKind: "retention",
      durationMinutes: params.base.retention.minutes,
    }),
  ];
  const reviews = [
    syntheticReview({
      targetKind: "objective",
      targetId: params.objectiveId,
      targetVersion: params.objectiveVersion,
    }),
    ...tasks.map((task) =>
      syntheticReview({
        targetKind: "task",
        targetId: task.task.taskId,
        targetVersion: task.task.taskVersion,
      }),
    ),
  ];
  return { tasks, reviews };
}

export function syntheticSelectionInput(
  professionId: SyntheticSelectionProfession = "it.uxui",
  options: {
    computedAt?: string;
    availableTimeMinutes?: number;
    includeSecondary?: boolean;
    objectivePriority?: number;
  } = {},
): SelectionInput {
  const primary = primaryObjective(professionId);
  const objectiveVersion = primary.objective.objective.version;
  const primaryBuilt = buildTasksAndReviews({
    professionId,
    objectiveId: primary.objective.objective.objectiveId,
    objectiveVersion,
    base: primary.base,
  });

  const objectives = [
    {
      ...primary.objective,
      priority: options.objectivePriority ?? primary.objective.priority,
    },
  ];
  const tasks = [...primaryBuilt.tasks];
  const reviews = [...primaryBuilt.reviews];
  if (options.includeSecondary !== false) {
    const secondary = secondaryObjective(professionId);
    const secondaryBuilt = buildTasksAndReviews({
      professionId,
      objectiveId: secondary.objective.objective.objectiveId,
      objectiveVersion: secondary.objective.objective.version,
      base: secondary.base,
    });
    objectives.push(secondary.objective);
    tasks.push(...secondaryBuilt.tasks);
    reviews.push(...secondaryBuilt.reviews);
  }
  const raw = {
    schemaVersion: SELECTION_INPUT_SCHEMA_VERSION,
    synthetic: true,
    computedAt: options.computedAt ?? SYNTHETIC_COMPUTED_AT,
    professionId,
    targetGrade: { gradeId: "designer", level: 2 },
    availableTimeMinutes: options.availableTimeMinutes ?? 30,
    objectives,
    tasks,
    prerequisites: [],
    gaps: [],
    attempts: [],
    errors: [],
    hints: [],
    skips: [],
    reviews,
    selfAssessment: {
      value: 4,
      scale: "1-5",
      updatedAt: "2026-12-20T00:00:00.000Z",
    },
    currentGrade: { gradeId: "junior", level: 1 },
    intervalPolicy: {
      hypothesisId: DEFAULT_RETENTION_HYPOTHESIS.hypothesisId,
      windowsDays: [...DEFAULT_RETENTION_HYPOTHESIS.windowsDays],
      status: "hypothesis" as const,
      source: DEFAULT_RETENTION_HYPOTHESIS.source,
    },
  };
  const parsed = parseSelectionInput(raw);
  if (!parsed.ok) {
    throw new Error(`Синтетический вход DS-09.6 невалиден: ${parsed.issues.join("; ")}`);
  }
  return parsed.input;
}

export function syntheticAttempt(params: {
  task: LearningTaskDefinition;
  kind: "correct" | "wrong" | "alternative" | "invalid" | "draft";
  at: string;
  hintsUsed?: number;
  attemptNumber?: number;
  attemptId?: string;
}): LearningAttemptRecord {
  const now = new Date(params.at);
  const attemptNumber = params.attemptNumber ?? 1;
  const hintsUsed = params.hintsUsed ?? 0;
  const base = createAttemptRecord({
    task: params.task,
    attemptNumber,
    hintsUsed: 0,
    now,
    attemptId: params.attemptId,
  });
  if (params.kind === "draft") return base;
  const envelope =
    params.kind === "correct"
      ? syntheticCorrectEnvelope(params.task, hintsUsed)
      : params.kind === "wrong"
        ? syntheticWrongEnvelope(params.task, hintsUsed)
        : params.kind === "alternative"
          ? syntheticAlternativeEnvelope(params.task, hintsUsed) ??
            syntheticCorrectEnvelope(params.task, hintsUsed)
          : syntheticInvalidEnvelope(params.task, hintsUsed);
  const submitted = submitAttempt({
    task: params.task,
    attempt: base,
    rawResponse: envelope,
    now,
  }).attempt;
  // Проекция для модуля выбора не содержит ответа и эталонных данных.
  return { ...submitted, response: null };
}

export function syntheticRetryAttempt(params: {
  task: LearningTaskDefinition;
  previous: LearningAttemptRecord;
  kind: "correct" | "wrong" | "alternative" | "invalid";
  at: string;
  hintsUsed?: number;
  attemptId?: string;
}): LearningAttemptRecord {
  const previousAttempt = params.previous;
  const retried = retryAttempt({
    task: params.task,
    previous: previousAttempt,
    now: new Date(params.at),
    attemptId: params.attemptId,
  });
  const hintsUsed = params.hintsUsed ?? 0;
  const envelope =
    params.kind === "correct"
      ? syntheticCorrectEnvelope(params.task, hintsUsed)
      : params.kind === "wrong"
        ? syntheticWrongEnvelope(params.task, hintsUsed)
        : params.kind === "alternative"
          ? syntheticAlternativeEnvelope(params.task, hintsUsed) ??
            syntheticCorrectEnvelope(params.task, hintsUsed)
          : syntheticInvalidEnvelope(params.task, hintsUsed);
  const submitted = submitAttempt({
    task: params.task,
    attempt: retried,
    rawResponse: envelope,
    now: new Date(params.at),
  }).attempt;
  return { ...submitted, response: null };
}

export function syntheticOpenTaskCandidate(params: {
  professionId: SyntheticSelectionProfession;
  objectiveId: string;
  objectiveVersion?: number;
  taskId?: string;
  durationMinutes?: number;
}) {
  return syntheticTaskCandidate({
    professionId: params.professionId,
    format: "open_solution",
    taskId: params.taskId ?? `SYNTH-OPEN-${params.professionId.replace(".", "-").toUpperCase()}-PRAC`,
    objectiveId: params.objectiveId,
    objectiveVersion: params.objectiveVersion ?? 1,
    variantKind: "practice",
    durationMinutes: params.durationMinutes ?? 15,
  });
}

export function syntheticBaseTask(professionId: SyntheticSelectionProfession, format: LearningComponentFormat): LearningTaskDefinition {
  return cloneJson(
    syntheticTaskFor(format, professionId as "it.uxui" | "it.graphic"),
  );
}

export function syntheticTaskOf(
  input: SelectionInput,
  taskId: string,
  taskVersion = 1,
): LearningTaskDefinition {
  const candidate = input.tasks.find((item) => {
    if (!item.task || typeof item.task !== "object" || Array.isArray(item.task)) return false;
    const record = item.task as Record<string, unknown>;
    return record.taskId === taskId && record.taskVersion === taskVersion;
  });
  if (!candidate) {
    throw new Error(`В синтетическом входе нет задания ${taskId}@v${taskVersion}`);
  }
  const validation = validateLearningTask(candidate.task);
  if (!validation.ok || !validation.task) {
    throw new Error(`Задание ${taskId}@v${taskVersion} невалидно: ${validation.issues.join("; ")}`);
  }
  return validation.task;
}

export const SYNTHETIC_SELECTION_FORMATS = [...LEARNING_COMPONENT_FORMATS] as const;
export const SYNTHETIC_COMPONENT_TASK_COUNT = SYNTHETIC_COMPONENT_TASKS.length;
