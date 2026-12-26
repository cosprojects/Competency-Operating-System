#!/usr/bin/env node
/**
 * CLI агента проверки кода.
 *
 *   npm run doctor:scan
 *   npm run doctor:apply -- --all
 *   npm run doctor:apply -- --findings f-1,f-2
 *   npm run doctor:rollback -- --last
 *   npm run doctor:report
 *   npm run doctor:state
 *
 * Команды пишут состояние в `.agent-doctor/`: его читает вкладка «Проверка
 * кода» в панели «Агенты проекта», а правки выбирает человек.
 */
import { existsSync } from "node:fs";
import { applyFindings, readState, rebuildReport, rollback, scan } from "./engine.ts";
import { batchLine, consoleSummary, stateSummary } from "./report.ts";
import type { Batch, Iteration } from "./model.ts";
import { CATEGORY_LABEL, SEVERITY_LABEL, formatDuration } from "./model.ts";

interface Flags {
  positionals: string[];
  values: Map<string, string>;
  booleans: Set<string>;
}

const VALUE_FLAGS = new Set(["iteration", "findings", "batch", "only", "skip", "severity", "rule"]);
const BOOLEAN_FLAGS = new Set(["all", "dry-run", "skip-checks", "force", "last", "json", "help", "no-ts", "quiet"]);

function parseFlags(argv: string[]): Flags {
  const positionals: string[] = [];
  const values = new Map<string, string>();
  const booleans = new Set<string>();
  for (let index = 0; index < argv.length; index += 1) {
    const token = argv[index];
    if (token === undefined) continue;
    if (token === "--") continue;
    if (!token.startsWith("--")) {
      positionals.push(token);
      continue;
    }
    const body = token.slice(2);
    const equals = body.indexOf("=");
    const name = equals >= 0 ? body.slice(0, equals) : body;
    if (VALUE_FLAGS.has(name)) {
      const inline = equals >= 0 ? body.slice(equals + 1) : undefined;
      const next = inline ?? argv[index + 1];
      if (inline === undefined) index += 1;
      values.set(name, next ?? "");
      continue;
    }
    if (BOOLEAN_FLAGS.has(name)) {
      booleans.add(name);
      continue;
    }
    throw new Error(`Неизвестный флаг --${name}. Список команд: doctor.ts --help`);
  }
  return { positionals, values, booleans };
}

function list(value: string | undefined): string[] {
  if (value === undefined || value === "") return [];
  return value
    .split(",")
    .map((entry) => entry.trim())
    .filter((entry) => entry !== "");
}

function printHelp(): void {
  console.log(`Code Doctor — проверка, автоправки и откат.

  doctor:scan                 итерация: проверки + статический разбор
    --only type,test          только выбранные проверки
    --skip copy               пропустить проверки
    --no-ts                   без AST-правил (быстрее, без импортов и let)
    --json                    машинный вывод итерации

  doctor:apply                применить автоправки
    --all                     все авто-правки итерации
    --findings f-1,f-2        выбранные находки
    --iteration it-…          конкретная итерация (по умолчанию последняя)
    --dry-run                 показать diff, файлы не менять
    --skip-checks             не прогонять typecheck/тесты (для отладки)

  doctor:rollback             вернуть файлы пачки
    --last                    последняя применённая пачка (по умолчанию)
    --batch bt-…              конкретная пачка
    --force                   откатить, даже если файлы менялись руками

  doctor:report               пересобрать markdown-отчёт итерации
  doctor:state                что сейчас в состоянии`);
}

function printIteration(iteration: Iteration): void {
  console.log(consoleSummary(iteration));
  console.log("");
  console.log("Автоправки (fixable):");
  const fixable = iteration.findings.filter((finding) => finding.fixable);
  if (fixable.length === 0) console.log("  нет");
  for (const finding of fixable) {
    console.log(`  ${finding.id}  ${finding.title} — ${finding.file ?? ""}:${finding.line ?? 1}`);
    if (finding.preview !== undefined) {
      console.log(`      было:  ${oneLine(finding.preview.before)}`);
      console.log(`      стало: ${oneLine(finding.preview.after)}`);
    }
  }
  console.log("");
  console.log("Ручные находки:");
  const manual = iteration.findings.filter((finding) => !finding.fixable);
  if (manual.length === 0) console.log("  нет");
  for (const finding of manual) {
    console.log(`  [${SEVERITY_LABEL[finding.severity]}] ${finding.title} — ${finding.file ?? ""}:${finding.line ?? 1}`);
    console.log(`      ${finding.recommendation}`);
  }
}

function oneLine(value: string): string {
  const line = value.replace(/\s+/g, " ").trim();
  return line.length > 120 ? `${line.slice(0, 120)}…` : line;
}

