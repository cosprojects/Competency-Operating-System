import {
  CHECK_POLICY_BY_FORMAT,
  COMPONENT_REGISTRY_VERSION,
  COMPONENT_VALIDATION_CODES,
  type ComponentValidationCode,
  type LearningComponentFormat,
} from "./constants.ts";
import {
  comparisonAnswerKeySchema,
  comparisonParamsSchema,
  comparisonResponseSchema,
  errorFindingAnswerKeySchema,
  errorFindingParamsSchema,
  errorFindingResponseSchema,
  learningResponseEnvelopeSchema,
  learningTaskBaseSchema,
  openSolutionAnswerKeySchema,
  openSolutionParamsSchema,
  openSolutionResponseSchema,
  quizAnswerKeySchema,
  quizParamsSchema,
  quizResponseSchema,
  sequenceAnswerKeySchema,
  sequenceParamsSchema,
  sequenceResponseSchema,
  type ComparisonAnswerKey,
  type ComparisonParams,
  type ErrorFindingAnswerKey,
  type ErrorFindingParams,
  type LearningComponentCriterion,
  type LearningTaskContext,
  type OpenSolutionAnswerKey,
  type OpenSolutionParams,
  type QuizAnswerKey,
  type QuizParams,
  type SequenceAnswerKey,
  type SequenceParams,
} from "./schemas.ts";
import {
  getComponentEntry,
  isKnownRegistryVersion,
  type ComponentRegistryEntry,
} from "./registry.ts";
import {
  detectAnswerLeakInPublic,
  detectUnsafeMarkup,
  findReservedPublicKeys,
} from "./safety.ts";
import type {
  LearningTaskDefinition,
  TypedLearningResponseEnvelope,
} from "./types.ts";

export interface TaskValidationResult {
  ok: boolean;
  task: LearningTaskDefinition | null;
  issues: string[];
  codes: ComponentValidationCode[];
}

export interface ResponseValidationResult {
  ok: boolean;
  envelope: TypedLearningResponseEnvelope | null;
  issues: string[];
  codes: ComponentValidationCode[];
}

function zodIssues(error: { issues: Array<{ path: Array<string | number>; message: string }> }): string[] {
  return error.issues.map((issue) => `${issue.path.join(".") || "root"}: ${issue.message}`);
}

function unique(values: string[]): boolean {
  return new Set(values).size === values.length;
}

function validateCriteriaPolicy(
  entry: ComponentRegistryEntry,
  criteria: LearningComponentCriterion[],
): { issues: string[]; codes: ComponentValidationCode[] } {
  const issues: string[] = [];
  const codes = new Set<ComponentValidationCode>();
  const policy = CHECK_POLICY_BY_FORMAT[entry.format];

  const codesList = criteria.map((criterion) => criterion.code);
  if (!unique(codesList)) {
    issues.push("Коды критериев повторяются");
    codes.add("CHECK_POLICY_VIOLATION");
  }

  let autoSupportedCount = 0;
  let hasExpert = false;
  let hasHuman = false;

  for (const criterion of criteria) {
    const usesAuto = criterion.checkModes.includes("auto");
    if (criterion.checkModes.includes("expert")) hasExpert = true;
    if (criterion.checkModes.includes("human")) hasHuman = true;

    if (criterion.autoCheck) {
      if (!policy.allowedAutoChecks.includes(criterion.autoCheck)) {
        issues.push(`Критерий ${criterion.code}: проверка ${criterion.autoCheck} недопустима для формата ${entry.format}`);
        codes.add("CHECK_POLICY_VIOLATION");
      }
      if (!usesAuto) {
        issues.push(`Критерий ${criterion.code}: autoCheck требует режим auto`);
        codes.add("CHECK_POLICY_VIOLATION");
      } else {
        autoSupportedCount += 1;
      }
    } else if (usesAuto) {
      issues.push(`Критерий ${criterion.code}: автопроверка без детерминированного правила запрещена`);
      codes.add("CHECK_POLICY_VIOLATION");
    }

    if (entry.format === "open_solution" && !criterion.checkModes.includes("expert")) {
      issues.push(`Критерий ${criterion.code}: открытое решение должен проверять эксперт`);
      codes.add("CHECK_POLICY_VIOLATION");
    }
  }

  if (policy.requiresAutoCriterion && autoSupportedCount === 0) {
    issues.push(`Для формата ${entry.format} нужен хотя бы один детерминированный критерий`);
    codes.add("CHECK_POLICY_VIOLATION");
  }
  if (policy.requiresExpertCriterion && !hasExpert) {
    issues.push("Открытое решение требует экспертного критерия");
    codes.add("EXPERT_RUBRIC_MISSING");
  }
  if (entry.format === "open_solution") {
    // Рубрика проверяется схемой params; отдельная проверка нужна на случай
    // будущих форматов с обязательной рубрикой.
    if (policy.requiresRubric) {
      // params уже провалидированы, пустая рубрика отклонена строгой схемой.
    }
  }
  if (!hasExpert && !hasHuman && autoSupportedCount === 0) {
    issues.push("У задания нет проверяемых критериев");
    codes.add("CHECK_POLICY_VIOLATION");
  }

  return { issues, codes: [...codes] };
}

