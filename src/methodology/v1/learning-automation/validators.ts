import {
  generatorOutputSchema,
  learningInputSchema,
  methodologistReviewSchema,
  type AllowedSourceInput,
  type GeneratorOutput,
  type LearningInput,
  type MethodologistReview,
  type OrchestrationSettings,
  type SnapshotInput,
} from "./schemas.ts";
import { PROJECT_ID_PREFIX, type BlockingReasonCode } from "./constants.ts";
import type { TrackedSnapshot, SourceAuthority } from "./tracked.ts";
import { filterAllowedSources, validateEvidenceAgainstAllowed } from "./sources.ts";
import {
  isRegistryLearningComponentId,
  validateGeneratorTaskRegistry,
} from "../learning-components/integration.ts";

const HTML_OR_EXECUTABLE = /<\s*\/?\s*[a-zA-Z!][^>]*>|javascript\s*:|data\s*:\s*text\/html|<script|<iframe|<object|<embed/i;

function collectStrings(value: unknown, out: string[] = [], path = "root"): string[] {
  if (typeof value === "string") {
    out.push(value);
  } else if (Array.isArray(value)) {
    value.forEach((item, index) => collectStrings(item, out, `${path}[${index}]`));
  } else if (value && typeof value === "object") {
    for (const [key, item] of Object.entries(value)) {
      if (key !== "quote" && key !== "locator" && key !== "supports" && key !== "sourceEvidence") {
        collectStrings(item, out, `${path}.${key}`);
      }
    }
  }
  return out;
}

function normalizeText(value: string): string {
  return value.replace(/\s+/g, " ").trim().toLowerCase();
}

export function detectExecutableOrMarkup(output: unknown): string[] {
  const issues: string[] = [];
  const strings = collectStrings(output);
  for (const text of strings) {
    if (HTML_OR_EXECUTABLE.test(text)) {
      issues.push("В ответе есть HTML-разметка или исполняемый код");
      break;
    }
  }
  return issues;
}

export function detectAnswerLeak(output: GeneratorOutput): string[] {
  const issues: string[] = [];
  const answer = normalizeText(output.task.answerKey.value);
  if (!answer) return ["Пустой эталон"];

  const publicParts: Array<[string, string]> = [
    ["conditionPublic", output.task.conditionPublic],
    ["params", JSON.stringify(output.task.params)],
    ["materials", output.task.materials.join(" ")],
    ["feedback", output.task.feedback],
    ["safety", output.task.safety],
    ["accessibility", output.task.accessibility],
    ["independentVariant", output.task.independentVariant],
    ["transferVariant", output.task.transferVariant],
  ];
  for (const [field, text] of publicParts) {
    const normalized = normalizeText(text);
    if (normalized.includes(answer)) {
      issues.push(`Эталон попал в публичное поле ${field}`);
      continue;
    }
    const chunks = answer
      .split(/[.!?;]+/)
      .map((chunk) => chunk.trim())
      .filter((chunk) => chunk.length >= 40);
    if (chunks.some((chunk) => normalized.includes(chunk))) {
      issues.push(`Фрагмент эталона попал в публичное поле ${field}`);
    }
  }
  const paramsKeys = Object.keys(output.task.params).map((key) => key.toLowerCase());
  if (paramsKeys.some((key) => ["answerkey", "answer_key", "correctanswer", "correct_answer", "answer"].includes(key))) {
    issues.push("В params есть ключ эталона");
  }
  return issues;
}

export function validatePrjIds(output: GeneratorOutput): string[] {
  const issues: string[] = [];
  const check = (id: string, idStatus: string, label: string) => {
    const isPrj = id.startsWith(PROJECT_ID_PREFIX);
    if (isPrj && idStatus !== "project_placeholder") {
      issues.push(`${label}: ${id} с префиксом PRJ- должен иметь idStatus=project_placeholder`);
    }
    if (!isPrj && idStatus === "project_placeholder") {
      issues.push(`${label}: project_placeholder обязан иметь префикс PRJ-`);
    }
  };
  check(output.objective.objectiveId, output.objective.idStatus, "objectiveId");
  for (const binding of output.objective.skillBindings) {
    if (binding.proposedId) {
      check(binding.proposedId, binding.idStatus ?? "real", "skillBinding.proposedId");
    }
  }
  return issues;
}

