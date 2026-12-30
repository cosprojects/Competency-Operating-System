import {
  DAY_MS,
  canonicalJson,
  compareByKeys,
  compareStrings,
  isoToMs,
} from "../learning-selection/utils.ts";
import { classifyAttempt, findRepeatedErrorGroups } from "./classification.ts";
import type { AttemptClassification } from "./constants.ts";
import {
  ANALYTICS_CONSENT_SCOPE,
  ENGAGEMENT_ANALYTICS_RESULT_VERSION,
  ENGAGEMENT_POLICY_VERSION,
  RETENTION_WINDOWS,
  type EngagementAnalyticsReasonCode,
} from "./constants.ts";
import {
  assertNoForbiddenOutputKeys,
  engagementAnalyticsInputSchema,
  parseEngagementAnalyticsInput,
  type AnalyticsConsentRecord,
  type AnalyticsEventInput,
  type EngagementAnalyticsInput,
  type EngagementScope,
} from "./schemas.ts";
import { localDateKey } from "./time.ts";

export interface MetricRate {
  numerator: number;
  denominator: number;
  rate: number | null;
  status: "ok" | "insufficient_data";
  reasonCodes: EngagementAnalyticsReasonCode[];
}

function roundRate(value: number): number {
  return Math.round(value * 10000) / 10000;
}

function metricRate(
  numerator: number,
  denominator: number,
  insufficientCode: EngagementAnalyticsReasonCode = "INSUFFICIENT_DATA",
): MetricRate {
  if (denominator === 0) {
    return {
      numerator: 0,
      denominator: 0,
      rate: null,
      status: "insufficient_data",
      reasonCodes: [insufficientCode],
    };
  }
  return {
    numerator,
    denominator,
    rate: roundRate(numerator / denominator),
    status: "ok",
    reasonCodes: [],
  };
}

export interface LearnerAnalyticsAttemptItem {
  attemptId: string;
  taskId: string;
  taskVersion: number;
  objectiveId: string;
  objectiveVersion: number;
  contextId: string;
  baseContextId: string;
  variantKind: string;
  attemptNumber: number;
  status: string;
  supportLevel: string;
  hintsUsed: number;
  errorCodes: string[];
  classification: AttemptClassification;
  successConfirmed: boolean;
  errorEligible: boolean;
  transferContextValid: boolean;
  effectiveAt: string;
  effectiveAtMs: number;
  resolutionApplied: boolean;
  reasonCodes: string[];
}

export interface LearnerAnalyticsResult {
  scope: EngagementScope;
  acceptedEventCount: number;
  eventCounts: Record<string, number>;
  funnel: {
    entered: boolean;
    submitted: boolean;
    practiceIndependentPassed: boolean;
    independentPassed: boolean;
    transferPassed: boolean;
  };
  draftReturn: {
    savedSteps: number;
    resumedSteps: number;
    orphanResumes: number;
  };
  activity: {
    activeDays: number;
    meaningfulActiveDays: number;
    activeDates: string[];
    meaningfulDates: string[];
  };
  attempts: {
    submittedAttempts: number;
    successConfirmed: number;
    counts: Record<AttemptClassification, number>;
    items: LearnerAnalyticsAttemptItem[];
  };
  repeatedErrors: {
    repeatedObjectiveIds: string[];
    groups: Array<{ objectiveId: string; code: string; attemptIds: string[] }>;
  };
  retentionEntries: Array<{ objectiveId: string; entryAt: string; entryAtMs: number }>;
  reasonCodes: EngagementAnalyticsReasonCode[];
}

export interface RetentionWindowAnalytics {
  windowCode: "D1" | "D7" | "D30";
  startDay: number;
  endDay: number;
  matureEntries: number;
  immatureEntries: number;
  noData: number;
  meaningfulReturns: number;
  assistedReturns: number;
  failedReturns: number;
  awaitingExpertReturns: number;
  activeReturns: number;
  meaningfulReturnRate: MetricRate;
  activeReturnRate: MetricRate;
  qualityAmongActive: MetricRate;
  noDataRate: MetricRate;
  reasonCodes: EngagementAnalyticsReasonCode[];
}

export interface CohortAnalyticsResult {
  cohort: {
    professionId: string;
    gradeId: string;
    gradeLevel: number;
  };
  learnerCount: number;
  acceptedEventCount: number;
  funnel: {
    enteredLearners: number;
    submittedLearners: number;
    submittedWithoutMatchingOpenLearners: number;
    practiceIndependentPassedLearners: number;
    independentPassedLearners: number;
    practiceThenTransferLearners: number;
    rates: {
      entryToSubmit: MetricRate;
      entryToIndependent: MetricRate;
      submitToIndependent: MetricRate;
      practiceToTransfer: MetricRate;
    };
  };
  drafts: {
    draftSavedLearners: number;
    draftResumedLearners: number;
    savedSteps: number;
    resumedSteps: number;
    returnRate: MetricRate;
    stepReturnRate: MetricRate;
  };
  activity: {
    activeLearners: number;
    meaningfulActiveLearners: number;
    totalActiveDays: number;
    totalMeaningfulActiveDays: number;
    meanActiveDays: MetricRate;
    meanMeaningfulActiveDays: MetricRate;
  };
  errors: {
    independentFailedAttempts: number;
    errorAttempts: number;
    learnersWithErrorAttempts: number;
    learnersWithRepeatedError: number;
    repeatedErrorRate: MetricRate;
    repeatedGroups: Array<{
      objectiveId: string;
      code: string;
      learnerCount: number;
      attemptCount: number;
    }>;
  };
  transfer: {
    submittedTransferAttempts: number;
    independentTransferAttempts: number;
    confirmedTransfers: number;
    failedTransfers: number;
    assistedTransferAttempts: number;
    awaitingExpertTransferAttempts: number;
    sameContextRejected: number;
    transferSuccessRate: MetricRate;
    practiceIndependentLearners: number;
    transferConfirmedAfterPracticeLearners: number;
    eligibilityRate: MetricRate;
  };
  retention: {
    hypothesisId: string;
    status: "hypothesis";
    matureOnly: true;
    entryMoment: string;
    meaningfulReturn: string;
    noDataIsNotFailure: true;
    windows: RetentionWindowAnalytics[];
    reasonCodes: EngagementAnalyticsReasonCode[];
  };
  learningQuality: {
    submittedAttempts: number;
    practiceIndependentAttempts: number;
    practiceIndependentPassed: number;
    practiceIndependentFailed: number;
    independentSuccessRate: MetricRate;
    assistedAttempts: number;
    awaitingExpertAttempts: number;
    invalidResponseAttempts: number;
    reasonCodes: EngagementAnalyticsReasonCode[];
  };
  reasonCodes: EngagementAnalyticsReasonCode[];
}

