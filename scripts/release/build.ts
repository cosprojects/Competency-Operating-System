import { cp, readFile, writeFile } from "node:fs/promises";
import process from "node:process";
import path from "node:path";
import { buildPublicContent, evaluateRelease, loadReleaseInputs, writePublicContent } from "./lib.ts";

function flagValue(argv: string[], name: string): string | undefined {
  const index = argv.indexOf(name);
  if (index === -1) return undefined;
  const value = argv[index + 1];
  return value && !value.startsWith("--") ? value : undefined;
}

function hasFlag(argv: string[], name: string): boolean {
  return argv.includes(name);
}

async function main(): Promise<void> {
  const argv = process.argv.slice(2);
  const root = process.cwd();
  const release = flagValue(argv, "--release") ?? "beta-1";
  const manifestPath = release.endsWith(".json")
    ? path.resolve(root, release)
    : path.join(root, "release", `${release}.json`);
  const allowDraft = hasFlag(argv, "--allow-draft");
  const inputs = await loadReleaseInputs(root, manifestPath);

  if (!allowDraft && inputs.manifest.status !== "ready") {
    throw new Error(
      `release:build: манифест ${inputs.manifest.releaseId} имеет status=${inputs.manifest.status}. ` +
        "Публичная сборка разрешена только для status=ready; для локального preview используйте --allow-draft.",
    );
  }

  const evaluation = evaluateRelease(inputs, { strictSourceReview: !allowDraft });
  if (!evaluation.totals.passed && !allowDraft) {
    throw new Error(
      `release:build: gate FAIL (${evaluation.totals.blockingGaps} блокирующих пробелов). ` +
        "Сначала release:validate, затем повторите сборку.",
    );
  }

  const content = buildPublicContent(inputs, evaluation);
  if (content.stats.publishedLinks === 0) {
    throw new Error("release:build: нет ни одной опубликованной компетенции; сборка остановлена.");
  }
  if (allowDraft) {
    content.status = "draft";
  }

  const file = await writePublicContent(root, content);
  // Кластер разборов знаний/навыков (COS-EAR-017) — отдельная база знаний, кладём рядом с публикацией.
  try {
    const clusterRaw = await readFile(path.join(root, "src/methodology/v1/guides/content/it.json"), "utf8");
    await writeFile(path.join(root, "apps/web/src/content/generated/guides.json"), clusterRaw);
    console.log("release:build: guides → apps/web/src/content/generated/guides.json");
  } catch {
    console.log("release:build: кластер разборов отсутствует, guides.json не обновлялся");
  }
  // Кластер матрицы компетенций (MVP «План») — пул, fit, грейды, профессии.
  try {
    await cp(
      path.join(root, "src/methodology/v1/matrix/content"),
      path.join(root, "apps/web/src/content/generated/matrix"),
      { recursive: true, force: true },
    );
    console.log("release:build: matrix → apps/web/src/content/generated/matrix");
  } catch {
    console.log("release:build: кластер матрицы отсутствует, matrix не обновлялся");
  }
  // Рыночный слой P0 (COS-REL-018) — снимок и демо рядом с матрицей.
  // Полные тексты вакансий сюда не попадают: только агрегаты и короткие цитаты.
  try {
    await cp(
      path.join(root, "src/methodology/v1/market/content"),
      path.join(root, "apps/web/src/content/generated/market"),
      { recursive: true, force: true },
    );
    const latestRaw = await readFile(
      path.join(root, "src/methodology/v1/market/content/latest.json"),
      "utf8",
    );
    const latest = JSON.parse(latestRaw) as {
      snapshotId?: string;
      status?: string;
      period?: { days?: number };
      coverage?: { mappedSegments?: number };
    };
    if (latest.status !== "empty" && latest.snapshotId === undefined) {
      throw new Error("latest.json: нет snapshotId");
    }
    console.log(
      `release:build: market → apps/web/src/content/generated/market; ` +
        `snapshot ${latest.snapshotId ?? "empty"}; status ${latest.status ?? "?"}; ` +
        `period ${latest.period?.days ?? "?"} дней; mapped ${latest.coverage?.mappedSegments ?? 0} сегментов`,
    );
  } catch (error) {
    if (error instanceof SyntaxError || (error instanceof Error && error.message.includes("latest.json"))) {
      throw error;
    }
    console.log("release:build: кластер рынка отсутствует, market не обновлялся");
  }
  console.log(
    `release:build: ${file}; status ${content.status}; professions ${content.stats.professions}; ` +
      `competencies ${content.stats.publishedCompetencies}; links ${content.stats.publishedLinks}; sources ${content.stats.sources}`,
  );
  for (const profession of content.professions) {
    console.log(
      `  ${profession.title}: ${profession.coverage.published}/${profession.coverage.total} (${profession.coverage.percent}%)`,
    );
  }
  if (allowDraft) {
    console.log("release:build: DRAFT preview; не публиковать без release:validate и status=ready.");
  }
}

await main();
