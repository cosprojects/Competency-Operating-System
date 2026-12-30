import {
  ATTEMPT_RESULT_VERSION,
  type LearningComponentFormat,
} from "./constants.ts";
import { getComponentEntryForFormat } from "./registry.ts";
import {
  validateLearningResponse,
} from "./validation.ts";
import type {
  AttemptEvaluation,
  CriterionVerdict,
  LearningAttemptRecord,
  LearningTaskDefinition,
  ReviewRouting,
  SupportLevel,
  TypedLearningResponseEnvelope,
} from "./types.ts";

function sameSet(left: string[], right: string[]): boolean {
  if (left.length !== right.length) return false;
  const set = new Set(left);
  return right.every((item) => set.has(item));
}

function sameOrder(left: string[], right: string[]): boolean {
  if (left.length !== right.length) return false;
  return left.every((item, index) => item === right[index]);
}

function runAutoCheck(
  kind: string,
  task: LearningTaskDefinition,
  envelope: TypedLearningResponseEnvelope,
): boolean {
  if (kind === "selection_matches_key") {
    if (task.format === "quiz" && envelope.format === "quiz") {
      return sameSet(envelope.response.selectedOptionIds, task.answerKey.correctOptionIds);
    }
    if (task.format === "comparison" && envelope.format === "comparison") {
      return task.answerKey.acceptedOptionIds.includes(envelope.response.selectedOptionId);
    }
    if (task.format === "error_finding" && envelope.format === "error_finding") {
      return (
        sameSet(envelope.response.errorItemIds, task.answerKey.correctErrorItemIds) &&
        envelope.response.fixId === task.answerKey.correctFixId
      );
    }
    return false;
  }
  if (kind === "error_items_match") {
    if (task.format !== "error_finding" || envelope.format !== "error_finding") return false;
    return sameSet(envelope.response.errorItemIds, task.answerKey.correctErrorItemIds);
  }
  if (kind === "fix_matches") {
    if (task.format !== "error_finding" || envelope.format !== "error_finding") return false;
    return envelope.response.fixId === task.answerKey.correctFixId;
  }
  if (kind === "order_matches_key") {
    if (task.format !== "sequence" || envelope.format !== "sequence") return false;
    if (sameOrder(envelope.response.orderedIds, task.answerKey.correctOrder)) return true;
    return (task.answerKey.acceptedOrders ?? []).some((order) =>
      sameOrder(envelope.response.orderedIds, order),
    );
  }
  if (kind === "response_within_limits") {
    if (task.format !== "open_solution" || envelope.format !== "open_solution") return false;
    const length = envelope.response.text.trim().length;
    return length >= task.params.minLength && length <= task.params.maxLength;
  }
  return false;
}

function supportLevelForHints(hintsUsed: number): SupportLevel {
  if (hintsUsed >= 4) return "assisted";
  if (hintsUsed > 0) return "with_hint";
  return "independent";
}

function manualReason(checkModes: Array<"auto" | "human" | "expert">): string {
  if (checkModes.includes("expert") && checkModes.includes("human")) {
    return "Проверяет человек или эксперт.";
  }
  if (checkModes.includes("expert")) return "Проверяет эксперт.";
  return "Проверяет человек.";
}

function manualReviewer(checks: CriterionVerdict[]): "human" | "expert" {
  const manual = checks.filter((check) => check.verdict === "not_auto");
  return manual.some((check) => check.checkModes.includes("expert")) ? "expert" : "human";
}

function readHintsUsed(raw: unknown): number {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return 0;
  const value = (raw as Record<string, unknown>).hintsUsed;
  if (typeof value !== "number" || !Number.isInteger(value)) return 0;
  if (value < 0 || value > 4) return 0;
  return value;
}

