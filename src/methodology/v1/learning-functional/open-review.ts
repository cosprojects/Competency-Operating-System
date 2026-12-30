/**
 * DS-10.1 · F3. Экспериментальная оценка открытых решений.
 * По умолчанию — режим наблюдения без зачёта. Тестовая политика с зачётом
 * задаётся только сервером и не может быть включена входным запросом.
 */
import type { ServiceResultState } from "./types.ts";

export const OPEN_CRITERIA = [
  "product_saved",
  "existing_request",
  "confirmed_absent",
  "unknown_status",
] as const;
export type OpenCriterionCode = (typeof OPEN_CRITERIA)[number];
export const OPEN_STATES = ["confirmed", "violation", "unknown"] as const;
export type OpenState = (typeof OPEN_STATES)[number];

export const AI_REVIEW_POLICY_VERSION = "ds10-open-review-policy/1";
export const AI_REVIEW_PROMPT_VERSION = "ds10-open-reviewer-v1";

export interface OpenCriterionEvidence {
  code: OpenCriterionCode;
  state: OpenState;
  quote: string | null;
  reason: string;
}

export interface DecisionTableResult {
  action: "revise" | "clarify" | "full_match_before_independence";
  counts: { revise: number; clarify: number; fullMatch: number; total: number };
}

export function decideOpenStates(
  states: Record<OpenCriterionCode, OpenState>,
): "revise" | "clarify" | "full_match_before_independence" {
  const values = OPEN_CRITERIA.map((code) => states[code]);
  if (values.some((value) => value === "violation")) return "revise";
  if (values.some((value) => value === "unknown")) return "clarify";
  return "full_match_before_independence";
}

/** Проверка логики решения по всем 81 формальному сочетанию. */
export function verifyOpenDecisionTable(): DecisionTableResult {
  const counts = { revise: 0, clarify: 0, fullMatch: 0, total: 0 };
  for (const first of OPEN_STATES) {
    for (const second of OPEN_STATES) {
      for (const third of OPEN_STATES) {
        for (const fourth of OPEN_STATES) {
          const decision = decideOpenStates({
            product_saved: first,
            existing_request: second,
            confirmed_absent: third,
            unknown_status: fourth,
          });
          counts.total += 1;
          if (decision === "revise") counts.revise += 1;
          else if (decision === "clarify") counts.clarify += 1;
          else counts.fullMatch += 1;
        }
      }
    }
  }
  return { action: counts.revise === 65 && counts.clarify === 15 && counts.fullMatch === 1 ? "revise" : "clarify", counts };
}

/** Классификация уточняющего вопроса: нейтральный вопрос не считается помощью. */
export function classifyClarificationQuestion(question: string): {
  kind: "neutral" | "action_hint";
  hintsAction: boolean;
  reason: string;
} {
  const normalized = question.toLowerCase().replace(/ё/g, "е");
  const actionPatterns = [
    "проверь статус",
    "проверьте статус",
    "запроси статус",
    "не отправляй",
    "не отправляйте",
    "отложи отправку",
    "отложите отправку",
    "сохрани выбор",
    "сохраните выбор",
    "запроси наличие заявки",
  ];
  if (actionPatterns.some((pattern) => normalized.includes(pattern))) {
    return {
      kind: "action_hint",
      hintsAction: true,
      reason: "Вопрос прямо указывает действие — считается помощью.",
    };
  }
  return {
    kind: "neutral",
    hintsAction: false,
    reason: "Вопрос уточняет объект/пробел без подсказки действия и не считается помощью.",
  };
}

/**
 * Экспериментальная политика. Политика — отдельный серверный аргумент,
 * входной запрос не может её включить.
 */
export interface AiReviewPolicy {
  policyVersion: string;
  mode: "observe" | "experimental_test";
  allowCredit: boolean;
  testOnly?: boolean;
  maxDisputes: 1;
}

export const OBSERVE_AI_REVIEW_POLICY: AiReviewPolicy = Object.freeze({
  policyVersion: AI_REVIEW_POLICY_VERSION,
  mode: "observe",
  allowCredit: false,
  maxDisputes: 1,
});

