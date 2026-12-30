/**
 * DS-10.1 · F4. Независимое ревью: раздельные проходы и доказательство независимости.
 * Первый проход получает только доступные ученику данные. Второй — сверяет с ключом,
 * основаниями, альтернативами и контролями. Решения фиксируются до второго прохода.
 */
import type { LearningTaskDefinition } from "../learning-components/types.ts";
import { checkVariantKey, type BuiltProgram, type BuiltVariant } from "./program.ts";
import {
  compareIndependentSolutionWithKey,
  keyFingerprintOf,
  stableHash as solverHash,
  solveBlindPackageConcrete,
  SYNTHETIC_SOLVER_VERSION,
} from "./synthetic-solver.ts";

export const REVIEW_PACKAGE_VERSION = "ds10-functional-review/1";

const SENSITIVE_KEYS = [
  "answerKey",
  "rationale",
  "referenceSolution",
  "confidenceBoundaries",
  "expertInstructions",
  "correctOptionIds",
  "correctErrorItemIds",
  "correctFixId",
  "correctOrder",
  "acceptedOrders",
  "acceptedOptionIds",
  "preferredOptionId",
  "alternatives",
  "typicalErrors",
  "requiredChanges",
  "feedback",
  "hints",
  "independentVariant",
  "transferVariant",
];

export interface BlindPackage {
  packageVersion: string;
  variantId: string;
  positionId: string;
  role: "primary" | "reserve";
  version: number;
  format: string;
  contentHash: string;
  payload: {
    context: unknown;
    conditionPublic: string;
    materials: string[];
    criteria: Array<{ code: string; statement: string }>;
    params: unknown;
    safety: string;
    accessibility: string;
    theory?: unknown;
  };
  omitted: string[];
  packageHash: string;
}

export interface FirstPassRecord {
  sessionId: string;
  model: string;
  instructionVersion: string;
  packageHash: string;
  ownDecision: string;
  ownSolution: unknown;
  solverVersion: string;
  solutionFingerprint: string;
  confidence: "low" | "medium" | "high";
  alternativesConsidered: string[];
  ambiguities: string[];
  recordedAt: string;
}

export interface SecondPassRecord {
  sessionId: string;
  model: string;
  instructionVersion: string;
  packageHash: string;
  keyFingerprint: string;
  variantContentHash: string;
  ownSolutionFingerprint: string;
  reviewMode: ReviewMode;
  simulation: boolean;
  criterionVerdicts: Array<{ code: string; verdict: "pass" | "fail"; reason: string }>;
  answerChecks: {
    correct: "accept" | "reject";
    alternative: "accept" | "reject";
    wrong: "reject" | "accept";
    controls: "pass" | "fail";
  };
  defects: Array<{ code: string; severity: "blocking" | "minor"; location: string; message: string }>;
  verdict: "accept_content" | "revise" | "reject" | "request_evidence" | "incomplete";
  recordedAt: string;
}

export interface ReviewEntry {
  variantId: string;
  positionId: string;
  version: number;
  packageHash: string;
  keyFingerprint: string;
  variantContentHash: string;
  taskVersion: number;
  reviewMode: ReviewMode;
  simulation: boolean;
  realModelEvidence: {
    calls: number;
    model: string;
    promptVersion: string;
    transcriptHash: string;
  } | null;
  authorSessionId: string;
  reviewerSessionId: string;
  firstPass: FirstPassRecord | null;
  secondPass: SecondPassRecord | null;
  verdict: "pending" | "accepted" | "revise" | "rejected" | "request_evidence" | "incomplete";
  blockedReasons: string[];
  revisionNumber: number;
}

export interface ReviewJournalSnapshot {
  entries: ReviewEntry[];
  sessions: Array<{ sessionId: string; role: "author" | "reviewer"; variantId: string; startedAt: string }>;
  routeChecks: Array<{ check: string; ok: boolean; issues: string[]; checkedAt: string }>;
}

export interface ReviewJournal {
  entries: ReviewEntry[];
  sessions: Array<{ sessionId: string; role: "author" | "reviewer"; variantId: string; startedAt: string }>;
  routeChecks: Array<{ check: string; ok: boolean; issues: string[]; checkedAt: string }>;
}

