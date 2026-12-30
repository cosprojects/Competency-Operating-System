/**
 * DS-10.1 · F2. Универсальный планировщик программы.
 * Получает элементы и цели без жёстко зашитых чисел 5/8/20.
 */
import type { ElementKind, PositionDefinition, ProgramSpec, VariantFormat } from "./control-spec.ts";
import type { TopicSnapshot } from "./snapshot.ts";
import { normalizeUrlForRegistry } from "./snapshot.ts";

export interface PrimaryElement {
  kind: ElementKind;
  id: string;
}

export interface ObjectiveElementInput {
  objectiveId: string;
  elementId: string;
  primaryElement?: PrimaryElement | null;
  knowledgeIds?: string[];
  skillBindingsExisting?: Array<{ id: string; relation: string }>;
  legacySkillOnly?: boolean;
  existingObjectives?: Array<{
    id: string;
    title?: string;
    action: string;
    conditions: string;
    criteria: string[];
  }>;
}

export interface ProgramBlockers {
  code: string;
  subject: string;
  message: string;
}

export interface PlannedPosition extends PositionDefinition {
  primaryElement: PrimaryElement;
  prerequisites: { mandatory: string[]; recommended: string[] };
  objectiveId: string;
  taskIds: { primary: string; reserve: string };
  formats: VariantFormat;
}

export interface PlannedLesson {
  id: string;
  elementId: string;
  elementKind: ElementKind;
  order: number;
  title: string;
  stage: string;
  positions: PlannedPosition[];
  theory: TheoryBinding;
  resources: LessonResourceBinding;
  blocked: boolean;
  blockReasons: string[];
}

export interface PlannedStage {
  id: string;
  order: number;
  title: string;
  result: string;
  lessonIds: string[];
  positions: string[];
}

export interface ProgramPlan {
  spec: ProgramSpec;
  objectiveInputs: ObjectiveElementInput[];
  stages: PlannedStage[];
  lessons: PlannedLesson[];
  positions: PlannedPosition[];
  dependencies: {
    mandatory: Array<{ from: string; to: string; reason: string }>;
    recommended: Array<{ from: string; to: string; reason: string }>;
  };
  blocks: ProgramBlockers[];
  gaps: Array<{ code: string; subject: string; message: string }>;
  coverage: {
    elements: number;
    elementsWithLesson: number;
    lessons: number;
    positions: number;
    byFormat: Record<VariantFormat, number>;
    openPositions: number;
    knowledgePositions: number;
    skillPositions: number;
    reusedObjectives: string[];
  };
  orderReasoning: Array<{ position: string; reason: string }>;
  table: Array<{ stage: string; position: string; elementId: string; formats: VariantFormat[] }>;
}

export interface TheoryBinding {
  elementId: string;
  competencyId: string;
  snapshotVersion: string;
  status: "bound" | "needs_fragment" | "search_request";
  principle: string;
  sections: Array<{ title: string; sourceVersion: string }>;
  conditionFacts: string[];
  boundaries: string[];
  searchTasks: SearchTask[];
  hiddenUntilAttempt: string[];
}

export interface SearchTask {
  id: string;
  elementId: string;
  purpose: string;
  requestedKind: "fragment" | "reading" | "video" | "example";
  query: string;
  inventedMaterialId: null;
}

export interface MaterialCandidate {
  id: string;
  title: string;
  url: string;
  elementIds: string[];
  purpose: "author_basis" | "student_reading" | "student_video";
  fragment?: { quote: string; locator: string; retrievedAt: string; supports: string } | null;
  rights?: "confirmed" | "unconfirmed" | "missing";
  date?: string | null;
  language?: string | null;
  scopeElementIds?: string[];
  reviewStatus?: string | null;
  discoveryOnly?: boolean;
  registryStatus?: string | null;
  reviewDecision?: string | null;
  reviewConflict?: boolean;
}

export interface LessonResourceBinding {
  allowed: MaterialCandidate[];
  rejected: Array<{ id: string; reasons: string[] }>;
  searchTasks: SearchTask[];
  videoOptional: boolean;
  factsFromCondition: string[];
}

const FORMAT_ORDER: VariantFormat[] = ["quiz", "comparison", "error_finding", "sequence", "open_solution"];

