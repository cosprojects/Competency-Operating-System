import {
  addLocalDays,
  getZonedParts,
  parseLocalDateKey,
  weekKey,
  zonedWallTimeToUtcMs,
} from "./time.ts";
import type { GoalAction } from "./schemas.ts";
import type { GoalActionType, GoalState } from "./constants.ts";
import { ENGAGEMENT_LIMITS, ENGAGEMENT_POLICY } from "./constants.ts";
import { canonicalJson, compareStrings, isoToMs, shortHash } from "../learning-selection/utils.ts";

export interface MeaningfulGoalAction {
  attemptId: string;
  occurredAt: string;
  occurredAtMs: number;
  objectiveId: string;
}

export interface GoalActionRejection {
  actionId: string;
  type: GoalActionType | "unknown";
  reasonCode: string;
}

export interface GoalActionProcessing {
  accepted: number;
  rejected: GoalActionRejection[];
  duplicatesCollapsed: number;
  versionSuperseded: number;
  versionConflicts: number;
  afterComputedAt: number;
  reasonCodes: string[];
}

export interface GoalWeekSummary {
  weekKey: string;
  weekStartMs: number;
  weekEndMs: number;
  targetMeaningfulActions: number;
  progress: number;
  meaningfulAttemptIds: string[];
  completed: boolean;
  missed: boolean;
  active: boolean;
}

export interface GoalHistoryEntry {
  actionId: string;
  type: GoalActionType;
  occurredAt: string;
  targetMeaningfulActions?: number;
  revision: number;
}

export interface GoalSnapshot {
  goalId: string;
  state: GoalState;
  revision: number;
  targetMeaningfulActions: number;
  createdAt: string;
  createdWeekKey: string;
  currentWeekKey: string;
  currentWeekProgress: number;
  completedWeeks: number;
  missedWeeks: number;
  cumulativeConfirmedActions: number;
  penaltyApplied: false;
  progressZeroed: false;
  weekly: GoalWeekSummary[];
  history: GoalHistoryEntry[];
  reasonCodes: string[];
}

export interface GoalEvaluationResult {
  currentGoal: GoalSnapshot | null;
  goals: GoalSnapshot[];
  activeGoalId: string | null;
  processing: GoalActionProcessing;
  reasonCodes: string[];
}

interface ActiveInterval {
  startMs: number;
  endMs: number | null;
}

interface InternalGoal {
  goalId: string;
  createdAt: string;
  createdMs: number;
  createdWeekKey: string;
  state: GoalState;
  revision: number;
  currentTarget: number;
  targetTimeline: Array<{ atMs: number; target: number }>;
  intervals: ActiveInterval[];
  disabledMs: number | null;
  history: GoalHistoryEntry[];
}

function sortActions(actions: GoalAction[]): GoalAction[] {
  return [...actions].sort((left, right) => {
    const byTime = isoToMs(left.occurredAt) - isoToMs(right.occurredAt);
    if (byTime !== 0) return byTime;
    if (left.sequence !== right.sequence) return left.sequence - right.sequence;
    return compareStrings(left.actionId, right.actionId);
  });
}

interface NormalizedGoalActions {
  actions: GoalAction[];
  rejected: GoalActionRejection[];
  duplicatesCollapsed: number;
  versionSuperseded: number;
  versionConflicts: number;
  afterComputedAt: number;
  reasonCodes: string[];
}