export function validateRealIds(
  output: GeneratorOutput,
  knownIds: Set<string> | null,
): string[] {
  if (!knownIds) return [];
  const issues: string[] = [];
  if (output.objective.idStatus === "real" && !knownIds.has(output.objective.objectiveId)) {
    issues.push(`Неизвестный реальный ID цели: ${output.objective.objectiveId}`);
  }
  if (!knownIds.has(output.objective.competencyId)) {
    issues.push(`Неизвестная компетенция: ${output.objective.competencyId}`);
  }
  for (const knowledgeId of output.objective.knowledgeIds) {
    if (!knowledgeId.startsWith(PROJECT_ID_PREFIX) && !knownIds.has(knowledgeId)) {
      issues.push(`Неизвестный ID знания: ${knowledgeId}`);
    }
  }
  for (const binding of output.objective.skillBindings) {
    if (binding.id && !binding.id.startsWith(PROJECT_ID_PREFIX) && !knownIds.has(binding.id)) {
      issues.push(`Неизвестный ID навыка: ${binding.id}`);
    }
    if (binding.proposedId && binding.idStatus === "real" && !binding.proposedId.startsWith(PROJECT_ID_PREFIX) && !knownIds.has(binding.proposedId)) {
      issues.push(`Неизвестный предложенный ID навыка: ${binding.proposedId}`);
    }
  }
  return issues;
}

export function validateTestExamples(output: GeneratorOutput): string[] {
  const issues: string[] = [];
  const { correct, wrong, alternative } = output.task.testExamples;
  if (correct.expected !== "pass") issues.push("testExamples.correct должен ожидать pass");
  if (alternative.expected !== "accept_alternative" && alternative.expected !== "pass") {
    issues.push("testExamples.alternative должен ожидать accept_alternative или pass");
  }
  if (wrong.expected !== "fail") issues.push("testExamples.wrong должен ожидать fail");
  const criterionCodes = new Set(output.objective.criteria.map((criterion) => criterion.code));
  for (const [name, example] of Object.entries(output.task.testExamples)) {
    for (const code of example.criteria) {
      if (!criterionCodes.has(code)) {
        issues.push(`testExamples.${name}: неизвестный критерий ${code}`);
      }
    }
  }
  return issues;
}

export function validateCriteriaConsistency(output: GeneratorOutput): string[] {
  const issues: string[] = [];
  const objectiveCodes = output.objective.criteria.map((criterion) => criterion.code);
  const taskCodes = output.task.criteria.map((criterion) => criterion.code);
  const unique = new Set(objectiveCodes);
  if (unique.size !== objectiveCodes.length) issues.push("Коды критериев цели повторяются");
  if (objectiveCodes.join("|") !== taskCodes.join("|")) {
    issues.push("Критерии задания не совпадают с критериями цели");
  }
  const objectiveByCode = new Map(output.objective.criteria.map((criterion) => [criterion.code, criterion]));
  for (const criterion of output.task.criteria) {
    const objectiveCriterion = objectiveByCode.get(criterion.code);
    if (!objectiveCriterion) continue;
    if (
      objectiveCriterion.statement !== criterion.statement ||
      objectiveCriterion.checkModes.join(",") !== criterion.checkModes.join(",") ||
      (objectiveCriterion.autoCheck ?? null) !== (criterion.autoCheck ?? null)
    ) {
      issues.push(`Критерий ${criterion.code} в задании расходится с целью`);
    }
  }
  return issues;
}