export function evaluateAttempt(params: {
  task: LearningTaskDefinition;
  rawResponse: unknown;
  attemptNumber?: number;
}): AttemptEvaluation {
  const { task, rawResponse } = params;
  const attemptNumber = params.attemptNumber ?? 1;
  const entry = getComponentEntryForFormat(task.format);
  const hintsUsed = readHintsUsed(rawResponse);
  const supportLevel = supportLevelForHints(hintsUsed);
  const base = {
    resultVersion: ATTEMPT_RESULT_VERSION as typeof ATTEMPT_RESULT_VERSION,
    taskId: task.taskId,
    taskVersion: task.taskVersion,
    taskFormat: task.format as LearningComponentFormat,
    componentId: task.componentId,
    componentVersion: task.componentVersion,
    paramsVersion: task.params.paramsVersion,
    responseVersion: task.responseVersion,
    attemptNumber,
    hintsUsed,
    supportLevel,
    checkPolicy: entry.checkPolicy,
    retryAllowed: true as const,
  };

  const validation = validateLearningResponse({ task, raw: rawResponse });
  if (!validation.ok || !validation.envelope) {
    return {
      ...base,
      status: "invalid_response",
      checks: [],
      manualCriteria: [],
      feedbackTitle: "Ответ не отправлен",
      feedbackText: validation.issues.join(" ") || "Проверь ответ и отправь снова.",
      issues: validation.issues,
    };
  }
  const envelope = validation.envelope;

  const checks: CriterionVerdict[] = [];
  const manualCriteria: string[] = [];
  for (const criterion of task.criteria) {
    const canAutoCheck = criterion.checkModes.includes("auto") && Boolean(criterion.autoCheck);
    if (canAutoCheck && criterion.autoCheck) {
      const passed = runAutoCheck(criterion.autoCheck, task, envelope);
      checks.push({
        code: criterion.code,
        statement: criterion.statement,
        checkModes: [...criterion.checkModes],
        verdict: passed ? "pass" : "fail",
        reason: passed ? "Критерий пройден." : "Ответ не проходит критерий.",
      });
      if (task.format === "open_solution") manualCriteria.push(criterion.code);
      continue;
    }
    checks.push({
      code: criterion.code,
      statement: criterion.statement,
      checkModes: [...criterion.checkModes],
      verdict: "not_auto",
      reason: manualReason(criterion.checkModes),
    });
    manualCriteria.push(criterion.code);
  }

  if (task.format === "open_solution" && task.format === envelope.format) {
    const reviewRouting: ReviewRouting = {
      required: true,
      reviewer: "expert",
      rubric: task.params.rubric.map((item) => ({
        code: item.code,
        statement: item.statement,
        guidance: item.guidance,
      })),
      reason: "Открытое решение проверяет эксперт по рубрике.",
    };
    return {
      ...base,
      status: "pending_expert",
      checks,
      manualCriteria,
      reviewRouting,
      feedbackTitle: "Ответ передан эксперту",
      feedbackText: "Эксперт сверит ответ с рубрикой. Автопроверка не выносит решение.",
      issues: [],
    };
  }

  const hasFailure = checks.some((check) => check.verdict === "fail");
  if (hasFailure) {
    return {
      ...base,
      status: "failed",
      checks,
      manualCriteria,
      feedbackTitle: "Ответ не прошёл проверку",
      feedbackText: "Проверь критерии ниже и попробуй снова.",
      issues: [],
    };
  }

  if (manualCriteria.length > 0) {
    const reviewRouting: ReviewRouting = {
      required: true,
      reviewer: manualReviewer(checks),
      rubric: checks
        .filter((check) => check.verdict === "not_auto")
        .map((check) => ({ code: check.code, statement: check.statement })),
      reason: "Автопроверка пройдена, ручные критерии ждут проверки.",
    };
    return {
      ...base,
      status: "pending_review",
      checks,
      manualCriteria,
      reviewRouting,
      feedbackTitle: "Нужна проверка",
      feedbackText: "Автопроверка пройдена. Остальные критерии проверит проверяющий по рубрике.",
      issues: [],
    };
  }

  return {
    ...base,
    status: "passed",
    checks,
    manualCriteria: [],
    feedbackTitle: "Ответ засчитан",
    feedbackText: task.feedback,
    issues: [],
  };
}

function newAttemptId(): string {
  const cryptoApi = globalThis.crypto as { randomUUID?: () => string } | undefined;
  if (cryptoApi?.randomUUID) return `attempt-${cryptoApi.randomUUID()}`;
  return `attempt-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

export function createAttemptRecord(params: {
  task: LearningTaskDefinition;
  attemptNumber?: number;
  hintsUsed?: number;
  now?: Date;
  attemptId?: string;
}): LearningAttemptRecord {
  const nowIso = (params.now ?? new Date()).toISOString();
  return {
    attemptId: params.attemptId ?? newAttemptId(),
    taskId: params.task.taskId,
    taskVersion: params.task.taskVersion,
    taskFormat: params.task.format,
    componentId: params.task.componentId,
    componentVersion: params.task.componentVersion,
    paramsVersion: params.task.params.paramsVersion,
    responseVersion: params.task.responseVersion,
    attemptNumber: params.attemptNumber ?? 1,
    hintsUsed: params.hintsUsed ?? 0,
    response: null,
    status: "draft",
    evaluation: null,
    createdAt: nowIso,
    updatedAt: nowIso,
  };
}

export function submitAttempt(params: {
  task: LearningTaskDefinition;
  attempt: LearningAttemptRecord;
  rawResponse: unknown;
  now?: Date;
}): { attempt: LearningAttemptRecord; evaluation: AttemptEvaluation } {
  const evaluation = evaluateAttempt({
    task: params.task,
    rawResponse: params.rawResponse,
    attemptNumber: params.attempt.attemptNumber,
  });
  const validation = validateLearningResponse({ task: params.task, raw: params.rawResponse });
  const status =
    evaluation.status === "passed" || evaluation.status === "failed"
      ? "auto_checked"
      : evaluation.status;
  const attempt: LearningAttemptRecord = {
    ...params.attempt,
    response: validation.envelope?.response ?? null,
    hintsUsed: evaluation.hintsUsed,
    status,
    evaluation,
    updatedAt: (params.now ?? new Date()).toISOString(),
  };
  return { attempt, evaluation };
}

export function retryAttempt(params: {
  task: LearningTaskDefinition;
  previous: LearningAttemptRecord;
  now?: Date;
  attemptId?: string;
}): LearningAttemptRecord {
  return createAttemptRecord({
    task: params.task,
    attemptNumber: params.previous.attemptNumber + 1,
    hintsUsed: 0,
    now: params.now,
    attemptId: params.attemptId,
  });
}
