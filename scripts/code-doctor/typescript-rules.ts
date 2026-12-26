/**
 * Правила Code Doctor по AST TypeScript: мёртвые импорты и `let`, который
 * может стать `const`.
 *
 * Оба правила — рефакторинг без изменения поведения. Но это утверждение
 * проверяемое: после правки идут typecheck и тесты, а при падении пачка
 * откатывается автоматически. Поэтому правило не должно «беречься» от редких
 * случаев — достаточно не врать в очевидных.
 */
import ts from "typescript";
import path from "node:path";
import type { Finding } from "./model.ts";
import { findingId } from "./model.ts";
import { hashOf, lineAt, looksGenerated, previewOf, toPosix } from "./fsutil.ts";

export interface TsProjectSpec {
  /** Путь к tsconfig относительно корня workspace. */
  configPath: string;
  /** Человеческое имя проекта для сообщений. */
  label: string;
}

export interface TypescriptAnalysis {
  unusedImports: Finding[];
  letConst: Finding[];
  filesAnalyzed: number;
  durationMs: number;
  problems: string[];
}

const SKIP_SEGMENTS = new Set([
  "node_modules",
  ".next",
  ".git",
  "dist",
  "build",
  ".turbo",
  "vendor",
  "generated",
  ".vercel",
  ".agent-doctor",
]);

const ASSIGNMENT_OPERATORS = new Set<number>([
  ts.SyntaxKind.EqualsToken,
  ts.SyntaxKind.PlusEqualsToken,
  ts.SyntaxKind.MinusEqualsToken,
  ts.SyntaxKind.AsteriskEqualsToken,
  ts.SyntaxKind.SlashEqualsToken,
  ts.SyntaxKind.PercentEqualsToken,
  ts.SyntaxKind.AmpersandEqualsToken,
  ts.SyntaxKind.BarEqualsToken,
  ts.SyntaxKind.CaretEqualsToken,
  ts.SyntaxKind.LessThanLessThanEqualsToken,
  ts.SyntaxKind.GreaterThanGreaterThanEqualsToken,
  ts.SyntaxKind.GreaterThanGreaterThanGreaterThanEqualsToken,
  ts.SyntaxKind.AsteriskAsteriskEqualsToken,
  ts.SyntaxKind.AmpersandAmpersandEqualsToken,
  ts.SyntaxKind.BarBarEqualsToken,
  ts.SyntaxKind.QuestionQuestionEqualsToken,
]);

/** Находки двух AST-правил по всем объявленным TS-проектам. */
export function analyzeTypescript(
  root: string,
  projects: TsProjectSpec[],
  tracked: Set<string> | null = null,
): TypescriptAnalysis {
  const startedAt = Date.now();
  const unusedImports: Finding[] = [];
  const letConst: Finding[] = [];
  const problems: string[] = [];
  let filesAnalyzed = 0;

  for (const project of projects) {
    const configPath = path.join(root, project.configPath);
    const parsedConfig = ts.readConfigFile(configPath, ts.sys.readFile);
    if (parsedConfig.error !== undefined) {
      problems.push(`${project.label}: не читается ${project.configPath}`);
      continue;
    }
    const parsed = ts.parseJsonConfigFileContent(parsedConfig.config, ts.sys, path.dirname(configPath), undefined, configPath);
    if (parsed.fileNames.length === 0) {
      problems.push(`${project.label}: tsconfig не нашёл файлов`);
      continue;
    }
    const program = ts.createProgram(parsed.fileNames, { ...parsed.options, noEmit: true, incremental: false, composite: false });
    const checker = program.getTypeChecker();
    for (const sourceFile of program.getSourceFiles()) {
      if (sourceFile.isDeclarationFile) continue;
      const rel = toPosix(path.relative(root, sourceFile.fileName));
      if (rel.startsWith("..")) continue;
      if (rel.split("/").some((segment) => SKIP_SEGMENTS.has(segment))) continue;
      if (tracked !== null && !tracked.has(rel)) continue;
      if (looksGenerated(rel, sourceFile.text)) continue;
      filesAnalyzed += 1;
      try {
        inspectFile(root, rel, sourceFile, checker, unusedImports, letConst);
      } catch (error) {
        problems.push(`${rel}: ${error instanceof Error ? error.message : String(error)}`);
      }
    }
  }

  return {
    unusedImports: unusedImports.sort((left, right) => (left.file ?? "").localeCompare(right.file ?? "")),
    letConst: letConst.sort((left, right) => (left.file ?? "").localeCompare(right.file ?? "")),
    filesAnalyzed,
    durationMs: Date.now() - startedAt,
    problems,
  };
}

