import type {
  ErrorEvent,
  HintEvent,
  SelectionAttempt,
  SkipEvent,
} from "./schemas.ts";
import type { TaskVariantKind } from "./constants.ts";
import { compareStrings, isoToMs } from "./utils.ts";

export interface AttemptTaskRef {
  taskId: string;
  taskVersion: number;
  objectiveId: string;
  objectiveVersion: number;
  variantKind: TaskVariantKind;
  contextId: string;
}

export type AttemptViewStatus =
  | "draft"
  | "pending_expert"
  | "passed"
  | "failed"
  | "invalid_response"
  | "unknown";

export type EffectiveSupportLevel = "independent" | "with_hint" | "assisted";

export interface AttemptView {
  attempt: SelectionAttempt;
  taskRef: AttemptTaskRef;
  status: AttemptViewStatus;
  hintsUsed: number;
  supportLevel: EffectiveSupportLevel;
  independent: boolean;
  failedCodes: string[];
  timeMs: number;
}

export interface ObjectiveProgress {
  objectiveId: string;
  objectiveVersion: number;
  attemptViews: AttemptView[];
  latestAttempt: AttemptView | null;
  latestResolvedAttempt: AttemptView | null;
  latestDraft: AttemptView | null;
  latestFailed: AttemptView | null;
  latestByKind: Partial<Record<TaskVariantKind, AttemptView>>;
  confirmedPracticeAttempt: AttemptView | null;
  confirmedTransferAttempt: AttemptView | null;
  transferIndependentSameContext: AttemptView | null;
  latestPassedWithHint: AttemptView | null;
  retentionPassedAttempts: AttemptView[];
  pendingExpertAttempt: AttemptView | null;
  errorCounts: Record<string, number>;
  repeatedErrorCode: string | null;
  repeatedErrorCount: number;
  errorEscalation: boolean;
  latestSkipMs: number | null;
  skippedWithoutMastery: boolean;
  orphanHintLevelMax: number;
  hintEventCount: number;
  lastActivityMs: number | null;
  daysSinceLastActivity: number | null;
}

export function attemptStatusOf(attempt: SelectionAttempt): AttemptViewStatus {
  if (attempt.status === "draft") return "draft";
  if (
    attempt.status === "pending_expert" ||
    attempt.status === "pending_review" ||
    attempt.evaluation?.status === "pending_expert" ||
    attempt.evaluation?.status === "pending_review"
  ) {
    return "pending_expert";
  }
  const evaluationStatus = attempt.evaluation?.status;
  if (
    attempt.status === "passed" ||
    attempt.status === "failed" ||
    attempt.status === "invalid_response"
  ) {
    return attempt.status;
  }
  if (evaluationStatus === "passed") return "passed";
  if (evaluationStatus === "failed") return "failed";
  if (evaluationStatus === "invalid_response") return "invalid_response";
  if (attempt.status === "auto_checked" && !attempt.evaluation) return "unknown";
  return "unknown";
}

function compareAttemptViews(left: AttemptView, right: AttemptView): number {
  const byTime = left.timeMs - right.timeMs;
  if (byTime !== 0) return byTime;
  const byCreated =
    isoToMs(left.attempt.createdAt) - isoToMs(right.attempt.createdAt);
  if (byCreated !== 0) return byCreated;
  const byNumber = left.attempt.attemptNumber - right.attempt.attemptNumber;
  if (byNumber !== 0) return byNumber;
  return compareStrings(left.attempt.attemptId, right.attempt.attemptId);
}