function validateQuizCross(params: QuizParams, answerKey: QuizAnswerKey): string[] {
  const issues: string[] = [];
  const optionIds = new Set(params.options.map((option) => option.id));
  if (!unique(answerKey.correctOptionIds)) issues.push("Эталон квиза повторяет варианты");
  for (const id of answerKey.correctOptionIds) {
    if (!optionIds.has(id)) issues.push(`Эталон квиза ссылается на неизвестный вариант: ${id}`);
  }
  if (params.selectionMode === "single" && answerKey.correctOptionIds.length !== 1) {
    issues.push("Для одиночного выбора в эталоне ровно один вариант");
  }
  return issues;
}

function validateComparisonCross(params: ComparisonParams, answerKey: ComparisonAnswerKey): string[] {
  const issues: string[] = [];
  const optionIds = new Set(params.options.map((option) => option.id));
  if (!optionIds.has(answerKey.preferredOptionId)) {
    issues.push(`Эталон сравнения ссылается на неизвестный вариант: ${answerKey.preferredOptionId}`);
  }
  if (!unique(answerKey.acceptedOptionIds)) issues.push("Принимаемые варианты сравнения повторяются");
  for (const id of answerKey.acceptedOptionIds) {
    if (!optionIds.has(id)) issues.push(`Эталон сравнения ссылается на неизвестный вариант: ${id}`);
  }
  if (!answerKey.acceptedOptionIds.includes(answerKey.preferredOptionId)) {
    issues.push("Принимаемые варианты сравнения должны включать предпочтительный");
  }
  return issues;
}

function validateErrorFindingCross(params: ErrorFindingParams, answerKey: ErrorFindingAnswerKey): string[] {
  const issues: string[] = [];
  const itemIds = new Set(params.items.map((item) => item.id));
  const fixIds = new Set(params.fixes.map((fix) => fix.id));
  if (!unique(answerKey.correctErrorItemIds)) issues.push("Эталон поиска ошибки повторяет элементы");
  for (const id of answerKey.correctErrorItemIds) {
    if (!itemIds.has(id)) issues.push(`Эталон поиска ошибки ссылается на неизвестный элемент: ${id}`);
  }
  if (!params.allowMultipleErrors && answerKey.correctErrorItemIds.length !== 1) {
    issues.push("При одиночном выборе в эталоне ровно один ошибочный элемент");
  }
  if (!fixIds.has(answerKey.correctFixId)) {
    issues.push(`Эталон поиска ошибки ссылается на неизвестное исправление: ${answerKey.correctFixId}`);
  }
  return issues;
}

function isPermutation(order: string[], ids: string[]): boolean {
  if (order.length !== ids.length || !unique(order)) return false;
  const idSet = new Set(ids);
  return order.every((id) => idSet.has(id));
}

function validateSequenceCross(params: SequenceParams, answerKey: SequenceAnswerKey): string[] {
  const issues: string[] = [];
  const ids = params.items.map((item) => item.id);
  if (!isPermutation(answerKey.correctOrder, ids)) {
    issues.push("Эталон последовательности должен быть перестановкой всех шагов");
  }
  for (const [index, order] of (answerKey.acceptedOrders ?? []).entries()) {
    if (!isPermutation(order, ids)) {
      issues.push(`Допустимый порядок ${index + 1} не является перестановкой всех шагов`);
    }
  }
  return issues;
}

const openSolutionAnswerCheck = (_params: OpenSolutionParams, _answerKey: OpenSolutionAnswerKey): string[] => [];

