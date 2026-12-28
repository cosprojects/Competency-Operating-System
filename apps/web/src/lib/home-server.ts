import { libraryActivity } from "./home-activity-server";
import { buildHomeDiscovery, type HomeDiscoveryHero } from "./home-discovery";
import { activityDate, type ActivityItem } from "./home-activity";
import { getProfession, getProfessions, professionSphere } from "./content";
import type { FocusState } from "./focus-state";
import {
  getMatrixGrades,
  getMatrixProfession,
  getMatrixRows,
  matrixContentVersion,
} from "./matrix";
import { getLatestMatrix, listMatrixRuns } from "./matrix-server";
import { buildProfessionPreview } from "./onboarding";
import {
  getProfessionMarketBlock,
  getProfessionMarketLookup,
  isMarketDemo,
  marketP0Profession,
  type MarketBlockView,
} from "./market";

export interface DashboardGradeRow {
  id: string;
  title: string;
  targetLevel: number;
  group: string;
  descriptors: Record<"1" | "2" | "3" | "4", string>;
}

export interface DashboardGrade {
  code: string;
  title: string;
  rows: DashboardGradeRow[];
}

export interface DashboardMatrix {
  id: string;
  gradeCode: string;
  levels: Record<string, number>;
  stale: boolean;
  createdAt: string;
}

export interface DashboardHistoryEntry {
  id: string;
  createdAt: string;
  professionSlug: string;
  professionTitle: string;
  gradeCode: string;
  gradeTitle: string;
  met: number;
  total: number;
  stale: boolean;
}

export interface DashboardDemand {
  mentions: number;
  sample: number;
  share: number | null;
}

export interface DashboardMarket {
  block: MarketBlockView | null;
  p0: boolean;
  demo: boolean;
  /** Компетенции, которые есть на схеме этой профессии. */
  available: string[];
}

export interface DashboardChooserProfession {
  slug: string;
  title: string;
  description: string;
}

export interface DashboardData {
  activity: ActivityItem[];
  userId: string | null;
  focus: FocusState;
  profession: {
    slug: string;
    title: string;
    description: string;
    previewDescription: string;
    sphereTitle: string;
    sphereColor: string;
  };
  grades: DashboardGrade[];
  activeGradeCode: string | null;
  matrix: DashboardMatrix | null;
  history: DashboardHistoryEntry[];
  market: DashboardMarket;
  marketLookup: Record<string, DashboardDemand> | null;
  marketDemo: boolean;
  contentVersion: string;
  chooser: DashboardChooserProfession[];
  /** Первый экран до оценки: подтверждённый пример или реальная схема. */
  discovery: HomeDiscoveryHero;
  /** Названия грейдов по всем профессиям — для гостевой истории в браузере. */
  gradeTitles: Record<string, string>;
}

function chooserList(): DashboardChooserProfession[] {
  return getProfessions().map((profession) => ({
    slug: profession.slug,
    title: profession.title,
    description: profession.description,
  }));
}

/**
 * Данные персональной главной строго в пределах выбранной профессии.
 *
 * Матрица, рынок и история собираются для активной роли; прошлые оценки
 * остаются отдельными строками истории и не подставляются в текущую.
 */
