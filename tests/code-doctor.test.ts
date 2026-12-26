import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, describe, it } from "node:test";
import { applyFindings, readState, rollback, scan } from "../scripts/code-doctor/engine.ts";
import { applyOps, diffStats, looksGenerated, previewOf } from "../scripts/code-doctor/fsutil.ts";

const roots: string[] = [];

after(() => {
  for (const root of roots) fs.rmSync(root, { recursive: true, force: true });
});

function fixture(files: Record<string, string>): string {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "cos-doctor-"));
  roots.push(root);
  for (const [rel, content] of Object.entries(files)) {
    const absolute = path.join(root, rel);
    fs.mkdirSync(path.dirname(absolute), { recursive: true });
    fs.writeFileSync(absolute, content, "utf8");
  }
  return root;
}

const BASE_FILES = (): Record<string, string> => ({
  "package.json": JSON.stringify({ name: "doctor-fixture", version: "1.0.0", scripts: { typecheck: "node -e \"process.exit(0)\"" } }, null, 2),
  "tsconfig.json": JSON.stringify(
    {
      compilerOptions: { target: "ES2022", module: "ESNext", moduleResolution: "Bundler", strict: true, noEmit: true },
      include: ["src/**/*.ts"],
    },
    null,
    2,
  ),
  "src/core.ts": "export function sum(left: number, right: number): number {\n  return left + right;\n}\n",
  "src/dead.ts":
    'import { sum } from "./core.ts";\nimport type { Nope } from "./core.ts";\n\nexport const used = 1;\n',
  "src/mutable.ts": 'let counter = 0;\ncounter += 1;\nconsole.log(counter);\n',
  "src/stable.ts": "let fixed = 1;\nexport const value = fixed;",
  "agent-console.json": JSON.stringify(
    { version: 1, project: "Fixture", agents: [{ id: "a", name: "A", contract: "agents/AGENTS-a.md", commands: [] }] },
    null,
    2,
  ),
  "docs/README.md": "# Docs\n\n[битая ссылка](./missing.md)\n",
});

describe("отсев сгенерированных файлов", () => {
  it("узнаёт минифицированный файл по строке-монстру", () => {
    assert.equal(looksGenerated("src/generated-cluster.ts", `export const blob = "${"A".repeat(3000)}";\n`), true);
    assert.equal(looksGenerated("src/plain.ts", "export const answer = 42;\n"), false);
    assert.equal(looksGenerated("apps/web/src/vendor/lib.ts", "export const x = 1;\n"), true);
  });
});

describe("правки по смещениям", () => {
  it("заменяет и удаляет фрагменты, сохраняя остальной текст", () => {
    const text = "alpha\nbeta\ngamma\n";
    const replaced = applyOps(text, [{ start: 0, end: 5, text: "ALPHA" }]);
    assert.equal(replaced.ok, true);
    if (replaced.ok) assert.equal(replaced.text, "ALPHA\nbeta\ngamma\n");
    const deleted = applyOps(text, [{ start: 6, end: 11, text: "" }]);
    assert.equal(deleted.ok, true);
    if (deleted.ok) assert.equal(deleted.text, "alpha\ngamma\n");
  });

  it("отказывает, когда правки пересекаются или выходят за границы", () => {
    const text = "abcdef";
    const overlap = applyOps(text, [
      { start: 0, end: 4, text: "x" },
      { start: 2, end: 5, text: "y" },
    ]);
    assert.equal(overlap.ok, false);
    const outside = applyOps(text, [{ start: 0, end: 99, text: "x" }]);
    assert.equal(outside.ok, false);
  });

  it("показывает строку «было → стало»", () => {
    const preview = previewOf("let value = 1;\n", [{ start: 0, end: 3, text: "const" }]);
    assert.equal(preview?.before, "let value = 1;");
    assert.equal(preview?.after, "const value = 1;");
  });

  it("считает добавленные и удалённые строки", () => {
    assert.deepEqual(diffStats("a\nb\n", "a\nB\n"), { added: 1, removed: 1 });
    assert.deepEqual(diffStats("a\n", "a\nb\n"), { added: 2, removed: 1 });
  });
});

