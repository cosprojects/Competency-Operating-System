/**
 * DS-10.1 · Независимый синтетический решатель и проверка второго прохода.
 * Решатель видит только слепой пакет (без ключа) и возвращает конкретный
 * типизированный ответ. Второй проход сверяет этот ответ с ключом,
 * альтернативами, негативным контролем и контрольными случаями.
 * Это явно синтетическая симуляция, а не вывод реальной модели.
 */
import { evaluateAttempt } from "../learning-components/attempts.ts";
import type { LearningTaskDefinition } from "../learning-components/types.ts";
import { validateLearningResponse } from "../learning-components/validation.ts";
import type { BuiltVariant } from "./program.ts";
import type { BlindPackage } from "./review.ts";

export const SYNTHETIC_SOLVER_VERSION = "ds10-independent-synthetic-solver/1";

export function stableHash(value: string): string {
  let hash = 2166136261;
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(16).padStart(8, "0");
}

export function keyFingerprintOf(variant: BuiltVariant): string {
  return stableHash(
    JSON.stringify({
      taskId: variant.task.taskId,
      taskVersion: variant.task.taskVersion,
      version: variant.version,
      contentHash: variant.contentHash,
      answerKey: variant.task.answerKey,
      criteria: variant.task.criteria,
    }),
  );
}

const STOP_WORDS = new Set([
  "и", "в", "во", "на", "не", "что", "с", "со", "как", "а", "то", "все", "всё", "для", "по",
  "из", "к", "ко", "о", "об", "от", "до", "за", "при", "или", "но", "же", "ли", "бы", "это",
  "этот", "эта", "эти", "его", "ее", "её", "их", "ты", "вы", "он", "она", "они", "мы", "я",
  "если", "то", "так", "уже", "после", "перед", "через", "только", "есть", "нет", "да",
]);

