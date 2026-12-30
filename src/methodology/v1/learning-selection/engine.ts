import { objectiveOutputSchema, type ObjectiveOutput, type ProfessionVariant } from "../learning-automation/schemas.ts";
import { CHECK_POLICY_BY_FORMAT } from "../learning-components/constants.ts";
import { toPublicLearningTask } from "../learning-components/public-view.ts";
import type { LearningTaskDefinition, PublicLearningTask } from "../learning-components/types.ts";
import { validateLearningTask } from "../learning-components/validation.ts";
import {
  BRANCH_REASON_CODE,
  SELECTION_DECISION_VERSION,
  SELECTION_POLICY,
  SELECTION_POLICY_VERSION,
  SELECTION_REASON_CODES,
  type SelectionBranch,
  type SelectionOutcome,
  type SelectionReasonCode,
  type TaskVariantKind,
} from "./constants.ts";
import { findPrerequisiteCycles } from "./graph.ts";
import {
  computeObjectiveProgress,
  dueRetentionWindow,
  mapAttemptsToTaskRefs,
  type AttemptTaskRef,
  type ObjectiveProgress,
} from "./history.ts";
import {
  parseSelectionInput,
  selectionDecisionSchema,
  type IntervalPolicy,
  type LearnerGap,
  type SelectionAttempt,
  type SelectionInput,
  type SelectionObjectiveCandidate,
  type SelectionReview,
  type SelectionTaskCandidate,
} from "./schemas.ts";
import {
  canonicalJson,
  compareByKeys,
  compareStrings,
  isoToMs,
  pushUnique,
  roundDays,
  shortHash,
  sortUniqueStrings,
  uniqueStrings,
} from "./utils.ts";

export interface SelectionScoreBreakdown {
  branchPriority: number;
  objectivePriority: number;
  gapBonus: number;
  total: number;
}

export interface SelectedTaskDecision {
  objectiveId: string;
  objectiveVersion: number;
  taskId: string;
  taskVersion: number;
  durationMinutes: number;
  variantKind: TaskVariantKind;
  branch: SelectionBranch;
  componentId: string;
  componentVersion: number;
  publicTask: PublicLearningTask;
  expertReviewRequired: boolean;
  reasonCodes: SelectionReasonCode[];
  priorityScore: number;
  scoreBreakdown: SelectionScoreBreakdown;
  gapsMatched: string[];
  facts: string[];
}

export interface SelectionAuditObjective {
  objectiveId: string;
  objectiveVersion: number;
  decision: "selected" | "alternative" | "excluded" | "pending";
  branch: SelectionBranch | null;
  reasonCodes: SelectionReasonCode[];
  priorityScore: number | null;
  taskId: string | null;
  taskVersion: number | null;
  detailCodes: string[];
}

export interface SelectionAuditTask {
  objectiveId: string;
  objectiveVersion: number;
  taskId: string;
  taskVersion: number;
  variantKind: TaskVariantKind | null;
  durationMinutes: number | null;
  decision: "selected" | "available" | "excluded";
  reasonCodes: SelectionReasonCode[];
  validationCodes: string[];
}

export interface SelectionAuditDuplicate {
  targetKind: "objective" | "task";
  id: string;
  version: number;
  action: "deduplicated" | "conflict";
  count: number;
}

export interface ConfirmedFact {
  code: string;
  statement: string;
  objectiveId?: string;
  taskId?: string;
  attemptId?: string;
  at?: string;
}

export interface HypothesisRecord {
  hypothesisId: string;
  status: "hypothesis";
  statement: string;
  windowsDays?: number[];
}

export interface SelectionDecision {
  resultVersion: typeof SELECTION_DECISION_VERSION;
  policyVersion: typeof SELECTION_POLICY_VERSION;
  computedAt: string;
  synthetic: boolean;
  outcome: SelectionOutcome;
  selected: SelectedTaskDecision | null;
  reasonCodes: SelectionReasonCode[];
  explanation: string;
  audit: {
    policyVersion: typeof SELECTION_POLICY_VERSION;
    objectives: SelectionAuditObjective[];
    tasks: SelectionAuditTask[];
    duplicates: SelectionAuditDuplicate[];
    prerequisites: {
      confirmedEdges: number;
      hypothesisEdges: number;
      cycles: string[][];
      skipped: string[];
      unmet: string[];
      missing: string[];
    };
  };
  evidence: {
    confirmed: ConfirmedFact[];
    hypotheses: HypothesisRecord[];
  };
  unchangedState: {
    selfAssessment: SelectionInput["selfAssessment"] | null;
    grade: SelectionInput["currentGrade"] | null;
    changed: { selfAssessment: false; grade: false };
  };
  safety: {
    answerKeyIncluded: false;
    personalDataIncluded: false;
    unconfirmedMaterialsAllowed: false;
  };
}

export interface SelectionSuccess {
  ok: true;
  decision: SelectionDecision;
}

export interface SelectionFailure {
  ok: false;
  issues: string[];
}

export type SelectionResult = SelectionSuccess | SelectionFailure;

interface ParsedObjectiveEntry {
  kind: "objective";
  index: number;
  objective: ObjectiveOutput;
  gradeId: string;
  gradeLevel: number;
  priority: number;
  canonical: string;
  objectiveId: string;
  version: number;
}

interface InvalidObjectiveEntry {
  kind: "invalid";
  index: number;
  objectiveId: string;
  version: number;
  canonical: string;
  detailCodes: string[];
}

interface ParsedTaskEntry {
  kind: "task";
  index: number;
  objectiveId: string;
  objectiveVersion: number;
  variantKind: TaskVariantKind;
  durationMinutes: number;
  task: LearningTaskDefinition;
  canonical: string;
  taskId: string;
  taskVersion: number;
}

interface InvalidTaskEntry {
  kind: "invalid";
  index: number;
  objectiveId: string;
  objectiveVersion: number;
  variantKind: TaskVariantKind;
  durationMinutes: number;
  taskId: string;
  taskVersion: number;
  canonical: string;
  validationCodes: string[];
  reasonCodes: SelectionReasonCode[];
}

interface ObjectiveEvaluationContext {
  entry: ParsedObjectiveEntry;
  variant: ProfessionVariant | null;
  baseContextId: string;
  progress: ObjectiveProgress;
  notes: SelectionReasonCode[];
  detailCodes: string[];
  gateReasons: SelectionReasonCode[];
}

interface TaskRecord {
  entry: ParsedTaskEntry;
  decision: "selected" | "available" | "excluded";
  reasonCodes: SelectionReasonCode[];
  validationCodes: string[];
}

interface BranchSelection {
  kind: "selectable";
  branch: SelectionBranch;
  task: ParsedTaskEntry;
  reasonCodes: SelectionReasonCode[];
  facts: string[];
  gapsMatched: string[];
  gapBonus: number;
  score: SelectionScoreBreakdown;
}

interface BranchPending {
  kind: "pending";
  branch: "expert_review";
  reasonCodes: SelectionReasonCode[];
  facts: string[];
}

interface BranchExcluded {
  kind: "excluded";
  branch: SelectionBranch | null;
  reasonCodes: SelectionReasonCode[];
  facts: string[];
  terminalMastered: boolean;
}

type BranchEvaluation = BranchSelection | BranchPending | BranchExcluded;

function isReasonCode(value: string): value is SelectionReasonCode {
  return (SELECTION_REASON_CODES as readonly string[]).includes(value);
}

function addReason(list: SelectionReasonCode[], code: SelectionReasonCode): void {
  pushUnique(list, code);
}

function addDetail(list: string[], code: string): void {
  pushUnique(list, code);
}

function rawIdentity(raw: unknown, fallbackPrefix: string, canonical: string): { id: string; version: number } {
  if (raw && typeof raw === "object" && !Array.isArray(raw)) {
    const record = raw as Record<string, unknown>;
    const id =
      typeof record.objectiveId === "string"
        ? record.objectiveId
        : typeof record.taskId === "string"
          ? record.taskId
          : `${fallbackPrefix}-${shortHash(canonical)}`;
    const versionRaw = record.version ?? record.taskVersion;
    const version =
      typeof versionRaw === "number" && Number.isInteger(versionRaw) && versionRaw >= 1
        ? versionRaw
        : 0;
    return { id, version };
  }
  return { id: `${fallbackPrefix}-${shortHash(canonical)}`, version: 0 };
}

function mapValidationCodeToReason(codes: string[]): SelectionReasonCode {
  const versionCodes = new Set([
    "UNKNOWN_REGISTRY_VERSION",
    "UNKNOWN_COMPONENT",
    "UNKNOWN_COMPONENT_VERSION",
    "UNKNOWN_PARAMS_VERSION",
    "UNKNOWN_ANSWER_KEY_VERSION",
    "UNKNOWN_RESPONSE_VERSION",
    "FORMAT_MISMATCH",
  ]);
  return codes.some((code) => versionCodes.has(code))
    ? "TASK_VERSION_INCOMPATIBLE"
    : "TASK_INVALID";
}

function mapBlockingReason(blockingReason: string): SelectionReasonCode | null {
  if (blockingReason === "RIGHTS_UNCONFIRMED") return "MATERIAL_UNCONFIRMED";
  if (blockingReason === "SRC_DISCOVERY_ONLY") return "MATERIAL_DISCOVERY_ONLY";
  if (blockingReason === "SRC_NO_FRAGMENT") return "MATERIAL_FRAGMENT_MISSING";
  if (
    blockingReason === "SRC_NOT_ALLOWED" ||
    blockingReason === "SRC_NO_ACCEPTED_DECISION" ||
    blockingReason === "SRC_CONFLICT"
  ) {
    return "MATERIAL_NOT_ACCEPTED";
  }
  return null;
}

function resolveLatestReview(params: {
  reviews: SelectionReview[];
  targetKind: "objective" | "task";
  targetId: string;
  targetVersion: number;
}): { accepted: boolean; code: SelectionReasonCode | null; review: SelectionReview | null } {
  const matching = params.reviews
    .filter(
      (review) =>
        review.targetKind === params.targetKind &&
        review.targetId === params.targetId &&
        review.targetVersion === params.targetVersion,
    )
    .sort((left, right) => {
      const byTime = isoToMs(left.reviewedAt) - isoToMs(right.reviewedAt);
      if (byTime !== 0) return byTime;
      return compareStrings(left.reviewId, right.reviewId);
    });
  if (matching.length === 0) {
    return { accepted: false, code: "REVIEW_MISSING", review: null };
  }
  const review = matching[matching.length - 1]!;
  if (review.verdict === "accept_pilot") {
    if (!review.independent) {
      return { accepted: false, code: "REVIEW_NOT_INDEPENDENT", review };
    }
    return { accepted: true, code: null, review };
  }
  if (review.verdict === "revise") {
    return { accepted: false, code: "REVIEW_REVISE", review };
  }
  if (review.verdict === "reject") {
    return { accepted: false, code: "REVIEW_REJECTED", review };
  }
  return { accepted: false, code: "REVIEW_SENT_TO_HUMAN", review };
}