function inspectFile(
  root: string,
  rel: string,
  sourceFile: ts.SourceFile,
  checker: ts.TypeChecker,
  unusedImports: Finding[],
  letConst: Finding[],
): void {
  const text = sourceFile.text;
  const contentHash = hashOf(text);

  /* Один проход по файлу: использование символов и запись в переменные. */
  const usages = new Map<ts.Symbol, number>();
  const writes = new Set<ts.Symbol>();
  const visitUsage = (node: ts.Node, insideImport: boolean): void => {
    if (ts.isIdentifier(node) && !insideImport) {
      const symbol = checker.getSymbolAtLocation(node);
      if (symbol !== undefined) {
        const target = resolveSymbol(checker, symbol);
        usages.set(target, (usages.get(target) ?? 0) + 1);
        if (isWriteTarget(node)) writes.add(symbol);
      }
    }
    ts.forEachChild(node, (child) => visitUsage(child, insideImport || ts.isImportDeclaration(node)));
  };
  visitUsage(sourceFile, false);

  /* Мёртвые импорты: по одной находке на инструкцию import. */
  const visitImports = (node: ts.Node): void => {
    if (ts.isImportDeclaration(node) && node.importClause !== undefined) {
      const finding = importFinding(root, rel, sourceFile, checker, usages, node, contentHash);
      if (finding !== null) unusedImports.push(finding);
    }
    ts.forEachChild(node, visitImports);
  };
  visitImports(sourceFile);

  /* let → const: по одной находке на список объявлений. */
  const visitDeclarations = (node: ts.Node): void => {
    if (ts.isVariableDeclarationList(node) && (node.flags & ts.NodeFlags.Let) !== 0) {
      const finding = letConstFinding(rel, sourceFile, checker, writes, node, contentHash);
      if (finding !== null) letConst.push(finding);
    }
    ts.forEachChild(node, visitDeclarations);
  };
  visitDeclarations(sourceFile);
}

function isWriteTarget(node: ts.Identifier): boolean {
  const parent = node.parent;
  if (ts.isBinaryExpression(parent) && ASSIGNMENT_OPERATORS.has(parent.operatorToken.kind) && parent.left === node) {
    return true;
  }
  if (
    (ts.isPrefixUnaryExpression(parent) || ts.isPostfixUnaryExpression(parent)) &&
    (parent.operator === ts.SyntaxKind.PlusPlusToken || parent.operator === ts.SyntaxKind.MinusMinusToken)
  ) {
    return true;
  }
  if (ts.isDeleteExpression(parent)) return true;
  let current: ts.Node = node;
  while (
    current.parent !== undefined &&
    (ts.isObjectLiteralExpression(current.parent) ||
      ts.isArrayLiteralExpression(current.parent) ||
      ts.isPropertyAssignment(current.parent) ||
      ts.isShorthandPropertyAssignment(current.parent) ||
      ts.isSpreadElement(current.parent) ||
      ts.isSpreadAssignment(current.parent))
  ) {
    current = current.parent;
  }
  if (current !== node && current.parent !== undefined && ts.isBinaryExpression(current.parent) && ASSIGNMENT_OPERATORS.has(current.parent.operatorToken.kind) && current.parent.left === current) {
    return true;
  }
  return false;
}

/**
 * Свести символ к его цели: у импортированного биндинга и у ссылки на тип
 * символы-алиасы разные, но цель одна. Без этого «использованный» тип
 * выглядел бы мёртвым импортом.
 */
function resolveSymbol(checker: ts.TypeChecker, symbol: ts.Symbol): ts.Symbol {
  if ((symbol.flags & ts.SymbolFlags.Alias) !== 0) {
    try {
      return checker.getAliasedSymbol(symbol);
    } catch {
      return symbol;
    }
  }
  return symbol;
}

