import { validateLearningTask, type TaskValidationResult } from "./validation.ts";
import type { LearningTaskDefinition, PublicLearningTask } from "./types.ts";

function cloneJson<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

/**
 * Превращает проверенное задание в публичное представление.
 * Эталон и служебные поля не копируются в публичную структуру.
 */
export function toPublicLearningTask(task: LearningTaskDefinition): PublicLearningTask {
  const common = {
    taskId: task.taskId,
    taskVersion: task.taskVersion,
    registryVersion: task.registryVersion,
    componentVersion: task.componentVersion,
    responseVersion: task.responseVersion,
    context: cloneJson(task.context),
    conditionPublic: task.conditionPublic,
    materials: cloneJson(task.materials),
    hints: cloneJson(task.hints),
    feedback: task.feedback,
    criteria: cloneJson(task.criteria),
    safety: task.safety,
    accessibility: task.accessibility,
  };
  if (task.format === "quiz") {
    return { ...common, format: "quiz", componentId: "learning-quiz", params: cloneJson(task.params) };
  }
  if (task.format === "comparison") {
    return {
      ...common,
      format: "comparison",
      componentId: "learning-comparison",
      params: cloneJson(task.params),
    };
  }
  if (task.format === "error_finding") {
    return {
      ...common,
      format: "error_finding",
      componentId: "learning-error-finding",
      params: cloneJson(task.params),
    };
  }
  if (task.format === "sequence") {
    return {
      ...common,
      format: "sequence",
      componentId: "learning-sequence",
      params: cloneJson(task.params),
    };
  }
  return {
    ...common,
    format: "open_solution",
    componentId: "learning-open-solution",
    params: cloneJson(task.params),
  };
}

export function preparePublicTask(
  raw: unknown,
  options: { registryVersion?: string } = {},
): TaskValidationResult & { publicTask: PublicLearningTask | null } {
  const result = validateLearningTask(raw, options);
  if (!result.ok || !result.task) {
    return { ...result, publicTask: null };
  }
  return { ...result, publicTask: toPublicLearningTask(result.task) };
}

export function serializePublicTask(task: PublicLearningTask): string {
  return JSON.stringify(task);
}

export function hintForLevel(task: Pick<PublicLearningTask, "hints">, level: number): string | null {
  if (!Number.isInteger(level) || level < 1 || level > task.hints.length) return null;
  return task.hints[level - 1] ?? null;
}