export interface AnalyticsRejectedEventAudit {
  eventId: string;
  eventVersion: number;
  scopeKey: string;
  reasonCode: EngagementAnalyticsReasonCode;
}

export interface EngagementAnalyticsResult {
  resultVersion: typeof ENGAGEMENT_ANALYTICS_RESULT_VERSION;
  policyVersion: typeof ENGAGEMENT_POLICY_VERSION;
  computedAt: string;
  synthetic: boolean;
  definitions: {
    scopeSeparation: string;
    funnel: Record<string, string>;
    draftReturn: string;
    activity: string;
    repeatedErrors: string;
    transfer: string;
    retention: {
      hypothesisId: string;
      status: "hypothesis";
      entryMoment: string;
      windowDefinition: string;
      matureDefinition: string;
      meaningfulReturn: string;
      noDataIsNotFailure: true;
      windows: Array<{ windowCode: string; startDay: number; endDay: number }>;
    };
    learningQuality: string;
    consent: {
      scope: string;
      mode: "event_time";
      required: true;
      contentFieldsStored: string[];
    };
  };
  eventProcessing: {
    inputEvents: number;
    acceptedEvents: number;
    duplicatesCollapsed: number;
    versionSuperseded: number;
    conflictsRejected: number;
    futureEventsExcluded: number;
    consentMissing: number;
    consentRevoked: number;
    duplicateAttemptSubmissions: number;
    orphanResolutions: number;
    resolutionsApplied: number;
    orphanResumes: number;
    rejectedEvents: AnalyticsRejectedEventAudit[];
  };
  cohorts: CohortAnalyticsResult[];
  learners: LearnerAnalyticsResult[];
  reasonCodes: EngagementAnalyticsReasonCode[];
  safety: {
    answerContentIncluded: false;
    personalDataIncluded: false;
    answerKeyIncluded: false;
    rawEventPayloadReturned: false;
    notificationsSent: false;
    consentRequired: true;
  };
}

export function scopeKey(scope: EngagementScope): string {
  return [
    scope.learnerRef,
    scope.professionId,
    scope.grade.gradeId,
    scope.grade.level,
  ].join("|");
}

function cohortKey(scope: EngagementScope): string {
  return [scope.professionId, scope.grade.gradeId, scope.grade.level].join("|");
}

interface EffectiveAttempt extends LearnerAnalyticsAttemptItem {
  timezone: string;
}

interface InternalLearner {
  scope: EngagementScope;
  events: AnalyticsEventInput[];
  eventCounts: Record<string, number>;
  attempts: EffectiveAttempt[];
  submittedAttemptCount: number;
  savedStepKeys: Set<string>;
  resumedStepKeys: Set<string>;
  orphanResumes: number;
  activeDates: Set<string>;
  meaningfulDates: Set<string>;
  repeatedGroups: Array<{ objectiveId: string; code: string; attemptIds: string[] }>;
  repeatedObjectiveIds: Set<string>;
  retentionEntries: Array<{ objectiveId: string; entryAt: string; entryAtMs: number }>;
  funnel: LearnerAnalyticsResult["funnel"];
  rejectedEventAudits: AnalyticsRejectedEventAudit[];
}

interface InternalCounters {
  duplicateAttemptSubmissions: number;
  orphanResolutions: number;
  resolutionsApplied: number;
  orphanResumes: number;
}

function findEffectiveConsent(params: {
  records: AnalyticsConsentRecord[];
  learnerRef: string;
  eventMs: number;
  computedAtMs: number;
}): "granted" | "revoked" | "missing" {
  const records = params.records
    .filter((record) => record.learnerRef === params.learnerRef)
    .filter((record) => isoToMs(record.effectiveAt) <= params.computedAtMs)
    .sort((left, right) =>
      compareByKeys(
        left,
        right,
        [
          (item) => isoToMs(item.effectiveAt),
          (item) => item.consentVersion,
          (item) => item.status === "revoked" ? 1 : 0,
          (item) => item.consentId,
        ],
      ),
    );
  let effective: AnalyticsConsentRecord | null = null;
  for (const record of records) {
    if (isoToMs(record.effectiveAt) <= params.eventMs) effective = record;
  }
  if (!effective) return "missing";
  return effective.status === "granted" ? "granted" : "revoked";
}

interface EventDedupResult {
  accepted: AnalyticsEventInput[];
  duplicatesCollapsed: number;
  versionSuperseded: number;
  conflictsRejected: number;
  rejectedEvents: AnalyticsRejectedEventAudit[];
}

function deduplicateEvents(events: AnalyticsEventInput[]): EventDedupResult {
  const grouped = new Map<string, AnalyticsEventInput[]>();
  for (const event of events) {
    const key = `${scopeKey(event.scope)}|${event.eventId}`;
    const list = grouped.get(key) ?? [];
    list.push(event);
    grouped.set(key, list);
  }
  const accepted: AnalyticsEventInput[] = [];
  let duplicatesCollapsed = 0;
  let versionSuperseded = 0;
  let conflictsRejected = 0;
  const rejectedEvents: AnalyticsRejectedEventAudit[] = [];
  for (const key of [...grouped.keys()].sort(compareStrings)) {
    const group = grouped.get(key)!;
    const byVersion = new Map<number, AnalyticsEventInput[]>();
    for (const event of group) {
      const list = byVersion.get(event.eventVersion) ?? [];
      list.push(event);
      byVersion.set(event.eventVersion, list);
    }
    let conflict = false;
    for (const [version, versionGroup] of [...byVersion.entries()].sort((a, b) => a[0] - b[0])) {
      const distinct = new Set(versionGroup.map((item) => canonicalJson(item)));
      if (distinct.size > 1) {
        conflict = true;
        conflictsRejected += versionGroup.length;
        rejectedEvents.push({
          eventId: versionGroup[0]!.eventId,
          eventVersion: version,
          scopeKey: scopeKey(versionGroup[0]!.scope),
          reasonCode: "EVENT_VERSION_CONFLICT",
        });
        break;
      }
      if (versionGroup.length > 1) duplicatesCollapsed += versionGroup.length - 1;
    }
    if (conflict) continue;
    const versions = [...byVersion.keys()].sort((a, b) => b - a);
    const highest = versions[0]!;
    for (const version of versions.slice(1)) {
      versionSuperseded += byVersion.get(version)!.length;
    }
    accepted.push(byVersion.get(highest)![0]!);
  }
  return {
    accepted: accepted.sort((left, right) =>
      compareByKeys(
        left,
        right,
        [
          (item) => scopeKey(item.scope),
          (item) => isoToMs(item.occurredAt),
          (item) => item.eventId,
        ],
      ),
    ),
    duplicatesCollapsed,
    versionSuperseded,
    conflictsRejected,
    rejectedEvents: rejectedEvents.sort((left, right) =>
      compareByKeys(
        left,
        right,
        [
          (item) => item.scopeKey,
          (item) => item.eventId,
          (item) => item.eventVersion,
          (item) => item.reasonCode,
        ],
      ),
    ),
  };
}