export async function loadDashboard(
  user: { id: string } | null,
  focus: FocusState,
): Promise<DashboardData | null> {
  const profession = getProfession(focus.professionSlug);
  if (!profession || !getMatrixProfession(focus.professionSlug)) return null;

  const grades: DashboardGrade[] = getMatrixGrades(profession.slug).map((grade) => ({
    code: grade.code,
    title: grade.title,
    rows: getMatrixRows(profession.slug, grade.code).map((row) => ({
      id: row.id,
      title: row.title,
      targetLevel: row.targetLevel,
      group: row.group,
      descriptors: row.descriptors,
    })),
  }));

  const matrix = user
    ? await getLatestMatrix(
        user.id,
        focus.gradeCode
          ? { professionSlug: profession.slug, gradeCode: focus.gradeCode }
          : { professionSlug: profession.slug },
      )
    : null;

  const [activity, runs] = user
    ? await Promise.all([libraryActivity(user.id, profession.slug), listMatrixRuns(user.id, 20)])
    : [[], []] as [ActivityItem[], Awaited<ReturnType<typeof listMatrixRuns>>];
  // Если активная пара редко используется, предыдущая оценка может лежать
  // за пределами последних двадцати записей по всем профессиям.
  if (user && matrix && !runs.find(run => run.id === matrix.id)?.comparison) {
    const pair = await listMatrixRuns(user.id, 2, { professionSlug: profession.slug, gradeCode: matrix.grade.code });
    const current = pair.find(run => run.id === matrix.id);
    if (current) {
      const existing = runs.find(run => run.id === current.id);
      if (existing) existing.comparison = current.comparison;
      else runs.push(current);
    }
  }
  for (const run of runs) {
    const timestamp = run.createdAt.getTime();
    activity.push({
      key: "run:" + run.id, category: "assessment", timestamp, date: activityDate(timestamp),
      label: "Самооценка · " + run.grade.title, title: run.profession.title,
      professionSlug: run.profession.slug,
      href: "/plan/result?run=" + encodeURIComponent(run.id),
      detail: run.stale
        ? "Требования изменились"
        : run.comparison
          ? undefined
          : run.answered < run.total
            ? "Оценено " + run.answered + " из " + run.total
            : "На уровне цели по самооценке " + run.met + " из " + run.total,
      comparison: run.comparison,
    });
  }
  const history = user
    ? runs
        .filter((run) => run.id !== matrix?.id)
        .map((run) => ({
          id: run.id,
          createdAt: run.createdAt.toISOString(),
          professionSlug: run.profession.slug,
          professionTitle: run.profession.title,
          gradeCode: run.grade.code,
          gradeTitle: run.grade.title,
          met: run.met,
          total: run.total,
          stale: run.stale,
        }))
    : [];

  const block = getProfessionMarketBlock(profession.slug) ?? null;
  const lookup = getProfessionMarketLookup(profession.slug);
  const marketLookup = lookup
    ? Object.fromEntries(
        Object.entries(lookup).map(([id, item]) => [
          id,
          { mentions: item.mentions, sample: item.sample, share: item.share },
        ]),
      )
    : null;

  const sphere = professionSphere(profession);
  const preview = buildProfessionPreview(profession);
  const discovery = buildHomeDiscovery(profession, preview.graph);
  const gradeTitles: Record<string, string> = {};
  for (const item of getProfessions()) {
    for (const grade of getMatrixGrades(item.slug)) {
      gradeTitles[`${item.slug}|${grade.code}`] = grade.title;
    }
  }

  return {
    activity,
    userId: user?.id ?? null,
    focus,
    profession: {
      slug: profession.slug,
      title: profession.title,
      description: profession.description,
      previewDescription: preview.previewDescription,
      sphereTitle: sphere.title,
      sphereColor: sphere.color,
    },
    grades,
    activeGradeCode: matrix?.grade.code ?? focus.gradeCode ?? null,
    matrix: matrix
      ? {
          id: matrix.id,
          gradeCode: matrix.grade.code,
          levels: matrix.levels,
          stale: matrix.stale,
          createdAt: matrix.createdAt.toISOString(),
        }
      : null,
    history,
    market: {
      block,
      p0: marketP0Profession(profession.slug),
      demo: isMarketDemo(),
      available: profession.sections.flatMap((section) =>
        section.competencies.map((competency) => competency.id),
      ),
    },
    marketLookup,
    marketDemo: isMarketDemo(),
    contentVersion: matrixContentVersion,
    chooser: chooserList(),
    discovery,
    gradeTitles,
  };
}

/** Список профессий для диалога выбора — один источник для главной и каталога. */
export function chooserProfessions(): DashboardChooserProfession[] {
  return chooserList();
}