function evaluateTaskReasons(params: {
  entry: ParsedTaskEntry;
  input: SelectionInput;
  objectiveContext: ObjectiveEvaluationContext | null;
  knownObjectiveIds: Set<string>;
  reviews: SelectionReview[];
}): SelectionReasonCode[] {
  const reasons: SelectionReasonCode[] = [];
  const { entry, input } = params;
  if (!params.objectiveContext) {
    addReason(
      reasons,
      params.knownObjectiveIds.has(entry.objectiveId)
        ? "TASK_OBJECTIVE_VERSION_MISMATCH"
        : "TASK_OBJECTIVE_MISMATCH",
    );
  } else if (params.objectiveContext.entry.version !== entry.objectiveVersion) {
    addReason(reasons, "TASK_OBJECTIVE_VERSION_MISMATCH");
  } else {
    const baseContextId = params.objectiveContext.baseContextId;
    if (entry.task.context.professionId !== input.professionId) {
      addReason(reasons, "TASK_PROFESSION_MISMATCH");
    }
    if (entry.variantKind === "diagnostic" || entry.variantKind === "practice") {
      if (entry.task.context.contextId !== baseContextId) {
        addReason(reasons, "TASK_CONTEXT_MISMATCH");
      }
    } else if (entry.variantKind === "transfer") {
      if (entry.task.context.contextId === baseContextId) {
        addReason(reasons, "TRANSFER_CONTEXT_NOT_NEW");
      }
    }
  }
  if (entry.task.context.professionId !== input.professionId) {
    addReason(reasons, "TASK_PROFESSION_MISMATCH");
  }
  const review = resolveLatestReview({
    reviews: params.reviews,
    targetKind: "task",
    targetId: entry.taskId,
    targetVersion: entry.taskVersion,
  });
  if (review.code) addReason(reasons, review.code);
  if (entry.durationMinutes > input.availableTimeMinutes) {
    addReason(reasons, "TASK_TOO_LONG");
  }
  return uniqueStrings(reasons) as SelectionReasonCode[];
}

function evaluateObjectiveGates(params: {
  entry: ParsedObjectiveEntry;
  input: SelectionInput;
  reviews: SelectionReview[];
}): {
  variant: ProfessionVariant | null;
  baseContextId: string;
  reasons: SelectionReasonCode[];
  notes: SelectionReasonCode[];
  detailCodes: string[];
} {
  const reasons: SelectionReasonCode[] = [];
  const notes: SelectionReasonCode[] = [];
  const detailCodes: string[] = [];
  const { entry, input } = params;
  const variant =
    entry.objective.professionVariants.find(
      (item) => item.professionId === input.professionId,
    ) ?? null;
  if (!variant) addReason(reasons, "PROFESSION_MISMATCH");
  if (
    entry.gradeId !== input.targetGrade.gradeId ||
    entry.gradeLevel !== input.targetGrade.level
  ) {
    addReason(reasons, "GRADE_MISMATCH");
  }
  if (
    entry.objective.status !== "draft" &&
    entry.objective.status !== "ready_for_review" &&
    entry.objective.status !== "accepted_pilot"
  ) {
    addReason(reasons, "OBJECTIVE_NOT_READY");
  }

  for (const evidence of entry.objective.sourceEvidence) {
    if (evidence.rightsState !== "confirmed") addReason(reasons, "MATERIAL_UNCONFIRMED");
    if (String(evidence.reviewDecision).toLowerCase().includes("discovery")) {
      addReason(reasons, "MATERIAL_DISCOVERY_ONLY");
    } else if (evidence.reviewDecision !== "accepted") {
      addReason(reasons, "MATERIAL_NOT_ACCEPTED");
    }
    if (!evidence.quote || !evidence.locator || !evidence.retrievedAt || !evidence.supports) {
      addReason(reasons, "MATERIAL_FRAGMENT_MISSING");
    }
    addDetail(detailCodes, `source:${evidence.sourceId}`);
  }
  if (entry.objective.blockingReasons.length > 0) {
    addReason(reasons, "OBJECTIVE_BLOCKED");
    for (const blocker of entry.objective.blockingReasons) {
      addDetail(detailCodes, `blocking:${blocker}`);
      const mapped = mapBlockingReason(blocker);
      if (mapped) addReason(reasons, mapped);
    }
  }
  if (!input.synthetic) {
    const hasPlaceholder =
      entry.objective.idStatus === "project_placeholder" ||
      entry.objectiveId.startsWith("PRJ-") ||
      entry.objective.knowledgeIds.some((id) => id.startsWith("PRJ-")) ||
      entry.objective.skillBindings.some(
        (binding) =>
          binding.idStatus === "project_placeholder" ||
          Boolean(binding.proposedId?.startsWith("PRJ-")),
      );
    if (hasPlaceholder) addReason(reasons, "PLACEHOLDER_ID_NOT_ALLOWED");
  } else if (
    entry.objective.idStatus === "project_placeholder" ||
    entry.objectiveId.startsWith("PRJ-")
  ) {
    addReason(notes, "PROJECT_PLACEHOLDER_ALLOWED_IN_FIXTURE");
  }
  if (input.synthetic) addReason(notes, "SYNTHETIC_FIXTURE");

  const review = resolveLatestReview({
    reviews: params.reviews,
    targetKind: "objective",
    targetId: entry.objectiveId,
    targetVersion: entry.version,
  });
  if (review.code) addReason(reasons, review.code);
  if (review.accepted) addReason(notes, "REVIEW_ACCEPTED");
  if (entry.objective.sourceEvidence.length > 0 && reasons.every((code) =>
    ![
      "MATERIAL_UNCONFIRMED",
      "MATERIAL_NOT_ACCEPTED",
      "MATERIAL_DISCOVERY_ONLY",
      "MATERIAL_FRAGMENT_MISSING",
    ].includes(code)
  )) {
    addReason(notes, "CONFIRMED_MATERIALS");
  }
  return {
    variant,
    baseContextId: variant?.contextId ?? entry.objective.professionVariants[0]?.contextId ?? "",
    reasons: uniqueStrings(reasons) as SelectionReasonCode[],
    notes: uniqueStrings(notes) as SelectionReasonCode[],
    detailCodes,
  };
}

function tasksForKind(
  taskRecords: TaskRecord[],
  objectiveId: string,
  objectiveVersion: number,
  kind: TaskVariantKind,
): TaskRecord[] {
  return taskRecords
    .filter(
      (record) =>
        record.decision === "available" &&
        record.reasonCodes.length === 0 &&
        record.entry.objectiveId === objectiveId &&
        record.entry.objectiveVersion === objectiveVersion &&
        record.entry.variantKind === kind,
    )
    .sort((left, right) =>
      compareByKeys(
        left,
        right,
        [
          (item) => item.entry.durationMinutes,
          (item) => item.entry.taskId,
          (item) => -item.entry.taskVersion,
        ],
      ),
    );
}

function pickTask(params: {
  taskRecords: TaskRecord[];
  objectiveId: string;
  objectiveVersion: number;
  kind: TaskVariantKind;
  preferredDifferentTaskId?: string;
}): TaskRecord | null {
  const pool = tasksForKind(
    params.taskRecords,
    params.objectiveId,
    params.objectiveVersion,
    params.kind,
  );
  if (pool.length === 0) return null;
  const sorted = [...pool].sort((left, right) => {
    const leftDifferent =
      params.preferredDifferentTaskId && left.entry.taskId !== params.preferredDifferentTaskId ? 1 : 0;
    const rightDifferent =
      params.preferredDifferentTaskId && right.entry.taskId !== params.preferredDifferentTaskId ? 1 : 0;
    if (leftDifferent !== rightDifferent) return rightDifferent - leftDifferent;
    return compareByKeys(
      left,
      right,
      [
        (item) => item.entry.durationMinutes,
        (item) => item.entry.taskId,
        (item) => -item.entry.taskVersion,
      ],
    );
  });
  return sorted[0] ?? null;
}

function countTasksForObjective(
  taskRecords: TaskRecord[],
  objectiveId: string,
  objectiveVersion: number,
): { admitted: number; tooLong: number; timeBlocked: number; anyTasks: number } {
  const records = taskRecords.filter(
    (record) =>
      record.entry.objectiveId === objectiveId &&
      record.entry.objectiveVersion === objectiveVersion,
  );
  return {
    anyTasks: records.length,
    admitted: records.filter(
      (record) => record.decision === "available" && record.reasonCodes.length === 0,
    ).length,
    tooLong: records.filter((record) => record.reasonCodes.includes("TASK_TOO_LONG")).length,
    timeBlocked: records.filter(
      (record) =>
        record.reasonCodes.length > 0 &&
        record.reasonCodes.every((code) => code === "TASK_TOO_LONG"),
    ).length,
  };
}

function branchSuffixForKind(
  kind: TaskVariantKind,
  taskRecords: TaskRecord[],
  objectiveId: string,
  objectiveVersion: number,
): SelectionReasonCode {
  if (kind === "transfer") {
    return "TRANSFER_TASK_UNAVAILABLE";
  }
  if (kind === "retention") {
    return "CONSOLIDATION_TASK_UNAVAILABLE";
  }
  if (kind === "diagnostic") {
    return "DIAGNOSTIC_TASK_UNAVAILABLE";
  }
  if (countTasksForObjective(taskRecords, objectiveId, objectiveVersion).anyTasks === 0) {
    return "NO_TASKS_FOR_OBJECTIVE";
  }
  return "PRACTICE_TASK_UNAVAILABLE";
}