function emptyClassificationCounts(): Record<AttemptClassification, number> {
  return {
    independent: 0,
    transfer: 0,
    assisted: 0,
    awaiting_expert: 0,
    failed: 0,
    invalid_response: 0,
    draft: 0,
    unverified: 0,
  };
}

function buildLearner(params: {
  scope: EngagementScope;
  events: AnalyticsEventInput[];
  counters: InternalCounters;
}): InternalLearner {
  const { scope, events, counters } = params;
  const eventCounts: Record<string, number> = {};
  const sortedEvents = [...events].sort((left, right) =>
    compareByKeys(
      left,
      right,
      [(item) => isoToMs(item.occurredAt), (item) => item.eventId],
    ),
  );
  for (const event of sortedEvents) {
    eventCounts[event.eventType] = (eventCounts[event.eventType] ?? 0) + 1;
  }

  const submittedByAttemptId = new Map<string, AnalyticsEventInput[]>();
  const resolvedByAttemptId = new Map<string, AnalyticsEventInput[]>();
  for (const event of sortedEvents) {
    if (event.eventType === "attempt_submitted") {
      const list = submittedByAttemptId.get(event.attemptId) ?? [];
      list.push(event);
      submittedByAttemptId.set(event.attemptId, list);
    } else if (event.eventType === "attempt_resolved") {
      const list = resolvedByAttemptId.get(event.attemptId) ?? [];
      list.push(event);
      resolvedByAttemptId.set(event.attemptId, list);
    }
  }

  const submissions: Array<Extract<AnalyticsEventInput, { eventType: "attempt_submitted" }>> = [];
  for (const attemptId of [...submittedByAttemptId.keys()].sort(compareStrings)) {
    const list = [...submittedByAttemptId.get(attemptId)!].sort((left, right) =>
      compareByKeys(
        left,
        right,
        [
          (item) => isoToMs(item.occurredAt),
          (item) => item.eventVersion,
          (item) => item.eventId,
        ],
      ),
    );
    if (list.length > 1) counters.duplicateAttemptSubmissions += list.length - 1;
    const first = list[0]!;
    if (first.eventType === "attempt_submitted") submissions.push(first);
  }

  const effectiveAttempts: EffectiveAttempt[] = [];
  for (const submission of submissions) {
    const resolutions = [...(resolvedByAttemptId.get(submission.attemptId) ?? [])].sort(
      (left, right) =>
        compareByKeys(
          left,
          right,
          [(item) => isoToMs(item.occurredAt), (item) => item.eventId],
        ),
    );
    const resolution = resolutions.length > 0 ? resolutions[resolutions.length - 1]! : null;
    let status = submission.status;
    const effectiveAt = submission.occurredAt;
    let resolutionApplied = false;
    if (
      (submission.status === "pending_expert" || submission.status === "pending_review") &&
      resolution &&
      resolution.eventType === "attempt_resolved" &&
      isoToMs(resolution.occurredAt) >= isoToMs(submission.occurredAt)
    ) {
      resolutionApplied = true;
      counters.resolutionsApplied += 1;

      status = resolution.resolution === "confirmed" ? "passed" : "failed";
    }
    const classification = classifyAttempt({
      status,
      supportLevel: submission.supportLevel,
      hintsUsed: submission.hintsUsed,
      variantKind: submission.variantKind,
      contextId: submission.contextId,
      baseContextId: submission.baseContextId,
    });
    effectiveAttempts.push({
      attemptId: submission.attemptId,
      taskId: submission.taskId,
      taskVersion: submission.taskVersion,
      objectiveId: submission.objectiveId,
      objectiveVersion: submission.objectiveVersion,
      contextId: submission.contextId,
      baseContextId: submission.baseContextId,
      variantKind: submission.variantKind,
      attemptNumber: submission.attemptNumber,
      status,
      supportLevel: submission.supportLevel,
      hintsUsed: submission.hintsUsed,
      errorCodes: [...new Set(submission.errorCodes)].sort(compareStrings),
      classification: classification.classification,
      successConfirmed: classification.successConfirmed,
      errorEligible: classification.errorEligible && submission.errorCodes.length > 0,
      transferContextValid: classification.transferContextValid,
      effectiveAt,
      effectiveAtMs: isoToMs(effectiveAt),
      resolutionApplied,
      reasonCodes: classification.reasonCodes,
      timezone: submission.timezone,
    });
  }
  effectiveAttempts.sort((left, right) =>
    compareByKeys(
      left,
      right,
      [
        (item) => item.effectiveAtMs,
        (item) => item.attemptId,
      ],
    ),
  );
  for (const resolutionAttemptId of [...resolvedByAttemptId.keys()].sort(compareStrings)) {
    if (!submittedByAttemptId.has(resolutionAttemptId)) {
      counters.orphanResolutions += 1;
    }
  }

  type DraftEvent = Extract<AnalyticsEventInput, { eventType: "draft_saved" | "draft_resumed" }>;
  const stepKey = (e: DraftEvent) => JSON.stringify([
    e.objectiveId, e.objectiveVersion, e.taskId, e.taskVersion, e.contextId, e.variantKind,
    e.savedStep.stepId, e.savedStep.stepIndex, e.savedStep.totalSteps,
  ]);
  // Count each step once, but allow a resume to reference any prior save.
  const savedByKey = new Map<string, Map<string, number>>();
  for (const event of sortedEvents) {
    if (event.eventType !== "draft_saved") continue;
    const key = stepKey(event);
    const saves = savedByKey.get(key) ?? new Map<string, number>();
    saves.set(event.eventId, isoToMs(event.occurredAt));
    savedByKey.set(key, saves);
  }
  const resumedKeys = new Set<string>();
  let orphanResumes = 0;
  for (const resume of sortedEvents) {
    if (resume.eventType !== "draft_resumed") continue;
    const key = stepKey(resume);
    const saves = savedByKey.get(key);
    const savedAt = resume.draftSavedEventId
      ? saves?.get(resume.draftSavedEventId)
      : saves?.values().next().value;
    const matches = savedAt !== undefined && savedAt <= isoToMs(resume.occurredAt);
    if (matches) {
      resumedKeys.add(key);
    } else {
      orphanResumes += 1;
    }
  }
  counters.orphanResumes += orphanResumes;

  const activeDates = new Set<string>();
  for (const event of sortedEvents) {
    if (event.eventType === "attempt_resolved" || event.eventType === "achievement_issued") continue;
    if (event.eventType === "attempt_submitted" && submittedByAttemptId.get(event.attemptId)?.[0] !== event) continue;
    activeDates.add(localDateKey(event.occurredAt, event.timezone));
  }
  const meaningfulDates = new Set<string>();
  for (const attempt of effectiveAttempts) {
    if (attempt.successConfirmed) {
      meaningfulDates.add(localDateKey(attempt.effectiveAt, attempt.timezone));
    }
  }

  const repeatedGroups = findRepeatedErrorGroups(
    effectiveAttempts
      .filter((attempt) => attempt.errorEligible)
      .map((attempt) => ({
        attemptId: attempt.attemptId,
        objectiveId: attempt.objectiveId,
        errorCodes: attempt.errorCodes,
        errorEligible: attempt.errorEligible,
        occurredAtMs: attempt.effectiveAtMs,
      })),
  );
  const repeatedObjectiveIds = new Set(repeatedGroups.map((group) => group.objectiveId));

  const earliestByObjective = new Map<string, EffectiveAttempt>();
  for (const attempt of effectiveAttempts) {
    if (!attempt.successConfirmed) continue;
    const current = earliestByObjective.get(attempt.objectiveId);
    if (
      !current ||
      compareByKeys(
        attempt,
        current,
        [
          (item) => item.effectiveAtMs,
          (item) => item.attemptId,
        ],
      ) < 0
    ) {
      earliestByObjective.set(attempt.objectiveId, attempt);
    }
  }
  const retentionEntries = [...earliestByObjective.entries()]
    .map(([objectiveId, attempt]) => ({
      objectiveId,
      entryAt: attempt.effectiveAt,
      entryAtMs: attempt.effectiveAtMs,
    }))
    .sort((left, right) => compareStrings(left.objectiveId, right.objectiveId));

  // Only a matching opening establishes a funnel path. Preserve all
  // submissions for learning quality even when the opening was lost.
  const taskKey = (e: Pick<EffectiveAttempt, "objectiveId" | "objectiveVersion" |
    "taskId" | "taskVersion" | "contextId" | "variantKind">) =>
    JSON.stringify([e.objectiveId, e.objectiveVersion, e.taskId, e.taskVersion, e.contextId, e.variantKind]);
  const firstOpen = new Map<string, number>();
  for (const e of sortedEvents) {
    if (e.eventType !== "task_opened") continue;
    const key = taskKey(e);
    if (!firstOpen.has(key)) firstOpen.set(key, isoToMs(e.occurredAt));
  }
  const linked = effectiveAttempts.filter(a =>
    (firstOpen.get(taskKey(a)) ?? Infinity) <= a.effectiveAtMs);
  const submitted = linked.length > 0;
  const independentPassed = linked.some(a => a.successConfirmed);
  const practice = linked.filter(a => a.successConfirmed &&
    a.classification === "independent" && a.variantKind !== "transfer");
  const practiceIndependentPassed = practice.length > 0;
  // Transfer has a new task/context by design. Require a previous
  // independent solution of the same version of the objective.
  const transferPassed = effectiveAttempts.some(t => t.classification === "transfer" &&
    practice.some(p => p.objectiveId === t.objectiveId &&
      p.objectiveVersion === t.objectiveVersion && p.effectiveAtMs < t.effectiveAtMs));

  return {
    scope,
    events: sortedEvents,
    eventCounts,
    attempts: effectiveAttempts,
    submittedAttemptCount: submissions.length,
    savedStepKeys: new Set(savedByKey.keys()),
    resumedStepKeys: resumedKeys,
    orphanResumes,
    activeDates,
    meaningfulDates,
    repeatedGroups,
    repeatedObjectiveIds,
    retentionEntries,
    funnel: {
      entered: (eventCounts.task_opened ?? 0) > 0,
      submitted,
      practiceIndependentPassed,
      independentPassed,
      transferPassed,
    },
    rejectedEventAudits: [],
  };
}

