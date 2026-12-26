/**
 * Статические правила Code Doctor: манифест агентов, скрипты, ссылки,
 * секреты, `any`, большие файлы и забытый перевод строки в конце.
 *
 * Правила не чинят сами: находка несёт рекомендацию и, если правка
 * механическая, готовую операцию. Список находок — это и есть «рекомендации»
 * в панели «Агенты проекта».
 */
import path from "node:path";
import { existsSync } from "node:fs";
import type { Finding } from "./model.ts";
import { findingId } from "./model.ts";
import { type FileEntry, appendNewlineOp, collectFiles, hashOf, lineOfText, looksGenerated, readFileOrNull, trackedFiles } from "./fsutil.ts";

export interface StaticResult {
  findings: Finding[];
  notes: string[];
  durationMs: number;
}

const CODE_EXTENSIONS = [".ts", ".tsx", ".mjs", ".js"];
const SKIP_SEGMENTS = ["node_modules", ".next", ".git", "dist", "build", ".turbo", ".vercel", ".agent-doctor"];
const SKIP_FILES = ["vendor", "generated"];

/** Все статические правила одним проходом. */
export async function runStaticFindings(root: string): Promise<StaticResult> {
  const startedAt = Date.now();
  const findings: Finding[] = [];
  const notes: string[] = [];
  const tracked = trackedFiles(root);
  const codeFiles = collectFiles(root, {
    dirs: ["src", "tests", "scripts", "apps/web/src"],
    extensions: CODE_EXTENSIONS,
    skipSegments: [...SKIP_SEGMENTS, ...SKIP_FILES],
    skipFiles: ["next-env.d.ts", "*.d.ts"],
    only: tracked,
  }).filter((file) => !looksGenerated(file.rel, file.text));

  findings.push(...(await ruleManifest(root)));
  findings.push(...(await ruleScriptTargets(root)));
  findings.push(...(await ruleDocLinks(root)));
  findings.push(...(await ruleDocsCommands(root)));
  findings.push(...ruleSecrets(codeFiles));
  findings.push(...ruleExplicitAny(codeFiles));
  findings.push(...ruleLargeFiles(codeFiles));
  findings.push(...ruleMissingNewline(codeFiles));

  return { findings, notes, durationMs: Date.now() - startedAt };
}

interface ManifestCommand {
  id?: unknown;
  label?: unknown;
  argv?: unknown;
}

interface ManifestAgent {
  id?: unknown;
  name?: unknown;
  contract?: unknown;
  dependsOn?: unknown;
  inputs?: unknown;
  outputs?: unknown;
  commands?: unknown;
}

/* ------------------------------------------------------------ манифест */