function normalizeGoalActions(actions: GoalAction[], computedAtMs: number): NormalizedGoalActions {
  const rejected: GoalActionRejection[] = [];
  const reasonCodes: string[] = [];
  let duplicatesCollapsed = 0;
  let versionSuperseded = 0;
  let versionConflicts = 0;
  let afterComputedAt = 0;

  const notFuture: GoalAction[] = [];
  for (const action of actions) {
    if (isoToMs(action.occurredAt) > computedAtMs) {
      afterComputedAt += 1;
      rejected.push({
        actionId: action.actionId,
        type: action.type,
        reasonCode: "GOAL_ACTION_AFTER_COMPUTED_AT",
      });
      reasonCodes.push("GOAL_ACTION_AFTER_COMPUTED_AT");
      continue;
    }
    notFuture.push(action);
  }

  const groupedById = new Map<string, GoalAction[]>();
  for (const action of notFuture) {
    const list = groupedById.get(action.actionId) ?? [];
    list.push(action);
    groupedById.set(action.actionId, list);
  }

  const selected: GoalAction[] = [];
  for (const actionId of [...groupedById.keys()].sort(compareStrings)) {
    const group = groupedById.get(actionId)!;
    const byVersion = new Map<number, GoalAction[]>();
    for (const action of group) {
      const list = byVersion.get(action.actionVersion) ?? [];
      list.push(action);
      byVersion.set(action.actionVersion, list);
    }
    let conflict = false;
    for (const [version, versionGroup] of [...byVersion.entries()].sort((a, b) => a[0] - b[0])) {
      const distinct = new Set(versionGroup.map((item) => canonicalJson(item)));
      if (distinct.size > 1) {
        conflict = true;
        versionConflicts += versionGroup.length;
        rejected.push({
          actionId,
          type: versionGroup[0]!.type,
          reasonCode: "GOAL_ACTION_VERSION_CONFLICT",
        });
        break;
      }
      if (versionGroup.length > 1) {
        duplicatesCollapsed += versionGroup.length - 1;
      }
    }
    if (conflict) {
      reasonCodes.push("GOAL_ACTION_VERSION_CONFLICT");
      continue;
    }
    const versions = [...byVersion.keys()].sort((a, b) => b - a);
    const highest = versions[0]!;
    for (const version of versions.slice(1)) {
      versionSuperseded += byVersion.get(version)!.length;
      reasonCodes.push("GOAL_ACTION_VERSION_SUPERSEDED");
    }
    const winning = byVersion.get(highest)![0]!;
    selected.push(winning);
  }
  if (duplicatesCollapsed > 0) reasonCodes.push("GOAL_ACTION_DUPLICATE_COLLAPSED");
  return {
    actions: sortActions(selected),
    rejected,
    duplicatesCollapsed,
    versionSuperseded,
    versionConflicts,
    afterComputedAt,
    reasonCodes: [...new Set(reasonCodes)].sort(compareStrings),
  };
}

function targetAt(goal: InternalGoal, weekEndMs: number): number {
  let target = goal.targetTimeline[0]?.target ?? goal.currentTarget;
  for (const item of goal.targetTimeline) {
    if (item.atMs < weekEndMs) target = item.target;
  }
  return target;
}

function buildSnapshot(params: {
  goal: InternalGoal;
  computedAtMs: number;
  timeZone: string;
  meaningfulActions: MeaningfulGoalAction[];
}): GoalSnapshot {
  const { goal, computedAtMs, timeZone, meaningfulActions } = params;
  const currentWeekKey = weekKey(computedAtMs, timeZone);
  const weekly: GoalWeekSummary[] = [];
  let cursor = goal.createdWeekKey;
  let safety = 0;
  while (cursor <= currentWeekKey && safety < ENGAGEMENT_LIMITS.weeklyHistoryMax * 4) {
    safety += 1;
    const { year, month, day } = parseLocalDateKey(cursor);
    const nextKey = addLocalDays(cursor, 7);
    const next = parseLocalDateKey(nextKey);
    const weekStartMs = zonedWallTimeToUtcMs({ year, month, day, timeZone });
    const weekEndMs = zonedWallTimeToUtcMs({
      year: next.year,
      month: next.month,
      day: next.day,
      timeZone,
    });
    const target = targetAt(goal, weekEndMs);
    const active = goal.intervals.some(
      (interval) =>
        interval.startMs < weekEndMs &&
        (interval.endMs === null ? computedAtMs + 1 : interval.endMs) > weekStartMs,
    );
    const meaningfulAttemptIds: string[] = [];
    for (const action of meaningfulActions) {
      if (action.occurredAtMs < weekStartMs || action.occurredAtMs >= weekEndMs) continue;
      const inActive = goal.intervals.some(
        (interval) =>
          action.occurredAtMs >= interval.startMs &&
          (interval.endMs === null || action.occurredAtMs < interval.endMs),
      );
      if (inActive) meaningfulAttemptIds.push(action.attemptId);
    }
    meaningfulAttemptIds.sort(compareStrings);
    const progress = meaningfulAttemptIds.length;
    const completed = active && progress >= target;
    const missed = weekEndMs <= computedAtMs && active && progress < target;
    weekly.push({
      weekKey: cursor,
      weekStartMs,
      weekEndMs,
      targetMeaningfulActions: target,
      progress,
      meaningfulAttemptIds,
      completed,
      missed,
      active,
    });
    cursor = nextKey;
  }
  weekly.sort((left, right) => compareStrings(left.weekKey, right.weekKey));
  const currentWeek = weekly.find((item) => item.weekKey === currentWeekKey);
  const completedWeeks = weekly.filter((item) => item.completed).length;
  const missedWeeks = weekly.filter((item) => item.missed).length;
  const cumulative = meaningfulActions.filter((action) => action.occurredAtMs <= computedAtMs).length;
  const reasonCodes: string[] = [];
  if (goal.state === "paused") reasonCodes.push("GOAL_PAUSED");
  if (goal.state === "disabled") reasonCodes.push("GOAL_DISABLED");
  if (missedWeeks > 0) {
    reasonCodes.push("MISSED_WEEK_NO_PENALTY", "PENALTY_NOT_APPLIED", "PROGRESS_PRESERVED");
  }
  if (completedWeeks > 0) reasonCodes.push("GOAL_WEEK_COMPLETED");
  if (currentWeek?.completed) reasonCodes.push("GOAL_WEEK_COMPLETED");
  if (goal.state === "active" && currentWeek && !currentWeek.completed) {
    reasonCodes.push("GOAL_IN_PROGRESS");
  }
  if (currentWeek) {
    reasonCodes.push("PROGRESS_NOT_ZEROED");
  }
  // История ограничена последними записями, чтобы результат оставался компактным.
  const history = goal.history.slice(-100);
  return {
    goalId: goal.goalId,
    state: goal.state,
    revision: goal.revision,
    targetMeaningfulActions: goal.currentTarget,
    createdAt: goal.createdAt,
    createdWeekKey: goal.createdWeekKey,
    currentWeekKey,
    currentWeekProgress: currentWeek?.progress ?? 0,
    completedWeeks,
    missedWeeks,
    cumulativeConfirmedActions: cumulative,
    penaltyApplied: false,
    progressZeroed: false,
    weekly: weekly.slice(-ENGAGEMENT_LIMITS.weeklyHistoryMax),
    history,
    reasonCodes: [...new Set(reasonCodes)].sort(compareStrings),
  };
}

