import {
  canonicalJson,
  compareByKeys,
  compareStrings,
  isoToMs,
  sortUniqueStrings,
} from "../learning-selection/utils.ts";
import {
  parseSelectionInput,
  selectNextLearningObjective,
  type SelectionDecision,
  type SelectionInput,
} from "../learning-selection/index.ts";
import { toPublicLearningTask } from "../learning-components/public-view.ts";
import type { PublicLearningTask } from "../learning-components/types.ts";
import { validateLearningTask } from "../learning-components/validation.ts";
import {
  classifyAttempt,
  findRepeatedErrorGroups,
  type AttemptClassificationResult,
} from "./classification.ts";
import {
  ENGAGEMENT_SCENARIO_REASON_CODES,
  ENGAGEMENT_BATCH_RESULT_VERSION,
  ENGAGEMENT_SCENARIO_INPUT_SCHEMA_VERSION,
  ENGAGEMENT_SCENARIO_RESULT_VERSION,
  ENGAGEMENT_POLICY_VERSION,
  type AttemptClassification,
  type EngagementScenarioReasonCode,
} from "./constants.ts";
import { evaluateAchievements } from "./achievements.ts";
import { evaluateWeeklyGoals, type GoalEvaluationResult, type GoalSnapshot } from "./goals.ts";
import {
  assertNoForbiddenOutputKeys,
  compositeCaseSchema,
  type CompositeCase,
  parseEngagementBatchInput,
  parseEngagementScenarioInput,
  type AchievementIssuance,
  type AttemptEvidence,
  type EngagementBatchInput,
  type EngagementScope,
  type EngagementScenarioInput,
  type SavedStep,
  type ScenarioCore,
} from "./schemas.ts";
import { daysBetweenInstants, weekKey } from "./time.ts";

export interface ScenarioAttemptItem {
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
  occurredAt: string;
  occurredAtMs: number;
  classification: AttemptClassification;
  successConfirmed: boolean;
  meaningfulConfirmed: boolean;
  errorEligible: boolean;
  transferContextValid: boolean;
  reasonCodes: string[];
}

export interface ScenarioNextTask {
  source: "saved_step" | "selection";
  taskId: string;
  taskVersion: number;
  objectiveId: string;
  objectiveVersion: number;
  branch: string;
  variantKind: string;
  durationMinutes: number;
  contextId: string;
  componentId: string;
  componentVersion: number;
  publicTask: PublicLearningTask;
  priorityScore?: number;
}

export interface ScenarioReturnPlan {
  returnedAfterBreak: boolean;
  daysSinceLastActivity: number | null;
  missedWeeks: number;
  savedStepPreserved: boolean;
  progressPreserved: true;
  penaltyApplied: false;
  progressZeroed: false;
  mode: "resume_saved_step" | "next_selection" | "await_expert_review" | "no_action";
  restartFromBeginning: boolean;
  savedStepStatus:
    | "none"
    | "valid"
    | "unavailable"
    | "archived"
    | "unconfirmed"
    | "version_mismatch";
  savedStepReasonCodes: EngagementScenarioReasonCode[];
  savedStep: SavedStep | null;
  nextTask: ScenarioNextTask | null;
  nextSelectionReasonCodes: string[];
  nextSelectionExplanation: string;
}

export interface EngagementScenarioResult {
  resultVersion: typeof ENGAGEMENT_SCENARIO_RESULT_VERSION;
  policyVersion: typeof ENGAGEMENT_POLICY_VERSION;
  schemaVersion: typeof ENGAGEMENT_SCENARIO_INPUT_SCHEMA_VERSION;
  computedAt: string;
  synthetic: boolean;
  scope: EngagementScope & { timezone: string };
  goal: GoalSnapshot | null;
  goalProcessing: GoalEvaluationResult["processing"];
  returnPlan: ScenarioReturnPlan;
  attemptClassification: {
    duplicatesCollapsed: number;
    counts: Record<AttemptClassification, number>;
    items: ScenarioAttemptItem[];
  };
  repeatedErrors: {
    repeatedObjectiveIds: string[];
    groups: Array<{ objectiveId: string; code: string; attemptIds: string[] }>;
  };
  achievements: {
    newlyIssued: AchievementIssuance[];
    alreadyIssued: Array<{
      achievementId: string;
      achievementVersion: number;
      key: string;
      issuanceId: string;
    }>;
    ledger: AchievementIssuance[];
    foreignLedgerEntriesIgnored: number;
  };
  selection: {
    resultVersion: string;
    policyVersion: string;
    outcome: string;
    selected: {
      objectiveId: string;
      objectiveVersion: number;
      taskId: string;
      taskVersion: number;
      branch: string;
      variantKind: string;
      durationMinutes: number;
      componentId: string;
      componentVersion: number;
      priorityScore: number;
      publicTask: PublicLearningTask;
      reasonCodes: string[];
    } | null;
    reasonCodes: string[];
    explanation: string;
    exclusions: {
      objectives: Array<{
        objectiveId: string;
        objectiveVersion: number;
        decision: string;
        reasonCodes: string[];
        detailCodes: string[];
      }>;
      tasks: Array<{
        objectiveId: string;
        objectiveVersion: number;
        taskId: string;
        taskVersion: number;
        decision: string;
        reasonCodes: string[];
        validationCodes: string[];
      }>;
      duplicates: Array<{
        targetKind: string;
        id: string;
        version: number;
        action: string;
        count: number;
      }>;
    };
    archivedExcluded: {
      objectiveIds: string[];
      tasks: Array<{ taskId: string; taskVersion: number }>;
    };
  };
  unchangedState: {
    selfAssessment: EngagementScenarioInput["selfAssessment"] | null;
    grade: EngagementScenarioInput["currentGrade"] | null;
    changed: { selfAssessment: false; grade: false };
  };
  reasonCodes: EngagementScenarioReasonCode[];
  safety: {
    answerKeyIncluded: false;
    answerContentIncluded: false;
    personalDataIncluded: false;
    notificationsSent: false;
  };
}

export interface EngagementBatchResult {
  resultVersion: typeof ENGAGEMENT_BATCH_RESULT_VERSION;
  policyVersion: typeof ENGAGEMENT_POLICY_VERSION;
  computedAt: string;
  synthetic: boolean;
  scenariosSeparated: true;
  scopeKeys: string[];
  results: EngagementScenarioResult[];
  safety: {
    answerKeyIncluded: false;
    answerContentIncluded: false;
    personalDataIncluded: false;
    notificationsSent: false;
  };
}