function evaluateBranch(params: {
  context: ObjectiveEvaluationContext;
  taskRecords: TaskRecord[];
  input: SelectionInput;
  intervalPolicy: IntervalPolicy;
  computedAtMs: number;
}): BranchEvaluation {
  const { context, taskRecords, input, computedAtMs } = params;
  const { entry, progress } = context;
  const objectiveId = entry.objectiveId;
  const objectiveVersion = entry.version;
  const extraNotes: SelectionReasonCode[] = [];
  const facts: string[] = [];
  const windowsDays = [...params.intervalPolicy.windowsDays].sort((a, b) => a - b);
  const minWindowDays = windowsDays[0] ?? 1;
  const kindLabel: Record<TaskVariantKind, string> = {
    diagnostic: "диагностическую попытку",
    practice: "практику",
    transfer: "перенос",
    retention: "закрепление",
  };

  const drafts = progress.latestDraft;
  const latestResolved = progress.latestResolvedAttempt;
  const latestDraftIsCurrent =
    drafts !== null && (!latestResolved || drafts.timeMs >= latestResolved.timeMs);
  if (latestDraftIsCurrent) {
    const draftTask = taskRecords.find(
      (record) =>
        record.decision === "available" &&
        record.reasonCodes.length === 0 &&
        record.entry.taskId === drafts.attempt.taskId &&
        record.entry.taskVersion === drafts.attempt.taskVersion &&
        record.entry.objectiveId === objectiveId &&
        record.entry.objectiveVersion === objectiveVersion,
    );
    if (draftTask) {
      const branch = "resume_draft" as const;
      const reasons: SelectionReasonCode[] = [BRANCH_REASON_CODE[branch], "DRAFT_RESUMED"];
      facts.push(
        `Черновик попытки ${drafts.attempt.attemptId} по заданию ${drafts.attempt.taskId} (версия ${drafts.attempt.taskVersion}) не отправлен.`,
      );
      return {
        kind: "selectable",
        branch,
        task: draftTask.entry,
        reasonCodes: reasons,
        facts,
        gapsMatched: [],
        gapBonus: 0,
        score: { branchPriority: 0, objectivePriority: 0, gapBonus: 0, total: 0 },
      };
    }
    addReason(extraNotes, "DRAFT_TASK_UNAVAILABLE");
    facts.push(
      `Черновик попытки ${drafts.attempt.attemptId} ссылается на недоступную версию задания; продолжение не выбрано.`,
    );
  }

  const pendingAttempt = progress.pendingExpertAttempt;
  if (progress.latestAttempt?.status === "pending_expert" && pendingAttempt) {
    return {
      kind: "pending",
      branch: "expert_review",
      reasonCodes: ["BRANCH_EXPERT_REVIEW", "EXPERT_REVIEW_PENDING", ...extraNotes],
      facts: [
        `Попытка ${pendingAttempt.attempt.attemptId} по заданию ${pendingAttempt.attempt.taskId} ждёт экспертной проверки; самостоятельный успех не подтверждён.`,
        ...facts,
      ],
    };
  }

  const latest = progress.latestAttempt;
  const failedOrEmpty = latest === null || latest.status === "failed" || latest.status === "invalid_response" || latest.status === "unknown";

  if (failedOrEmpty && progress.errorEscalation) {
    return {
      kind: "pending",
      branch: "expert_review",
      reasonCodes: [
        "BRANCH_EXPERT_REVIEW",
        "EXPERT_REVIEW_PENDING",
        "REPEATED_ERROR_ESCALATION",
        ...extraNotes,
      ],
      facts: [
        `Ошибка ${progress.repeatedErrorCode ?? "критерия"} повторилась ${progress.repeatedErrorCount} раз — нужна экспертная проверка, новая цель не выбрана.`,
        ...facts,
      ],
    };
  }

  const selectTaskOrExclude = (params: {
    branch: SelectionBranch;
    targetKind: TaskVariantKind;
    preferredDifferentTaskId?: string;
    reasons: SelectionReasonCode[];
    facts: string[];
  }): BranchEvaluation => {
    const task = pickTask({
      taskRecords,
      objectiveId,
      objectiveVersion,
      kind: params.targetKind,
      preferredDifferentTaskId: params.preferredDifferentTaskId,
    });
    if (!task) {
      const missingCode = branchSuffixForKind(
        params.targetKind,
        taskRecords,
        objectiveId,
        objectiveVersion,
      );
      const counts = countTasksForObjective(taskRecords, objectiveId, objectiveVersion);
      const excludeReasons: SelectionReasonCode[] = [...params.reasons, missingCode, ...extraNotes];
      if (counts.timeBlocked > 0 && counts.admitted === 0) {
        addReason(excludeReasons, "INSUFFICIENT_TIME");
      }
      return {
        kind: "excluded",
        branch: params.branch,
        reasonCodes: uniqueStrings(excludeReasons) as SelectionReasonCode[],
        facts: [...params.facts, ...facts],
        terminalMastered: false,
      };
    }
    return {
      kind: "selectable",
      branch: params.branch,
      task: task.entry,
      reasonCodes: uniqueStrings([...params.reasons, ...extraNotes]) as SelectionReasonCode[],
      facts: [...params.facts, ...facts],
      gapsMatched: [],
      gapBonus: 0,
      score: { branchPriority: 0, objectivePriority: 0, gapBonus: 0, total: 0 },
    };
  };

  if (latest && latest.status === "failed") {
    const targetKind: TaskVariantKind =
      latest.taskRef.variantKind === "diagnostic" ? "practice" : latest.taskRef.variantKind;
    if (progress.repeatedErrorCode) {
      return selectTaskOrExclude({
        branch: "repeat_error",
        targetKind: "practice",
        preferredDifferentTaskId: latest.attempt.taskId,
        reasons: [
          BRANCH_REASON_CODE.repeat_error,
          "REPEATED_ERROR",
          ...(progress.latestPassedWithHint ? ["HINT_RECORDED_NOT_SUCCESS" as const] : []),
        ],
        facts: [
          `Повторяется ошибка ${progress.repeatedErrorCode} (повторов: ${progress.repeatedErrorCount}) по цели ${objectiveId}.`,
        ],
      });
    }
    return selectTaskOrExclude({
      branch: "practice",
      targetKind,
      preferredDifferentTaskId: latest.attempt.taskId,
      reasons: [
        BRANCH_REASON_CODE.practice,
        latest.taskRef.variantKind === "diagnostic" ? "PRACTICE_AFTER_DIAGNOSTIC" : "RETRY_AFTER_ERROR",
      ],
      facts: [
        `Попытка ${latest.attempt.attemptId} по заданию ${latest.attempt.taskId} не прошла проверку; нужна повторная практика.`,
      ],
    });
  }

  if (latest && latest.status === "passed" && !latest.independent) {
    const targetKind: TaskVariantKind =
      latest.taskRef.variantKind === "diagnostic" ? "practice" : latest.taskRef.variantKind;
    return selectTaskOrExclude({
      branch: "retry_without_hint",
      targetKind,
      preferredDifferentTaskId: latest.attempt.taskId,
      reasons: [
        BRANCH_REASON_CODE.retry_without_hint,
        "HINT_NOT_INDEPENDENT",
        "HINT_RECORDED_NOT_SUCCESS",
      ],
      facts: [
        `Попытка ${latest.attempt.attemptId} прошла с подсказкой (уровень ${latest.hintsUsed}, статус ${latest.supportLevel}); самостоятельный успех не подтверждён.`,
      ],
    });
  }

  if (latest && latest.status === "passed" && latest.independent) {
    if (latest.taskRef.variantKind === "diagnostic") {
      return selectTaskOrExclude({
        branch: "practice",
        targetKind: "practice",
        preferredDifferentTaskId: latest.attempt.taskId,
        reasons: [BRANCH_REASON_CODE.practice, "DIAGNOSTIC_PASSED_NEEDS_PRACTICE"],
        facts: [
          `Диагностическая попытка ${latest.attempt.attemptId} пройдена самостоятельно; для освоения нужна практика на целевой задаче.`,
        ],
      });
    }
    if (latest.taskRef.variantKind === "practice") {
      return selectTaskOrExclude({
        branch: "transfer",
        targetKind: "transfer",
        preferredDifferentTaskId: latest.attempt.taskId,
        reasons: [BRANCH_REASON_CODE.transfer, "INDEPENDENT_SUCCESS_CONFIRMED"],
        facts: [
          `Самостоятельная практика ${latest.attempt.attemptId} подтверждена; следующий шаг — перенос на новый контекст.`,
        ],
      });
    }
    if (latest.taskRef.variantKind === "transfer") {
      if (progress.transferIndependentSameContext) {
        return {
          kind: "excluded",
          branch: null,
          reasonCodes: ["TRANSFER_CONTEXT_NOT_NEW", ...extraNotes],
          facts: [
            `Попытка ${progress.transferIndependentSameContext.attempt.attemptId} выполнена в том же контексте; перенос не подтверждён.`,
          ],
          terminalMastered: false,
        };
      }
      const confirmedTransfer =
        progress.confirmedTransferAttempt ?? latest;
      const anchorMs = confirmedTransfer.timeMs;
      const dueWindow = dueRetentionWindow({
        anchorMs,
        retentionPassedTimesMs: progress.retentionPassedAttempts.map((view) => view.timeMs),
        windowsDays,
        computedAtMs,
      });
      if (dueWindow !== null) {
        return selectTaskOrExclude({
          branch: "consolidation",
          targetKind: "retention",
          preferredDifferentTaskId: latest.attempt.taskId,
          reasons: [
            BRANCH_REASON_CODE.consolidation,
            "RETENTION_WINDOW_DUE",
            "CONSOLIDATION_DUE_HYPOTHESIS",
            "INTERVAL_HYPOTHESIS_NOT_CONFIRMED",
          ],
          facts: [
            `Окно D${dueWindow} (${dueWindow} дн.) — гипотеза интервалов, не подтверждённые данные; перенос подтверждён попыткой ${latest.attempt.attemptId}.`,
          ],
        });
      }
      const daysSinceTransfer = roundDays((computedAtMs - anchorMs) / (24 * 60 * 60 * 1000));
      const reasons: SelectionReasonCode[] = ["OBJECTIVE_MASTERED", ...extraNotes];
      if (daysSinceTransfer < minWindowDays) addReason(reasons, "RETENTION_NOT_DUE");
      facts.push(
        daysSinceTransfer < minWindowDays
          ? `Перенос подтверждён; с момента переноса прошло ${daysSinceTransfer} дн. — окно D${minWindowDays} ещё не наступило (гипотеза интервалов).`
          : `Перенос подтверждён; все окна гипотезы интервалов уже закрыты фактическими попытками закрепления.`,
      );
      return {
        kind: "excluded",
        branch: null,
        reasonCodes: uniqueStrings(reasons) as SelectionReasonCode[],
        facts,
        terminalMastered: true,
      };
    }
    if (latest.taskRef.variantKind === "retention") {
      const anchorMs =
        progress.confirmedTransferAttempt?.timeMs ?? latest.timeMs;
      const dueWindow = dueRetentionWindow({
        anchorMs,
        retentionPassedTimesMs: progress.retentionPassedAttempts.map((view) => view.timeMs),
        windowsDays,
        computedAtMs,
      });
      if (dueWindow !== null) {
        return selectTaskOrExclude({
          branch: "consolidation",
          targetKind: "retention",
          preferredDifferentTaskId: latest.attempt.taskId,
          reasons: [
            BRANCH_REASON_CODE.consolidation,
            "RETENTION_WINDOW_DUE",
            "CONSOLIDATION_DUE_HYPOTHESIS",
            "INTERVAL_HYPOTHESIS_NOT_CONFIRMED",
          ],
          facts: [
            `Окно D${dueWindow} (${dueWindow} дн.) — гипотеза интервалов, не подтверждённые данные; закрепление засчитано попыткой ${latest.attempt.attemptId}.`,
          ],
        });
      }
      const daysSinceTransfer = roundDays((computedAtMs - anchorMs) / (24 * 60 * 60 * 1000));
      const reasons: SelectionReasonCode[] = ["OBJECTIVE_MASTERED", ...extraNotes];
      if (daysSinceTransfer < minWindowDays) addReason(reasons, "RETENTION_NOT_DUE");
      facts.push(
        `Самостоятельное закрепление ${latest.attempt.attemptId} засчитано; новых окон по гипотезе интервалов нет.`,
      );
      return {
        kind: "excluded",
        branch: null,
        reasonCodes: uniqueStrings(reasons) as SelectionReasonCode[],
        facts,
        terminalMastered: true,
      };
    }
  }

  // Нет валидных попыток, черновик недоступен или последняя попытка невалидна.
  if (progress.repeatedErrorCode) {
    return selectTaskOrExclude({
      branch: "repeat_error",
      targetKind: "practice",
      preferredDifferentTaskId: progress.latestFailed?.attempt.taskId,
      reasons: [BRANCH_REASON_CODE.repeat_error, "REPEATED_ERROR"],
      facts: [
        `Повторяется ошибка ${progress.repeatedErrorCode} (повторов: ${progress.repeatedErrorCount}) по цели ${objectiveId}; нужна практика исправления.`,
      ],
    });
  }

  const coldReasons: SelectionReasonCode[] = [BRANCH_REASON_CODE.cold_start, "COLD_START"];
  if (latest && latest.status === "invalid_response") addReason(coldReasons, "INVALID_RESPONSE_PRESENT");
  if (progress.skippedWithoutMastery) addReason(coldReasons, "SKIP_RECORDED_NOT_MASTERY");
  const diagnostic = pickTask({
    taskRecords,
    objectiveId,
    objectiveVersion,
    kind: "diagnostic",
  });
  if (diagnostic) {
    return {
      kind: "selectable",
      branch: "cold_start",
      task: diagnostic.entry,
      reasonCodes: uniqueStrings([...coldReasons, ...extraNotes]) as SelectionReasonCode[],
      facts: [
        `По цели ${objectiveId} нет подтверждённого прогресса; выбрана диагностическая попытка.`,
        ...facts,
      ],
      gapsMatched: [],
      gapBonus: 0,
      score: { branchPriority: 0, objectivePriority: 0, gapBonus: 0, total: 0 },
    };
  }
  const practice = pickTask({
    taskRecords,
    objectiveId,
    objectiveVersion,
    kind: "practice",
  });
  if (practice) {
    return {
      kind: "selectable",
      branch: "cold_start",
      task: practice.entry,
      reasonCodes: uniqueStrings([
        ...coldReasons,
        "DIAGNOSTIC_TASK_UNAVAILABLE",
        ...extraNotes,
      ]) as SelectionReasonCode[],
      facts: [
        `По цели ${objectiveId} нет подтверждённого прогресса; диагностического задания нет, выбрана практика.`,
        ...facts,
      ],
      gapsMatched: [],
      gapBonus: 0,
      score: { branchPriority: 0, objectivePriority: 0, gapBonus: 0, total: 0 },
    };
  }
  const counts = countTasksForObjective(taskRecords, objectiveId, objectiveVersion);
  const excludeReasons: SelectionReasonCode[] = [
    ...coldReasons,
    counts.anyTasks === 0 ? "NO_TASKS_FOR_OBJECTIVE" : "NO_AVAILABLE_TASK",
    ...extraNotes,
  ];
  if (counts.timeBlocked > 0 && counts.admitted === 0) {
    addReason(excludeReasons, "INSUFFICIENT_TIME");
  }
  return {
    kind: "excluded",
    branch: null,
    reasonCodes: uniqueStrings(excludeReasons) as SelectionReasonCode[],
    facts: [...facts],
    terminalMastered: false,
  };
}

