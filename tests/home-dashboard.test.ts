import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { progressKey } from "../apps/web/src/lib/assessment.ts";
import { compareAssessments } from "../apps/web/src/lib/home-activity.ts";
import {
  isHomeAssessmentStale,
  parseProgressKey,
  parseProgressPayload,
  pickNextStep,
  selectInterruptedAssessment,
  summarizeAssessment,
  type ProgressEntry,
} from "../apps/web/src/lib/home-dashboard.ts";
import type { Row } from "../apps/web/src/lib/result-order.ts";

const descriptors = { "1": "уровень 1", "2": "уровень 2", "3": "уровень 3", "4": "уровень 4" };

function row(id: string, title: string, targetLevel: 1 | 2 | 3 | 4): Row {
  return { id, title, targetLevel, descriptors };
}

const rows: Row[] = [
  row("a", "Сценарии", 3),
  row("b", "Доступность", 2),
  row("c", "Дизайн-системы", 3),
];

const grades = [
  { code: "designer", requirementIds: ["a", "b", "c"] },
  { code: "senior", requirementIds: ["a", "b", "c"] },
];

function entry(
  owner: string | null,
  profession: string,
  grade: string,
  levels: Record<string, number>,
  savedAt: number,
  version = "v1",
): ProgressEntry {
  return {
    parts: { owner, profession, grade, version },
    levels,
    savedAt,
  };
}

describe("счётчики самооценки", () => {
  it("считает ноль ответом, а отсутствие значения — пропуском", () => {
    const summary = summarizeAssessment(["a", "b", "c", "d"], { a: 0, b: 2, d: 4 });
    assert.deepEqual(summary, { total: 4, answered: 3, skipped: 1, firstMissing: "c" });
  });

  it("пустой список не даёт ложного пропуска", () => {
    assert.deepEqual(summarizeAssessment([], {}), {
      total: 0,
      answered: 0,
      skipped: 0,
      firstMissing: null,
    });
  });
});

describe("свежесть сохранённой оценки на главной", () => {
  it("гостевой черновик без версии или с чужой версией считается устаревшим", () => {
    const freshness = (draftContentVersion?: string, matrixStale?: boolean) => ({
      source: "draft" as const,
      currentVersion: "v2",
      ...(draftContentVersion !== undefined ? { draftContentVersion } : {}),
      ...(matrixStale !== undefined ? { matrixStale } : {}),
    });
    assert.equal(isHomeAssessmentStale(freshness("v2")), false);
    assert.equal(isHomeAssessmentStale(freshness("v1")), true);
    assert.equal(isHomeAssessmentStale({ source: "draft", currentVersion: "v2" }), true);
    assert.equal(
      isHomeAssessmentStale({ source: "matrix", currentVersion: "v2", matrixStale: true }),
      true,
    );
    assert.equal(
      isHomeAssessmentStale({ source: "matrix", currentVersion: "v2", matrixStale: false }),
      false,
    );
    assert.equal(isHomeAssessmentStale({ source: "progress", currentVersion: "v2" }), false);
    assert.equal(isHomeAssessmentStale({ source: "none", currentVersion: "v2" }), false);
  });
});

describe("ключ и запись прогресса", () => {
  it("разбирает ключ, собранный progressKey, включая необычные символы", () => {
    const key = progressKey("user:42", "uxui", "designer", "v1.2:beta");
    assert.deepEqual(parseProgressKey(key), {
      owner: "user:42",
      profession: "uxui",
      grade: "designer",
      version: "v1.2:beta",
    });
  });

  it("различает гостя и владельца", () => {
    assert.equal(parseProgressKey(progressKey(null, "uxui", "designer", "v1"))?.owner, null);
    assert.equal(parseProgressKey(progressKey("u1", "uxui", "designer", "v1"))?.owner, "u1");
  });

  it("отклоняет чужие и битые ключи", () => {
    for (const key of [
      "",
      "axiona.assessment.v1.",
      "axiona.assessment.v2.1:-.1:a.1:b.1:c",
      "axiona.assessment.v1.1:-.1:a.1:b",
      "axiona.assessment.v1.5:-.1:a.1:b.1:c",
      "axiona.assessment.v1.1:x.1:a.1:b.1:c",
    ]) {
      assert.equal(parseProgressKey(key), null, key);
    }
  });

  it("разбирает payload и отбрасывает недопустимые уровни", () => {
    const raw = JSON.stringify({ levels: { a: 0, b: 4, c: 9, d: "2" }, savedAt: 1700 });
    assert.deepEqual(parseProgressPayload(raw), { levels: { a: 0, b: 4 }, savedAt: 1700 });
    assert.equal(parseProgressPayload("{}"), null);
    assert.equal(parseProgressPayload(JSON.stringify({ levels: { a: 9 }, savedAt: 1 })), null);
    assert.equal(parseProgressPayload(JSON.stringify({ levels: { a: 1 }, savedAt: "now" })), null);
  });
});