type ScenarioResultSafe =
  | { ok: true; result: EngagementScenarioResult }
  | { ok: false; issues: string[] };

type BatchResultSafe =
  | { ok: true; result: EngagementBatchResult }
  | { ok: false; issues: string[] };

const MATERIAL_CODES = new Set<string>([
  "MATERIAL_UNCONFIRMED",
  "MATERIAL_NOT_ACCEPTED",
  "MATERIAL_DISCOVERY_ONLY",
  "MATERIAL_FRAGMENT_MISSING",
]);

const VERSION_CODES = new Set<string>([
  "OBJECTIVE_OLD_VERSION",
  "OBJECTIVE_DUPLICATE_CONFLICT",
  "OBJECTIVE_INVALID",
  "TASK_INVALID",
  "TASK_VERSION_INCOMPATIBLE",
  "TASK_DUPLICATE_CONFLICT",
  "TASK_OLD_VERSION",
  "TASK_OBJECTIVE_MISMATCH",
  "TASK_OBJECTIVE_VERSION_MISMATCH",
  "TASK_DUPLICATE_CONFLICT",
  "PLACEHOLDER_ID_NOT_ALLOWED",
]);

function cloneJson<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

function readObjectiveIdentity(candidate: unknown): { objectiveId: string; version: number } | null {
  if (!candidate || typeof candidate !== "object" || Array.isArray(candidate)) return null;
  const record = candidate as Record<string, unknown>;
  if (typeof record.objectiveId !== "string") return null;
  const version = typeof record.version === "number" ? record.version : 1;
  return { objectiveId: record.objectiveId, version };
}

function readTaskIdentity(candidate: unknown): {
  taskId: string;
  taskVersion: number;
  contextId: string;
  variantKind: string;
  durationMinutes: number;
} | null {
  if (!candidate || typeof candidate !== "object" || Array.isArray(candidate)) return null;
  const record = candidate as Record<string, unknown>;
  const task = record.task;
  if (!task || typeof task !== "object" || Array.isArray(task)) return null;
  const taskRecord = task as Record<string, unknown>;
  const context = taskRecord.context;
  if (!context || typeof context !== "object" || Array.isArray(context)) return null;
  if (
    typeof taskRecord.taskId !== "string" ||
    typeof taskRecord.taskVersion !== "number" ||
    typeof (context as Record<string, unknown>).contextId !== "string" ||
    typeof record.variantKind !== "string" ||
    typeof record.durationMinutes !== "number"
  ) {
    return null;
  }
  return {
    taskId: taskRecord.taskId,
    taskVersion: taskRecord.taskVersion,
    contextId: String((context as Record<string, unknown>).contextId),
    variantKind: record.variantKind,
    durationMinutes: record.durationMinutes,
  };
}

function readObjectiveBaseContext(
  candidate: unknown,
  professionId: string,
): string | null {
  if (!candidate || typeof candidate !== "object" || Array.isArray(candidate)) return null;
  const objective = (candidate as Record<string, unknown>).objective;
  if (!objective || typeof objective !== "object" || Array.isArray(objective)) return null;
  const variants = (objective as Record<string, unknown>).professionVariants;
  if (!Array.isArray(variants)) return null;
  for (const variant of variants) {
    if (!variant || typeof variant !== "object" || Array.isArray(variant)) continue;
    const record = variant as Record<string, unknown>;
    if (record.professionId === professionId && typeof record.contextId === "string") {
      return record.contextId;
    }
  }
  return null;
}

interface PreparedSelection {
  original: SelectionInput;
  filtered: SelectionInput;
  decision: SelectionDecision;
  archivedObjectiveIds: string[];
  archivedTasks: Array<{ taskId: string; taskVersion: number }>;
  taskCandidates: Map<
    string,
    {
      taskId: string;
      taskVersion: number;
      objectiveId: string;
      objectiveVersion: number;
      contextId: string;
      variantKind: string;
      durationMinutes: number;
      task: unknown;
    }
  >;
  objectiveBaseContexts: Map<string, string>;
  objectiveAuditByKey: Map<string, SelectionDecision["audit"]["objectives"][number]>;
  taskAuditByKey: Map<string, SelectionDecision["audit"]["tasks"][number]>;
  taskVersionsById: Map<string, number[]>;
}

