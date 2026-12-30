/**
 * DS-10.1 · F3/F4. Сборка версий заданий всех пяти форматов и проверка ключей.
 * Каждый вариант имеет собственные данные, ключ, проверку и версию.
 */
import {
  ANSWER_KEY_VERSIONS,
  COMPONENT_REGISTRY_VERSION,
  COMPONENT_VERSIONS,
  FORMAT_COMPONENT_ID,
  PARAMS_VERSIONS,
  RESPONSE_VERSIONS,
} from "../learning-components/constants.ts";
import { evaluateAttempt, type TypedLearningResponseEnvelope } from "../learning-components/index.ts";
import { validateLearningTask } from "../learning-components/validation.ts";
import { preparePublicTask, toPublicLearningTask } from "../learning-components/public-view.ts";
import type { LearningTaskDefinition } from "../learning-components/types.ts";
import type { AssessmentCriterion, VariantRole } from "./types.ts";
import {
  CONTROL_PROGRAM_SPEC,
  type PositionDefinition,
  type ProgramSpec,
  type VariantData,
  type VariantFormat,
} from "./control-spec.ts";
import { planProgram, type ProgramPlan } from "./planner.ts";
import { buildLocalTopicSnapshot, type TopicSnapshot } from "./snapshot.ts";

export interface BuiltVariant {
  id: string;
  positionId: string;
  elementId: string;
  stage: string;
  role: "primary" | "reserve";
  variantRole: VariantRole;
  version: number;
  format: VariantFormat;
  task: LearningTaskDefinition;
  contentHash: string;
  criteria: AssessmentCriterion[];
  publicTask: ReturnType<typeof toPublicLearningTask>;
  sourceData: VariantData;
}

export interface BuiltPosition {
  id: string;
  elementId: string;
  elementKind: "knowledge" | "skill";
  stage: string;
  action: string;
  conditions: string;
  result: string;
  criteria: string[];
  primaryElement: { kind: "knowledge" | "skill"; id: string };
  variants: [BuiltVariant, BuiltVariant];
}

export interface BuiltProgram {
  spec: ProgramSpec;
  plan: ProgramPlan;
  version: string;
  language: "ru";
  competencyId: string;
  blockId: string;
  positions: BuiltPosition[];
  variants: BuiltVariant[];
  contextFacts: string[];
  contextLimits: string[];
}

function stableHash(value: string): string {
  let hash = 2166136261;
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(16).padStart(8, "0");
}

function baseDescription(format: VariantFormat): { action: string; checks: string } {
  switch (format) {
    case "quiz":
      return { action: "выбрать допустимый набор вариантов", checks: "сверка множества выбранных ID с ключом" };
    case "comparison":
      return { action: "сопоставить альтернативы по критериям", checks: "каждая допустимая альтернатива принимается по ключу" };
    case "error_finding":
      return { action: "найти место ошибки и выбрать исправление", checks: "отдельные критерии места и исправления" };
    case "sequence":
      return { action: "установить допустимый порядок шагов", checks: "проверка основного и дополнительных порядков" };
    case "open_solution":
      return { action: "самостоятельно описать решение", checks: "форма проверяется автоматически, содержание — по рубрике" };
  }
}