function toLearnerResult(learner: InternalLearner): LearnerAnalyticsResult {
  const counts = emptyClassificationCounts();
  for (const attempt of learner.attempts) counts[attempt.classification] += 1;
  const items: LearnerAnalyticsAttemptItem[] = learner.attempts.map((attempt) => ({
    attemptId: attempt.attemptId,
    taskId: attempt.taskId,
    taskVersion: attempt.taskVersion,
    objectiveId: attempt.objectiveId,
    objectiveVersion: attempt.objectiveVersion,
    contextId: attempt.contextId,
    baseContextId: attempt.baseContextId,
    variantKind: attempt.variantKind,
    attemptNumber: attempt.attemptNumber,
    status: attempt.status,
    supportLevel: attempt.supportLevel,
    hintsUsed: attempt.hintsUsed,
    errorCodes: [...attempt.errorCodes],
    classification: attempt.classification,
    successConfirmed: attempt.successConfirmed,
    errorEligible: attempt.errorEligible,
    transferContextValid: attempt.transferContextValid,
    effectiveAt: attempt.effectiveAt,
    effectiveAtMs: attempt.effectiveAtMs,
    resolutionApplied: attempt.resolutionApplied,
    reasonCodes: [...attempt.reasonCodes],
  }));
  const reasonCodes: EngagementAnalyticsReasonCode[] = [];
  if (learner.attempts.some((attempt) => attempt.classification === "assisted")) {
    reasonCodes.push("ASSISTED_NOT_SUCCESS");
  }
  if (learner.attempts.some((attempt) => attempt.classification === "awaiting_expert")) {
    reasonCodes.push("AWAITING_EXPERT_NOT_SUCCESS");
  }
  if (learner.repeatedGroups.length > 0) reasonCodes.push("REPEATED_ERROR");
  if (learner.savedStepKeys.size > 0 && learner.resumedStepKeys.size === 0) {
    reasonCodes.push("DRAFT_NOT_RETURNED");
  }
  if (learner.resumedStepKeys.size > 0) reasonCodes.push("DRAFT_RETURNED");
  if (learner.repeatedGroups.length === 0 && learner.attempts.some((item) => item.errorEligible)) {
    reasonCodes.push("NO_REPEATED_ERROR");
  }
  if (reasonCodes.length === 0) reasonCodes.push("NO_DATA");
  return {
    scope: {
      learnerRef: learner.scope.learnerRef,
      professionId: learner.scope.professionId,
      grade: { ...learner.scope.grade },
    },
    acceptedEventCount: learner.events.length,
    eventCounts: { ...learner.eventCounts },
    funnel: { ...learner.funnel },
    draftReturn: {
      savedSteps: learner.savedStepKeys.size,
      resumedSteps: learner.resumedStepKeys.size,
      orphanResumes: learner.orphanResumes,
    },
    activity: {
      activeDays: learner.activeDates.size,
      meaningfulActiveDays: learner.meaningfulDates.size,
      activeDates: [...learner.activeDates].sort(compareStrings),
      meaningfulDates: [...learner.meaningfulDates].sort(compareStrings),
    },
    attempts: {
      submittedAttempts: learner.submittedAttemptCount,
      successConfirmed: learner.attempts.filter((attempt) => attempt.successConfirmed).length,
      counts,
      items,
    },
    repeatedErrors: {
      repeatedObjectiveIds: [...learner.repeatedObjectiveIds].sort(compareStrings),
      groups: learner.repeatedGroups.map((group) => ({
        objectiveId: group.objectiveId,
        code: group.code,
        attemptIds: [...group.attemptIds],
      })),
    },
    retentionEntries: learner.retentionEntries.map((entry) => ({ ...entry })),
    reasonCodes: [...new Set(reasonCodes)].sort(compareStrings),
  };
}