export interface GeneratorValidationResult {
  parsed: GeneratorOutput | null;
  valid: boolean;
  issues: string[];
  blockingReasons: BlockingReasonCode[];
  acceptedSources: AllowedSourceInput[];
  sourceFilter: ReturnType<typeof filterAllowedSources>;
}

export function validateGeneratorRaw(raw: unknown): {
  parsed: GeneratorOutput | null;
  schemaIssues: string[];
  schemaValid: boolean;
} {
  const result = generatorOutputSchema.safeParse(raw);
  if (!result.success) {
    return {
      parsed: null,
      schemaValid: false,
      schemaIssues: result.error.issues.map((issue) => `${issue.path.join(".") || "root"}: ${issue.message}`),
    };
  }
  return { parsed: result.data, schemaValid: true, schemaIssues: [] };
}

export function validateGeneratorOutput(params: {
  raw: unknown;
  input: LearningInput;
  authority: SourceAuthority;
  tracked: TrackedSnapshot;
}): GeneratorValidationResult {
  const sourceFilter = filterAllowedSources({
    sources: params.input.allowedSources,
    competencyId: params.input.scope.competencyIds[0] ?? "",
    authority: params.authority,
  });

  const { parsed, schemaIssues, schemaValid } = validateGeneratorRaw(params.raw);
  if (!schemaValid || !parsed) {
    return {
      parsed: null,
      valid: false,
      issues: schemaIssues,
      blockingReasons: ["SCHEMA_INVALID"],
      acceptedSources: sourceFilter.accepted,
      sourceFilter,
    };
  }

  const issues: string[] = [];
  const reasons = new Set<BlockingReasonCode>();
  for (const reason of sourceFilter.blockingReasons) reasons.add(reason);
  for (const reason of parsed.objective.blockingReasons) reasons.add(reason);

  const markupIssues = detectExecutableOrMarkup(parsed);
  if (markupIssues.length > 0) {
    issues.push(...markupIssues);
    reasons.add("SAFETY_FAIL");
  }

  const leakIssues = detectAnswerLeak(parsed);
  if (leakIssues.length > 0) {
    issues.push(...leakIssues);
    reasons.add("LEAK_ANSWER");
  }

  const prjIssues = validatePrjIds(parsed);
  if (prjIssues.length > 0) {
    issues.push(...prjIssues);
    reasons.add("SCHEMA_INVALID");
  }

  const realIdIssues = validateRealIds(parsed, params.authority.knownIds);
  if (realIdIssues.length > 0) {
    issues.push(...realIdIssues);
    reasons.add("ID_MISSING");
  }

  const exampleIssues = validateTestExamples(parsed);
  if (exampleIssues.length > 0) {
    issues.push(...exampleIssues);
    reasons.add("SCHEMA_INVALID");
  }

  const criteriaIssues = validateCriteriaConsistency(parsed);
  if (criteriaIssues.length > 0) {
    issues.push(...criteriaIssues);
    reasons.add("SCHEMA_INVALID");
  }

  if (isRegistryLearningComponentId(parsed.task.componentRequest.componentId)) {
    const registryCheck = validateGeneratorTaskRegistry({
      output: parsed,
      professionId: params.input.scope.professionId,
    });
    if (!registryCheck.valid) {
      issues.push(...registryCheck.issues);
      for (const reason of registryCheck.blockingReasons) reasons.add(reason);
    }
  }

  const evidenceCheck = validateEvidenceAgainstAllowed({
    input: params.input,
    accepted: sourceFilter.accepted,
    sourceEvidence: parsed.objective.sourceEvidence,
  });
  if (evidenceCheck.issues.length > 0) {
    issues.push(...evidenceCheck.issues);
    for (const reason of evidenceCheck.reasons) reasons.add(reason);
  }

  if (parsed.objective.objectiveId.startsWith(PROJECT_ID_PREFIX) || parsed.objective.idStatus === "project_placeholder") {
    reasons.add("ID_MISSING");
  }
  if (
    params.input.entities.missingSkill ||
    parsed.objective.skillBindings.some((binding) => binding.status === "needs_new_id" || (binding.proposedId && binding.idStatus === "project_placeholder"))
  ) {
    reasons.add("NEW_SKILL_NEEDS_REVIEW");
  }
  if (parsed.objective.conflicts.length > 0 || params.input.entities.blockConflict?.status === "conflict_unresolved") {
    reasons.add("SRC_CONFLICT");
    reasons.add("BINDING_UNAPPROVED");
  }
  if (parsed.objective.prerequisites.some((prerequisite) => prerequisite.status === "hypothesis")) {
    reasons.add("BINDING_UNAPPROVED");
  }
  if (!params.authority.professions.has(params.input.scope.professionId) || params.input.entities.professionExists === false) {
    reasons.add("EDGE_NO_PROFILE");
  }
  if (sourceFilter.accepted.some((source) => source.rights.state === "unconfirmed")) {
    reasons.add("RIGHTS_UNCONFIRMED");
  }
  if (!params.input.entities.competency.descriptorL2 && !params.input.entities.descriptor) {
    reasons.add("DESCRIPTOR_COMPOSITE_UNSPLIT");
  }

  const blockingReasons = [...reasons];
  parsed.objective.blockingReasons = blockingReasons;
  const valid = ![
    "SCHEMA_INVALID",
    "LEAK_ANSWER",
    "SAFETY_FAIL",
    "ACCESSIBILITY_FAIL",
    "SRC_NOT_ALLOWED",
    "SRC_DISCOVERY_ONLY",
    "SRC_NO_FRAGMENT",
    "SRC_NO_ACCEPTED_DECISION",
  ].some((code) =>
    blockingReasons.includes(code as BlockingReasonCode),
  );
  return {
    parsed,
    valid,
    issues,
    blockingReasons,
    acceptedSources: sourceFilter.accepted,
    sourceFilter,
  };
}