function importFinding(
  root: string,
  rel: string,
  sourceFile: ts.SourceFile,
  checker: ts.TypeChecker,
  usages: Map<ts.Symbol, number>,
  node: ts.ImportDeclaration,
  contentHash: string,
): Finding | null {
  const clause = node.importClause;
  if (clause === undefined) return null;
  const text = sourceFile.text;
  const used = (name: ts.Identifier | undefined): boolean => {
    if (name === undefined) return false;
    const symbol = checker.getSymbolAtLocation(name);
    if (symbol === undefined) return true;
    return (usages.get(resolveSymbol(checker, symbol)) ?? 0) > 0;
  };

  const unusedNames: string[] = [];
  const keepParts: string[] = [];
  if (clause.name !== undefined) {
    if (used(clause.name)) keepParts.push(clause.name.getText(sourceFile));
    else unusedNames.push(`default ${clause.name.text}`);
  }
  if (clause.namedBindings !== undefined) {
    if (ts.isNamespaceImport(clause.namedBindings)) {
      if (used(clause.namedBindings.name)) keepParts.push(clause.namedBindings.getText(sourceFile));
      else unusedNames.push(`* as ${clause.namedBindings.name.text}`);
    } else {
      const kept: string[] = [];
      for (const element of clause.namedBindings.elements) {
        if (used(element.name)) kept.push(element.getText(sourceFile));
        else unusedNames.push((element.propertyName ?? element.name).text);
      }
      if (kept.length > 0) keepParts.push(`{ ${kept.join(", ")} }`);
    }
  }
  if (unusedNames.length === 0) return null;

  const moduleText = node.moduleSpecifier.getText(sourceFile);
  let newText: string;
  if (clause.isTypeOnly) {
    /* Type-only импорт не тянет побочных эффектов: если имён не осталось,
       строка удаляется целиком, иначе переписывается с живыми именами. */
    newText = keepParts.length === 0 ? "" : `import type ${keepParts.join(", ")} from ${moduleText};`;
  } else if (keepParts.length === 0) {
    /* У встроенных модулей Node побочных эффектов нет: строка удаляется
       целиком. Остальные модули оставляем подключёнными — побочный эффект
       не виден из AST, и молча его снять значит соврать. */
    newText = /^"node:/.test(moduleText) ? "" : `import ${moduleText};`;
  } else {
    newText = `import ${keepParts.join(", ")} from ${moduleText};`;
  }

  const start = node.getStart(sourceFile);
  let end = node.getEnd();
  if (newText === "") {
    while (end < text.length && (text[end] === " " || text[end] === "\t")) end += 1;
    if (text[end] === "\n") end += 1;
  }
  const line = lineAt(text, start);
  const title = `Неиспользуемые импорты: ${unusedNames.join(", ")}`;
  return {
    id: findingId("unused-import", rel, line, title),
    rule: "unused-import",
    title,
    detail: `Импорт из ${moduleText} не используется в ${rel}:${line}. Мёртвый импорт удлиняет чтение и скрывает настоящие зависимости.`,
    recommendation:
      "Примени автоправку: биндинги уйдут, а модуль останется подключён ради побочных эффектов. Для `import type` удаляется вся строка.",
    severity: "low",
    category: "refactor",
    file: rel,
    line,
    fixable: true,
    fix: { file: rel, contentHash, ops: [{ start, end, text: newText }] },
    preview: previewOf(text, [{ start, end, text: newText }]),
  };
}

function letConstFinding(
  rel: string,
  sourceFile: ts.SourceFile,
  checker: ts.TypeChecker,
  writes: Set<ts.Symbol>,
  node: ts.VariableDeclarationList,
  contentHash: string,
): Finding | null {
  if (node.declarations.length === 0) return null;
  const names: string[] = [];
  for (const declaration of node.declarations) {
    if (!ts.isIdentifier(declaration.name)) return null;
    const symbol = checker.getSymbolAtLocation(declaration.name);
    if (symbol === undefined || writes.has(symbol)) return null;
    names.push(declaration.name.text);
  }
  const text = sourceFile.text;
  const start = node.getStart(sourceFile);
  if (text.slice(start, start + 3) !== "let") return null;
  const line = lineAt(text, start);
  const title = `let → const: ${names.join(", ")}`;
  const op = { start, end: start + 3, text: "const" };
  return {
    id: findingId("let-const", rel, line, title),
    rule: "let-const",
    title,
    detail: `${rel}:${line} — переменные объявлены через let, но ни разу не переприсваиваются. const читается однозначнее и запрещает сломать это присваиванием.`,
    recommendation:
      "Примени автоправку: const показывает читателю, что значение дальше не меняется. Если анализ ошибся, typecheck упадёт и правка откатится.",
    severity: "low",
    category: "refactor",
    file: rel,
    line,
    fixable: true,
    fix: { file: rel, contentHash, ops: [op] },
    preview: previewOf(text, [op]),
  };
}