describe("выбор прерванной оценки", () => {
  const scope = { owner: "u1", professionSlug: "uxui", version: "v1", grades };

  it("возвращает пропуски и первый недостающий пункт", () => {
    const selected = selectInterruptedAssessment(
      [entry("u1", "uxui", "designer", { a: 0, c: 2 }, 100)],
      scope,
    );
    assert.equal(selected?.gradeCode, "designer");
    assert.deepEqual(
      { answered: selected?.answered, skipped: selected?.skipped, firstMissing: selected?.firstMissing },
      { answered: 2, skipped: 1, firstMissing: "b" },
    );
  });

  it("не смешивает пользователей, профессии и версии", () => {
    const selected = selectInterruptedAssessment(
      [
        entry("u2", "uxui", "designer", { a: 1 }, 500),
        entry("u1", "product", "designer", { a: 1 }, 400),
        entry("u1", "uxui", "designer", { a: 1 }, 300, "v2"),
        entry("u1", "uxui", "senior", { a: 1 }, 200),
      ],
      scope,
    );
    assert.equal(selected?.gradeCode, "senior");
    assert.equal(selected?.savedAt, 200);
  });

  it("предпочитает грейд из фокуса, даже если он старее", () => {
    const selected = selectInterruptedAssessment(
      [
        entry("u1", "uxui", "senior", { a: 2 }, 500),
        entry("u1", "uxui", "designer", { a: 1 }, 100),
      ],
      { ...scope, preferredGrade: "designer" },
    );
    assert.equal(selected?.gradeCode, "designer");
    assert.equal(selected?.answered, 1);
  });

  it("берёт последнюю запись, если грейд из фокуса не начат", () => {
    const selected = selectInterruptedAssessment(
      [
        entry("u1", "uxui", "senior", { a: 2 }, 500),
        entry("u1", "uxui", "designer", { a: 1 }, 100),
      ],
      { ...scope, preferredGrade: "lead" },
    );
    assert.equal(selected?.gradeCode, "senior");
  });

  it("полностью заполненная, но не отправленная оценка остаётся прерванной", () => {
    const selected = selectInterruptedAssessment(
      [entry("u1", "uxui", "designer", { a: 1, b: 0, c: 3 }, 100)],
      scope,
    );
    assert.equal(selected?.skipped, 0);
    assert.equal(selected?.firstMissing, null);
    assert.equal(selected?.answered, 3);
  });

  it("игнорирует пустые ответы и лишние поля", () => {
    assert.equal(
      selectInterruptedAssessment([entry("u1", "uxui", "designer", { zzz: 2 }, 100)], scope),
      null,
    );
    const selected = selectInterruptedAssessment(
      [entry("u1", "uxui", "designer", { a: 1, zzz: 4 }, 100)],
      scope,
    );
    assert.deepEqual(selected?.levels, { a: 1 });
  });
});