export function mapAttemptsToTaskRefs(params: {
  attempts: SelectionAttempt[];
  taskRefs: AttemptTaskRef[];
}): { mapped: Array<{ attempt: SelectionAttempt; taskRef: AttemptTaskRef }>; unknown: SelectionAttempt[] } {
  const byKey = new Map<string, AttemptTaskRef[]>();
  for (const ref of params.taskRefs) {
    const key = `${ref.taskId}@${ref.taskVersion}`;
    const existing = byKey.get(key) ?? [];
    existing.push(ref);
    byKey.set(key, existing);
  }
  const mapped: Array<{ attempt: SelectionAttempt; taskRef: AttemptTaskRef }> = [];
  const unknown: SelectionAttempt[] = [];
  for (const attempt of params.attempts) {
    const key = `${attempt.taskId}@${attempt.taskVersion}`;
    const refs = byKey.get(key) ?? [];
    if (refs.length === 1) {
      mapped.push({ attempt, taskRef: refs[0]! });
    } else {
      // Задание вне входа или неоднозначная версия — не смешиваем историю.
      unknown.push(attempt);
    }
  }
  return { mapped, unknown };
}

function buildHintAssignment(params: {
  objectiveId: string;
  attempts: Array<{ attempt: SelectionAttempt; taskRef: AttemptTaskRef }>;
  hints: HintEvent[];
}): { byAttemptId: Map<string, number>; orphanLevelMax: number } {
  const byAttemptId = new Map<string, number>();
  let orphanLevelMax = 0;
  const sortedAttempts = [...params.attempts].sort((left, right) => {
    const byTime = isoToMs(left.attempt.updatedAt) - isoToMs(right.attempt.updatedAt);
    if (byTime !== 0) return byTime;
    return compareStrings(left.attempt.attemptId, right.attempt.attemptId);
  });
  const sortedHints = [...params.hints]
    .filter((hint) => hint.objectiveId === params.objectiveId)
    .sort((left, right) => {
      const byTime = isoToMs(left.usedAt) - isoToMs(right.usedAt);
      if (byTime !== 0) return byTime;
      return compareStrings(left.hintId, right.hintId);
    });
  for (const hint of sortedHints) {
    if (hint.attemptId) {
      const target = sortedAttempts.find(
        (item) =>
          item.attempt.attemptId === hint.attemptId &&
          (!hint.taskId || item.attempt.taskId === hint.taskId) &&
          (!hint.taskVersion || item.attempt.taskVersion === hint.taskVersion),
      );
      if (target) {
        byAttemptId.set(
          target.attempt.attemptId,
          Math.max(byAttemptId.get(target.attempt.attemptId) ?? 0, hint.level),
        );
        continue;
      }
    }
    const hintTime = isoToMs(hint.usedAt);
    const target = sortedAttempts.find((item) => {
      if (hint.taskId && item.attempt.taskId !== hint.taskId) return false;
      if (hint.taskVersion && item.attempt.taskVersion !== hint.taskVersion) return false;
      return isoToMs(item.attempt.updatedAt) >= hintTime;
    });
    if (target) {
      byAttemptId.set(
        target.attempt.attemptId,
        Math.max(byAttemptId.get(target.attempt.attemptId) ?? 0, hint.level),
      );
    } else {
      orphanLevelMax = Math.max(orphanLevelMax, hint.level);
    }
  }
  return { byAttemptId, orphanLevelMax };
}