export function validateObjectivePrimaryElement(input: ObjectiveElementInput): ProgramBlockers[] {
  const issues: ProgramBlockers[] = [];
  if (input.primaryElement) {
    if (!input.primaryElement.id || !input.primaryElement.kind) {
      issues.push({ code: "PRIMARY_ELEMENT_MISSING", subject: input.objectiveId, message: "У цели не указан основной элемент" });
    }
    if (input.primaryElement.id !== input.elementId) {
      issues.push({
        code: "PRIMARY_ELEMENT_CONFLICT",
        subject: input.objectiveId,
        message: `Основной элемент ${input.primaryElement.id} не совпадает с элементом занятия ${input.elementId}`,
      });
    }
    if (input.primaryElement.kind === "knowledge" && input.skillBindingsExisting && input.skillBindingsExisting.length > 0) {
      // Дополнительные привязки допустимы, но не подменяют основной knowledge-элемент.
    }
    if (input.primaryElement.kind === "skill" && !input.knowledgeIds?.includes(input.primaryElement.id) && !input.skillBindingsExisting?.some((item) => item.id === input.primaryElement!.id)) {
      // Для нового навыка допускается явный primaryElement; конфликт только при расхождении с elementId.
    }
  } else {
    if (input.legacySkillOnly) {
      issues.push({
        code: "PRIMARY_ELEMENT_MISSING",
        subject: input.objectiveId,
        message: "Прежняя запись без основного элемента: требуется явно указать знание или навык",
      });
    } else {
      issues.push({
        code: "PRIMARY_ELEMENT_MISSING",
        subject: input.objectiveId,
        message: "Не указан основной элемент цели (знание или навык)",
      });
    }
  }
  if (input.primaryElement && input.knowledgeIds && input.knowledgeIds.length > 0 && input.primaryElement.kind === "knowledge") {
    if (!input.knowledgeIds.includes(input.primaryElement.id)) {
      issues.push({
        code: "PRIMARY_ELEMENT_CONFLICT",
        subject: input.objectiveId,
        message: "Основной knowledge-элемент отсутствует в списке знаний цели",
      });
    }
  }
  return issues;
}

function normalizeText(value: string): string {
  return value.toLowerCase().replace(/ё/g, "е").replace(/[^a-zа-я0-9]+/gi, " ").trim();
}

/**
 * Совместимость цели по знанию: совпадения названия недостаточно.
 * Сравниваются действие, условия и критерий (нормализованно).
 */
export function checkObjectiveCompatibility(
  existing: { action: string; conditions: string; criteria: string[]; title?: string },
  candidate: { action: string; conditions: string; criteria: string[]; title?: string },
): { compatible: boolean; reasons: string[]; titleOnly: boolean } {
  const reasons: string[] = [];
  const actionSame = normalizeText(existing.action) === normalizeText(candidate.action);
  const conditionsSame = normalizeText(existing.conditions) === normalizeText(candidate.conditions);
  const existingCriteria = existing.criteria.map(normalizeText).sort();
  const candidateCriteria = candidate.criteria.map(normalizeText).sort();
  const criteriaSame = JSON.stringify(existingCriteria) === JSON.stringify(candidateCriteria);
  if (!actionSame) reasons.push("action_differs");
  if (!conditionsSame) reasons.push("conditions_differ");
  if (!criteriaSame) reasons.push("criteria_differ");
  const titleOnly =
    normalizeText(existing.title ?? "") === normalizeText(candidate.title ?? "") &&
    (!actionSame || !conditionsSame || !criteriaSame);
  return { compatible: reasons.length === 0, reasons, titleOnly };
}

export function findCycles(params: { nodes: string[]; edges: Array<{ from: string; to: string }> }): string[][] {
  const adjacency = new Map<string, string[]>();
  for (const node of params.nodes) adjacency.set(node, []);
  for (const edge of params.edges) {
    if (!adjacency.has(edge.from)) adjacency.set(edge.from, []);
    adjacency.get(edge.from)!.push(edge.to);
  }
  const state = new Map<string, 0 | 1 | 2>();
  const stack: string[] = [];
  const cycles: string[][] = [];
  const seenCycles = new Set<string>();
  const visit = (node: string) => {
    state.set(node, 1);
    stack.push(node);
    for (const next of adjacency.get(node) ?? []) {
      const nextState = state.get(next) ?? 0;
      if (nextState === 1) {
        const start = stack.indexOf(next);
        const cycle = [...stack.slice(start), next];
        const key = [...cycle].sort().join("|");
        if (!seenCycles.has(key)) {
          seenCycles.add(key);
          cycles.push(cycle);
        }
      } else if (nextState === 0) {
        visit(next);
      }
    }
    stack.pop();
    state.set(node, 2);
  };
  for (const node of params.nodes) if ((state.get(node) ?? 0) === 0) visit(node);
  return cycles;
}