function retentionWindowForEntry(params: {
  entryMs: number;
  attempts: EffectiveAttempt[];
  computedAtMs: number;
  window: (typeof RETENTION_WINDOWS)[number];
}) {
  const startMs = params.entryMs + params.window.startDay * DAY_MS;
  const endMs = params.entryMs + params.window.endDay * DAY_MS;
  if (params.computedAtMs < endMs) {
    return { mature: false, outcome: "immature" as const };
  }
  const inWindow = params.attempts.filter(
    (attempt) => attempt.effectiveAtMs >= startMs && attempt.effectiveAtMs < endMs,
  );
  const meaningful = inWindow.some((attempt) => attempt.successConfirmed);
  if (meaningful) return { mature: true, outcome: "meaningful" as const };
  if (inWindow.some((attempt) => attempt.classification === "awaiting_expert")) {
    return { mature: true, outcome: "awaiting_expert" as const };
  }
  if (inWindow.some((attempt) => attempt.classification === "assisted")) {
    return { mature: true, outcome: "assisted" as const };
  }
  if (inWindow.some((attempt) => attempt.classification === "failed")) {
    return { mature: true, outcome: "failed" as const };
  }
  return { mature: true, outcome: "no_data" as const };
}

function buildCohort(params: {
  cohort: { professionId: string; gradeId: string; gradeLevel: number };
  learners: InternalLearner[];
  computedAtMs: number;
}): CohortAnalyticsResult {
  const { cohort, learners, computedAtMs } = params;
  const learnerCount = learners.length;
  const enteredLearners = learners.filter((item) => item.funnel.entered).length;
  const submittedLearners = learners.filter((item) => item.funnel.submitted).length;
  const practiceIndependentPassedLearners = learners.filter(
    (item) => item.funnel.practiceIndependentPassed,
  ).length;
  const independentPassedLearners = learners.filter((item) => item.funnel.independentPassed).length;
  const practiceThenTransferLearners = learners.filter(
    (item) => item.funnel.practiceIndependentPassed && item.funnel.transferPassed,
  ).length;


  const draftSavedLearners = learners.filter((item) => item.savedStepKeys.size > 0).length;
  const draftResumedLearners = learners.filter((item) => item.resumedStepKeys.size > 0).length;
  const savedSteps = learners.reduce((sum, item) => sum + item.savedStepKeys.size, 0);
  const resumedSteps = learners.reduce((sum, item) => sum + item.resumedStepKeys.size, 0);

  const activeLearners = learners.filter((item) => item.activeDates.size > 0).length;
  const meaningfulActiveLearners = learners.filter((item) => item.meaningfulDates.size > 0).length;
  const totalActiveDays = learners.reduce((sum, item) => sum + item.activeDates.size, 0);
  const totalMeaningfulActiveDays = learners.reduce(
    (sum, item) => sum + item.meaningfulDates.size,
    0,
  );

  const allAttempts = learners.flatMap((item) => item.attempts);
  const errorEligible = allAttempts.filter(
    (attempt) => attempt.errorEligible && attempt.errorCodes.length > 0,
  );
  const learnersWithErrorAttempts = learners.filter((item) =>
    item.attempts.some((attempt) => attempt.errorEligible && attempt.errorCodes.length > 0),
  ).length;
  const learnersWithRepeatedError = learners.filter((item) => item.repeatedGroups.length > 0).length;
  const repeatedGroupMap = new Map<
    string,
    { objectiveId: string; code: string; learners: Set<string>; attempts: Set<string> }
  >();
  for (const learner of learners) {
    for (const group of learner.repeatedGroups) {
      const key = `${group.objectiveId}|${group.code}`;
      const entry = repeatedGroupMap.get(key) ?? {
        objectiveId: group.objectiveId,
        code: group.code,
        learners: new Set<string>(),
        attempts: new Set<string>(),
      };
      entry.learners.add(learner.scope.learnerRef);
      for (const attemptId of group.attemptIds) entry.attempts.add(attemptId);
      repeatedGroupMap.set(key, entry);
    }
  }
  const repeatedGroups = [...repeatedGroupMap.values()]
    .map((entry) => ({
      objectiveId: entry.objectiveId,
      code: entry.code,
      learnerCount: entry.learners.size,
      attemptCount: entry.attempts.size,
    }))
    .sort((left, right) =>
      compareByKeys(
        left,
        right,
        [
          (item) => item.objectiveId,
          (item) => item.code,
        ],
      ),
    );

  const submittedTransferAttempts = allAttempts.filter(
    (attempt) => attempt.variantKind === "transfer",
  ).length;
  const sameContextRejected = allAttempts.filter(
    (attempt) =>
      attempt.variantKind === "transfer" &&
      !attempt.transferContextValid &&
      attempt.classification !== "invalid_response",
  ).length;
  const validTransferAttempts = allAttempts.filter(
    (attempt) => attempt.variantKind === "transfer" && attempt.transferContextValid,
  );
  const independentTransferAttempts = validTransferAttempts.filter(
    (attempt) =>
      attempt.supportLevel === "independent" &&
      attempt.hintsUsed === 0 &&
      (attempt.classification === "transfer" || attempt.classification === "failed"),
  );
  const confirmedTransfers = independentTransferAttempts.filter(
    (attempt) => attempt.classification === "transfer",
  ).length;
  const failedTransfers = independentTransferAttempts.filter(
    (attempt) => attempt.classification === "failed",
  ).length;
  const assistedTransferAttempts = validTransferAttempts.filter(
    (attempt) => attempt.classification === "assisted",
  ).length;
  const awaitingExpertTransferAttempts = validTransferAttempts.filter(
    (attempt) => attempt.classification === "awaiting_expert",
  ).length;

  const practiceIndependentAttempts = allAttempts.filter(
    (attempt) =>
      attempt.variantKind !== "transfer" &&
      attempt.supportLevel === "independent" &&
      attempt.hintsUsed === 0 &&
      (attempt.classification === "independent" || attempt.classification === "failed"),
  );
  const practiceIndependentPassed = practiceIndependentAttempts.filter(
    (attempt) => attempt.classification === "independent",
  ).length;
  const practiceIndependentFailed = practiceIndependentAttempts.filter(
    (attempt) => attempt.classification === "failed",
  ).length;

  const retentionWindows: RetentionWindowAnalytics[] = RETENTION_WINDOWS.map((window) => {
    let matureEntries = 0;
    let immatureEntries = 0;
    let noData = 0;
    let meaningfulReturns = 0;
    let assistedReturns = 0;
    let failedReturns = 0;
    let awaitingExpertReturns = 0;
    for (const learner of learners) {
      for (const entry of learner.retentionEntries) {
        const objectiveAttempts = learner.attempts.filter(
          (attempt) => attempt.objectiveId === entry.objectiveId,
        );
        const outcome = retentionWindowForEntry({
          entryMs: entry.entryAtMs,
          attempts: objectiveAttempts,
          computedAtMs,
          window,
        });
        if (!outcome.mature) {
          immatureEntries += 1;
          continue;
        }
        matureEntries += 1;
        if (outcome.outcome === "meaningful") meaningfulReturns += 1;
        else if (outcome.outcome === "assisted") assistedReturns += 1;
        else if (outcome.outcome === "failed") failedReturns += 1;
        else if (outcome.outcome === "awaiting_expert") awaitingExpertReturns += 1;
        else noData += 1;
      }
    }
    const activeReturns =
      meaningfulReturns + assistedReturns + failedReturns + awaitingExpertReturns;
    const reasonCodes: EngagementAnalyticsReasonCode[] = ["RETENTION_HYPOTHESIS"];
    if (immatureEntries > 0) reasonCodes.push("IMMATURE_ENTRY");
    if (matureEntries === 0) reasonCodes.push("INSUFFICIENT_DATA");
    if (noData > 0) reasonCodes.push("NO_DATA_IN_WINDOW");
    if (matureEntries > 0) reasonCodes.push("MATURE_COHORT");
    return {
      windowCode: window.code,
      startDay: window.startDay,
      endDay: window.endDay,
      matureEntries,
      immatureEntries,
      noData,
      meaningfulReturns,
      assistedReturns,
      failedReturns,
      awaitingExpertReturns,
      activeReturns,
      meaningfulReturnRate: metricRate(meaningfulReturns, matureEntries),
      activeReturnRate: metricRate(activeReturns, matureEntries),
      qualityAmongActive: metricRate(meaningfulReturns, activeReturns),
      noDataRate: metricRate(noData, matureEntries),
      reasonCodes: [...new Set(reasonCodes)].sort(compareStrings),
    };
  });

  const reasonCodes: EngagementAnalyticsReasonCode[] = [
    "RETENTION_HYPOTHESIS",
    "LEARNING_QUALITY_SEPARATE",
    "ACTIVITY_SEPARATE_FROM_QUALITY",
    "SCOPE_SEPARATED",
  ];
  const allRates: MetricRate[] = [
    metricRate(submittedLearners, enteredLearners),
    metricRate(independentPassedLearners, submittedLearners),
    metricRate(draftResumedLearners, draftSavedLearners),
    metricRate(
      learnersWithRepeatedError,
      learnersWithErrorAttempts,
    ),
    metricRate(confirmedTransfers, independentTransferAttempts.length),
    metricRate(practiceIndependentPassed, practiceIndependentAttempts.length),
    ...retentionWindows.flatMap((window) => [
      window.meaningfulReturnRate,
      window.activeReturnRate,
      window.qualityAmongActive,
    ]),
  ];
  if (allRates.some((item) => item.status === "insufficient_data")) {
    reasonCodes.push("INSUFFICIENT_DATA");
  }
  if (learnerCount === 0) reasonCodes.push("NO_DATA");
  if (sameContextRejected > 0) reasonCodes.push("TRANSFER_SAME_CONTEXT_REJECTED");
  if (learnersWithRepeatedError > 0) reasonCodes.push("REPEATED_ERROR");
  if (assistedTransferAttempts > 0 || allAttempts.some((item) => item.classification === "assisted")) {
    reasonCodes.push("ASSISTED_NOT_SUCCESS");
  }
  if (allAttempts.some((item) => item.classification === "awaiting_expert")) {
    reasonCodes.push("AWAITING_EXPERT_NOT_SUCCESS");
  }

  return {
    cohort: { ...cohort },
    learnerCount,
    acceptedEventCount: learners.reduce((sum, item) => sum + item.events.length, 0),
    funnel: {
      enteredLearners,
      submittedLearners,
      submittedWithoutMatchingOpenLearners: learners.filter(
        l => l.submittedAttemptCount > 0 && !l.funnel.submitted,
      ).length,
      practiceIndependentPassedLearners,
      independentPassedLearners,
      practiceThenTransferLearners,
      rates: {
        entryToSubmit: metricRate(submittedLearners, enteredLearners),
        entryToIndependent: metricRate(independentPassedLearners, enteredLearners),
        submitToIndependent: metricRate(independentPassedLearners, submittedLearners),
        practiceToTransfer: metricRate(
          practiceThenTransferLearners,
          practiceIndependentPassedLearners,
        ),
      },
    },
    drafts: {
      draftSavedLearners,
      draftResumedLearners,
      savedSteps,
      resumedSteps,
      returnRate: metricRate(draftResumedLearners, draftSavedLearners),
      stepReturnRate: metricRate(resumedSteps, savedSteps),
    },
    activity: {
      activeLearners,
      meaningfulActiveLearners,
      totalActiveDays,
      totalMeaningfulActiveDays,
      meanActiveDays: metricRate(totalActiveDays, activeLearners),
      meanMeaningfulActiveDays: metricRate(totalMeaningfulActiveDays, meaningfulActiveLearners),
    },
    errors: {
      independentFailedAttempts: practiceIndependentFailed,
      errorAttempts: errorEligible.length,
      learnersWithErrorAttempts,
      learnersWithRepeatedError,
      repeatedErrorRate: metricRate(
        learnersWithRepeatedError,
        learnersWithErrorAttempts,
      ),
      repeatedGroups,
    },
    transfer: {
      submittedTransferAttempts,
      independentTransferAttempts: independentTransferAttempts.length,
      confirmedTransfers,
      failedTransfers,
      assistedTransferAttempts,
      awaitingExpertTransferAttempts,
      sameContextRejected,
      transferSuccessRate: metricRate(
        confirmedTransfers,
        independentTransferAttempts.length,
      ),
      practiceIndependentLearners: practiceIndependentPassedLearners,
      transferConfirmedAfterPracticeLearners: practiceThenTransferLearners,
      eligibilityRate: metricRate(
        practiceThenTransferLearners,
        practiceIndependentPassedLearners,
      ),
    },
    retention: {
      hypothesisId: "ds09.2-d1-d7-d30",
      status: "hypothesis",
      matureOnly: true,
      entryMoment: "earliest confirmed independent or transfer success for learner+objective",
      meaningfulReturn: "resolved independent-support pass without hints inside window",
      noDataIsNotFailure: true,
      windows: retentionWindows,
      reasonCodes: ["RETENTION_HYPOTHESIS"],
    },
    learningQuality: {
      submittedAttempts: allAttempts.length,
      practiceIndependentAttempts: practiceIndependentAttempts.length,
      practiceIndependentPassed,
      practiceIndependentFailed,
      independentSuccessRate: metricRate(
        practiceIndependentPassed,
        practiceIndependentAttempts.length,
      ),
      assistedAttempts: allAttempts.filter((item) => item.classification === "assisted").length,
      awaitingExpertAttempts: allAttempts.filter(
        (item) => item.classification === "awaiting_expert",
      ).length,
      invalidResponseAttempts: allAttempts.filter(
        (item) => item.classification === "invalid_response",
      ).length,
      reasonCodes: ["LEARNING_QUALITY_SEPARATE"],
    },
    reasonCodes: [...new Set(reasonCodes)].sort(compareStrings),
  };
}