export type ReviewMode = "synthetic_simulation" | "real_independent_model";

function stableHash(value: string): string {
  return solverHash(value);
}

function collectKeys(value: unknown, found = new Set<string>()): Set<string> {
  if (Array.isArray(value)) {
    for (const item of value) collectKeys(item, found);
  } else if (value && typeof value === "object") {
    for (const [key, child] of Object.entries(value)) {
      found.add(key);
      collectKeys(child, found);
    }
  }
  return found;
}

function collectStrings(value: unknown, out: string[] = []): string[] {
  if (typeof value === "string") out.push(value);
  else if (Array.isArray(value)) for (const item of value) collectStrings(item, out);
  else if (value && typeof value === "object") for (const child of Object.values(value)) collectStrings(child, out);
  return out;
}

/** Первый проход: только данные, доступные ученику до ответа. */
export function buildBlindPackage(params: {
  variant: BuiltVariant;
  theory?: unknown;
}): BlindPackage {
  const { task } = params.variant;
  const criteria =
    task.format === "open_solution"
      ? task.criteria.map((item) => ({ code: item.code, statement: item.statement }))
      : task.criteria.map((item) => ({ code: item.code, statement: item.statement }));
  const payload: BlindPackage["payload"] = {
    context: task.context,
    conditionPublic: task.conditionPublic,
    materials: task.materials,
    criteria,
    params: task.params,
    safety: task.safety,
    accessibility: task.accessibility,
    ...(params.theory !== undefined ? { theory: params.theory } : {}),
  };
  const packageHash = stableHash(JSON.stringify(payload));
  return {
    packageVersion: REVIEW_PACKAGE_VERSION,
    variantId: params.variant.id,
    positionId: params.variant.positionId,
    role: params.variant.role,
    version: params.variant.version,
    format: params.variant.format,
    contentHash: params.variant.contentHash,
    payload,
    omitted: [
      "answerKey",
      "rationale",
      "alternatives",
      "typicalErrors",
      "feedback",
      "hints",
      "revealingExplanation",
      "generatorReasoning",
      "otherReviewersVerdicts",
    ],
    packageHash,
  };
}

export function checkBlindPackageLeak(params: {
  blind: BlindPackage;
  task: LearningTaskDefinition;
}): { ok: boolean; issues: string[] } {
  const issues: string[] = [];
  const keys = collectKeys(params.blind.payload);
  for (const key of SENSITIVE_KEYS) {
    if (keys.has(key)) issues.push(`В слепом пакете присутствует служебный ключ ${key}`);
  }
  const serialized = JSON.stringify(params.blind.payload);
  const keyStrings = collectStrings(params.task.answerKey);
  for (const secret of keyStrings) {
    const normalized = secret.trim();
    if (normalized.length < 12) continue;
    if (serialized.includes(normalized)) {
      issues.push(`В слепом пакете найдено содержание эталона: ${normalized.slice(0, 40)}`);
    }
  }
  if (serialized.includes("referenceSolution")) issues.push("В слепом пакете найден referenceSolution");
  return { ok: issues.length === 0, issues };
}

/** Независимое собственное решение симулятора-рецензента по видимым данным. */
export function solveBlindPackage(blind: BlindPackage): {
  ownDecision: string;
  solution: unknown;
  format: string;
  solverVersion: string;
  blindPackageHash: string;
  confidence: "low" | "medium" | "high";
  alternativesConsidered: string[];
  ambiguities: string[];
} {
  return solveBlindPackageConcrete(blind);
}

export function createReviewJournal(): ReviewJournal {
  return { entries: [], sessions: [], routeChecks: [] };
}

