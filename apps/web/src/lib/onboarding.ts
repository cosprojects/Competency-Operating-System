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
  /** Каноническое описание профессии: поиск и каталог работают с ним. */
  description: string;
  /** Короткий текст для предпросмотра первого выбора: 1–2 фразы о работе. */
  previewDescription: string;
  graph: PreviewGraph;
}

/**
 * Короткие описания для первого выбора. Составлены по каноническим описаниям
 * профессий из контента и не заменяют их: карточка, схема и поиск по полному
 * описанию остаются на исходных данных.
 */
const PREVIEW_SUMMARIES: Readonly<Record<string, string>> = {
  "3ddesigner":
    "Моделирует и скульптит объекты, настраивает материалы, свет и рендер. Собирает и анимирует сцены под задачи продакшна.",
  aidesigner:
    "Проектирует продукты с опорой на генеративные модели и AI-агентов. Ведёт исследование, сценарии, интерфейсы и прототипы.",
  appdesign:
    "Проектирует мобильные интерфейсы по исследованиям и гайдлайнам платформ. Доводит решения до дизайн-системы и разработки.",
  artdir:
    "Определяет визуальный язык продукта и бренда. Направляет команду и контролирует качество визуальных решений.",
  game:
    "Проектирует игровые системы, правила и сценарии. Проверяет гипотезы на прототипах и плейтестах, доводит механику до реализации.",
  graphic:
    "Формирует визуальный язык бренда: цвет, типографику, композицию и айдентику. Готовит макеты к производству и разработке.",
  interior:
    "Проектирует интерьер: зонирование, стиль, материалы и свет. Готовит визуализации и документацию, ведёт проект.",
  motion:
    "Проектирует движение в интерфейсах, роликах и 3D-сценах. Отвечает за анимацию, кинетику, звук и композитинг.",
  presentation:
    "Формирует сценарий и визуальную систему слайдов. Адаптирует подачу под аудиторию и доводит материал до защиты.",
  product:
    "Соединяет исследование аудитории, продуктовую логику и визуальную систему. Связывает решения с ценностью для людей и бизнеса.",
  uxresearch:
    "Проводит исследования пользователей: подбирает методы и респондентов. Синтезирует данные интервью, тестов и аналитики.",
  uxui:
    "Проектирует опыт и интерфейс продукта: сценарии, прототипы и дизайн-систему. Связывает решения с метриками и целями бизнеса.",
  webdesigner:
    "Проектирует веб-страницы и интерфейсы: структуру, сценарии и визуальный слой. Учитывает адаптивность и собирает дизайн-систему.",
};

/** Короткие подписи кнопки подтверждения: роль вместо общего «Выбрать профессию». */
const CONFIRM_ROLE_LABELS: Readonly<Record<string, string>> = {
  "3ddesigner": "3D-дизайнера",
  aidesigner: "AI native",
  appdesign: "дизайн приложений",
  artdir: "арт-директора",
  game: "гейм-дизайнера",
  graphic: "графический дизайн",
  interior: "дизайн интерьеров",
  motion: "моушн-дизайнера",
  presentation: "дизайн презентаций",
  product: "продуктовый дизайн",
  uxresearch: "UX-исследователя",
  uxui: "UX/UI",
  webdesigner: "веб-дизайнера",
};

function firstSentence(text: string): string {
  const trimmed = text.trim();
  const match = trimmed.match(/^[^.!?]+[.!?]/u);
  return (match?.[0] ?? trimmed).trim();
}

/**
 * Текст предпросмотра. Для новых профессий без ручной подписи берём первое
 * предложение канонического описания, а не обрезаем строку посреди мысли.
 */
export function buildProfessionPreviewSummary(
  profession: Pick<ContentProfession, "slug" | "description">,
): string {
  const curated = PREVIEW_SUMMARIES[profession.slug]?.trim();
  return curated || firstSentence(profession.description);
}

export interface ProfessionConfirmCopy {
  /** Видимая подпись кнопки: «Выбрать UX/UI». */
  label: string;
  /** Доступное название: подпись и полное название профессии. */
  ariaLabel: string;
}

export function buildProfessionConfirmCopy(
  profession: Pick<ContentProfession, "slug" | "title">,
): ProfessionConfirmCopy {
  const role = CONFIRM_ROLE_LABELS[profession.slug] ?? profession.title;
  const label = `Выбрать ${role}`;
  return { label, ariaLabel: `${label} — ${profession.title}` };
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
  const previewDescription = buildProfessionPreviewSummary(profession);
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
      previewDescription,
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
        previewDescription,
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
      previewDescription,
      graph: makeGraph("pair", nodes, [firstEdge.from, firstEdge.to], [firstEdge]),
    };
  }

  if (nodes.length > 0) {
    return {
      slug: profession.slug,
      title: profession.title,
      description: profession.description,
      previewDescription,
      graph: makeGraph("list", nodes, nodes.slice(0, 3).map((node) => node.id), []),
    };
  }

  return {
    slug: profession.slug,
    title: profession.title,
    description: profession.description,
    previewDescription,
    graph: makeGraph("empty", [], [], []),
  };
}
