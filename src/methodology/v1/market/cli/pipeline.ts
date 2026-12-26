/**
 * Оркестратор P0: сбор → разметка → агрегация → валидация.
 *
 *   npm run market:pipeline -- --run 2026-12-08
 *   npm run market:pipeline -- --demo
 *
 * На первом провале останавливается; предыдущий latest.json не трогается.
 */
import { spawnSync } from "node:child_process";

const args = process.argv.slice(2);
const demo = args.includes("--demo");
const runIndex = args.indexOf("--run");
const runArg = runIndex >= 0 ? args[runIndex + 1] : undefined;
const run = runArg && !runArg.startsWith("--") ? runArg : new Date().toISOString().slice(0, 10);

function step(script: string, extra: string[] = []): void {
  const result = spawnSync("npm", ["run", script, "--", ...extra], { stdio: "inherit" });
  if (result.status !== 0) {
    console.error(`market:pipeline: ${script} завершился с кодом ${result.status}`);
    process.exit(result.status ?? 1);
  }
}

if (demo) {
  step("market:demo");
  step("market:validate");
  step("market:benchmark");
  process.exit(0);
}

step("market:collect", ["--run", run]);
step("market:map", ["--run", run]);
step("market:benchmark");
step("market:aggregate", ["--run", run, "--write"]);
step("market:validate");