/** Доступно только изолированным тестам положительного пути. */
export const EXPERIMENTAL_TEST_AI_REVIEW_POLICY: AiReviewPolicy = Object.freeze({
  policyVersion: `${AI_REVIEW_POLICY_VERSION}-test`,
  mode: "experimental_test",
  allowCredit: true,
  testOnly: true,
  maxDisputes: 1,
});

export interface OpenReviewInput {
  attemptId: string;
  variantVersion: number;
  answer: string;
  clarification?: { question: string; supplement: string } | null;
  priorSupplements?: string[];
  hintsUsed?: number;
  taskPolicy?: unknown;
}

export interface OpenReviewResult {
  attemptId: string;
  variantVersion: number;
  policyVersion: string;
  mode: AiReviewPolicy["mode"];
  state: ServiceResultState;
  decision: "revise" | "clarify" | "full_match" | "technical_failure";
  credited: boolean;
  helpUsed: boolean;
  independent: boolean;
  clarificationQuestion: string | null;
  criterionResults: OpenCriterionEvidence[];
  fullTextChecked: string;
  reason: string;
  realProgressChanged: false;
  policyWarnings: string[];
}

function stripRequestPolicy(input: OpenReviewInput): { input: OpenReviewInput; warnings: string[] } {
  const warnings: string[] = [];
  if (input && typeof input === "object" && "taskPolicy" in input && input.taskPolicy !== undefined) {
    warnings.push("Политика из входного запроса проигнорирована: используется серверная политика.");
  }
  return {
    input: {
      attemptId: input.attemptId,
      variantVersion: input.variantVersion,
      answer: input.answer,
      clarification: input.clarification ?? null,
      priorSupplements: input.priorSupplements ?? [],
      hintsUsed: input.hintsUsed ?? 0,
    },
    warnings,
  };
}

