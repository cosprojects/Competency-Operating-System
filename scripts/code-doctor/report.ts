/**
 * Отчёт Code Doctor: markdown-файл итерации и консольная сводка.
 *
 * Отчёт адресован человеку: что проверили, что нашли, что чинится автоматом,
 * а что требует решения. Значения секретов сюда не попадают.
 */
import type { Batch, CheckResult, DoctorState, Finding, Iteration, Severity } from "./model.ts";
import {
  CATEGORY_LABEL,
  SEVERITY_LABEL,
  SEVERITY_ORDER,
  formatDuration,
  truncate,
} from "./model.ts";

const VERDICT_LABEL: Record<string, string> = {
  green: "чисто",
  attention: "есть замечания",
  critical: "нужна правка",
};

const STATUS_LABEL: Record<string, string> = {
  pass: "ок",
  fail: "падение",
  error: "ошибка",
  skip: "пропущено",
  applied: "применена",
  "rolled-back": "откачена",
  "apply-failed": "не применилась",
};

function escapeCell(value: string): string {
  return value.replace(/\|/g, "\\|").replace(/\n/g, " ");
}

function formatDate(iso: string): string {
  const date = new Date(iso);
  return date.toLocaleString("ru-RU", { day: "2-digit", month: "long", hour: "2-digit", minute: "2-digit" });
}

function checksTable(checks: CheckResult[]): string[] {
  const lines = ["| Проверка | Статус | Время | Итог |", "| --- | --- | --- | --- |"];
  for (const check of checks) {
    lines.push(
      `| ${escapeCell(check.label)} | ${STATUS_LABEL[check.status] ?? check.status} | ${formatDuration(check.durationMs)} | ${escapeCell(check.summary)} |`,
    );
  }
  return lines;
}

function findingsTable(findings: Finding[]): string[] {
  const lines = ["| Серьёзность | Категория | Место | Что не так | Правка |", "| --- | --- | --- | --- | --- |"];
  for (const finding of findings) {
    const place = finding.file === undefined ? "—" : finding.line === undefined ? finding.file : `${finding.file}:${finding.line}`;
    lines.push(
      `| ${SEVERITY_LABEL[finding.severity]} | ${CATEGORY_LABEL[finding.category] ?? finding.category} | ${escapeCell(place)} | ${escapeCell(finding.title)} | ${finding.fixable ? "авто" : "вручную"} |`,
    );
  }
  return lines;
}

function recommendations(findings: Finding[]): string[] {
  const lines: string[] = [];
  const sorted = [...findings].sort((left, right) => SEVERITY_ORDER[left.severity] - SEVERITY_ORDER[right.severity]);
  sorted.forEach((finding, index) => {
    const place = finding.file === undefined ? "" : ` (${finding.file}${finding.line === undefined ? "" : `:${finding.line}`})`;
    lines.push(`${index + 1}. **${finding.title}**${place} — ${finding.recommendation} *(${finding.fixable ? "автоправка" : "ручная"})*`);
  });
  return lines;
}

function batchesTable(batches: Batch[]): string[] {
  if (batches.length === 0) return ["Пачек правок ещё не было."];
  const lines = ["| Пачка | Статус | Находки | Файлы | Что вышло |", "| --- | --- | --- | --- | --- |"];
  for (const batch of batches) {
    lines.push(
      `| \`${batch.id}\` · ${formatDate(batch.createdAt)} | ${STATUS_LABEL[batch.status] ?? batch.status} | ${batch.findingIds.length} | ${batch.files.length} | ${escapeCell(batch.reason || "проверки прошли")} |`,
    );
  }
  return lines;
}

function severityLine(findings: Finding[]): string {
  const counts = new Map<Severity, number>();
  for (const finding of findings) counts.set(finding.severity, (counts.get(finding.severity) ?? 0) + 1);
  const parts = (["critical", "high", "medium", "low"] as Severity[])
    .filter((severity) => (counts.get(severity) ?? 0) > 0)
    .map((severity) => `${SEVERITY_LABEL[severity]}: ${counts.get(severity)}`);
  return parts.length === 0 ? "находок нет" : parts.join(", ");
}

