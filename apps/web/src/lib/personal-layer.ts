export type Grade = {
  code: string;
  title: string;
  requirements: { competencyId: string; targetLevel: number; description?: string }[];
};

export type Snapshot = {
  professionSlug: string;
  gradeCode: string;
  levels: Record<string, number>;
  stale?: boolean;
};

export type Item = {
  id: string;
  title: string;
  current: number;
  target: number;
  gap: number;
  mentions: number | null;
  sample: number | null;
};

export type Personal = {
  grade: Grade;
  items: Item[];
  met: number;
};

function isLevel(v: unknown): v is number {
  return typeof v === "number" && Number.isInteger(v) && v >= 0 && v <= 4;
}

export function personalLayer(
  grades: Grade[],
  snapshot: Snapshot | null,
  names: Map<string, string>,
  market: Map<string, { mentions: number; sample: number }> | null,
): Personal | null {
  if (!snapshot || snapshot.stale) return null;
  if (snapshot.professionSlug !== "uxui") return null;

  const grade = grades.find((g) => g.code === snapshot.gradeCode);
  if (!grade?.requirements.length) return null;

  const items: Item[] = [];
  let met = 0;

  for (const req of grade.requirements) {
    if (!Object.hasOwn(snapshot.levels, req.competencyId)) return null;
    const level = snapshot.levels[req.competencyId];
    if (!isLevel(level)) return null;

    const gap = Math.max(0, req.targetLevel - level);
    if (gap === 0) met += 1;

    const m = market ? market.get(req.competencyId) : undefined;
    items.push({
      id: req.competencyId,
      title: names.get(req.competencyId) ?? req.competencyId,
      current: level,
      target: req.targetLevel,
      gap,
      mentions: m ? m.mentions : null,
      sample: m ? m.sample : null,
    });
  }

  return { grade, items, met };
}

export function rankItems(items: Item[], mode: "gap" | "market"): Item[] {
  const copy = [...items];
  copy.sort((a, b) => {
    const aMet = a.gap === 0 ? 1 : 0;
    const bMet = b.gap === 0 ? 1 : 0;
    if (aMet !== bMet) return aMet - bMet;

    if (mode === "market") {
      const rate = (it: Item) => it.sample && it.mentions !== null ? it.mentions / it.sample : -1;
      const diff = rate(b) - rate(a);
      if (diff) return diff;
    }

    const g = b.gap - a.gap;
    if (g !== 0) return g;

    return a.title.localeCompare(b.title, "ru");
  });
  return copy;
}
