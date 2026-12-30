#!/usr/bin/env node
/**
 * Проверка локального стенда DS-09.5 через Chrome DevTools Protocol.
 *
 *   LEARNING_STAND=1 npm --workspace apps/web run dev -- -p 3102
 *   node --experimental-strip-types scripts/qa/learning-components-stand.mjs \
 *     --base http://127.0.0.1:3102
 *
 * Стенд синтетический: БД, внешние API и ключи не используются. Скрипт
 * проходит состояния «до ответа → подсказка → ошибка → неверный ответ →
 * повтор → успех/эксперт», проверяет отсутствие эталона в DOM, клавиатуру,
 * фокус и отсутствие горизонтального переполнения на 1440/1024/390/320.
 */
import { spawn } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  LEARNING_COMPONENT_FORMATS,
} from "../../src/methodology/v1/learning-components/constants.ts";
import {
  SYNTHETIC_COMPONENT_TASKS,
  syntheticTaskFor,
  syntheticCorrectResponse,
  syntheticWrongResponse,
} from "../../src/methodology/v1/learning-components/fixtures.ts";

const args = process.argv.slice(2);
const arg = (name, fallback) => {
  const index = args.indexOf(name);
  return index >= 0 && args[index + 1] ? args[index + 1] : fallback;
};

const BASE = arg("--base", "http://127.0.0.1:3102").replace(/\/$/, "");
const OUT = arg("--out", "local-axiona/DS-09/screenshots/DS-09.5");
const CHROME = process.env.CHROME_PATH ?? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const PORT = Number(process.env.CHROME_DEBUG_PORT ?? 9455);
const USER_DATA_DIR = join(tmpdir(), `axiona-learning-stand-${Date.now()}`);
mkdirSync(OUT, { recursive: true });

function wait(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function waitForHttp(url, timeoutMs = 30_000) {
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
    setTimeout(resolve, 10_000);
  });
}

async function evaluate(expression, awaitPromise = false) {
  const result = await send("Runtime.evaluate", {
    expression,
    awaitPromise,
    returnByValue: true,
  });
  if (result.exceptionDetails) {
    throw new Error(result.exceptionDetails.exception?.description ?? result.exceptionDetails.text ?? "evaluate failed");
  }
  return result.result?.value;
}

async function navigate(url) {
  await send("Page.navigate", { url });
  await waitForLoad();
  await wait(2_000);
}

async function setViewport(width, height) {
  await send("Emulation.setDeviceMetricsOverride", {
    width,
    height,
    deviceScaleFactor: 1,
    mobile: false,
  });
  await wait(350);
}

async function screenshotFull(name) {
  const metrics = await send("Page.getLayoutMetrics");
  const size = metrics.cssContentSize ?? metrics.contentSize;
  const result = await send("Page.captureScreenshot", {
    format: "png",
    captureBeyondViewport: true,
    clip: {
      x: 0,
      y: 0,
      width: Math.ceil(size.width),
      height: Math.ceil(size.height),
      scale: 1,
    },
  });
  const path = join(OUT, `${name}.png`);
  writeFileSync(path, Buffer.from(result.data, "base64"));
  return path;
}

async function screenshotElement(taskId, name) {
  const rect = await evaluate(`(() => {
    const root = document.querySelector('article[data-task-id="${taskId}"]');
    if (!root) return null;
    root.scrollIntoView({ block: "center" });
    const r = root.getBoundingClientRect();
    return {
      x: Math.max(0, r.left + window.scrollX - 8),
      y: Math.max(0, r.top + window.scrollY - 8),
      width: Math.ceil(r.width + 16),
      height: Math.ceil(r.height + 16),
    };
  })()`);
  if (!rect) throw new Error(`Не найден элемент задачи ${taskId}`);
  const result = await send("Page.captureScreenshot", {
    format: "png",
    captureBeyondViewport: true,
    clip: { ...rect, scale: 1 },
  });
  const path = join(OUT, `${name}.png`);
  writeFileSync(path, Buffer.from(result.data, "base64"));
  return path;
}