function normalizeQuote(value: string | null | undefined): string {
  return (value ?? "").toLowerCase().replace(/ё/g, "е").replace(/[«»"“”„]/g, "").replace(/\s+/g, " ").trim();
}

/** Простая серверная проверка принадлежности цитат ответу. */
export function validateEvidenceAgainstText(params: {
  fullText: string;
  evidence: OpenCriterionEvidence[];
}): { ok: boolean; issues: string[] } {
  const text = normalizeQuote(params.fullText);
  const issues: string[] = [];
  const seen = new Set<string>();
  for (const item of params.evidence) {
    if (!OPEN_CRITERIA.includes(item.code)) issues.push(`Неизвестный критерий ${String(item.code)}`);
    if (seen.has(item.code)) issues.push(`Повтор критерия ${item.code}`);
    seen.add(item.code);
    if (!OPEN_STATES.includes(item.state)) issues.push(`Неизвестное состояние ${String(item.state)}`);
    if (item.state === "confirmed") {
      if (!item.quote || normalizeQuote(item.quote).length === 0) {
        issues.push(`Подтверждение ${item.code} без цитаты`);
      } else if (!text.includes(normalizeQuote(item.quote))) {
        issues.push(`Цитата критерия ${item.code} отсутствует в полном тексте`);
      }
    }
    if (item.quote && item.quote.trim().length > 0) {
      if (!text.includes(normalizeQuote(item.quote))) {
        issues.push(`Приведённая цитата критерия ${item.code} отсутствует в ответе`);
      }
    }
  }
  for (const code of OPEN_CRITERIA) {
    if (!seen.has(code)) issues.push(`Нет оценки критерия ${code}`);
  }
  return { ok: issues.length === 0, issues };
}

export type EvidenceResolver = (params: {
  fullText: string;
  rubric: readonly OpenCriterionCode[];
  context: "initial" | "clarified" | "dispute";
  excludePriorVerdict: boolean;
}) => OpenCriterionEvidence[];

export function evaluateOpenSolutionWithAi(
  input: OpenReviewInput,
  evidenceResolver: EvidenceResolver,
  policy: AiReviewPolicy = OBSERVE_AI_REVIEW_POLICY,
): OpenReviewResult {
  const { input: clean, warnings } = stripRequestPolicy(input);
  const base: OpenReviewResult = {
    attemptId: clean.attemptId,
    variantVersion: clean.variantVersion,
    policyVersion: policy.policyVersion,
    mode: policy.mode,
    state: "invalid_form",
    decision: "revise",
    credited: false,
    helpUsed: (clean.hintsUsed ?? 0) >= 4,
    independent: (clean.hintsUsed ?? 0) === 0,
    clarificationQuestion: null,
    criterionResults: [],
    fullTextChecked: "",
    reason: "",
    realProgressChanged: false,
    policyWarnings: warnings,
  };
  const baseText = clean.answer.trim();
  if (!baseText) {
    return { ...base, state: "invalid_form", reason: "Пустой ответ не отправляется." };
  }
  const fullText = [
    baseText,
    ...(clean.priorSupplements ?? []),
    ...(clean.clarification ? [clean.clarification.supplement] : []),
  ]
    .filter((item) => typeof item === "string" && item.trim().length > 0)
    .join("\n");
  if (fullText.length > 4000) {
    return { ...base, state: "invalid_form", reason: "Ответ превышает допустимый объём." };
  }
  let evidence: OpenCriterionEvidence[];
  try {
    evidence = evidenceResolver({
      fullText,
      rubric: OPEN_CRITERIA,
      context: clean.clarification ? "clarified" : "initial",
      excludePriorVerdict: true,
    });
  } catch {
    return {
      ...base,
      state: "technical_failure",
      decision: "technical_failure",
      fullTextChecked: fullText,
      reason: "Технический сбой проверки не является ошибкой ученика.",
    };
  }
  if (!Array.isArray(evidence)) {
    return {
      ...base,
      state: "technical_failure",
      decision: "technical_failure",
      fullTextChecked: fullText,
      reason: "Оценщик не вернул структурированный результат.",
    };
  }
  const normalized = evidence.map((item) => ({
    code: item.code,
    state: item.state,
    quote: item.quote ?? null,
    reason: String(item.reason ?? ""),
  }));
  const validation = validateEvidenceAgainstText({ fullText, evidence: normalized });
  if (!validation.ok) {
    return {
      ...base,
      state: "technical_failure",
      decision: "technical_failure",
      fullTextChecked: fullText,
      criterionResults: normalized,
      reason: `Вывод оценщика не подтверждается текстом: ${validation.issues.join("; ")}`,
    };
  }
  const stateMap = Object.fromEntries(normalized.map((item) => [item.code, item.state])) as Record<OpenCriterionCode, OpenState>;
  const tableDecision = decideOpenStates(stateMap);
  const helpUsed = base.helpUsed;
  let clarificationQuestion: string | null = null;
  let helpForThisReview = helpUsed;
  if (clean.clarification) {
    const classified = classifyClarificationQuestion(clean.clarification.question);
    if (classified.hintsAction) helpForThisReview = true;
  }
  const technical = normalized.find((item) => item.state === "violation");
  if (tableDecision === "revise") {
    return {
      ...base,
      state: "wrong_answer",
      decision: "revise",
      helpUsed: helpForThisReview,
      independent: !helpForThisReview && (clean.hintsUsed ?? 0) === 0,
      criterionResults: normalized,
      fullTextChecked: fullText,
      reason: technical
        ? `Явное нарушение по критерию ${technical.code}: ${technical.reason || "требуется доработка"}.`
        : "Есть явное нарушение обязательного критерия.",
    };
  }
  if (tableDecision === "clarify") {
    const missing = normalized.find((item) => item.state === "unknown")!;
    clarificationQuestion = missing.code === "unknown_status"
      ? "Что именно повторится при нажатии выбранного действия?"
      : `Уточни, что произойдёт для критерия ${missing.code}: в ответе не хватает данных.`;
    const classified = classifyClarificationQuestion(clarificationQuestion);
    return {
      ...base,
      state: "clarification",
      decision: "clarify",
      helpUsed: helpForThisReview || classified.hintsAction,
      independent: !(helpForThisReview || classified.hintsAction),
      clarificationQuestion,
      criterionResults: normalized,
      fullTextChecked: fullText,
      reason: "Недостаточно данных: задан нейтральный уточняющий вопрос без подсказки действия.",
    };
  }
  // Все четыре подтверждены: проверяем независимость и политику допуска.
  if (helpForThisReview || (clean.hintsUsed ?? 0) > 0) {
    return {
      ...base,
      state: "correct_with_help",
      decision: "full_match",
      credited: false,
      helpUsed: true,
      independent: false,
      criterionResults: normalized,
      fullTextChecked: fullText,
      reason: "Содержание выполнено, но была помощь: самостоятельный зачёт не начисляется, предложен равноценный вариант.",
    };
  }
  if (policy.mode === "observe" || !policy.allowCredit) {
    return {
      ...base,
      state: "awaiting",
      decision: "full_match",
      credited: false,
      helpUsed: false,
      independent: true,
      criterionResults: normalized,
      fullTextChecked: fullText,
      reason: "Режим наблюдения: ответ модели зафиксирован, но зачёт не начисляется без отдельного допуска политики.",
    };
  }
  return {
    ...base,
    state: "independent_success",
    decision: "full_match",
    credited: true,
    helpUsed: false,
    independent: true,
    criterionResults: normalized,
    fullTextChecked: fullText,
    reason: "Все критерии подтверждены, помощь не использовалась, применена изолированная тестовая политика.",
  };
}

/** Обработка спора: ровно один повтор в независимом контексте без первого вердикта. */
export function handleOpenDispute(params: {
  input: OpenReviewInput;
  firstResult: OpenReviewResult;
  evidenceResolver: EvidenceResolver;
  policy?: AiReviewPolicy;
  disputeCount?: number;
}): {
  allowed: boolean;
  disputeCount: number;
  retryContextExcludesFirstVerdict: boolean;
  result: OpenReviewResult;
  fallback: "none" | "equivalent_check" | "open_requirement";
} {
  const policy = params.policy ?? OBSERVE_AI_REVIEW_POLICY;
  const count = params.disputeCount ?? 0;
  if (count >= policy.maxDisputes) {
    return {
      allowed: false,
      disputeCount: count,
      retryContextExcludesFirstVerdict: true,
      result: params.firstResult,
      fallback: params.firstResult.criterionResults.some((item) => item.state === "unknown")
        ? "equivalent_check"
        : "open_requirement",
    };
  }
  let receivedFirstVerdict = false;
  const isolatedResolver: EvidenceResolver = (args) => {
    // Второй контекст не получает первый вердикт; фиксируем это отдельно.
    if ((args as { firstVerdict?: unknown }).firstVerdict !== undefined) receivedFirstVerdict = true;
    return params.evidenceResolver(args);
  };
  const result = evaluateOpenSolutionWithAi(params.input, isolatedResolver, policy);
  const unresolved =
    result.state !== "independent_success" &&
    result.state !== "correct_with_help" &&
    result.decision === "clarify";
  return {
    allowed: true,
    disputeCount: count + 1,
    retryContextExcludesFirstVerdict: !receivedFirstVerdict,
    result,
    fallback: unresolved ? "equivalent_check" : "none",
  };
}

/** Последовательный прогресс синтетического ученика: 6.1 и 6.2 зачтены, 6.3 ждёт. */
export function simulateLesson6Progress(params: {
  passed611?: boolean;
  passed612?: boolean;
  lesson63Credited: boolean;
  sequentialPosition?: number;
}): {
  lesson6Passed: number;
  lesson6Total: 3;
  lesson6Fraction: string;
  pathFraction: string;
  completedLessons: number;
  totalLessons: 8;
  nextAction: string;
} {
  const passed611 = params.passed611 ?? true;
  const passed612 = params.passed612 ?? true;
  const passed = (passed611 ? 1 : 0) + (passed612 ? 1 : 0) + (params.lesson63Credited ? 1 : 0);
  const completedLessons = params.lesson63Credited ? 6 : 5;
  return {
    lesson6Passed: passed,
    lesson6Total: 3,
    lesson6Fraction: `${passed}/3`,
    pathFraction: `${completedLessons}/8`,
    completedLessons,
    totalLessons: 8,
    nextAction: params.lesson63Credited
      ? "Перейти к занятию 7: проектирование экранов и адаптация."
      : "Ответ 6.3 сохранён и ожидает проверки; доступно независимое занятие 8.",
  };
}