export function buildTaskFromVariant(params: {
  position: PositionDefinition;
  role: "primary" | "reserve";
  variantId: string;
  version: number;
  taskId: string;
  data: VariantData;
  spec: ProgramSpec;
}): { task: LearningTaskDefinition; criteria: AssessmentCriterion[]; hash: string } {
  const { data, position, role } = params;
  const format = data.format;
  const componentId = FORMAT_COMPONENT_ID[format];
  const context = {
    professionId: params.spec.professionId,
    professionLabel: params.spec.professionLabel,
    contextId: params.spec.contextId,
    roleContext: params.spec.roleContext,
  };
  const common = {
    taskId: params.taskId,
    taskVersion: params.version,
    registryVersion: COMPONENT_REGISTRY_VERSION,
    componentId,
    componentVersion: COMPONENT_VERSIONS[format],
    responseVersion: RESPONSE_VERSIONS[format],
    context,
    conditionPublic: `${position.conditions} Требуемое действие: ${position.action}.`,
    materials: [
      ...params.spec.contextFacts,
      `Ограничения случая: ${params.spec.contextLimits.join(" ")}`,
    ],
    hints: [
      "Сформулируй, какой результат действия нужно подтвердить.",
      "Проверь, какие данные условия известны, а какие нет.",
      "Отдели наблюдаемый факт от предположения о человеке.",
      "Сверь выбранное действие с ограничениями учебного случая.",
    ],
    feedback: "Сверь ответ с условием и критериями: существенно ли выбранное действие для результата.",
    safety: "Синтетический учебный случай без реальных данных и без исполняемого кода в ответе.",
    accessibility:
      "Доступное текстовое представление всех элементов задания; ответ можно дать без указания устройства.",
  };

  let criteria: AssessmentCriterion[] = [];
  let task: LearningTaskDefinition;

  if (data.format === "quiz") {
    criteria = [
      {
        code: "C1",
        statement: position.criteria[0] ?? "Выбран верный набор вариантов",
        checkModes: ["auto"],
        autoCheck: "selection_matches_key",
      },
    ];
    task = {
      ...common,
      format: "quiz",
      componentId: "learning-quiz",
      params: {
        paramsVersion: PARAMS_VERSIONS.quiz,
        question: data.question,
        selectionMode: data.selectionMode,
        options: data.options,
      },
      answerKey: {
        answerKeyVersion: ANSWER_KEY_VERSIONS.quiz,
        correctOptionIds: data.correctIds,
        rationale: data.rationale,
      },
      criteria,
    };
  } else if (data.format === "comparison") {
    criteria = [
      {
        code: "C1",
        statement: position.criteria[0] ?? "Выбран вариант, удовлетворяющий ограничениям",
        checkModes: ["auto"],
        autoCheck: "selection_matches_key",
      },
    ];
    task = {
      ...common,
      format: "comparison",
      componentId: "learning-comparison",
      params: {
        paramsVersion: PARAMS_VERSIONS.comparison,
        prompt: data.prompt,
        options: data.options,
        criteria: data.criteria,
      },
      answerKey: {
        answerKeyVersion: ANSWER_KEY_VERSIONS.comparison,
        preferredOptionId: data.preferredOptionId,
        acceptedOptionIds: data.acceptedOptionIds,
        rationale: data.rationale,
      },
      criteria,
    };
  } else if (data.format === "error_finding") {
    criteria = [
      {
        code: "C1",
        statement: position.criteria[0] ?? "Верно указано место ошибки",
        checkModes: ["auto"],
        autoCheck: "error_items_match",
      },
      {
        code: "C2",
        statement: position.criteria[1] ?? "Выбрано исправление, соответствующее данным",
        checkModes: ["auto"],
        autoCheck: "fix_matches",
      },
    ];
    task = {
      ...common,
      format: "error_finding",
      componentId: "learning-error-finding",
      params: {
        paramsVersion: PARAMS_VERSIONS.error_finding,
        prompt: data.prompt,
        artifactTitle: data.artifactTitle,
        items: data.items,
        // В учебной проверке допускаем выбор нескольких мест, чтобы различать
        // пропущенные и лишние фрагменты, а не отбрасывать ввод как неполный.
        allowMultipleErrors: true,
        fixes: data.fixes,
      },
      answerKey: {
        answerKeyVersion: ANSWER_KEY_VERSIONS.error_finding,
        correctErrorItemIds: data.correctErrorItemIds,
        correctFixId: data.correctFixId,
        rationale: data.rationale,
      },
      criteria,
    };
  } else if (data.format === "sequence") {
    criteria = [
      {
        code: "C1",
        statement: position.criteria[0] ?? "Порядок шагов соответствует зависимостям",
        checkModes: ["auto"],
        autoCheck: "order_matches_key",
      },
    ];
    task = {
      ...common,
      format: "sequence",
      componentId: "learning-sequence",
      params: {
        paramsVersion: PARAMS_VERSIONS.sequence,
        prompt: data.prompt,
        items: data.items,
      },
      answerKey: {
        answerKeyVersion: ANSWER_KEY_VERSIONS.sequence,
        correctOrder: data.correctOrder,
        ...(data.acceptedOrders && data.acceptedOrders.length > 0 ? { acceptedOrders: data.acceptedOrders } : {}),
        rationale: data.rationale,
      },
      criteria,
    };
  } else {
    criteria = [
      {
        code: "C0",
        statement: "Ответ соответствует заданному объёму",
        checkModes: ["auto", "expert"],
        autoCheck: "response_within_limits",
      },
      ...data.rubric.map((item, index) => ({
        code: `R${index + 1}`,
        statement: item.statement,
        checkModes: ["expert"] as Array<"auto" | "human" | "expert">,
      })),
    ];
    task = {
      ...common,
      format: "open_solution",
      componentId: "learning-open-solution",
      params: {
        paramsVersion: PARAMS_VERSIONS.open_solution,
        prompt: data.prompt,
        responseKind: data.responseKind,
        minLength: data.minLength,
        maxLength: data.maxLength,
        rubric: data.rubric,
      },
      answerKey: {
        answerKeyVersion: ANSWER_KEY_VERSIONS.open_solution,
        referenceSolution: data.referenceSolution,
        confidenceBoundaries: data.confidenceBoundaries,
        expertInstructions: data.expertInstructions,
      },
      criteria,
    };
  }

  const validated = validateLearningTask(task);
  if (!validated.ok || !validated.task) {
    throw new Error(
      `Вариант ${params.variantId} (${format}) не прошёл формальную проверку: ${validated.issues.join("; ")}`,
    );
  }
  const normalized = { ...validated.task } as LearningTaskDefinition;
  const assessmentCriteria: AssessmentCriterion[] = criteria.map((criterion) => ({
    code: criterion.code,
    statement: criterion.statement,
    checkModes: criterion.checkModes,
    ...(criterion.autoCheck ? { autoCheck: criterion.autoCheck } : {}),
    sourcePositionId: position.id,
    variantRole: role,
  }));
  const hash = stableHash(
    JSON.stringify({
      taskId: params.taskId,
      version: params.version,
      data,
      criteria,
    }),
  );
  return { task: normalized, criteria: assessmentCriteria, hash };
}

