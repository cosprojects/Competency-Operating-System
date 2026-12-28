import type { ContentProfession } from "./content-types";

/**
 * Чистые данные первого знакомства: доступные направления, стартовая роль
 * и мини-схема профессии. Модуль не читает JSON и не зависит от Next.js,
 * поэтому его можно проверить обычными node-тестами и переиспользовать
 * для любой профессии, а не только для UX/UI.
 */

export type PreviewGraphKind = "fork" | "chain" | "pair" | "list" | "empty";

export interface PreviewGraphNode {
  id: string;
  title: string;
}

export interface PreviewGraphEdge {
  from: string;
  to: string;
}

export interface PreviewGraph {
  kind: PreviewGraphKind;
  nodes: PreviewGraphNode[];
  edges: PreviewGraphEdge[];
  /** Подпись над фрагментом: схема или честный fallback без стрелок. */
  label: string;
  /** Текстовое описание для скринридера: дублирует смысл линий словами. */
  accessibleLabel: string;
}

export interface OnboardingProfessionPreview {
  slug: string;
  title: string;
  description: string;
  graph: PreviewGraph;
}

export interface OnboardingAvailabilityGroup {
  title: string;
  /** Если сфера входит в направление, подпись строится по названию направления. */
  direction?: string;
  professions: ReadonlyArray<unknown>;
}

export interface OnboardingAvailability {
  directions: string[];
  professionCount: number;
  label: string;
  /** Короткая подпись для узких экранов: помещается в одну строку. */
  compactLabel: string;
}

function pluralProfessions(count: number): string {
  const mod10 = count % 10;
  const mod100 = count % 100;
  if (mod10 === 1 && mod100 !== 11) return "профессия";
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return "профессии";
  return "профессий";
}

function availableLabel(directions: string[], professionCount: number): string {
  if (professionCount === 0) return "Профессии пока не добавлены";
  const professions = `${professionCount} ${pluralProfessions(professionCount)}`;
  if (directions.length === 0) return `Доступно ${professions}`;
  if (directions.length === 1) {
    return `Пока доступно только направление «${directions[0]}» · ${professions}`;
  }
  return `Доступны направления ${directions.map((title) => `«${title}»`).join(", ")} · ${professions}`;
}

function compactAvailableLabel(directions: string[], professionCount: number): string {
  if (professionCount === 0) return "Профессии пока не добавлены";
  const professions = `${professionCount} ${pluralProfessions(professionCount)}`;
  if (directions.length === 1) {
    return `Пока только ${directions[0]?.toLocaleLowerCase("ru") ?? "одно направление"} · ${professions}`;
  }
  return availableLabel(directions, professionCount);
}

/** Единая подпись для приветствия и выбора профессии из актуального контента. */
export function buildOnboardingAvailability(
  groups: ReadonlyArray<OnboardingAvailabilityGroup>,
): OnboardingAvailability {
  const directions: string[] = [];
  let professionCount = 0;
  for (const group of groups) {
    if (group.professions.length === 0) continue;
    const title = (group.direction ?? group.title).trim();
    if (title && !directions.includes(title)) directions.push(title);
    professionCount += group.professions.length;
  }
  return {
    directions,
    professionCount,
    label: availableLabel(directions, professionCount),
    compactLabel: compactAvailableLabel(directions, professionCount),
  };
}

/**
 * Стартовая роль для предпросмотра. Query важнее текущего фокуса: так возврат
 * из полной схемы сохраняет открытую роль, а переход из приветствия снова
 * открывает пилотный UX/UI (или первую актуальную профессию, если её нет).
 */
export function selectInitialProfessionSlug(
  professions: ReadonlyArray<{ slug: string }>,
  requested?: string | null,
  currentFocusSlug?: string | null,
): string | null {
  const slugs = professions.map((profession) => profession.slug);
  if (typeof requested === "string" && slugs.includes(requested)) return requested;
  if (typeof currentFocusSlug === "string" && slugs.includes(currentFocusSlug)) {
    return currentFocusSlug;
  }
  if (slugs.includes("uxui")) return "uxui";
  return slugs[0] ?? null;
}

/**
 * Порядок списка берём из уже существующего продуктового порядка матрицы,
 * а не из алфавита файла. Неизвестные профессии остаются в конце в исходном
 * порядке, чтобы новая роль не потерялась.
 */
export function orderProfessionsForOnboarding<T extends { slug: string }>(
  professions: ReadonlyArray<T>,
  order: ReadonlyArray<string>,
): T[] {
  const rank = new Map(order.map((slug, index) => [slug, index]));
  return professions
    .map((profession, index) => ({
      profession,
      index,
      rank: rank.get(profession.slug) ?? Number.POSITIVE_INFINITY,
    }))
    .sort((left, right) => left.rank - right.rank || left.index - right.index)
    .map((item) => item.profession);
}

interface OrderedCompetency {
  id: string;
  title: string;
  prerequisites: string[];
}

