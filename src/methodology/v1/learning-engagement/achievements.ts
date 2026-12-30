import type { TaskVariantKind } from "../learning-selection/constants.ts";
import { compareStrings, shortHash } from "../learning-selection/utils.ts";
import { findRepeatedErrorGroups } from "./classification.ts";
import type { AttemptClassification } from "./constants.ts";
import { ACHIEVEMENT_DEFINITIONS, ENGAGEMENT_POLICY_VERSION } from "./constants.ts";
import type { GoalSnapshot } from "./goals.ts";
import type {
  AchievementIssuance,
  EngagementScope,
} from "./schemas.ts";

export interface AchievementAttemptView {
  attemptId: string;
  objectiveId: string;
  occurredAt: string;
  occurredAtMs: number;
  classification: AttemptClassification;
  successConfirmed: boolean;
  errorEligible: boolean;
  errorCodes: string[];
  variantKind: TaskVariantKind;
  verified: boolean;
}

export interface AchievementEvaluationResult {
  newlyIssued: AchievementIssuance[];
  alreadyIssued: Array<{
    achievementId: string;
    achievementVersion: number;
    key: string;
    issuanceId: string;
  }>;
  ledger: AchievementIssuance[];
  foreignLedgerEntriesIgnored: number;
  reasonCodes: string[];
}

export function achievementScopeMatches(scope: EngagementScope, target: EngagementScope): boolean {
  return (
    scope.learnerRef === target.learnerRef &&
    scope.professionId === target.professionId &&
    scope.grade.gradeId === target.grade.gradeId &&
    scope.grade.level === target.grade.level
  );
}

function achievementKey(params: {
  achievementId: string;
  achievementVersion: number;
  scope: EngagementScope;
  scopeKind: "learner_scope" | "learner_scope_objective";
  objectiveId?: string;
}): string {
  const objectivePart =
    params.scopeKind === "learner_scope_objective" ? params.objectiveId ?? "*" : "*";
  return [
    `${params.achievementId}@v${params.achievementVersion}`,
    params.scope.learnerRef,
    params.scope.professionId,
    `${params.scope.grade.gradeId}:${params.scope.grade.level}`,
    objectivePart,
  ].join("|");
}

function makeIssuance(params: {
  achievementId: (typeof ACHIEVEMENT_DEFINITIONS)[number]["achievementId"];
  achievementVersion: number;
  scope: EngagementScope;
  key: string;
  issuedAt: string;
  objectiveId?: string;
  evidenceAttemptIds: string[];
  evidenceGoalId?: string;
  evidenceWeekKey?: string;
}): AchievementIssuance {
  const issuance: AchievementIssuance = {
    issuanceId: `ACH-${params.achievementId}-v${params.achievementVersion}-${shortHash(params.key)}`,
    achievementId: params.achievementId,
    achievementVersion: params.achievementVersion,
    policyVersion: ENGAGEMENT_POLICY_VERSION,
    scope: {
      learnerRef: params.scope.learnerRef,
      professionId: params.scope.professionId,
      grade: {
        gradeId: params.scope.grade.gradeId,
        level: params.scope.grade.level,
      },
    },
    issuedAt: params.issuedAt,
    evidenceAttemptIds: [...new Set(params.evidenceAttemptIds)].sort(compareStrings),
    gradeChanged: false,
  };
  if (params.objectiveId) issuance.objectiveId = params.objectiveId;
  if (params.evidenceGoalId) issuance.evidenceGoalId = params.evidenceGoalId;
  if (params.evidenceWeekKey) issuance.evidenceWeekKey = params.evidenceWeekKey;
  return issuance;
}

function sortAttempts<T extends { occurredAtMs: number; attemptId: string }>(items: T[]): T[] {
  return [...items].sort((left, right) => {
    const byTime = left.occurredAtMs - right.occurredAtMs;
    if (byTime !== 0) return byTime;
    return compareStrings(left.attemptId, right.attemptId);
  });
}

/**
 * Достижения выдаются один раз на область (участник + профессия + грейд;
 * для отдельных определений — на цель) только за подтверждённые действия.
 * Содержимое ответа, эталон и грейд не участвуют и не меняются.
 */