export function buildControlProgram(params: {
  spec?: ProgramSpec;
  snapshot: TopicSnapshot;
  registry?: any;
  review?: any;
  version?: string;
}): BuiltProgram {
  const spec = params.spec ?? CONTROL_PROGRAM_SPEC;
  return buildControlProgramWithValues({
    spec,
    snapshot: params.snapshot,
    registry: params.registry ?? { sources: [] },
    review: params.review ?? { decisions: [] },
    version: params.version ?? "1.0.0",
  });
}

export function buildControlProgramWithValues(params: {
  spec: ProgramSpec;
  snapshot: TopicSnapshot;
  registry: any;
  review: any;
  materialCandidatesByElement?: Record<string, any[]>;
  version?: string;
}): BuiltProgram {
  const plan = planProgram({
    spec: params.spec,
    snapshot: params.snapshot,
    registry: params.registry,
    review: params.review,
    materialCandidatesByElement: params.materialCandidatesByElement,
  });
  const positions: BuiltPosition[] = [];
  const variants: BuiltVariant[] = [];
  for (const position of plan.positions) {
    const element = params.spec.elements.find((item) => item.id === position.elementId)!;
    const variantList: BuiltVariant[] = [];
    for (const role of ["primary", "reserve"] as const) {
      const data = role === "primary" ? position.primary : position.reserve;
      const variantId = `${position.id}-${role}`;
      const taskId = position.taskIds[role];
      const built = buildTaskFromVariant({
        position,
        role,
        variantId,
        version: 1,
        taskId,
        data,
        spec: params.spec,
      });
      const variant: BuiltVariant = {
        id: variantId,
        positionId: position.id,
        elementId: position.elementId,
        stage: position.stage,
        role,
        variantRole: role,
        version: 1,
        format: data.format,
        task: built.task,
        contentHash: built.hash,
        criteria: built.criteria,
        publicTask: toPublicLearningTask(built.task),
        sourceData: data,
      };
      variantList.push(variant);
      variants.push(variant);
    }
    positions.push({
      id: position.id,
      elementId: position.elementId,
      elementKind: element.kind,
      stage: position.stage,
      action: position.action,
      conditions: position.conditions,
      result: position.result,
      criteria: position.criteria,
      primaryElement: position.primaryElement,
      variants: [variantList[0]!, variantList[1]!],
    });
  }
  return {
    spec: params.spec,
    plan,
    version: params.version ?? "1.0.0",
    language: params.spec.language,
    competencyId: params.spec.competencyId,
    blockId: params.spec.blockId,
    positions,
    variants,
    contextFacts: params.spec.contextFacts,
    contextLimits: params.spec.contextLimits,
  };
}