describe("итерация проверки", () => {
  it("находит мёртвые импорты, let без переприсваивания, отсутствие \\n и битый манифест", async () => {
    const root = fixture(BASE_FILES());
    const iteration = await scan(root, { skip: ["typecheck", "web-typecheck", "test", "copy"] });
    const rules = new Set(iteration.findings.map((finding) => finding.rule));
    assert.equal(rules.has("unused-import"), true);
    assert.equal(rules.has("let-const"), true);
    assert.equal(rules.has("final-newline"), true);
    assert.equal(rules.has("doc-link"), true);
    assert.equal(rules.has("manifest"), true);

    const unused = iteration.findings.find((finding) => finding.rule === "unused-import" && finding.title.includes("Nope"));
    assert.ok(unused !== undefined);
    assert.equal(unused.fixable, true);

    const mutable = iteration.findings.filter((finding) => finding.rule === "let-const");
    assert.equal(mutable.length, 1);
    assert.match(mutable[0]?.file ?? "", /stable\.ts$/);

    assert.equal(iteration.summary.verdict, "attention");
    assert.ok(fs.existsSync(path.join(root, iteration.reportPath)));
    const state = await readState(root);
    assert.equal(state.lastIteration?.id, iteration.id);
    assert.equal(state.history.length, 1);
  });

  it("не запускает проверки, если они перечислены в skip", async () => {
    const root = fixture(BASE_FILES());
    const iteration = await scan(root, { skip: ["typecheck", "web-typecheck", "test", "copy"] });
    assert.deepEqual(iteration.checks, []);
  });
});

describe("AST-правила не путают типы с мёртвым кодом", () => {
  it("оставляет используемый тип в type-only импорте и удаляет только мёртвое имя", async () => {
    const root = fixture({
      ...BASE_FILES(),
      "src/types.ts": "export interface Used { value: number }\nexport interface Dead { other: number }\n",
      "src/consume.ts":
        'import type { Dead, Used } from "./types.ts";\n\nexport const item: Used = { value: 1 };\n',
    });
    const iteration = await scan(root, { skip: ["typecheck", "web-typecheck", "test", "copy"] });
    const finding = iteration.findings.find(
      (entry) => entry.rule === "unused-import" && entry.file === "src/consume.ts",
    );
    assert.ok(finding !== undefined);
    assert.match(finding.title, /Dead/);
    assert.doesNotMatch(finding.title, /Used/);
    const result = await applyFindings(root, { all: false, findingIds: [finding.id], skipChecks: true });
    assert.equal(result.ok, true);
    const text = fs.readFileSync(path.join(root, "src/consume.ts"), "utf8");
    assert.match(text, /import type \{ Used \}/);
    assert.equal(text.includes("Dead"), false);
  });
});

describe("импорты встроенных модулей Node", () => {
  it("удаляет строку целиком, а не оставляет пустой side-effect импорт", async () => {
    const root = fixture({
      ...BASE_FILES(),
      "src/node.ts": 'import { createHash } from "node:crypto";\n\nexport const value = 1;\n',
    });
    const iteration = await scan(root, { skip: ["typecheck", "web-typecheck", "test", "copy"] });
    const finding = iteration.findings.find(
      (entry) => entry.rule === "unused-import" && entry.file === "src/node.ts",
    );
    assert.ok(finding !== undefined);
    await applyFindings(root, { all: false, findingIds: [finding.id], skipChecks: true });
    const text = fs.readFileSync(path.join(root, "src/node.ts"), "utf8");
    assert.equal(text.includes("node:crypto"), false);
    assert.match(text, /export const value = 1;/);
  });
});