function prepareScenario(params: {
  scenario: EngagementScenarioInput;
}): { ok: true; prepared: PreparedSelection } | { ok: false; issues: string[] } {
  const scenario = params.scenario;
  const parsedSelection = parseSelectionInput(scenario.selectionInput);
  if (!parsedSelection.ok) {
    return {
      ok: false,
      issues: parsedSelection.issues.map((issue) => `selectionInput.${issue}`),
    };
  }
  const selectionInput = parsedSelection.input;
  const issues: string[] = [];
  if (selectionInput.professionId !== scenario.professionId) {
    issues.push("SCOPE_MISMATCH: профессия сценария и selectionInput не совпадает");
  }
  if (
    selectionInput.targetGrade.gradeId !== scenario.targetGrade.gradeId ||
    selectionInput.targetGrade.level !== scenario.targetGrade.level
  ) {
    issues.push("SCOPE_MISMATCH: грейд сценария и selectionInput не совпадает");
  }
  if (isoToMs(selectionInput.computedAt) !== isoToMs(scenario.computedAt)) {
    issues.push("COMPUTED_AT_MISMATCH: дата расчёта сценария и selectionInput не совпадает");
  }
  if (issues.length > 0) return { ok: false, issues };

  const archived = scenario.archived ?? { objectiveIds: [], tasks: [] };
  const archivedObjectiveSet = new Set(archived.objectiveIds);
  const archivedTaskKeys = new Set(
    archived.tasks.map((item) => `${item.taskId}@${item.taskVersion}`),
  );
  const archivedObjectiveIdsFound: string[] = [];
  const archivedTasksFound: Array<{ taskId: string; taskVersion: number }> = [];
  const filtered = cloneJson(selectionInput);
  filtered.objectives = filtered.objectives.filter((candidate) => {
    const identity = readObjectiveIdentity(candidate.objective);
    if (identity && archivedObjectiveSet.has(identity.objectiveId)) {
      archivedObjectiveIdsFound.push(identity.objectiveId);
      return false;
    }
    return true;
  });
  filtered.tasks = filtered.tasks.filter((candidate) => {
    const identity = readTaskIdentity(candidate);
    if (identity && archivedTaskKeys.has(`${identity.taskId}@${identity.taskVersion}`)) {
      archivedTasksFound.push({
        taskId: identity.taskId,
        taskVersion: identity.taskVersion,
      });
      return false;
    }
    return true;
  });

  const decision = selectNextLearningObjective(filtered);
  const taskCandidates = new Map<string, PreparedSelection["taskCandidates"] extends Map<string, infer V> ? V : never>();
  const taskVersionsById = new Map<string, number[]>();
  for (const candidate of filtered.tasks) {
    const identity = readTaskIdentity(candidate);
    if (!identity) continue;
    const key = `${candidate.objectiveId}@${candidate.objectiveVersion}|${identity.taskId}@${identity.taskVersion}`;
    taskCandidates.set(key, {
      taskId: identity.taskId,
      taskVersion: identity.taskVersion,
      objectiveId: candidate.objectiveId,
      objectiveVersion: candidate.objectiveVersion,
      contextId: identity.contextId,
      variantKind: identity.variantKind,
      durationMinutes: identity.durationMinutes,
      task: candidate.task,
    });
    const versions = taskVersionsById.get(identity.taskId) ?? [];
    versions.push(identity.taskVersion);
    taskVersionsById.set(identity.taskId, versions);
  }
  const objectiveBaseContexts = new Map<string, string>();
  for (const candidate of filtered.objectives) {
    const identity = readObjectiveIdentity(candidate.objective);
    if (!identity) continue;
    const base = readObjectiveBaseContext(candidate, scenario.professionId);
    if (base) objectiveBaseContexts.set(`${identity.objectiveId}@${identity.version}`, base);
  }
  const objectiveAuditByKey = new Map<string, SelectionDecision["audit"]["objectives"][number]>();
  for (const entry of decision.audit.objectives) {
    objectiveAuditByKey.set(`${entry.objectiveId}@${entry.objectiveVersion}`, entry);
  }
  const taskAuditByKey = new Map<string, SelectionDecision["audit"]["tasks"][number]>();
  for (const entry of decision.audit.tasks) {
    taskAuditByKey.set(
      `${entry.objectiveId}@${entry.objectiveVersion}|${entry.taskId}@${entry.taskVersion}`,
      entry,
    );
  }
  return {
    ok: true,
    prepared: {
      original: selectionInput,
      filtered,
      decision,
      archivedObjectiveIds: sortUniqueStrings(archivedObjectiveIdsFound),
      archivedTasks: archivedTasksFound.sort((left, right) =>
        compareByKeys(left, right, [
          (item) => item.taskId,
          (item) => item.taskVersion,
        ]),
      ),
      taskCandidates,
      objectiveBaseContexts,
      objectiveAuditByKey,
      taskAuditByKey,
      taskVersionsById,
    },
  };
}

function mapAuditFailureToCode(reasonCodes: string[], detailCodes: string[]): EngagementScenarioReasonCode {
  const all = [...reasonCodes, ...detailCodes];
  if (all.some((code) => MATERIAL_CODES.has(code) || code.includes("MATERIAL_"))) {
    return "ATTEMPT_UNCONFIRMED_TASK";
  }
  if (all.some((code) => VERSION_CODES.has(code))) return "ATTEMPT_INCOMPATIBLE_TASK";
  return "ATTEMPT_INCOMPATIBLE_TASK";
}

interface VerifiedAttempt {
  evidence: AttemptEvidence;
  occurredAtMs: number;
  classification: AttemptClassificationResult;
}