export async function buildControlProgramFromRepo(root: string): Promise<BuiltProgram> {
  const snapshot = await buildLocalTopicSnapshot(root);
  const raw = await import("node:fs/promises");
  const registry = JSON.parse(
    await raw.readFile(`${root}/src/methodology/v1/learning-sources/registry.json`, "utf8"),
  );
  const review = JSON.parse(await raw.readFile(`${root}/release/beta-1-source-review.json`, "utf8"));
  // Теория/материалы: факты магазина задаются условиями; реальные материалы
  // остаются кандидатами до подтверждения точного фрагмента и прав.
  return buildControlProgramWithValues({
    spec: CONTROL_PROGRAM_SPEC,
    snapshot,
    registry,
    review,
    version: "1.0.0",
  });
}

function responseEnvelope(task: LearningTaskDefinition, payload: unknown): TypedLearningResponseEnvelope {
  const base = {
    taskId: task.taskId,
    taskVersion: task.taskVersion,
    componentId: task.componentId,
    componentVersion: task.componentVersion,
    paramsVersion: task.params.paramsVersion,
    responseVersion: task.responseVersion,
    hintsUsed: 0,
  };
  if (task.format === "quiz") return { ...base, format: "quiz", response: payload as any };
  if (task.format === "comparison") return { ...base, format: "comparison", response: payload as any };
  if (task.format === "error_finding") return { ...base, format: "error_finding", response: payload as any };
  if (task.format === "sequence") return { ...base, format: "sequence", response: payload as any };
  return { ...base, format: "open_solution", response: payload as any };
}

function subsets<T>(items: T[]): T[][] {
  const result: T[][] = [];
  const total = 1 << items.length;
  for (let mask = 0; mask < total; mask += 1) {
    const subset: T[] = [];
    for (let index = 0; index < items.length; index += 1) {
      if (mask & (1 << index)) subset.push(items[index]!);
    }
    result.push(subset);
  }
  return result;
}

function permutations<T>(items: T[]): T[][] {
  if (items.length <= 1) return [items];
  const result: T[][] = [];
  for (let index = 0; index < items.length; index += 1) {
    const rest = [...items.slice(0, index), ...items.slice(index + 1)];
    for (const perm of permutations(rest)) result.push([items[index]!, ...perm]);
  }
  return result;
}

function sameSet(left: string[], right: string[]): boolean {
  return left.length === right.length && new Set(left).size === new Set(right).size && right.every((item) => left.includes(item));
}

function sameOrder(left: string[], right: string[]): boolean {
  return left.length === right.length && left.every((item, index) => item === right[index]);
}

export interface CaseResult {
  name: string;
  expected: string;
  actual: string;
  ok: boolean;
  criterionVerdicts?: Record<string, string>;
}

export interface VariantCheckReport {
  variantId: string;
  taskId: string;
  positionId: string;
  format: VariantFormat;
  role: VariantRole;
  ok: boolean;
  totalCases: number;
  passedCases: number;
  failedCases: Array<{ name: string; expected: string; actual: string }>;
  issues: string[];
  keyExhaustive: boolean;
}

