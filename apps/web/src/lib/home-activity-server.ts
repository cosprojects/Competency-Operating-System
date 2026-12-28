import { getDb } from "./db";
import { getProfessions } from "./content";
import { activityDate, type ActivityItem } from "./home-activity";

// Текущее состояние библиотеки и последние открытия, без аналитических
// событий. В избранное также попадают связанные профессии автоматически.
export async function libraryActivity(userId: string, activeSlug: string): Promise<ActivityItem[]> {
  const db = getDb();
  const where = { userId };
  const [marks, statuses, favorites, views] = await Promise.all([
    db.studyMark.findMany({ where, orderBy: { updatedAt: "desc" }, take: 50 }),
    db.studyStatus.findMany({ where, orderBy: { updatedAt: "desc" }, take: 50 }),
    db.favorite.findMany({ where, orderBy: { createdAt: "desc" }, take: 50 }),
    db.sourceView.findMany({ where, orderBy: { lastViewedAt: "desc" }, take: 30 }),
  ]);
  if (!(marks.length || statuses.length || favorites.length || views.length)) return [];
  type Target = { title: string; href: string; detail?: string; professionSlug: string };
  const targets = new Map<string, Target>();
  const needed = new Set([
    ...marks.map(m => m.targetType + ":" + m.targetId),
    ...statuses.map(s => "COMPETENCY:" + s.competencyId),
    ...favorites.map(f => f.targetType + ":" + f.targetId),
    ...views.map(v => "SOURCE:" + v.sourceId),
  ]);
  // Общие компетенции открываем в контексте выбранной профессии, если возможно.
  for (const p of [...getProfessions()].sort((a,b) => Number(a.slug === activeSlug) - Number(b.slug === activeSlug))) {
    const path = "/professions/" + p.slug;
    targets.set("PROFESSION:" + p.slug, { title: p.title, href: path, professionSlug: p.slug });
    for (const section of p.sections) for (const c of section.competencies) {
      const href = path + "/" + c.id;
      targets.set("COMPETENCY:" + c.id, { title: c.title, href, professionSlug: p.slug });
      for (const [type, items] of [["KNOWLEDGE", c.knowledge], ["SKILL", c.skills]] as const) {
        for (const item of items) {
          const key = type + ":" + item.id;
          if (needed.has(key)) targets.set(key, { title: item.title, href, detail: c.title, professionSlug: p.slug });
        }
      }
      for (const s of c.sources) {
        if (needed.has("SOURCE:" + s.id) && s.reviewStatus !== "blocked" && /^https?:\/\//i.test(s.url))
          targets.set("SOURCE:" + s.id, { title: s.title, detail: c.title, href: s.url, professionSlug: p.slug });
      }
    }
  }
  const result: ActivityItem[] = [];
  function add(key: string, target: string, at: Date, label: string, category: "study" | "saved") {
    const item = targets.get(target);
    if (!item) return;
    const timestamp = at.getTime();
    result.push({ key, ...item, timestamp, date: activityDate(timestamp), label, category });
  }
  const study = [
    ...marks,
    ...statuses.map(s => ({ ...s, targetType: "COMPETENCY" as const, targetId: s.competencyId })),
  ].sort((a,b) => b.updatedAt.getTime() - a.updatedAt.getTime());
  const seen = new Set<string>();
  for (const mark of study) {
    const key = mark.targetType + ":" + mark.targetId;
    if (seen.has(key)) continue;
    seen.add(key);
    if (mark.status === "NOT_STARTED") continue;
    const kind = { KNOWLEDGE: "Знание", SKILL: "Навык", COMPETENCY: "Компетенция" }[mark.targetType];
    add("mark:" + key, key, mark.updatedAt, kind + (mark.status === "LEARNED" ? " · Изучено" : " · Изучаю"), "study");
  }
  for (const view of views)
    add("view:" + view.id, "SOURCE:" + view.sourceId, view.lastViewedAt, "Материал открыт", "study");
  for (const f of favorites) {
    const kind = { COMPETENCY: "Компетенция", PROFESSION: "Профессия", SOURCE: "Материал" }[f.targetType];
    add("saved:" + f.id, f.targetType + ":" + f.targetId, f.createdAt, kind + " · В сохранённом", "saved");
  }
  return result;
}