function computeGapPriority(params: {
  gaps: LearnerGap[];
  objectiveId: string;
  competencyId: string;
}): {
  gapsMatched: string[];
  gapBonus: number;
  notes: SelectionReasonCode[];
  unconfirmedGaps: LearnerGap[];
} {
  const matching = params.gaps
    .filter(
      (gap) =>
        gap.status === "open" &&
        (gap.objectiveId === params.objectiveId || gap.competencyId === params.competencyId),
    )
    .sort((left, right) => compareStrings(left.gapId, right.gapId));
  const confirmed = matching.filter((gap) => gap.confirmed);
  const unconfirmed = matching.filter((gap) => !gap.confirmed);
  let bonus = 0;
  for (const gap of confirmed) {
    bonus += SELECTION_POLICY.gapSeverityWeights[gap.severity];
  }
  bonus = Math.min(bonus, SELECTION_POLICY.gapBonusMax);
  const notes: SelectionReasonCode[] = [];
  if (confirmed.length > 0) notes.push("GAP_PRIORITY_APPLIED");
  if (unconfirmed.length > 0) notes.push("GAP_HYPOTHESIS_NOT_CONFIRMED");
  return {
    gapsMatched: confirmed.map((gap) => gap.gapId),
    gapBonus: bonus,
    notes,
    unconfirmedGaps: unconfirmed,
  };
}

function buildFactStatementForAttempt(view: {
  attempt: SelectionAttempt;
  status: string;
  independent: boolean;
  hintsUsed: number;
  supportLevel: string;
  failedCodes: string[];
  taskRef?: AttemptTaskRef;
}): ConfirmedFact | null {
  const at = view.attempt.updatedAt;
  const objectiveId = view.taskRef?.objectiveId;
  if (view.status === "draft") {
    return {
      code: "DRAFT_ATTEMPT",
      statement: `Попытка ${view.attempt.attemptId} по заданию ${view.attempt.taskId} (версия ${view.attempt.taskVersion}) — черновик, ответ не отправлен.`,
      objectiveId,
      taskId: view.attempt.taskId,
      attemptId: view.attempt.attemptId,
      at,
    };
  }
  if (view.status === "pending_expert") {
    return {
      code: "ATTEMPT_PENDING_EXPERT_REVIEW",
      statement: `Попытка ${view.attempt.attemptId} по заданию ${view.attempt.taskId} ждёт экспертной проверки; самостоятельный успех не подтверждён.`,
      objectiveId,
      taskId: view.attempt.taskId,
      attemptId: view.attempt.attemptId,
      at,
    };
  }
  if (view.status === "passed") {
    if (view.independent) {
      return {
        code: "ATTEMPT_INDEPENDENT_PASSED",
        statement: `Попытка ${view.attempt.attemptId} по заданию ${view.attempt.taskId} засчитана самостоятельно без подсказок.`,
        objectiveId,
        taskId: view.attempt.taskId,
        attemptId: view.attempt.attemptId,
        at,
      };
    }
    return {
      code: "ATTEMPT_PASSED_WITH_HINT",
      statement: `Попытка ${view.attempt.attemptId} прошла с подсказкой (уровень ${view.hintsUsed}); самостоятельный успех не подтверждён.`,
      objectiveId,
      taskId: view.attempt.taskId,
      attemptId: view.attempt.attemptId,
      at,
    };
  }
  if (view.status === "failed") {
    return {
      code: "ATTEMPT_FAILED",
      statement: `Попытка ${view.attempt.attemptId} не прошла критерии${view.failedCodes.length > 0 ? `: ${view.failedCodes.join(", ")}` : ""}; ошибка зафиксирована.`,
      objectiveId,
      taskId: view.attempt.taskId,
      attemptId: view.attempt.attemptId,
      at,
    };
  }
  if (view.status === "invalid_response") {
    return {
      code: "ATTEMPT_INVALID_RESPONSE",
      statement: `Попытка ${view.attempt.attemptId} по заданию ${view.attempt.taskId} не прошла валидацию ответа и не засчитана.`,
      objectiveId,
      taskId: view.attempt.taskId,
      attemptId: view.attempt.attemptId,
      at,
    };
  }
  return null;
}