function validateResponseCross(
  format: LearningComponentFormat,
  task: LearningTaskDefinition,
  payload: unknown,
): string[] {
  const issues: string[] = [];
  if (format === "quiz" && task.format === "quiz") {
    const parsed = quizResponseSchema.safeParse(payload);
    if (!parsed.success) return zodIssues(parsed.error);
    const options = new Set(task.params.options.map((option) => option.id));
    if (!unique(parsed.data.selectedOptionIds)) issues.push("Выбранные варианты повторяются");
    if (parsed.data.selectedOptionIds.some((id) => !options.has(id))) {
      issues.push("Выбран неизвестный вариант");
    }
    if (task.params.selectionMode === "single" && parsed.data.selectedOptionIds.length !== 1) {
      issues.push("Выбери один вариант");
    }
    if (task.params.selectionMode === "multiple" && parsed.data.selectedOptionIds.length === 0) {
      issues.push("Выбери хотя бы один вариант");
    }
    return issues;
  }
  if (format === "comparison" && task.format === "comparison") {
    const parsed = comparisonResponseSchema.safeParse(payload);
    if (!parsed.success) return zodIssues(parsed.error);
    if (
      !parsed.data.selectedOptionId ||
      !task.params.options.some((option) => option.id === parsed.data.selectedOptionId)
    ) {
      issues.push(parsed.data.selectedOptionId ? "Выбран неизвестный вариант" : "Выбери один вариант");
    }
    return issues;
  }
  if (format === "error_finding" && task.format === "error_finding") {
    const parsed = errorFindingResponseSchema.safeParse(payload);
    if (!parsed.success) return zodIssues(parsed.error);
    const items = new Set(task.params.items.map((item) => item.id));
    const fixes = new Set(task.params.fixes.map((fix) => fix.id));
    if (!unique(parsed.data.errorItemIds)) issues.push("Выбранные элементы повторяются");
    if (parsed.data.errorItemIds.some((id) => !items.has(id))) issues.push("Выбран неизвестный элемент");
    if (parsed.data.errorItemIds.length === 0) {
      issues.push("Отметь хотя бы один ошибочный элемент");
    } else if (!task.params.allowMultipleErrors && parsed.data.errorItemIds.length !== 1) {
      issues.push("Отметь один ошибочный элемент");
    }
    if (!parsed.data.fixId) issues.push("Выбери исправление");
    else if (!fixes.has(parsed.data.fixId)) issues.push("Выбрано неизвестное исправление");
    return issues;
  }
  if (format === "sequence" && task.format === "sequence") {
    const parsed = sequenceResponseSchema.safeParse(payload);
    if (!parsed.success) return zodIssues(parsed.error);
    const ids = task.params.items.map((item) => item.id);
    if (!isPermutation(parsed.data.orderedIds, ids)) {
      issues.push("Укажи все шаги ровно один раз");
    }
    return issues;
  }
  if (format === "open_solution" && task.format === "open_solution") {
    const parsed = openSolutionResponseSchema.safeParse(payload);
    if (!parsed.success) return zodIssues(parsed.error);
    const length = parsed.data.text.trim().length;
    if (length < task.params.minLength) {
      issues.push(`Напиши ответ: минимум ${task.params.minLength} символов`);
    }
    if (length > task.params.maxLength) {
      issues.push(`Сократи ответ: максимум ${task.params.maxLength} символов`);
    }
    return issues;
  }
  return ["Формат ответа не совпадает с заданием"];
}