export function evaluateAchievements(params: {
  scope: EngagementScope;
  computedAt: string;
  ledger: AchievementIssuance[];
  attempts: AchievementAttemptView[];
  goal: GoalSnapshot | null;
}): AchievementEvaluationResult {
  const reasonCodes: string[] = [];
  const foreignEntries = params.ledger.filter((item) => !achievementScopeMatches(item.scope, params.scope));
  const scopedLedger = params.ledger.filter((item) => achievementScopeMatches(item.scope, params.scope));
  if (foreignEntries.length > 0) {
    reasonCodes.push("ACHIEVEMENT_FOREIGN_SCOPE_IGNORED");
  }

  // Дедупликация журнала по логическому ключу: повторная запись не создаёт
  // вторую награду и не ломает детерминизм.
  const existingByKey = new Map<string, AchievementIssuance>();
  const ledgerByIssuanceId = new Map<string, AchievementIssuance>();
  for (const entry of [...scopedLedger].sort((left, right) =>
    compareStrings(left.issuanceId, right.issuanceId),
  )) {
    const definition = ACHIEVEMENT_DEFINITIONS.find(
      (item) =>
        item.achievementId === entry.achievementId &&
        item.version === entry.achievementVersion,
    );
    const key = achievementKey({
      achievementId: entry.achievementId,
      achievementVersion: entry.achievementVersion,
      scope: params.scope,
      scopeKind: definition?.scopeKind ?? "learner_scope",
      objectiveId: entry.objectiveId,
    });
    if (!existingByKey.has(key)) existingByKey.set(key, entry);
    ledgerByIssuanceId.set(entry.issuanceId, entry);
  }

  const verifiedAttempts = sortAttempts(params.attempts.filter((attempt) => attempt.verified));
  const newlyIssued: AchievementIssuance[] = [];
  const alreadyIssued: AchievementEvaluationResult["alreadyIssued"] = [];

  const tryIssue = (candidate: {
    definition: (typeof ACHIEVEMENT_DEFINITIONS)[number];
    objectiveId?: string;
    evidenceAttemptIds: string[];
    evidenceGoalId?: string;
    evidenceWeekKey?: string;
  }) => {
    const key = achievementKey({
      achievementId: candidate.definition.achievementId,
      achievementVersion: candidate.definition.version,
      scope: params.scope,
      scopeKind: candidate.definition.scopeKind,
      objectiveId: candidate.objectiveId,
    });
    const existing = existingByKey.get(key);
    if (existing) {
      alreadyIssued.push({
        achievementId: candidate.definition.achievementId,
        achievementVersion: candidate.definition.version,
        key,
        issuanceId: existing.issuanceId,
      });
      reasonCodes.push("ACHIEVEMENT_ALREADY_ISSUED");
      return;
    }
    if (candidate.evidenceAttemptIds.length === 0 && !candidate.evidenceGoalId) {
      reasonCodes.push("ACHIEVEMENT_EVIDENCE_UNCONFIRMED");
      return;
    }
    const issuance = makeIssuance({
      achievementId: candidate.definition.achievementId,
      achievementVersion: candidate.definition.version,
      scope: params.scope,
      key,
      issuedAt: params.computedAt,
      objectiveId: candidate.objectiveId,
      evidenceAttemptIds: candidate.evidenceAttemptIds,
      evidenceGoalId: candidate.evidenceGoalId,
      evidenceWeekKey: candidate.evidenceWeekKey,
    });
    existingByKey.set(key, issuance);
    ledgerByIssuanceId.set(issuance.issuanceId, issuance);
    newlyIssued.push(issuance);
    reasonCodes.push("ACHIEVEMENT_ISSUED");
  };

  const definitionById = new Map(
    ACHIEVEMENT_DEFINITIONS.map((definition) => [definition.achievementId, definition] as const),
  );

  // 1. Первое самостоятельное решение (не перенос, без подсказок, подтверждено).
  const firstIndependent = verifiedAttempts.find(
    (attempt) =>
      attempt.successConfirmed &&
      attempt.classification === "independent" &&
      attempt.variantKind !== "transfer",
  );
  const firstIndependentDef = definitionById.get("first_independent_solution")!;
  if (firstIndependent) {
    tryIssue({
      definition: firstIndependentDef,
      evidenceAttemptIds: [firstIndependent.attemptId],
    });
  } else {
    reasonCodes.push("ACHIEVEMENT_NOT_ELIGIBLE");
  }

  // 2. Первый подтверждённый перенос в новый контекст.
  const firstTransfer = verifiedAttempts.find(
    (attempt) => attempt.successConfirmed && attempt.classification === "transfer",
  );
  const firstTransferDef = definitionById.get("first_transfer")!;
  if (firstTransfer) {
    tryIssue({
      definition: firstTransferDef,
      evidenceAttemptIds: [firstTransfer.attemptId],
    });
  }

  // 3. Возврат после повторяющейся ошибки: минимум 2 самостоятельные
  // неудачные попытки с одним кодом, затем подтверждённый успех по цели.
  const repeatedGroups = findRepeatedErrorGroups(
    verifiedAttempts
      .filter((attempt) => attempt.errorEligible)
      .map((attempt) => ({
        attemptId: attempt.attemptId,
        objectiveId: attempt.objectiveId,
        errorCodes: attempt.errorCodes,
        errorEligible: attempt.errorEligible,
        occurredAtMs: attempt.occurredAtMs,
      })),
  );
  const recoveryDef = definitionById.get("error_recovery")!;
  const qualifyingObjectives = new Map<
    string,
    { successAttemptId: string; failedAttemptIds: string[]; occurredAtMs: number }
  >();
  for (const group of repeatedGroups) {
    const failedForObjective = verifiedAttempts.filter(
      (attempt) =>
        attempt.errorEligible &&
        attempt.objectiveId === group.objectiveId &&
        attempt.errorCodes.includes(group.code),
    );
    const successes = verifiedAttempts.filter(
      (attempt) =>
        attempt.successConfirmed &&
        attempt.objectiveId === group.objectiveId &&
        attempt.occurredAtMs >=
          Math.max(...failedForObjective.map((item) => item.occurredAtMs)),
    );
    const success = successes[0];
    if (!success) continue;
    const failedIds = failedForObjective
      .filter((attempt) => attempt.occurredAtMs <= success.occurredAtMs)
      .map((attempt) => attempt.attemptId)
      .sort(compareStrings);
    if (new Set(failedIds).size < 2) continue;
    const current = qualifyingObjectives.get(group.objectiveId);
    if (!current || success.occurredAtMs < current.occurredAtMs) {
      qualifyingObjectives.set(group.objectiveId, {
        successAttemptId: success.attemptId,
        failedAttemptIds: failedIds,
        occurredAtMs: success.occurredAtMs,
      });
    }
  }
  for (const objectiveId of [...qualifyingObjectives.keys()].sort(compareStrings)) {
    const entry = qualifyingObjectives.get(objectiveId)!;
    tryIssue({
      definition: recoveryDef,
      objectiveId,
      evidenceAttemptIds: [entry.successAttemptId, ...entry.failedAttemptIds.slice(0, 2)],
    });
  }

  // 4. Добровольная недельная цель выполнена подтверждёнными действиями.
  const goalDef = definitionById.get("weekly_goal_completed")!;
  if (params.goal) {
    const completedWeek = [...params.goal.weekly]
      .sort((left, right) => compareStrings(left.weekKey, right.weekKey))
      .find((week) => week.completed);
    if (completedWeek) {
      tryIssue({
        definition: goalDef,
        evidenceAttemptIds: completedWeek.meaningfulAttemptIds,
        evidenceGoalId: params.goal.goalId,
        evidenceWeekKey: completedWeek.weekKey,
      });
    }
  }

  const ledger = [...ledgerByIssuanceId.values()].sort((left, right) => {
    const byScope = compareStrings(
      `${left.scope.learnerRef}|${left.scope.professionId}|${left.scope.grade.gradeId}|${left.scope.grade.level}`,
      `${right.scope.learnerRef}|${right.scope.professionId}|${right.scope.grade.gradeId}|${right.scope.grade.level}`,
    );
    if (byScope !== 0) return byScope;
    const byAchievement = compareStrings(left.achievementId, right.achievementId);
    if (byAchievement !== 0) return byAchievement;
    return compareStrings(left.issuanceId, right.issuanceId);
  });
  alreadyIssued.sort((left, right) => {
    const byAchievement = compareStrings(left.achievementId, right.achievementId);
    if (byAchievement !== 0) return byAchievement;
    return compareStrings(left.issuanceId, right.issuanceId);
  });

  return {
    newlyIssued: newlyIssued.sort((left, right) => {
      const byAchievement = compareStrings(left.achievementId, right.achievementId);
      if (byAchievement !== 0) return byAchievement;
      return compareStrings(left.issuanceId, right.issuanceId);
    }),
    alreadyIssued,
    ledger,
    foreignLedgerEntriesIgnored: foreignEntries.length,
    reasonCodes: [...new Set(reasonCodes)].sort(compareStrings),
  };
}