function renderPlannedDiff(planned: { file: string; before: string; after: string }[]): void {
  for (const entry of planned) {
    const beforeLines = entry.before.split("\n");
    const afterLines = entry.after.split("\n");
    let prefix = 0;
    while (prefix < beforeLines.length && prefix < afterLines.length && beforeLines[prefix] === afterLines[prefix]) prefix += 1;
    let suffix = 0;
    while (
      suffix < beforeLines.length - prefix &&
      suffix < afterLines.length - prefix &&
      beforeLines[beforeLines.length - 1 - suffix] === afterLines[afterLines.length - 1 - suffix]
    ) {
      suffix += 1;
    }
    console.log(`\n${entry.file}`);
    const removed = beforeLines.slice(prefix, beforeLines.length - suffix);
    const added = afterLines.slice(prefix, afterLines.length - suffix);
    for (const line of removed.slice(0, 40)) console.log(`  - ${line}`);
    if (removed.length > 40) console.log(`  - … ещё ${removed.length - 40} строк`);
    for (const line of added.slice(0, 40)) console.log(`  + ${line}`);
    if (added.length > 40) console.log(`  + … ещё ${added.length - 40} строк`);
  }
}

function printBatch(batch: Batch | null, reason: string): void {
  if (batch === null) {
    console.log(reason);
    return;
  }
  console.log(batchLine(batch));
  console.log(`Причина: ${batch.reason}`);
  console.log(`Файлы: ${batch.files.join(", ") || "—"}`);
  if (batch.checksAfter.length > 0) {
    console.log("Проверки после правки:");
    for (const check of batch.checksAfter) {
      const mark = check.status === "pass" ? "ok  " : "FAIL";
      console.log(`  ${mark} ${check.label} — ${check.summary}`);
    }
  }
}

async function main(): Promise<number> {
  const [command, ...rest] = process.argv.slice(2);
  const flags = parseFlags(rest);
  if (flags.booleans.has("help") || command === undefined || command === "help") {
    printHelp();
    return 0;
  }
  const root = process.cwd();

  switch (command) {
    case "scan": {
      if (!existsSync(`${root}/package.json`)) {
        console.error("Запускай из корня workspace: не нашёл package.json.");
        return 1;
      }
      const startedAt = Date.now();
      console.log("Итерация проверки кода: проверяю систему…");
      const iteration = await scan(root, {
        only: list(flags.values.get("only")),
        skip: list(flags.values.get("skip")),
        skipTs: flags.booleans.has("no-ts"),
        onCheckStart: (spec) => console.log(`  запускаю: ${spec.label}`),
        onCheckDone: (result) => {
          const mark = result.status === "pass" ? "ok  " : result.status === "fail" ? "FAIL" : "ERR ";
          console.log(`  ${mark} ${result.label} — ${result.summary} (${formatDuration(result.durationMs)})`);
        },
      });
      if (flags.booleans.has("json")) {
        console.log(JSON.stringify(iteration, null, 2));
      } else {
        console.log("");
        printIteration(iteration);
        console.log("");
        console.log(`Готово за ${formatDuration(Date.now() - startedAt)}. Отчёт: ${iteration.reportPath}`);
        console.log("Дальше: отметь автоправки в панели «Агенты проекта» → «Проверка кода» или запусти `npm run doctor:apply -- --all`.");
      }
      return 0;
    }
    case "apply": {
      const result = await applyFindings(root, {
        iterationId: flags.values.get("iteration"),
        findingIds: list(flags.values.get("findings")),
        all: flags.booleans.has("all"),
        dryRun: flags.booleans.has("dry-run"),
        skipChecks: flags.booleans.has("skip-checks"),
      });
      if (flags.booleans.has("dry-run")) {
        if (!result.ok) {
          console.error(result.reason);
          return 1;
        }
        renderPlannedDiff(result.planned);
        console.log(`\n${result.reason}`);
        return 0;
      }
      printBatch(result.batch, result.reason);
      if (!result.ok) {
        console.error(`Правка не применена: ${result.reason}`);
        return 1;
      }
      console.log("");
      console.log("Готово. Пачка сохранена — откат: `npm run doctor:rollback -- --last`.");
      return 0;
    }
    case "rollback": {
      const result = await rollback(root, {
        batchId: flags.values.get("batch"),
        force: flags.booleans.has("force"),
        skipChecks: flags.booleans.has("skip-checks"),
      });
      printBatch(result.batch, result.reason);
      if (!result.ok) console.error(`Откат не выполнен: ${result.reason}`);
      return result.ok ? 0 : 1;
    }
    case "report": {
      const result = await rebuildReport(root);
      console.log(result.reportPath === null ? result.reason : `Отчёт: ${result.reportPath}`);
      return result.reportPath === null ? 1 : 0;
    }
    case "state": {
      const state = await readState(root);
      const lines = stateSummary(state);
      for (const line of lines) console.log(line);
      if (state.lastIteration !== null) {
        console.log("");
        const iteration = state.lastIteration;
        console.log(`Находки итерации ${iteration.id}:`);
        for (const finding of iteration.findings) {
          const marker = finding.fixable ? "авто  " : "ручная";
          console.log(`  ${marker} [${SEVERITY_LABEL[finding.severity]}, ${CATEGORY_LABEL[finding.category]}] ${finding.title}`);
        }
      }
      if (state.batches.length > 0) {
        console.log("");
        console.log("Пачки правок:");
        for (const batch of state.batches) console.log(`  ${batchLine(batch)}`);
      }
      return 0;
    }
    default:
      console.error(`Неизвестная команда: ${command}`);
      printHelp();
      return 1;
  }
}

const executed = await main();
process.exitCode = executed;