function orderedCompetencies(
  profession: Pick<ContentProfession, "sections">,
): OrderedCompetency[] {
  return profession.sections.flatMap((section) =>
    section.competencies.map((competency) => ({
      id: competency.id,
      title: competency.title,
      prerequisites: competency.prerequisites,
    })),
  );
}

function linkedEdges(nodes: OrderedCompetency[]): PreviewGraphEdge[] {
  const byId = new Map(nodes.map((node) => [node.id, node]));
  const edges: PreviewGraphEdge[] = [];
  const seen = new Set<string>();
  for (const node of nodes) {
    for (const prerequisite of node.prerequisites) {
      if (!byId.has(prerequisite) || prerequisite === node.id) continue;
      const key = `${prerequisite}→${node.id}`;
      if (seen.has(key)) continue;
      seen.add(key);
      edges.push({ from: prerequisite, to: node.id });
    }
  }
  return edges;
}

function graphNodes(nodes: OrderedCompetency[], ids: string[]): PreviewGraphNode[] {
  const byId = new Map(nodes.map((node) => [node.id, node]));
  return ids.flatMap((id) => {
    const node = byId.get(id);
    return node ? [{ id: node.id, title: node.title }] : [];
  });
}

function describeEdges(kind: PreviewGraphKind, nodes: PreviewGraphNode[], edges: PreviewGraphEdge[]): string {
  if (kind === "empty") return "В профессии пока не добавлены компетенции.";
  if (kind === "list") {
    return `Компетенции профессии: ${nodes.map((node) => `«${node.title}»`).join(", ")}.`;
  }
  const titleById = new Map(nodes.map((node) => [node.id, node.title]));
  const parts = edges.map(
    (edge) => `«${titleById.get(edge.from) ?? edge.from}» → «${titleById.get(edge.to) ?? edge.to}»`,
  );
  return `Фрагмент схемы профессии: ${parts.join("; ")}.`;
}

function makeGraph(
  kind: PreviewGraphKind,
  nodes: OrderedCompetency[],
  nodeIds: string[],
  edges: PreviewGraphEdge[],
): PreviewGraph {
  const graphNodeList = graphNodes(nodes, nodeIds);
  return {
    kind,
    nodes: graphNodeList,
    edges,
    label: kind === "fork" || kind === "chain" || kind === "pair"
      ? "Фрагмент схемы профессии"
      : "Компетенции профессии",
    accessibleLabel: describeEdges(kind, graphNodeList, edges),
  };
}

/**
 * Короткий фрагмент графа профессии.
 *
 * Берём только связи `prerequisites` из опубликованного пакета:
 * 1. развилку «одна тема → два следующих шага», если она есть;
 * 2. иначе цепочку из трёх связанных компетенций;
 * 3. иначе одну подтверждённую пару;
 * 4. если связей нет — до трёх реальных компетенций без линий.
 */
export function buildProfessionPreview(
  profession: Pick<ContentProfession, "slug" | "title" | "description" | "sections">,
): OnboardingProfessionPreview {
  const nodes = orderedCompetencies(profession);
  const edges = linkedEdges(nodes);
  const byId = new Map(nodes.map((node) => [node.id, node]));
  const children = new Map<string, string[]>();
  for (const edge of edges) {
    const current = children.get(edge.from) ?? [];
    current.push(edge.to);
    children.set(edge.from, current);
  }

  for (const root of nodes) {
    const childIds = (children.get(root.id) ?? []).slice(0, 2);
    if (childIds.length < 2) continue;
    const forkEdges = childIds.map((childId) => ({ from: root.id, to: childId }));
    return {
      slug: profession.slug,
      title: profession.title,
      description: profession.description,
      graph: makeGraph("fork", nodes, [root.id, ...childIds], forkEdges),
    };
  }

  for (const first of nodes) {
    for (const secondId of children.get(first.id) ?? []) {
      const thirdId = (children.get(secondId) ?? []).find((id) => id !== first.id);
      if (!thirdId) continue;
      return {
        slug: profession.slug,
        title: profession.title,
        description: profession.description,
        graph: makeGraph(
          "chain",
          nodes,
          [first.id, secondId, thirdId],
          [
            { from: first.id, to: secondId },
            { from: secondId, to: thirdId },
          ],
        ),
      };
    }
  }

  const firstEdge = edges[0];
  if (firstEdge) {
    return {
      slug: profession.slug,
      title: profession.title,
      description: profession.description,
      graph: makeGraph("pair", nodes, [firstEdge.from, firstEdge.to], [firstEdge]),
    };
  }

  if (nodes.length > 0) {
    return {
      slug: profession.slug,
      title: profession.title,
      description: profession.description,
      graph: makeGraph("list", nodes, nodes.slice(0, 3).map((node) => node.id), []),
    };
  }

  return {
    slug: profession.slug,
    title: profession.title,
    description: profession.description,
    graph: makeGraph("empty", [], [], []),
  };
}