function verifyAttempts(params: {
  prepared: PreparedSelection;
  scenario: EngagementScenarioInput;
  computedAtMs: number;
}): {
  ok: true;
  items: ScenarioAttemptItem[];
  verified: VerifiedAttempt[];
  duplicatesCollapsed: number;
} | { ok: false; issues: string[] } {
  const { prepared, scenario, computedAtMs } = params;
  const archivedObjectiveSet = new Set(prepared.archivedObjectiveIds);
  const archivedTaskSet = new Set(
    prepared.archivedTasks.map((item) => `${item.taskId}@${item.taskVersion}`),
  );
  // Повтор одного attemptId с тем же содержимым сворачивается; конфликт
  // разных данных одного attemptId исключается как недостоверный.
  const groupedAttempts = new Map<string, AttemptEvidence[]>();
  for (const evidence of scenario.attempts) {
    const list = groupedAttempts.get(evidence.attemptId) ?? [];
    list.push(evidence);
    groupedAttempts.set(evidence.attemptId, list);
  }
  const uniqueAttempts: AttemptEvidence[] = [];
  const conflictAttemptIds = new Set<string>();
  let duplicatesCollapsed = 0;
  for (const attemptId of [...groupedAttempts.keys()].sort(compareStrings)) {
    const group = groupedAttempts.get(attemptId)!;
    const distinct = new Set(group.map((item) => canonicalJson(item)));
    if (distinct.size > 1) {
      conflictAttemptIds.add(attemptId);
      continue;
    }
    if (group.length > 1) duplicatesCollapsed += group.length - 1;
    uniqueAttempts.push(group[0]!);
  }
  const sorted = [...uniqueAttempts].sort((left, right) =>
    compareByKeys(left, right, [
      (item) => isoToMs(item.occurredAt),
      (item) => item.attemptId,
    ]),
  );
  const items: ScenarioAttemptItem[] = [];
  const verified: VerifiedAttempt[] = [];
  for (const attemptId of [...conflictAttemptIds].sort(compareStrings)) {
    const evidence = groupedAttempts.get(attemptId)![0]!;
    items.push({
      attemptId: evidence.attemptId,
      taskId: evidence.taskId,
      taskVersion: evidence.taskVersion,
      objectiveId: evidence.objectiveId,
      objectiveVersion: evidence.objectiveVersion,
      contextId: evidence.contextId,
      baseContextId: evidence.baseContextId,
      variantKind: evidence.variantKind,
      attemptNumber: evidence.attemptNumber,
      status: evidence.status,
      supportLevel: evidence.supportLevel,
      hintsUsed: evidence.hintsUsed,
      errorCodes: [...new Set(evidence.errorCodes)].sort(compareStrings),
      occurredAt: evidence.occurredAt,
      occurredAtMs: isoToMs(evidence.occurredAt),
      classification: "unverified",
      successConfirmed: false,
      meaningfulConfirmed: false,
      errorEligible: false,
      transferContextValid: false,
      reasonCodes: ["ATTEMPT_DUPLICATE_CONFLICT"],
    });
  }
  for (const evidence of sorted) {
    const occurredAtMs = isoToMs(evidence.occurredAt);
    const baseItem: ScenarioAttemptItem = {
      attemptId: evidence.attemptId,
      taskId: evidence.taskId,
      taskVersion: evidence.taskVersion,
      objectiveId: evidence.objectiveId,
      objectiveVersion: evidence.objectiveVersion,
      contextId: evidence.contextId,
      baseContextId: evidence.baseContextId,
      variantKind: evidence.variantKind,
      attemptNumber: evidence.attemptNumber,
      status: evidence.status,
      supportLevel: evidence.supportLevel,
      hintsUsed: evidence.hintsUsed,
      errorCodes: [...new Set(evidence.errorCodes)].sort(compareStrings),
      occurredAt: evidence.occurredAt,
      occurredAtMs,
      classification: "unverified",
      successConfirmed: false,
      meaningfulConfirmed: false,
      errorEligible: false,
      transferContextValid: false,
      reasonCodes: [],
    };
    const reject = (code: EngagementScenarioReasonCode) => {
      baseItem.reasonCodes = [code];
      items.push(baseItem);
    };
    if (occurredAtMs > computedAtMs) {
      reject("ATTEMPT_FUTURE_EXCLUDED");
      continue;
    }
    if (conflictAttemptIds.has(evidence.attemptId)) {
      reject("ATTEMPT_DUPLICATE_CONFLICT");
      continue;
    }
    const taskKey = `${evidence.objectiveId}@${evidence.objectiveVersion}|${evidence.taskId}@${evidence.taskVersion}`;
    const taskArchivedKey = `${evidence.taskId}@${evidence.taskVersion}`;
    if (archivedObjectiveSet.has(evidence.objectiveId) || archivedTaskSet.has(taskArchivedKey)) {
      reject("ATTEMPT_ARCHIVED_TASK");
      continue;
    }
    const taskAudit = prepared.taskAuditByKey.get(taskKey);
    const objectiveAudit = prepared.objectiveAuditByKey.get(
      `${evidence.objectiveId}@${evidence.objectiveVersion}`,
    );
    const candidate = prepared.taskCandidates.get(taskKey);
    if (!taskAudit || !objectiveAudit || !candidate) {
      const versions = prepared.taskVersionsById.get(evidence.taskId) ?? [];
      if (versions.length > 0 && !versions.includes(evidence.taskVersion)) {
        reject("ATTEMPT_INCOMPATIBLE_TASK");
      } else {
        reject("ATTEMPT_UNKNOWN_TASK");
      }
      continue;
    }
    const objectiveReasons = [
      ...objectiveAudit.reasonCodes,
      ...objectiveAudit.detailCodes,
    ];
    if (objectiveAudit.decision === "excluded") {
      reject(mapAuditFailureToCode(objectiveReasons, []));
      continue;
    }
    if (taskAudit.decision === "excluded") {
      const onlyTooLong =
        taskAudit.reasonCodes.length > 0 &&
        taskAudit.reasonCodes.every((code) => code === "TASK_TOO_LONG");
      if (!(onlyTooLong || objectiveAudit.decision === "pending")) {
        reject(mapAuditFailureToCode(taskAudit.reasonCodes, taskAudit.validationCodes));
        continue;
      }
    }
    if (candidate.variantKind !== evidence.variantKind) {
      reject("ATTEMPT_TASK_MISMATCH");
      continue;
    }
    if (candidate.contextId !== evidence.contextId) {
      reject("ATTEMPT_CONTEXT_MISMATCH");
      continue;
    }
    const expectedBase = prepared.objectiveBaseContexts.get(
      `${evidence.objectiveId}@${evidence.objectiveVersion}`,
    );
    if (!expectedBase || expectedBase !== evidence.baseContextId) {
      reject("ATTEMPT_CONTEXT_MISMATCH");
      continue;
    }
    const classification = classifyAttempt({
      status: evidence.status,
      supportLevel: evidence.supportLevel,
      hintsUsed: evidence.hintsUsed,
      variantKind: evidence.variantKind,
      contextId: evidence.contextId,
      baseContextId: evidence.baseContextId,
    });
    baseItem.classification = classification.classification;
    baseItem.successConfirmed = classification.successConfirmed;
    baseItem.meaningfulConfirmed = classification.meaningfulConfirmed;
    baseItem.errorEligible = classification.errorEligible && evidence.errorCodes.length > 0;
    baseItem.transferContextValid = classification.transferContextValid;
    baseItem.reasonCodes = sortUniqueStrings([
      "ATTEMPT_VERIFIED",
      ...classification.reasonCodes,
    ]);
    items.push(baseItem);
    verified.push({ evidence, occurredAtMs, classification });
  }
  return { ok: true, items, verified, duplicatesCollapsed };
}

type SavedStepStatus = ScenarioReturnPlan["savedStepStatus"];