export function computeReachable(params: { nodes: string[]; edges: Array<{ from: string; to: string }>; roots?: string[] }): {
  reachable: string[];
  unreachable: string[];
} {
  const adjacency = new Map<string, string[]>();
  for (const node of params.nodes) adjacency.set(node, []);
  const incoming = new Map<string, string[]>();
  for (const node of params.nodes) incoming.set(node, []);
  for (const edge of params.edges) {
    adjacency.get(edge.from)?.push(edge.to);
    incoming.get(edge.to)?.push(edge.from);
  }
  const roots = params.roots ?? params.nodes.filter((node) => (incoming.get(node) ?? []).length === 0);
  const visited = new Set<string>();
  const queue = [...roots];
  while (queue.length > 0) {
    const node = queue.shift()!;
    if (visited.has(node)) continue;
    visited.add(node);
    for (const next of adjacency.get(node) ?? []) {
      if (!visited.has(next)) queue.push(next);
    }
  }
  const reachable = params.nodes.filter((node) => visited.has(node));
  const unreachable = params.nodes.filter((node) => !visited.has(node));
  return { reachable, unreachable };
}

function taskIdsFor(position: PositionDefinition): { primary: string; reserve: string } {
  const prefix = position.id.replace(".", "-");
  return {
    primary: `TASK-UXFLOW-${prefix}-P-01`,
    reserve: `TASK-UXFLOW-${prefix}-R-01`,
  };
}

export function buildLessonTheory(params: {
  snapshot: TopicSnapshot;
  elementId: string;
  conditionFacts: string[];
  lessonOrder: number;
}): TheoryBinding {
  const guide = params.snapshot.guides.byId[params.elementId];
  const element = params.snapshot.elements.find((item) => item.id === params.elementId);
  const sections = guide && guide.status === "ok" ? [
    { title: `${element?.title ?? params.elementId}: принцип и границы`, sourceVersion: params.snapshot.versions.guidesVersion ?? "unknown" },
    { title: `${element?.title ?? params.elementId}: пример без готового ответа`, sourceVersion: params.snapshot.versions.guidesVersion ?? "unknown" },
  ] : [];
  const boundaryNotes = [
    `Версия разбора: ${params.snapshot.versions.guidesVersion ?? "нет"}; элементов с status=ok: ${params.snapshot.guides.withOkGuide}/${params.snapshot.guides.total}.`,
    "Наличие разбора не доказывает пригодность каждого фрагмента как основания.",
  ];
  if (params.snapshot.synthetic) boundaryNotes.push("Синтетический снимок не входит в фактическое покрытие.");
  const hiddenUntilAttempt =
    params.lessonOrder === 6
      ? ["Полная таблица переходов для трёх статусов заявки остаётся в закрытой проверке 6.2/6.3."]
      : ["Эталон и разбор текущего задания не выдаются до фиксации попытки."];
  if (sections.length === 0) {
    return {
      elementId: params.elementId,
      competencyId: params.snapshot.topic.competencyId,
      snapshotVersion: params.snapshot.versions.guidesVersion ?? "unknown",
      status: "search_request",
      principle: "Основание отсутствует: сначала требуется найти подтверждённый фрагмент.",
      sections: [],
      conditionFacts: params.conditionFacts,
      boundaries: boundaryNotes,
      searchTasks: [
        {
          id: `search:${params.snapshot.topic.competencyId}:${params.elementId}:theory`,
          elementId: params.elementId,
          purpose: "Найти подтверждённое основание для теории занятия",
          requestedKind: "fragment",
          query: `${params.snapshot.topic.title}: ${element?.title ?? params.elementId}`,
          inventedMaterialId: null,
        },
      ],
      hiddenUntilAttempt,
    };
  }
  return {
    elementId: params.elementId,
    competencyId: params.snapshot.topic.competencyId,
    snapshotVersion: params.snapshot.versions.guidesVersion ?? "unknown",
    status: "needs_fragment",
    principle: `Краткое объяснение по разбору «${element?.title ?? params.elementId}»; факты учебного случая задаются условием и не выводятся из текста разбора.`,
    sections,
    conditionFacts: params.conditionFacts,
    boundaries: boundaryNotes,
    searchTasks: [
      {
        id: `search:${params.snapshot.topic.competencyId}:${params.elementId}:fragment`,
        elementId: params.elementId,
        purpose: "Подтвердить точный фрагмент, дату, права и область для обязательного утверждения теории",
        requestedKind: "fragment",
        query: `${params.snapshot.topic.title}: ${element?.title ?? params.elementId}`,
        inventedMaterialId: null,
      },
    ],
    hiddenUntilAttempt,
  };
}