async function ruleManifest(root: string): Promise<Finding[]> {
  const findings: Finding[] = [];
  const text = await readFileOrNull(root, "agent-console.json");
  if (text === null) return findings;
  let manifest: Record<string, unknown>;
  try {
    manifest = JSON.parse(text) as Record<string, unknown>;
  } catch {
    findings.push({
      id: findingId("manifest", "agent-console.json", 1, "Манифест не парсится"),
      rule: "manifest",
      title: "Манифест агентов не парсится",
      detail: "agent-console.json содержит синтаксическую ошибку, панель не увидит агентов.",
      recommendation: "Почини JSON и прогони проверку заново.",
      severity: "high",
      category: "structure",
      file: "agent-console.json",
      fixable: false,
    });
    return findings;
  }
  const agents: ManifestAgent[] = Array.isArray(manifest.agents) ? (manifest.agents as ManifestAgent[]) : [];
  const agentIds = new Set(agents.map((agent) => agent.id).filter((id): id is string => typeof id === "string"));
  const commandIds = new Map<string, Set<string>>();
  for (const agent of agents) {
    if (typeof agent.id !== "string") continue;
    const ids = new Set<string>();
    if (Array.isArray(agent.commands)) {
      for (const command of agent.commands as ManifestCommand[]) {
        if (typeof command.id === "string") ids.add(command.id);
      }
    }
    commandIds.set(agent.id, ids);
  }

  for (const agent of agents) {
    const id = typeof agent.id === "string" ? agent.id : "(без id)";
    if (typeof agent.contract === "string" && agent.contract !== "" && !existsSync(path.join(root, agent.contract))) {
      findings.push({
        id: findingId("manifest", "agent-console.json", lineOfText(text, agent.contract) ?? 1, `Нет контракта ${id}`),
        rule: "manifest",
        title: `Нет файла контракта у агента ${id}`,
        detail: `Манифест ссылается на ${agent.contract}, но файла нет.`,
        recommendation: "Создай файл контракта или убери поле contract у агента.",
        severity: "high",
        category: "structure",
        file: "agent-console.json",
        line: lineOfText(text, agent.contract) ?? 1,
        fixable: false,
      });
    }
    for (const [field, label] of [
      ["inputs", "вход"],
      ["outputs", "выход"],
    ] as const) {
      const declared = Array.isArray(agent[field]) ? (agent[field] as unknown[]) : [];
      for (const entry of declared) {
        const value = typeof entry === "string" ? entry : (entry as { path?: unknown }).path;
        if (typeof value !== "string" || value === "") continue;
        if (value.includes("*")) continue;
        if (existsSync(path.join(root, value))) continue;
        findings.push({
          id: findingId("manifest", "agent-console.json", lineOfText(text, value) ?? 1, `Нет ${label}а ${id}: ${value}`),
          rule: "manifest",
          title: `Объявленный ${label} агента ${id} не существует`,
          detail: `Манифест обещает ${label} ${value}, но путь не найден. Панель покажет пустые данные.`,
          recommendation: "Поправь путь в манифесте или убери поле, если данные больше не собираются.",
          severity: "medium",
          category: "structure",
          file: "agent-console.json",
          line: lineOfText(text, value) ?? 1,
          fixable: false,
        });
      }
    }
    for (const dependency of Array.isArray(agent.dependsOn) ? (agent.dependsOn as unknown[]) : []) {
      if (typeof dependency !== "string" || agentIds.has(dependency)) continue;
      findings.push({
        id: findingId("manifest", "agent-console.json", lineOfText(text, dependency) ?? 1, `Нет зависимости ${dependency}`),
        rule: "manifest",
        title: `Агент ${id} зависит от неизвестного ${dependency}`,
        detail: "dependsOn ссылается на агента, которого нет в манифесте. Граф связей покажет разрыв.",
        recommendation: "Добавь агента в манифест или убери зависимость.",
        severity: "high",
        category: "structure",
        file: "agent-console.json",
        line: lineOfText(text, dependency) ?? 1,
        fixable: false,
      });
    }
    for (const command of Array.isArray(agent.commands) ? (agent.commands as ManifestCommand[]) : []) {
      if (!Array.isArray(command.argv) || command.argv.length === 0) {
        findings.push({
          id: findingId("manifest", "agent-console.json", 1, `Пустая команда ${id}`),
          rule: "manifest",
          title: `У команды агента ${id} пустой argv`,
          detail: "Команду без argv панель запустить не сможет.",
          recommendation: "Заполни argv или удали команду из манифеста.",
          severity: "medium",
          category: "structure",
          file: "agent-console.json",
          fixable: false,
        });
      }
    }
  }

  const review = manifest.review as { agent?: unknown; commands?: Record<string, unknown> } | undefined;
  if (review !== undefined && review !== null) {
    const agentId = typeof review.agent === "string" ? review.agent : "";
    if (!agentIds.has(agentId)) {
      findings.push({
        id: findingId("manifest", "agent-console.json", lineOfText(text, agentId || '"review"') ?? 1, "Нет агента review"),
        rule: "manifest",
        title: "Раздел review ссылается на неизвестного агента",
        detail: `Вкладка проверки кода ищет агента ${agentId || "(пусто)"}, но такого id в манифесте нет.`,
        recommendation: "Укажи в review.agent id существующего агента.",
        severity: "high",
        category: "structure",
        file: "agent-console.json",
        fixable: false,
      });
    } else if (typeof review.commands === "object" && review.commands !== null) {
      const known = commandIds.get(agentId) ?? new Set<string>();
      for (const key of ["scan", "apply", "rollback"]) {
        const commandId = review.commands[key];
        if (typeof commandId !== "string" || known.has(commandId)) continue;
        findings.push({
          id: findingId("manifest", "agent-console.json", 1, `Нет review-команды ${key}`),
          rule: "manifest",
          title: `review.${key} ссылается на неизвестную команду`,
          detail: `У агента ${agentId} нет команды ${commandId}. Кнопка в панели не сработает.`,
          recommendation: `Задай review.${key} = id существующей команды агента.`,
          severity: "high",
          category: "structure",
          file: "agent-console.json",
          fixable: false,
        });
      }
    }
  }

  return findings;
}