export function startIndependentReview(params: {
  journal: ReviewJournal;
  variant: BuiltVariant;
  authorSessionId: string;
  reviewerSessionId: string;
  model?: string;
  reviewMode?: ReviewMode;
  realModelEvidence?: {
    calls: number;
    model: string;
    promptVersion: string;
    transcriptHash: string;
  } | null;
  now?: Date;
}): { ok: boolean; entry: ReviewEntry; blockedReasons: string[] } {
  const nowIso = (params.now ?? new Date()).toISOString();
  const blockedReasons: string[] = [];
  if (!params.authorSessionId || !params.reviewerSessionId) {
    blockedReasons.push("INDEPENDENCE_UNCONFIRMED");
  }
  if (params.authorSessionId && params.reviewerSessionId && params.authorSessionId === params.reviewerSessionId) {
    blockedReasons.push("REVIEWER_SESSION_SAME_AS_AUTHOR");
  }
  const reviewMode: ReviewMode = params.reviewMode ?? "synthetic_simulation";
  if (reviewMode === "real_independent_model") {
    const evidence = params.realModelEvidence;
    if (!evidence || evidence.calls <= 0 || !evidence.model || evidence.model.startsWith("fixture") || !evidence.transcriptHash) {
      blockedReasons.push("REAL_MODEL_EVIDENCE_MISSING");
    }
  }
  const existing = params.journal.entries.find(
    (item) => item.variantId === params.variant.id && item.version === params.variant.version,
  );
  if (existing) {
    return { ok: false, entry: existing, blockedReasons: ["REVIEW_ALREADY_STARTED"] };
  }
  const blind = buildBlindPackage({ variant: params.variant });
  const entry: ReviewEntry = {
    variantId: params.variant.id,
    positionId: params.variant.positionId,
    version: params.variant.version,
    packageHash: blind.packageHash,
    keyFingerprint: keyFingerprintOf(params.variant),
    variantContentHash: params.variant.contentHash,
    taskVersion: params.variant.task.taskVersion,
    reviewMode,
    simulation: reviewMode === "synthetic_simulation",
    realModelEvidence: params.realModelEvidence ?? null,
    authorSessionId: params.authorSessionId,
    reviewerSessionId: params.reviewerSessionId,
    firstPass: null,
    secondPass: null,
    verdict: "pending",
    blockedReasons,
    revisionNumber: 0,
  };
  params.journal.entries.push(entry);
  params.journal.sessions.push({
    sessionId: params.authorSessionId,
    role: "author",
    variantId: params.variant.id,
    startedAt: nowIso,
  });
  params.journal.sessions.push({
    sessionId: params.reviewerSessionId,
    role: "reviewer",
    variantId: params.variant.id,
    startedAt: nowIso,
  });
  return { ok: blockedReasons.length === 0, entry, blockedReasons };
}

export function recordFirstPass(params: {
  journal: ReviewJournal;
  entry: ReviewEntry;
  variant: BuiltVariant;
  sessionId: string;
  model?: string;
  instructionVersion?: string;
  ownDecision?: string;
  ownSolution?: unknown;
  confidence?: "low" | "medium" | "high";
  alternativesConsidered?: string[];
  ambiguities?: string[];
  now?: Date;
}): FirstPassRecord {
  if (params.entry.secondPass) {
    throw new Error("Нельзя менять первый проход после фиксации второго");
  }
  if (params.sessionId !== params.entry.reviewerSessionId) {
    params.entry.blockedReasons.push("FIRST_PASS_SESSION_MISMATCH");
  }
  const blind = buildBlindPackage({ variant: params.variant });
  const leak = checkBlindPackageLeak({ blind, task: params.variant.task });
  if (!leak.ok) params.entry.blockedReasons.push("BLIND_PACKAGE_LEAK");
  const solved = solveBlindPackage(blind);
  const ownSolution = params.ownSolution !== undefined ? params.ownSolution : solved.solution;
  if (ownSolution === undefined || ownSolution === null) {
    params.entry.blockedReasons.push("INDEPENDENT_SOLUTION_MISSING");
  }
  const record: FirstPassRecord = {
    sessionId: params.sessionId,
    model: params.model ?? "fixture-reviewer-model",
    instructionVersion: params.instructionVersion ?? "independent-reviewer-blind-v1",
    packageHash: blind.packageHash,
    ownDecision: params.ownDecision ?? solved.ownDecision,
    ownSolution,
    solverVersion: solved.solverVersion ?? SYNTHETIC_SOLVER_VERSION,
    solutionFingerprint: stableHash(JSON.stringify(ownSolution ?? null)),
    confidence: params.confidence ?? solved.confidence,
    alternativesConsidered: params.alternativesConsidered ?? solved.alternativesConsidered,
    ambiguities: params.ambiguities ?? solved.ambiguities,
    recordedAt: (params.now ?? new Date()).toISOString(),
  };
  params.entry.firstPass = record;
  return record;
}