function buildExplanation(params: {
  input: SelectionInput;
  outcome: SelectionOutcome;
  selected: SelectedTaskDecision | null;
  pendingReasons: SelectionReasonCode[];
  outcomeReasons: SelectionReasonCode[];
}): string {
  const { input, outcome, selected } = params;
  const base = `Профессия ${input.professionId}, грейд ${input.targetGrade.gradeId}=${input.targetGrade.level}.`;
  const unchanged = "Самооценка и грейд не меняются; эталон не включён в результат.";
  if (outcome === "selected" && selected) {
    const time = `${selected.durationMinutes} мин из ${input.availableTimeMinutes} доступных`;
    let body = "";
    if (selected.branch === "resume_draft") {
      body = `Есть черновик попытки по заданию ${selected.taskId} (версия ${selected.taskVersion}) — выбираю продолжить его, ${time}.`;
    } else if (selected.branch === "repeat_error") {
      const fact =
        selected.facts.find((item) => item.includes("Повторяется ошибка")) ??
        `По цели ${selected.objectiveId} повторяется ошибка`;
      body = `${fact} Выбираю практику ${selected.taskId} (версия ${selected.taskVersion}), ${time}.`;
    } else if (selected.branch === "retry_without_hint") {
      body = `Последняя попытка прошла с подсказкой — самостоятельный успех не подтверждён; выбираю ${selected.taskId} (версия ${selected.taskVersion}) без подсказки, ${time}.`;
    } else if (selected.branch === "cold_start") {
      body = `По цели ${selected.objectiveId} нет подтверждённых попыток — выбираю ${selected.taskId} (версия ${selected.taskVersion}), ${time}.`;
    } else if (selected.branch === "practice") {
      body = `По цели ${selected.objectiveId} есть ошибка или пропуск — выбираю практику ${selected.taskId} (версия ${selected.taskVersion}), ${time}.`;
    } else if (selected.branch === "transfer") {
      body = `Самостоятельное решение по цели ${selected.objectiveId} подтверждено — выбираю перенос ${selected.taskId} (версия ${selected.taskVersion}) в новом контексте, ${time}.`;
    } else if (selected.branch === "consolidation") {
      const fact =
        selected.facts.find((item) => item.includes("Окно D")) ??
        "Окно интервалов — гипотеза, не подтверждённые данные.";
      body = `Перенос по цели ${selected.objectiveId} подтверждён. ${fact} Выбираю закрепление ${selected.taskId} (версия ${selected.taskVersion}), ${time}.`;
    } else {
      body = `Выбираю задание ${selected.taskId} (версия ${selected.taskVersion}), ${time}.`;
    }
    const gapPart =
      selected.gapsMatched.length > 0
        ? ` Учтён подтверждённый пробел: ${selected.gapsMatched.join(", ")}.`
        : "";
    const expertPart = selected.expertReviewRequired
      ? " Задание проверит эксперт по рубрике."
      : "";
    return `${base} ${body}${gapPart}${expertPart} ${unchanged}`;
  }
  if (outcome === "await_expert_review") {
    const reasonText = params.pendingReasons.includes("REPEATED_ERROR_ESCALATION")
      ? "Повторяется ошибка — нужна экспертная проверка; новая цель не выбрана."
      : "Ответ ждёт экспертной проверки — новая цель не выбрана, попытка не считается самостоятельным успехом.";
    return `${base} ${reasonText} ${unchanged}`;
  }
  const reasonSet = new Set(params.outcomeReasons);
  let body = "Подходящая цель и задание не выбраны.";
  if (reasonSet.has("NO_OBJECTIVES")) {
    body = "Вход не содержит целей.";
  } else if (reasonSet.has("ALL_OBJECTIVES_MASTERED")) {
    body = "Все допустимые цели освоены, окна закрепления не требуют действия.";
  } else if (reasonSet.has("INSUFFICIENT_TIME")) {
    body = `Доступно ${input.availableTimeMinutes} мин — ни одно допустимое задание не помещается по времени.`;
  } else if (reasonSet.has("NO_AVAILABLE_TASK")) {
    body = "У допустимых целей нет проверенных доступных заданий подходящего типа.";
  } else if (reasonSet.has("NO_ADMISSIBLE_OBJECTIVES")) {
    const examples = params.outcomeReasons
      .filter((code) => code !== "NO_ADMISSIBLE_OBJECTIVES")
      .slice(0, 3);
    body = `Нет допустимых целей${examples.length > 0 ? ` (${examples.join(", ")})` : ""}.`;
  }
  return `${base} ${body} ${unchanged}`;
}