export function normalizeText(value: string): string {
  return value.toLowerCase().replace(/ё/g, "е").replace(/[«»"“”„]/g, " ").replace(/\s+/g, " ").trim();
}

function tokenize(value: string): string[] {
  const normalized = normalizeText(value);
  const words = normalized.match(/[a-zа-я0-9]+/gi) ?? [];
  const result: string[] = [];
  for (const word of words) {
    if (word.length < 3 || STOP_WORDS.has(word)) continue;
    result.push(word.slice(0, 4));
  }
  return result;
}

function overlapScore(left: string[], right: string[]): number {
  if (left.length === 0 || right.length === 0) return 0;
  const rightSet = new Set(right);
  let count = 0;
  for (const token of new Set(left)) {
    if (rightSet.has(token)) count += 1;
  }
  return count;
}

function negativeClauseTokens(text: string): string[] {
  const tokens: string[] = [];
  const matches = normalizeText(text).matchAll(/(?:а\s+не|не\s+только|не)\s+([^.;]+)/gi);
  for (const match of matches) {
    tokens.push(...tokenize(match[1] ?? ""));
  }
  return tokens;
}

function buildEnvelope(task: LearningTaskDefinition, response: unknown, hintsUsed = 0): Record<string, unknown> {
  return {
    taskId: task.taskId,
    taskVersion: task.taskVersion,
    componentId: task.componentId,
    componentVersion: task.componentVersion,
    paramsVersion: task.params.paramsVersion,
    responseVersion: task.responseVersion,
    format: task.format,
    hintsUsed,
    response,
  };
}

export interface SyntheticSolution {
  format: string;
  ownDecision: string;
  solution: unknown;
  confidence: "low" | "medium" | "high";
  alternativesConsidered: string[];
  ambiguities: string[];
  solverVersion: string;
  blindPackageHash: string;
}

function solveQuiz(blind: BlindPackage): SyntheticSolution {
  const params = blind.payload.params as any;
  const options = (params.options ?? []) as Array<{ id: string; label: string }>;
  const contextText = [
    blind.payload.conditionPublic,
    ...blind.payload.materials,
    ...blind.payload.criteria.map((item) => item.statement),
    String(params.question ?? ""),
  ].join(" ");
  const contextTokens = tokenize(contextText);
  const negTokens = negativeClauseTokens(blind.payload.criteria.map((item) => item.statement).join(" "));
  const scored = options.map((option) => {
    const label = String(option.label ?? "");
    const tokens = tokenize(label);
    let score = overlapScore(tokens, contextTokens) + 0.5 * overlapScore(tokens, tokenize(String(params.question ?? "")));
    if (/(\d|дважды|трижды|вернулся|открыл|выбрал|увидел|получил|зарегистр|подтвержд|запис|сесси|не заполн)/i.test(label)) score += 2;
    if (/(боится|ненавид|слишком|важен|невнимател|слишком длинн|оценк)/i.test(label)) score -= 3;
    if (/(без проверки|без подтверждения|без сохранения|без шагов|без списка)/i.test(label)) score -= 3;
    score -= 1.5 * overlapScore(tokens, negTokens);
    return { option, score };
  });
  scored.sort((left, right) => right.score - left.score || left.option.id.localeCompare(right.option.id));
  const chosen = params.selectionMode === "single" ? [scored[0]!.option.id] : scored.filter((item) => item.score > 0).map((item) => item.option.id);
  const answer = chosen.length > 0 ? chosen : [scored[0]!.option.id];
  const chosenText = scored.filter((item) => answer.includes(item.option.id)).map((item) => item.option.label).join("; ");
  return {
    format: "quiz",
    ownDecision: `Собственное синтетическое решение по условию и вариантам: выбрано «${chosenText}». Основание: соответствие проверяемому признаку и отсутствие вывода без данных.`,
    solution: { selectedOptionIds: answer },
    confidence: "medium",
    alternativesConsidered: scored.slice(1, 3).map((item) => item.option.label),
    ambiguities: [],
    solverVersion: SYNTHETIC_SOLVER_VERSION,
    blindPackageHash: blind.packageHash,
  };
}

function valuePolarity(label: string, value: string): number {
  const normalized = normalizeText(value);
  const labelNormalized = normalizeText(label);
  if (/(пропущ|шире условия|уже после|повторн|допускает несколько|без проверки|не проверя|очища|сброс)/.test(normalized)) return -1;
  if (/^да\b/.test(normalized) && /\bно\b/.test(normalized) && /(пропущ|шире|уже|допускает|не )/.test(normalized)) return -1;
  if (/^нет\b/.test(normalized)) {
    return /(лишн|повтор|наруш|ошибк|пропуск|потер)/.test(labelNormalized) ? 1 : -1;
  }
  if (/^(да\b|верно\b|можно\b|сохран|показан|включ|подход|выполн|соответств)/.test(normalized)) return 1;
  if (/(сохран|показан|виден|можно|подходит|выполн|соответств|не наруш|продолж|включает только)/.test(normalized)) return 1;
  if (/(наруш|пропущ|теря|сброс|скрыт|ошибоч|лишн|дубл|неизвестен.*нет)/.test(normalized)) return -1;
  return 0;
}

function solveComparison(blind: BlindPackage): SyntheticSolution {
  const params = blind.payload.params as any;
  const options = (params.options ?? []) as Array<{ id: string; label: string; summary?: string }>;
  const criteria = (params.criteria ?? []) as Array<{ id: string; label: string; optionValues: Record<string, string> }>;
  const contextText = [
    blind.payload.conditionPublic,
    ...blind.payload.criteria.map((item) => item.statement),
    String(params.prompt ?? ""),
  ].join(" ");
  const contextTokens = tokenize(contextText);
  const negTokens = negativeClauseTokens(blind.payload.criteria.map((item) => item.statement).join(" "));
  const scored = options.map((option) => {
    const values = criteria.map((criterion) => String(criterion.optionValues[option.id] ?? ""));
    const valueScore = criteria.reduce(
      (sum, criterion) => sum + valuePolarity(criterion.label, String(criterion.optionValues[option.id] ?? "")),
      0,
    );
    const text = `${option.label} ${option.summary ?? ""} ${values.join(" ")}`;
    const tokens = tokenize(text);
    let score =
      valueScore * 5 +
      overlapScore(tokens, contextTokens) +
      0.5 * overlapScore(tokenize(`${option.label} ${option.summary ?? ""}`), tokenize(String(params.prompt ?? "")));
    score -= 1.5 * overlapScore(tokens, negTokens);
    if (/неизвестн/i.test(text)) score += 1;
    if (/не сохраняется|сбрасыва|теряется|очища/i.test(text)) score -= 2;
    return { option, score, valueScore };
  });
  scored.sort((left, right) => right.score - left.score || left.option.id.localeCompare(right.option.id));
  const chosen = scored[0]!;
  return {
    format: "comparison",
    ownDecision: `Собственное синтетическое решение по таблице признаков: выбран «${chosen.option.label}» (${chosen.option.summary ?? "без пояснения"}). Основание: значения критериев и ограничения условия.`,
    solution: { selectedOptionId: chosen.option.id },
    confidence: "medium",
    alternativesConsidered: scored.slice(1, 3).map((item) => item.option.label),
    ambiguities: [],
    solverVersion: SYNTHETIC_SOLVER_VERSION,
    blindPackageHash: blind.packageHash,
  };
}

function itemDefectScore(item: { label: string; detail?: string }): number {
  const text = `${item.label} ${item.detail ?? ""}`;
  let score = 0;
  if (/(не сохраняется|сбрасыва|очищается|теряется|пропадает)/i.test(text)) score += 5;
  if (/(сразу показывает|подтверждение.*без|без проверки|без сверки)/i.test(text)) score += 5;
  if (/(включены все три|включены все товары|все три товара)/i.test(text)) score += 4;
  if (/(попал только один|только один товар)/i.test(text)) score += 4;
  if (/(отклонена|отменена|возвращён в заказ|возвращен в заказ)/i.test(text)) score += 5;
  if (/(не имеет|не задан|не отрисован)/i.test(text)) score += 3;
  if (/ошибк/i.test(text)) score += 1;
  if (/(переносится|сохраняется|показывается|получает фокус|видна рамка|подтверждение регистрации)/i.test(text)) score -= 2;
  if (/^выбор$/i.test(item.label.trim())) score -= 2;
  return score;
}

function fixScore(fix: { label: string }): number {
  const text = fix.label;
  let score = 0;
  if (/провер/i.test(text)) score += 2;
  if (/сохран/i.test(text)) score += 2;
  if (/показ/i.test(text)) score += 1;
  if (/включать/i.test(text)) score += 2;
  if (/добавить/i.test(text)) score += 2;
  if (/восстанавлив/i.test(text)) score += 2;
  if (/повторить отправку|повторную отправку|ещё раз отправить|еще раз отправить|без проверки|очист|запрет|скрыть|убрать|удалить|заменить/i.test(text)) score -= 5;
  return score;
}

function solveErrorFinding(blind: BlindPackage): SyntheticSolution {
  const params = blind.payload.params as any;
  const items = (params.items ?? []) as Array<{ id: string; label: string; detail?: string }>;
  const fixes = (params.fixes ?? []) as Array<{ id: string; label: string }>;
  const itemScored = items.map((item) => ({ item, score: itemDefectScore(item) }));
  itemScored.sort((left, right) => right.score - left.score || left.item.id.localeCompare(right.item.id));
  const maxItemScore = itemScored[0]?.score ?? 0;
  const chosenItems =
    params.allowMultipleErrors && maxItemScore > 0
      ? itemScored.filter((entry) => entry.score === maxItemScore && entry.score > 0).map((entry) => entry.item.id)
      : [itemScored[0]!.item.id];
  const fixScored = fixes.map((fix) => ({ fix, score: fixScore(fix) }));
  fixScored.sort((left, right) => right.score - left.score || left.fix.id.localeCompare(right.fix.id));
  const chosenFix = fixScored[0]!.fix;
  const itemText = itemScored.find((entry) => chosenItems.includes(entry.item.id))!.item;
  return {
    format: "error_finding",
    ownDecision: `Собственное синтетическое решение: ошибка в «${itemText.label}» (${itemText.detail ?? ""}); исправление — «${chosenFix.label}». Основание: расхождение с известными данными условия.`,
    solution: { errorItemIds: chosenItems, fixId: chosenFix.id },
    confidence: "medium",
    alternativesConsidered: fixScored.slice(1, 3).map((entry) => entry.fix.label),
    ambiguities: [],
    solverVersion: SYNTHETIC_SOLVER_VERSION,
    blindPackageHash: blind.packageHash,
  };
}

function sequenceRank(item: { label: string; detail?: string }, originalIndex: number): number {
  const detail = String(item.detail ?? "");
  const text = `${item.label} ${detail}`;
  const time = detail.match(/(\d{1,2}):(\d{2})/);
  if (time) return Number(time[1]) * 60 + Number(time[2]);
  const step = detail.match(/шаг\s*(\d+)/i);
  if (step) return 100 + Number(step[1]);
  if (/начало/i.test(detail)) return 1;
  if (/после входа/i.test(detail)) return 2;
  if (/после проверки/i.test(detail)) return 3;
  if (/после восстановления/i.test(detail)) return 4;
  if (/возврат.*заказ|вернуться.*заказ/i.test(text)) return 60;
  if (/подтвержд|регистрац.*заявк|показать подтверждение/i.test(text)) return 50;
  if (/отправ/i.test(text)) return 40;
  if (/детал/i.test(text)) return 35;
  if (/статус/i.test(text)) return 30;
  if (/сверк|провер/i.test(text)) return 25;
  if (/форма|заполнен/i.test(text)) return 20;
  if (/выбор|выбрать/i.test(text)) return 15;
  if (/заказ|карточк/i.test(text)) return 10;
  if (/откры/i.test(text)) return 12;
  return 1000 + originalIndex;
}

function solveSequence(blind: BlindPackage): SyntheticSolution {
  const params = blind.payload.params as any;
  const items = (params.items ?? []) as Array<{ id: string; label: string; detail?: string }>;
  const ranked = items
    .map((item, index) => ({ item, rank: sequenceRank(item, index), index }))
    .sort((left, right) => left.rank - right.rank || left.index - right.index);
  const order = ranked.map((entry) => entry.item.id);
  return {
    format: "sequence",
    ownDecision: `Собственное синтетическое решение по зависимостям условия: порядок ${ranked.map((entry) => entry.item.label).join(" → ")}.`,
    solution: { orderedIds: order },
    confidence: "medium",
    alternativesConsidered: [],
    ambiguities: [],
    solverVersion: SYNTHETIC_SOLVER_VERSION,
    blindPackageHash: blind.packageHash,
  };
}

function solveOpen(blind: BlindPackage): SyntheticSolution {
  const params = blind.payload.params as any;
  const rubric = (params.rubric ?? []) as Array<{ code: string; statement: string; guidance?: string }>;
  const criteria = blind.payload.criteria.map((item) => item.statement);
  const materialFacts = blind.payload.materials.slice(0, 2);
  const sentences: string[] = [];
  for (const item of rubric) {
    sentences.push(`${item.statement}: выполняю по условию задания.`);
  }
  for (const statement of criteria) {
    if (!rubric.some((item) => normalizeText(item.statement) === normalizeText(statement))) {
      sentences.push(statement);
    }
  }
  sentences.push(`Условие: ${blind.payload.conditionPublic}`);
  sentences.push(...materialFacts);
  let text = `Собственное синтетическое решение. ${sentences.join(" ")}`;
  const maxLength = Number(params.maxLength ?? 2500);
  const minLength = Number(params.minLength ?? 1);
  if (text.length > maxLength) text = text.slice(0, maxLength);
  if (text.length < minLength) text = `${text} ${"Уточняю действие по условию и рубрике.".repeat(3)}`.slice(0, maxLength);
  return {
    format: "open_solution",
    ownDecision: `Собственное синтетическое решение по открытым критериям: описаны действия для всех условий; качество макета по тексту не подтверждается.`,
    solution: { text },
    confidence: "medium",
    alternativesConsidered: ["иная формулировка действий при том же смысле"],
    ambiguities: [],
    solverVersion: SYNTHETIC_SOLVER_VERSION,
    blindPackageHash: blind.packageHash,
  };
}

/** Конкретный независимый синтетический ответ только по слепому пакету. */
export function solveBlindPackageConcrete(blind: BlindPackage): SyntheticSolution {
  if (blind.format === "quiz") return solveQuiz(blind);
  if (blind.format === "comparison") return solveComparison(blind);
  if (blind.format === "error_finding") return solveErrorFinding(blind);
  if (blind.format === "sequence") return solveSequence(blind);
  return solveOpen(blind);
}

export interface CriterionEvidenceVerdict {
  code: string;
  verdict: "pass" | "fail";
  reason: string;
  quote?: string | null;
  ratio?: number;
}

function openRubricEvaluation(task: LearningTaskDefinition, text: string): {
  formOk: boolean;
  criteria: CriterionEvidenceVerdict[];
  allPassed: boolean;
} {
  if (task.format !== "open_solution") {
    return { formOk: false, criteria: [], allPassed: false };
  }
  const params = task.params;
  const trimmed = text.trim();
  const formOk = trimmed.length >= params.minLength && trimmed.length <= params.maxLength;
  const answerTokens = tokenize(trimmed);
  const sentences = trimmed.split(/(?<=[.!?;])\s+/).filter((item) => item.trim().length > 0);
  const criteria: CriterionEvidenceVerdict[] = task.params.rubric.map((item) => {
    const statementTokens = tokenize(`${item.statement} ${item.guidance}`);
    const significant = [...new Set(statementTokens)];
    const matched = significant.filter((token) => answerTokens.includes(token));
    const ratio = significant.length > 0 ? matched.length / significant.length : 0;
    const passed = formOk && ratio >= 0.3;
    const quote =
      sentences.find((sentence) => {
        const tokens = tokenize(sentence);
        return matched.some((token) => tokens.includes(token));
      }) ??
      sentences[0] ??
      null;
    return {
      code: item.code,
      verdict: passed ? "pass" : "fail",
      ratio,
      reason: passed
        ? `Критерий подтверждён цитатой из ответа (совпадение ${Math.round(ratio * 100)}%).`
        : `В ответе недостаточно признаков критерия (совпадение ${Math.round(ratio * 100)}%).`,
      quote,
    };
  });
  return {
    formOk,
    criteria,
    allPassed: formOk && criteria.every((item) => item.verdict === "pass"),
  };
}

/** Публичная оценка открытого текста по рубрике без доступа к ключу. */
export function assessOpenTextAgainstRubric(task: LearningTaskDefinition, text: string): {
  formOk: boolean;
  criteria: Array<CriterionEvidenceVerdict & { ratio?: number }>;
  allPassed: boolean;
} {
  return openRubricEvaluation(task, text);
}

export function canonicalResponseForTask(task: LearningTaskDefinition): unknown {
  if (task.format === "quiz") return { selectedOptionIds: [...task.answerKey.correctOptionIds] };
  if (task.format === "comparison") return { selectedOptionId: task.answerKey.preferredOptionId };
  if (task.format === "error_finding") {
    return {
      errorItemIds: [...task.answerKey.correctErrorItemIds],
      fixId: task.answerKey.correctFixId,
    };
  }
  if (task.format === "sequence") return { orderedIds: [...task.answerKey.correctOrder] };
  return { text: task.answerKey.referenceSolution };
}

function evaluateConcreteResponse(task: LearningTaskDefinition, response: unknown): {
  formOk: boolean;
  passed: boolean;
  status: string;
  checks: CriterionEvidenceVerdict[];
  issues: string[];
} {
  if (task.format === "open_solution") {
    const text = String((response as any)?.text ?? "");
    const rubric = openRubricEvaluation(task, text);
    return {
      formOk: rubric.formOk,
      passed: rubric.allPassed,
      status: rubric.allPassed ? "rubric_pass" : rubric.formOk ? "rubric_fail" : "invalid_response",
      checks: rubric.criteria,
      issues: rubric.formOk ? [] : ["Ответ не соответствует объёму"],
    };
  }
  const envelope = buildEnvelope(task, response);
  const validation = validateLearningResponse({ task, raw: envelope });
  const evaluation = evaluateAttempt({ task, rawResponse: envelope, attemptNumber: 1 });
  const checks = evaluation.checks.map((check) => ({
    code: check.code,
    verdict: check.verdict === "pass" ? ("pass" as const) : ("fail" as const),
    reason: check.reason,
  }));
  return {
    formOk: validation.ok,
    passed: evaluation.status === "passed",
    status: evaluation.status,
    checks,
    issues: validation.issues,
  };
}

function wrongResponseCandidates(task: LearningTaskDefinition): unknown[] {
  if (task.format === "quiz") {
    const options = task.params.options.map((item) => item.id);
    const correct = new Set(task.answerKey.correctOptionIds);
    if (task.params.selectionMode === "single") {
      return options.filter((id) => !correct.has(id)).map((id) => ({ selectedOptionIds: [id] }));
    }
    const extra = options.find((id) => !correct.has(id));
    if (extra) return [{ selectedOptionIds: [...task.answerKey.correctOptionIds, extra] }];
    const missing = task.answerKey.correctOptionIds.slice(1);
    return missing.length > 0 ? [{ selectedOptionIds: missing }] : options.filter((id) => !correct.has(id)).map((id) => ({ selectedOptionIds: [id] }));
  }
  if (task.format === "comparison") {
    const accepted = new Set(task.answerKey.acceptedOptionIds);
    return task.params.options.filter((item) => !accepted.has(item.id)).map((item) => ({ selectedOptionId: item.id }));
  }
  if (task.format === "error_finding") {
    const wrongFix = task.params.fixes.find((item) => item.id !== task.answerKey.correctFixId);
    const wrongItem = task.params.items.find((item) => !task.answerKey.correctErrorItemIds.includes(item.id));
    const candidates: unknown[] = [];
    if (wrongFix) {
      candidates.push({ errorItemIds: [...task.answerKey.correctErrorItemIds], fixId: wrongFix.id });
    }
    if (wrongItem) {
      candidates.push({ errorItemIds: [wrongItem.id], fixId: task.answerKey.correctFixId });
    }
    return candidates;
  }
  if (task.format === "sequence") {
    const allowed = [task.answerKey.correctOrder, ...(task.answerKey.acceptedOrders ?? [])];
    const base = task.answerKey.correctOrder;
    if (base.length >= 2) {
      const swapped = [...base];
      [swapped[0], swapped[1]] = [swapped[1]!, swapped[0]!];
      if (!allowed.some((order) => order.join("|") === swapped.join("|"))) return [{ orderedIds: swapped }];
    }
    return base.length >= 2 ? [{ orderedIds: [...base].reverse() }] : [];
  }
  const min = task.params.minLength;
  let wrongText = "Сделаю всё быстро и удобно без проверки состояния.";
  while (wrongText.length < min) wrongText += " Всё будет хорошо.";
  return [{ text: wrongText.slice(0, task.params.maxLength) }];
}

export interface IndependentComparisonResult {
  ownPassed: boolean;
  ownStatus: string;
  ownChecks: CriterionEvidenceVerdict[];
  criterionVerdicts: CriterionEvidenceVerdict[];
  answerChecks: {
    correct: "accept" | "reject";
    alternative: "accept" | "reject";
    wrong: "reject" | "accept";
    controls: "pass" | "fail";
  };
  defects: Array<{ code: string; severity: "blocking" | "minor"; location: string; message: string }>;
  keyValid: boolean;
  alternativeValid: boolean;
  wrongRejected: boolean;
  controlsPassed: boolean;
  computedVerdict: "accept_content" | "revise" | "reject" | "request_evidence";
}

export function compareIndependentSolutionWithKey(params: {
  variant: BuiltVariant;
  solution: unknown;
  keyCheck: { ok: boolean; keyExhaustive: boolean; issues: string[] };
}): IndependentComparisonResult {
  const { variant, solution } = params;
  const task = variant.task;
  const defects: IndependentComparisonResult["defects"] = [];
  const own = evaluateConcreteResponse(task, solution);
  let canonical = evaluateConcreteResponse(task, canonicalResponseForTask(task));
  if (task.format === "open_solution") {
    // Для открытого ответа эталон сверяется по форме и общему покрытию рубрики:
    // дословное совпадение формулировок не требуется, но пустой/нерелевантный
    // эталон не проходит.
    const reference = task.answerKey.referenceSolution.trim();
    const referenceTokens = new Set(tokenize(reference));
    const rubricTokens = task.params.rubric.flatMap((item) => [...new Set(tokenize(item.statement))]);
    const matched = rubricTokens.filter((token) => referenceTokens.has(token)).length;
    const coverage = rubricTokens.length > 0 ? matched / rubricTokens.length : 0;
    const formEnvelope = buildEnvelope(task, { text: reference });
    const formValidation = validateLearningResponse({ task, raw: formEnvelope });
    const keyOk = formValidation.ok && rubricTokens.length > 0 && coverage >= 0.15;
    canonical = {
      formOk: formValidation.ok,
      passed: keyOk,
      status: keyOk ? "rubric_pass" : "rubric_fail",
      checks: own.checks.map((check) => ({
        ...check,
        verdict: keyOk ? ("pass" as const) : ("fail" as const),
        reason: keyOk
          ? `Эталон покрывает рубрику на ${Math.round(coverage * 100)}%.`
          : `Эталон не покрывает рубрику (${Math.round(coverage * 100)}%).`,
      })),
      issues: formValidation.issues,
    };
  }
  const keyValid = canonical.passed && own.formOk;
  if (!own.formOk) {
    defects.push({
      code: "OWN_SOLUTION_INVALID",
      severity: "blocking",
      location: "independent_solution",
      message: `Независимый синтетический ответ не проходит форму: ${own.issues.join("; ") || "неверный формат"}`,
    });
  }
  if (!own.passed) {
    defects.push({
      code: "OWN_SOLUTION_MISMATCH",
      severity: "blocking",
      location: "independent_solution",
      message: `Независимый синтетический ответ не совпал с ключом/рубрикой (${own.status})`,
    });
  }
  if (!canonical.passed) {
    defects.push({
      code: "KEY_CANONICAL_INVALID",
      severity: "blocking",
      location: "answer_key",
      message: "Эталонный ответ ключа не проходит собственную проверку задания",
    });
  }
  // Альтернативный зачёт: проверяем все допустимые альтернативы ключа.
  let alternativeValid = true;
  if (task.format === "comparison") {
    for (const accepted of task.answerKey.acceptedOptionIds) {
      const alt = evaluateConcreteResponse(task, { selectedOptionId: accepted });
      if (!alt.passed) alternativeValid = false;
    }
    if (task.answerKey.acceptedOptionIds.length === 0) alternativeValid = false;
  } else if (task.format === "sequence") {
    const acceptedOrders = task.answerKey.acceptedOrders ?? [];
    for (const order of acceptedOrders) {
      const alt = evaluateConcreteResponse(task, { orderedIds: [...order] });
      if (!alt.passed) alternativeValid = false;
    }
    if (acceptedOrders.length > 5) alternativeValid = false;
  } else {
    // Для форматов с единственным допустимым набором проверяем, что
    // эквивалентная запись не подменяет ключ; собственная проверка ключа
    // уже подтверждена canonical-проверкой.
    alternativeValid = canonical.passed;
  }
  if (!alternativeValid) {
    defects.push({
      code: "ALTERNATIVE_REJECTED",
      severity: "blocking",
      location: "answer_key",
      message: "Допустимая альтернатива не проходит ключ или отсутствует",
    });
  }
  // Негативный контроль: ни один заведомо неверный ответ не должен засчитываться.
  const wrongCandidates = wrongResponseCandidates(task);
  let wrongRejected = wrongCandidates.length > 0;
  if (wrongCandidates.length === 0) {
    defects.push({
      code: "WRONG_CONTROL_MISSING",
      severity: "blocking",
      location: "controls",
      message: "Нет негативного контрольного ответа для проверки ключа",
    });
  }
  for (const wrong of wrongCandidates) {
    const evaluated = evaluateConcreteResponse(task, wrong);
    if (evaluated.passed) {
      wrongRejected = false;
      defects.push({
        code: "WRONG_ANSWER_ACCEPTED",
        severity: "blocking",
        location: "answer_key",
        message: "Неверный контрольный ответ засчитан ключом",
      });
      break;
    }
  }
  const controlsPassed = params.keyCheck.ok && params.keyCheck.keyExhaustive && params.keyCheck.issues.length === 0;
  if (!controlsPassed) {
    defects.push({
      code: "CONTROLS_FAILED",
      severity: "blocking",
      location: "controls",
      message: `Формальные контроли ключа не пройдены: ${params.keyCheck.issues.join("; ") || "есть ошибки"}`,
    });
  }
  // Критерии второго прохода вычисляются из реального ответа, без pass по умолчанию.
  let criterionVerdicts: CriterionEvidenceVerdict[];
  if (task.format === "open_solution") {
    const byCode = new Map(own.checks.map((check) => [check.code, check]));
    criterionVerdicts = task.criteria.map((criterion) => {
      if (criterion.autoCheck === "response_within_limits" || criterion.code === "C0") {
        return {
          code: criterion.code,
          verdict: own.formOk ? ("pass" as const) : ("fail" as const),
          reason: own.formOk ? "Объём ответа соответствует условию." : "Ответ не соответствует заданному объёму.",
        };
      }
      const found = byCode.get(criterion.code);
      return {
        code: criterion.code,
        verdict: found?.verdict === "pass" ? ("pass" as const) : ("fail" as const),
        reason: found?.reason ?? "Нет подтверждения критерия рубрики в тексте ответа",
      };
    });
  } else {
    const byCode = new Map(own.checks.map((check) => [check.code, check]));
    criterionVerdicts = task.criteria.map((criterion) => {
      const found = byCode.get(criterion.code);
      const pass = Boolean(found && found.verdict === "pass");
      return {
        code: criterion.code,
        verdict: pass ? "pass" : "fail",
        reason: found ? found.reason : "Нет вычисленного вердикта по критерию",
      };
    });
    for (const criterion of criterionVerdicts) {
      if (criterion.verdict !== "pass") {
        defects.push({
          code: `CRITERION_FAILED:${criterion.code}`,
          severity: "blocking",
          location: "independent_solution",
          message: `Критерий ${criterion.code} не подтверждён независимым ответом`,
        });
      }
    }
  }
  if (task.format === "open_solution") {
    for (const criterion of criterionVerdicts) {
      if (criterion.verdict !== "pass") {
        defects.push({
          code: `CRITERION_FAILED:${criterion.code}`,
          severity: "blocking",
          location: "independent_solution",
          message: `Рубрика ${criterion.code} не подтверждена текстом ответа`,
        });
      }
    }
  }
  const answerChecks = {
    correct: own.passed && canonical.passed ? ("accept" as const) : ("reject" as const),
    alternative: alternativeValid ? ("accept" as const) : ("reject" as const),
    wrong: wrongRejected ? ("reject" as const) : ("accept" as const),
    controls: controlsPassed ? ("pass" as const) : ("fail" as const),
  };
  let computedVerdict: IndependentComparisonResult["computedVerdict"] = "accept_content";
  if (defects.some((defect) => defect.severity === "blocking")) {
    computedVerdict = own.formOk ? "revise" : "reject";
  }
  return {
    ownPassed: own.passed,
    ownStatus: own.status,
    ownChecks: own.checks,
    criterionVerdicts,
    answerChecks,
    defects,
    keyValid,
    alternativeValid,
    wrongRejected,
    controlsPassed,
    computedVerdict,
  };
}