export function checkVariantKey(params: {
  task: LearningTaskDefinition;
  variantId: string;
  positionId: string;
  role: VariantRole;
}): { cases: CaseResult[]; keyExhaustive: boolean; issues: string[]; format: VariantFormat; taskId: string } {
  const { task } = params;
  const cases: CaseResult[] = [];
  const issues: string[] = [];
  const validated = validateLearningTask(task);
  if (!validated.ok) {
    issues.push(`Задание не проходит формальную проверку: ${validated.issues.join("; ")}`);
  }
  const format = task.format;
  let keyExhaustive = true;
  if (task.format === "quiz") {
    const optionIds = task.params.options.map((item) => item.id);
    for (const subset of subsets(optionIds)) {
      const envelope = responseEnvelope(task, { selectedOptionIds: subset });
      const evaluation = evaluateAttempt({ task, rawResponse: envelope });
      const validCardinality =
        task.params.selectionMode === "single"
          ? subset.length === 1
          : subset.length >= 1;
      const expected = !validCardinality
        ? "invalid_response"
        : sameSet(subset, task.answerKey.correctOptionIds)
          ? "passed"
          : "failed";
      const actual = evaluation.status;
      cases.push({ name: `subset:${subset.join(",") || "empty"}`, expected, actual, ok: expected === actual });
    }
    const empty = evaluateAttempt({ task, rawResponse: responseEnvelope(task, { selectedOptionIds: [] }) });
    if (empty.status !== "invalid_response" && empty.status !== "failed") {
      keyExhaustive = false;
      issues.push("Пустой ввод квиза должен быть неверным или неполным, а не зачётом");
    }
    const unknown = evaluateAttempt({ task, rawResponse: responseEnvelope(task, { selectedOptionIds: ["unknown-option"] }) });
    if (unknown.status === "passed") {
      keyExhaustive = false;
      issues.push("Неизвестный ID не должен засчитываться");
    }
  } else if (task.format === "comparison") {
    for (const option of task.params.options) {
      const evaluation = evaluateAttempt({
        task,
        rawResponse: responseEnvelope(task, { selectedOptionId: option.id }),
      });
      const expected = task.answerKey.acceptedOptionIds.includes(option.id) ? "passed" : "failed";
      cases.push({
        name: `option:${option.id}`,
        expected,
        actual: evaluation.status,
        ok: expected === evaluation.status,
      });
      if (expected === "passed" && evaluation.status !== "passed") {
        keyExhaustive = false;
        issues.push(`Допустимая альтернатива ${option.id} не принята`);
      }
    }
    if (!task.answerKey.acceptedOptionIds.includes(task.answerKey.preferredOptionId)) {
      keyExhaustive = false;
      issues.push("Предпочтительный вариант не входит в допустимые");
    }
    for (const accepted of task.answerKey.acceptedOptionIds) {
      if (!task.params.options.some((item) => item.id === accepted)) {
        keyExhaustive = false;
        issues.push(`Ключ ссылается на несуществующий вариант ${accepted}`);
      }
    }
  } else if (task.format === "error_finding") {
    const itemIds = task.params.items.map((item) => item.id);
    for (const subset of subsets(itemIds)) {
      for (const fix of task.params.fixes) {
        const evaluation = evaluateAttempt({
          task,
          rawResponse: responseEnvelope(task, { errorItemIds: subset, fixId: fix.id }),
        });
        const itemsOk = sameSet(subset, task.answerKey.correctErrorItemIds);
        const fixOk = fix.id === task.answerKey.correctFixId;
        const expected =
          subset.length === 0
            ? "invalid_response"
            : itemsOk && fixOk
              ? "passed"
              : "failed";
        const verdicts = Object.fromEntries(evaluation.checks.map((check) => [check.code, check.verdict]));
        cases.push({
          name: `items:${subset.join(",") || "empty"}|fix:${fix.id}`,
          expected,
          actual: evaluation.status,
          ok:
            expected === evaluation.status &&
            (subset.length === 0 ||
              (verdicts.C1 === (itemsOk ? "pass" : "fail") && verdicts.C2 === (fixOk ? "pass" : "fail"))),
          criterionVerdicts: verdicts,
        });
      }
    }
  } else if (task.format === "sequence") {
    const itemIds = task.params.items.map((item) => item.id);
    const allowedOrders = [task.answerKey.correctOrder, ...(task.answerKey.acceptedOrders ?? [])];
    if (allowedOrders.length > 5) {
      keyExhaustive = false;
      issues.push("Допустимых порядков больше, чем поддерживает реестр");
    }
    for (const order of permutations(itemIds)) {
      const evaluation = evaluateAttempt({
        task,
        rawResponse: responseEnvelope(task, { orderedIds: order }),
      });
      const expected = allowedOrders.some((allowed) => sameOrder(allowed, order)) ? "passed" : "failed";
      cases.push({
        name: `order:${order.join(">")}`,
        expected,
        actual: evaluation.status,
        ok: expected === evaluation.status,
      });
    }
    // Нарушение соседних и отдалённых зависимостей основного порядка.
    for (const allowed of allowedOrders) {
      for (let left = 0; left < allowed.length; left += 1) {
        for (let right = left + 1; right < allowed.length; right += 1) {
          const swapped = [...allowed];
          [swapped[left], swapped[right]] = [swapped[right]!, swapped[left]!];
          if (!allowedOrders.some((alt) => sameOrder(alt, swapped))) {
            const evaluation = evaluateAttempt({
              task,
              rawResponse: responseEnvelope(task, { orderedIds: swapped }),
            });
            cases.push({
              name: `dependency-violation:${allowed[left]}<>${allowed[right]}`,
              expected: "failed",
              actual: evaluation.status,
              ok: evaluation.status === "failed",
            });
          }
        }
      }
    }
  } else {
    // open_solution: форма отдельно, содержание — по рубрике.
    const short = evaluateAttempt({
      task,
      rawResponse: responseEnvelope(task, { text: "коротко" }),
    });
    cases.push({
      name: "open:short",
      expected: "invalid_response",
      actual: short.status,
      ok: short.status === "invalid_response",
    });
    const validText = task.answerKey.referenceSolution;
    const valid = evaluateAttempt({
      task,
      rawResponse: responseEnvelope(task, { text: validText }),
    });
    cases.push({
      name: "open:valid-form",
      expected: "pending_expert",
      actual: valid.status,
      ok: valid.status === "pending_expert",
    });
    if (task.params.rubric.length < 1 || new Set(task.params.rubric.map((item) => item.code)).size !== task.params.rubric.length) {
      keyExhaustive = false;
      issues.push("Рубрика пуста или коды повторяются");
    }
  }
  return { cases, keyExhaustive, issues, format, taskId: task.taskId };
}