export function recordSecondPass(params: {
  journal: ReviewJournal;
  entry: ReviewEntry;
  variant: BuiltVariant;
  sessionId: string;
  model?: string;
  instructionVersion?: string;
  criterionVerdicts?: SecondPassRecord["criterionVerdicts"];
  answerChecks?: Partial<SecondPassRecord["answerChecks"]>;
  defects?: SecondPassRecord["defects"];
  verdict?: SecondPassRecord["verdict"];
  now?: Date;
}): SecondPassRecord {
  if (!params.entry.firstPass) {
    throw new Error("Первый проход не зафиксирован: сверять нечего");
  }
  const entry = params.entry;
  const firstPass = params.entry.firstPass;
  const variant = params.variant;
  const blocked = new Set(entry.blockedReasons);
  if (params.sessionId !== entry.reviewerSessionId) blocked.add("SECOND_PASS_SESSION_MISMATCH");
  if (params.sessionId === entry.authorSessionId) blocked.add("REVIEWER_SESSION_SAME_AS_AUTHOR");
  if (firstPass.sessionId !== entry.reviewerSessionId) blocked.add("FIRST_PASS_SESSION_MISMATCH");
  if (entry.reviewMode === "real_independent_model") {
    const evidence = entry.realModelEvidence;
    if (!evidence || evidence.calls <= 0 || !evidence.model || evidence.model.startsWith("fixture") || !evidence.transcriptHash) {
      blocked.add("REAL_MODEL_EVIDENCE_MISSING");
    }
  }
  const blind = buildBlindPackage({ variant });
  if (blind.packageHash !== entry.packageHash || firstPass.packageHash !== entry.packageHash) {
    blocked.add("BLIND_PACKAGE_CHANGED");
  }
  const currentKeyFingerprint = keyFingerprintOf(variant);
  if (currentKeyFingerprint !== entry.keyFingerprint) blocked.add("KEY_CHANGED");
  if (variant.version !== entry.version || variant.contentHash !== entry.variantContentHash) {
    blocked.add("VARIANT_CHANGED_AFTER_REVIEW");
  }
  if (variant.task.taskVersion !== entry.taskVersion) blocked.add("TASK_VERSION_CHANGED");
  const ownSolution = firstPass.ownSolution;
  const keyCheck = checkVariantKey({
    task: variant.task,
    variantId: variant.id,
    positionId: variant.positionId,
    role: variant.variantRole,
  });
  const comparison =
    ownSolution === undefined || ownSolution === null
      ? null
      : compareIndependentSolutionWithKey({
          variant,
          solution: ownSolution,
          keyCheck: { ok: keyCheck.cases.every((item) => item.ok), keyExhaustive: keyCheck.keyExhaustive, issues: keyCheck.issues },
        });
  const defects: SecondPassRecord["defects"] = [];
  if (!comparison) {
    defects.push({
      code: "OWN_SOLUTION_MISSING",
      severity: "blocking",
      location: "independent_solution",
      message: "Независимый синтетический ответ отсутствует",
    });
  } else {
    defects.push(...comparison.defects);
  }
  if (blocked.has("KEY_CHANGED")) {
    defects.push({
      code: "KEY_CHANGED",
      severity: "blocking",
      location: "answer_key",
      message: "Ключ изменился после начала независимого ревью",
    });
  }
  if (blocked.has("VARIANT_CHANGED_AFTER_REVIEW") || blocked.has("TASK_VERSION_CHANGED")) {
    defects.push({
      code: "VARIANT_CHANGED_AFTER_REVIEW",
      severity: "blocking",
      location: "variant",
      message: "Версия/хеш варианта изменились после начала ревью",
    });
  }
  if (blocked.has("BLIND_PACKAGE_CHANGED")) {
    defects.push({
      code: "BLIND_PACKAGE_CHANGED",
      severity: "blocking",
      location: "blind_package",
      message: "Содержимое слепого пакета изменилось после начала ревью",
    });
  }
  for (const sessionReason of ["FIRST_PASS_SESSION_MISMATCH", "SECOND_PASS_SESSION_MISMATCH", "REVIEWER_SESSION_SAME_AS_AUTHOR"]) {
    if (blocked.has(sessionReason)) {
      defects.push({
        code: sessionReason,
        severity: "blocking",
        location: "sessions",
        message: "Нарушено разделение или совпадение сессий ревью",
      });
    }
  }
  if (blocked.has("REAL_MODEL_EVIDENCE_MISSING")) {
    defects.push({
      code: "REAL_MODEL_EVIDENCE_MISSING",
      severity: "blocking",
      location: "reviewer",
      message: "Для реального ревью не подтверждён вызов независимой модели",
    });
  }
  if (params.defects) defects.push(...params.defects);
  const criterionVerdicts =
    comparison?.criterionVerdicts.map((item) => {
      const provided = params.criterionVerdicts?.find((candidate) => candidate.code === item.code);
      const verdict = item.verdict === "pass" && (!provided || provided.verdict === "pass") ? "pass" : "fail";
      return {
        code: item.code,
        verdict: verdict as "pass" | "fail",
        reason: verdict === "fail" && provided?.verdict === "fail" ? provided.reason : item.reason,
      };
    }) ??
    variant.task.criteria.map((criterion) => ({
      code: criterion.code,
      verdict: "fail" as const,
      reason: "Независимый ответ отсутствует: вердикт не выставляется автоматически",
    }));
  const computedChecks = comparison?.answerChecks ?? {
    correct: "reject" as const,
    alternative: "reject" as const,
    wrong: "accept" as const,
    controls: "fail" as const,
  };
  const answerChecks = {
    correct:
      computedChecks.correct === "accept" && params.answerChecks?.correct !== "reject" ? ("accept" as const) : ("reject" as const),
    alternative:
      computedChecks.alternative === "accept" && params.answerChecks?.alternative !== "reject" ? ("accept" as const) : ("reject" as const),
    wrong:
      computedChecks.wrong === "reject" && params.answerChecks?.wrong !== "accept" ? ("reject" as const) : ("accept" as const),
    controls:
      computedChecks.controls === "pass" && params.answerChecks?.controls !== "fail" ? ("pass" as const) : ("fail" as const),
  };
  const blockingDefects = defects.filter((item) => item.severity === "blocking");
  let computedVerdict: SecondPassRecord["verdict"];
  if (blockingDefects.length > 0) {
    computedVerdict = comparison && !comparison.ownPassed && !comparison.ownStatus.includes("invalid") ? "revise" : "revise";
  } else {
    computedVerdict = "accept_content";
  }
  if (params.verdict === "reject") computedVerdict = "reject";
  else if (params.verdict === "request_evidence") computedVerdict = "request_evidence";
  else if (params.verdict === "revise" && computedVerdict === "accept_content") computedVerdict = "revise";
  // accept_content из параметров не может переопределить вычисленный провал.
  const record: SecondPassRecord = {
    sessionId: params.sessionId,
    model: params.model ?? "fixture-reviewer-model",
    instructionVersion: params.instructionVersion ?? "independent-reviewer-compare-v1",
    packageHash: params.entry.packageHash,
    keyFingerprint: currentKeyFingerprint,
    variantContentHash: variant.contentHash,
    ownSolutionFingerprint: firstPass.solutionFingerprint,
    reviewMode: entry.reviewMode,
    simulation: entry.simulation,
    criterionVerdicts,
    answerChecks,
    defects,
    verdict: computedVerdict,
    recordedAt: (params.now ?? new Date()).toISOString(),
  };
  entry.blockedReasons = [...blocked];
  entry.secondPass = record;
  evaluateReviewEntry({ entry, variant });
  return record;
}