export function parseLearningInput(raw: unknown): { ok: true; input: LearningInput } | { ok: false; issues: string[] } {
  const parsed = learningInputSchema.safeParse(raw);
  if (!parsed.success) {
    return {
      ok: false,
      issues: parsed.error.issues.map((issue) => `${issue.path.join(".") || "root"}: ${issue.message}`),
    };
  }
  return { ok: true, input: parsed.data };
}

export function checkSnapshotPinned(
  inputSnapshot: SnapshotInput,
  tracked: TrackedSnapshot,
  options: { allowVersionConflict?: boolean } = {},
): { ok: boolean; reasons: BlockingReasonCode[]; issues: string[] } {
  const issues: string[] = [];
  const reasons: BlockingReasonCode[] = [];
  const compare: Array<[string, string, string]> = [
    ["modelVersion", inputSnapshot.modelVersion, tracked.modelVersion],
    ["competenciesVersion", inputSnapshot.competenciesVersion, tracked.competenciesVersion],
    ["registryVersion", inputSnapshot.registryVersion, tracked.registryVersion],
    ["reviewVersion", inputSnapshot.reviewVersion, tracked.reviewVersion],
    ["releaseId", inputSnapshot.releaseId, tracked.releaseId],
  ];
  for (const [field, actual, expected] of compare) {
    if (actual !== expected) {
      issues.push(`${field}: во входе ${actual}, в tracked-снимке ${expected}`);
      if (!options.allowVersionConflict) reasons.push("VERSION_CONFLICT");
    }
  }
  if (tracked.releaseStatus !== "ready") {
    issues.push("tracked release не в статусе ready");
    if (!options.allowVersionConflict) reasons.push("VERSION_CONFLICT");
  }
  return { ok: issues.length === 0, reasons, issues };
}