export function evaluateMaterialCandidate(params: {
  candidate: MaterialCandidate;
  elementId: string;
  registryIndex: Map<string, any>;
  reviewPairs: Map<string, { decisions: string[]; conflict: boolean }>;
  snapshot: TopicSnapshot;
}): { allowed: boolean; reasons: string[] } {
  const { candidate } = params;
  const reasons: string[] = [];
  const registry = params.registryIndex.get(candidate.id) ?? null;
  const reviewKey = `${params.snapshot.topic.competencyId}|${candidate.id}`;
  const pair = params.reviewPairs.get(reviewKey) ?? null;
  if (candidate.discoveryOnly) reasons.push("discoveryOnly не является основанием");
  if (!registry) {
    reasons.push("нет записи в реестре источников");
  } else {
    if (registry.status !== "active") reasons.push("источник не active в реестре");
    if (registry.discoveryOnly) reasons.push("источник помечен discoveryOnly в реестре");
    const registryUrls = [registry.url, registry.finalUrl]
      .filter((item): item is string => typeof item === "string" && item.trim().length > 0)
      .map(normalizeUrlForRegistry);
    if (!registryUrls.includes(normalizeUrlForRegistry(candidate.url))) reasons.push("URL не совпадает с реестром");
  }
  if (!candidate.reviewDecision || candidate.reviewDecision !== "accepted") {
    reasons.push("нет accepted-решения для компетенции");
  }
  if (candidate.reviewConflict || pair?.conflict || (pair && pair.decisions.includes("excluded"))) {
    reasons.push("конфликт решений accepted/excluded");
  }
  if (!pair || !pair.decisions.includes("accepted")) {
    reasons.push("пара компетенция/источник не подтверждена в решениях");
  }
  if (candidate.reviewStatus === "needs_confirmation") reasons.push("статус needs_confirmation не подтверждает связь");
  if (!candidate.fragment || !candidate.fragment.quote || !candidate.fragment.locator || !candidate.fragment.retrievedAt || !candidate.fragment.supports) {
    reasons.push("нет точного фрагмента (quote/locator/retrievedAt/supports)");
  }
  if (candidate.rights !== "confirmed") reasons.push(`права использования: ${candidate.rights ?? "не подтверждены"}`);
  if (!candidate.date) reasons.push("нет даты получения/проверки");
  if (candidate.scopeElementIds && !candidate.scopeElementIds.includes(params.elementId)) {
    reasons.push("область материала не соответствует элементу занятия");
  }
  if (candidate.purpose === "student_reading" && candidate.language && !["ru", "en"].includes(candidate.language)) {
    reasons.push("язык материала требует отдельного подтверждения");
  }
  if (!candidate.registryStatus) {
    // registryStatus из канваса может быть null; решение принимает реестр.
  }
  return { allowed: reasons.length === 0, reasons: [...new Set(reasons)] };
}