export function checkAllVariantKeys(program: BuiltProgram): {
  reports: VariantCheckReport[];
  ok: boolean;
  totalCases: number;
  failedCases: number;
  issues: string[];
} {
  const reports: VariantCheckReport[] = [];
  for (const variant of program.variants) {
    const check = checkVariantKey({
      task: variant.task,
      variantId: variant.id,
      positionId: variant.positionId,
      role: variant.variantRole,
    });
    const failed = check.cases.filter((item) => !item.ok);
    reports.push({
      variantId: variant.id,
      taskId: variant.task.taskId,
      positionId: variant.positionId,
      format: variant.format,
      role: variant.variantRole,
      ok: failed.length === 0 && check.keyExhaustive && check.issues.length === 0,
      totalCases: check.cases.length,
      passedCases: check.cases.length - failed.length,
      failedCases: failed.map((item) => ({ name: item.name, expected: item.expected, actual: item.actual })),
      issues: check.issues,
      keyExhaustive: check.keyExhaustive,
    });
  }
  const failedCases = reports.reduce((sum, report) => sum + report.failedCases.length, 0);
  const issues = reports.flatMap((report) => report.issues);
  return {
    reports,
    ok: reports.every((report) => report.ok),
    totalCases: reports.reduce((sum, report) => sum + report.totalCases, 0),
    failedCases,
    issues,
  };
}

export function buildPublicPackage(task: LearningTaskDefinition): ReturnType<typeof preparePublicTask> {
  return preparePublicTask(task);
}

export { baseDescription };