export function evaluateReviewEntry(params: {
  entry: ReviewEntry;
  variant: BuiltVariant;
}): ReviewEntry {
  const { entry, variant } = params;
  const reasons = new Set(entry.blockedReasons);
  entry.blockedReasons = [...reasons];
  if (!entry.firstPass) {
    entry.verdict = "incomplete";
    entry.blockedReasons = [...new Set([...entry.blockedReasons, "FIRST_PASS_MISSING"])];
    return entry;
  }
  if (!entry.secondPass) {
    entry.verdict = "pending";
    return entry;
  }
  if (entry.firstPass.packageHash !== entry.packageHash || entry.secondPass.packageHash !== entry.packageHash) {
    entry.blockedReasons = [...new Set([...entry.blockedReasons, "PACKAGE_HASH_MISMATCH"])];
  }
  if (entry.firstPass.solutionFingerprint !== entry.secondPass.ownSolutionFingerprint) {
    entry.blockedReasons = [...new Set([...entry.blockedReasons, "SOLUTION_FINGERPRINT_MISMATCH"])];
  }
  if (entry.keyFingerprint !== entry.secondPass.keyFingerprint || keyFingerprintOf(variant) !== entry.keyFingerprint) {
    entry.blockedReasons = [...new Set([...entry.blockedReasons, "KEY_CHANGED"])];
  }
  if (entry.variantContentHash !== entry.secondPass.variantContentHash || variant.contentHash !== entry.variantContentHash) {
    entry.blockedReasons = [...new Set([...entry.blockedReasons, "VARIANT_CHANGED_AFTER_REVIEW"])];
  }
  if (entry.authorSessionId === entry.reviewerSessionId) {
    entry.blockedReasons = [...new Set([...entry.blockedReasons, "REVIEWER_SESSION_SAME_AS_AUTHOR"])];
  }
  if (Date.parse(entry.secondPass.recordedAt) < Date.parse(entry.firstPass.recordedAt)) {
    entry.blockedReasons = [...new Set([...entry.blockedReasons, "PASS_ORDER_INVALID"])];
  }
  const firstSession = entry.firstPass.sessionId;
  const secondSession = entry.secondPass.sessionId;
  if (!firstSession || !secondSession) {
    entry.blockedReasons = [...new Set([...entry.blockedReasons, "INDEPENDENCE_UNCONFIRMED"])];
  }
  if (firstSession !== entry.reviewerSessionId) {
    entry.blockedReasons = [...new Set([...entry.blockedReasons, "FIRST_PASS_SESSION_MISMATCH"])];
  }
  if (secondSession !== entry.reviewerSessionId || secondSession === entry.authorSessionId) {
    entry.blockedReasons = [...new Set([...entry.blockedReasons, "SECOND_PASS_SESSION_MISMATCH"])];
  }
  if (entry.reviewMode === "real_independent_model" && (!entry.realModelEvidence || entry.realModelEvidence.calls <= 0)) {
    entry.blockedReasons = [...new Set([...entry.blockedReasons, "REAL_MODEL_EVIDENCE_MISSING"])];
  }
  const checks = entry.secondPass.answerChecks;
  if (checks.correct !== "accept") entry.blockedReasons = [...new Set([...entry.blockedReasons, "CORRECT_ANSWER_REJECTED"])];
  if (checks.alternative !== "accept") entry.blockedReasons = [...new Set([...entry.blockedReasons, "ALTERNATIVE_REJECTED"])];
  if (checks.wrong !== "reject") entry.blockedReasons = [...new Set([...entry.blockedReasons, "WRONG_ANSWER_ACCEPTED"])];
  if (checks.controls !== "pass") entry.blockedReasons = [...new Set([...entry.blockedReasons, "CONTROLS_FAILED"])];
  for (const criterion of variant.task.criteria) {
    const verdict = entry.secondPass.criterionVerdicts.find((item) => item.code === criterion.code);
    if (!verdict) entry.blockedReasons = [...new Set([...entry.blockedReasons, `CRITERION_MISSING:${criterion.code}`])];
    else if (verdict.verdict !== "pass") entry.blockedReasons = [...new Set([...entry.blockedReasons, `CRITERION_FAILED:${criterion.code}`])];
  }
  const blockingDefects = entry.secondPass.defects.filter((item) => item.severity === "blocking");
  const verdict = entry.secondPass.verdict;
  if (verdict === "accept_content" && entry.blockedReasons.length === 0 && blockingDefects.length === 0) {
    entry.verdict = "accepted";
  } else if (verdict === "revise" || blockingDefects.length > 0 || (verdict === "accept_content" && entry.blockedReasons.length > 0)) {
    entry.verdict = "revise";
  } else if (verdict === "reject") {
    entry.verdict = "rejected";
  } else if (verdict === "request_evidence") {
    entry.verdict = "request_evidence";
  } else {
    entry.verdict = "incomplete";
  }
  return entry;
}