describe("следующий шаг после матрицы", () => {
  const base = {
    professionSlug: "uxui",
    gradeCode: "designer",
    gradeTitle: "Дизайнер",
    rows,
  };

  it("выбирает самый большой разрыв и объясняет его", () => {
    const step = pickNextStep({ ...base, levels: { a: 2, b: 0, c: 2 } });
    assert.equal(step.kind, "gap");
    assert.equal(step.competencyId, "b");
    assert.equal(step.gap, 2);
    assert.match(step.reason, /сейчас 0, цель 2, разрыв — 2/);
    assert.match(step.reason, /Самый большой разрыв/);
    assert.equal(step.cta.href, "/professions/uxui/b");
    assert.equal(step.secondary?.href, "/plan/result?profession=uxui&grade=designer");
  });

  it("не подменяет разрыв частотой вакансий", () => {
    const step = pickNextStep({
      ...base,
      levels: { a: 2, b: 0, c: 2 },
      market: { a: { mentions: 24, sample: 24, share: 1 } },
    });
    assert.equal(step.competencyId, "b");
    assert.equal(step.demand, undefined);
  });

  it("добавляет факт о вакансиях, когда он есть у выбранного разрыва", () => {
    const step = pickNextStep({
      ...base,
      levels: { a: 0, b: 2, c: 3 },
      market: { a: { mentions: 12, sample: 24, share: 0.5 } },
    });
    assert.equal(step.kind, "gap");
    assert.equal(step.competencyId, "a");
    assert.deepEqual(step.demand, { mentions: 12, sample: 24, demo: false });
    assert.match(step.reason, /в 12 из 24 вакансий/);
  });

  it("явно называет демо-выборку", () => {
    const step = pickNextStep({
      ...base,
      levels: { a: 0, b: 2, c: 3 },
      market: { a: { mentions: 12, sample: 24, share: 0.5 } },
      marketDemo: true,
    });
    assert.match(step.reason, /В демо-выборке/);
  });

  it("молчит о вакансиях, если выборка мала", () => {
    const step = pickNextStep({
      ...base,
      levels: { a: 0, b: 2, c: 3 },
      market: { a: { mentions: 3, sample: 9, share: 0.33 } },
    });
    assert.equal(step.demand, undefined);
    assert.doesNotMatch(step.reason, /ваканси/);
  });

  it("закрывает шаг, когда все требования выполнены", () => {
    const step = pickNextStep({ ...base, levels: { a: 3, b: 2, c: 3 } });
    assert.equal(step.kind, "all-met");
    assert.equal(step.cta.label, "Сравнить грейды");
    assert.equal(step.met, 3);
    assert.match(step.reason, /3 из 3/);
  });

  it("просит переоценку при изменившихся требованиях", () => {
    const step = pickNextStep({ ...base, levels: { a: 3, b: 2, c: 3 }, stale: true });
    assert.equal(step.kind, "stale");
    assert.equal(step.cta.label, "Обновить оценку");
    assert.match(step.cta.href, /^\/plan\/assess\?/);
  });

  it("устаревшая гостевая матрица 17/17 не превращается в закрытые требования", () => {
    const stale = isHomeAssessmentStale({
      source: "draft",
      currentVersion: "v2",
      draftContentVersion: "test-old",
    });
    const step = pickNextStep({
      ...base,
      levels: { a: 4, b: 4, c: 4 },
      stale,
    });
    assert.equal(stale, true);
    assert.equal(step.kind, "stale");
    assert.equal(step.title, "Требования изменились");
    assert.notEqual(step.title, "Требования грейда закрыты");
    assert.equal(step.met, undefined);
    assert.equal(step.total, undefined);
  });

  it("несовместимая история не строит динамику даже при совпавшем числе требований", () => {
    const first = {
      professionSlug: "uxui",
      gradeCode: "designer",
      contentVersion: "v1",
      savedAt: "2026-11-30T00:00:00.000Z",
      levels: { a: 3, b: 2, c: 3 },
    };
    const changedTargets = {
      ...first,
      contentVersion: "v2",
      savedAt: "2026-12-10T00:00:00.000Z",
    };
    assert.equal(compareAssessments(rows, changedTargets, first, "v2"), undefined);
  });

  it("не выдаёт следующий шаг при пропусках", () => {
    const step = pickNextStep({ ...base, levels: { a: 0, c: 2 } });
    assert.equal(step.kind, "incomplete");
    assert.equal(step.cta.label, "Продолжить оценку");
    assert.match(step.reason, /Оценено 2 из 3, пропущено 1/);
  });
});
