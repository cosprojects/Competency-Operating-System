#!/usr/bin/env node
/**
 * Снимки P0-стенда рынка: рейл профессии и результат матрицы с демо-черновиком.
 *
 *   MARKET_DEMO=1 npm --workspace apps/web run dev -- -p 3101
 *   node scripts/qa/market-preview.mjs --base http://127.0.0.1:3101
 *
 * Использует Chrome DevTools Protocol без npm-зависимостей. Черновик матрицы
 * кладётся в localStorage до открытия /plan/result; в БД ничего не пишется.
 * Скриншоты — в docs/12-release/reports/screenshots/market-p0/<дата>/.
 */
import { spawn } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const args = process.argv.slice(2);
const arg = (name, fallback) => {
  const index = args.indexOf(name);
  return index >= 0 && args[index + 1] ? args[index + 1] : fallback;
};

const BASE = arg("--base", "http://localhost:3101").replace(/\/$/, "");
const OUT = arg("--out", "docs/12-release/reports/screenshots/market-p0");
const CHROME =
  process.env.CHROME_PATH ?? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const PORT = Number(process.env.CHROME_DEBUG_PORT ?? 9444);
const USER_DATA_DIR = join(tmpdir(), `axiona-market-${Date.now()}`);
const date = new Date().toISOString().slice(0, 10);
const dir = join(OUT, date);

mkdirSync(dir, { recursive: true });

const grades = JSON.parse(
  readFileSync("src/methodology/v1/matrix/content/grades/uxui.json", "utf8"),
).grades;
const grade = grades.find((item) => item.code === "designer") ?? grades[0];
const levels = {};
grade.requirements.forEach((requirement, index) => {
  levels[requirement.competencyId] = [2, 3, 2, 1, 3, 4][index % 6];
});
const draft = {
  professionSlug: "uxui",
  gradeCode: grade.code,
  levels,
  savedAt: new Date().toISOString(),
};

function wait(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function waitForHttp(url, timeoutMs = 20_000) {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    try {
      const response = await fetch(url);
      if (response.ok) return response;
    } catch {
      // Chrome ещё поднимается.
    }
    await wait(200);
  }
  throw new Error(`не дождались ${url}`);
}

const chrome = spawn(
  CHROME,
  [
    "--headless=new",
    "--no-sandbox",
    "--disable-setuid-sandbox",
    "--disable-dev-shm-usage",
    "--disable-gpu",
    `--remote-debugging-port=${PORT}`,
    `--user-data-dir=${USER_DATA_DIR}`,
    "about:blank",
  ],
  { stdio: "ignore" },
);

const errors = [];
let ws;
let nextId = 1;
const pending = new Map();

function send(method, params = {}) {
  const id = nextId++;
  return new Promise((resolve, reject) => {
    pending.set(id, { resolve, reject });
    ws.send(JSON.stringify({ id, method, params }));
  });
}

function waitForLoad() {
  return new Promise((resolve) => {
    const onMessage = (event) => {
      const message = JSON.parse(event.data);
      if (message.method === "Page.loadEventFired") {
        ws.removeEventListener("message", onMessage);
        resolve();
      }
    };
    ws.addEventListener("message", onMessage);
    setTimeout(resolve, 8_000);
  });
}

async function evaluate(expression, awaitPromise = false) {
  const result = await send("Runtime.evaluate", {
    expression,
    awaitPromise,
    returnByValue: true,
  });
  if (result.exceptionDetails) {
    throw new Error(result.exceptionDetails.text ?? "evaluate failed");
  }
  return result.result?.value;
}

async function settle() {
  await evaluate(`(() => {
    const style = document.createElement("style");
    style.textContent = "*,*::before,*::after{animation-duration:0.001s!important;animation-delay:0s!important;transition-duration:0.001s!important;}";
    document.head.appendChild(style);
    document.querySelector(".consent-banner .button.secondary")?.click();
    document.querySelector(".cookie-modal .button.secondary")?.click();
  })()`).catch(() => {});
  await wait(1_200);
}

async function navigate(url) {
  await send("Page.navigate", { url });
  await waitForLoad();
  await wait(1_200);
  await settle();
}

