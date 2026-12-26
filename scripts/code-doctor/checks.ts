/**
 * Проверки Code Doctor: команды проекта вроде `npm run typecheck`.
 *
 * Проверка — это не «мнение», а факт: код возврата плюс хвост вывода. Хвост
 * показывается в отчёте, поэтому после падения не нужно искать лог запуска.
 */
import { spawn } from "node:child_process";
import type { CheckResult, CheckStatus } from "./model.ts";

export interface CheckSpec {
  id: string;
  label: string;
  argv: string[];
  timeoutMs: number;
}

/** Проверки по умолчанию: быстрые и без записи в репозиторий. */
export const DEFAULT_CHECKS: CheckSpec[] = [
  { id: "typecheck", label: "Типы корневого проекта", argv: ["npm", "run", "typecheck"], timeoutMs: 180_000 },
  { id: "web-typecheck", label: "Типы приложения", argv: ["npm", "--workspace", "apps/web", "run", "typecheck"], timeoutMs: 300_000 },
  { id: "test", label: "Тесты", argv: ["npm", "test"], timeoutMs: 900_000 },
  { id: "copy", label: "Тексты интерфейса", argv: ["npm", "run", "copy:check"], timeoutMs: 120_000 },
];

export interface ProcessOutcome {
  code: number | null;
  stdout: string;
  stderr: string;
  timedOut: boolean;
  durationMs: number;
  spawnError: string | null;
}

const MAX_OUTPUT = 2 * 1024 * 1024;

/**
 * Запустить команду проекта и дождаться кода возврата.
 * @param root - корень workspace.
 * @param argv - команда и аргументы.
 * @param timeoutMs - предел ожидания.
 */
export function runProcess(root: string, argv: string[], timeoutMs: number): Promise<ProcessOutcome> {
  return new Promise((resolve) => {
    const startedAt = Date.now();
    const child = spawn(argv[0] ?? "npm", argv.slice(1), {
      cwd: root,
      env: { ...process.env, NO_COLOR: "1", FORCE_COLOR: "0", CI: process.env.CI ?? "1" },
      stdio: ["ignore", "pipe", "pipe"],
    });
    let stdout = "";
    let stderr = "";
    let settled = false;
    const finish = (outcome: Omit<ProcessOutcome, "durationMs">): void => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve({ ...outcome, durationMs: Date.now() - startedAt });
    };
    const timer = setTimeout(() => {
      child.kill("SIGKILL");
      finish({ code: null, stdout, stderr, timedOut: true, spawnError: null });
    }, timeoutMs);
    child.stdout?.on("data", (chunk: Buffer) => {
      if (stdout.length < MAX_OUTPUT) stdout += chunk.toString("utf8");
    });
    child.stderr?.on("data", (chunk: Buffer) => {
      if (stderr.length < MAX_OUTPUT) stderr += chunk.toString("utf8");
    });
    child.on("error", (error) => {
      finish({ code: null, stdout, stderr, timedOut: false, spawnError: error.message });
    });
    child.on("close", (code) => {
      finish({ code, stdout, stderr, timedOut: false, spawnError: null });
    });
  });
}

/** Хвост вывода для отчёта: последние строки без шума npm-заголовков. */
export function tailOf(value: string, limit = 3000): string {
  const trimmed = value.trim();
  if (trimmed.length <= limit) return trimmed;
  return `…${trimmed.slice(trimmed.length - limit)}`;
}

function compactLines(value: string, limit: number): string {
  const lines = value
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line !== "" && !line.startsWith("> "));
  return lines.slice(-limit).join("\n");
}

function summaryOf(spec: CheckSpec, outcome: ProcessOutcome, combined: string): string {
  if (outcome.spawnError !== null) return `не удалось запустить: ${outcome.spawnError}`;
  if (outcome.timedOut) return "проверка не уложилась в лимит времени";
  if (outcome.code === 0) {
    if (spec.id === "test") {
      const tests = /ℹ tests (\d+)/.exec(combined)?.[1];
      const failed = /ℹ fail (\d+)/.exec(combined)?.[1];
      if (tests !== undefined) return `${tests} тестов, ${failed ?? "0"} упало`;
    }
    if (spec.id === "copy") {
      return /ошибок нет/.test(combined) ? "ошибок нет, только предупреждения" : "замечаний нет";
    }
    if (spec.id.endsWith("typecheck")) return "ошибок типов нет";
    return "команда завершилась успешно";
  }
  const errors = combined.match(/error TS\d+/g) ?? [];
  if (errors.length > 0) return `${errors.length} ошибок типов: ${[...new Set(errors)].slice(0, 3).join(", ")}`;
  const first = compactLines(combined, 1);
  return first === "" ? `код возврата ${String(outcome.code)}` : `код ${String(outcome.code)}: ${first.slice(0, 160)}`;
}

/** Выполнить одну проверку. */
export async function runCheck(root: string, spec: CheckSpec): Promise<CheckResult> {
  const outcome = await runProcess(root, spec.argv, spec.timeoutMs);
  const combined = `${outcome.stdout}\n${outcome.stderr}`;
  let status: CheckStatus = "pass";
  if (outcome.spawnError !== null) status = "error";
  else if (outcome.timedOut) status = "error";
  else if (outcome.code !== 0) status = "fail";
  return {
    id: spec.id,
    label: spec.label,
    status,
    durationMs: outcome.durationMs,
    summary: summaryOf(spec, outcome, combined),
    outputTail: tailOf(combined),
  };
}

export interface RunChecksOptions {
  only?: string[];
  skip?: string[];
  specs?: CheckSpec[];
  onStart?: (spec: CheckSpec) => void;
  onDone?: (result: CheckResult) => void;
}

/**
 * Выполнить проверки по порядку.
 * @param root - корень workspace.
 * @param options - фильтры и обратные вызовы для прогресса.
 */
export async function runChecks(root: string, options: RunChecksOptions = {}): Promise<CheckResult[]> {
  const specs = options.specs ?? DEFAULT_CHECKS;
  const results: CheckResult[] = [];
  for (const spec of specs) {
    if (options.only !== undefined && options.only.length > 0 && !options.only.includes(spec.id)) continue;
    if (options.skip !== undefined && options.skip.includes(spec.id)) continue;
    options.onStart?.(spec);
    const result = await runCheck(root, spec);
    options.onDone?.(result);
    results.push(result);
  }
  return results;
}

/** Хоть одна проверка упала или не запустилась. */
export function hasFailures(checks: CheckResult[]): boolean {
  return checks.some((check) => check.status === "fail" || check.status === "error");
}

/** Человеческая строка про проверку для консоли. */
export function checkLine(check: CheckResult): string {
  const mark = check.status === "pass" ? "ok  " : check.status === "fail" ? "FAIL" : "ERR ";
  return `${mark} ${check.label} — ${check.summary}`;
}