export function selectNextLearningObjective(input: SelectionInput): SelectionDecision {
  const computedAtMs = isoToMs(input.computedAt);
  const reviews = [...input.reviews];
  const intervalPolicy = input.intervalPolicy;
  const auditObjectives: SelectionAuditObjective[] = [];
  const auditTasks: SelectionAuditTask[] = [];
  const duplicateAudits: SelectionAuditDuplicate[] = [];
  const objectiveByKey = new Map<string, ObjectiveEvaluationContext>();
  const objectiveById = new Map<string, ObjectiveEvaluationContext>();
  const taskRecords: TaskRecord[] = [];
  const taskRefs: AttemptTaskRef[] = [];
  const excludedObjectiveNotes = new Map<string, SelectionReasonCode[]>();

  // 1. Разбор и дедупликация целей (DS-09.4 objectiveOutputSchema).
  const invalidObjectives: InvalidObjectiveEntry[] = [];
  const validObjectiveEntries: ParsedObjectiveEntry[] = [];
  input.objectives.forEach((candidate: SelectionObjectiveCandidate, index) => {
    const parsed = objectiveOutputSchema.safeParse(candidate.objective);
    const canonical = canonicalJson(parsed.success ? { objective: parsed.data, gradeId: candidate.gradeId, gradeLevel: candidate.gradeLevel, priority: candidate.priority } : candidate);
    if (!parsed.success) {
      const identity = rawIdentity(candidate.objective, "INVALID-OBJECTIVE", canonical);
      invalidObjectives.push({
        kind: "invalid",
        index,
        objectiveId: identity.id,
        version: identity.version,
        canonical,
        detailCodes: parsed.error.issues.map((issue) => `${issue.path.join(".") || "root"}:${issue.code}`),
      });
      return;
    }
    validObjectiveEntries.push({
      kind: "objective",
      index,
      objective: parsed.data,
      gradeId: candidate.gradeId,
      gradeLevel: candidate.gradeLevel,
      priority: candidate.priority,
      canonical,
      objectiveId: parsed.data.objectiveId,
      version: parsed.data.version,
    });
  });

  // Невалидные цели попадают в аудит с детерминированной сортировкой.
  for (const invalid of invalidObjectives.sort((left, right) => {
    const byId = compareStrings(left.objectiveId, right.objectiveId);
    if (byId !== 0) return byId;
    const byVersion = left.version - right.version;
    if (byVersion !== 0) return byVersion;
    return compareStrings(left.canonical, right.canonical);
  })) {
    auditObjectives.push({
      objectiveId: invalid.objectiveId,
      objectiveVersion: invalid.version,
      decision: "excluded",
      branch: null,
      reasonCodes: ["OBJECTIVE_INVALID"],
      priorityScore: null,
      taskId: null,
      taskVersion: null,
      detailCodes: sortUniqueStrings(invalid.detailCodes),
    });
  }

  // Группировка по objectiveId@version: одинаковые дубли сворачиваются,
  // разные версии одного ключа исключаются как конфликт.
  const objectiveGroups = new Map<string, ParsedObjectiveEntry[]>();
  for (const entry of validObjectiveEntries) {
    const key = `${entry.objectiveId}@${entry.version}`;
    const list = objectiveGroups.get(key) ?? [];
    list.push(entry);
    objectiveGroups.set(key, list);
  }
  const uniqueObjectiveEntries: ParsedObjectiveEntry[] = [];
  for (const [key, group] of [...objectiveGroups.entries()].sort(([a], [b]) => compareStrings(a, b))) {
    const sorted = [...group].sort((left, right) => compareStrings(left.canonical, right.canonical));
    const distinct = new Set(sorted.map((item) => item.canonical));
    const first = sorted[0]!;
    if (distinct.size > 1) {
      duplicateAudits.push({
        targetKind: "objective",
        id: first.objectiveId,
        version: first.version,
        action: "conflict",
        count: group.length,
      });
      for (const entry of sorted) {
        auditObjectives.push({
          objectiveId: entry.objectiveId,
          objectiveVersion: entry.version,
          decision: "excluded",
          branch: null,
          reasonCodes: ["OBJECTIVE_DUPLICATE_CONFLICT"],
          priorityScore: null,
          taskId: null,
          taskVersion: null,
          detailCodes: [`canonical:${shortHash(entry.canonical)}`],
        });
      }
      continue;
    }
    if (group.length > 1) {
      duplicateAudits.push({
        targetKind: "objective",
        id: first.objectiveId,
        version: first.version,
        action: "deduplicated",
        count: group.length,
      });
    }
    uniqueObjectiveEntries.push(first);
  }

  // 2. Разбор и дедупликация заданий (DS-09.5 validateLearningTask).
  const invalidTasks: InvalidTaskEntry[] = [];
  const validTaskEntries: ParsedTaskEntry[] = [];
  input.tasks.forEach((candidate: SelectionTaskCandidate, index) => {
    const canonical = canonicalJson({
      task: candidate.task,
      objectiveId: candidate.objectiveId,
      objectiveVersion: candidate.objectiveVersion,
      variantKind: candidate.variantKind,
      durationMinutes: candidate.durationMinutes,
    });
    const validation = validateLearningTask(candidate.task);
    if (!validation.ok || !validation.task) {
      const identity = rawIdentity(candidate.task, "INVALID-TASK", canonical);
      const reason = mapValidationCodeToReason(validation.codes);
      invalidTasks.push({
        kind: "invalid",
        index,
        objectiveId: candidate.objectiveId,
        objectiveVersion: candidate.objectiveVersion,
        variantKind: candidate.variantKind,
        durationMinutes: candidate.durationMinutes,
        taskId: identity.id,
        taskVersion: identity.version,
        canonical,
        validationCodes: [...validation.codes],
        reasonCodes: [reason],
      });
      return;
    }
    validTaskEntries.push({
      kind: "task",
      index,
      objectiveId: candidate.objectiveId,
      objectiveVersion: candidate.objectiveVersion,
      variantKind: candidate.variantKind,
      durationMinutes: candidate.durationMinutes,
      task: validation.task,
      canonical: canonicalJson({
        task: validation.task,
        objectiveId: candidate.objectiveId,
        objectiveVersion: candidate.objectiveVersion,
        variantKind: candidate.variantKind,
        durationMinutes: candidate.durationMinutes,
      }),
      taskId: validation.task.taskId,
      taskVersion: validation.task.taskVersion,
    });
  });

  for (const invalid of invalidTasks.sort((left, right) => {
    const byId = compareStrings(left.taskId, right.taskId);
    if (byId !== 0) return byId;
    const byVersion = left.taskVersion - right.taskVersion;
    if (byVersion !== 0) return byVersion;
    return compareStrings(left.canonical, right.canonical);
  })) {
    auditTasks.push({
      objectiveId: invalid.objectiveId,
      objectiveVersion: invalid.objectiveVersion,
      taskId: invalid.taskId,
      taskVersion: invalid.taskVersion,
      variantKind: invalid.variantKind,
      durationMinutes: invalid.durationMinutes,
      decision: "excluded",
      reasonCodes: invalid.reasonCodes,
      validationCodes: [...invalid.validationCodes].sort(compareStrings),
    });
  }

  const taskGroups = new Map<string, ParsedTaskEntry[]>();
  for (const entry of validTaskEntries) {
    const key = `${entry.taskId}@${entry.taskVersion}`;
    const list = taskGroups.get(key) ?? [];
    list.push(entry);
    taskGroups.set(key, list);
  }
  const uniqueTaskEntries: ParsedTaskEntry[] = [];
  for (const [key, group] of [...taskGroups.entries()].sort(([a], [b]) => compareStrings(a, b))) {
    const sorted = [...group].sort((left, right) => compareStrings(left.canonical, right.canonical));
    const distinct = new Set(sorted.map((item) => item.canonical));
    const first = sorted[0]!;
    if (distinct.size > 1) {
      duplicateAudits.push({
        targetKind: "task",
        id: first.taskId,
        version: first.taskVersion,
        action: "conflict",
        count: group.length,
      });
      for (const entry of sorted) {
        taskRecords.push({
          entry,
          decision: "excluded",
          reasonCodes: ["TASK_DUPLICATE_CONFLICT"],
          validationCodes: [],
        });
        auditTasks.push({
          objectiveId: entry.objectiveId,
          objectiveVersion: entry.objectiveVersion,
          taskId: entry.taskId,
          taskVersion: entry.taskVersion,
          variantKind: entry.variantKind,
          durationMinutes: entry.durationMinutes,
          decision: "excluded",
          reasonCodes: ["TASK_DUPLICATE_CONFLICT"],
          validationCodes: [],
        });
      }
      continue;
    }
    if (group.length > 1) {
      duplicateAudits.push({
        targetKind: "task",
        id: first.taskId,
        version: first.taskVersion,
        action: "deduplicated",
        count: group.length,
      });
    }
    uniqueTaskEntries.push(first);
  }

  // 3. Текущие версии целей: старшие вытесняют младшие, конфликт старшей блокирует ID.
  const entriesByObjectiveId = new Map<string, ParsedObjectiveEntry[]>();
  for (const entry of uniqueObjectiveEntries) {
    const list = entriesByObjectiveId.get(entry.objectiveId) ?? [];
    list.push(entry);
    entriesByObjectiveId.set(entry.objectiveId, list);
  }
  const conflictingObjectiveIds = new Set(
    duplicateAudits
      .filter((item) => item.targetKind === "objective" && item.action === "conflict")
      .map((item) => item.id),
  );
  const currentObjectives: ParsedObjectiveEntry[] = [];
  for (const [objectiveId, entries] of [...entriesByObjectiveId.entries()].sort(([a], [b]) => compareStrings(a, b))) {
    const sorted = [...entries].sort((left, right) => right.version - left.version);
    const highest = sorted[0]!;
    if (conflictingObjectiveIds.has(objectiveId)) {
      // Старшая версия конфликтна — не откатываемся на старую молча.
      continue;
    }
    currentObjectives.push(highest);
    for (const older of sorted.slice(1)) {
      auditObjectives.push({
        objectiveId: older.objectiveId,
        objectiveVersion: older.version,
        decision: "excluded",
        branch: null,
        reasonCodes: ["OBJECTIVE_OLD_VERSION"],
        priorityScore: null,
        taskId: null,
        taskVersion: null,
        detailCodes: [`current:${highest.version}`],
      });
    }
  }

  // 4. Карта заданий для истории попыток (уникальные валидные версии).
  for (const entry of uniqueTaskEntries) {
    taskRefs.push({
      taskId: entry.taskId,
      taskVersion: entry.taskVersion,
      objectiveId: entry.objectiveId,
      objectiveVersion: entry.objectiveVersion,
      variantKind: entry.variantKind,
      contextId: entry.task.context.contextId,
    });
  }

  // 5. Оценка целей по профессии, грейду, материалам, ревью и предпосылкам.
  const objectiveGates = new Map<string, {
    variant: ProfessionVariant | null;
    baseContextId: string;
    reasons: SelectionReasonCode[];
    notes: SelectionReasonCode[];
    detailCodes: string[];
  }>();
  for (const entry of currentObjectives) {
    const gates = evaluateObjectiveGates({ entry, input, reviews });
    objectiveGates.set(entry.objectiveId, gates);
    const baseContextId = gates.baseContextId;
    const mappedAttempts = mapAttemptsToTaskRefs({
      attempts: input.attempts,
      taskRefs,
    });
    const progress = computeObjectiveProgress({
      objectiveId: entry.objectiveId,
      objectiveVersion: entry.version,
      baseContextId,
      computedAtMs,
      mappedAttempts: mappedAttempts.mapped,
      hints: input.hints,
      errors: input.errors,
      skips: input.skips,
      repeatedErrorThreshold: SELECTION_POLICY.repeatedErrorThreshold,
      repeatedErrorEscalationThreshold: SELECTION_POLICY.repeatedErrorEscalationThreshold,
    });
    objectiveByKey.set(`${entry.objectiveId}@${entry.version}`, {
      entry,
      variant: gates.variant,
      baseContextId,
      progress,
      notes: [...gates.notes],
      detailCodes: [...gates.detailCodes],
      gateReasons: [...gates.reasons],
    });
    objectiveById.set(entry.objectiveId, objectiveByKey.get(`${entry.objectiveId}@${entry.version}`)!);
  }

  // 6. Циклы предпосылок и пропуски/невыполненные предпосылки.
  const cycles = findPrerequisiteCycles({
    objectiveIds: currentObjectives.map((entry) => entry.objectiveId),
    edges: input.prerequisites,
  });
  const cycleNodes = new Set(cycles.flat());
  const prerequisiteAudit = {
    confirmedEdges: input.prerequisites.filter((edge) => edge.status === "confirmed").length,
    hypothesisEdges: input.prerequisites.filter((edge) => edge.status === "hypothesis").length,
    cycles,
    skipped: [] as string[],
    unmet: [] as string[],
    missing: [] as string[],
  };
  const hypothesisPrerequisiteNotes: HypothesisRecord[] = [];
  for (const context of [...objectiveById.values()].sort((left, right) =>
    compareStrings(left.entry.objectiveId, right.entry.objectiveId),
  )) {
    const objectiveId = context.entry.objectiveId;
    if (cycleNodes.has(objectiveId)) {
      addReason(context.gateReasons, "PREREQUISITE_CYCLE");
      for (const cycle of cycles) {
        if (cycle.includes(objectiveId)) {
          addDetail(context.detailCodes, `cycle:${cycle.join("->")}`);
        }
      }
    }
    const edges = input.prerequisites
      .filter((edge) => edge.dependentObjectiveId === objectiveId)
      .sort((left, right) => {
        const byPrereq = compareStrings(left.prerequisiteId, right.prerequisiteId);
        if (byPrereq !== 0) return byPrereq;
        return compareStrings(left.status, right.status);
      });
    for (const edge of edges) {
      if (edge.status === "hypothesis") {
        addReason(context.notes, "PREREQUISITE_HYPOTHESIS_NOT_CONFIRMED");
        hypothesisPrerequisiteNotes.push({
          hypothesisId: `prereq:${edge.prerequisiteId}->${edge.dependentObjectiveId}`,
          status: "hypothesis",
          statement: `Предпосылка ${edge.prerequisiteId} для ${edge.dependentObjectiveId} не подтверждена; не блокирует выбор и не считается освоенной.`,
        });
        continue;
      }
      if (cycleNodes.has(objectiveId)) continue;
      const prerequisiteContext = objectiveById.get(edge.prerequisiteId);
      const prerequisiteProgress = prerequisiteContext?.progress;
      if (!prerequisiteContext || !prerequisiteProgress) {
        addReason(context.gateReasons, "PREREQUISITE_MISSING");
        pushUnique(prerequisiteAudit.missing, `${objectiveId}<-${edge.prerequisiteId}`);
        continue;
      }
      const mastered =
        prerequisiteContext.gateReasons.length === 0 &&
        (prerequisiteProgress.confirmedPracticeAttempt !== null ||
          prerequisiteProgress.confirmedTransferAttempt !== null ||
          prerequisiteProgress.retentionPassedAttempts.length > 0);
      if (prerequisiteProgress.skippedWithoutMastery) {
        addReason(context.gateReasons, "PREREQUISITE_SKIPPED");
        pushUnique(prerequisiteAudit.skipped, `${objectiveId}<-${edge.prerequisiteId}`);
      } else if (!mastered) {
        addReason(context.gateReasons, "PREREQUISITE_UNMET");
        pushUnique(prerequisiteAudit.unmet, `${objectiveId}<-${edge.prerequisiteId}`);
      }
    }
  }
  prerequisiteAudit.skipped.sort(compareStrings);
  prerequisiteAudit.unmet.sort(compareStrings);
  prerequisiteAudit.missing.sort(compareStrings);

  // 7. Аудит заданий по допуску.
  const taskRecordForEntry = new Map<string, TaskRecord>();
  const knownObjectiveIds = new Set(objectiveById.keys());
  for (const entry of uniqueTaskEntries) {
    const objectiveContext =
      objectiveByKey.get(`${entry.objectiveId}@${entry.objectiveVersion}`) ?? null;
    const reasons = evaluateTaskReasons({
      entry,
      input,
      objectiveContext,
      knownObjectiveIds,
      reviews,
    });
    const record: TaskRecord = {
      entry,
      decision: reasons.length === 0 ? "available" : "excluded",
      reasonCodes: reasons,
      validationCodes: [],
    };
    taskRecords.push(record);
    taskRecordForEntry.set(`${entry.objectiveId}@${entry.objectiveVersion}@${entry.taskId}@${entry.taskVersion}`, record);
    if (record.decision === "excluded") {
      auditTasks.push({
        objectiveId: entry.objectiveId,
        objectiveVersion: entry.objectiveVersion,
        taskId: entry.taskId,
        taskVersion: entry.taskVersion,
        variantKind: entry.variantKind,
        durationMinutes: entry.durationMinutes,
        decision: "excluded",
        reasonCodes: [...reasons],
        validationCodes: [],
      });
    }
  }

  // 8. Из допустимых версий одного taskId остаётся старшая; младшие — TASK_OLD_VERSION.
  const tasksByObjectiveTaskId = new Map<string, TaskRecord[]>();
  for (const record of taskRecords) {
    if (record.decision !== "available" || record.reasonCodes.length > 0) continue;
    const key = `${record.entry.objectiveId}@${record.entry.objectiveVersion}@${record.entry.taskId}`;
    const list = tasksByObjectiveTaskId.get(key) ?? [];
    list.push(record);
    tasksByObjectiveTaskId.set(key, list);
  }
  for (const [, records] of [...tasksByObjectiveTaskId.entries()].sort(([a], [b]) => compareStrings(a, b))) {
    if (records.length <= 1) continue;
    const sorted = [...records].sort((left, right) => right.entry.taskVersion - left.entry.taskVersion);
    for (const older of sorted.slice(1)) {
      older.decision = "excluded";
      older.reasonCodes = ["TASK_OLD_VERSION"];
      auditTasks.push({
        objectiveId: older.entry.objectiveId,
        objectiveVersion: older.entry.objectiveVersion,
        taskId: older.entry.taskId,
        taskVersion: older.entry.taskVersion,
        variantKind: older.entry.variantKind,
        durationMinutes: older.entry.durationMinutes,
        decision: "excluded",
        reasonCodes: ["TASK_OLD_VERSION"],
        validationCodes: [],
      });
    }
  }

  // 9. Ветка и выбор задания для каждой цели, прошедшей допуск.
  const branchEvaluations = new Map<string, BranchEvaluation>();
  const selectable: BranchSelection[] = [];
  const outcomeReasons: SelectionReasonCode[] = [];
  let admissibleObjectivesCount = 0;
  let terminalMasteredCount = 0;
  for (const context of [...objectiveById.values()].sort((left, right) =>
    compareStrings(left.entry.objectiveId, right.entry.objectiveId),
  )) {
    if (context.gateReasons.length > 0) continue;
    admissibleObjectivesCount += 1;
    const branch = evaluateBranch({
      context,
      taskRecords,
      input,
      intervalPolicy,
      computedAtMs,
    });
    branchEvaluations.set(context.entry.objectiveId, branch);
    if (branch.kind === "excluded") {
      if (branch.terminalMastered) terminalMasteredCount += 1;
      for (const reason of branch.reasonCodes) addReason(outcomeReasons, reason);
    } else if (branch.kind === "selectable") {
      const gapInfo = computeGapPriority({
        gaps: input.gaps,
        objectiveId: context.entry.objectiveId,
        competencyId: context.entry.objective.competencyId,
      });
      const branchPriority = SELECTION_POLICY.branchPriority[branch.branch];
      const total =
        branchPriority + context.entry.priority + gapInfo.gapBonus;
      const score: SelectionScoreBreakdown = {
        branchPriority,
        objectivePriority: context.entry.priority,
        gapBonus: gapInfo.gapBonus,
        total,
      };
      branch.gapsMatched = gapInfo.gapsMatched;
      branch.gapBonus = gapInfo.gapBonus;
      branch.score = score;
      for (const note of gapInfo.notes) {
        addReason(branch.reasonCodes, note);
        addReason(context.notes, note);
      }
      selectable.push(branch);
    }
  }

  selectable.sort((left, right) =>
    compareByKeys(
      left,
      right,
      [
        (item) => -item.score.total,
        (item) => item.task.objectiveId,
        (item) => item.task.objectiveVersion,
        (item) => item.task.taskId,
        (item) => -item.task.taskVersion,
      ],
    ),
  );
  const chosen = selectable[0] ?? null;

  // 10. Сборка выбранного результата.
  let selected: SelectedTaskDecision | null = null;
  if (chosen) {
    const task = chosen.task;
    const objectiveContext = objectiveById.get(task.objectiveId)!;
    const publicTask = toPublicLearningTask(task.task);
    const expertReviewRequired =
      CHECK_POLICY_BY_FORMAT[task.task.format].policy === "expert_rubric" ||
      task.task.criteria.some((criterion) => criterion.checkModes.includes("expert"));
    const reasonCodes: SelectionReasonCode[] = uniqueStrings([
      "SELECTED",
      ...chosen.reasonCodes,
      ...(expertReviewRequired ? ["TASK_EXPERT_REVIEW_REQUIRED"] : []),
      "SELF_ASSESSMENT_UNCHANGED",
      "GRADE_UNCHANGED",
      "ANSWER_KEY_EXCLUDED",
    ]) as SelectionReasonCode[];
    selected = {
      objectiveId: task.objectiveId,
      objectiveVersion: task.objectiveVersion,
      taskId: task.taskId,
      taskVersion: task.taskVersion,
      durationMinutes: task.durationMinutes,
      variantKind: task.variantKind,
      branch: chosen.branch,
      componentId: task.task.componentId,
      componentVersion: task.task.componentVersion,
      publicTask,
      expertReviewRequired,
      reasonCodes,
      priorityScore: chosen.score.total,
      scoreBreakdown: chosen.score,
      gapsMatched: chosen.gapsMatched,
      facts: chosen.facts,
    };
    for (const record of taskRecords) {
      if (
        record.entry.objectiveId === task.objectiveId &&
        record.entry.objectiveVersion === task.objectiveVersion &&
        record.entry.taskId === task.taskId &&
        record.entry.taskVersion === task.taskVersion
      ) {
        record.decision = "selected";
      }
    }
    // Заметки цели попадают в причины выбранного решения.
    for (const note of objectiveContext.notes) addReason(reasonCodes, note);
    selected.reasonCodes = reasonCodes;
  }

  // 11. Итог, причины и объяснение.
  const pendingEvaluations = [...branchEvaluations.values()].filter(
    (branch): branch is BranchPending => branch.kind === "pending",
  );
  const pendingReasons: SelectionReasonCode[] = uniqueStrings(
    pendingEvaluations.flatMap((branch) => branch.reasonCodes),
  ) as SelectionReasonCode[];
  const outcome: SelectionOutcome = selected
    ? "selected"
    : pendingEvaluations.length > 0
      ? "await_expert_review"
      : "no_action";

  let topReasonCodes: SelectionReasonCode[];
  if (outcome === "selected" && selected) {
    topReasonCodes = [...selected.reasonCodes];
  } else if (outcome === "await_expert_review") {
    topReasonCodes = uniqueStrings([
      "AWAITING_EXPERT_REVIEW",
      ...pendingReasons,
      "SELF_ASSESSMENT_UNCHANGED",
      "GRADE_UNCHANGED",
      "ANSWER_KEY_EXCLUDED",
    ]) as SelectionReasonCode[];
  } else {
    const noActionReasons: SelectionReasonCode[] = ["NO_ACTION"];
    if (input.objectives.length === 0) {
      addReason(noActionReasons, "NO_OBJECTIVES");
    } else if (currentObjectives.length === 0 || admissibleObjectivesCount === 0) {
      addReason(noActionReasons, "NO_ADMISSIBLE_OBJECTIVES");
      for (const context of objectiveById.values()) {
        for (const reason of context.gateReasons) addReason(noActionReasons, reason);
      }
      for (const entry of auditObjectives) {
        if (entry.decision === "excluded") {
          for (const reason of entry.reasonCodes) addReason(noActionReasons, reason);
        }
      }
    } else if (terminalMasteredCount === admissibleObjectivesCount) {
      addReason(noActionReasons, "ALL_OBJECTIVES_MASTERED");
      for (const reason of outcomeReasons) addReason(noActionReasons, reason);
    } else {
      const hadTooLong = taskRecords.some(
        (record) =>
          record.reasonCodes.length > 0 &&
          record.reasonCodes.every((code) => code === "TASK_TOO_LONG"),
      );
      const hasTimeAdmissibleTask = taskRecords.some(
        (record) =>
          record.reasonCodes.length === 0 ||
          record.reasonCodes.every((code) => code === "TASK_TOO_LONG"),
      );
      if (input.availableTimeMinutes === 0 && hasTimeAdmissibleTask) {
        addReason(noActionReasons, "INSUFFICIENT_TIME");
      } else if (hadTooLong && outcomeReasons.includes("INSUFFICIENT_TIME")) {
        addReason(noActionReasons, "INSUFFICIENT_TIME");
      } else if (outcomeReasons.includes("INSUFFICIENT_TIME")) {
        addReason(noActionReasons, "INSUFFICIENT_TIME");
      } else {
        addReason(noActionReasons, "NO_AVAILABLE_TASK");
      }
      for (const reason of outcomeReasons) addReason(noActionReasons, reason);
    }
    topReasonCodes = uniqueStrings([
      ...noActionReasons,
      "SELF_ASSESSMENT_UNCHANGED",
      "GRADE_UNCHANGED",
      "ANSWER_KEY_EXCLUDED",
    ]) as SelectionReasonCode[];
  }

  const explanation = buildExplanation({
    input,
    outcome,
    selected,
    pendingReasons,
    outcomeReasons: topReasonCodes,
  });

  // 12. Финальный аудит целей: выбранная, альтернативы и исключённые.
  const selectedObjectiveId = selected?.objectiveId ?? null;
  for (const context of [...objectiveById.values()].sort((left, right) => {
    const byId = compareStrings(left.entry.objectiveId, right.entry.objectiveId);
    if (byId !== 0) return byId;
    return left.entry.version - right.entry.version;
  })) {
    const objectiveId = context.entry.objectiveId;
    if (context.gateReasons.length > 0) {
      auditObjectives.push({
        objectiveId,
        objectiveVersion: context.entry.version,
        decision: "excluded",
        branch: null,
        reasonCodes: uniqueStrings([
          ...context.gateReasons,
          ...context.notes,
        ]) as SelectionReasonCode[],
        priorityScore: null,
        taskId: null,
        taskVersion: null,
        detailCodes: sortUniqueStrings(context.detailCodes),
      });
      continue;
    }
    const branch = branchEvaluations.get(objectiveId);
    if (!branch) continue;
    if (branch.kind === "selectable") {
      const isSelected = objectiveId === selectedObjectiveId;
      auditObjectives.push({
        objectiveId,
        objectiveVersion: context.entry.version,
        decision: isSelected ? "selected" : "alternative",
        branch: branch.branch,
        reasonCodes: uniqueStrings([
          ...(isSelected
            ? [BRANCH_REASON_CODE[branch.branch], ...branch.reasonCodes]
            : ["LOWER_PRIORITY", BRANCH_REASON_CODE[branch.branch]]),
          ...context.notes,
        ]) as SelectionReasonCode[],
        priorityScore: branch.score.total,
        taskId: branch.task.taskId,
        taskVersion: branch.task.taskVersion,
        detailCodes: sortUniqueStrings(context.detailCodes),
      });
    } else if (branch.kind === "pending") {
      auditObjectives.push({
        objectiveId,
        objectiveVersion: context.entry.version,
        decision: "pending",
        branch: branch.branch,
        reasonCodes: uniqueStrings([
          ...branch.reasonCodes,
          ...context.notes,
        ]) as SelectionReasonCode[],
        priorityScore: null,
        taskId: null,
        taskVersion: null,
        detailCodes: sortUniqueStrings(context.detailCodes),
      });
    } else {
      auditObjectives.push({
        objectiveId,
        objectiveVersion: context.entry.version,
        decision: "excluded",
        branch: branch.branch,
        reasonCodes: uniqueStrings([
          ...branch.reasonCodes,
          ...context.notes,
        ]) as SelectionReasonCode[],
        priorityScore: null,
        taskId: null,
        taskVersion: null,
        detailCodes: sortUniqueStrings(context.detailCodes),
      });
    }
  }

  // 13. Финальный аудит заданий: доступные, выбранное и невыбранные.
  const objectiveDecisionById = new Map(
    auditObjectives.map((entry) => [entry.objectiveId, entry.decision] as const),
  );
  for (const record of taskRecords) {
    if (record.decision === "excluded") continue;
    let decision: SelectionAuditTask["decision"] = "available";
    const reasons: SelectionReasonCode[] = [];
    if (record.decision === "selected") {
      decision = "selected";
      reasons.push("SELECTED", "AVAILABLE_TASK_FITS_TIME");
      const objectiveAudit = auditObjectives.find(
        (entry) => entry.objectiveId === record.entry.objectiveId,
      );
      if (objectiveAudit?.decision === "selected") {
        if (record.entry.task.criteria.some((criterion) => criterion.checkModes.includes("expert"))) {
          reasons.push("TASK_EXPERT_REVIEW_REQUIRED");
        }
      }
      if (input.synthetic) reasons.push("SYNTHETIC_FIXTURE");
    } else {
      const objectiveDecision = objectiveDecisionById.get(record.entry.objectiveId);
      if (objectiveDecision === "selected") {
        reasons.push("TASK_LOWER_PREFERENCE");
      } else if (objectiveDecision === "alternative") {
        reasons.push("LOWER_PRIORITY");
      } else if (objectiveDecision === "excluded" || objectiveDecision === "pending") {
        decision = "excluded";
      }
    }
    auditTasks.push({
      objectiveId: record.entry.objectiveId,
      objectiveVersion: record.entry.objectiveVersion,
      taskId: record.entry.taskId,
      taskVersion: record.entry.taskVersion,
      variantKind: record.entry.variantKind,
      durationMinutes: record.entry.durationMinutes,
      decision,
      reasonCodes: uniqueStrings(reasons) as SelectionReasonCode[],
      validationCodes: [...record.validationCodes],
    });
  }
  auditTasks.sort((left, right) =>
    compareByKeys(
      left,
      right,
      [
        (item) => item.objectiveId,
        (item) => item.objectiveVersion,
        (item) => item.taskId,
        (item) => item.taskVersion,
      ],
    ),
  );
  auditObjectives.sort((left, right) =>
    compareByKeys(
      left,
      right,
      [
        (item) => item.objectiveId,
        (item) => item.objectiveVersion,
        (item) => item.decision,
        (item) => item.reasonCodes.join("|"),
      ],
    ),
  );
  duplicateAudits.sort((left, right) =>
    compareByKeys(
      left,
      right,
      [
        (item) => item.targetKind,
        (item) => item.id,
        (item) => item.version,
        (item) => item.action,
      ],
    ),
  );

  // 14. Подтверждённые факты и гипотезы раздельно.
  const confirmed: ConfirmedFact[] = [];
  const mappedAttemptIds = new Set<string>();
  for (const context of objectiveById.values()) {
    for (const view of context.progress.attemptViews) {
      mappedAttemptIds.add(view.attempt.attemptId);
      const fact = buildFactStatementForAttempt({
        attempt: view.attempt,
        status: view.status,
        independent: view.independent,
        hintsUsed: view.hintsUsed,
        supportLevel: view.supportLevel,
        failedCodes: view.failedCodes,
        taskRef: view.taskRef,
      });
      if (fact) confirmed.push(fact);
    }
  }
  for (const attempt of input.attempts) {
    if (mappedAttemptIds.has(attempt.attemptId)) continue;
    confirmed.push({
      code: "UNKNOWN_ATTEMPT_TASK",
      statement: `Попытка ${attempt.attemptId} ссылается на задание ${attempt.taskId} (версия ${attempt.taskVersion}) вне входа и не учтена.`,
      taskId: attempt.taskId,
      attemptId: attempt.attemptId,
      at: attempt.updatedAt,
    });
  }
  for (const error of input.errors) {
    confirmed.push({
      code: "ERROR_EVENT",
      statement: `Зафиксирована ошибка ${error.code} по цели ${error.objectiveId}.`,
      objectiveId: error.objectiveId,
      taskId: error.taskId,
      at: error.occurredAt,
    });
  }
  for (const skip of input.skips) {
    confirmed.push({
      code: "SKIP_EVENT",
      statement: `Цель ${skip.objectiveId} отмечена как пропущенная; освоение не подтверждено.`,
      objectiveId: skip.objectiveId,
      taskId: skip.taskId,
      at: skip.skippedAt,
    });
  }
  if (selected) {
    const objectiveReview = resolveLatestReview({
      reviews,
      targetKind: "objective",
      targetId: selected.objectiveId,
      targetVersion: selected.objectiveVersion,
    });
    if (objectiveReview.accepted && objectiveReview.review) {
      confirmed.push({
        code: "REVIEW_ACCEPTED",
        statement: `Цель ${selected.objectiveId} (версия ${selected.objectiveVersion}) принята независимым методологом ${objectiveReview.review.reviewId}.`,
        objectiveId: selected.objectiveId,
        at: objectiveReview.review.reviewedAt,
      });
    }
    const taskReview = resolveLatestReview({
      reviews,
      targetKind: "task",
      targetId: selected.taskId,
      targetVersion: selected.taskVersion,
    });
    if (taskReview.accepted && taskReview.review) {
      confirmed.push({
        code: "REVIEW_ACCEPTED",
        statement: `Задание ${selected.taskId} (версия ${selected.taskVersion}) прошло независимое ревью ${taskReview.review.reviewId}.`,
        taskId: selected.taskId,
        at: taskReview.review.reviewedAt,
      });
    }
  }
  confirmed.sort((left, right) =>
    compareByKeys(
      left,
      right,
      [
        (item) => item.at ?? "",
        (item) => item.code,
        (item) => item.objectiveId ?? "",
        (item) => item.taskId ?? "",
        (item) => item.attemptId ?? "",
        (item) => item.statement,
      ],
    ),
  );

  const hypotheses: HypothesisRecord[] = [
    {
      hypothesisId: intervalPolicy.hypothesisId,
      status: "hypothesis",
      statement: `Окна ${[...intervalPolicy.windowsDays]
        .sort((a, b) => a - b)
        .map((days) => `D${days}`)
        .join("/")} (${[...intervalPolicy.windowsDays].sort((a, b) => a - b).join(", ")} дн.) — гипотеза интервалов; давность сама по себе не подтверждает сохранение.`,
      windowsDays: [...intervalPolicy.windowsDays].sort((a, b) => a - b),
    },
    ...hypothesisPrerequisiteNotes,
  ];
  if (selected?.branch === "consolidation") {
    const fact = selected.facts.find((item) => item.includes("окно D"));
    hypotheses.push({
      hypothesisId: "retention-window-hypothesis",
      status: "hypothesis",
      statement: `Закрепление назначено по гипотезе окна интервалов${fact ? `: ${fact}` : ""}; это план наблюдения, не подтверждённые данные.`,
    });
  }
  for (const gap of input.gaps) {
    if (gap.status === "open" && !gap.confirmed) {
      hypotheses.push({
        hypothesisId: `gap:${gap.gapId}`,
        status: "hypothesis",
        statement: `Пробел ${gap.gapId} не подтверждён; на приоритет и подтверждённые факты не влияет.`,
      });
    }
  }
  const dedupedHypotheses = new Map<string, HypothesisRecord>();
  for (const hypothesis of hypotheses) {
    const key = `${hypothesis.hypothesisId}::${hypothesis.statement}`;
    if (!dedupedHypotheses.has(key)) dedupedHypotheses.set(key, hypothesis);
  }
  const sortedHypotheses = [...dedupedHypotheses.values()].sort((left, right) => {
    const byId = compareStrings(left.hypothesisId, right.hypothesisId);
    if (byId !== 0) return byId;
    return compareStrings(left.statement, right.statement);
  });

  const decision: SelectionDecision = {
    resultVersion: SELECTION_DECISION_VERSION,
    policyVersion: SELECTION_POLICY_VERSION,
    computedAt: input.computedAt,
    synthetic: input.synthetic,
    outcome,
    selected,
    reasonCodes: topReasonCodes,
    explanation,
    audit: {
      policyVersion: SELECTION_POLICY_VERSION,
      objectives: auditObjectives,
      tasks: auditTasks,
      duplicates: duplicateAudits,
      prerequisites: prerequisiteAudit,
    },
    evidence: {
      confirmed: confirmed.slice(0, 60),
      hypotheses: sortedHypotheses,
    },
    unchangedState: {
      selfAssessment: input.selfAssessment ?? null,
      grade: input.currentGrade ?? null,
      changed: { selfAssessment: false, grade: false },
    },
    safety: {
      answerKeyIncluded: false,
      personalDataIncluded: false,
      unconfirmedMaterialsAllowed: false,
    },
  };

  // Контроль формы результата и запрета утечки эталона/ПДн.
  const resultCheck = selectionDecisionSchema.safeParse(decision);
  if (!resultCheck.success) {
    throw new Error(
      `DS-09.6: результат не соответствует схеме: ${resultCheck.error.issues
        .map((issue) => `${issue.path.join(".") || "root"}: ${issue.message}`)
        .join("; ")}`,
    );
  }
  const serialized = JSON.stringify(decision);
  const forbidden = [
    "\"answerKey\":",
    "\"referenceSolution\":",
    "\"correctOptionIds\":",
    "\"correctFixId\":",
    "\"acceptedOptionIds\":",
    "\"correctErrorItemIds\":",
    "\"correctOrder\":",
    "\"expertInstructions\":",
  ];
  for (const marker of forbidden) {
    if (serialized.includes(marker)) {
      throw new Error(`DS-09.6: в результат попал запрещённый маркер эталона: ${marker}`);
    }
  }
  return decision;
}