function rootExpr(taskId) {
  return `document.querySelector('article[data-task-id="${taskId}"]')`;
}

async function clickInRoot(taskId, selector) {
  const clicked = await evaluate(`(() => {
    const root = ${rootExpr(taskId)};
    if (!root) return false;
    const node = root.querySelector(${JSON.stringify(selector)});
    if (!node) return false;
    node.click();
    return true;
  })()`);
  if (!clicked) throw new Error(`Не найден ${selector} в ${taskId}`);
}

async function clickButtonByText(taskId, text) {
  const clicked = await evaluate(`(() => {
    const root = ${rootExpr(taskId)};
    if (!root) return false;
    const button = [...root.querySelectorAll("button")].find((node) => (node.textContent ?? "").includes(${JSON.stringify(text)}));
    if (!button) return false;
    button.click();
    return true;
  })()`);
  if (!clicked) throw new Error(`Не найдена кнопка «${text}» в ${taskId}`);
}

async function setInputValue(taskId, selector, value) {
  const ok = await evaluate(`(() => {
    const root = ${rootExpr(taskId)};
    if (!root) return false;
    const node = root.querySelector(${JSON.stringify(selector)});
    if (!node) return false;
    const proto = node instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
    const setter = Object.getOwnPropertyDescriptor(proto, "value").set;
    setter.call(node, ${JSON.stringify(value)});
    node.dispatchEvent(new Event("input", { bubbles: true }));
    return true;
  })()`);
  if (!ok) throw new Error(`Не найден input ${selector} в ${taskId}`);
  await wait(60);
}

async function waitForState(taskId, kind, timeoutMs = 8_000) {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    const state = await evaluate(`(() => {
      const root = ${rootExpr(taskId)};
      if (!root) return null;
      const result = root.querySelector("[data-result-status]");
      const alert = root.querySelector('[role="alert"]');
      return {
        resultStatus: result?.getAttribute("data-result-status") ?? null,
        resultTitle: result?.querySelector("h3")?.textContent ?? null,
        alertText: alert?.textContent ?? null,
        attemptText: root.querySelector("[title]")?.textContent ?? null,
      };
    })()`);
    if (kind === "result" && state?.resultStatus) return state;
    if (kind === "error" && state?.alertText) return state;
    await wait(120);
  }
  throw new Error(`Не дождались ${kind} в ${taskId}`);
}

async function fillResponse(taskId, task, response) {
  if (task.format === "quiz") {
    for (const id of response.selectedOptionIds) {
      await clickInRoot(taskId, `input[value="${id}"]`);
    }
    return;
  }
  if (task.format === "comparison") {
    await clickInRoot(taskId, `input[value="${response.selectedOptionId}"]`);
    return;
  }
  if (task.format === "error_finding") {
    for (const id of response.errorItemIds) {
      await clickInRoot(taskId, `input[value="${id}"]`);
    }
    await clickInRoot(taskId, `input[value="${response.fixId}"]`);
    return;
  }
  if (task.format === "open_solution") {
    await setInputValue(taskId, "textarea", response.text);
  }
}

async function reorderSequence(taskId, targetOrder) {
  const maxSteps = targetOrder.length * targetOrder.length * 2;
  let steps = 0;
  for (let targetIndex = 0; targetIndex < targetOrder.length; targetIndex += 1) {
    const id = targetOrder[targetIndex];
    while (steps < maxSteps) {
      const currentIndex = await evaluate(`(() => {
        const root = ${rootExpr(taskId)};
        if (!root) return -1;
        const items = [...root.querySelectorAll("ol li")];
        return items.findIndex((li) => li.querySelector('[data-move="up"]')?.getAttribute("data-item") === ${JSON.stringify(id)});
      })()`);
      if (currentIndex === targetIndex) break;
      const direction = currentIndex < targetIndex ? "down" : "up";
      await clickInRoot(taskId, `[data-move="${direction}"][data-item="${id}"]`);
      await wait(90);
      steps += 1;
    }
  }
}