export function computeObjectiveProgress(params: {
  objectiveId: string;
  objectiveVersion: number;
  baseContextId: string;
  computedAtMs: number;
  mappedAttempts: Array<{ attempt: SelectionAttempt; taskRef: AttemptTaskRef }>;
  hints: HintEvent[];
  errors: ErrorEvent[];
  skips: SkipEvent[];
  repeatedErrorThreshold: number;
  repeatedErrorEscalationThreshold: number;
}): ObjectiveProgress {
  const objectiveAttempts = params.mappedAttempts
    .filter(
      (item) =>
        item.taskRef.objectiveId === params.objectiveId &&
        item.taskRef.objectiveVersion === params.objectiveVersion,
    )
    .sort((left, right) => {
      const byTime =
        isoToMs(left.attempt.updatedAt) - isoToMs(right.attempt.updatedAt);
      if (byTime !== 0) return byTime;
      return compareStrings(left.attempt.attemptId, right.attempt.attemptId);
    });

  const hintAssignment = buildHintAssignment({
    objectiveId: params.objectiveId,
    attempts: objectiveAttempts,
    hints: params.hints,
  });

  const objectiveHints = params.hints.filter(
    (hint) => hint.objectiveId === params.objectiveId,
  );
  const objectiveErrors = params.errors
    .filter((error) => error.objectiveId === params.objectiveId)
    .sort((left, right) => {
      const byTime = isoToMs(left.occurredAt) - isoToMs(right.occurredAt);
      if (byTime !== 0) return byTime;
      return compareStrings(left.errorId, right.errorId);
    });
  const objectiveSkips = params.skips
    .filter((skip) => skip.objectiveId === params.objectiveId)
    .sort((left, right) => {
      const byTime = isoToMs(left.skippedAt) - isoToMs(right.skippedAt);
      if (byTime !== 0) return byTime;
      return compareStrings(left.skipId, right.skipId);
    });

  const attemptViews: AttemptView[] = objectiveAttempts.map((item) => {
    const { attempt, taskRef } = item;
    const status = attemptStatusOf(attempt);
    const evaluation = attempt.evaluation;
    const hintLevel = hintAssignment.byAttemptId.get(attempt.attemptId) ?? 0;
    const hintsUsed = Math.max(
      attempt.hintsUsed,
      evaluation?.hintsUsed ?? 0,
      hintLevel,
    );
    const evaluationSupport = evaluation?.supportLevel;
    const passed =
      status === "passed" &&
      hintsUsed <= 0 &&
      (evaluationSupport === undefined || evaluationSupport === "independent");
    const supportLevel: EffectiveSupportLevel = passed
      ? "independent"
      : evaluationSupport === "assisted" || hintsUsed >= 4
        ? "assisted"
        : "with_hint";
    const failedCodes = (evaluation?.checks ?? [])
      .filter((check) => check.verdict === "fail")
      .map((check) => check.code)
      .sort(compareStrings);
    return {
      attempt,
      taskRef,
      status,
      hintsUsed,
      supportLevel,
      independent: passed,
      failedCodes: [...new Set(failedCodes)],
      timeMs: isoToMs(attempt.updatedAt),
    };
  });
  attemptViews.sort(compareAttemptViews);

  const latestAttempt = attemptViews.length > 0 ? attemptViews[attemptViews.length - 1]! : null;
  const resolved = attemptViews.filter((view) =>
    ["passed", "failed", "invalid_response"].includes(view.status),
  );
  const latestResolvedAttempt = resolved.length > 0 ? resolved[resolved.length - 1]! : null;
  const drafts = attemptViews.filter((view) => view.status === "draft");
  const latestDraft = drafts.length > 0 ? drafts[drafts.length - 1]! : null;
  const failed = attemptViews.filter((view) => view.status === "failed");
  const latestFailed = failed.length > 0 ? failed[failed.length - 1]! : null;
  const pendingExpertAttempts = attemptViews.filter((view) => view.status === "pending_expert");
  const pendingExpertAttempt =
    pendingExpertAttempts.length > 0
      ? pendingExpertAttempts[pendingExpertAttempts.length - 1]!
      : null;

  const latestByKind: Partial<Record<TaskVariantKind, AttemptView>> = {};
  for (const view of attemptViews) {
    latestByKind[view.taskRef.variantKind] = view;
  }

  const confirmedPracticeAttempt =
    latestByKind.practice?.status === "passed" && latestByKind.practice.independent
      ? latestByKind.practice
      : null;
  const transferCandidate =
    latestByKind.transfer?.status === "passed" && latestByKind.transfer.independent
      ? latestByKind.transfer
      : null;
  const transferIndependentSameContext =
    transferCandidate && transferCandidate.taskRef.contextId === params.baseContextId
      ? transferCandidate
      : null;
  const confirmedTransferAttempt =
    transferCandidate && transferCandidate.taskRef.contextId !== params.baseContextId
      ? transferCandidate
      : null;

  const passedWithHint = attemptViews.filter(
    (view) => view.status === "passed" && !view.independent,
  );
  const latestPassedWithHint =
    passedWithHint.length > 0 ? passedWithHint[passedWithHint.length - 1]! : null;
  const retentionPassedAttempts = attemptViews.filter(
    (view) =>
      view.taskRef.variantKind === "retention" &&
      view.status === "passed" &&
      view.independent,
  );

  const errorCounts: Record<string, number> = {};
  for (const view of failed) {
    for (const code of view.failedCodes) {
      errorCounts[code] = (errorCounts[code] ?? 0) + 1;
    }
  }
  for (const error of objectiveErrors) {
    errorCounts[error.code] = (errorCounts[error.code] ?? 0) + 1;
  }
  const sortedErrorCodes = Object.keys(errorCounts).sort(compareStrings);
  let repeatedErrorCode: string | null = null;
  let repeatedErrorCount = 0;
  let maxErrorCount = 0;
  for (const code of sortedErrorCodes) {
    const count = errorCounts[code] ?? 0;
    maxErrorCount = Math.max(maxErrorCount, count);
    if (count >= params.repeatedErrorThreshold) {
      if (!repeatedErrorCode || count > repeatedErrorCount) {
        repeatedErrorCode = code;
        repeatedErrorCount = count;
      }
    }
  }
  const errorEscalation = maxErrorCount >= params.repeatedErrorEscalationThreshold;

  const latestSkipMs =
    objectiveSkips.length > 0
      ? isoToMs(objectiveSkips[objectiveSkips.length - 1]!.skippedAt)
      : null;
  const confirmedSuccessTimes = attemptViews
    .filter(
      (view) =>
        view.independent &&
        view.taskRef.variantKind !== "diagnostic" &&
        view.status === "passed",
    )
    .map((view) => view.timeMs);
  const latestSuccessMs =
    confirmedSuccessTimes.length > 0 ? Math.max(...confirmedSuccessTimes) : null;
  const skippedWithoutMastery =
    latestSkipMs !== null && (latestSuccessMs === null || latestSkipMs > latestSuccessMs);

  const activityTimes = [
    ...attemptViews.map((view) => view.timeMs),
    ...objectiveHints.map((hint) => isoToMs(hint.usedAt)),
    ...objectiveErrors.map((error) => isoToMs(error.occurredAt)),
    ...objectiveSkips.map((skip) => isoToMs(skip.skippedAt)),
  ];
  const lastActivityMs = activityTimes.length > 0 ? Math.max(...activityTimes) : null;

  return {
    objectiveId: params.objectiveId,
    objectiveVersion: params.objectiveVersion,
    attemptViews,
    latestAttempt,
    latestResolvedAttempt,
    latestDraft,
    latestFailed,
    latestByKind,
    confirmedPracticeAttempt,
    confirmedTransferAttempt,
    transferIndependentSameContext,
    latestPassedWithHint,
    retentionPassedAttempts,
    pendingExpertAttempt,
    errorCounts,
    repeatedErrorCode,
    repeatedErrorCount,
    errorEscalation,
    latestSkipMs,
    skippedWithoutMastery,
    orphanHintLevelMax: hintAssignment.orphanLevelMax,
    hintEventCount: objectiveHints.length,
    lastActivityMs,
    daysSinceLastActivity:
      lastActivityMs === null ? null : (params.computedAtMs - lastActivityMs) / (24 * 60 * 60 * 1000),
  };
}

/**
 * Возвращает ближайшее непройденное окно интервала (гипотезы D1/D7/D30).
 * Подтверждением считается только фактическая самостоятельная попытка
 * закрепления после порога окна; само течение времени ничего не подтверждает.
 */
export function dueRetentionWindow(params: {
  anchorMs: number;
  retentionPassedTimesMs: number[];
  windowsDays: number[];
  computedAtMs: number;
}): number | null {
  const windows = [...params.windowsDays].sort((left, right) => left - right);
  for (const windowDays of windows) {
    const threshold = params.anchorMs + windowDays * 24 * 60 * 60 * 1000;
    if (params.computedAtMs < threshold) continue;
    const satisfied = params.retentionPassedTimesMs.some((time) => time >= threshold);
    if (!satisfied) return windowDays;
  }
  return null;
}