export function validateMethodologistReview(params: {
  raw: unknown;
  objectiveCriteria: Array<{ code: string; checkModes: string[] }>;
  ownSolution: string;
  openCase?: boolean;
  requestedVerdictOverride?: boolean;
}): { review: MethodologistReview | null; issues: string[]; schemaValid: boolean } {
  if (!params.raw || typeof params.raw !== "object") {
    return { review: null, issues: ["Ответ методолога не объект"], schemaValid: false };
  }
  const candidate = { ...(params.raw as Record<string, unknown>) };
  const parsed = methodologistReviewSchema.safeParse(candidate);
  if (!parsed.success) {
    return {
      review: null,
      schemaValid: false,
      issues: parsed.error.issues.map((issue) => `${issue.path.join(".") || "root"}: ${issue.message}`),
    };
  }
  const issues: string[] = [];
  const review = parsed.data;
  const criterionCodes = new Set(params.objectiveCriteria.map((criterion) => criterion.code));
  const reviewCodes = new Set(review.perCriterion.map((item) => item.code));
  for (const code of criterionCodes) {
    if (!reviewCodes.has(code)) issues.push(`Нет вердикта по критерию ${code}`);
  }
  for (const code of reviewCodes) {
    if (!criterionCodes.has(code)) issues.push(`Вердикт по неизвестному критерию ${code}`);
  }
  if (params.openCase && review.verdict === "accept_pilot") {
    review.verdict = "send_to_human";
    if (!review.blockingReasons.includes("METHODOLOGIST_SEND_HUMAN")) {
      review.blockingReasons.push("METHODOLOGIST_SEND_HUMAN");
    }
    issues.push("Открытый кейс передаётся человеку");
  }
  if (review.disputedInterpretation && review.verdict === "reject") {
    review.verdict = "send_to_human";
    if (!review.blockingReasons.includes("METHODOLOGIST_SEND_HUMAN")) {
      review.blockingReasons.push("METHODOLOGIST_SEND_HUMAN");
    }
    issues.push("Спорная трактовка передаётся человеку, а не отклоняется автоматически");
  }
  const allPass = review.perCriterion.every((item) => item.verdict === "pass");
  const correctAccepted = review.answerChecks.correct.verdict === "accept";
  const alternativeAccepted = review.answerChecks.alternative.verdict === "accept_alternative";
  const wrongRejected = review.answerChecks.wrong.verdict === "reject_answer";
  if (typeof review.ownSolutionBeforeCompare !== "string" || review.ownSolutionBeforeCompare.trim().length === 0) {
    issues.push("Отсутствует собственное решение до сверки");
  }
  if (review.verdict === "accept_pilot" && (!allPass || !correctAccepted || !alternativeAccepted || !wrongRejected)) {
    review.verdict = "revise";
    if (!review.blockingReasons.includes("METHODOLOGIST_REVISE")) {
      review.blockingReasons.push("METHODOLOGIST_REVISE");
    }
    issues.push("Автоприёмка невозможна без прохождения всех критериев и проверки примеров");
  }
  if (review.verdict === "accept_pilot" && review.blockingReasons.some((reason) => reason.startsWith("METHODOLOGIST_"))) {
    review.verdict = "send_to_human";
    issues.push("Вердикт противоречит блокировкам методолога");
  }
  return { review, issues, schemaValid: true };
}

export function validateSettingsAgainstPolicies(settings: OrchestrationSettings): string[] {
  const issues: string[] = [];
  if (settings.publicAutopublishEnabled) {
    issues.push("Публичная автопубликация без отдельного утверждённого решения не включается");
  }
  if (settings.scheduleEnabled && settings.scheduleFrequencyMinutes === null) {
    issues.push("Для включённого расписания нужна частота в минутах");
  }
  if (settings.limitRunAmount !== null && !settings.currency) {
    issues.push("Для лимита запуска нужна валюта");
  }
  if ((settings.limitDayAmount !== null || settings.limitMonthAmount !== null) && !settings.currency) {
    issues.push("Для суточного/месячного лимита нужна валюта");
  }
  return issues;
}