export function validateLearningTask(
  raw: unknown,
  options: { registryVersion?: string } = {},
): TaskValidationResult {
  const issues: string[] = [];
  const codes = new Set<ComponentValidationCode>();
  const add = (code: ComponentValidationCode, ...issueList: string[]) => {
    codes.add(code);
    issues.push(...issueList);
  };

  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    add("TASK_INVALID", "Задание должно быть объектом");
    return { ok: false, task: null, issues, codes: [...codes] };
  }
  const candidate = raw as Record<string, unknown>;

  const rawRegistry = typeof candidate.registryVersion === "string" ? candidate.registryVersion : null;
  const requestedRegistry = options.registryVersion ?? rawRegistry ?? COMPONENT_REGISTRY_VERSION;
  if (!isKnownRegistryVersion(requestedRegistry)) {
    add("UNKNOWN_REGISTRY_VERSION", `Неизвестная версия реестра: ${requestedRegistry}`);
  }
  if (options.registryVersion && rawRegistry && options.registryVersion !== rawRegistry) {
    add("UNKNOWN_REGISTRY_VERSION", "Версия реестра задания не совпадает с запрошенной");
  }
  if (!rawRegistry) {
    add("TASK_INVALID", "В задании не указана версия реестра");
  }

  const entry = typeof candidate.componentId === "string" ? getComponentEntry(candidate.componentId) : null;
  if (!entry) {
    add("UNKNOWN_COMPONENT", `Неизвестный компонент: ${String(candidate.componentId)}`);
  } else {
    if (candidate.componentVersion !== entry.componentVersion) {
      add(
        "UNKNOWN_COMPONENT_VERSION",
        `Неизвестная версия компонента ${entry.componentId}: ${String(candidate.componentVersion)}`,
      );
    }
    if (candidate.format !== entry.format) {
      add("FORMAT_MISMATCH", "Формат задания не совпадает с зарегистрированным компонентом");
    }
    if (candidate.responseVersion !== entry.responseVersion) {
      add("UNKNOWN_RESPONSE_VERSION", `Неизвестная версия ответа в задании: ${String(candidate.responseVersion)}`);
    }
    const rawParams = candidate.params;
    const paramsVersion =
      rawParams && typeof rawParams === "object" && !Array.isArray(rawParams)
        ? (rawParams as Record<string, unknown>).paramsVersion
        : undefined;
    if (paramsVersion !== entry.paramsVersion) {
      add("UNKNOWN_PARAMS_VERSION", `Неизвестная версия параметров: ${String(paramsVersion)}`);
    }
    const rawAnswerKey = candidate.answerKey;
    const answerKeyVersion =
      rawAnswerKey && typeof rawAnswerKey === "object" && !Array.isArray(rawAnswerKey)
        ? (rawAnswerKey as Record<string, unknown>).answerKeyVersion
        : undefined;
    if (answerKeyVersion !== entry.answerKeyVersion) {
      add("UNKNOWN_ANSWER_KEY_VERSION", `Неизвестная версия эталона: ${String(answerKeyVersion)}`);
    }
  }

  if (codes.size > 0) {
    return { ok: false, task: null, issues, codes: [...codes] };
  }
  if (!entry) {
    return { ok: false, task: null, issues, codes: [...codes] };
  }

  const baseParsed = learningTaskBaseSchema.safeParse(candidate);
  if (!baseParsed.success) {
    for (const issue of zodIssues(baseParsed.error)) issues.push(issue);
    add("TASK_INVALID");
    return { ok: false, task: null, issues, codes: [...codes] };
  }
  const base = baseParsed.data;
  const common = {
    taskId: base.taskId,
    taskVersion: base.taskVersion,
    registryVersion: base.registryVersion,
    componentVersion: base.componentVersion,
    responseVersion: entry.responseVersion,
    context: base.context as LearningTaskContext,
    conditionPublic: base.conditionPublic,
    materials: base.materials,
    hints: base.hints,
    feedback: base.feedback,
    criteria: base.criteria,
    safety: base.safety,
    accessibility: base.accessibility,
  };

  let task: LearningTaskDefinition | null = null;
  if (entry.format === "quiz") {
    const params = quizParamsSchema.safeParse(base.params);
    const answerKey = quizAnswerKeySchema.safeParse(base.answerKey);
    if (!params.success) add("PARAMS_INVALID", ...zodIssues(params.error));
    if (!answerKey.success) add("ANSWER_KEY_INVALID", ...zodIssues(answerKey.error));
    if (params.success && answerKey.success) {
      const cross = validateQuizCross(params.data, answerKey.data);
      if (cross.length > 0) {
        for (const issue of cross) add("ANSWER_KEY_INVALID", issue);
      } else {
        task = {
          ...common,
          format: "quiz",
          componentId: "learning-quiz",
          params: params.data,
          answerKey: answerKey.data,
        };
      }
    }
  } else if (entry.format === "comparison") {
    const params = comparisonParamsSchema.safeParse(base.params);
    const answerKey = comparisonAnswerKeySchema.safeParse(base.answerKey);
    if (!params.success) add("PARAMS_INVALID", ...zodIssues(params.error));
    if (!answerKey.success) add("ANSWER_KEY_INVALID", ...zodIssues(answerKey.error));
    if (params.success && answerKey.success) {
      const cross = validateComparisonCross(params.data, answerKey.data);
      if (cross.length > 0) {
        for (const issue of cross) add("ANSWER_KEY_INVALID", issue);
      } else {
        task = {
          ...common,
          format: "comparison",
          componentId: "learning-comparison",
          params: params.data,
          answerKey: answerKey.data,
        };
      }
    }
  } else if (entry.format === "error_finding") {
    const params = errorFindingParamsSchema.safeParse(base.params);
    const answerKey = errorFindingAnswerKeySchema.safeParse(base.answerKey);
    if (!params.success) add("PARAMS_INVALID", ...zodIssues(params.error));
    if (!answerKey.success) add("ANSWER_KEY_INVALID", ...zodIssues(answerKey.error));
    if (params.success && answerKey.success) {
      const cross = validateErrorFindingCross(params.data, answerKey.data);
      if (cross.length > 0) {
        for (const issue of cross) add("ANSWER_KEY_INVALID", issue);
      } else {
        task = {
          ...common,
          format: "error_finding",
          componentId: "learning-error-finding",
          params: params.data,
          answerKey: answerKey.data,
        };
      }
    }
  } else if (entry.format === "sequence") {
    const params = sequenceParamsSchema.safeParse(base.params);
    const answerKey = sequenceAnswerKeySchema.safeParse(base.answerKey);
    if (!params.success) add("PARAMS_INVALID", ...zodIssues(params.error));
    if (!answerKey.success) add("ANSWER_KEY_INVALID", ...zodIssues(answerKey.error));
    if (params.success && answerKey.success) {
      const cross = validateSequenceCross(params.data, answerKey.data);
      if (cross.length > 0) {
        for (const issue of cross) add("ANSWER_KEY_INVALID", issue);
      } else {
        task = {
          ...common,
          format: "sequence",
          componentId: "learning-sequence",
          params: params.data,
          answerKey: answerKey.data,
        };
      }
    }
  } else {
    const params = openSolutionParamsSchema.safeParse(base.params);
    const answerKey = openSolutionAnswerKeySchema.safeParse(base.answerKey);
    if (!params.success) add("PARAMS_INVALID", ...zodIssues(params.error));
    if (!answerKey.success) add("ANSWER_KEY_INVALID", ...zodIssues(answerKey.error));
    if (params.success && answerKey.success) {
      const cross = openSolutionAnswerCheck(params.data, answerKey.data);
      if (cross.length > 0) {
        for (const issue of cross) add("ANSWER_KEY_INVALID", issue);
      } else {
        task = {
          ...common,
          format: "open_solution",
          componentId: "learning-open-solution",
          params: params.data,
          answerKey: answerKey.data,
        };
      }
    }
  }

  if (!task) {
    return { ok: false, task: null, issues, codes: [...codes] };
  }

  const criteriaPolicy = validateCriteriaPolicy(entry, task.criteria);
  if (criteriaPolicy.issues.length > 0) {
    for (const issue of criteriaPolicy.issues) issues.push(issue);
    for (const code of criteriaPolicy.codes) codes.add(code);
  }
  if (entry.format === "open_solution" && task.format === "open_solution" && task.params.rubric.length === 0) {
    add("EXPERT_RUBRIC_MISSING", "У открытого решения нет рубрики");
  }

  const markupIssues = detectUnsafeMarkup(task);
  if (markupIssues.length > 0) {
    for (const issue of markupIssues) add("UNSAFE_CONTENT", issue);
  }

  const { answerKey: _answerKey, ...publicPart } = task;
  const reserved = findReservedPublicKeys(publicPart);
  if (reserved.length > 0) {
    add("ANSWER_KEY_LEAK", `В публичных полях найдены служебные ключи: ${reserved.join(", ")}`);
  }
  const leakIssues = detectAnswerLeakInPublic({ publicValue: publicPart, answerKey: task.answerKey });
  if (leakIssues.length > 0) {
    for (const issue of leakIssues) add("ANSWER_KEY_LEAK", issue);
  }

  if (codes.size > 0) {
    return { ok: false, task: null, issues, codes: [...codes] };
  }
  return { ok: true, task, issues, codes: [] };
}

