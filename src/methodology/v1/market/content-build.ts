import { existsSync } from "node:fs";
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { matrixContentVersionOf } from "../matrix/content-version.ts";
import { buildAliasIndex, type LexiconBlock, type LexiconCompetency } from "./lexicon.ts";
import type { MarketProfessionInput } from "./aggregate.ts";
import type {
  MarketAliasesFile,
  MarketDemoFile,
  MarketQueriesFile,
  MarketSourceConfig,
} from "./types.ts";

export const P0_PROFESSIONS = ["uxui", "product", "graphic"] as const;
export const P0_REGION = "cis" as const;
export const P0_REGION_LABEL = "СНГ";
export const P0_PERIOD_DAYS = 30;

const root = process.cwd();

function readJson<T>(file: string): T {
  return JSON.parse(readFileSync(path.join(root, file), "utf8")) as T;
}

function matrixDir(): string {
  return "src/methodology/v1/matrix/content";
}

export function loadMatrixCompetencies(): Record<string, { title: string; group?: string }> {
  const file = readJson<{ competencies: Record<string, { title: string; group?: string }> }>(
    `${matrixDir()}/competencies.json`,
  );
  return file.competencies;
}

export function loadModelCompetencies(): LexiconCompetency[] {
  const file = readJson<{ competencies: Array<{ id: string; title: string; titleEn?: string }> }>(
    "src/methodology/v1/competency/model/competencies.json",
  );
  return file.competencies.map((item) => ({
    id: item.id,
    title: item.title,
    ...(item.titleEn ? { titleEn: item.titleEn } : {}),
  }));
}

export function loadBlocks(): LexiconBlock[] {
  const dir = path.join(root, "data/competency");
  const blocks: LexiconBlock[] = [];
  if (!existsSync(dir)) return blocks;
  for (const name of readdirSync(dir)) {
    if (!name.startsWith("blocks-it-") || !name.endsWith(".json")) continue;
    const file = readJson<{ blocks?: LexiconBlock[] }>(`data/competency/${name}`);
    for (const block of file.blocks ?? []) blocks.push(block);
  }
  return blocks;
}

export function loadAliases(): MarketAliasesFile {
  return readJson<MarketAliasesFile>("src/methodology/v1/market/content/aliases.json");
}

export function loadQueries(): MarketQueriesFile {
  return readJson<MarketQueriesFile>("src/methodology/v1/market/content/queries.json");
}

export function loadSources(): MarketSourceConfig[] {
  const file = readJson<{ sources: MarketSourceConfig[] }>(
    "src/methodology/v1/market/content/sources.json",
  );
  return file.sources;
}

export function loadMatrixProfessions(): Record<string, MarketProfessionInput> {
  const file = readJson<{
    professions: Array<{ slug: string; title: string; family: string; ready: boolean }>;
  }>(`${matrixDir()}/professions.json`);
  const result: Record<string, MarketProfessionInput> = {};
  for (const profession of file.professions) {
    if (!profession.ready) continue;
    result[profession.slug] = {
      id: profession.slug,
      title: profession.title,
      family: profession.family,
    };
  }
  return result;
}

/** Объединение требований грейдов P0-профессий: 37 компетенций. */
export function loadP0Pool(): string[] {
  const ids = new Set<string>();
  for (const slug of P0_PROFESSIONS) {
    const file = readJson<{
      grades: Array<{ requirements: Array<{ competencyId: string }> }>;
    }>(`${matrixDir()}/grades/${slug}.json`);
    for (const grade of file.grades) {
      for (const requirement of grade.requirements) ids.add(requirement.competencyId);
    }
  }
  return [...ids];
}

export function loadProfessionRequirements(slug: string, gradeCode = "designer"): string[] {
  const file = readJson<{
    grades: Array<{ code: string; requirements: Array<{ competencyId: string }> }>;
  }>(`${matrixDir()}/grades/${slug}.json`);
  const grade = file.grades.find((item) => item.code === gradeCode) ?? file.grades[0];
  return grade?.requirements.map((item) => item.competencyId) ?? [];
}

export function loadMatrixContentVersion(): string {
  const levels = readJson<{ levelsVersion: string }>(`${matrixDir()}/levels.json`);
  const professions = readJson<{ professionsVersion: string }>(`${matrixDir()}/professions.json`);
  const competencies = readJson<{ competenciesVersion: string }>(`${matrixDir()}/competencies.json`);
  const fit = readJson<{ fitVersion: string }>(`${matrixDir()}/fit.json`);
  const gradeVersions: string[] = [];
  for (const slug of Object.keys(loadMatrixProfessions())) {
    const grade = readJson<{ gradesVersion: string }>(`${matrixDir()}/grades/${slug}.json`);
    gradeVersions.push(grade.gradesVersion);
  }
  return matrixContentVersionOf({
    levelsVersion: levels.levelsVersion,
    professionsVersion: professions.professionsVersion,
    competenciesVersion: competencies.competenciesVersion,
    fitVersion: fit.fitVersion,
    gradeVersions,
  });
}

export function buildP0Lexicon() {
  const pool = loadP0Pool();
  const matrix = loadMatrixCompetencies();
  const model = loadModelCompetencies();
  const blocks = loadBlocks();
  const aliases = loadAliases();
  const index = buildAliasIndex({
    pool,
    matrixCompetencies: matrix,
    modelCompetencies: model,
    blocks,
    aliases,
  });
  const titles: Record<string, string> = {};
  for (const item of model) titles[item.id] = matrix[item.id]?.title ?? item.title;
  for (const id of pool) titles[id] = matrix[id]?.title ?? titles[id] ?? id;
  return { pool, matrix, model, blocks, aliases, index, titles };
}

export function loadDemoFile(): MarketDemoFile {
  return readJson<MarketDemoFile>("tests/fixtures/market/demo-vacancies.json");
}

export function loadGoldenFile(): {
  goldenVersion: string;
  description: string;
  examples: Array<{ text: string; professionId: string; expected: string[]; tool?: boolean; bucket?: string }>;
} {
  return readJson("tests/fixtures/market/golden.json");
}

export function writeJson(file: string, value: unknown): void {
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`, "utf8");
}