/* ------------------------------------------------------------- скрипты */

async function ruleScriptTargets(root: string): Promise<Finding[]> {
  const findings: Finding[] = [];
  const text = await readFileOrNull(root, "package.json");
  if (text === null) return findings;
  let manifest: { scripts?: Record<string, string> };
  try {
    manifest = JSON.parse(text) as { scripts?: Record<string, string> };
  } catch {
    return findings;
  }
  const scripts = manifest.scripts ?? {};
  const names = new Set(Object.keys(scripts));
  for (const [name, value] of Object.entries(scripts)) {
    for (const match of value.matchAll(/(?:^|\s)(?:node(?:\s+--[^\s]+)*|sh)\s+([^\s"'|&;]+\.(?:ts|mjs|js|sh))/g)) {
      const target = match[1];
      if (target === undefined || target.includes("*") || target.startsWith("$")) continue;
      if (existsSync(path.join(root, target))) continue;
      findings.push({
        id: findingId("script-target", "package.json", lineOfText(text, name) ?? 1, `Скрипт ${name} → ${target}`),
        rule: "script-target",
        title: `Скрипт ${name} ссылается на несуществующий файл`,
        detail: `package.json:${lineOfText(text, name) ?? 1} — ${value} указывает на ${target}, которого нет.`,
        recommendation: "Поправь путь или удали скрипт, который больше не работает.",
        severity: "high",
        category: "structure",
        file: "package.json",
        line: lineOfText(text, name) ?? 1,
        fixable: false,
      });
    }
    for (const match of value.matchAll(/npm run ([\w:.-]+)/g)) {
      const target = match[1];
      if (target === undefined || names.has(target)) continue;
      findings.push({
        id: findingId("script-npm", "package.json", lineOfText(text, name) ?? 1, `Скрипт ${name} → npm run ${target}`),
        rule: "script-npm",
        title: `Скрипт ${name} зовёт неизвестный npm-скрипт`,
        detail: `package.json содержит npm run ${target}, но такого скрипта нет.`,
        recommendation: `Добавь скрипт ${target} или поправь имя в ${name}.`,
        severity: "high",
        category: "structure",
        file: "package.json",
        fixable: false,
      });
    }
  }
  return findings;
}

/* -------------------------------------------------------------- ссылки */

async function ruleDocLinks(root: string): Promise<Finding[]> {
  const findings: Finding[] = [];
  const docs = collectFiles(root, { dirs: ["docs"], extensions: [".md"], skipSegments: SKIP_SEGMENTS });
  for (const name of ["AGENTS.md", "README.md", ".dsh/SKILLS.md"]) {
    const text = await readFileOrNull(root, name);
    if (text === null) continue;
    findings.push(...brokenLinksIn(root, name, text));
  }
  for (const file of docs) {
    findings.push(...brokenLinksIn(root, file.rel, file.text));
  }
  return findings;
}

function brokenLinksIn(root: string, rel: string, text: string): Finding[] {
  const findings: Finding[] = [];
  const pattern = /\]\((?!https?:|mailto:|#|\/|~)([^)#\s]+)(?:#[^)]*)?\)/g;
  for (const match of text.matchAll(pattern)) {
    const target = match[1];
    if (target === undefined) continue;
    if (/\.(png|jpe?g|webp|gif|svg|pdf)$/i.test(target)) continue;
    let decoded = target;
    try {
      decoded = decodeURIComponent(target);
    } catch {
      // Ссылка с некорректным URL-кодированием — проверяем как есть.
    }
    const resolved = path.resolve(root, path.dirname(rel), decoded);
    if (existsSync(resolved)) continue;
    const line = lineOfText(text, `](${target}`) ?? 1;
    findings.push({
      id: findingId("doc-link", rel, line, `Битая ссылка ${target}`),
      rule: "doc-link",
      title: `Битая ссылка на ${path.basename(decoded)}`,
      detail: `${rel}:${line} ссылается на ${target}, но файла по этому пути нет.`,
      recommendation: "Поправь путь: ссылка должна вести на существующий файл, иначе читатель упирается в 404.",
      severity: "low",
      category: "docs",
      file: rel,
      line,
      fixable: false,
    });
  }
  return findings;
}

/* ------------------------------------ команды в документации */

async function ruleDocsCommands(root: string): Promise<Finding[]> {
  const findings: Finding[] = [];
  const packageText = await readFileOrNull(root, "package.json");
  if (packageText === null) return findings;
  let scripts: Record<string, string>;
  try {
    scripts = (JSON.parse(packageText) as { scripts?: Record<string, string> }).scripts ?? {};
  } catch {
    return findings;
  }
  const names = new Set(Object.keys(scripts));
  const docs = collectFiles(root, { dirs: ["docs"], extensions: [".md"], skipSegments: SKIP_SEGMENTS });
  const targets: { rel: string; text: string }[] = [];
  for (const name of ["AGENTS.md", "README.md", ".dsh/SKILLS.md"]) {
    const text = await readFileOrNull(root, name);
    if (text !== null) targets.push({ rel: name, text });
  }
  targets.push(...docs.map((file) => ({ rel: file.rel, text: file.text })));

  for (const target of targets) {
    const lines = target.text.split("\n");
    for (let index = 0; index < lines.length; index += 1) {
      const line = lines[index] ?? "";
      for (const match of line.matchAll(/npm run ([a-z][\w:.-]+)/g)) {
        const script = match[1];
        if (script === undefined || names.has(script)) continue;
        const lineNumber = index + 1;
        findings.push({
          id: findingId("docs-npm", target.rel, lineNumber, `npm run ${script}`),
          rule: "docs-npm",
          title: `Документация зовёт несуществующий npm-скрипт ${script}`,
          detail: `${target.rel}:${lineNumber} — команда npm run ${script} не заработает: в package.json такого скрипта нет.`,
          recommendation:
            "Поправь имя команды под актуальный package.json. Документация, которая зовёт мёртвую команду, тратит время на каждом прогоне.",
          severity: "medium",
          category: "docs",
          file: target.rel,
          line: lineNumber,
          fixable: false,
        });
      }
    }
  }
  return findings;
}

/* ------------------------------------------------------------- секреты */

interface SecretPattern {
  name: string;
  pattern: RegExp;
}

const SECRET_PATTERNS: SecretPattern[] = [
  { name: "приватный ключ", pattern: /-----BEGIN [A-Z ]*PRIVATE KEY-----/ },
  { name: "ключ AWS", pattern: /AKIA[0-9A-Z]{16}/ },
  { name: "токен GitHub", pattern: /gh[pousr]_[A-Za-z0-9]{30,}/ },
  { name: "токен Slack", pattern: /xox[baprs]-[A-Za-z0-9-]{10,}/ },
  { name: "ключ API", pattern: /\bsk-[A-Za-z0-9]{32,}/ },
];

function ruleSecrets(files: FileEntry[]): Finding[] {
  const findings: Finding[] = [];
  for (const file of files) {
    for (const secret of SECRET_PATTERNS) {
      const match = secret.pattern.exec(file.text);
      if (match === null || match.index === undefined) continue;
      const line = file.text.slice(0, match.index).split("\n").length;
      const shown = `${match[0].slice(0, 6)}…`;
      findings.push({
        id: findingId("secret", file.rel, line, `Секрет ${secret.name}`),
        rule: "secret",
        title: `В коде найден ${secret.name}`,
        detail: `${file.rel}:${line} — похоже на реальный ключ (${shown}). Значение в отчёт не попадает.`,
        recommendation:
          "Убери ключ из репозитория, заведи переменную окружения и перевыпусти ключ: старый уже мог попасть в историю git.",
        severity: "critical",
        category: "security",
        file: file.rel,
        line,
        fixable: false,
      });
    }
  }
  return findings;
}

/* ----------------------------------------------------------------- any */

function ruleExplicitAny(files: FileEntry[]): Finding[] {
  const findings: Finding[] = [];
  for (const file of files) {
    const matches = [...file.text.matchAll(/(?::\s*any\b|\bas\s+any\b)/g)];
    if (matches.length === 0) continue;
    const first = matches[0];
    if (first?.index === undefined) continue;
    const line = file.text.slice(0, first.index).split("\n").length;
    const places = matches
      .slice(0, 3)
      .map((match) => {
        const index = match.index ?? 0;
        return `${file.rel}:${file.text.slice(0, index).split("\n").length}`;
      })
      .join(", ");
    findings.push({
      id: findingId("explicit-any", file.rel, line, `any × ${matches.length}`),
      rule: "explicit-any",
      title: `Тип any: ${matches.length} мест`,
      detail: `${file.rel} — ${places}. any отключает проверку типов в этом месте.`,
      recommendation:
        "Замени any на unknown и сузь тип проверкой (typeof, zod-схема). Компилятор подскажет, где нужен guard.",
      severity: "medium",
      category: "quality",
      file: file.rel,
      line,
      fixable: false,
    });
  }
  return findings;
}

/* ------------------------------------------------------ большие файлы */

const LARGE_FILE_LINES = 800;

function ruleLargeFiles(files: FileEntry[]): Finding[] {
  const findings: Finding[] = [];
  for (const file of files) {
    if (file.rel.startsWith("tests/")) continue;
    const lines = file.lines.length;
    if (lines <= LARGE_FILE_LINES) continue;
    findings.push({
      id: findingId("large-file", file.rel, 1, `Файл ${lines} строк`),
      rule: "large-file",
      title: `Большой файл: ${lines} строк`,
      detail: `${file.rel} длиннее ${LARGE_FILE_LINES} строк: в нём сложно найти нужное место и дорого ревьюить.`,
      recommendation:
        "Раздели файл по ответственности: вынеси чистые функции и типы, оставь в файле точку входа. Правка ручная: автомат не знает границ модуля.",
      severity: "low",
      category: "refactor",
      file: file.rel,
      line: 1,
      fixable: false,
    });
  }
  return findings;
}

/* --------------------------------------------------- конец файла с \n */

function ruleMissingNewline(files: FileEntry[]): Finding[] {
  const findings: Finding[] = [];
  for (const file of files) {
    if (file.text === "" || file.text.endsWith("\n")) continue;
    const op = appendNewlineOp(file.text);
    const line = file.lines.length;
    findings.push({
      id: findingId("final-newline", file.rel, line, "Нет перевода строки в конце"),
      rule: "final-newline",
      title: "Нет перевода строки в конце файла",
      detail: `${file.rel}: последняя строка без \\n — diff «склеивает» файлы и цепляет лишнюю строку.`,
      recommendation: "Примени автоправку: добавится один \\n в конец, код не меняется.",
      severity: "low",
      category: "format",
      file: file.rel,
      line,
      fixable: true,
      fix: { file: file.rel, contentHash: hashOf(file.text), ops: [op] },
      preview: { before: "(конец файла без \\n)", after: "(конец файла с \\n)" },
    });
  }
  return findings;
}