function validateSavedStep(params: {
  prepared: PreparedSelection;
  scenario: EngagementScenarioInput;
  computedAtMs: number;
}): {
  status: SavedStepStatus;
  reasonCodes: EngagementScenarioReasonCode[];
  task: ScenarioNextTask | null;
} {
  const { prepared, scenario, computedAtMs } = params;
  const saved = scenario.savedStep ?? null;
  if (!saved) {
    return { status: "none", reasonCodes: ["SAVED_STEP_NONE"], task: null };
  }
  const savedAtMs = isoToMs(saved.savedAt);
  if (savedAtMs > computedAtMs) {
    return { status: "unavailable", reasonCodes: ["SAVED_STEP_FUTURE"], task: null };
  }
  const archivedObjectiveSet = new Set(prepared.archivedObjectiveIds);
  const archivedTaskSet = new Set(
    prepared.archivedTasks.map((item) => `${item.taskId}@${item.taskVersion}`),
  );
  if (
    archivedObjectiveSet.has(saved.objectiveId) ||
    archivedTaskSet.has(`${saved.taskId}@${saved.taskVersion}`)
  ) {
    return { status: "archived", reasonCodes: ["SAVED_STEP_ARCHIVED"], task: null };
  }
  const taskKey = `${saved.objectiveId}@${saved.objectiveVersion}|${saved.taskId}@${saved.taskVersion}`;
  const candidate = prepared.taskCandidates.get(taskKey);
  if (!candidate) {
    const versions = prepared.taskVersionsById.get(saved.taskId) ?? [];
    if (versions.length > 0 && !versions.includes(saved.taskVersion)) {
      return {
        status: "version_mismatch",
        reasonCodes: ["SAVED_STEP_VERSION_MISMATCH"],
        task: null,
      };
    }
    return { status: "unavailable", reasonCodes: ["SAVED_STEP_UNAVAILABLE"], task: null };
  }
  const objectiveAudit = prepared.objectiveAuditByKey.get(
    `${saved.objectiveId}@${saved.objectiveVersion}`,
  );
  const taskAudit = prepared.taskAuditByKey.get(taskKey);
  if (!objectiveAudit || !taskAudit) {
    return { status: "unavailable", reasonCodes: ["SAVED_STEP_UNAVAILABLE"], task: null };
  }
  if (candidate.contextId !== saved.contextId || candidate.variantKind !== saved.variantKind) {
    return { status: "unavailable", reasonCodes: ["SAVED_STEP_CONTEXT_MISMATCH"], task: null };
  }
  if (candidate.durationMinutes > prepared.original.availableTimeMinutes) {
    return {
      status: "unavailable",
      reasonCodes: ["SAVED_STEP_INSUFFICIENT_TIME"],
      task: null,
    };
  }
  const objectiveCodes = [...objectiveAudit.reasonCodes, ...objectiveAudit.detailCodes];
  if (objectiveAudit.decision === "excluded") {
    if (objectiveCodes.some((code) => MATERIAL_CODES.has(code) || code.includes("MATERIAL_"))) {
      return { status: "unconfirmed", reasonCodes: ["SAVED_STEP_UNCONFIRMED"], task: null };
    }
    if (objectiveCodes.some((code) => VERSION_CODES.has(code))) {
      return {
        status: "version_mismatch",
        reasonCodes: ["SAVED_STEP_VERSION_MISMATCH"],
        task: null,
      };
    }
    return { status: "unavailable", reasonCodes: ["SAVED_STEP_UNAVAILABLE"], task: null };
  }
  if (objectiveAudit.decision === "pending") {
    return { status: "unavailable", reasonCodes: ["SAVED_STEP_UNAVAILABLE"], task: null };
  }
  if (taskAudit.decision === "excluded") {
    const onlyTooLong =
      taskAudit.reasonCodes.length > 0 &&
      taskAudit.reasonCodes.every((code) => code === "TASK_TOO_LONG");
    if (onlyTooLong) {
      return {
        status: "unavailable",
        reasonCodes: ["SAVED_STEP_INSUFFICIENT_TIME"],
        task: null,
      };
    }
    if (taskAudit.reasonCodes.some((code) => MATERIAL_CODES.has(code))) {
      return { status: "unconfirmed", reasonCodes: ["SAVED_STEP_UNCONFIRMED"], task: null };
    }
    if (taskAudit.reasonCodes.some((code) => VERSION_CODES.has(code))) {
      return {
        status: "version_mismatch",
        reasonCodes: ["SAVED_STEP_VERSION_MISMATCH"],
        task: null,
      };
    }
    return { status: "unavailable", reasonCodes: ["SAVED_STEP_UNAVAILABLE"], task: null };
  }
  const validation = validateLearningTask(candidate.task);
  if (!validation.ok || !validation.task) {
    return { status: "unavailable", reasonCodes: ["SAVED_STEP_UNAVAILABLE"], task: null };
  }
  let publicTask: PublicLearningTask;
  try {
    publicTask = toPublicLearningTask(validation.task);
  } catch {
    return { status: "unavailable", reasonCodes: ["SAVED_STEP_UNAVAILABLE"], task: null };
  }
  const branch = "resume_draft";
  const nextTask: ScenarioNextTask = {
    source: "saved_step",
    taskId: saved.taskId,
    taskVersion: saved.taskVersion,
    objectiveId: saved.objectiveId,
    objectiveVersion: saved.objectiveVersion,
    branch,
    variantKind: saved.variantKind,
    durationMinutes: candidate.durationMinutes,
    contextId: saved.contextId,
    componentId: validation.task.componentId,
    componentVersion: validation.task.componentVersion,
    publicTask,
  };
  return { status: "valid", reasonCodes: ["SAVED_STEP_RESUMED"], task: nextTask };
}

function buildNextTaskFromSelection(decision: SelectionDecision): ScenarioNextTask | null {
  if (!decision.selected) return null;
  const selected = decision.selected;
  return {
    source: "selection",
    taskId: selected.taskId,
    taskVersion: selected.taskVersion,
    objectiveId: selected.objectiveId,
    objectiveVersion: selected.objectiveVersion,
    branch: selected.branch,
    variantKind: selected.variantKind,
    durationMinutes: selected.durationMinutes,
    contextId: selected.publicTask.context.contextId,
    componentId: selected.componentId,
    componentVersion: selected.componentVersion,
    publicTask: selected.publicTask,
    priorityScore: selected.priorityScore,
  };
}