/** Проверка раскрытия ответов по всему маршруту и внутри занятий. */
export function checkRouteLeaks(program: BuiltProgram): {
  ok: boolean;
  issues: string[];
  checks: Array<{ check: string; ok: boolean; issues: string[] }>;
} {
  const issues: string[] = [];
  const checks: Array<{ check: string; ok: boolean; issues: string[] }> = [];
  const publicByOrder = program.positions.map((position) => ({
    position: position.id,
    variants: position.variants.map((variant) => ({
      variant,
      publicText: JSON.stringify({
        conditionPublic: variant.publicTask.conditionPublic,
        materials: variant.publicTask.materials,
        params: variant.publicTask.params,
        criteria: variant.publicTask.criteria,
      }),
      secrets: collectStrings(variant.task.answerKey).filter((item) => item.trim().length >= 24),
    })),
  }));
  // Следующие ответы не должны раскрываться в материалах более ранних позиций.
  const routeIssuesForPositions: string[] = [];
  for (let i = 0; i < publicByOrder.length; i += 1) {
    for (let j = i + 1; j < publicByOrder.length; j += 1) {
      for (const earlier of publicByOrder[i]!.variants) {
        for (const later of publicByOrder[j]!.variants) {
          for (const secret of later.secrets) {
            if (earlier.publicText.includes(secret)) {
              routeIssuesForPositions.push(
                `Позиция ${publicByOrder[i]!.position} раскрывает ответ ${publicByOrder[j]!.position} (${later.variant.id})`,
              );
            }
          }
        }
      }
    }
  }
  issues.push(...routeIssuesForPositions);
  checks.push({
    check: "route_no_future_answer_leak",
    ok: routeIssuesForPositions.length === 0,
    issues: routeIssuesForPositions,
  });
  // Внутри занятия: обычная помощь не раскрывает эталон.
  const withinLessonIssues: string[] = [];
  for (const position of program.positions) {
    for (const variant of position.variants) {
      const publicText = JSON.stringify(variant.publicTask);
      const secrets = collectStrings(variant.task.answerKey).filter((item) => item.trim().length >= 24);
      for (const secret of secrets) {
        if (publicText.includes(secret)) {
          withinLessonIssues.push(`Публичная часть ${variant.id} содержит эталон`);
        }
      }
    }
  }
  issues.push(...withinLessonIssues);
  checks.push({ check: "lesson_public_no_answer_key", ok: withinLessonIssues.length === 0, issues: withinLessonIssues });
  const blindIssues: string[] = [];
  for (const variant of program.variants) {
    const blind = buildBlindPackage({ variant });
    const leak = checkBlindPackageLeak({ blind, task: variant.task });
    if (!leak.ok) blindIssues.push(`${variant.id}: ${leak.issues.join("; ")}`);
  }
  issues.push(...blindIssues);
  checks.push({ check: "blind_package_no_service_data", ok: blindIssues.length === 0, issues: blindIssues });
  return { ok: issues.length === 0, issues, checks };
}