/**
 * Безопасная точка входа: сначала строгий разбор входа, затем детерминированный
 * выбор. Ошибка входа возвращается как issues, а не как исключение.
 */
export function selectNextLearningObjectiveSafe(raw: unknown): SelectionResult {
  const parsed = parseSelectionInput(raw);
  if (!parsed.ok) return { ok: false, issues: parsed.issues };
  return { ok: true, decision: selectNextLearningObjective(parsed.input) };
}

/**
 * Серверная точка входа: клиентский флаг synthetic не открывает тестовую
 * область и проектные ID. В fixture-раннере флаг задаёт только сервер.
 */
export function selectNextLearningObjectiveWithRuntimePolicy(
  raw: unknown,
  options: { fixtureRuntime: boolean },
): SelectionDecision | SelectionFailure {
  const parsed = parseSelectionInput(raw);
  if (!parsed.ok) return { ok: false, issues: parsed.issues };
  const synthetic = options.fixtureRuntime ? parsed.input.synthetic : false;
  return selectNextLearningObjective({ ...parsed.input, synthetic });
}

export const SELECTION_ENGINE_MODULE = Object.freeze({
  policyVersion: SELECTION_POLICY_VERSION,
  decisionVersion: SELECTION_DECISION_VERSION,
  deterministic: true,
  llmCalls: false,
  networkCalls: false,
});

export { isReasonCode };
