/**
 * Файловые утилиты Code Doctor: обход, предпросмотр и применение правок.
 *
 * Правка — это список замен по смещениям. Смещения снимаются на итерации и
 * проверяются хешем файла, поэтому устаревшая итерация не может записать
 * правку в изменившийся файл.
 */
import { readFileSync, readdirSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { readFile } from "node:fs/promises";
import { join, relative, sep } from "node:path";
import { createHash } from "node:crypto";
import type { FixOp, FixPreview } from "./model.ts";

export interface FileEntry {
  /** Абсолютный путь. */
  abs: string;
  /** Путь от корня workspace, всегда через `/`. */
  rel: string;
  text: string;
  lines: string[];
}

export interface CollectOptions {
  dirs: string[];
  extensions: string[];
  skipSegments?: string[];
  skipFiles?: string[];
  /** Только файлы из этого списка: отсекает gitignored-артефакты. */
  only?: Set<string> | null;
}

export function toPosix(value: string): string {
  return value.split(sep).join("/");
}

export function hashOf(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

/** Собрать текстовые файлы из перечисленных каталогов. */
export function collectFiles(root: string, options: CollectOptions): FileEntry[] {
  const skipSegments = options.skipSegments ?? [];
  const skipFiles = options.skipFiles ?? [];
  const found: FileEntry[] = [];
  for (const dir of options.dirs) {
    walk(join(root, dir), root, options.extensions, skipSegments, skipFiles, options.only ?? null, found);
  }
  return found.sort((left, right) => left.rel.localeCompare(right.rel));
}

function walk(
  absolute: string,
  root: string,
  extensions: string[],
  skipSegments: string[],
  skipFiles: string[],
  only: Set<string> | null,
  found: FileEntry[],
): void {
  let entries: { name: string; isDirectory: boolean; isFile: boolean }[];
  try {
    entries = readdirSync(absolute, { withFileTypes: true }).map((entry) => ({
      name: entry.name,
      isDirectory: entry.isDirectory(),
      isFile: entry.isFile(),
    }));
  } catch {
    return;
  }
  for (const entry of entries) {
    const child = join(absolute, entry.name);
    if (entry.isDirectory) {
      if (skipSegments.includes(entry.name)) continue;
      walk(child, root, extensions, skipSegments, skipFiles, only, found);
      continue;
    }
    if (!entry.isFile) continue;
    if (!extensions.some((extension) => entry.name.endsWith(extension))) continue;
    const rel = toPosix(relative(root, child));
    if (only !== null && !only.has(rel)) continue;
    if (skipFiles.some((pattern) => rel === pattern || rel.endsWith(`/${pattern}`))) continue;
    let text: string;
    try {
      text = readFileSync(child, "utf8");
    } catch {
      continue;
    }
    found.push({ abs: child, rel, text, lines: text.split("\n") });
  }
}

/** Прочитать файл по относительному пути; null, если его нет. */
export async function readFileOrNull(root: string, rel: string): Promise<string | null> {
  try {
    return await readFile(join(root, rel), "utf8");
  } catch {
    return null;
  }
}

/** Номер строки (1-based) для смещения. */
export function lineAt(text: string, offset: number): number {
  let line = 1;
  for (let index = 0; index < offset && index < text.length; index += 1) {
    if (text.charCodeAt(index) === 10) line += 1;
  }
  return line;
}

/** Первая строка, где встречается подстрока; null, если нет. */
export function lineOfText(text: string, needle: string): number | null {
  const offset = text.indexOf(needle);
  if (offset < 0) return null;
  return lineAt(text, offset);
}

/** Смещение начала строки (1-based). */
export function offsetOfLine(text: string, line: number): number {
  let offset = 0;
  for (let index = 1; index < line; index += 1) {
    const next = text.indexOf("\n", offset);
    if (next < 0) return text.length;
    offset = next + 1;
  }
  return offset;
}

/** Строка целиком (1-based, без перевода строки). */
export function lineText(text: string, line: number): string {
  return text.split("\n")[line - 1] ?? "";
}

/**
 * Применить правки к тексту.
 * Проверяет границы и пересечения: непротиворечивая пачка пишется, иначе
 * возвращается причина отказа.
 */
export function applyOps(text: string, ops: FixOp[]): { ok: true; text: string } | { ok: false; error: string } {
  const sorted = [...ops].sort((left, right) => right.start - left.start);
  for (const op of sorted) {
    if (!Number.isInteger(op.start) || !Number.isInteger(op.end)) {
      return { ok: false, error: "некорректные смещения правки" };
    }
    if (op.start < 0 || op.end < op.start || op.end > text.length) {
      return { ok: false, error: `правка выходит за границы файла (${op.start}..${op.end} из ${text.length})` };
    }
  }
  for (let index = 1; index < sorted.length; index += 1) {
    const previous = sorted[index - 1];
    const current = sorted[index];
    if (previous !== undefined && current !== undefined && current.end > previous.start) {
      return { ok: false, error: "правки пересекаются: файл изменился после проверки" };
    }
  }
  let result = text;
  for (const op of sorted) {
    result = `${result.slice(0, op.start)}${op.text}${result.slice(op.end)}`;
  }
  return { ok: true, text: result };
}

/** Пара «было → станет» по первой правке — для панели достаточно строки. */
export function previewOf(text: string, ops: FixOp[]): FixPreview | undefined {
  const op = [...ops].sort((left, right) => left.start - right.start)[0];
  if (op === undefined) return undefined;
  const startLine = lineAt(text, op.start);
  const startOffset = offsetOfLine(text, startLine);
  const lastChar = op.end > op.start ? op.end - 1 : op.start;
  const endLine = lineAt(text, lastChar);
  const endOffset = offsetOfLine(text, endLine + 1);
  const before = text.slice(startOffset, endOffset).replace(/\n$/, "");
  const after = `${text.slice(startOffset, op.start)}${op.text}${text.slice(op.end, endOffset)}`.replace(/\n$/, "");
  return {
    before: before === "" ? "(пусто)" : before,
    after: after === "" ? "(удалить)" : after,
  };
}

/**
 * Удалить строку целиком вместе с переводом строки.
 * Файл после операции не теряет содержимое соседних строк.
 */
export function removeLineOp(text: string, line: number): FixOp {
  const start = offsetOfLine(text, line);
  const endOfLine = text.indexOf("\n", start);
  if (endOfLine < 0) return { start, end: text.length, text: "" };
  return { start, end: endOfLine + 1, text: "" };
}

/** Заменить фрагмент внутри строки; null, если фрагмент не найден. */
export function replaceInLineOp(text: string, line: number, find: string, replacement: string): FixOp | null {
  const start = offsetOfLine(text, line);
  const endOfLine = text.indexOf("\n", start);
  const stop = endOfLine < 0 ? text.length : endOfLine;
  const inside = text.slice(start, stop).indexOf(find);
  if (inside < 0) return null;
  return { start: start + inside, end: start + inside + find.length, text: replacement };
}

/** Сохранить перевод строки в конце файла, если его нет. */
export function appendNewlineOp(text: string): FixOp {
  return { start: text.length, end: text.length, text: "\n" };
}

/** Разница по строкам: сколько строк изменилось. */
export function diffStats(before: string, after: string): { added: number; removed: number } {
  const beforeLines = before.split("\n");
  const afterLines = after.split("\n");
  let added = 0;
  let removed = 0;
  const max = Math.max(beforeLines.length, afterLines.length);
  for (let index = 0; index < max; index += 1) {
    const hasBefore = index < beforeLines.length;
    const hasAfter = index < afterLines.length;
    if (!hasBefore && hasAfter) added += 1;
    else if (hasBefore && !hasAfter) removed += 1;
    else if (beforeLines[index] !== afterLines[index]) {
      added += 1;
      removed += 1;
    }
  }
  return { added, removed };
}

/**
 * Файлы репозитория: отслеживаемые git плюс новые, но не игнорируемые.
 * Отсекает артефакты, которые лежат рядом, но не коммитятся (Figma-сборки и т.п.),
 * и при этом не пропускает код, который ещё не успели закоммитить.
 * Без git возвращает null: правила тогда смотрят всё, что нашли.
 */
export function trackedFiles(root: string): Set<string> | null {
  const result = spawnSync("git", ["ls-files", "-z", "--cached", "--others", "--exclude-standard"], { cwd: root, encoding: "utf8" });
  if (result.status !== 0 || typeof result.stdout !== "string") return null;
  const paths = result.stdout.split("\0").filter((path) => path !== "");
  return new Set(paths.map(toPosix));
}

/**
 * Похоже ли на сгенерированный или минифицированный файл.
 * Такие файлы не анализируем: правки в них не переживут перегенерацию, а
 * длинные base64/минифицированные строки дают ложные срабатывания.
 */
export function looksGenerated(rel: string, text: string): boolean {
  const segments = rel.split("/");
  if (segments.some((segment) => GENERATED_SEGMENTS.has(segment))) return true;
  const firstNewline = text.indexOf("\n");
  const firstLine = firstNewline < 0 ? text : text.slice(0, firstNewline);
  if (firstLine.length > 500) return true;
  if (text.length > 5_000) {
    const lines = text.split("\n");
    /* Минифицированный или собранный файл: строки-монстры (base64, JSON в строке). */
    if (lines.some((line) => line.length > 2_000)) return true;
    if (text.length / lines.length > 300) return true;
  }
  return false;
}

const GENERATED_SEGMENTS = new Set([
  "vendor",
  "generated",
  "dist",
  "build",
  "node_modules",
  "figma-parity",
]);