export interface RevisionRecord {
  positionId: string;
  baseVariantId: string;
  version: number;
  feedback: string;
  defectCode: string;
  createdAt: string;
  newContentHash: string;
}

export interface ReviewManagerState {
  journal: ReviewJournal;
  revisions: RevisionRecord[];
  stoppedBranches: Array<{ positionId: string; reason: string; defectCode: string }>;
  maxRevisionsPerPosition: number;
}

export function createReviewManager(maxRevisionsPerPosition = 2): ReviewManagerState {
  return {
    journal: createReviewJournal(),
    revisions: [],
    stoppedBranches: [],
    maxRevisionsPerPosition,
  };
}

/**
 * Принятие решения по варианту с ограничением двух доработок на исходную позицию.
 * Повторение того же дефекта останавливает ветку раньше и сохраняет независимые элементы.
 */
export function applyRevision(params: {
  state: ReviewManagerState;
  variant: BuiltVariant;
  feedback: string;
  defectCode: string;
  now?: Date;
}): {
  allowed: boolean;
  newVersion: number;
  reason: string | null;
  revision: RevisionRecord | null;
  branchStopped: boolean;
} {
  const { state, variant } = params;
  const previous = state.revisions.filter(
    (item) => item.baseVariantId === variant.id || item.positionId === variant.positionId,
  );
  if (previous.some((item) => item.defectCode === params.defectCode)) {
    state.stoppedBranches.push({
      positionId: variant.positionId,
      reason: `Повтор дефекта ${params.defectCode}: ветка остановлена до исправления`,
      defectCode: params.defectCode,
    });
    return {
      allowed: false,
      newVersion: variant.version,
      reason: "REPEATED_DEFECT_STOP",
      revision: null,
      branchStopped: true,
    };
  }
  if (previous.length >= state.maxRevisionsPerPosition) {
    return {
      allowed: false,
      newVersion: variant.version,
      reason: "REVISION_LIMIT",
      revision: null,
      branchStopped: false,
    };
  }
  const newVersion = variant.version + 1;
  const revision: RevisionRecord = {
    positionId: variant.positionId,
    baseVariantId: variant.id,
    version: newVersion,
    feedback: params.feedback,
    defectCode: params.defectCode,
    createdAt: (params.now ?? new Date()).toISOString(),
    newContentHash: stableHash(`${variant.contentHash}:${newVersion}:${params.feedback}`),
  };
  state.revisions.push(revision);
  return { allowed: true, newVersion, reason: null, revision, branchStopped: false };
}