export function validateLearningResponse(params: {
  task: LearningTaskDefinition;
  raw: unknown;
}): ResponseValidationResult {
  const { task, raw } = params;
  const issues: string[] = [];
  const codes = new Set<ComponentValidationCode>();
  const add = (code: ComponentValidationCode, ...issueList: string[]) => {
    codes.add(code);
    issues.push(...issueList);
  };

  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    add("RESPONSE_INVALID", "Ответ должен быть объектом");
    return { ok: false, envelope: null, issues, codes: [...codes] };
  }
  const candidate = raw as Record<string, unknown>;
  if (candidate.taskId !== task.taskId) add("RESPONSE_TASK_MISMATCH", "Ответ относится к другому заданию");
  if (candidate.taskVersion !== task.taskVersion) {
    add("RESPONSE_VERSION_MISMATCH", "Версия задания в ответе не совпадает");
  }
  if (candidate.componentId !== task.componentId) {
    add("RESPONSE_COMPONENT_MISMATCH", "Компонент ответа не совпадает с заданием");
  }
  if (candidate.componentVersion !== task.componentVersion) {
    add("UNKNOWN_COMPONENT_VERSION", `Неизвестная версия компонента в ответе: ${String(candidate.componentVersion)}`);
  }
  if (candidate.paramsVersion !== task.params.paramsVersion) {
    add("UNKNOWN_PARAMS_VERSION", `Неизвестная версия параметров в ответе: ${String(candidate.paramsVersion)}`);
  }
  if (candidate.responseVersion !== task.responseVersion) {
    add("UNKNOWN_RESPONSE_VERSION", `Неизвестная версия ответа: ${String(candidate.responseVersion)}`);
  }
  if (candidate.format !== task.format) {
    add("FORMAT_MISMATCH", "Формат ответа не совпадает с заданием");
  }
  if (codes.size > 0) {
    return { ok: false, envelope: null, issues, codes: [...codes] };
  }

  const parsed = learningResponseEnvelopeSchema.safeParse(raw);
  if (!parsed.success) {
    for (const issue of zodIssues(parsed.error)) issues.push(issue);
    add("RESPONSE_INVALID");
    return { ok: false, envelope: null, issues, codes: [...codes] };
  }
  const envelope = parsed.data;

  const crossIssues = validateResponseCross(task.format, task, envelope.response);
  if (crossIssues.length > 0) {
    for (const issue of crossIssues) add("RESPONSE_INVALID", issue);
  }
  const markupIssues = detectUnsafeMarkup(envelope.response);
  if (markupIssues.length > 0) {
    for (const issue of markupIssues) add("UNSAFE_CONTENT", issue);
  }
  if (codes.size > 0) {
    return { ok: false, envelope: null, issues, codes: [...codes] };
  }

  // Схема payload уже проверена в validateResponseCross; приводим тип
  // через повторный parse того же формата.
  const typed = buildTypedEnvelope(task, envelope);
  if (!typed) {
    add("RESPONSE_INVALID", "Ответ не соответствует формату");
    return { ok: false, envelope: null, issues, codes: [...codes] };
  }
  return { ok: true, envelope: typed, issues: [], codes: [] };
}