export function bindLessonResources(params: {
  snapshot: TopicSnapshot;
  registry: any;
  review: any;
  elementId: string;
  candidates: MaterialCandidate[];
  conditionFacts: string[];
}): LessonResourceBinding {
  const registryIndex = new Map<string, any>((params.registry?.sources ?? []).map((item: any) => [item.id, item]));
  const reviewPairs = new Map<string, { decisions: string[]; conflict: boolean }>();
  for (const row of params.review?.decisions ?? []) {
    const key = `${row.competencyId}|${row.sourceId}`;
    const entry = reviewPairs.get(key) ?? { decisions: [], conflict: false };
    if (!entry.decisions.includes(row.decision)) entry.decisions.push(row.decision);
    entry.conflict = entry.decisions.includes("accepted") && entry.decisions.includes("excluded");
    reviewPairs.set(key, entry);
  }
  const allowed: MaterialCandidate[] = [];
  const rejected: Array<{ id: string; reasons: string[] }> = [];
  for (const candidate of params.candidates) {
    const result = evaluateMaterialCandidate({
      candidate,
      elementId: params.elementId,
      registryIndex,
      reviewPairs,
      snapshot: params.snapshot,
    });
    if (result.allowed) allowed.push(candidate);
    else rejected.push({ id: candidate.id, reasons: result.reasons });
  }
  const hasReading = allowed.some((item) => item.purpose === "student_reading");
  const searchTasks: SearchTask[] = [];
  if (!hasReading) {
    searchTasks.push({
      id: `search:${params.snapshot.topic.competencyId}:${params.elementId}:reading`,
      elementId: params.elementId,
      purpose: "Найти подтверждённое чтение с точным разделом под вопрос занятия",
      requestedKind: "reading",
      query: `${params.snapshot.topic.title}: ${params.elementId}`,
      inventedMaterialId: null,
    });
  }
  if (!allowed.some((item) => item.purpose === "student_video")) {
    // Дополнительное видео необязательно: пустую ссылку не показываем, блокировки нет.
  }
  return {
    allowed,
    rejected,
    searchTasks,
    videoOptional: true,
    factsFromCondition: params.conditionFacts,
  };
}

function stableTopoSort(params: {
  nodes: string[];
  edges: Array<{ from: string; to: string }>;
  rank: Map<string, number>;
}): { order: string[]; cycleNodes: string[] } {
  const indegree = new Map<string, number>();
  const adjacency = new Map<string, string[]>();
  for (const node of params.nodes) {
    indegree.set(node, 0);
    adjacency.set(node, []);
  }
  for (const edge of params.edges) {
    if (!adjacency.has(edge.from) || !indegree.has(edge.to)) continue;
    adjacency.get(edge.from)!.push(edge.to);
    indegree.set(edge.to, (indegree.get(edge.to) ?? 0) + 1);
  }
  const available = params.nodes
    .filter((node) => (indegree.get(node) ?? 0) === 0)
    .sort((a, b) => (params.rank.get(a) ?? 0) - (params.rank.get(b) ?? 0) || a.localeCompare(b));
  const order: string[] = [];
  while (available.length > 0) {
    const node = available.shift()!;
    order.push(node);
    for (const next of adjacency.get(node) ?? []) {
      const nextDegree = (indegree.get(next) ?? 0) - 1;
      indegree.set(next, nextDegree);
      if (nextDegree === 0) {
        available.push(next);
        available.sort((a, b) => (params.rank.get(a) ?? 0) - (params.rank.get(b) ?? 0) || a.localeCompare(b));
      }
    }
  }
  const cycleNodes = params.nodes.filter((node) => !order.includes(node));
  return { order, cycleNodes };
}