function buildSelectionSummary(prepared: PreparedSelection): EngagementScenarioResult["selection"] {
  const decision = prepared.decision;
  return {
    resultVersion: decision.resultVersion,
    policyVersion: decision.policyVersion,
    outcome: decision.outcome,
    selected: decision.selected
      ? {
          objectiveId: decision.selected.objectiveId,
          objectiveVersion: decision.selected.objectiveVersion,
          taskId: decision.selected.taskId,
          taskVersion: decision.selected.taskVersion,
          branch: decision.selected.branch,
          variantKind: decision.selected.variantKind,
          durationMinutes: decision.selected.durationMinutes,
          componentId: decision.selected.componentId,
          componentVersion: decision.selected.componentVersion,
          priorityScore: decision.selected.priorityScore,
          publicTask: decision.selected.publicTask,
          reasonCodes: [...decision.selected.reasonCodes],
        }
      : null,
    reasonCodes: [...decision.reasonCodes],
    explanation: decision.explanation,
    exclusions: {
      objectives: decision.audit.objectives
        .filter((entry) => entry.decision === "excluded" || entry.decision === "pending")
        .map((entry) => ({
          objectiveId: entry.objectiveId,
          objectiveVersion: entry.objectiveVersion,
          decision: entry.decision,
          reasonCodes: [...entry.reasonCodes],
          detailCodes: [...entry.detailCodes],
        })),
      tasks: decision.audit.tasks
        .filter((entry) => entry.decision === "excluded")
        .map((entry) => ({
          objectiveId: entry.objectiveId,
          objectiveVersion: entry.objectiveVersion,
          taskId: entry.taskId,
          taskVersion: entry.taskVersion,
          decision: entry.decision,
          reasonCodes: [...entry.reasonCodes],
          validationCodes: [...entry.validationCodes],
        })),
      duplicates: decision.audit.duplicates.map((entry) => ({ ...entry })),
    },
    archivedExcluded: {
      objectiveIds: [...prepared.archivedObjectiveIds],
      tasks: prepared.archivedTasks.map((item) => ({ ...item })),
    },
  };
}

/**
 * Детерминированный сценарий возвращения: недельная цель, сохранённый шаг,
 * перенос, классификация попыток и достижения. Следующая цель и допуск
 * заданий берутся из DS-09.6 (`selectNextLearningObjective`); собственное
 * ранжирование не дублируется. Архивные позиции исключаются до вызова DS-09.6.
 */
export function evaluateReturnScenario(
  scenario: EngagementScenarioInput,
): EngagementScenarioResult {
  const computedAtMs = isoToMs(scenario.computedAt);
  const preparedResult = prepareScenario({ scenario });
  if (!preparedResult.ok) {
    throw new Error(`DS-09.7: ${preparedResult.issues.join("; ")}`);
  }
  const prepared = preparedResult.prepared;

  const attemptResult = verifyAttempts({ prepared, scenario, computedAtMs });
  if (!attemptResult.ok) {
    throw new Error(`DS-09.7: ${attemptResult.issues.join("; ")}`);
  }
  const attemptItems = attemptResult.items;
  const verifiedAttempts = attemptResult.verified;
  const counts: Record<AttemptClassification, number> = {
    independent: 0,
    transfer: 0,
    assisted: 0,
    awaiting_expert: 0,
    failed: 0,
    invalid_response: 0,
    draft: 0,
    unverified: 0,
  };
  for (const item of attemptItems) counts[item.classification] += 1;

  const meaningfulActions = verifiedAttempts
    .filter((item) => item.classification.meaningfulConfirmed)
    .map((item) => ({
      attemptId: item.evidence.attemptId,
      occurredAt: item.evidence.occurredAt,
      occurredAtMs: item.occurredAtMs,
      objectiveId: item.evidence.objectiveId,
    }))
    .sort((left, right) =>
      compareByKeys(left, right, [
        (item) => item.occurredAtMs,
        (item) => item.attemptId,
      ]),
    );
  const goalResult = evaluateWeeklyGoals({
    goalActions: scenario.goalActions,
    computedAt: scenario.computedAt,
    timeZone: scenario.timezone,
    meaningfulActions,
  });
  const currentGoal = goalResult.currentGoal;

  const repeatedGroupsRaw = findRepeatedErrorGroups(
    verifiedAttempts
      .filter((item) => item.classification.errorEligible)
      .map((item) => ({
        attemptId: item.evidence.attemptId,
        objectiveId: item.evidence.objectiveId,
        errorCodes: item.evidence.errorCodes,
        errorEligible: item.classification.errorEligible,
        occurredAtMs: item.occurredAtMs,
      })),
  );
  const repeatedGroups = repeatedGroupsRaw.map((group) => ({
    objectiveId: group.objectiveId,
    code: group.code,
    attemptIds: [...group.attemptIds],
  }));
  const repeatedObjectiveIds = sortUniqueStrings(
    repeatedGroups.map((group) => group.objectiveId),
  );

  const savedResult = validateSavedStep({ prepared, scenario, computedAtMs });

  const scope: EngagementScope = {
    learnerRef: scenario.learnerRef,
    professionId: scenario.professionId,
    grade: {
      gradeId: scenario.targetGrade.gradeId,
      level: scenario.targetGrade.level,
    },
  };

  const achievementResult = evaluateAchievements({
    scope,
    computedAt: scenario.computedAt,
    ledger: scenario.achievementLedger,
    attempts: itemsToAchievementAttempts(attemptItems),
    goal: currentGoal,
  });

  const selectionSummary = buildSelectionSummary(prepared);
  const selectionTask = buildNextTaskFromSelection(prepared.decision);

  let mode: ScenarioReturnPlan["mode"];
  let nextTask: ScenarioNextTask | null = null;
  let nextReasonCodes: string[] = [];
  if (savedResult.status === "valid") {
    mode = "resume_saved_step";
    nextTask = savedResult.task;
    nextReasonCodes = ["SAVED_STEP_RESUMED"];
  } else if (prepared.decision.outcome === "selected" && selectionTask) {
    mode = "next_selection";
    nextTask = selectionTask;
    nextReasonCodes = ["NEXT_FROM_SELECTION"];
  } else if (prepared.decision.outcome === "await_expert_review") {
    mode = "await_expert_review";
    nextReasonCodes = ["NEXT_AWAIT_EXPERT_REVIEW"];
  } else {
    mode = "no_action";
    nextReasonCodes = ["NEXT_NO_ACTION"];
  }

  const lastActivityCandidates: number[] = [
    ...scenario.attempts
      .filter((attempt) => isoToMs(attempt.occurredAt) <= computedAtMs)
      .map((attempt) => isoToMs(attempt.occurredAt)),
    ...(scenario.savedStep && isoToMs(scenario.savedStep.savedAt) <= computedAtMs
      ? [isoToMs(scenario.savedStep.savedAt)]
      : []),
    ...scenario.goalActions
      .filter((action) => isoToMs(action.occurredAt) <= computedAtMs)
      .map((action) => isoToMs(action.occurredAt)),
  ];
  const lastActivityMs = lastActivityCandidates.length > 0 ? Math.max(...lastActivityCandidates) : null;
  const daysSinceLastActivity =
    lastActivityMs === null ? null : daysBetweenInstants(computedAtMs, lastActivityMs);
  const missedWeeks = currentGoal?.missedWeeks ?? 0;
  const returnedAfterBreak =
    missedWeeks > 0 || (daysSinceLastActivity !== null && daysSinceLastActivity >= 7);

  const goalReasonCodes: EngagementScenarioReasonCode[] = [
    ...(goalResult.reasonCodes as EngagementScenarioReasonCode[]),
    ...(currentGoal?.reasonCodes ?? []).filter((code): code is EngagementScenarioReasonCode =>
      isScenarioReasonCode(code),
    ),
  ];
  const reasonCodes = sortUniqueStrings([
    ...goalReasonCodes,
    ...savedResult.reasonCodes,
    ...attemptItems.flatMap((item) => item.reasonCodes).filter(isScenarioReasonCode),
    ...(returnedAfterBreak ? ["RETURN_AFTER_BREAK"] : []),
    ...nextReasonCodes,
    ...(prepared.archivedObjectiveIds.length > 0 ? ["OBJECTIVE_ARCHIVED_EXCLUDED"] : []),
    ...(prepared.archivedTasks.length > 0 ? ["TASK_ARCHIVED_EXCLUDED"] : []),
    ...achievementResult.reasonCodes,
    "GRADE_UNCHANGED",
    "SELF_ASSESSMENT_UNCHANGED",
    "NOTIFICATIONS_DISABLED",
    "ANSWER_KEY_EXCLUDED",
    "ANSWER_CONTENT_EXCLUDED",
    "PERSONAL_DATA_EXCLUDED",
  ]) as EngagementScenarioReasonCode[];

  const result: EngagementScenarioResult = {
    resultVersion: ENGAGEMENT_SCENARIO_RESULT_VERSION,
    policyVersion: ENGAGEMENT_POLICY_VERSION,
    schemaVersion: ENGAGEMENT_SCENARIO_INPUT_SCHEMA_VERSION,
    computedAt: scenario.computedAt,
    synthetic: scenario.synthetic,
    scope: {
      ...scope,
      timezone: scenario.timezone,
    },
    goal: currentGoal,
    goalProcessing: goalResult.processing,
    returnPlan: {
      returnedAfterBreak,
      daysSinceLastActivity,
      missedWeeks,
      savedStepPreserved: savedResult.status === "valid",
      progressPreserved: true,
      penaltyApplied: false,
      progressZeroed: false,
      mode,
      restartFromBeginning: mode === "next_selection",
      savedStepStatus: savedResult.status,
      savedStepReasonCodes: savedResult.reasonCodes,
      savedStep: scenario.savedStep ? cloneJson(scenario.savedStep) : null,
      nextTask,
      nextSelectionReasonCodes: [...prepared.decision.reasonCodes],
      nextSelectionExplanation: prepared.decision.explanation,
    },
    attemptClassification: {
      duplicatesCollapsed: attemptResult.duplicatesCollapsed,
      counts,
      items: attemptItems,
    },
    repeatedErrors: {
      repeatedObjectiveIds,
      groups: repeatedGroups,
    },
    achievements: {
      newlyIssued: achievementResult.newlyIssued,
      alreadyIssued: achievementResult.alreadyIssued,
      ledger: achievementResult.ledger,
      foreignLedgerEntriesIgnored: achievementResult.foreignLedgerEntriesIgnored,
    },
    selection: selectionSummary,
    unchangedState: {
      selfAssessment: scenario.selfAssessment ?? null,
      grade: scenario.currentGrade ?? null,
      changed: { selfAssessment: false, grade: false },
    },
    reasonCodes: sortUniqueStrings(reasonCodes) as EngagementScenarioReasonCode[],
    safety: {
      answerKeyIncluded: false,
      answerContentIncluded: false,
      personalDataIncluded: false,
      notificationsSent: false,
    },
  };
  assertNoForbiddenOutputKeys(result, "scenario");
  return result;
}