function buildTypedEnvelope(
  task: LearningTaskDefinition,
  envelope: {
    taskId: string;
    taskVersion: number;
    componentId: string;
    componentVersion: number;
    paramsVersion: string;
    responseVersion: string;
    format: string;
    hintsUsed: number;
    response?: unknown;
  },
): TypedLearningResponseEnvelope | null {
  const base = {
    taskId: envelope.taskId,
    taskVersion: envelope.taskVersion,
    componentId: task.componentId,
    componentVersion: envelope.componentVersion,
    paramsVersion: envelope.paramsVersion,
    responseVersion: envelope.responseVersion,
    hintsUsed: envelope.hintsUsed,
  };
  if (task.format === "quiz") {
    const response = quizResponseSchema.safeParse(envelope.response);
    return response.success ? { ...base, format: "quiz", response: response.data } : null;
  }
  if (task.format === "comparison") {
    const response = comparisonResponseSchema.safeParse(envelope.response);
    return response.success ? { ...base, format: "comparison", response: response.data } : null;
  }
  if (task.format === "error_finding") {
    const response = errorFindingResponseSchema.safeParse(envelope.response);
    return response.success ? { ...base, format: "error_finding", response: response.data } : null;
  }
  if (task.format === "sequence") {
    const response = sequenceResponseSchema.safeParse(envelope.response);
    return response.success ? { ...base, format: "sequence", response: response.data } : null;
  }
  const response = openSolutionResponseSchema.safeParse(envelope.response);
  return response.success ? { ...base, format: "open_solution", response: response.data } : null;
}

export function validationCodeList(): readonly ComponentValidationCode[] {
  return COMPONENT_VALIDATION_CODES;
}
