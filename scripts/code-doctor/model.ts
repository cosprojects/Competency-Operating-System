/**
 * Модель Code Doctor: находки, проверки, итерации и состояние.
 *
 * `.agent-doctor/state.json` — единственный контракт между CLI и панелью
 * «Агенты проекта»: панель читает состояние и запускает команды агента, а
 * правки выбирает человек. Меняется схема — меняется и панель, поэтому версия
 * состояния зафиксирована.
 */
import { createHash } from "node:crypto";

export const STATE_VERSION = 1;
export const STATE_DIR = ".agent-doctor";
export const ITERATIONS_DIR = `${STATE_DIR}/iterations`;
export const BACKUPS_DIR = `${STATE_DIR}/backups`;
export const STATE_FILE = `${STATE_DIR}/state.json`;

export type Severity = "critical" | "high" | "medium" | "low";
export type Category =
  | "checks"
  | "bugs"
  | "security"
  | "refactor"
  | "performance"
  | "quality"
  | "docs"
  | "structure"
  | "format";
export type CheckStatus = "pass" | "fail" | "skip" | "error";
export type Verdict = "green" | "attention" | "critical";

/** Результат одной проверки: команда, код возврата, хвост вывода. */
export interface CheckResult {
  id: string;
  label: string;
  status: CheckStatus;
  durationMs: number;
  summary: string;
  outputTail: string;
}

/** Атомарная правка файла по смещениям, снятым на итерации. */
export interface FixOp {
  start: number;
  end: number;
  text: string;
}

/** Правка привязана к содержимому файла: устаревший scan не применяется. */
export interface FindingFix {
  file: string;
  contentHash: string;
  ops: FixOp[];
}

/** Пара «было → станет» для предпросмотра в панели. */
export interface FixPreview {
  before: string;
  after: string;
}

export interface Finding {
  /** Стабильный id: по нему панель выбирает, что чинить. */
  id: string;
  rule: string;
  title: string;
  detail: string;
  recommendation: string;
  severity: Severity;
  category: Category;
  file?: string;
  line?: number;
  /** Автоправка есть и применима; иначе правка требует решения человека. */
  fixable: boolean;
  fix?: FindingFix;
  preview?: FixPreview;
  /** Для падений проверок — какой check упал. */
  checkId?: string;
}

export interface FindingSummary {
  total: number;
  fixable: number;
  bySeverity: Record<Severity, number>;
  byCategory: Record<string, number>;
  verdict: Verdict;
}

export interface GitSnapshot {
  branch: string;
  head: string;
  dirty: boolean;
}

export interface Iteration {
  id: string;
  /** Имя проекта на момент итерации: попадает в заголовок отчёта. */
  project: string;
  /** Запуск панели, если итерация стартовала из неё: по нему открывается лог. */
  runId?: string;
  createdAt: string;
  durationMs: number;
  root: string;
  node: string;
  git: GitSnapshot;
  checks: CheckResult[];
  findings: Finding[];
  summary: FindingSummary;
  reportPath: string;
}

export type BatchStatus = "applied" | "rolled-back" | "apply-failed";

/** Пачка правок: что применили, какие файлы затронули, как откатить. */
export interface Batch {
  id: string;
  /** Запуск панели, если правка применялась из неё: по нему открывается лог. */
  runId?: string;
  createdAt: string;
  iterationId: string;
  findingIds: string[];
  files: string[];
  status: BatchStatus;
  reason: string;
  checksAfter: CheckResult[];
  restoreDir: string;
  stats: { added: number; removed: number };
  /** Хеши после применения: откат не затрёт более новые правки. */
  afterHashes: Record<string, string>;
  rolledBackAt?: string;
}

/** Короткая запись истории для панели. */
export interface HistoryEntry {
  id: string;
  createdAt: string;
  verdict: Verdict;
  findings: number;
  fixable: number;
  checksPass: number;
  checksFail: number;
}

export interface DoctorState {
  version: number;
  project: string;
  updatedAt: string;
  lastIteration: Iteration | null;
  history: HistoryEntry[];
  batches: Batch[];
}

export const SEVERITY_ORDER: Record<Severity, number> = {
  critical: 0,
  high: 1,
  medium: 2,
  low: 3,
};

export const SEVERITY_LABEL: Record<Severity, string> = {
  critical: "критично",
  high: "важно",
  medium: "средне",
  low: "мелко",
};

export const CATEGORY_LABEL: Record<Category, string> = {
  checks: "проверки",
  bugs: "ошибки",
  security: "безопасность",
  refactor: "рефакторинг",
  performance: "производительность",
  quality: "качество кода",
  docs: "документация",
  structure: "структура",
  format: "форматирование",
};

export const CHECK_LABEL: Record<string, string> = {
  typecheck: "Типы корневого проекта",
  "web-typecheck": "Типы приложения",
  test: "Тесты",
  copy: "Тексты интерфейса",
};

export function sha256(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

/** Id находки стабилен между прогонами: правило + место + заголовок. */
export function findingId(rule: string, file: string | undefined, line: number | undefined, title: string): string {
  const seed = `${rule}|${file ?? ""}|${line ?? 0}|${title}`;
  return `f-${sha256(seed).slice(0, 10)}`;
}

export function emptySummary(): FindingSummary {
  return {
    total: 0,
    fixable: 0,
    bySeverity: { critical: 0, high: 0, medium: 0, low: 0 },
    byCategory: {},
    verdict: "green",
  };
}

export function summarize(findings: Finding[], checks: CheckResult[]): FindingSummary {
  const summary = emptySummary();
  summary.total = findings.length;
  for (const finding of findings) {
    summary.bySeverity[finding.severity] += 1;
    summary.byCategory[finding.category] = (summary.byCategory[finding.category] ?? 0) + 1;
    if (finding.fixable) summary.fixable += 1;
  }
  const failed = checks.filter((check) => check.status === "fail" || check.status === "error");
  if (failed.length > 0 || summary.bySeverity.critical > 0) summary.verdict = "critical";
  else if (findings.length > 0) summary.verdict = "attention";
  else summary.verdict = "green";
  return summary;
}

export function sortFindings(findings: Finding[]): Finding[] {
  return [...findings].sort((left, right) => {
    const bySeverity = SEVERITY_ORDER[left.severity] - SEVERITY_ORDER[right.severity];
    if (bySeverity !== 0) return bySeverity;
    const byFile = (left.file ?? "").localeCompare(right.file ?? "");
    if (byFile !== 0) return byFile;
    return (left.line ?? 0) - (right.line ?? 0);
  });
}

export function countBy<T>(items: T[], key: (item: T) => string): Record<string, number> {
  const result: Record<string, number> = {};
  for (const item of items) {
    const value = key(item);
    result[value] = (result[value] ?? 0) + 1;
  }
  return result;
}

export function formatDuration(ms: number): string {
  if (ms < 1000) return `${Math.round(ms)} мс`;
  const seconds = ms / 1000;
  if (seconds < 60) return `${seconds.toFixed(1)} с`;
  const minutes = Math.floor(seconds / 60);
  return `${minutes} мин ${Math.round(seconds - minutes * 60)} с`;
}

export function truncate(value: string, limit: number): string {
  if (value.length <= limit) return value;
  return `${value.slice(0, limit)}…`;
}
