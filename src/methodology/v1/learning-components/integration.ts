import type { GeneratorOutput } from "../learning-automation/schemas.ts";
import type { BlockingReasonCode } from "../learning-automation/constants.ts";
import { COMPONENT_REGISTRY_VERSION, LEARNING_COMPONENT_IDS } from "./constants.ts";
import { getComponentEntry } from "./registry.ts";
import type { LearningTaskDefinition } from "./types.ts";
import { validateLearningTask, type TaskValidationResult } from "./validation.ts";

/**
 * Интеграция с контрактом DS-09.4. Политика безопасности не меняется:
 * эталон по-прежнему хранится отдельно строкой JSON в answerKey.value,
 * а параметры и версии компонента проверяются реестром DS-09.5.
 */

export function isRegistryLearningComponentId(componentId: string | null | undefined): boolean {
  return Boolean(componentId && (LEARNING_COMPONENT_IDS as readonly string[]).includes(componentId));
}

export function answerKeyJsonForGenerator(answerKey: unknown): string {
  return JSON.stringify(answerKey);
}

export function componentRequestForLearningTask(task: LearningTaskDefinition) {
  return {
    componentId: task.componentId,
    componentVersion: task.componentVersion,
    neededInteraction: getComponentEntry(task.componentId)?.description ?? "Учебный компонент",
    expectedCoverage: `Формат ${task.format}, версия ${task.componentVersion}`,
  };
}

export function learningTaskFromGeneratorOutput(params: {
  output: GeneratorOutput;
  professionId?: string;
  professionLabel?: string;
  roleContext?: string;
}): { ok: true; rawTask: Record<string, unknown> } | { ok: false; issues: string[] } {
  const { output } = params;
  const request = output.task.componentRequest;
  const entry = request.componentId ? getComponentEntry(request.componentId) : null;
  if (!entry) {
    return { ok: false, issues: [`Неизвестный компонент: ${String(request.componentId)}`] };
  }
  let parsedAnswerKey: unknown;
  try {
    parsedAnswerKey = JSON.parse(output.task.answerKey.value);
  } catch {
    return { ok: false, issues: ["Эталон должен быть JSON-объектом по схеме реестра"] };
  }
  const professionId =
    params.professionId ??
    output.objective.professionVariants[0]?.professionId ??
    "unknown-profession";
  const variant =
    output.objective.professionVariants.find((item) => item.professionId === professionId) ??
    output.objective.professionVariants[0];
  const rawTask: Record<string, unknown> = {
    taskId: output.task.taskId,
    taskVersion: output.task.version,
    registryVersion: COMPONENT_REGISTRY_VERSION,
    componentId: request.componentId,
    componentVersion: request.componentVersion ?? 0,
    responseVersion: entry.responseVersion,
    format: entry.format,
    context: {
      professionId,
      professionLabel: params.professionLabel ?? professionId,
      contextId: output.task.contextId,
      roleContext: params.roleContext ?? variant?.roleContext ?? output.objective.observableAction,
    },
    conditionPublic: output.task.conditionPublic,
    materials: output.task.materials,
    hints: [
      output.task.hints.H1,
      output.task.hints.H2,
      output.task.hints.H3,
      output.task.hints.H4,
    ],
    feedback: output.task.feedback,
    criteria: output.task.criteria.map((criterion) => ({
      code: criterion.code,
      statement: criterion.statement,
      checkModes: criterion.checkModes,
      ...(criterion.autoCheck ? { autoCheck: criterion.autoCheck } : {}),
    })),
    params: output.task.params,
    answerKey: parsedAnswerKey,
    safety: output.task.safety,
    accessibility: output.task.accessibility,
  };
  return { ok: true, rawTask };
}

export function mapComponentCodesToBlockingReason(
  codes: TaskValidationResult["codes"],
): BlockingReasonCode[] {
  const reasons = new Set<BlockingReasonCode>();
  for (const code of codes) {
    if (code === "UNSAFE_CONTENT") reasons.add("SAFETY_FAIL");
    else if (code === "ANSWER_KEY_LEAK") reasons.add("LEAK_ANSWER");
    else reasons.add("SCHEMA_INVALID");
  }
  return [...reasons];
}

export function validateGeneratorTaskRegistry(params: {
  output: GeneratorOutput;
  professionId?: string;
  professionLabel?: string;
  roleContext?: string;
}): {
  valid: boolean;
  issues: string[];
  blockingReasons: BlockingReasonCode[];
  validation: TaskValidationResult | null;
} {
  const extracted = learningTaskFromGeneratorOutput(params);
  if (!extracted.ok) {
    return {
      valid: false,
      issues: extracted.issues,
      blockingReasons: ["SCHEMA_INVALID"],
      validation: null,
    };
  }
  const validation = validateLearningTask(extracted.rawTask);
  return {
    valid: validation.ok,
    issues: validation.issues,
    blockingReasons: validation.ok ? [] : mapComponentCodesToBlockingReason(validation.codes),
    validation,
  };
}
