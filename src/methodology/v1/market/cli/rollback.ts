/**
 * Откат latest.json на предыдущий снимок.
 *
 *   npm run market:rollback -- --to 2026-12-08
 */
import { copyFileSync, existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { writeJson } from "../content-build.ts";

function flag(name: string): string | undefined {
  const index = process.argv.indexOf(`--${name}`);
  if (index === -1) return undefined;
  const value = process.argv[index + 1];
  return value && !value.startsWith("--") ? value : undefined;
}
const to = flag("to");
if (!to) {
  console.error("market:rollback: нужен --to <snapshotId>");
  process.exit(1);
}
const file = path.resolve(`src/methodology/v1/market/content/snapshots/${to}.json`);
if (!existsSync(file)) {
  console.error(`market:rollback: снимка ${to} нет`);
  process.exit(1);
}
const snapshot = JSON.parse(readFileSync(file, "utf8")) as { snapshotId: string };
writeJson(path.resolve("src/methodology/v1/market/content/latest.json"), snapshot);
const indexPath = path.resolve("src/methodology/v1/market/content/index.json");
if (existsSync(indexPath)) {
  const index = JSON.parse(readFileSync(indexPath, "utf8")) as {
    current?: string | null;
    updatedAt?: string;
  };
  index.current = snapshot.snapshotId;
  index.updatedAt = new Date().toISOString().slice(0, 10);
  writeJson(indexPath, index);
}
const generated = path.resolve("apps/web/src/content/generated/market/latest.json");
if (existsSync(path.dirname(generated))) {
  copyFileSync(path.resolve("src/methodology/v1/market/content/latest.json"), generated);
}
console.log(`market:rollback: latest → ${snapshot.snapshotId}`);
