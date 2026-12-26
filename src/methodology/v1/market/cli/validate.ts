/**
 * Проверка снимка рынка P0.
 *
 *   npm run market:validate
 *
 * Проверяет схему, арифметику долей, цитаты, PII, размер и привязку к версии
 * матрицы. Для status:"ready" версия матрицы должна совпадать.
 */
import { readFileSync, statSync } from "node:fs";
import path from "node:path";
import {
  loadMatrixCompetencies,
  loadMatrixContentVersion,
  loadModelCompetencies,
  loadP0Pool,
} from "../content-build.ts";
import { MAX_SNAPSHOT_BYTES, validateMarketSnapshot } from "../validate.ts";
import type { MarketSnapshot } from "../types.ts";

const root = process.cwd();

function flag(name: string): string | undefined {
  const index = process.argv.indexOf(`--${name}`);
  if (index === -1) return undefined;
  const value = process.argv[index + 1];
  return value && !value.startsWith("--") ? value : undefined;
}

function readSnapshot(file: string): MarketSnapshot | null {
  try {
    const bytes = statSync(path.join(root, file)).size;
    if (bytes > MAX_SNAPSHOT_BYTES) {
      console.error(`${file}: ${bytes} байт, больше лимита ${MAX_SNAPSHOT_BYTES}`);
      return null;
    }
    return JSON.parse(readFileSync(path.join(root, file), "utf8")) as MarketSnapshot;
  } catch {
    return null;
  }
}

const pool = new Set(loadP0Pool());
const matrixIds = new Set(Object.keys(loadMatrixCompetencies()));
const modelIds = new Set(loadModelCompetencies().map((item) => item.id));
const matrixVersion = loadMatrixContentVersion();
const context = { pool, matrixIds, currentMatrixContentVersion: matrixVersion };
const requested = flag("file");
const errors: string[] = [];
const warnings: string[] = [];

for (const id of pool) if (!modelIds.has(id)) errors.push(`P0-пул: ${id} нет в модели`);

const files = requested
  ? [requested]
  : ["src/methodology/v1/market/content/latest.json", "src/methodology/v1/market/content/demo/latest.json"];
const snapshots: MarketSnapshot[] = [];
for (const file of files) {
  const snapshot = readSnapshot(file);
  if (!snapshot) {
    if (file.endsWith("latest.json") && file.includes("/demo/")) warnings.push(`${file}: отсутствует`);
    else errors.push(`${file}: не читается`);
    continue;
  }
  snapshots.push(snapshot);
  const result = validateMarketSnapshot(snapshot, { ...context, file });
  errors.push(...result.errors);
  warnings.push(...result.warnings);
}

if (errors.length > 0) {
  console.error(`market:validate: FAIL (${errors.length})`);
  for (const error of errors) console.error(`  ✗ ${error}`);
  for (const warning of warnings) console.error(`  ! ${warning}`);
  process.exit(1);
}
const latest = snapshots[0];
console.log(
  `market:validate: PASS; ${latest?.snapshotId ?? "?"} (${latest?.status ?? "?"})` +
    (requested ? "" : `; демо ${snapshots[1]?.snapshotId ?? "—"}`),
);
for (const warning of warnings) console.log(`  ! ${warning}`);