function itemsToAchievementAttempts(items: ScenarioAttemptItem[]) {
  return items.map((item) => ({
    attemptId: item.attemptId,
    objectiveId: item.objectiveId,
    occurredAt: item.occurredAt,
    occurredAtMs: item.occurredAtMs,
    classification: item.classification,
    successConfirmed: item.successConfirmed,
    errorEligible: item.errorEligible,
    errorCodes: item.errorCodes,
    variantKind: item.variantKind as AttemptEvidence["variantKind"],
    verified: item.classification !== "unverified",
  }));
}

const SCENARIO_REASON_CODE_SET = new Set<string>(ENGAGEMENT_SCENARIO_REASON_CODES);

function isScenarioReasonCode(value: string): value is EngagementScenarioReasonCode {
  return SCENARIO_REASON_CODE_SET.has(value);
}

export function evaluateReturnScenarioSafe(raw: unknown): ScenarioResultSafe {
  const parsed = parseEngagementScenarioInput(raw);
  if (!parsed.ok) return { ok: false, issues: parsed.issues };
  const prepared = prepareScenario({ scenario: parsed.input });
  if (!prepared.ok) return { ok: false, issues: prepared.issues };
  try {
    return { ok: true, result: evaluateReturnScenario(parsed.input) };
  } catch (error) {
    return {
      ok: false,
      issues: [error instanceof Error ? error.message : String(error)],
    };
  }
}

function scenarioScopeKey(core: ScenarioCore): string {
  return [
    core.learnerRef,
    core.professionId,
    core.targetGrade.gradeId,
    core.targetGrade.level,
  ].join("|");
}