/**
 * Детерминированный редьюсер добровольной недельной цели. Повторы действий
 * сворачиваются, версии действий разрешаются по старшей версии, конфликт
 * одной версии отклоняется. Пропуск недели, пауза, изменение цели и
 * отключение не обнуляют накопленный прогресс и не применяют штраф.
 */
export function evaluateWeeklyGoals(params: {
  goalActions: GoalAction[];
  computedAt: string;
  timeZone: string;
  meaningfulActions: MeaningfulGoalAction[];
}): GoalEvaluationResult {
  const computedAtMs = isoToMs(params.computedAt);
  const normalized = normalizeGoalActions(params.goalActions, computedAtMs);
  const goals: InternalGoal[] = [];
  const goalById = new Map<string, InternalGoal>();
  let activeGoalId: string | null = null;
  const rejections = [...normalized.rejected];
  const reasonCodes = [...normalized.reasonCodes];
  let acceptedCount = 0;

  const reject = (action: GoalAction, reasonCode: string, type: GoalActionType = action.type) => {
    rejections.push({ actionId: action.actionId, type, reasonCode });
    reasonCodes.push(reasonCode);
  };

  for (const action of normalized.actions) {
    const atMs = isoToMs(action.occurredAt);
    if (action.type === "create") {
      if (activeGoalId !== null) {
        reject(action, "GOAL_ALREADY_ACTIVE");
        continue;
      }
      if (goalById.has(action.goalId)) {
        reject(action, "GOAL_DISABLED_CANNOT_CHANGE");
        continue;
      }
      const target = action.targetMeaningfulActions!;
      const goal: InternalGoal = {
        goalId: action.goalId,
        createdAt: action.occurredAt,
        createdMs: atMs,
        createdWeekKey: weekKey(atMs, params.timeZone),
        state: "active",
        revision: 1,
        currentTarget: target,
        targetTimeline: [{ atMs, target }],
        intervals: [{ startMs: atMs, endMs: null }],
        disabledMs: null,
        history: [
          {
            actionId: action.actionId,
            type: "create",
            occurredAt: action.occurredAt,
            targetMeaningfulActions: target,
            revision: 1,
          },
        ],
      };
      goals.push(goal);
      goalById.set(goal.goalId, goal);
      activeGoalId = goal.goalId;
      reasonCodes.push("GOAL_CREATED");
      acceptedCount += 1;
      continue;
    }

    const goal = goalById.get(action.goalId);
    if (!goal) {
      reject(action, "GOAL_ACTION_UNKNOWN_GOAL");
      continue;
    }
    if (goal.state === "disabled") {
      reject(action, "GOAL_DISABLED_CANNOT_CHANGE");
      continue;
    }
    if (action.type === "change_target") {
      const target = action.targetMeaningfulActions!;
      if (target === goal.currentTarget) {
        reject(action, "GOAL_TARGET_UNCHANGED");
        continue;
      }
      goal.currentTarget = target;
      goal.targetTimeline.push({ atMs, target });
      goal.revision += 1;
      goal.history.push({
        actionId: action.actionId,
        type: "change_target",
        occurredAt: action.occurredAt,
        targetMeaningfulActions: target,
        revision: goal.revision,
      });
      reasonCodes.push("GOAL_CHANGED");
      acceptedCount += 1;
      continue;
    }
    if (action.type === "pause") {
      if (goal.state === "paused") {
        reject(action, "GOAL_ALREADY_PAUSED");
        continue;
      }
      const open = [...goal.intervals].reverse().find((interval) => interval.endMs === null);
      if (open) open.endMs = atMs;
      goal.state = "paused";
      goal.revision += 1;
      goal.history.push({
        actionId: action.actionId,
        type: "pause",
        occurredAt: action.occurredAt,
        revision: goal.revision,
      });
      reasonCodes.push("GOAL_PAUSED");
      acceptedCount += 1;
      continue;
    }
    if (action.type === "resume") {
      if (goal.state !== "paused") {
        reject(action, "GOAL_NOT_PAUSED");
        continue;
      }
      goal.state = "active";
      goal.revision += 1;
      goal.intervals.push({ startMs: atMs, endMs: null });
      goal.history.push({
        actionId: action.actionId,
        type: "resume",
        occurredAt: action.occurredAt,
        revision: goal.revision,
      });
      activeGoalId = goal.goalId;
      reasonCodes.push("GOAL_RESUMED");
      acceptedCount += 1;
      continue;
    }
    if (action.type === "disable") {
      const open = [...goal.intervals].reverse().find((interval) => interval.endMs === null);
      if (open) open.endMs = atMs;
      goal.state = "disabled";
      goal.disabledMs = atMs;
      goal.revision += 1;
      goal.history.push({
        actionId: action.actionId,
        type: "disable",
        occurredAt: action.occurredAt,
        revision: goal.revision,
      });
      if (activeGoalId === goal.goalId) activeGoalId = null;
      reasonCodes.push("GOAL_DISABLED");
      acceptedCount += 1;
      continue;
    }
  }

  // Если активная цель была замена недоступна и осталась только активная/паузная,
  // activeGoalId уже отражает её. При одной паузе без отключения activeGoalId
  // сохраняется для возврата к той же цели.
  const pausedGoal = goals.find((goal) => goal.state === "paused");
  if (activeGoalId === null && pausedGoal) activeGoalId = pausedGoal.goalId;

  const snapshots = goals.map((goal) =>
    buildSnapshot({
      goal,
      computedAtMs,
      timeZone: params.timeZone,
      meaningfulActions: params.meaningfulActions,
    }),
  );
  const currentGoal = snapshots.length > 0 ? snapshots[snapshots.length - 1]! : null;
  const allReasonCodes = [...new Set(reasonCodes)].sort(compareStrings);
  if (!currentGoal) allReasonCodes.push("GOAL_NO_GOAL");
  return {
    currentGoal,
    goals: snapshots,
    activeGoalId,
    processing: {
      accepted: acceptedCount,
      rejected: rejections,
      duplicatesCollapsed: normalized.duplicatesCollapsed,
      versionSuperseded: normalized.versionSuperseded,
      versionConflicts: normalized.versionConflicts,
      afterComputedAt: normalized.afterComputedAt,
      reasonCodes: normalized.reasonCodes,
    },
    reasonCodes: [...new Set(allReasonCodes)].sort(compareStrings),
  };
}

export function goalKeyHash(value: string): string {
  return shortHash(value);
}

export function goalTimeZoneDebug(instant: string, timeZone: string) {
  return getZonedParts(isoToMs(instant), timeZone);
}

export { ENGAGEMENT_POLICY as WEEKLY_GOAL_POLICY };