async function main() {
  await waitForHttp(`http://127.0.0.1:${PORT}/json/version`);
  const targetResponse = await fetch(
    `http://127.0.0.1:${PORT}/json/new?${encodeURIComponent(`${BASE}/dev/learning-components`)}`,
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
      errors.push(message.params.exceptionDetails?.exception?.description ?? message.params.exceptionDetails?.text ?? "exception");
    }
    if (message.method === "Log.entryAdded" && message.params.entry.level === "error") {
      errors.push(message.params.entry.text);
    }
  });

  await send("Page.enable");
  await send("Runtime.enable");
  await send("Log.enable");
  await send("Page.bringToFront");
  await setViewport(1440, 1000);
  await navigate(`${BASE}/dev/learning-components`);
  await evaluate(`(() => {
    document.querySelector(".consent-banner")?.remove();
    document.querySelector(".cookie-modal-backdrop")?.remove();
  })()`).catch(() => {});
  await wait(300);
  await waitForState("SYNTH-QUIZ-UXUI-01", "error", 100).catch(() => {});
  await wait(500);

  const report = {
    base: BASE,
    generatedAt: new Date().toISOString(),
    screenshots: {},
    states: {},
    checks: {},
    errors,
  };

  // Проверка утечки эталона в DOM и RSC-payload страницы.
  const pageHtml = await evaluate("document.documentElement.innerHTML");
  const leakedProse = [];
  for (const task of SYNTHETIC_COMPONENT_TASKS) {
    const key = task.answerKey;
    for (const field of ["rationale", "referenceSolution", "confidenceBoundaries", "expertInstructions"]) {
      const value = key[field];
      if (typeof value === "string" && value.length > 20 && pageHtml.includes(value)) {
        leakedProse.push(`${task.taskId}.${field}`);
      }
    }
  }
  report.checks.answerKeyLeakInDom = leakedProse;
  report.checks.answerKeyWordInDom = pageHtml.includes('"answerKey"');

  // Переиспользование: один компонент на две профессии.
  report.checks.reuse = {};
  for (const format of LEARNING_COMPONENT_FORMATS) {
    const uxui = syntheticTaskFor(format, "it.uxui");
    const graphic = syntheticTaskFor(format, "it.graphic");
    const info = await evaluate(`(() => {
      const a = document.querySelector('article[data-task-id="${uxui.taskId}"]');
      const b = document.querySelector('article[data-task-id="${graphic.taskId}"]');
      return {
        aComponent: a?.getAttribute("data-component-id") ?? null,
        bComponent: b?.getAttribute("data-component-id") ?? null,
        aFormat: a?.getAttribute("data-format") ?? null,
        bFormat: b?.getAttribute("data-format") ?? null,
      };
    })()`);
    report.checks.reuse[format] = {
      ...info,
      sameComponent: info.aComponent != null && info.aComponent === info.bComponent,
    };
  }

  for (const format of LEARNING_COMPONENT_FORMATS) {
    const task = syntheticTaskFor(format, "it.uxui");
    const taskId = task.taskId;
    report.states[format] = {};
    report.screenshots[format] = {};

    report.screenshots[format].idle = await screenshotElement(taskId, `${format}-idle`);

    // Подсказки.
    await clickButtonByText(taskId, "Показать подсказку");
    await wait(120);
    await clickButtonByText(taskId, "Показать ещё");
    await wait(120);
    const hintInfo = await evaluate(`(() => {
      const root = ${rootExpr(taskId)};
      return {
        hints: root.querySelectorAll('[id$="-hints"] ol li').length,
        text: root.querySelector('[id$="-hints"]')?.textContent ?? "",
      };
    })()`);
    report.states[format].hints = hintInfo;
    report.screenshots[format].hints = await screenshotElement(taskId, `${format}-hints`);

    if (format === "open_solution") {
      // Ошибка объёма: пустой ответ.
      await clickButtonByText(taskId, "Отправить эксперту");
      const invalid = await waitForState(taskId, "error");
      report.states[format].error = invalid;
      report.checks[`${format}ErrorFocus`] = await evaluate(
        "document.activeElement?.getAttribute('role') === 'alert'",
      );
      report.screenshots[format].error = await screenshotElement(taskId, `${format}-error`);

      const correct = syntheticCorrectResponse(task);
      await fillResponse(taskId, task, correct);
      await clickButtonByText(taskId, "Отправить эксперту");
      const expert = await waitForState(taskId, "result");
      await wait(120);
      const rubric = await evaluate(`(() => {
        const root = ${rootExpr(taskId)};
        return [...root.querySelectorAll(".rubricCode, [class*='rubricCode']")].map((node) => node.textContent);
      })()`);
      report.states[format].expert = { ...expert, rubric };
      report.checks[`${format}ResultFocus`] = await evaluate(
        `document.activeElement?.hasAttribute("data-result-status") ?? false`,
      );
      report.screenshots[format].expert = await screenshotElement(taskId, `${format}-expert`);

      await clickButtonByText(taskId, "Изменить ответ");
      await wait(150);
      const retryState = await evaluate(`(() => {
        const root = ${rootExpr(taskId)};
        return {
          formVisible: Boolean(root.querySelector("textarea")),
          textPreserved: (root.querySelector("textarea")?.value ?? "").length > 0,
          attempt: root.querySelector("[title]")?.textContent ?? "",
        };
      })()`);
      report.states[format].retry = retryState;
      report.screenshots[format].retry = await screenshotElement(taskId, `${format}-retry`);
      continue;
    }

    if (format === "sequence") {
      const wrong = syntheticWrongResponse(task);
      await reorderSequence(taskId, wrong.orderedIds);
      await clickButtonByText(taskId, "Проверить ответ");
      const failed = await waitForState(taskId, "result");
      report.states[format].error = failed;
      report.checks[`${format}ResultFocus`] = await evaluate(
        `document.activeElement?.hasAttribute("data-result-status") ?? false`,
      );
      report.screenshots[format].error = await screenshotElement(taskId, `${format}-error`);

      await clickButtonByText(taskId, "Попробовать снова");
      await wait(150);
      const retryState = await evaluate(`(() => {
        const root = ${rootExpr(taskId)};
        return {
          formVisible: Boolean(root.querySelector("ol")),
          attempt: root.querySelector("[title]")?.textContent ?? "",
        };
      })()`);
      report.states[format].retry = retryState;
      report.screenshots[format].retry = await screenshotElement(taskId, `${format}-retry`);

      const correct = syntheticCorrectResponse(task);
      await reorderSequence(taskId, correct.orderedIds);
      await clickButtonByText(taskId, "Проверить ответ");
      const passed = await waitForState(taskId, "result");
      await wait(120);
      report.states[format].success = passed;
      report.screenshots[format].success = await screenshotElement(taskId, `${format}-success`);
      continue;
    }

    // Валидационная ошибка: пустая отправка.
    await clickButtonByText(taskId, "Проверить ответ");
    const invalid = await waitForState(taskId, "error");
    report.states[format].error = invalid;
    report.checks[`${format}ErrorFocus`] = await evaluate(
      "document.activeElement?.getAttribute('role') === 'alert'",
    );
    report.screenshots[format].error = await screenshotElement(taskId, `${format}-error`);

    // Неверный ответ.
    const wrong = syntheticWrongResponse(task);
    await fillResponse(taskId, task, wrong);
    await clickButtonByText(taskId, "Проверить ответ");
    const failed = await waitForState(taskId, "result");
    report.states[format].wrong = failed;
    report.checks[`${format}ResultFocus`] = await evaluate(
      `document.activeElement?.hasAttribute("data-result-status") ?? false`,
    );
    report.screenshots[format].wrong = await screenshotElement(taskId, `${format}-wrong`);

    await clickButtonByText(taskId, "Попробовать снова");
    await wait(150);
    const retryState = await evaluate(`(() => {
      const root = ${rootExpr(taskId)};
      return {
        formVisible: !root.querySelector("[data-result-status]") && Boolean(root.querySelector("input[type='radio'], input[type='checkbox']")),
        attempt: root.querySelector("[title]")?.textContent ?? "",
        checked: root.querySelectorAll("input:checked").length,
      };
    })()`);
    report.states[format].retry = retryState;
    report.screenshots[format].retry = await screenshotElement(taskId, `${format}-retry`);

    const correct = syntheticCorrectResponse(task);
    await fillResponse(taskId, task, correct);
    await clickButtonByText(taskId, "Проверить ответ");
    const passed = await waitForState(taskId, "result");
    await wait(120);
    report.states[format].success = passed;
    report.screenshots[format].success = await screenshotElement(taskId, `${format}-success`);
  }

  // Клавиатурный тест последовательности: активация кнопки «Поднять» с Enter.
  const keyboardTask = syntheticTaskFor("sequence", "it.graphic");
  const beforeKeyboard = await evaluate(`(() => {
    const root = ${rootExpr(keyboardTask.taskId)};
    return [...root.querySelectorAll("ol li")].map((li) => li.querySelector('[data-move="up"]')?.getAttribute("data-item"));
  })()`);
  await evaluate(`(() => {
    const root = ${rootExpr(keyboardTask.taskId)};
    const button = root.querySelector('[data-move="up"][data-item="${beforeKeyboard[1]}"]');
    button.focus();
    return document.activeElement === button;
  })()`);
  await send("Input.dispatchKeyEvent", {
    type: "keyDown",
    key: "Enter",
    code: "Enter",
    text: "\r",
    unmodifiedText: "\r",
    windowsVirtualKeyCode: 13,
    nativeVirtualKeyCode: 13,
  });
  await send("Input.dispatchKeyEvent", { type: "keyUp", key: "Enter", code: "Enter", windowsVirtualKeyCode: 13, nativeVirtualKeyCode: 13 });
  await wait(250);
  const afterKeyboard = await evaluate(`(() => {
    const root = ${rootExpr(keyboardTask.taskId)};
    const active = document.activeElement;
    return {
      order: [...root.querySelectorAll("ol li")].map((li) => li.querySelector('[data-move="up"]')?.getAttribute("data-item")),
      activeIsMoveButton: active?.hasAttribute("data-move") ?? false,
      activeItem: active?.getAttribute("data-item") ?? null,
      activeTag: active?.tagName ?? null,
    };
  })()`);
  report.checks.sequenceKeyboard = {
    before: beforeKeyboard,
    after: afterKeyboard.order,
    moved: JSON.stringify(beforeKeyboard) !== JSON.stringify(afterKeyboard.order),
    focusKept: afterKeyboard.activeIsMoveButton && afterKeyboard.activeItem === beforeKeyboard[1],
  };

  // Проверка подписей и нативных контролов.
  report.checks.labeledControls = await evaluate(`(() => {
    const controls = [...document.querySelectorAll("article[data-task-id] input, article[data-task-id] textarea")];
    const unlabeled = controls.filter((node) => {
      if (node.getAttribute("aria-label") || node.getAttribute("aria-labelledby")) return false;
      if (node.closest("label")) return false;
      const id = node.getAttribute("id");
      return !(id && document.querySelector('label[for="' + id + '"]'));
    }).length;
    const tasks = document.querySelectorAll("article[data-task-id]").length;
    return { controls: controls.length, unlabeled, tasks };
  })()`);

  // Свежая страница для сопоставимых снимков без результатов прохождения.
  await navigate(`${BASE}/dev/learning-components`);
  await evaluate(`(() => {
    document.querySelector(".consent-banner")?.remove();
    document.querySelector(".cookie-modal-backdrop")?.remove();
  })()`).catch(() => {});
  await wait(300);

  // Адаптивность и отсутствие горизонтального переполнения.
  report.checks.viewports = {};
  for (const [width, height] of [[1440, 1000], [1024, 900], [390, 844], [320, 740]]) {
    await setViewport(width, height);
    await evaluate("window.scrollTo(0, 0)");
    await wait(250);
    const overflow = await evaluate(`(() => ({
      innerWidth: window.innerWidth,
      scrollWidth: document.documentElement.scrollWidth,
      overflow: document.documentElement.scrollWidth > window.innerWidth + 1,
      taskCount: document.querySelectorAll("article[data-task-id]").length,
    }))()`);
    const path = await screenshotFull(`stand-${width}`);
    report.checks.viewports[width] = { ...overflow, screenshot: path };
    if (width === 390) {
      report.screenshots.mobile = {
        comparison: await screenshotElement("SYNTH-COMPARISON-UXUI-01", "mobile-comparison"),
        sequence: await screenshotElement("SYNTH-SEQUENCE-UXUI-01", "mobile-sequence"),
        open_solution: await screenshotElement("SYNTH-OPEN-UXUI-01", "mobile-open-solution"),
      };
    }
  }

  // Мобильные размеры целей и внутренняя прокрутка таблицы.
  await setViewport(390, 844);
  await evaluate("window.scrollTo(0, 0)");
  const mobile = await evaluate(`(() => {
    const root = document.querySelector('article[data-task-id="SYNTH-COMPARISON-GRAPHIC-01"]');
    const tableWrap = root?.querySelector("[class*='tableWrap']");
    const buttons = [...document.querySelectorAll("article[data-task-id] button")].filter((b) => b.offsetParent !== null);
    const smallButtons = buttons.filter((b) => b.getBoundingClientRect().height < 40).length;
    return {
      tableScrollsInside: tableWrap ? tableWrap.scrollWidth > tableWrap.clientWidth : false,
      tableFitsWidth: tableWrap ? tableWrap.getBoundingClientRect().width <= window.innerWidth : false,
      smallButtons,
    };
  })()`);
  report.checks.mobile = mobile;

  // Возвращаем desktop для итогового отчёта.
  await setViewport(1440, 1000);
  report.finalErrors = errors;
  writeFileSync(join(OUT, "report.json"), JSON.stringify(report, null, 2));
  console.log(JSON.stringify({
    errors: report.finalErrors,
    leak: report.checks.answerKeyLeakInDom,
    answerKeyWordInDom: report.checks.answerKeyWordInDom,
    reuse: report.checks.reuse,
    sequenceKeyboard: report.checks.sequenceKeyboard,
    labeledControls: report.checks.labeledControls,
    viewports: report.checks.viewports,
    mobile: report.checks.mobile,
    out: OUT,
  }, null, 2));

  if (errors.length > 0) process.exitCode = 1;
  if (leakedProse.length > 0 || report.checks.answerKeyWordInDom) process.exitCode = 1;
  if (!report.checks.sequenceKeyboard.moved || !report.checks.sequenceKeyboard.focusKept) process.exitCode = 1;
  if (Object.values(report.checks.reuse).some((item) => !item.sameComponent)) process.exitCode = 1;
  if (Object.values(report.checks.viewports).some((item) => item.overflow)) process.exitCode = 1;
  if (report.checks.labeledControls.unlabeled > 0) process.exitCode = 1;
}

try {
  await main();
} catch (error) {
  console.error(error);
  process.exitCode = 1;
} finally {
  if (ws) ws.close();
  chrome.kill();
}