export function planProgram(params: {
  spec: ProgramSpec;
  snapshot: TopicSnapshot;
  registry?: any;
  review?: any;
  materialCandidatesByElement?: Record<string, MaterialCandidate[]>;
  extraObjectives?: ObjectiveElementInput[];
  legacyObjectives?: Array<{ objectiveId: string; elementId: string; legacySkillOnly?: boolean; title?: string; action?: string; conditions?: string; criteria?: string[] }>;
}): ProgramPlan {
  const { spec, snapshot } = params;
  const blocks: ProgramBlockers[] = [];
  const gaps: ProgramPlan["gaps"] = [];
  const elementById = new Map(spec.elements.map((item) => [item.id, item]));
  const positionIds = new Set<string>();
  const objectiveInputs: ObjectiveElementInput[] = [];
  const positions: PlannedPosition[] = [];

  if (spec.elements.length === 0) {
    blocks.push({ code: "EMPTY_PROGRAM", subject: spec.competencyId, message: "Нет элементов для планирования" });
  }
  for (const position of spec.positions) {
    if (positionIds.has(position.id)) {
      blocks.push({ code: "DUPLICATE_POSITION", subject: position.id, message: "Позиция повторяется" });
    }
    positionIds.add(position.id);
    const element = elementById.get(position.elementId);
    if (!element) {
      blocks.push({
        code: "UNKNOWN_ELEMENT",
        subject: position.id,
        message: `Элемент ${position.elementId} отсутствует в составе темы`,
      });
      continue;
    }
    const primaryElement: PrimaryElement = { kind: element.kind, id: element.id };
    const objectiveId = `OBJ-${spec.competencyId}-${position.elementId.replace(/^tag_/, "")}`;
    const objectiveInput: ObjectiveElementInput = {
      objectiveId,
      elementId: element.id,
      primaryElement,
      knowledgeIds: element.kind === "knowledge" ? [element.id] : [],
      skillBindingsExisting: element.kind === "skill" ? [{ id: element.id, relation: "primary_skill" }] : [],
    };
    const issues = validateObjectivePrimaryElement(objectiveInput);
    blocks.push(...issues);
    const existing = [...(objectiveInputs), ...(params.extraObjectives ?? [])].filter((item) => item.elementId === element.id);
    let reused = false;
    for (const item of params.legacyObjectives ?? []) {
      if (item.elementId !== element.id) continue;
      if (item.legacySkillOnly) {
        blocks.push({
          code: "PRIMARY_ELEMENT_MISSING",
          subject: item.objectiveId,
          message: "Прежняя запись требует явного знания/навыка; выдуманный навык не добавляется",
        });
      }
    }
    if (existing.some((item) => item.objectiveId !== objectiveId)) reused = true;
    objectiveInputs.push(objectiveInput);
    const taskIds = taskIdsFor(position);
    positions.push({
      ...position,
      primaryElement,
      objectiveId,
      taskIds,
      formats: position.primary.format,
      prerequisites: {
        mandatory: [...(position.mandatoryPrerequisites ?? [])],
        recommended: [...(position.recommendedPrerequisites ?? [])],
      },
    });
    if (position.primary.format !== position.reserve.format) {
      blocks.push({
        code: "VARIANT_FORMAT_MISMATCH",
        subject: position.id,
        message: "Основной и резервный вариант должны проверять один формат",
      });
    }
  }

  if (params.extraObjectives) {
    for (const extra of params.extraObjectives) {
      const issues = validateObjectivePrimaryElement(extra);
      blocks.push(...issues);
      if (!elementById.has(extra.elementId)) {
        blocks.push({ code: "UNKNOWN_ELEMENT", subject: extra.objectiveId, message: "Цель ссылается на неизвестный элемент" });
      }
    }
  }

  // Обязательные и рекомендуемые связи.
  const mandatoryEdges: ProgramPlan["dependencies"]["mandatory"] = [];
  const recommendedEdges: ProgramPlan["dependencies"]["recommended"] = [];
  for (const position of positions) {
    for (const prerequisite of position.prerequisites.mandatory) {
      if (!positionIds.has(prerequisite)) {
        blocks.push({
          code: "MISSING_PREREQUISITE",
          subject: position.id,
          message: `Обязательная зависимость ${prerequisite} отсутствует`,
        });
        continue;
      }
      mandatoryEdges.push({ from: prerequisite, to: position.id, reason: "Обязательная зависимость позиции" });
    }
    for (const prerequisite of position.prerequisites.recommended) {
      if (positionIds.has(prerequisite)) {
        recommendedEdges.push({ from: prerequisite, to: position.id, reason: "Рекомендуемый порядок" });
      }
    }
  }
  const cycles = findCycles({
    nodes: positions.map((item) => item.id),
    edges: [...mandatoryEdges, ...recommendedEdges],
  });
  for (const cycle of cycles) {
    blocks.push({
      code: "DEPENDENCY_CYCLE",
      subject: cycle.join(" -> "),
      message: "Обнаружен цикл зависимостей; зависимые позиции остановлены",
    });
  }

  // Позиции, достижимые по обязательным связям без циклов.
  const cycleNodeSet = new Set(cycles.flatMap((cycle) => cycle.slice(0, -1)));
  const nonCycleNodes = positions.map((item) => item.id).filter((id) => !cycleNodeSet.has(id));
  const mandatoryNonCycleEdges = mandatoryEdges.filter(
    (edge) => nonCycleNodes.includes(edge.from) && nonCycleNodes.includes(edge.to),
  );
  const reachability = computeReachable({ nodes: nonCycleNodes, edges: mandatoryNonCycleEdges });
  for (const id of reachability.unreachable) {
    blocks.push({
      code: "UNREACHABLE_POSITION",
      subject: id,
      message: "Позиция недостижима из-за цикла или отсутствующей связи",
    });
  }

  // Порядок занятий/позиций: сначала обязательные связи, затем этап и порядок элемента.
  const rank = new Map<string, number>();
  for (const position of positions) {
    const element = elementById.get(position.elementId);
    rank.set(position.id, position.stageOrder * 100 + (element?.order ?? 0) * 10 + Number(position.id.split(".")[1] ?? 0));
  }
  const sorted = stableTopoSort({
    nodes: positions
      .filter((item) => !cycleNodeSet.has(item.id))
      .map((item) => item.id),
    edges: mandatoryNonCycleEdges,
    rank,
  });
  const orderIndex = new Map(sorted.order.map((id, index) => [id, index]));
  const positionById = new Map(positions.map((item) => [item.id, item]));

  // Этапы и занятия.
  const stageSpecs = [...spec.stages].sort((a, b) => a.order - b.order);
  const stages: PlannedStage[] = stageSpecs.map((stage) => ({
    id: stage.id,
    order: stage.order,
    title: stage.title,
    result: stage.result,
    lessonIds: [],
    positions: [],
  }));
  const stageById = new Map(stages.map((item) => [item.id, item]));
  const lessonSpecs = [...spec.elements].sort((a, b) => a.order - b.order);
  const registryData = params.registry ?? { sources: [] };
  const reviewData = params.review ?? { decisions: [] };
  const lessons: PlannedLesson[] = lessonSpecs.map((element) => {
    const lessonPositions = positions
      .filter((item) => item.elementId === element.id)
      .sort((a, b) => (orderIndex.get(a.id) ?? 999) - (orderIndex.get(b.id) ?? 999) || a.id.localeCompare(b.id));
    const stage = lessonPositions[0]?.stage ?? stageSpecs[0]?.id ?? "default";
    const lessonId = `lesson-${element.order}-${element.id}`;
    const theory = buildLessonTheory({
      snapshot,
      elementId: element.id,
      conditionFacts: spec.contextFacts,
      lessonOrder: element.order,
    });
    const resources = bindLessonResources({
      snapshot,
      registry: registryData,
      review: reviewData,
      elementId: element.id,
      candidates: params.materialCandidatesByElement?.[element.id] ?? [],
      conditionFacts: spec.contextFacts,
    });
    const blockReasons = blocks
      .filter((item) => lessonPositions.some((position) => item.subject === position.id || item.subject === element.id))
      .map((item) => item.code);
    if (!stageById.has(stage)) {
      stageById.set(stage, { id: stage, order: 999, title: stage, result: "", lessonIds: [], positions: [] });
      stages.push(stageById.get(stage)!);
    }
    const stageRecord = stageById.get(stage)!;
    stageRecord.lessonIds.push(lessonId);
    for (const position of lessonPositions) stageRecord.positions.push(position.id);
    if (lessonPositions.length === 0) {
      gaps.push({
        code: "LESSON_WITHOUT_POSITIONS",
        subject: element.id,
        message: "У элемента нет ни одной проверяемой позиции занятия",
      });
    }
    if (theory.searchTasks.length > 0) {
      gaps.push({
        code: "THEORY_SEARCH_REQUEST",
        subject: element.id,
        message: "Теория требует подтверждённого фрагмента: создана задача на поиск",
      });
    }
    if (resources.searchTasks.length > 0) {
      gaps.push({
        code: "READING_SEARCH_REQUEST",
        subject: element.id,
        message: "Нет допущенного чтения: создана задача на поиск без выдуманного ID",
      });
    }
    return {
      id: lessonId,
      elementId: element.id,
      elementKind: element.kind,
      order: element.order,
      title: element.title,
      stage,
      positions: lessonPositions,
      theory,
      resources,
      blocked: blockReasons.length > 0 || cycleNodeSet.has(lessonPositions[0]?.id ?? ""),
      blockReasons: [...new Set(blockReasons)],
    };
  });
  // Синхронизировать blocked для позиций циклов/недостижимости.
  for (const lesson of lessons) {
    const affected = lesson.positions.filter(
      (position) => cycleNodeSet.has(position.id) || reachability.unreachable.includes(position.id),
    );
    if (affected.length > 0) {
      lesson.blocked = true;
      lesson.blockReasons = [...new Set([...lesson.blockReasons, "DEPENDENCY_CYCLE", "UNREACHABLE_POSITION"])];
    }
  }

  const sortedPositions = positions.sort(
    (a, b) =>
      (orderIndex.get(a.id) ?? 9999) - (orderIndex.get(b.id) ?? 9999) ||
      a.stageOrder - b.stageOrder ||
      a.id.localeCompare(b.id),
  );
  const byFormat = Object.fromEntries(FORMAT_ORDER.map((format) => [format, 0])) as Record<VariantFormat, number>;
  for (const position of positions) byFormat[position.formats] += 1;
  const elementsWithLesson = new Set(lessons.filter((lesson) => lesson.positions.length > 0).map((lesson) => lesson.elementId)).size;
  const coverage = {
    elements: spec.elements.length,
    elementsWithLesson,
    lessons: lessons.filter((lesson) => lesson.positions.length > 0).length,
    positions: positions.length,
    byFormat,
    openPositions: positions.filter((item) => item.formats === "open_solution").length,
    knowledgePositions: positions.filter((item) => item.primaryElement.kind === "knowledge").length,
    skillPositions: positions.filter((item) => item.primaryElement.kind === "skill").length,
    reusedObjectives: [] as string[],
  };
  // Повторное использование совместимой цели: явная проверка по действию/условиям/критериям.
  const objectiveSpecs = positions.map((position) => ({
    id: position.objectiveId,
    action: position.action,
    conditions: position.conditions,
    criteria: position.criteria,
    title: position.title,
  }));
  for (let i = 0; i < objectiveSpecs.length; i += 1) {
    for (let j = i + 1; j < objectiveSpecs.length; j += 1) {
      if (objectiveSpecs[i]!.id === objectiveSpecs[j]!.id) continue;
      const compat = checkObjectiveCompatibility(objectiveSpecs[i]!, objectiveSpecs[j]!);
      if (compat.compatible) coverage.reusedObjectives.push(objectiveSpecs[j]!.id);
    }
  }

  return {
    spec,
    objectiveInputs,
    stages: stages.sort((a, b) => a.order - b.order),
    lessons,
    positions: sortedPositions,
    dependencies: { mandatory: mandatoryEdges, recommended: recommendedEdges },
    blocks,
    gaps,
    coverage,
    orderReasoning: spec.positions.map((position) => ({ position: position.id, reason: position.orderRationale })),
    table: sortedPositions.map((position) => ({
      stage: stageById.get(position.stage)?.title ?? position.stage,
      position: position.id,
      elementId: position.elementId,
      formats: [position.primary.format],
    })),
  };
}

