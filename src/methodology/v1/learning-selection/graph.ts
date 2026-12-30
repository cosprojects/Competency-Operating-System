import { compareStrings, sortUniqueStrings } from "./utils.ts";

export interface PrerequisiteEdge {
  prerequisiteId: string;
  dependentObjectiveId: string;
  status: "confirmed" | "hypothesis";
  note?: string;
}

/**
 * Находит все вершины в циклах графа предпосылок (SCC размера > 1 и петли).
 * Результат детерминирован: вершины и рёбра сортируются по ID.
 */
export function findPrerequisiteCycles(params: {
  objectiveIds: string[];
  edges: PrerequisiteEdge[];
}): string[][] {
  const nodes = sortUniqueStrings([
    ...params.objectiveIds,
    ...params.edges.flatMap((edge) => [edge.prerequisiteId, edge.dependentObjectiveId]),
  ]);
  const adjacency = new Map<string, string[]>();
  for (const node of nodes) adjacency.set(node, []);
  for (const edge of params.edges) {
    if (edge.prerequisiteId === edge.dependentObjectiveId) {
      // Петля обрабатывается ниже как SCC из одной вершины с ребром.
    }
    adjacency.get(edge.prerequisiteId)?.push(edge.dependentObjectiveId);
  }
  for (const node of nodes) {
    adjacency.set(node, sortUniqueStrings(adjacency.get(node) ?? []));
  }

  let index = 0;
  const stack: string[] = [];
  const onStack = new Set<string>();
  const indices = new Map<string, number>();
  const lowLinks = new Map<string, number>();
  const components: string[][] = [];
  const selfLoops = new Set<string>();
  for (const edge of params.edges) {
    if (edge.prerequisiteId === edge.dependentObjectiveId) selfLoops.add(edge.prerequisiteId);
  }

  const strongConnect = (start: string): void => {
    // Итеративный Тарьян, чтобы не зависеть от глубины рекурсии.
    const frames: Array<{ node: string; nextIndex: number }> = [
      { node: start, nextIndex: 0 },
    ];
    while (frames.length > 0) {
      const frame = frames[frames.length - 1]!;
      const node = frame.node;
      if (frame.nextIndex === 0) {
        indices.set(node, index);
        lowLinks.set(node, index);
        index += 1;
        stack.push(node);
        onStack.add(node);
      }
      const neighbours = adjacency.get(node) ?? [];
      if (frame.nextIndex < neighbours.length) {
        const next = neighbours[frame.nextIndex]!;
        frame.nextIndex += 1;
        if (!indices.has(next)) {
          frames.push({ node: next, nextIndex: 0 });
        } else if (onStack.has(next)) {
          lowLinks.set(node, Math.min(lowLinks.get(node)!, indices.get(next)!));
        }
        continue;
      }

      // Все соседи обработаны — закрываем SCC при корне.
      if (lowLinks.get(node) === indices.get(node)) {
        const component: string[] = [];
        while (stack.length > 0) {
          const member = stack.pop()!;
          onStack.delete(member);
          component.push(member);
          if (member === node) break;
        }
        component.sort(compareStrings);
        if (component.length > 1) components.push(component);
      }

      frames.pop();
      if (frames.length > 0) {
        const parent = frames[frames.length - 1]!.node;
        lowLinks.set(parent, Math.min(lowLinks.get(parent)!, lowLinks.get(node)!));
      }
    }
  };

  for (const node of nodes) {
    if (!indices.has(node)) strongConnect(node);
  }
  for (const node of selfLoops) {
    components.push([node]);
  }
  return components.sort((left, right) => {
    const byFirst = compareStrings(left[0] ?? "", right[0] ?? "");
    if (byFirst !== 0) return byFirst;
    return compareStrings(left.join("|"), right.join("|"));
  });
}
