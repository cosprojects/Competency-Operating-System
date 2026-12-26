/**
 * Движок Code Doctor: итерация, применение выбранных правок, бэкапы и откат.
 *
 * Главное обещание: правка либо проходит проверки, либо файлы возвращаются
 * к состоянию до правки. Бэкап лежит рядом с состоянием, поэтому откат не
 * зависит от git и не трогает чужие незакоммиченные изменения.
 */
import { spawnSync } from "node:child_process";
import { mkdir, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { randomBytes } from "node:crypto";
import { BACKUPS_DIR, ITERATIONS_DIR, STATE_FILE, STATE_VERSION, type Batch, type CheckResult, type DoctorState, type Finding, type GitSnapshot, type HistoryEntry, type Iteration, findingId, sortFindings, summarize } from "./model.ts";
import { hasFailures, runChecks, type CheckSpec } from "./checks.ts";
import { analyzeTypescript, type TsProjectSpec } from "./typescript-rules.ts";
import { runStaticFindings } from "./static.ts";
import { applyOps, diffStats, hashOf, readFileOrNull, toPosix, trackedFiles } from "./fsutil.ts";
import { buildReport, consoleSummary } from "./report.ts";
import path from "node:path";

export interface ScanOptions {
  only?: string[];
  skip?: string[];
  skipTs?: boolean;
  onCheckStart?: (spec: CheckSpec) => void;
  onCheckDone?: (result: CheckResult) => void;
}

export interface ApplyOptions {
  iterationId?: string;
  findingIds?: string[];
  all?: boolean;
  dryRun?: boolean;
  skipChecks?: boolean;
}

export interface ApplyResult {
  ok: boolean;
  batch: Batch | null;
  reason: string;
  planned: PlannedFix[];
}

export interface PlannedFix {
  file: string;
  findingIds: string[];
  before: string;
  after: string;
}

export interface RollbackOptions {
  batchId?: string;
  force?: boolean;
  skipChecks?: boolean;
}

export interface RollbackResult {
  ok: boolean;
  batch: Batch | null;
  reason: string;
}

/* -------------------------------------------------------------- состояние */

function emptyState(): DoctorState {
  return {
    version: STATE_VERSION,
    project: "",
    updatedAt: new Date().toISOString(),
    lastIteration: null,
    history: [],
    batches: [],
  };
}

/** Прочитать состояние; отсутствие файла — это пустое состояние, а не ошибка. */
export async function readState(root: string): Promise<DoctorState> {
  const text = await readFileOrNull(root, STATE_FILE);
  if (text === null) return emptyState();
  try {
    const parsed = JSON.parse(text) as DoctorState;
    if (parsed.version !== STATE_VERSION) return emptyState();
    return {
      ...emptyState(),
      ...parsed,
      history: Array.isArray(parsed.history) ? parsed.history : [],
      batches: Array.isArray(parsed.batches) ? parsed.batches : [],
    };
  } catch {
    return emptyState();
  }
}

/** Записать состояние атомарно: панель не должна увидеть половину JSON. */
export async function writeState(root: string, state: DoctorState): Promise<void> {
  const absolute = join(root, STATE_FILE);
  await mkdir(dirname(absolute), { recursive: true });
  state.updatedAt = new Date().toISOString();
  const temporary = `${absolute}.tmp-${randomBytes(4).toString("hex")}`;
  await writeFile(temporary, `${JSON.stringify(state, null, 2)}\n`, "utf8");
  const { rename } = await import("node:fs/promises");
  await rename(temporary, absolute);
}

/** Снимок git: ветка, коммит, грязность. Без git — «нет данных». */
export function gitSnapshot(root: string): GitSnapshot {
  const run = (args: string[]): string => {
    const result = spawnSync("git", args, { cwd: root, encoding: "utf8" });
    return result.status === 0 ? (result.stdout ?? "").trim() : "";
  };
  const branch = run(["rev-parse", "--abbrev-ref", "HEAD"]) || "нет данных";
  const head = run(["rev-parse", "--short", "HEAD"]) || "нет данных";
  const status = run(["status", "--porcelain"]);
  return { branch, head, dirty: status !== "" };
}

/** Листинг итераций: от свежих к старым. */
export async function listIterations(root: string): Promise<string[]> {
  try {
    const entries = await readdir(join(root, ITERATIONS_DIR));
    return entries
      .filter((entry) => entry.endsWith(".json"))
      .map((entry) => entry.slice(0, -".json".length))
      .sort()
      .reverse();
  } catch {
    return [];
  }
}

/** Прочитать итерацию по id. */
export async function readIteration(root: string, id: string): Promise<Iteration | null> {
  const text = await readFileOrNull(root, `${ITERATIONS_DIR}/${id}.json`);
  if (text === null) return null;
  try {
    return JSON.parse(text) as Iteration;
  } catch {
    return null;
  }
}

/* ------------------------------------------------------------------ скан */

/** Одна итерация: проверки + правила, запись отчёта и состояния. */
export async function scan(root: string, options: ScanOptions = {}): Promise<Iteration> {
  const startedAt = Date.now();
  const createdAt = new Date(startedAt).toISOString();
  const checks = await runChecks(root, {
    only: options.only,
    skip: options.skip,
    onStart: options.onCheckStart,
    onDone: options.onCheckDone,
  });

  const staticResult = await runStaticFindings(root);
  const findings: Finding[] = [...staticResult.findings];

  if (options.skipTs !== true) {
    const projects: TsProjectSpec[] = [];
    if (existsSync(join(root, "tsconfig.json"))) projects.push({ configPath: "tsconfig.json", label: "корневой проект" });
    if (existsSync(join(root, "apps/web/tsconfig.json"))) projects.push({ configPath: "apps/web/tsconfig.json", label: "приложение" });
    if (projects.length > 0) {
      const analysis = analyzeTypescript(root, projects, trackedFiles(root));
      findings.push(...analysis.unusedImports, ...analysis.letConst);
    }
  }

  for (const check of checks) {
    if (check.status !== "fail" && check.status !== "error") continue;
    findings.push({
      id: findingId("check", check.id, 0, check.summary),
      rule: "check",
      title: `Проверка «${check.label}» падает`,
      detail: `${check.summary}\n\n${check.outputTail.split("\n").slice(-12).join("\n")}`,
      recommendation:
        "Открой лог запуска, почини причину падения и прогони итерацию заново. Пока проверка красная, автоправки применять нельзя: они не докажут безопасность.",
      severity: "critical",
      category: "checks",
      checkId: check.id,
      fixable: false,
    });
  }

  const sorted = sortFindings(findings);
  const state = await readState(root);
  const project = state.project !== "" ? state.project : await detectProject(root);
  const id = iterationId();
  const reportPath = `${ITERATIONS_DIR}/${id}.md`;
  const iteration: Iteration = {
    id,
    project,
    ...(process.env.AGENT_CONSOLE_RUN_ID ? { runId: process.env.AGENT_CONSOLE_RUN_ID } : {}),
    createdAt,
    durationMs: Date.now() - startedAt,
    root,
    node: process.version,
    git: gitSnapshot(root),
    checks,
    findings: sorted,
    summary: summarize(sorted, checks),
    reportPath,
  };

  await mkdir(join(root, ITERATIONS_DIR), { recursive: true });
  await writeFile(join(root, ITERATIONS_DIR, `${id}.json`), `${JSON.stringify(iteration, null, 2)}\n`, "utf8");
  await writeFile(join(root, reportPath), buildReport(iteration, state.batches, project), "utf8");

  const historyEntry: HistoryEntry = {
    id,
    createdAt,
    verdict: iteration.summary.verdict,
    findings: iteration.findings.length,
    fixable: iteration.summary.fixable,
    checksPass: checks.filter((check) => check.status === "pass").length,
    checksFail: checks.filter((check) => check.status === "fail" || check.status === "error").length,
  };
  state.project = project;
  state.lastIteration = iteration;
  state.history = [historyEntry, ...state.history].slice(0, 20);
  await writeState(root, state);
  await pruneIterations(root, 20);
  return iteration;
}

async function detectProject(root: string): Promise<string> {
  const manifest = await readFileOrNull(root, "agent-console.json");
  if (manifest !== null) {
    try {
      const parsed = JSON.parse(manifest) as { project?: unknown };
      if (typeof parsed.project === "string") return parsed.project;
    } catch {
      // Манифест с ошибкой — имя проекта остаётся пустым.
    }
  }
  return path.basename(root);
}

async function pruneIterations(root: string, keep: number): Promise<void> {
  const ids = await listIterations(root);
  for (const id of ids.slice(keep)) {
    await rm(join(root, ITERATIONS_DIR, `${id}.json`), { force: true });
    await rm(join(root, ITERATIONS_DIR, `${id}.md`), { force: true });
  }
}

function iterationId(): string {
  const now = new Date();
  const stamp = `${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, "0")}${String(now.getDate()).padStart(2, "0")}-${String(now.getHours()).padStart(2, "0")}${String(now.getMinutes()).padStart(2, "0")}`;
  return `it-${stamp}-${randomBytes(2).toString("hex")}`;
}

function batchId(): string {
  return `bt-${Date.now().toString(36)}-${randomBytes(2).toString("hex")}`;
}

/* ------------------------------------------------------------- применение */

/**
 * Подготовить правки, не записывая файлы.
 * Проверяет, что итерация не устарела: хеш каждого файла совпадает с тем,
 * что был на скане.
 */
export async function planFixes(
  root: string,
  iteration: Iteration,
  findings: Finding[],
): Promise<{ ok: true; planned: PlannedFix[] } | { ok: false; error: string }> {
  const byFile = new Map<string, { findingIds: string[]; ops: { start: number; end: number; text: string }[]; before: string; hash: string }[]>();
  for (const finding of findings) {
    if (!finding.fixable || finding.fix === undefined) continue;
    const fix = finding.fix;
    const current = await readFileOrNull(root, fix.file);
    if (current === null) return { ok: false, error: `файл ${fix.file} исчез после проверки` };
    if (hashOf(current) !== fix.contentHash) {
      return { ok: false, error: `файл ${fix.file} изменился после итерации ${iteration.id}. Прогони проверку заново.` };
    }
    const bucket = byFile.get(fix.file) ?? [];
    bucket.push({ findingIds: [finding.id], ops: fix.ops, before: current, hash: fix.contentHash });
    byFile.set(fix.file, bucket);
  }

  const planned: PlannedFix[] = [];
  for (const [file, parts] of byFile) {
    const before = parts[0]?.before ?? "";
    const ops = parts.flatMap((part) => part.ops);
    const applied = applyOps(before, ops);
    if (!applied.ok) return { ok: false, error: `${file}: ${applied.error}` };
    planned.push({ file, findingIds: parts.flatMap((part) => part.findingIds), before, after: applied.text });
  }
  return { ok: true, planned };
}

/** Применить выбранные находки; при падении проверок вернуть файлы. */
export async function applyFindings(root: string, options: ApplyOptions): Promise<ApplyResult> {
  const state = await readState(root);
  const iteration = options.iterationId === undefined ? state.lastIteration : await readIteration(root, options.iterationId);
  if (iteration === null) {
    return { ok: false, batch: null, reason: "Итерации нет: сначала прогони проверку (doctor:scan).", planned: [] };
  }

  const fixable = iteration.findings.filter((finding) => finding.fixable);
  const wanted = options.all === true ? fixable : fixable.filter((finding) => (options.findingIds ?? []).includes(finding.id));
  if (wanted.length === 0) {
    const rejected = (options.findingIds ?? []).filter((id) => !fixable.some((finding) => finding.id === id));
    const reason =
      rejected.length > 0
        ? `Эти находки чинятся вручную: ${rejected.join(", ")}. Автоправка для них не предусмотрена.`
        : "Ничего не выбрано: отметь хотя бы одну авто-правку или передай --all.";
    return { ok: false, batch: null, reason, planned: [] };
  }

  const plan = await planFixes(root, iteration, wanted);
  if (!plan.ok) return { ok: false, batch: null, reason: plan.error, planned: [] };
  if (options.dryRun === true) {
    return { ok: true, batch: null, reason: "Пробный прогон: файлы не изменены.", planned: plan.planned };
  }

  const id = batchId();
  const restoreDir = toPosix(join(BACKUPS_DIR, id));
  const files = plan.planned.map((entry) => entry.file);
  const stats = plan.planned.reduce(
    (accumulator, entry) => {
      const delta = diffStats(entry.before, entry.after);
      return { added: accumulator.added + delta.added, removed: accumulator.removed + delta.removed };
    },
    { added: 0, removed: 0 },
  );

  /* Бэкап до записи: любая ошибка ниже вернёт файлы. */
  for (const entry of plan.planned) {
    const backupPath = join(root, restoreDir, "files", entry.file);
    await mkdir(dirname(backupPath), { recursive: true });
    await writeFile(backupPath, entry.before, "utf8");
  }

  try {
    for (const entry of plan.planned) {
      await writeFile(join(root, entry.file), entry.after, "utf8");
    }
  } catch (error) {
    await restoreFiles(root, restoreDir, files);
    const batch = buildBatch({
      id,
      iterationId: iteration.id,
      findingIds: wanted.map((finding) => finding.id),
      files,
      status: "apply-failed",
      reason: `Не удалось записать файлы: ${error instanceof Error ? error.message : String(error)}. Файлы восстановлены.`,
      checksAfter: [],
      restoreDir,
      stats,
      afterHashes: {},
    });
    await pushBatch(root, state, batch);
    return { ok: false, batch, reason: batch.reason, planned: plan.planned };
  }

  const checksAfter = options.skipChecks === true ? [] : await runChecks(root);
  const failed = checksAfter.filter((check) => check.status === "fail" || check.status === "error");
  if (hasFailures(checksAfter)) {
    await restoreFiles(root, restoreDir, files);
    const batch = buildBatch({
      id,
      iterationId: iteration.id,
      findingIds: wanted.map((finding) => finding.id),
      files,
      status: "rolled-back",
      reason: `Правка сломала проверки (${failed.map((check) => check.label).join(", ")}). Файлы восстановлены автоматически.`,
      checksAfter,
      restoreDir,
      stats,
      afterHashes: {},
    });
    await pushBatch(root, state, batch);
    return { ok: false, batch, reason: batch.reason, planned: plan.planned };
  }

  const afterHashes: Record<string, string> = {};
  for (const entry of plan.planned) afterHashes[entry.file] = hashOf(entry.after);
  const batch = buildBatch({
    id,
    iterationId: iteration.id,
    findingIds: wanted.map((finding) => finding.id),
    files,
    status: "applied",
    reason: checksAfter.length === 0 ? "Проверки пропущены (--skip-checks)." : "Проверки после правки прошли.",
    checksAfter,
    restoreDir,
    stats,
    afterHashes,
  });
  await pushBatch(root, state, batch);
  return { ok: true, batch, reason: batch.reason, planned: plan.planned };
}

function buildBatch(input: Omit<Batch, "createdAt">): Batch {
  const runId = process.env.AGENT_CONSOLE_RUN_ID;
  return { ...input, createdAt: new Date().toISOString(), ...(runId ? { runId } : {}) };
}

async function pushBatch(root: string, state: DoctorState, batch: Batch): Promise<void> {
  state.batches = [batch, ...state.batches].slice(0, 30);
  await writeState(root, state);
}

async function restoreFiles(root: string, restoreDir: string, files: string[]): Promise<void> {
  for (const file of files) {
    const backup = await readFile(join(root, restoreDir, "files", file), "utf8");
    await writeFile(join(root, file), backup, "utf8");
  }
}

/* ----------------------------------------------------------------- откат */

/** Вернуть файлы пачки к состоянию до правки. */
export async function rollback(root: string, options: RollbackOptions = {}): Promise<RollbackResult> {
  const state = await readState(root);
  const batch =
    options.batchId === undefined
      ? state.batches.find((entry) => entry.status === "applied")
      : state.batches.find((entry) => entry.id === options.batchId);
  if (batch === undefined) {
    return {
      ok: false,
      batch: null,
      reason: options.batchId === undefined ? "Нет применённых пачек: откатывать нечего." : `Пачка ${options.batchId} не найдена.`,
    };
  }
  if (batch.status === "rolled-back") {
    return { ok: false, batch, reason: `Пачка ${batch.id} уже откачена.` };
  }

  if (options.force !== true) {
    for (const file of batch.files) {
      const current = await readFileOrNull(root, file);
      if (current === null) {
        return { ok: false, batch, reason: `Файл ${file} удалён после правки: откат вернёт его, но это уже ручное решение.` };
      }
      const expected = batch.afterHashes[file];
      if (expected !== undefined && hashOf(current) !== expected) {
        return {
          ok: false,
          batch,
          reason: `Файл ${file} изменился после правки. Откат затрёт новые изменения — запусти с --force, если это осознанно.`,
        };
      }
    }
  }

  await restoreFiles(root, batch.restoreDir, batch.files);
  const checksAfter = options.skipChecks === true ? [] : await runChecks(root);
  const failed = checksAfter.filter((check) => check.status === "fail" || check.status === "error");
  batch.status = "rolled-back";
  batch.rolledBackAt = new Date().toISOString();
  batch.checksAfter = checksAfter;
  batch.reason =
    failed.length === 0
      ? `${batch.reason} Откат вручную: файлы вернулись к состоянию до правки.`
      : `${batch.reason} Откат вручную, но проверки красные: ${failed.map((check) => check.label).join(", ")}.`;
  await writeState(root, state);
  return { ok: failed.length === 0, batch, reason: batch.reason };
}

/* --------------------------------------------------------------- отчёты */

/** Пересобрать markdown-отчёт последней итерации. */
export async function rebuildReport(root: string): Promise<{ reportPath: string | null; reason: string }> {
  const state = await readState(root);
  if (state.lastIteration === null) return { reportPath: null, reason: "Итераций ещё не было." };
  await writeFile(join(root, state.lastIteration.reportPath), buildReport(state.lastIteration, state.batches, state.project), "utf8");
  return { reportPath: state.lastIteration.reportPath, reason: "Отчёт обновлён." };
}

export { consoleSummary };
