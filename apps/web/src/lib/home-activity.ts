import { isMatrixContentVersionCompatible } from "./matrix-compat.ts";

/** Подпись к истории: динамика самооценки не равна подтверждённому росту. */
export const SELF_ASSESSMENT_COMPARISON_NOTE =
  "Это сравнение твоих ответов, а не подтверждённый рост.";

export interface ActivityItem {
  key: string;
  timestamp: number;
  date: string;
  category: "study" | "saved" | "assessment";
  label: string;
  title: string;
  /** Профессия события: нужна, чтобы не смешивать чужие роли на главной. */
  professionSlug?: string;
  detail?: string;
  href: string;
  comparison?: {
    date: string;
    before: number;
    after: number;
    total: number;
    changes: { id: string; title: string; before: number; after: number }[];
  };
}

const formatter = new Intl.DateTimeFormat("ru-RU", {
  day: "numeric", month: "short", year: "numeric", timeZone: "Europe/Moscow",
});

export function activityDate(timestamp: number) {
  return Number.isFinite(timestamp) ? formatter.format(timestamp).replace(/ г\.$/, "") : "";
}

interface Snapshot {
  professionSlug: string;
  gradeCode: string;
  contentVersion?: string;
  levels: Record<string, number>;
  savedAt: string;
}

export function compareAssessments(
  rows: readonly { id: string; title: string; targetLevel: number }[],
  current: Snapshot, previous: Snapshot | undefined, version: string,
): ActivityItem["comparison"] {
  if (!previous || !version || !rows.length ||
    current.professionSlug !== previous.professionSlug || current.gradeCode !== previous.gradeCode ||
    !isMatrixContentVersionCompatible(current.contentVersion, version) ||
    !isMatrixContentVersionCompatible(previous.contentVersion, version) ||
    !(Date.parse(previous.savedAt) < Date.parse(current.savedAt))) return;
  let before = 0;
  let after = 0;
  const changes = [];
  for (const row of rows) {
    const a = previous.levels[row.id];
    const b = current.levels[row.id];
    if (a === undefined || b === undefined || !Number.isInteger(a) || !Number.isInteger(b)
      || a < 0 || b < 0 || a > 4 || b > 4) return;
    if (a >= row.targetLevel) before++;
    if (b >= row.targetLevel) after++;
    if (a !== b) changes.push({ id: row.id, title: row.title, before: a, after: b });
  }
  return { date: activityDate(Date.parse(previous.savedAt)), before, after, total: rows.length, changes };
}