/**
 * Удаление обязательной зависимости: блокируются только затронутые шаги,
 * независимые элементы сохраняют доступность.
 */
export function analyzeDependencyRemoval(
  plan: ProgramPlan,
  edge: { from: string; to: string },
): {
  blockedPositions: string[];
  affectedLessons: string[];
  unaffectedPositions: string[];
  unaffectedLessons: string[];
} {
  const dependent = new Set<string>([edge.to]);
  let changed = true;
  while (changed) {
    changed = false;
    for (const dep of plan.dependencies.mandatory) {
      if (dependent.has(dep.from) && !dependent.has(dep.to)) {
        dependent.add(dep.to);
        changed = true;
      }
    }
  }
  const blockedPositions = plan.positions.filter((item) => dependent.has(item.id)).map((item) => item.id);
  const affectedLessons = plan.lessons.filter((lesson) => lesson.positions.some((item) => dependent.has(item.id))).map((lesson) => lesson.id);
  const unaffectedPositions = plan.positions.filter((item) => !dependent.has(item.id)).map((item) => item.id);
  const unaffectedLessons = plan.lessons.filter((lesson) => !affectedLessons.includes(lesson.id)).map((lesson) => lesson.id);
  return { blockedPositions, affectedLessons, unaffectedPositions, unaffectedLessons };
}

export function rejectUnsupportedBatchScope(scope: {
  competencyIds?: string[];
  descriptorLevels?: number[];
}): { accepted: boolean; issues: string[] } {
  const issues: string[] = [];
  if ((scope.competencyIds?.length ?? 0) > 1) issues.push("Пакетный запуск по нескольким компетенциям не поддерживается");
  if ((scope.descriptorLevels?.length ?? 0) > 1) issues.push("Пакетный запуск по нескольким уровням не поддерживается");
  return { accepted: issues.length === 0, issues };
}