export function evaluateEngagementBatch(batch: EngagementBatchInput): EngagementBatchResult {
  const keys = batch.scenarios.map(scenarioScopeKey);
  const unique = new Set(keys);
  if (unique.size !== keys.length) {
    throw new Error("DS-09.7: в пакете повторяется область learner+profession+grade");
  }
  const ordered = [...batch.scenarios].sort((left, right) =>
    compareStrings(scenarioScopeKey(left), scenarioScopeKey(right)),
  );
  const results = ordered.map((core) =>
    evaluateReturnScenario({
      ...core,
      schemaVersion: ENGAGEMENT_SCENARIO_INPUT_SCHEMA_VERSION,
      synthetic: batch.synthetic,
      computedAt: batch.computedAt,
    }),
  );
  const result: EngagementBatchResult = {
    resultVersion: ENGAGEMENT_BATCH_RESULT_VERSION,
    policyVersion: ENGAGEMENT_POLICY_VERSION,
    computedAt: batch.computedAt,
    synthetic: batch.synthetic,
    scenariosSeparated: true,
    scopeKeys: results.map((item) =>
      [
        item.scope.learnerRef,
        item.scope.professionId,
        item.scope.grade.gradeId,
        item.scope.grade.level,
      ].join("|"),
    ),
    results,
    safety: {
      answerKeyIncluded: false,
      answerContentIncluded: false,
      personalDataIncluded: false,
      notificationsSent: false,
    },
  };
  assertNoForbiddenOutputKeys(result, "batch");
  return result;
}

export function evaluateEngagementBatchSafe(raw: unknown): BatchResultSafe {
  const parsed = parseEngagementBatchInput(raw);
  if (!parsed.ok) return { ok: false, issues: parsed.issues };
  try {
    return { ok: true, result: evaluateEngagementBatch(parsed.input) };
  } catch (error) {
    return { ok: false, issues: [error instanceof Error ? error.message : String(error)] };
  }
}

export function scenarioScheduleMeta(computedAt: string, timeZone: string) {
  return {
    computedAt,
    timeZone,
    weekKey: weekKey(computedAt, timeZone),
    notificationsSent: false,
  };
}

/** Evaluate a single case without issuing extra rewards or changing the grade.
 * The caller supplies the attempt IDs recorded for this particular case run.
 */
export function evaluateCompositeCase(input: EngagementScenarioInput, definition: CompositeCase) {
  const parsed = parseEngagementScenarioInput(input);
  if (!parsed.ok) throw new Error(parsed.issues.join("; "));
  const scenario = parsed.input;
  const c = compositeCaseSchema.parse(definition);
  const started = isoToMs(c.startedAt);
  const computedAtMs = isoToMs(scenario.computedAt);
  if (c.scope.learnerRef !== scenario.learnerRef || c.scope.professionId !== scenario.professionId ||
      c.scope.grade.gradeId !== scenario.targetGrade.gradeId ||
      c.scope.grade.level !== scenario.targetGrade.level) throw new Error("CASE_SCOPE_MISMATCH");
  if (started > computedAtMs) throw new Error("CASE_NOT_STARTED");

  const preparation = prepareScenario({ scenario });
  if (!preparation.ok) throw new Error(preparation.issues.join("; "));
  const { prepared } = preparation;
  const verified = verifyAttempts({ prepared, scenario, computedAtMs });
  if (!verified.ok) throw new Error(verified.issues.join("; "));
  const ids = new Set(c.attemptIds);
  const evidence = verified.items.filter(a => ids.has(a.attemptId) &&
    a.occurredAtMs >= started && a.occurredAtMs <= computedAtMs &&
    a.contextId === c.contextId && a.classification !== "unverified");
  const actions = c.actions.map(action => {
    const objectiveKey = `${action.objectiveId}@${action.objectiveVersion}`;
    const key = `${objectiveKey}|${action.taskId}@${action.taskVersion}`;
    const candidate = prepared.taskCandidates.get(key);
    const objective = prepared.objectiveAuditByKey.get(objectiveKey);
    const audit = prepared.taskAuditByKey.get(key);
    const available = candidate?.contextId === c.contextId && !!objective &&
      objective.decision !== "excluded" && !!audit && audit.decision !== "excluded";
    const history = evidence.filter(a => a.taskId === action.taskId &&
      a.taskVersion === action.taskVersion && a.objectiveId === action.objectiveId &&
      a.objectiveVersion === action.objectiveVersion);
    const passed = history.find(a => a.successConfirmed &&
      (a.variantKind !== "transfer" || a.transferContextValid));
    const last = history.at(-1);
    const status = passed ? "completed" : !available ? "unavailable" :
      last?.classification === "awaiting_expert" || objective.decision === "pending"
        ? "awaiting_expert" : last ? "retry" : "ready";
    return { ...action, status, classification: (passed ?? last)?.classification ?? null,
      errorCodes: (passed ?? last)?.errorCodes ?? [] };
  });
  const remaining = actions.filter(a => a.status === "ready" || a.status === "retry");
  const matchesRemaining = (t: { taskId: string; taskVersion: number; objectiveId: string; objectiveVersion: number }) =>
    remaining.some(a => a.taskId === t.taskId && a.taskVersion === t.taskVersion &&
      a.objectiveId === t.objectiveId && a.objectiveVersion === t.objectiveVersion);
  let nextTask: ScenarioNextTask | null = null;
  if (remaining.length && !actions.some(a => a.status === "unavailable")) {
    const saved = validateSavedStep({ scenario, prepared, computedAtMs }).task;
    if (saved && matchesRemaining(saved) && scenario.savedStep && isoToMs(scenario.savedStep.savedAt) >= started) {
      nextTask = saved;
    } else {
      const tasks = prepared.filtered.tasks.filter(t => {
        const identity = readTaskIdentity(t);
        return identity && matchesRemaining({ ...identity, objectiveId: t.objectiveId, objectiveVersion: t.objectiveVersion });
      });
      nextTask = buildNextTaskFromSelection(selectNextLearningObjective({ ...prepared.filtered, tasks }));
    }
  }
  const objectiveIds = [...new Set(actions.map(a => a.objectiveId))];
  const objectives = objectiveIds.map(objectiveId => ({
    objectiveId,
    remainingActionIds: actions.filter(a => a.objectiveId === objectiveId && a.status !== "completed")
      .map(a => a.actionId),
  }));
  const completedActions = actions.filter(a => a.status === "completed").length;
  const result = {
    resultVersion: "ds09.7-case-result/1", caseId: c.caseId, caseVersion: c.caseVersion,
    scope: c.scope, contextId: c.contextId, actions, objectives, completedActions,
    completed: completedActions === actions.length, nextTask,
    savedStep: nextTask?.source === "saved_step" ? scenario.savedStep : null,
  };
  assertNoForbiddenOutputKeys(result, "case");
  return result;
}