describe("применение и откат", () => {
  it("применяет выбранные правки и откатывает пачку по бэкапу", async () => {
    const root = fixture(BASE_FILES());
    const iteration = await scan(root, { skip: ["typecheck", "web-typecheck", "test", "copy"] });
    const selected = iteration.findings.filter((finding) => finding.rule === "unused-import");
    assert.ok(selected.length > 0);

    const result = await applyFindings(root, {
      all: false,
      findingIds: selected.map((finding) => finding.id),
      skipChecks: true,
    });
    assert.equal(result.ok, true);
    assert.equal(result.batch?.status, "applied");
    assert.equal(result.batch?.files.length, 1);
    const changed = fs.readFileSync(path.join(root, "src/dead.ts"), "utf8");
    assert.equal(changed.includes("Nope"), false);
    assert.equal(changed.includes("sum"), false);
    assert.match(changed, /import "\.\/core\.ts";/);

    const rolled = await rollback(root, { batchId: result.batch?.id, skipChecks: true });
    assert.equal(rolled.ok, true);
    assert.equal(rolled.batch?.status, "rolled-back");
    assert.match(fs.readFileSync(path.join(root, "src/dead.ts"), "utf8"), /Nope/);
  });

  it("отказывает, если файл изменился после итерации", async () => {
    const root = fixture(BASE_FILES());
    const iteration = await scan(root, { skip: ["typecheck", "web-typecheck", "test", "copy"] });
    const finding = iteration.findings.find((entry) => entry.rule === "final-newline");
    assert.ok(finding !== undefined);
    fs.appendFileSync(path.join(root, "src/stable.ts"), "\nлишняя строка без перевода строки", "utf8");
    const result = await applyFindings(root, { all: false, findingIds: [finding.id], skipChecks: true });
    assert.equal(result.ok, false);
    assert.match(result.reason, /изменился после итерации/);
  });

  it("сам откатывает правку, если проверки после неё падают", async () => {
    const root = fixture({
      ...BASE_FILES(),
      "package.json": JSON.stringify(
        {
          name: "doctor-fixture",
          version: "1.0.0",
          scripts: { typecheck: "node -e \"process.exit(require('fs').existsSync('fail-marker') ? 1 : 0)\"" },
        },
        null,
        2,
      ),
      "fail-marker": "",
    });
    const iteration = await scan(root, { skip: ["typecheck", "web-typecheck", "test", "copy"] });
    const finding = iteration.findings.find((entry) => entry.rule === "final-newline" && entry.file === "src/stable.ts");
    assert.ok(finding !== undefined);
    const before = fs.readFileSync(path.join(root, "src/stable.ts"), "utf8");

    const result = await applyFindings(root, { all: false, findingIds: [finding.id] });
    assert.equal(result.ok, false);
    assert.equal(result.batch?.status, "rolled-back");
    assert.match(result.reason, /сломала проверки/);
    assert.equal(fs.readFileSync(path.join(root, "src/stable.ts"), "utf8"), before);

    const state = await readState(root);
    assert.equal(state.batches[0]?.status, "rolled-back");
  });

  it("не даёт откатить пачку, если файл правили руками", async () => {
    const root = fixture(BASE_FILES());
    const iteration = await scan(root, { skip: ["typecheck", "web-typecheck", "test", "copy"] });
    const finding = iteration.findings.find((entry) => entry.rule === "final-newline");
    assert.ok(finding !== undefined);
    const applied = await applyFindings(root, { all: false, findingIds: [finding.id], skipChecks: true });
    assert.equal(applied.ok, true);
    fs.appendFileSync(path.join(root, "src/stable.ts"), "\n// ручная правка после", "utf8");

    const refused = await rollback(root, { batchId: applied.batch?.id, skipChecks: true });
    assert.equal(refused.ok, false);
    assert.match(refused.reason, /изменился после правки/);

    const forced = await rollback(root, { batchId: applied.batch?.id, skipChecks: true, force: true });
    assert.equal(forced.ok, true);
  });
});

describe("состояние для панели", () => {
  it("пишет состояние с находками и пачками в .agent-doctor/state.json", async () => {
    const root = fixture(BASE_FILES());
    const iteration = await scan(root, { skip: ["typecheck", "web-typecheck", "test", "copy"] });
    const finding = iteration.findings.find((entry) => entry.fixable);
    assert.ok(finding !== undefined);
    await applyFindings(root, { all: false, findingIds: [finding.id], skipChecks: true });

    const raw = JSON.parse(fs.readFileSync(path.join(root, ".agent-doctor/state.json"), "utf8")) as {
      version: number;
      lastIteration: { findings: { id: string; fixable: boolean }[] };
      batches: { status: string }[];
    };
    assert.equal(raw.version, 1);
    assert.equal(Array.isArray(raw.lastIteration.findings), true);
    assert.equal(typeof raw.lastIteration.findings[0]?.fixable, "boolean");
    assert.equal(raw.batches[0]?.status, "applied");
  });
});
