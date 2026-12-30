import type { TaskVariantKind } from "../learning-selection/constants.ts";
import type {
  AchievementId,
} from "./constants.ts";
import type { AttemptClassification, AttemptSupportLevel } from "./constants.ts";

export type ClassificationAttemptStatus =
  | "draft"
  | "failed"
  | "passed"
  | "pending_review"
  | "pending_expert"
  | "invalid_response";

export interface AttemptClassificationInput {
  status: ClassificationAttemptStatus;
  supportLevel: AttemptSupportLevel;
  hintsUsed: number;
  variantKind: TaskVariantKind;
  contextId: string;
  baseContextId: string;
}

export interface AttemptClassificationResult {
  classification: AttemptClassification;
  successConfirmed: boolean;
  meaningfulConfirmed: boolean;
  errorEligible: boolean;
  transferContextValid: boolean;
  reasonCodes: string[];
}

/**
 * Единая детерминированная классификация попытки для сценариев и аналитики.
 * Приоритет: черновик → невалидный ответ → ожидание эксперта → помощь →
 * ошибка → самостоятельное решение → перенос в новый контекст.
 */
export function classifyAttempt(input: AttemptClassificationInput): AttemptClassificationResult {
  const transferContextValid =
    input.variantKind === "transfer" && input.contextId !== input.baseContextId;

  if (input.status === "draft") {
    return {
      classification: "draft",
      successConfirmed: false,
      meaningfulConfirmed: false,
      errorEligible: false,
      transferContextValid,
      reasonCodes: [],
    };
  }
  if (input.status === "invalid_response") {
    return {
      classification: "invalid_response",
      successConfirmed: false,
      meaningfulConfirmed: false,
      errorEligible: false,
      transferContextValid,
      reasonCodes: [],
    };
  }
  if (input.status === "pending_expert" || input.status === "pending_review") {
    return {
      classification: "awaiting_expert",
      successConfirmed: false,
      meaningfulConfirmed: false,
      errorEligible: false,
      transferContextValid,
      reasonCodes: ["AWAITING_EXPERT_NOT_SUCCESS"],
    };
  }
  if (input.supportLevel !== "independent" || input.hintsUsed > 0) {
    return {
      classification: "assisted",
      successConfirmed: false,
      meaningfulConfirmed: false,
      errorEligible: false,
      transferContextValid,
      reasonCodes: ["HELP_ATTEMPT_NOT_SUCCESS"],
    };
  }
  if (input.status === "failed") {
    return {
      classification: "failed",
      successConfirmed: false,
      meaningfulConfirmed: false,
      errorEligible: true,
      transferContextValid,
      reasonCodes: [],
    };
  }
  // status === "passed" и независимая поддержка без подсказок.
  if (input.variantKind === "transfer") {
    if (transferContextValid) {
      return {
        classification: "transfer",
        successConfirmed: true,
        meaningfulConfirmed: true,
        errorEligible: false,
        transferContextValid: true,
        reasonCodes: ["TRANSFER_CONFIRMED"],
      };
    }
    return {
      classification: "independent",
      successConfirmed: true,
      meaningfulConfirmed: true,
      errorEligible: false,
      transferContextValid: false,
      reasonCodes: ["TRANSFER_CONTEXT_NOT_NEW"],
    };
  }
  return {
    classification: "independent",
    successConfirmed: true,
    meaningfulConfirmed: true,
    errorEligible: false,
    transferContextValid,
    reasonCodes: ["INDEPENDENT_CONFIRMED"],
  };
}

export interface RepeatedErrorGroup {
  objectiveId: string;
  code: string;
  attemptIds: string[];
}

/** Повторная ошибка: один код минимум в двух разных самостоятельных неудачных попытках. */
export function findRepeatedErrorGroups(
  attempts: Array<{
    attemptId: string;
    objectiveId: string;
    errorCodes: string[];
    errorEligible: boolean;
    occurredAtMs: number;
  }>,
): RepeatedErrorGroup[] {
  const byObjectiveCode = new Map<
    string,
    { objectiveId: string; code: string; attempts: Array<{ attemptId: string; at: number }> }
  >();
  for (const attempt of attempts) {
    if (!attempt.errorEligible) continue;
    for (const code of [...new Set(attempt.errorCodes)].sort()) {
      const key = `${attempt.objectiveId}|${code}`;
      const group = byObjectiveCode.get(key) ?? {
        objectiveId: attempt.objectiveId,
        code,
        attempts: [],
      };
      group.attempts.push({ attemptId: attempt.attemptId, at: attempt.occurredAtMs });
      byObjectiveCode.set(key, group);
    }
  }
  const repeated: RepeatedErrorGroup[] = [];
  for (const group of byObjectiveCode.values()) {
    const distinct = new Map<string, number>();
    for (const item of group.attempts) {
      if (!distinct.has(item.attemptId)) distinct.set(item.attemptId, item.at);
    }
    if (distinct.size >= 2) {
      repeated.push({
        objectiveId: group.objectiveId,
        code: group.code,
        attemptIds: [...distinct.keys()].sort(),
      });
    }
  }
  repeated.sort((left, right) => {
    if (left.objectiveId !== right.objectiveId) return left.objectiveId < right.objectiveId ? -1 : 1;
    if (left.code !== right.code) return left.code < right.code ? -1 : 1;
    return 0;
  });
  return repeated;
}

export const ACHIEVEMENT_ORDER: AchievementId[] = [
  "first_independent_solution",
  "first_transfer",
  "error_recovery",
  "weekly_goal_completed",
];