async function screenshot(name, fullPage = true) {
  let clip;
  if (fullPage) {
    const metrics = await send("Page.getLayoutMetrics");
    const size = metrics.cssContentSize ?? metrics.contentSize;
    clip = { x: 0, y: 0, width: Math.ceil(size.width), height: Math.ceil(size.height), scale: 1 };
  }
  const result = await send("Page.captureScreenshot", {
    format: "png",
    captureBeyondViewport: fullPage,
    ...(clip ? { clip } : {}),
  });
  writeFileSync(join(dir, `${name}.png`), Buffer.from(result.data, "base64"));
  return join(dir, `${name}.png`);
}

try {
  await waitForHttp(`http://127.0.0.1:${PORT}/json/version`);
  const targetResponse = await fetch(
    `http://127.0.0.1:${PORT}/json/new?${encodeURIComponent(`${BASE}/`)}`,
    { method: "PUT" },
  );
  const target = await targetResponse.json();
  ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    ws.addEventListener("open", resolve, { once: true });
    ws.addEventListener("error", reject, { once: true });
  });
  ws.addEventListener("message", (event) => {
    const message = JSON.parse(event.data);
    if (message.id && pending.has(message.id)) {
      const { resolve, reject } = pending.get(message.id);
      pending.delete(message.id);
      if (message.error) reject(new Error(message.error.message));
      else resolve(message.result);
      return;
    }
    if (message.method === "Runtime.exceptionThrown") {
      errors.push(message.params.exceptionDetails?.text ?? "exception");
    }
    if (message.method === "Log.entryAdded" && message.params.entry.level === "error") {
      errors.push(message.params.entry.text);
    }
  });

  await send("Page.enable");
  await send("Runtime.enable");
  await send("Log.enable");
  await send("Emulation.setDeviceMetricsOverride", {
    width: 1280,
    height: 900,
    deviceScaleFactor: 1,
    mobile: false,
  });

  await navigate(`${BASE}/`);
  await evaluate(`localStorage.setItem("axiona.matrixDraft.v1", ${JSON.stringify(JSON.stringify(draft))})`);

  await navigate(`${BASE}/professions/uxui`);
  await screenshot("profession-rail-closed");
  await evaluate(`document.querySelector(".demand-switch [data-layer=demand]")?.click()`);
  await wait(500);
  const blockText = await evaluate(`document.querySelector(".demand-list")?.innerText ?? ""`);
  const nodes = await evaluate(`document.querySelectorAll(".graph-node .demand-meter").length`);
  await evaluate(`document.querySelector(".demand-list button")?.click()`);
  await wait(900);
  await evaluate(`document.querySelector(".demand-detail summary")?.click()`);
  await wait(350);
  await screenshot("profession-market-viewport", false);
  await screenshot("profession-rail-open");

  await evaluate(`document.querySelector(".demand-detail a.button")?.click()`);
  await wait(1200);
  const gradeFocus = await evaluate(`!!document.querySelector(".demand-focus")`);
  await navigate(`${BASE}/plan/result`);
  await wait(1_500);
  const resultText = await evaluate(`document.querySelector(".plan-result")?.innerText ?? ""`);
  await screenshot("matrix-result");

  await send("Emulation.setDeviceMetricsOverride", {
    width: 360,
    height: 800,
    deviceScaleFactor: 1,
    mobile: true,
  });
  await navigate(`${BASE}/professions/uxui`);
  await evaluate(`document.querySelector(".demand-switch [data-layer=demand]")?.click()`);
  await wait(500);
  const mobile = await evaluate(`!!document.querySelector(".demand-list button") && document.documentElement.scrollWidth <= innerWidth`);
  await screenshot("profession-rail-mobile");

  const report = {
    base: BASE,
    generatedAt: new Date().toISOString(),
    screenshots: dir,
    checks: {
      marketBlock: blockText.includes("Что ищут работодатели"),
      gradeFocus, mobile, nodes,
      demoLabel: blockText.includes("вымышлены"),
      marketNumbers: /12 из 24/.test(blockText),
      matrixMarketSummary: resultText.includes("Упоминания считаем"),
      matrixMarketHint: resultText.includes("По вакансиям") && /\d+ из 24/.test(resultText),
      errors,
    },
  };
  writeFileSync(join(dir, "report.json"), `${JSON.stringify(report, null, 2)}\n`, "utf8");
  console.log(JSON.stringify(report, null, 2));
  if (!gradeFocus || !mobile || nodes !== 17 || !report.checks.marketBlock || !report.checks.matrixMarketHint) process.exitCode = 1;
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
} finally {
  try {
    ws?.close();
  } catch {
    // ignore
  }
  chrome.kill();
}