export function buildRevisedVariant(params: {
  variant: BuiltVariant;
  newVersion: number;
  feedback: string;
  dataOverride?: Partial<BuiltVariant>;
}): BuiltVariant {
  return {
    ...params.variant,
    ...(params.dataOverride ?? {}),
    version: params.newVersion,
    id: `${params.variant.positionId}-${params.variant.role}-v${params.newVersion}`,
    contentHash: stableHash(`${params.variant.contentHash}:${params.newVersion}:${params.feedback}`),
  };
}

export function reviewProgramComposition(params: {
  program: BuiltProgram;
  journal: ReviewJournal;
  lessonChecks?: Array<{ lessonId: string; ok: boolean; issues: string[] }>;
  programCheck?: { ok: boolean; issues: string[] };
}): {
  accepted: boolean;
  simulationOnly: boolean;
  realModelReviewQualified: boolean;
  issues: string[];
  incompleteVariants: string[];
  leakCheck: ReturnType<typeof checkRouteLeaks>;
} {
  const issues: string[] = [];
  const incomplete: string[] = [];
  let simulationCount = 0;
  let acceptedCount = 0;
  for (const variant of params.program.variants) {
    const entry = [...params.journal.entries]
      .reverse()
      .find((item) => item.variantId === variant.id && item.version === variant.version);
    if (!entry || entry.verdict !== "accepted") {
      incomplete.push(variant.id);
      issues.push(`Вариант ${variant.id} не имеет завершённого независимого принятия`);
    }
    if (entry?.verdict === "accepted") acceptedCount += 1;
    if (entry?.simulation) simulationCount += 1;
    if (entry && (entry.authorSessionId === entry.reviewerSessionId || entry.blockedReasons.length > 0)) {
      issues.push(`Вариант ${variant.id} не подтверждает независимость`);
    }
  }
  const leakCheck = checkRouteLeaks(params.program);
  if (!leakCheck.ok) issues.push(...leakCheck.issues);
  for (const check of params.lessonChecks ?? []) {
    if (!check.ok) issues.push(...check.issues.map((issue) => `Занятие ${check.lessonId}: ${issue}`));
  }
  if (params.programCheck && !params.programCheck.ok) {
    issues.push(...params.programCheck.issues.map((issue) => `Программа: ${issue}`));
  }
  return {
    accepted: issues.length === 0 && incomplete.length === 0,
    simulationOnly: simulationCount > 0,
    realModelReviewQualified:
      acceptedCount === params.program.variants.length &&
      simulationCount === 0 &&
      params.journal.entries.every(
        (entry) => entry.reviewMode === "real_independent_model" && (entry.realModelEvidence?.calls ?? 0) > 0,
      ),
    issues,
    incompleteVariants: incomplete,
    leakCheck,
  };
}

export function snapshotReviewJournal(journal: ReviewJournal): ReviewJournalSnapshot {
  return JSON.parse(JSON.stringify(journal)) as ReviewJournalSnapshot;
}
