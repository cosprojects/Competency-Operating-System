/**
 * DS-09.4 · Детерминированный расчёт покрытия по частям дескриптора.
 * Одна цель/пример закрывает только соответствующую часть и только в числителе
 * опубликованных в тестовом каталоге самостоятельных результатов.
 */

export interface DescriptorPart {
  id: string;
  title: string;
  requiredExamples: number;
}

export interface PublishedArtifact {
  id: string;
  targetId: string;
  targetVersion: number;
  /** draft | published_test | simulated_published | attempt | grade | self_assessment */
  status: string;
  kind: "goal" | "example" | "attempt" | "grade" | "self_assessment";
  part: string;
  contextId?: string;
}

export interface PartCoverage {
  partId: string;
  title: string;
  required: number;
  completed: number;
  ratio: number;
}

export interface LevelCoverage {
  descriptorLevel: number;
  descriptorText: string;
  parts: PartCoverage[];
  coveredParts: number;
  totalParts: number;
  completedExamples: number;
  requiredExamples: number;
  ratio: number;
  percentage: number;
  notCovered: boolean;
  /** Симуляционные публикации не входят в реальное покрытие и показаны отдельно. */
  simulatedOnly?: number;
  simulatedExamples?: number;
}

const PART_ALIASES: Record<string, string[]> = {
  focus: ["focus", "фокус", "видимый фокус"],
  contrast: ["contrast", "контраст"],
  alt: ["alt", "alt-текст", "альтернативный текст"],
  palette: ["palette", "палитра", "палитру", "цвет", "color"],
  wireframes: ["wireframes", "вайрфреймы", "вайрфрейм"],
  interview: ["interview", "интервью"],
  analysis: ["analysis", "анализ"],
};

const PART_TITLES: Record<string, string> = {
  focus: "фокус",
  contrast: "контраст",
  alt: "alt",
  palette: "палитра",
  wireframes: "вайрфреймы",
  interview: "интервью",
  analysis: "анализ",
};

function normalizeToken(value: string): string {
  return value.toLowerCase().replace(/ё/g, "е").replace(/[^a-zа-я0-9-]+/gi, " ").trim();
}

function canonicalPart(raw: string): string | null {
  const token = normalizeToken(raw);
  if (!token) return null;
  for (const [canonical, aliases] of Object.entries(PART_ALIASES)) {
    if (aliases.some((alias) => token === normalizeToken(alias) || token.includes(normalizeToken(alias)))) {
      return canonical;
    }
  }
  return token.split(" ")[0] ?? null;
}

/**
 * Разбирает короткий дескриптор уровня на части. Поддерживает:
 * - перечисление частей через запятую: «Проверяет контраст, фокус, alt (1+ пример)»;
 * - альтернативные ветви через «или»: «Провёл интервью или анализ (1+ пример)»;
 * - один результат с числом примеров: «Собирает палитру под задачу (3+ примера)».
 */
export function parseDescriptorParts(descriptor: string): DescriptorPart[] {
  const text = descriptor.trim();
  const examplesMatch = text.match(/\((\d+)\s*\+\s*пример/);
  const requiredExamples = examplesMatch ? Math.max(1, Number(examplesMatch[1])) : 1;
  const withoutRequirement = text.replace(/\([^)]*\)/g, "").trim();

  const cleaned = withoutRequirement
    .replace(/^(Проверяет|Провёл|Провел|Собрал|Собирает|Проектирует|Строит|Знает|Применяет|Ведёт|Ведет|Закрывает|Разбирается|Анализирует|Планирует|Делает|Решает|Организует|Готовит|Находит|Собирает)\s+/i, "")
    .trim();

  if (/\s+или\s+/i.test(cleaned)) {
    return cleaned
      .split(/\s+или\s+/i)
      .map((part) => part.replace(/^(по|готовому|новому)\s+/i, "").trim())
      .map((part) => canonicalPart(part))
      .filter((part): part is string => Boolean(part))
      .map((partId) => ({
        id: partId,
        title: PART_TITLES[partId] ?? partId,
        requiredExamples,
      }));
  }

  if (cleaned.includes(",")) {
    return cleaned
      .split(",")
      .map((part) => canonicalPart(part))
      .filter((part): part is string => Boolean(part))
      .map((partId) => ({
        id: partId,
        title: PART_TITLES[partId] ?? partId,
        requiredExamples,
      }));
  }

  const single = canonicalPart(cleaned) ?? "result";
  return [{ id: single, title: PART_TITLES[single] ?? single, requiredExamples }];
}

export function computeLevelCoverage(params: {
  descriptor: string;
  descriptorLevel: number;
  artifacts: PublishedArtifact[];
}): LevelCoverage {
  const parts = parseDescriptorParts(params.descriptor);
  const onlyEligible = params.artifacts.filter(
    (artifact) =>
      artifact.status === "published_test" &&
      (artifact.kind === "goal" || artifact.kind === "example"),
  );
  const simulatedEligible = params.artifacts.filter(
    (artifact) =>
      artifact.status === "simulated_published" &&
      (artifact.kind === "goal" || artifact.kind === "example"),
  );
  const simulatedTargets = new Set(
    simulatedEligible.map((artifact) => `${artifact.targetId}@${artifact.targetVersion}:${artifact.id}`),
  );
  const perPart = new Map<string, Set<string>>();
  for (const artifact of onlyEligible) {
    const canonical = canonicalPart(artifact.part);
    if (!canonical) continue;
    const key = `${artifact.targetId}@${artifact.targetVersion}:${artifact.id}`;
    let set = perPart.get(canonical);
    if (!set) {
      set = new Set();
      perPart.set(canonical, set);
    }
    set.add(key);
  }
  const partCoverage = parts.map((part) => {
    const completed = Math.min(part.requiredExamples, perPart.get(part.id)?.size ?? 0);
    return {
      partId: part.id,
      title: part.title,
      required: part.requiredExamples,
      completed,
      ratio: part.requiredExamples > 0 ? completed / part.requiredExamples : 0,
    };
  });
  const coveredParts = partCoverage.filter((part) => part.completed >= part.required).length;
  const totalParts = partCoverage.length;
  const completedExamples = partCoverage.reduce((sum, part) => sum + part.completed, 0);
  const requiredExamples = partCoverage.reduce((sum, part) => sum + part.required, 0);
  const ratio = requiredExamples > 0 ? completedExamples / requiredExamples : 0;
  return {
    descriptorLevel: params.descriptorLevel,
    descriptorText: params.descriptor,
    parts: partCoverage,
    coveredParts,
    totalParts,
    completedExamples,
    requiredExamples,
    ratio,
    percentage: Math.round(ratio * 1000) / 10,
    notCovered: completedExamples === 0,
    simulatedOnly: simulatedTargets.size,
    simulatedExamples: simulatedTargets.size,
  };
}

/** Свёртка source review: одинаковые строки не считаются независимыми подтверждениями. */
export function dedupeAcceptedCount(rows: Array<{ competencyId: string; sourceId: string; decision: string }>): number {
  const unique = new Set<string>();
  for (const row of rows) {
    if (row.decision !== "accepted") continue;
    unique.add(`${row.competencyId}|${row.sourceId}`);
  }
  return unique.size;
}