/** Полный markdown-отчёт итерации. */
export function buildReport(iteration: Iteration, batches: Batch[], project = ""): string {
  const dirty = iteration.git.dirty ? ", есть незакоммиченные изменения" : "";
  const name = project !== "" ? project : iteration.project !== "" ? iteration.project : "проект";
  const lines: string[] = [];
  lines.push(`# Отчёт проверки кода — ${name}`);
  lines.push("");
  lines.push(`Итерация \`${iteration.id}\` от ${formatDate(iteration.createdAt)}. Вердикт: **${VERDICT_LABEL[iteration.summary.verdict] ?? iteration.summary.verdict}**.`);
  lines.push("");
  lines.push(
    `Длительность ${formatDuration(iteration.durationMs)}. Node ${iteration.node}, ветка \`${iteration.git.branch}\`, коммит \`${iteration.git.head}\`${dirty}.`,
  );
  lines.push("");
  lines.push("## Что проверено");
  lines.push("");
  lines.push(...checksTable(iteration.checks));
  lines.push("");
  lines.push("## Находки");
  lines.push("");
  lines.push(`Всего ${iteration.findings.length}, из них ${iteration.summary.fixable} чинятся автоматом. ${severityLine(iteration.findings)}.`);
  lines.push("");
  if (iteration.findings.length === 0) {
    lines.push("Находок нет: проверки и статический разбор чистые.");
  } else {
    lines.push(...findingsTable(iteration.findings));
  }
  lines.push("");
  lines.push("## Рекомендации");
  lines.push("");
  if (iteration.findings.length === 0) {
    lines.push("—");
  } else {
    lines.push(...recommendations(iteration.findings));
  }
  lines.push("");
  lines.push("## Автоправки и откаты");
  lines.push("");
  lines.push(...batchesTable(batches));
  lines.push("");
  lines.push("## Следующий шаг");
  lines.push("");
  if (iteration.summary.fixable > 0) {
    lines.push(`- В панели «Агенты проекта» → «Проверка кода» отметь автоправки и запусти «Починить выбранное». Если проверки после правки упадут, файлы вернутся сами.`);
  }
  const manual = iteration.findings.filter((finding) => !finding.fixable);
  if (manual.length > 0) {
    lines.push(`- ${manual.length} находок требуют решения человека: начни с серьёзности «${SEVERITY_LABEL[manual[0]?.severity ?? "low"]}».`);
  }
  if (iteration.summary.fixable === 0 && manual.length === 0) {
    lines.push("- Держи ритм: следующая итерация покажет, не появились ли новые замечания.");
  }
  lines.push("");
  return lines.join("\n");
}

/** Консольная сводка после итерации. */
export function consoleSummary(iteration: Iteration): string {
  const lines: string[] = [];
  lines.push(`Проверка кода: ${VERDICT_LABEL[iteration.summary.verdict] ?? iteration.summary.verdict} (${iteration.id}, ${formatDuration(iteration.durationMs)})`);
  for (const check of iteration.checks) {
    const mark = check.status === "pass" ? "ok  " : check.status === "fail" ? "FAIL" : "ERR ";
    lines.push(`  ${mark} ${check.label} — ${check.summary}`);
  }
  lines.push(`Находки: ${iteration.findings.length}, авто-правок: ${iteration.summary.fixable}. ${severityLine(iteration.findings)}`);
  const top = iteration.findings.slice(0, 5);
  for (const finding of top) {
    const place = finding.file === undefined ? "" : ` — ${finding.file}:${finding.line ?? 1}`;
    lines.push(`  · ${finding.title}${place}`);
  }
  if (iteration.findings.length > top.length) lines.push(`  · ещё ${iteration.findings.length - top.length}…`);
  lines.push(`Отчёт: ${iteration.reportPath}`);
  return lines.join("\n");
}

/** Короткая строка про пачку для консоли. */
export function batchLine(batch: Batch): string {
  return `${batch.id}: ${STATUS_LABEL[batch.status] ?? batch.status} — ${batch.findingIds.length} находок в ${batch.files.length} файлах. ${truncate(batch.reason, 200)}`;
}

export function stateSummary(state: DoctorState): string[] {
  const lines: string[] = [];
  if (state.lastIteration === null) {
    lines.push("Итераций ещё не было. Запусти `npm run doctor:scan`.");
    return lines;
  }
  lines.push(`Последняя итерация: ${state.lastIteration.id} (${formatDate(state.lastIteration.createdAt)}), вердикт: ${VERDICT_LABEL[state.lastIteration.summary.verdict] ?? state.lastIteration.summary.verdict}.`);
  lines.push(`Находки: ${state.lastIteration.findings.length}, авто-правок: ${state.lastIteration.summary.fixable}.`);
  const applied = state.batches.filter((batch) => batch.status === "applied");
  const rolledBack = state.batches.filter((batch) => batch.status === "rolled-back");
  lines.push(`Пачки правок: ${applied.length} применено, ${rolledBack.length} откачено, всего ${state.batches.length}.`);
  return lines;
}