/**
 * Локальный расчёт аналитики обучения: только агрегаты по областям
 * «участник + профессия + грейд» и когортам «профессия + грейд».
 * Содержимое ответов, эталоны и персональные данные не входят во вход и
 * не возвращаются; события без действующего согласия исключаются.
 */
export function computeLearningAnalytics(
  input: EngagementAnalyticsInput,
): EngagementAnalyticsResult {
  const computedAtMs = isoToMs(input.computedAt);
  // Сначала отсекаем события позже даты расчёта: более поздняя версия
  // события не должна перекрывать уже известную версию в прошлом.
  const timelyEvents: AnalyticsEventInput[] = [];
  const futureRejected: AnalyticsRejectedEventAudit[] = [];
  for (const event of input.events) {
    if (isoToMs(event.occurredAt) > computedAtMs) {
      futureRejected.push({
        eventId: event.eventId,
        eventVersion: event.eventVersion,
        scopeKey: scopeKey(event.scope),
        reasonCode: "EVENT_AFTER_COMPUTED_AT",
      });
    } else {
      timelyEvents.push(event);
    }
  }
  const futureEventsExcluded = futureRejected.length;
  const dedup = deduplicateEvents(timelyEvents);
  const counters: InternalCounters = {
    duplicateAttemptSubmissions: 0,
    orphanResolutions: 0,
    resolutionsApplied: 0,
    orphanResumes: 0,
  };
  const rejectedEvents = [...dedup.rejectedEvents, ...futureRejected];
  let consentMissing = 0;
  let consentRevoked = 0;
  const acceptedEvents: AnalyticsEventInput[] = [];

  for (const event of dedup.accepted) {
    const eventMs = isoToMs(event.occurredAt);
    const consent = findEffectiveConsent({
      records: input.consentRecords,
      learnerRef: event.scope.learnerRef,
      eventMs,
      computedAtMs,
    });
    if (consent === "missing") {
      consentMissing += 1;
      rejectedEvents.push({
        eventId: event.eventId,
        eventVersion: event.eventVersion,
        scopeKey: scopeKey(event.scope),
        reasonCode: "EVENT_CONSENT_MISSING",
      });
      continue;
    }
    if (consent === "revoked") {
      consentRevoked += 1;
      rejectedEvents.push({
        eventId: event.eventId,
        eventVersion: event.eventVersion,
        scopeKey: scopeKey(event.scope),
        reasonCode: "EVENT_CONSENT_REVOKED",
      });
      continue;
    }
    acceptedEvents.push(event);
  }

  const eventsByScope = new Map<string, AnalyticsEventInput[]>();
  for (const event of acceptedEvents) {
    const key = scopeKey(event.scope);
    const list = eventsByScope.get(key) ?? [];
    list.push(event);
    eventsByScope.set(key, list);
  }

  const internalLearners: InternalLearner[] = [];
  for (const key of [...eventsByScope.keys()].sort(compareStrings)) {
    const events = eventsByScope.get(key)!;
    const scope = events[0]!.scope;
    internalLearners.push(buildLearner({ scope, events, counters }));
  }

  const cohortsMap = new Map<string, InternalLearner[]>();
  for (const learner of internalLearners) {
    const key = cohortKey(learner.scope);
    const list = cohortsMap.get(key) ?? [];
    list.push(learner);
    cohortsMap.set(key, list);
  }
  const cohorts = [...cohortsMap.entries()]
    .sort(([left], [right]) => compareStrings(left, right))
    .map(([, learners]) =>
      buildCohort({
        cohort: {
          professionId: learners[0]!.scope.professionId,
          gradeId: learners[0]!.scope.grade.gradeId,
          gradeLevel: learners[0]!.scope.grade.level,
        },
        learners,
        computedAtMs,
      }),
    );

  const reasonCodes: EngagementAnalyticsReasonCode[] = [];
  if (acceptedEvents.length === 0) reasonCodes.push("NO_DATA");
  if (dedup.duplicatesCollapsed > 0) reasonCodes.push("EVENT_DUPLICATE_COLLAPSED");
  if (dedup.versionSuperseded > 0) reasonCodes.push("EVENT_VERSION_SUPERSEDED");
  if (dedup.conflictsRejected > 0) reasonCodes.push("EVENT_VERSION_CONFLICT");
  if (futureEventsExcluded > 0) reasonCodes.push("EVENT_AFTER_COMPUTED_AT");
  if (consentMissing > 0) reasonCodes.push("EVENT_CONSENT_MISSING");
  if (consentRevoked > 0) reasonCodes.push("EVENT_CONSENT_REVOKED");
  if (cohorts.some((cohort) => cohort.reasonCodes.includes("INSUFFICIENT_DATA"))) {
    reasonCodes.push("INSUFFICIENT_DATA");
  }
  reasonCodes.push(
    "RETENTION_HYPOTHESIS",
    "LEARNING_QUALITY_SEPARATE",
    "ACTIVITY_SEPARATE_FROM_QUALITY",
    "SCOPE_SEPARATED",
    "ANSWER_CONTENT_EXCLUDED",
    "PERSONAL_DATA_EXCLUDED",
    "ANSWER_KEY_EXCLUDED",
    "NOTIFICATIONS_DISABLED",
  );

  const result: EngagementAnalyticsResult = {
    resultVersion: ENGAGEMENT_ANALYTICS_RESULT_VERSION,
    policyVersion: ENGAGEMENT_POLICY_VERSION,
    computedAt: input.computedAt,
    synthetic: input.synthetic,
    definitions: {
      scopeSeparation:
        "Расчёты разделены по областям learnerRef+professionId+grade и когортам professionId+grade; пользователи, профессии и грейды не смешиваются.",
      funnel: {
        entered: "Участники с принятым событием task_opened.",
        submitted: "Участники, отправившие решение после открытия того же задания с совпадающими версиями, целью, вариантом и контекстом.",
        independentPassed:
          "Участники с подтверждённым самостоятельным решением или переносом без подсказок.",
        practiceIndependentPassed:
          "Участники с подтверждённым самостоятельным решением не-переноса (практика/диагностика/закрепление).",
        transferPassed: "Участники, подтвердившие перенос в новый контекст после самостоятельного решения по той же версии цели.",
      },
      draftReturn:
        "Возврат к черновику: доля участников, у которых была сохранённая и затем продолженная та же ступень черновика (та же задача/версия/контекст/шаг), от участников с сохранённым черновиком; шаги считаются отдельно.",
      activity:
        "Активность учитывает локальные даты действий ученика. Вердикт и выдача достижения не создают день активности. Осмысленная активность — даты подтверждённых самостоятельных решений/переносов. Активность не равна качеству обучения.",
      repeatedErrors:
        "Повторная ошибка — один код ошибки минимум в двух разных самостоятельных неудачных попытках по цели; попытки с помощью и подсказками ошибками понимания не считаются.",
      transfer:
        "Успешность переноса — подтверждённые самостоятельные переносы в новом контексте, делённые на разрешённые самостоятельные попытки переноса (без помощи и ожидания эксперта); тот же контекст переносом не считается.",
      retention: {
        hypothesisId: "ds09.2-d1-d7-d30",
        status: "hypothesis",
        entryMoment:
          "Вход отсчитывается от отправки первого подтверждённого самостоятельного решения или переноса по паре участник + цель. Вердикт уточняет результат в окне отправки.",
        windowDefinition:
          "Окно Dn — полуинтервал [entry + n*24ч, entry + (n+1)*24ч) от момента входа.",
        matureDefinition:
          "Когорта зрелая для Dn, если computedAt >= entry + (n+1)*24ч; незрелые записи не входят в знаменатель.",
        meaningfulReturn:
          "Осмысленный возврат — подтверждённая самостоятельная попытка без подсказок (решение или перенос) внутри окна; отсутствие попытки — отсутствие данных, не провал.",
        noDataIsNotFailure: true,
        windows: RETENTION_WINDOWS.map((window) => ({
          windowCode: window.code,
          startDay: window.startDay,
          endDay: window.endDay,
        })),
      },
      learningQuality:
        "Качество обучения считается отдельно от ретеншена: успешные самостоятельные попытки, помощь, ожидание эксперта и повторные ошибки не смешиваются с D1/D7/D30.",
      consent: {
        scope: ANALYTICS_CONSENT_SCOPE,
        mode: "event_time",
        required: true,
        contentFieldsStored: [],
      },
    },
    eventProcessing: {
      inputEvents: input.events.length,
      acceptedEvents: acceptedEvents.length,
      duplicatesCollapsed: dedup.duplicatesCollapsed,
      versionSuperseded: dedup.versionSuperseded,
      conflictsRejected: dedup.conflictsRejected,
      futureEventsExcluded,
      consentMissing,
      consentRevoked,
      duplicateAttemptSubmissions: counters.duplicateAttemptSubmissions,
      orphanResolutions: counters.orphanResolutions,
      resolutionsApplied: counters.resolutionsApplied,
      orphanResumes: counters.orphanResumes,
      rejectedEvents: rejectedEvents
        .sort((left, right) =>
          compareByKeys(
            left,
            right,
            [
              (item) => item.scopeKey,
              (item) => item.eventId,
              (item) => item.eventVersion,
              (item) => item.reasonCode,
            ],
          ),
        )
        .slice(0, 100),
    },
    cohorts,
    learners: internalLearners.map(toLearnerResult),
    reasonCodes: [...new Set(reasonCodes)].sort(compareStrings),
    safety: {
      answerContentIncluded: false,
      personalDataIncluded: false,
      answerKeyIncluded: false,
      rawEventPayloadReturned: false,
      notificationsSent: false,
      consentRequired: true,
    },
  };
  assertNoForbiddenOutputKeys(result, "analytics");
  return result;
}

export type AnalyticsResultSafe =
  | { ok: true; result: EngagementAnalyticsResult }
  | { ok: false; issues: string[] };

export function computeLearningAnalyticsSafe(raw: unknown): AnalyticsResultSafe {
  const parsed = parseEngagementAnalyticsInput(raw);
  if (!parsed.ok) return { ok: false, issues: parsed.issues };
  return { ok: true, result: computeLearningAnalytics(parsed.input) };
}

export function analyticsInputWithDefaults(raw: unknown): EngagementAnalyticsInput {
  return engagementAnalyticsInputSchema.parse(raw);
}
