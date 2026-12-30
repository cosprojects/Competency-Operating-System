import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { describe, it } from "node:test";
import {
  deepClone,
  syntheticAcceptReviewRaw,
  syntheticFocusDraft,
  syntheticFocusInput,
  syntheticOwnSolution,
  syntheticReviseReviewRaw,
  syntheticReviewRaw,
} from "../src/methodology/v1/learning-automation/fixtures.ts";
import {
  LearningEngine,
  isScheduleDue,
  nextScheduledAt,
  runScheduledCycle,
  scheduleSlotKey,
} from "../src/methodology/v1/learning-automation/engine.ts";
import {
  BudgetBlockedError,
  BudgetLedger,
  buildCostReport,
  dayKey,
  monthKey,
  periodTotals,
  resolveTariff,
  type Tariff,
} from "../src/methodology/v1/learning-automation/budget.ts";
import {
  FixtureLearningTransport,
  DeepSeekServerTransport,
  ProviderError,
  createServerTransport,
  type LearningChatRequest,
  type LearningTransport,
} from "../src/methodology/v1/learning-automation/transport.ts";
import {
  InMemoryLearningStore,
  newId,
  parseSettings,
  type UsageRecord,
} from "../src/methodology/v1/learning-automation/store.ts";
import { loadSourceAuthority, loadTrackedSnapshot } from "../src/methodology/v1/learning-automation/tracked.ts";
import { orchestrationSettingsSchema, type OrchestrationSettings } from "../src/methodology/v1/learning-automation/schemas.ts";

const root = process.cwd();
const snapshot = await loadTrackedSnapshot(root);
const authority = await loadSourceAuthority(root);

const NOW = () => new Date("2026-12-29T10:00:00.000Z");

function fixtureTransport(input = syntheticFocusInput(snapshot), options: { review?: Record<string, unknown>; usage?: { cacheHitTokens: number; cacheMissTokens: number; outputTokens: number } | null } = {}): FixtureLearningTransport {
  return new FixtureLearningTransport(
    [
      JSON.stringify(syntheticFocusDraft(input)),
      JSON.stringify(syntheticOwnSolution()),
      JSON.stringify(options.review ?? syntheticAcceptReviewRaw()),
    ],
    options.usage !== undefined ? { usage: options.usage } : {},
  );
}

function reviewTransport(review?: Record<string, unknown>): FixtureLearningTransport {
  return new FixtureLearningTransport([
    JSON.stringify(syntheticOwnSolution()),
    JSON.stringify(review ?? syntheticAcceptReviewRaw()),
  ]);
}

function makeEngine(transport: LearningTransport, options: { store?: InMemoryLearningStore; now?: () => Date } = {}) {
  const store = options.store ?? new InMemoryLearningStore({ now: options.now ?? NOW });
  const engine = new LearningEngine({
    store,
    transport,
    authority,
    tracked: snapshot,
    now: options.now ?? NOW,
  });
  return { engine, store };
}

const TEST_TARIFF: Tariff = {
  version: "tariff-test-1",
  model: "fixture",
  currency: "USD",
  cacheHitPerMillion: 0.1,
  cacheMissPerMillion: 1,
  outputPerMillion: 2,
  effectiveFrom: "2026-01-01T00:00:00.000Z",
  effectiveTo: null,
  confirmed: true,
  source: "synthetic-test",
};

async function configureBudget(store: InMemoryLearningStore, patch: Record<string, unknown> = {}) {
  await store.saveTariff({
    id: newId("tariff"),
    version: TEST_TARIFF.version,
    model: TEST_TARIFF.model,
    currency: TEST_TARIFF.currency,
    cacheHitPerMillion: TEST_TARIFF.cacheHitPerMillion,
    cacheMissPerMillion: TEST_TARIFF.cacheMissPerMillion,
    outputPerMillion: TEST_TARIFF.outputPerMillion,
    effectiveFrom: TEST_TARIFF.effectiveFrom,
    effectiveTo: TEST_TARIFF.effectiveTo ?? null,
    confirmed: TEST_TARIFF.confirmed,
    source: TEST_TARIFF.source ?? null,
    createdBy: "fixture",
    createdAt: NOW().toISOString(),
  });
  const engine = new LearningEngine({ store, transport: new FixtureLearningTransport([]), authority, tracked: snapshot, now: NOW });
  const result = await engine.updateSettings({
    patch: {
      currency: "USD",
      tariffVersion: TEST_TARIFF.version,
      limitRunAmount: 10,
      limitDayAmount: 10,
      limitMonthAmount: 10,
      ...patch,
    },
    actor: { id: "admin-1", email: "admin@example.test" },
    reason: "fixture budget",
  });
  assert.equal(result.ok, true, result.issues.join("; "));
}

describe("DS-09.4: полный fixture-цикл генерации и независимого ревью", () => {
  it("T-GEN-01/T-REV-01/02: успешный цикл сохраняет версию, эталон отдельно и отдельный вердикт методолога", async () => {
    const input = syntheticFocusInput(snapshot);
    const transport = fixtureTransport(input);
    const { engine, store } = makeEngine(transport);
    const result = await engine.runCycle(input);

    assert.equal(result.status, "COMPLETED");
    assert.equal(result.verdict, "accept_pilot");
    assert.equal(result.transportCalls, 3);
    assert.equal(transport.calls.length, 3);

    const versions = await store.listTaskVersions("PRJ-TASK-A11Y-FOCUS-01");
    assert.equal(versions.length, 1);
    assert.equal(versions[0]?.version, 1);
    assert.equal(versions[0]?.status, "accepted_pilot");
    const payload = JSON.parse(versions[0]!.payloadJson);
    assert.equal(payload.objective.review, null);
    assert.equal(payload.task.answerKey.storedSeparately, true);
    assert.ok(!payload.task.conditionPublic.includes(payload.task.answerKey.value));

    const reviews = await store.listReviews("PRJ-TASK-A11Y-FOCUS-01");
    assert.equal(reviews.length, 1);
    assert.equal(reviews[0]?.independent, true);
    assert.equal(reviews[0]?.separateSession, true);
    assert.equal(reviews[0]?.authorSelfAssessmentVisible, false);
    assert.equal(reviews[0]?.verdict, "accept_pilot");

    const answerKeyValue = payload.task.answerKey.value as string;
    const generatorRequest = transport.calls[0]!;
    const ownRequest = transport.calls[1]!;
    const compareRequest = transport.calls[2]!;
    assert.notEqual(generatorRequest.system, ownRequest.system);
    assert.notEqual(ownRequest.system, compareRequest.system);
    assert.ok(!ownRequest.user.includes(answerKeyValue), "методолог не видит эталон до собственного решения");
    assert.ok(!ownRequest.user.includes("answerKey"), "в слепом пакете нет поля эталона");
    assert.ok(ownRequest.user.includes("Реши задачу самостоятельно"));
    assert.ok(compareRequest.user.includes(answerKeyValue), "сверка идёт после собственного решения");
    assert.ok(compareRequest.user.includes("ownSolutionBeforeCompare"));
    assert.ok(generatorRequest.user.includes("wybex-keyboard-accessibility"));
    assert.ok(!generatorRequest.user.includes("DEEPSEEK") && !generatorRequest.user.includes("apiKey"));
  });

  it("T-GEN-02/07/08: невалидная схема, утечка эталона и HTML/код не создают версию", async () => {
    for (const scenario of ["schema", "leak", "script"] as const) {
      const input = syntheticFocusInput(snapshot);
      const draft = syntheticFocusDraft(input);
      if (scenario === "schema") draft.task = { ...(draft.task as object), feedback: undefined };
      if (scenario === "leak") {
        (draft.task as any).conditionPublic = `${(draft.task as any).conditionPublic} ${(draft.task as any).answerKey.value}`;
      }
      if (scenario === "script") (draft.task as any).materials = ["<script>alert(1)</script>"];
      const transport = new FixtureLearningTransport([JSON.stringify(draft)]);
      const { engine, store } = makeEngine(transport);
      const result = await engine.runCycle(input);
      assert.equal(result.status, "BLOCKED", scenario);
      assert.equal(result.transportCalls, 0);
      assert.equal((await store.listAllTaskVersions()).length, 0, scenario);
      assert.equal((await store.listAllReviews()).length, 0, scenario);
      if (scenario === "schema") assert.ok(result.blockingReasons.includes("SCHEMA_INVALID"));
      if (scenario === "leak") assert.ok(result.blockingReasons.includes("LEAK_ANSWER"));
      if (scenario === "script") assert.ok(result.blockingReasons.includes("SAFETY_FAIL"));
    }
  });

  it("T-GEN-03/04/05: отсутствие фрагмента, discoveryOnly и URL вне реестра дают search_request без вызова модели", async () => {
    const variants = [
      {
        mutate: (input: ReturnType<typeof syntheticFocusInput>) => {
          input.allowedSources[0]!.fragment = { quote: null, locator: null, retrievedAt: null, supports: null };
        },
        expected: "SRC_NO_FRAGMENT",
      },
      {
        mutate: (input: ReturnType<typeof syntheticFocusInput>) => {
          input.allowedSources[0]!.sourceId = "webdev-accessibility";
          input.allowedSources[0]!.url = "https://web.dev/learn/accessibility/";
          input.allowedSources[0]!.discoveryOnly = true;
        },
        expected: "SRC_DISCOVERY_ONLY",
      },
      {
        mutate: (input: ReturnType<typeof syntheticFocusInput>) => {
          input.allowedSources[0]!.sourceId = "codechick.io";
          input.allowedSources[0]!.url = "https://codechick.io/accessibility";
        },
        expected: "SRC_NOT_ALLOWED",
      },
    ];
    for (const variant of variants) {
      const input = syntheticFocusInput(snapshot);
      variant.mutate(input);
      const transport = new FixtureLearningTransport([]);
      const { engine, store } = makeEngine(transport);
      const result = await engine.runCycle(input);
      assert.equal(result.status, "BLOCKED");
      assert.ok(result.blockingReasons.includes(variant.expected as never), `${variant.expected}: ${result.blockingReasons.join(",")}`);
      assert.equal(transport.calls.length, 0);
      assert.equal((await store.listAllTaskVersions()).length, 0);
    }
  });

  it("T-GEN-13: it.frontend получает EDGE_NO_PROFILE только как внутренний черновик", async () => {
    const input = syntheticFocusInput(snapshot, { professionId: "it.frontend" });
    const transport = fixtureTransport(input);
    const { engine, store } = makeEngine(transport);
    const result = await engine.runCycle(input);
    assert.equal(result.status, "COMPLETED");
    assert.ok(result.blockingReasons.includes("EDGE_NO_PROFILE"));
    const versions = await store.listTaskVersions("PRJ-TASK-A11Y-FOCUS-01");
    assert.equal(versions.length, 1);
    const publication = await engine.simulateTestPublication({
      taskId: "PRJ-TASK-A11Y-FOCUS-01",
      version: 1,
      actor: { email: "publish@example.test" },
      allowProjectPlaceholders: true,
    });
    assert.equal(publication.ok, false);
    assert.ok(publication.blockingReasons.includes("EDGE_NO_PROFILE"));
  });
});

describe("DS-09.4: методолог, доработки, редактура и версии", () => {
  it("T-REV-03: спорная трактовка не ведёт к автоматическому отказу", async () => {
    const input = syntheticFocusInput(snapshot);
    const review = syntheticReviewRaw({ verdict: "reject", disputedInterpretation: "Причина дефекта: CSS или разметка" });
    const transport = fixtureTransport(input, { review });
    const { engine, store } = makeEngine(transport);
    const result = await engine.runCycle(input);
    assert.equal(result.verdict, "send_to_human");
    assert.ok(result.blockingReasons.includes("METHODOLOGIST_SEND_HUMAN"));
    const reviews = await store.listReviews("PRJ-TASK-A11Y-FOCUS-01");
    assert.equal(reviews[0]?.verdict, "send_to_human");
    assert.equal((await store.listTaskVersions("PRJ-TASK-A11Y-FOCUS-01"))[0]?.status, "needs_human");
  });

  it("T-REV-04: revise создаёт новую версию, старая сохраняется, нужна повторная проверка; лимит доработок действует", async () => {
    const input = syntheticFocusInput(snapshot);
    const transport = fixtureTransport(input, { review: syntheticReviseReviewRaw() });
    const { engine, store } = makeEngine(transport);
    const first = await engine.runCycle(input);
    assert.equal(first.verdict, "revise");
    assert.equal(first.status, "AWAITING_REVIEW");
    assert.ok(first.blockingReasons.includes("METHODOLOGIST_REVISE"));
    assert.equal((await store.listTaskVersions("PRJ-TASK-A11Y-FOCUS-01")).length, 1);

    await engine.updateSettings({
      patch: { maxRevisionsPerTask: 1 },
      actor: { email: "admin@example.test" },
      reason: "проверка лимита доработок",
    });
    const revisionTransport = fixtureTransport(input);
    const revised = await engine.reviseTask({
      taskId: "PRJ-TASK-A11Y-FOCUS-01",
      taskVersion: 1,
      feedback: "Уточнить критерий C2 и примеры",
      actor: { id: "admin-1", email: "admin@example.test" },
      transport: revisionTransport,
    });
    assert.equal(revised.verdict, "accept_pilot");
    assert.equal(revised.taskVersion, 2);
    const versions = await store.listTaskVersions("PRJ-TASK-A11Y-FOCUS-01");
    assert.deepEqual(versions.map((item) => item.version), [1, 2]);
    assert.equal(versions[0]?.status, "needs_revision");
    assert.equal(versions[1]?.status, "accepted_pilot");
    assert.equal((await store.listReviews("PRJ-TASK-A11Y-FOCUS-01")).length, 2);

    const blocked = await engine.reviseTask({
      taskId: "PRJ-TASK-A11Y-FOCUS-01",
      taskVersion: 2,
      feedback: "Ещё одна доработка",
      transport: new FixtureLearningTransport([]),
    });
    assert.equal(blocked.status, "BLOCKED");
    assert.ok(blocked.blockingReasons.includes("REVISION_LIMIT"));
  });

  it("T-REV-05: reject не публикует версию и сохраняет причину", async () => {
    const input = syntheticFocusInput(snapshot);
    const review = syntheticReviewRaw({
      verdict: "reject",
      blockingReasons: ["ID_MISSING", "METHODOLOGIST_REJECT"],
      requiredChanges: ["Основание не подтверждает критерий C4"],
    });
    const transport = fixtureTransport(input, { review });
    const { engine, store } = makeEngine(transport);
    const result = await engine.runCycle(input);
    assert.equal(result.verdict, "reject");
    assert.ok(result.blockingReasons.includes("METHODOLOGIST_REJECT"));
    const versions = await store.listTaskVersions("PRJ-TASK-A11Y-FOCUS-01");
    assert.equal(versions[0]?.status, "rejected");
    const publication = await engine.simulateTestPublication({
      taskId: "PRJ-TASK-A11Y-FOCUS-01",
      version: 1,
      actor: { email: "publisher@example.test" },
      allowProjectPlaceholders: true,
    });
    assert.equal(publication.ok, false);
    assert.ok(publication.blockingReasons.includes("METHODOLOGIST_REJECT"));
  });

  it("T-REV-06/T-ROLLBACK-07: ручная редактура создаёт новую версию с автором/причиной и требует повторного ревью", async () => {
    const input = syntheticFocusInput(snapshot);
    const { engine, store } = makeEngine(fixtureTransport(input));
    await engine.runCycle(input);
    const edited = await engine.editDraftVersion({
      taskId: "PRJ-TASK-A11Y-FOCUS-01",
      baseVersion: 1,
      edits: {
        task: {
          conditionPublic: `${syntheticFocusDraft(input).task && (syntheticFocusDraft(input) as any).task.conditionPublic} Уточни запись для разработчика.`,
        },
      },
      author: { id: "admin-7", email: "editor@example.test" },
      reason: "Уточнение публичного условия",
    });
    assert.equal(edited.ok, true, edited.issues.join("; "));
    assert.equal(edited.version?.version, 2);
    assert.equal(edited.version?.authorType, "manual");
    assert.equal(edited.version?.authorId, "admin-7");
    assert.equal(edited.version?.changeReason, "Уточнение публичного условия");
    assert.equal(edited.version?.status, "needs_review");
    assert.deepEqual((await store.listTaskVersions("PRJ-TASK-A11Y-FOCUS-01")).map((item) => item.version), [1, 2]);
    const audit = await store.listAudit();
    assert.ok(audit.some((item) => item.action === "learning.task.manual_edit" && item.actorEmail === "editor@example.test" && item.reason === "Уточнение публичного условия"));

    const beforeReview = await engine.simulateTestPublication({
      taskId: "PRJ-TASK-A11Y-FOCUS-01",
      version: 2,
      actor: { email: "publisher@example.test" },
      allowProjectPlaceholders: true,
    });
    assert.equal(beforeReview.ok, false);
    assert.ok(beforeReview.blockingReasons.includes("NO_METHODOLOGIST_VERDICT"));

    const reviewed = await engine.reviewVersion({ taskId: "PRJ-TASK-A11Y-FOCUS-01", taskVersion: 2, transport: reviewTransport() });
    assert.equal(reviewed.verdict, "accept_pilot");
    const comparison = await engine.compareVersions({ taskId: "PRJ-TASK-A11Y-FOCUS-01", leftVersion: 1, rightVersion: 2 });
    assert.ok(comparison.changedFields.includes("conditionPublic"));
    assert.equal(comparison.right.authorType, "manual");
  });

  it("T-REV-07: открытый кейс ux-wireframes передаётся человеку, один кейс не даёт 3/3", async () => {
    const input = syntheticFocusInput(snapshot);
    input.entities.openCase = true;
    const transport = fixtureTransport(input);
    const { engine } = makeEngine(transport);
    const result = await engine.runCycle(input);
    assert.equal(result.verdict, "send_to_human");
    assert.ok(result.blockingReasons.includes("METHODOLOGIST_SEND_HUMAN"));
  });
});

describe("DS-09.4: повторный запуск, блокировки и контексты профессий", () => {
  it("T-RERUN-01/T-GEN-14: повтор с тем же runKey/contentHash не создаёт дублей", async () => {
    const input = syntheticFocusInput(snapshot);
    const transport = fixtureTransport(input);
    const { engine, store } = makeEngine(transport);
    const first = await engine.runCycle(input);
    assert.equal(first.status, "COMPLETED");
    const counts = {
      cycles: (await store.listCycles()).length,
      objectives: (await store.listObjectives()).length,
      versions: (await store.listAllTaskVersions()).length,
      reviews: (await store.listAllReviews()).length,
    };
    const second = await engine.runCycle(input);
    assert.equal(second.status, "skipped");
    assert.equal(second.skipped, "DUPLICATE_RUN_KEY");
    assert.equal(transport.calls.length, 3);
    assert.equal((await store.listCycles()).length, counts.cycles);
    assert.equal((await store.listObjectives()).length, counts.objectives);
    assert.equal((await store.listAllTaskVersions()).length, counts.versions);
    assert.equal((await store.listAllReviews()).length, counts.reviews);
  });

  it("T-RERUN-02: изменился порядок источников/пробелы при том же semanticKey — метаданные обновляются, дубль не создаётся", async () => {
    const input = syntheticFocusInput(snapshot);
    const transport = fixtureTransport(input);
    const { engine, store } = makeEngine(transport);
    await engine.runCycle(input);
    const versionsBefore = (await store.listAllTaskVersions()).length;
    const objectivesBefore = (await store.listObjectives()).length;
    const secondInput = syntheticFocusInput(snapshot, { runId: "SYNTH-RUN-2", runKey: "manual:second" });
    secondInput.entities.prerequisites[0]!.note = "уточнённая заметка о предпосылке";
    const second = await engine.runCycle(secondInput);
    assert.equal(second.status, "skipped");
    assert.equal(second.skipped, "DUPLICATE_CONTENT");
    assert.equal((await store.listAllTaskVersions()).length, versionsBefore);
    assert.equal((await store.listObjectives()).length, objectivesBefore);
    const steps = await store.listSteps(second.cycleId!);
    assert.equal(steps[0]?.step, "dedupe");
    assert.equal(steps[0]?.status, "skipped");
    assert.equal(transport.calls.length, 3);
  });

  it("T-RERUN-03: одна цель для it.uxui и it.graphic, два contextVariant без подмены контекста", async () => {
    const store = new InMemoryLearningStore({ now: NOW });
    const inputUx = syntheticFocusInput(snapshot);
    const draftUx = syntheticFocusDraft(inputUx);
    const transportUx = new FixtureLearningTransport([
      JSON.stringify(draftUx),
      JSON.stringify(syntheticOwnSolution()),
      JSON.stringify(syntheticReviewRaw({ reviewId: "REVIEW-UX-1" })),
    ]);
    const engineUx = new LearningEngine({ store, transport: transportUx, authority, tracked: snapshot, now: NOW });
    await engineUx.runCycle(inputUx);

    const inputGraphic = syntheticFocusInput(snapshot, {
      professionId: "it.graphic",
      runId: "SYNTH-RUN-GRAPHIC",
      runKey: "manual:graphic",
    });
    const draftGraphic = syntheticFocusDraft(inputGraphic);
    (draftGraphic.objective as any).professionVariants = [
      {
        contextId: "PRJ-CTX-GRAPHIC-PROTOTYPE",
        professionId: "it.graphic",
        roleContext: "Графический дизайнер проверяет интерактивный прототип с клавиатуры",
        taskConstraints: ["не менять порядок и не скрывать элемент", "проверка вперёд и назад"],
        deviceMode: "desktop; мобильный режим — явная симуляция",
        assistancePolicy: "та же лестница H1–H4",
      },
    ];
    (draftGraphic.task as any).contextId = "PRJ-CTX-GRAPHIC-PROTOTYPE";
    const transportGraphic = new FixtureLearningTransport([
      JSON.stringify(draftGraphic),
      JSON.stringify(syntheticOwnSolution()),
      JSON.stringify(syntheticReviewRaw({ reviewId: "REVIEW-GRAPHIC-1" })),
    ]);
    const engineGraphic = new LearningEngine({ store, transport: transportGraphic, authority, tracked: snapshot, now: NOW });
    const second = await engineGraphic.runCycle(inputGraphic);
    assert.equal(second.verdict, "accept_pilot");

    const objectives = await store.listObjectives();
    assert.equal(objectives.length, 1);
    const payload = JSON.parse(objectives[0]!.payloadJson);
    assert.deepEqual(
      payload.professionVariants.map((variant: { contextId: string }) => variant.contextId).sort(),
      ["PRJ-CTX-GRAPHIC-PROTOTYPE", "PRJ-CTX-UXUI-FORM"],
    );
    assert.notEqual(
      payload.professionVariants[0].roleContext,
      payload.professionVariants[1].roleContext,
    );
    const versions = await store.listTaskVersions("PRJ-TASK-A11Y-FOCUS-01");
    assert.equal(versions.length, 2);
    assert.equal(versions[1]?.contextId, "PRJ-CTX-GRAPHIC-PROTOTYPE");
  });

  it("T-RERUN-04: одинаковая формулировка с разными частями/критериями не сливается автоматически", async () => {
    const store = new InMemoryLearningStore({ now: NOW });
    const inputFocus = syntheticFocusInput(snapshot);
    const transport1 = fixtureTransport(inputFocus);
    const engine1 = new LearningEngine({ store, transport: transport1, authority, tracked: snapshot, now: NOW });
    await engine1.runCycle(inputFocus);

    const inputContrast = syntheticFocusInput(snapshot, { runId: "SYNTH-RUN-CONTRAST", runKey: "manual:contrast" });
    inputContrast.scope.descriptorPart = "contrast";
    inputContrast.entities.competency.descriptorPart = "contrast";
    const draftContrast = syntheticFocusDraft(inputContrast);
    (draftContrast.objective as any).descriptorPart = "contrast";
    (draftContrast.task as any).taskId = "PRJ-TASK-A11Y-CONTRAST-01";
    (draftContrast.task as any).objectiveId = "PRJ-OBJ-A11Y-FOCUS-01";
    (draftContrast.objective as any).objectiveId = "PRJ-OBJ-A11Y-CONTRAST-01";
    (draftContrast.task as any).objectiveId = "PRJ-OBJ-A11Y-CONTRAST-01";
    const transport2 = new FixtureLearningTransport([
      JSON.stringify(draftContrast),
      JSON.stringify(syntheticOwnSolution()),
      JSON.stringify(syntheticReviewRaw({ reviewId: "REVIEW-CONTRAST-1" })),
    ]);
    const engine2 = new LearningEngine({ store, transport: transport2, authority, tracked: snapshot, now: NOW });
    await engine2.runCycle(inputContrast);
    const objectives = await store.listObjectives();
    assert.equal(objectives.length, 2);
    assert.deepEqual(objectives.map((item) => item.descriptorPart).sort(), ["contrast", "focus"]);
  });

  it("T-RERUN-07: два воркера одновременно запускают один цикл — один проходит, второй skip", async () => {
    const input = syntheticFocusInput(snapshot);
    const transport = fixtureTransport(input);
    const { engine, store } = makeEngine(transport);
    const [a, b] = await Promise.all([engine.runCycle(input), engine.runCycle(input)]);
    const statuses = [a.status, b.status].sort();
    assert.deepEqual(statuses, ["COMPLETED", "skipped"]);
    const skipped = a.status === "skipped" ? a : b;
    assert.equal(skipped.skipped, "LOCKED");
    assert.equal((await store.listCycles()).length, 1);
    assert.equal((await store.listAllTaskVersions()).length, 1);
    assert.equal(transport.calls.length, 3);
  });

  it("T-RERUN-08: изменение фрагмента источника после принятия даёт DEPENDENCY_CHANGED и needs_recheck", async () => {
    const store = new InMemoryLearningStore({ now: NOW });
    const input1 = syntheticFocusInput(snapshot);
    const engine1 = new LearningEngine({ store, transport: fixtureTransport(input1), authority, tracked: snapshot, now: NOW });
    await engine1.runCycle(input1);

    const input2 = syntheticFocusInput(snapshot, { runId: "SYNTH-RUN-CHANGED", runKey: "manual:changed" });
    input2.allowedSources[0]!.fragment.quote = `${input2.allowedSources[0]!.fragment.quote} Дополнительное наблюдение.`;
    const draft2 = syntheticFocusDraft(input2);
    const transport2 = new FixtureLearningTransport([
      JSON.stringify(draft2),
      JSON.stringify(syntheticOwnSolution()),
      JSON.stringify(syntheticReviewRaw({ reviewId: "REVIEW-CHANGED-2" })),
    ]);
    const engine2 = new LearningEngine({ store, transport: transport2, authority, tracked: snapshot, now: NOW });
    const result = await engine2.runCycle(input2);
    assert.ok(result.blockingReasons.includes("DEPENDENCY_CHANGED") || (await store.listTaskVersions("PRJ-TASK-A11Y-FOCUS-01"))[1]?.changeReason === "DEPENDENCY_CHANGED");
    const versions = await store.listTaskVersions("PRJ-TASK-A11Y-FOCUS-01");
    assert.equal(versions.length, 2);
    assert.equal(versions[1]?.changeReason, "DEPENDENCY_CHANGED");
    assert.ok(versions.every((item) => item.payloadJson.length > 0));
  });
});

describe("DS-09.4: бюджет, тариф, usage и остановка", () => {
  it("T-BUDGET-01: платный режим без бюджета/тарифа блокируется до вызова, fixture доступен, расписание выключено", async () => {
    const store = new InMemoryLearningStore({ now: NOW });
    await store.saveTariff({
      id: newId("tariff"),
      version: TEST_TARIFF.version,
      model: "deepseek-test",
      currency: TEST_TARIFF.currency,
      cacheHitPerMillion: TEST_TARIFF.cacheHitPerMillion,
      cacheMissPerMillion: TEST_TARIFF.cacheMissPerMillion,
      outputPerMillion: TEST_TARIFF.outputPerMillion,
      effectiveFrom: TEST_TARIFF.effectiveFrom,
      effectiveTo: null,
      confirmed: true,
      source: "synthetic-test",
      createdBy: "fixture",
      createdAt: NOW().toISOString(),
    });
    const engine = new LearningEngine({ store, transport: new FixtureLearningTransport([]), authority, tracked: snapshot, now: NOW });
    await engine.updateSettings({
      patch: { liveCallsEnabled: true, tariffVersion: TEST_TARIFF.version, currency: "USD" },
      actor: { email: "admin@example.test" },
      reason: "включить live-политику для негативного теста",
    });
    const input = syntheticFocusInput(snapshot);
    input.cycle.mode = "live";
    input.policies.allowPaidCalls = true;
    const transport = new FixtureLearningTransport([]);
    const liveEngine = new LearningEngine({ store, transport, authority, tracked: snapshot, now: NOW });
    const blocked = await liveEngine.runCycle(input);
    assert.equal(blocked.status, "BLOCKED");
    assert.ok(blocked.blockingReasons.includes("NO_BUDGET") || blocked.blockingReasons.includes("TARIFF_MISSING"));
    assert.equal(transport.calls.length, 0);

    const schedule = await runScheduledCycle({
      engine: liveEngine,
      inputFactory: (slot) => ({ ...syntheticFocusInput(snapshot, { runId: "SCHED-1", runKey: slot }) }),
    });
    assert.equal(schedule.skipped, "SCHEDULE_DISABLED");
    assert.ok(schedule.blockingReasons.includes("SCHEDULE_DISABLED"));
    assert.equal(transport.calls.length, 0);
    assert.equal((await store.getSettings()).scheduleEnabled, false);
  });

  it("T-BUDGET-02: резерв верхней оценки создаётся до вызова и учитывает параллельность", async () => {
    const store = new InMemoryLearningStore({ now: NOW });
    await configureBudget(store, { parallelism: 2 });
    const input = syntheticFocusInput(snapshot);
    const observed: Array<{ reserved: boolean; estimated: boolean }> = [];
    const fixture = fixtureTransport(input);
    const inspecting: LearningTransport = {
      kind: "fixture",
      async chat(request: LearningChatRequest) {
        const usage = await store.listUsage();
        const reserved = usage.find((item) => item.status === "reserved");
        observed.push({ reserved: Boolean(reserved), estimated: reserved?.costBasis === "estimated" });
        return fixture.chat(request);
      },
    };
    const engine = new LearningEngine({ store, transport: inspecting, authority, tracked: snapshot, now: NOW });
    const result = await engine.runCycle(input);
    assert.equal(result.status, "COMPLETED");
    assert.equal(observed.length, 3);
    assert.ok(observed.every((item) => item.reserved && item.estimated));
    const usage = await store.listUsage();
    assert.equal(usage.length, 3);
    assert.ok(usage.every((item) => item.status === "succeeded" && item.costBasis === "usage_calculated" && (item.costAmount ?? 0) > 0));
    assert.ok((result.cost?.cycleTotal.known ?? 0) > 0);
    assert.ok((result.cost?.acceptedVersion.known ?? 0) > 0);

    const ledger = await BudgetLedger.create({
      store: new InMemoryLearningStore({ now: NOW }),
      settings: orchestrationSettingsSchema.parse({
        currency: "USD",
        limitRunAmount: 1,
        limitDayAmount: 1,
        limitMonthAmount: 1,
        tariffVersion: TEST_TARIFF.version,
        parallelism: 2,
      }),
      mode: "fixture",
      tariff: TEST_TARIFF,
      tariffReason: null,
      cycleId: "cycle-parallel",
      now: NOW,
    });
    ledger.reserve({ id: "r1", upperBound: 0.6, scope: "step1" });
    assert.equal(ledger.activeReservations().total, 0.6);
    assert.throws(
      () => ledger.reserve({ id: "r2", upperBound: 0.6, scope: "step2" }),
      (error: unknown) => error instanceof BudgetBlockedError && error.code === "BUDGET_LIMIT",
    );
    assert.equal(ledger.activeReservations().count, 1);
  });

  it("T-BUDGET-03: ответ без usage не считается нулевым", async () => {
    const store = new InMemoryLearningStore({ now: NOW });
    await configureBudget(store);
    const input = syntheticFocusInput(snapshot);
    const draft = syntheticFocusDraft(input);
    const transport = new FixtureLearningTransport(
      [
        { content: JSON.stringify(draft), usage: null },
        { content: JSON.stringify(syntheticOwnSolution()), usage: null },
        { content: JSON.stringify(syntheticAcceptReviewRaw()), usage: null },
      ],
      { usage: null },
    );
    const engine = new LearningEngine({ store, transport, authority, tracked: snapshot, now: NOW });
    const result = await engine.runCycle(input);
    const usage = await store.listUsage();
    assert.equal(usage.length, 3);
    for (const record of usage) {
      assert.equal(record.costBasis, "unknown");
      assert.equal(record.costAmount, null);
      assert.notEqual(record.costAmount, 0);
    }
    assert.equal(result.cost?.cycleTotal.known, 0);
    assert.equal(result.cost?.cycleTotal.unknownAttempts, 3);
    assert.equal(result.cost?.acceptedVersion.unknownAttempts, 3);
  });

  it("T-BUDGET-04: лимит запуска останавливает новые вызовы, продолжение идёт с сохранённого шага без дубля", async () => {
    const store = new InMemoryLearningStore({ now: NOW });
    await configureBudget(store, { maxCallsPerRun: 1 });
    const input = syntheticFocusInput(snapshot);
    const draft = syntheticFocusDraft(input);
    const transport = new FixtureLearningTransport([
      JSON.stringify(draft),
      JSON.stringify(syntheticOwnSolution()),
      JSON.stringify(syntheticAcceptReviewRaw()),
    ]);
    const engine = new LearningEngine({ store, transport, authority, tracked: snapshot, now: NOW });
    const stopped = await engine.runCycle(input);
    assert.equal(stopped.status, "BLOCKED");
    assert.ok(stopped.blockingReasons.includes("BUDGET_LIMIT"));
    assert.equal(transport.calls.length, 1, "методолог не вызывается после исчерпания лимита");
    assert.equal((await store.listAllTaskVersions()).length, 1);
    assert.equal((await store.listAllTaskVersions())[0]?.status, "needs_review");

    await engine.updateSettings({
      patch: { maxCallsPerRun: 3 },
      actor: { email: "admin@example.test" },
      reason: "увеличить лимит вызовов для продолжения",
    });
    const resumed = await engine.resumeCycle(stopped.cycleId!, { id: "admin-1", email: "admin@example.test" });
    assert.equal(resumed.verdict, "accept_pilot");
    assert.equal(transport.calls.length, 3);
    assert.equal((await store.listAllTaskVersions()).length, 1);
    assert.equal((await store.listAllTaskVersions())[0]?.version, 1, "продолжение не создало дубль версии");
    assert.equal((await store.listAllReviews()).length, 1);
    const boundary = await engine.resumeCycle(stopped.cycleId!, { email: "admin@example.test" });
    assert.equal(boundary.verdict, "accept_pilot");
    assert.equal(transport.calls.length, 3, "повторное продолжение не вызывает модель заново");
  });

  it("T-BUDGET-05: ошибки API и retry ограничены, все попытки в журнале, предыдущая версия не тронута", async () => {
    const store = new InMemoryLearningStore({ now: NOW });
    await configureBudget(store, { maxRetryAttempts: 1 });
    const input = syntheticFocusInput(snapshot);
    const draft = syntheticFocusDraft(input);
    const transport = new FixtureLearningTransport([
      { error: { code: "API_RATE_LIMIT", status: 429 } },
      JSON.stringify(draft),
      JSON.stringify(syntheticOwnSolution()),
      JSON.stringify(syntheticAcceptReviewRaw()),
    ]);
    const engine = new LearningEngine({ store, transport, authority, tracked: snapshot, now: NOW });
    const recovered = await engine.runCycle(input);
    assert.equal(recovered.verdict, "accept_pilot");
    assert.equal(transport.calls.length, 4);
    const usage = await store.listUsage();
    assert.equal(usage.length, 4);
    assert.equal(usage[0]?.status, "failed");
    assert.equal(usage[0]?.errorCode, "API_RATE_LIMIT");
    assert.equal(usage[0]?.costAmount, null);
    assert.equal(usage[0]?.costBasis, "unknown");
    assert.equal(usage[1]?.attempt, 2);
    assert.equal(recovered.cost?.cycleTotal.failedAttempts, 1);
    assert.equal(recovered.cost?.cycleTotal.retries, 1);

    const store2 = new InMemoryLearningStore({ now: NOW });
    await configureBudget(store2, { maxRetryAttempts: 1 });
    const failingTransport = new FixtureLearningTransport([
      { error: { code: "API_SERVER", status: 500 } },
      { error: { code: "API_SERVER", status: 500 } },
      JSON.stringify(syntheticAcceptReviewRaw()),
    ]);
    const failingEngine = new LearningEngine({ store: store2, transport: failingTransport, authority, tracked: snapshot, now: NOW });
    const failed = await failingEngine.runCycle(syntheticFocusInput(snapshot));
    assert.equal(failed.status, "FAILED");
    assert.ok(failed.blockingReasons.includes("API_FAILURE"));
    assert.equal(failingTransport.calls.length, 2, "retry ограничен maxRetryAttempts=1");
    assert.equal((await store2.listAllTaskVersions()).length, 0);
    assert.equal((await store2.listTaskVersions("PRJ-TASK-A11Y-FOCUS-01")).length, 0);
    const failedUsage = await store2.listUsage();
    assert.equal(failedUsage.length, 2);
    assert.ok(failedUsage.every((item) => item.status === "failed" && item.errorCode === "API_SERVER" && item.costAmount === null));

    const authTransport = new FixtureLearningTransport([{ error: { code: "API_AUTH", status: 401 } }]);
    const authEngine = new LearningEngine({ store: new InMemoryLearningStore({ now: NOW }), transport: authTransport, authority, tracked: snapshot, now: NOW });
    const authFailed = await authEngine.runCycle(syntheticFocusInput(snapshot));
    assert.equal(authFailed.status, "FAILED");
    assert.equal(authTransport.calls.length, 1, "401 не повторяется");
  });

  it("T-BUDGET-06: лимиты суток/месяца считаются по часовому поясу, устаревший тариф блокирует", () => {
    const date = new Date("2026-12-29T23:30:00.000Z");
    assert.equal(dayKey(date, "UTC"), "2026-12-29");
    assert.equal(dayKey(date, "Asia/Vladivostok"), "2026-12-30");
    assert.equal(monthKey(date, "UTC"), "2026-12");
    const records: UsageRecord[] = [
      {
        id: "u1",
        cycleId: "c1",
        step: "generator",
        objectiveId: null,
        taskId: null,
        taskVersion: null,
        model: "fixture",
        promptVersion: "v1",
        startedAt: "2026-12-29T10:00:00.000Z",
        finishedAt: "2026-12-29T10:00:01.000Z",
        cacheHitTokens: 1,
        cacheMissTokens: 1,
        outputTokens: 1,
        tariffVersion: "t1",
        currency: "USD",
        tariffDate: "2026-01-01",
        costAmount: 0.25,
        costBasis: "usage_calculated",
        status: "succeeded",
        errorCode: null,
        errorMessage: null,
        attempt: 1,
        createdAt: "2026-12-29T10:00:00.000Z",
      },
      {
        id: "u2",
        cycleId: "c1",
        step: "generator",
        objectiveId: null,
        taskId: null,
        taskVersion: null,
        model: "fixture",
        promptVersion: "v1",
        startedAt: "2026-12-29T11:00:00.000Z",
        finishedAt: "2026-12-29T11:00:01.000Z",
        cacheHitTokens: null,
        cacheMissTokens: null,
        outputTokens: null,
        tariffVersion: "t1",
        currency: "USD",
        tariffDate: "2026-01-01",
        costAmount: null,
        costBasis: "unknown",
        status: "failed",
        errorCode: "API_SERVER",
        errorMessage: "500",
        attempt: 2,
        createdAt: "2026-12-29T11:00:00.000Z",
      },
    ];
    const utc = periodTotals({ records, timezone: "UTC", now: date });
    assert.equal(utc.day, 0.25);
    assert.equal(utc.unknownDay, 1);
    const vladivostok = periodTotals({ records, timezone: "Asia/Vladivostok", now: date });
    assert.equal(vladivostok.day, 0, "записи другого дня не попадают в суточный лимит нового дня");
    assert.equal(resolveTariff({
      tariffs: [{ ...TEST_TARIFF, effectiveTo: "2026-06-01T00:00:00.000Z" }],
      version: TEST_TARIFF.version,
      model: TEST_TARIFF.model,
      at: date,
      currency: "USD",
    }).reason, "TARIFF_STALE");
    assert.equal(resolveTariff({ tariffs: [], version: "missing", model: "fixture", at: date, currency: "USD" }).reason, "TARIFF_MISSING");
  });

  it("T-BUDGET-07: прямой сетевой вызов заблокирован, ключи/окружение не читаются, PII не попадает в запрос", async () => {
    let fetchCalled = false;
    const fakeFetch = async () => {
      fetchCalled = true;
      return { ok: true, status: 200, json: async () => ({}) };
    };
    const blocked = new DeepSeekServerTransport({
      apiKey: null,
      model: "deepseek-test",
      baseUrl: "https://api.deepseek.com/v1",
      timeoutMs: 1000,
      maxOutputTokens: 100,
      temperature: 0.1,
      allowNetwork: false,
      fetchImpl: fakeFetch,
    });
    await assert.rejects(
      () => blocked.chat({ system: "s", user: "u", maxTokens: 10, temperature: 0.1 }),
      (error: unknown) => error instanceof ProviderError && error.code === "NETWORK_DISABLED",
    );
    assert.equal(fetchCalled, false);
    const noKey = new DeepSeekServerTransport({
      apiKey: null,
      model: "deepseek-test",
      baseUrl: "https://api.deepseek.com/v1",
      timeoutMs: 1000,
      maxOutputTokens: 100,
      temperature: 0.1,
      allowNetwork: true,
      fetchImpl: fakeFetch,
    });
    await assert.rejects(
      () => noKey.chat({ system: "s", user: "u", maxTokens: 10, temperature: 0.1 }),
      (error: unknown) => error instanceof ProviderError && error.code === "API_AUTH",
    );
    assert.equal(fetchCalled, false);
    const factory = createServerTransport({
      mode: "live",
      config: {
        apiKey: null,
        model: "deepseek-test",
        baseUrl: "https://api.deepseek.com/v1",
        timeoutMs: 1000,
        maxOutputTokens: 100,
        temperature: 0.1,
        allowNetwork: true,
        fetchImpl: fakeFetch,
      },
    });
    assert.equal(factory.kind, "blocked");
    await assert.rejects(
      () => factory.chat({ system: "s", user: "u", maxTokens: 10, temperature: 0.1 }),
      (error: unknown) => error instanceof ProviderError && error.code === "NETWORK_DISABLED",
    );
    assert.equal(fetchCalled, false);

    const source = await readFile("src/methodology/v1/learning-automation/transport.ts", "utf8");
    assert.ok(!source.includes("process.env"));
    assert.ok(!source.includes("DEEPSEEK_API_KEY"));
    const promptsSource = await readFile("src/methodology/v1/learning-automation/prompts.ts", "utf8");
    assert.ok(!promptsSource.includes("process.env"));

    const store = new InMemoryLearningStore({ now: NOW });
    const input = syntheticFocusInput(snapshot);
    const transport = fixtureTransport(input);
    const engine = new LearningEngine({ store, transport, authority, tracked: snapshot, now: NOW });
    await engine.runCycle(input);
    assert.ok(transport.calls.every((call) => !call.user.includes("email=") && !call.user.includes("userId")));
  });

  it("T-ROLLBACK-10: стоимость цикла и принятой версии считается раздельно, включая неудачные попытки", async () => {
    const store = new InMemoryLearningStore({ now: NOW });
    await configureBudget(store, { maxRetryAttempts: 1 });
    const input = syntheticFocusInput(snapshot);
    const draft = syntheticFocusDraft(input);
    const transport = new FixtureLearningTransport([
      { error: { code: "API_RATE_LIMIT", status: 429 } },
      JSON.stringify(draft),
      JSON.stringify(syntheticOwnSolution()),
      JSON.stringify(syntheticAcceptReviewRaw()),
    ]);
    const engine = new LearningEngine({ store, transport, authority, tracked: snapshot, now: NOW });
    const result = await engine.runCycle(input);
    assert.equal(result.verdict, "accept_pilot");
    const report = await engine.costReportForCycle(result.cycleId!);
    await store.saveUsage({
      id: "usage-rejected-version",
      cycleId: result.cycleId!,
      step: "generator_revision_v2",
      objectiveId: "PRJ-OBJ-A11Y-FOCUS-01",
      taskId: "PRJ-TASK-A11Y-FOCUS-01",
      taskVersion: 2,
      model: "fixture",
      promptVersion: "learning-generator-v1",
      startedAt: NOW().toISOString(),
      finishedAt: NOW().toISOString(),
      cacheHitTokens: 10,
      cacheMissTokens: 10,
      outputTokens: 10,
      tariffVersion: TEST_TARIFF.version,
      currency: "USD",
      tariffDate: TEST_TARIFF.effectiveFrom,
      costAmount: 0.05,
      costBasis: "usage_calculated",
      status: "succeeded",
      errorCode: null,
      errorMessage: null,
      attempt: 1,
      createdAt: NOW().toISOString(),
    });
    const reportWithOtherVersion = await engine.costReportForCycle(result.cycleId!);
    assert.ok(reportWithOtherVersion.cycleTotal.known > reportWithOtherVersion.acceptedVersion.known);
    assert.equal(report.cycleTotal.unknownAttempts, 1);
    assert.equal(report.acceptedVersion.unknownAttempts, 1);
    assert.equal(report.cycleTotal.failedAttempts, 1);
    assert.equal(report.cycleTotal.retries, 1);
    assert.equal(report.currency, "USD");
    assert.equal(report.periods.timezone, "UTC");
    assert.ok(report.byStep.some((step) => step.step === "generator" && step.attempts === 2));
  });
});

describe("DS-09.4: симуляция тестовой публикации, откат и границы каталога", () => {
  async function acceptedStore() {
    const store = new InMemoryLearningStore({ now: NOW });
    const input = syntheticFocusInput(snapshot);
    const transport = fixtureTransport(input);
    const engine = new LearningEngine({ store, transport, authority, tracked: snapshot, now: NOW });
    const result = await engine.runCycle(input);
    assert.equal(result.verdict, "accept_pilot");
    return { store, engine, input };
  }

  it("T-ROLLBACK-01/T-GEN-06: публикация только в изолированную симуляцию, PRJ-блокеры не дают реальную тестовую публикацию, каталог не меняется", async () => {
    const { store, engine } = await acceptedStore();
    const before = await loadTrackedSnapshot(root);
    const blocked = await engine.simulateTestPublication({
      taskId: "PRJ-TASK-A11Y-FOCUS-01",
      version: 1,
      actor: { id: "publisher-1", email: "publisher@example.test" },
    });
    assert.equal(blocked.ok, false);
    assert.ok(blocked.blockingReasons.includes("ID_MISSING"));
    assert.ok(blocked.blockingReasons.includes("RIGHTS_UNCONFIRMED"));
    const real = await engine.publishToTestCatalog();
    assert.equal(real.ok, false);
    assert.ok(real.blockingReasons.includes("PUBLICATION_BLOCKED"));

    const simulated = await engine.simulateTestPublication({
      taskId: "PRJ-TASK-A11Y-FOCUS-01",
      version: 1,
      actor: { id: "publisher-1", email: "publisher@example.test" },
      reason: "изолированная fixture-симуляция",
      allowProjectPlaceholders: true,
    });
    assert.equal(simulated.ok, true);
    assert.equal(simulated.publication?.simulation, true);
    assert.equal(simulated.publication?.target, "simulated_test_catalog");
    assert.equal(simulated.publication?.active, true);
    assert.ok(simulated.blockingReasons.includes("ID_MISSING"), "блокеры сохранены в записи");
    const catalog = await store.listSimulatedCatalog();
    assert.equal(catalog.length, 1);
    const after = await loadTrackedSnapshot(root);
    assert.equal(after.hashes.catalog, before.hashes.catalog, "публичный каталог не изменён");
    assert.equal(after.hashes.releaseManifest, before.hashes.releaseManifest);
  });

  it("T-ROLLBACK-02/04/05/06: v2 публикуется, v3 отклоняется, откат восстанавливает v1 и аудируется; сбой отката безопасен", async () => {
    const { store, engine, input } = await acceptedStore();
    await engine.simulateTestPublication({
      taskId: "PRJ-TASK-A11Y-FOCUS-01",
      version: 1,
      actor: { email: "publisher@example.test" },
      allowProjectPlaceholders: true,
    });
    const edit2 = await engine.editDraftVersion({
      taskId: "PRJ-TASK-A11Y-FOCUS-01",
      baseVersion: 1,
      edits: { task: { feedback: "Уточнённая обратная связь для v2." } },
      author: { id: "editor-1", email: "editor@example.test" },
      reason: "v2 для проверки истории",
    });
    assert.equal(edit2.ok, true);
    await engine.reviewVersion({ taskId: "PRJ-TASK-A11Y-FOCUS-01", taskVersion: 2, transport: reviewTransport() });
    const published2 = await engine.simulateTestPublication({
      taskId: "PRJ-TASK-A11Y-FOCUS-01",
      version: 2,
      actor: { email: "publisher@example.test" },
      allowProjectPlaceholders: true,
    });
    assert.equal(published2.ok, true);
    const publications = await store.listPublications("PRJ-TASK-A11Y-FOCUS-01");
    assert.equal(publications.length, 2);
    assert.equal(publications[0]?.version, 1);
    assert.equal(publications[0]?.active, false);
    assert.equal(publications[0]?.status, "superseded");
    assert.equal(publications[1]?.version, 2);
    assert.equal(publications[1]?.active, true);
    assert.deepEqual((await store.listTaskVersions("PRJ-TASK-A11Y-FOCUS-01")).map((item) => item.version), [1, 2]);

    // v3: ручная редакция + reject методолога не публикуется, v2 остаётся активной
    const edit3 = await engine.editDraftVersion({
      taskId: "PRJ-TASK-A11Y-FOCUS-01",
      baseVersion: 2,
      edits: { task: { feedback: "v3 с спорным изменением." } },
      author: { id: "editor-1", email: "editor@example.test" },
      reason: "v3",
    });
    assert.equal(edit3.ok, true);
    const rejectReview = syntheticReviewRaw({
      reviewId: "REVIEW-REJECT-3",
      verdict: "reject",
      blockingReasons: ["ID_MISSING", "METHODOLOGIST_REJECT"],
      requiredChanges: ["Вернуть формулировку v2"],
    });
    await engine.reviewVersion({
      taskId: "PRJ-TASK-A11Y-FOCUS-01",
      taskVersion: 3,
      transport: reviewTransport(rejectReview),
    });
    const rejectedPublish = await engine.simulateTestPublication({
      taskId: "PRJ-TASK-A11Y-FOCUS-01",
      version: 3,
      actor: { email: "publisher@example.test" },
      allowProjectPlaceholders: true,
    });
    assert.equal(rejectedPublish.ok, false);
    assert.ok(rejectedPublish.blockingReasons.includes("METHODOLOGIST_REJECT"));
    assert.equal((await store.getActivePublication("PRJ-TASK-A11Y-FOCUS-01"))?.version, 2);

    // сбой отката не разрушает текущую v2
    store.failNextRollback = true;
    const failedRollback = await engine.rollbackPublication({
      taskId: "PRJ-TASK-A11Y-FOCUS-01",
      targetVersion: 1,
      actor: { id: "publisher-1", email: "publisher@example.test" },
      reason: "Откат на v1",
    });
    assert.equal(failedRollback.ok, false);
    assert.equal((await store.getActivePublication("PRJ-TASK-A11Y-FOCUS-01"))?.version, 2);
    assert.ok((await store.listPublications("PRJ-TASK-A11Y-FOCUS-01")).length === 2);

    const rollback = await engine.rollbackPublication({
      taskId: "PRJ-TASK-A11Y-FOCUS-01",
      targetVersion: 1,
      actor: { id: "publisher-1", email: "publisher@example.test" },
      reason: "Откат на v1 после замечания",
    });
    assert.equal(rollback.ok, true);
    assert.equal(rollback.publication?.version, 1);
    const after = await store.listPublications("PRJ-TASK-A11Y-FOCUS-01");
    assert.equal(after.find((item) => item.active)?.version, 1);
    assert.equal(after.find((item) => item.version === 2)?.status, "rolled_back");
    assert.equal(after.find((item) => item.version === 2)?.rolledBackBy, "publisher@example.test");
    assert.equal(after.find((item) => item.version === 2)?.rollbackReason, "Откат на v1 после замечания");
    assert.equal((await store.listTaskVersions("PRJ-TASK-A11Y-FOCUS-01")).length, 3, "версии и попытки не удалены");
    const audit = await store.listAudit();
    assert.ok(audit.some((item) => item.action === "learning.publication.rollback" && item.actorEmail === "publisher@example.test" && item.reason === "Откат на v1 после замечания"));
  });

  it("T-ROLLBACK-03: сбой публикации v2 атомарен — v1 остаётся активной, полусобранная v2 не видна", async () => {
    const { store, engine, input } = await acceptedStore();
    await engine.simulateTestPublication({
      taskId: "PRJ-TASK-A11Y-FOCUS-01",
      version: 1,
      actor: { email: "publisher@example.test" },
      allowProjectPlaceholders: true,
    });
    await engine.editDraftVersion({
      taskId: "PRJ-TASK-A11Y-FOCUS-01",
      baseVersion: 1,
      edits: { task: { feedback: "v2 feedback" } },
      author: { email: "editor@example.test" },
      reason: "v2",
    });
    await engine.reviewVersion({ taskId: "PRJ-TASK-A11Y-FOCUS-01", taskVersion: 2, transport: reviewTransport() });
    store.failNextPublication = true;
    const failed = await engine.simulateTestPublication({
      taskId: "PRJ-TASK-A11Y-FOCUS-01",
      version: 2,
      actor: { email: "publisher@example.test" },
      allowProjectPlaceholders: true,
    });
    assert.equal(failed.ok, false);
    assert.ok(failed.blockingReasons.includes("PUBLICATION_BLOCKED"));
    const active = await store.getActivePublication("PRJ-TASK-A11Y-FOCUS-01");
    assert.equal(active?.version, 1);
    const publications = await store.listPublications("PRJ-TASK-A11Y-FOCUS-01");
    assert.equal(publications.length, 1);
  });

  it("T-ROLLBACK-08: публичная автопубликация заблокирована по умолчанию", async () => {
    const { engine } = await acceptedStore();
    const result = await engine.attemptPublicAutopublish();
    assert.equal(result.ok, false);
    assert.ok(result.blockingReasons.includes("PUBLIC_AUTOPUBLISH_DISABLED"));
  });
});

describe("DS-09.4: пауза, остановка, повтор, настройки, агенты и расписание", () => {
  it("пауза останавливает новые вызовы, возобновление идёт с сохранённого шага без дубля", async () => {
    const input = syntheticFocusInput(snapshot);
    const store = new InMemoryLearningStore({ now: NOW });
    const transport = fixtureTransport(input);
    const engine = new LearningEngine({ store, transport, authority, tracked: snapshot, now: NOW });
    let paused = false;
    const result = await engine.runCycle(input, {
      hooks: {
        beforeStep: async (step, context) => {
          if (step === "methodologist_own" && !paused) {
            paused = true;
            await engine.pauseCycle(context.cycleId, { id: "admin-1", email: "admin@example.test" }, "пауза перед методологом");
          }
        },
      },
    });
    assert.equal(result.status, "PAUSED");
    assert.equal(transport.calls.length, 1, "после паузы новые вызовы не стартуют");
    assert.equal((await store.listAllTaskVersions()).length, 1);
    assert.equal((await store.listAllReviews()).length, 0);

    const resumed = await engine.resumeCycle(result.cycleId!, { id: "admin-1", email: "admin@example.test" });
    assert.equal(resumed.verdict, "accept_pilot");
    assert.equal(transport.calls.length, 3);
    assert.equal((await store.listAllTaskVersions()).length, 1);
    assert.equal((await store.listAllReviews()).length, 1);
    const audit = await store.listAudit();
    assert.ok(audit.some((item) => item.action === "learning.cycle.pause" && item.reason === "пауза перед методологом"));
    assert.ok(audit.some((item) => item.action === "learning.cycle.resume"));
  });

  it("остановка новых вызовов и безопасный повтор ошибки", async () => {
    const input = syntheticFocusInput(snapshot);
    const store = new InMemoryLearningStore({ now: NOW });
    const brokenTransport = new FixtureLearningTransport([
      { error: { code: "API_SERVER", status: 500 } },
      { error: { code: "API_SERVER", status: 500 } },
      { error: { code: "API_SERVER", status: 500 } },
    ]);
    const engine = new LearningEngine({ store, transport: brokenTransport, authority, tracked: snapshot, now: NOW });
    const failed = await engine.runCycle(input);
    assert.equal(failed.status, "FAILED");
    assert.equal(brokenTransport.calls.length, 3, "1 + 2 retry по умолчанию");
    const retryTransport = fixtureTransport(input);
    const retried = await engine.retryFailedStep(failed.cycleId!, { email: "admin@example.test" }, { transport: retryTransport });
    assert.equal(retried.verdict, "accept_pilot");
    assert.equal(retryTransport.calls.length, 3);

    const stopStore = new InMemoryLearningStore({ now: NOW });
    const stopEngine = new LearningEngine({
      store: stopStore,
      transport: new FixtureLearningTransport([]),
      authority,
      tracked: snapshot,
      now: NOW,
    });
    const second = await stopEngine.runCycle(syntheticFocusInput(snapshot, { runId: "SYNTH-STOP", runKey: "manual:stop" }), {
      hooks: {
        beforeStep: async (step, context) => {
          if (step === "generator") {
            await stopEngine.stopCycle(context.cycleId, { email: "admin@example.test" }, "стоп до старта");
          }
        },
      },
    });
    assert.equal(second.status, "STOPPED");
    assert.equal(second.blockingReasons.length >= 0, true);
    assert.ok(!second.status.includes("COMPLETED"));
  });

  it("настройки: расписание выключено по умолчанию, частота и доработки раздельны, аудит хранит автора и причину", async () => {
    const store = new InMemoryLearningStore({ now: NOW });
    const engine = new LearningEngine({ store, transport: new FixtureLearningTransport([]), authority, tracked: snapshot, now: NOW });
    const defaults = await store.getSettings();
    assert.equal(defaults.scheduleEnabled, false);
    assert.equal(defaults.publicAutopublishEnabled, false);
    assert.equal(defaults.liveCallsEnabled, false);
    assert.equal(defaults.scheduleFrequencyMinutes, null);
    assert.equal(nextScheduledAt({ settings: parseSettings(defaults), lastScheduledRunAt: null, now: NOW() }), null);
    assert.equal(isScheduleDue({ settings: parseSettings(defaults), lastScheduledRunAt: null, now: NOW() }), false);

    const updated = await engine.updateSettings({
      patch: { scheduleEnabled: true, timezone: "Asia/Vladivostok", scheduleFrequencyMinutes: 60, maxRevisionsPerTask: 1 },
      actor: { id: "admin-1", email: "admin@example.test" },
      reason: "включить ручное тестовое расписание",
    });
    assert.equal(updated.ok, true, updated.issues.join("; "));
    assert.equal(updated.settings?.scheduleFrequencyMinutes, 60);
    assert.equal(updated.settings?.maxRevisionsPerTask, 1);
    const parsed = parseSettings(updated.settings!);
    assert.equal(nextScheduledAt({ settings: parsed, lastScheduledRunAt: null, now: NOW() })?.toISOString(), "2026-12-29T11:00:00.000Z");
    assert.equal(scheduleSlotKey(NOW(), "Asia/Vladivostok").startsWith("schedule:2026-12-29:"), true);
    const audit = await store.listAudit();
    assert.ok(audit.some((item) => item.action === "learning.settings.update" && item.actorEmail === "admin@example.test" && item.reason === "включить ручное тестовое расписание"));

    const badSchedule = await engine.updateSettings({
      patch: { scheduleEnabled: true, scheduleFrequencyMinutes: null },
      actor: { email: "admin@example.test" },
      reason: "негативный тест",
    });
    assert.equal(badSchedule.ok, false);
    const badPublic = await engine.updateSettings({
      patch: { publicAutopublishEnabled: true },
      actor: { email: "admin@example.test" },
      reason: "негативный тест",
    });
    assert.equal(badPublic.ok, false);
    const badTimezone = await engine.updateSettings({
      patch: { timezone: "Mars/Olympus" },
      actor: { email: "admin@example.test" },
      reason: "негативный тест",
    });
    assert.equal(badTimezone.ok, false);

    const agent = await engine.updateAgentConfig({
      config: {
        agent: "methodologist",
        name: "Методолог",
        model: "fixture",
        promptVersion: "learning-methodologist-own-v1+learning-methodologist-compare-v1",
        enabled: true,
        order: 2,
        dependsOn: ["generator"],
      },
      actor: { id: "admin-1", email: "admin@example.test" },
      reason: "зафиксировать модель агента",
    });
    assert.equal(agent.ok, true, agent.issues.join("; "));
    assert.equal(agent.config?.model, "fixture");
    const badAgent = await engine.updateAgentConfig({
      config: {
        agent: "methodologist",
        name: "Методолог",
        model: null,
        promptVersion: "learning-methodologist-own-v1",
        enabled: true,
        order: 1,
        dependsOn: [],
      },
      actor: { email: "admin@example.test" },
      reason: "негативный тест порядка",
    });
    assert.equal(badAgent.ok, false);
    assert.ok(badAgent.issues.some((issue) => issue.includes("зависит") || issue.includes("после")));
  });

  it("внешнее расписание: после включения запускает один цикл по слоту и не дублирует при повторе", async () => {
    const store = new InMemoryLearningStore({ now: NOW });
    const scheduledBase = syntheticFocusInput(snapshot, { runId: "SYNTH-SCHEDULED-1" });
    scheduledBase.cycle.trigger = "schedule";
    const draft = syntheticFocusDraft(scheduledBase);
    const transport = new FixtureLearningTransport([
      JSON.stringify(draft),
      JSON.stringify(syntheticOwnSolution()),
      JSON.stringify(syntheticAcceptReviewRaw()),
    ]);
    const engine = new LearningEngine({ store, transport, authority, tracked: snapshot, now: NOW });
    await engine.updateSettings({
      patch: { scheduleEnabled: true, scheduleFrequencyMinutes: 5, timezone: "UTC" },
      actor: { email: "admin@example.test" },
      reason: "тест расписания",
    });
    const factory = (slotKey: string) => {
      const scheduled = syntheticFocusInput(snapshot, { runId: "SYNTH-SCHEDULED-1", runKey: slotKey });
      scheduled.cycle.trigger = "schedule";
      return scheduled;
    };
    const first = await runScheduledCycle({ engine, inputFactory: factory, now: () => new Date("2026-12-29T10:00:00.000Z") });
    assert.equal(first.verdict, "accept_pilot");
    const second = await runScheduledCycle({ engine, inputFactory: factory, now: () => new Date("2026-12-29T10:00:30.000Z") });
    assert.equal(second.status, "skipped");
    assert.equal(second.skipped, "NOT_DUE");
    assert.equal(transport.calls.length, 3);
  });
});

describe("DS-09.4: серверный транспорт DeepSeek — классификация и границы", () => {
  it("классифицирует 401/429/5xx/timeout, маппит usage и отсутствие usage не превращает в 0", async () => {
    const make = (status: number, body: unknown) =>
      new DeepSeekServerTransport({
        apiKey: "test-only",
        model: "deepseek-test",
        baseUrl: "https://api.deepseek.com/v1",
        timeoutMs: 1000,
        maxOutputTokens: 100,
        temperature: 0.1,
        allowNetwork: true,
        fetchImpl: async () => ({ ok: status >= 200 && status < 300, status, json: async () => body }),
      });
    const request = { system: "s", user: "u", maxTokens: 100, temperature: 0.1 };
    await assert.rejects(
      () => make(401, { error: { message: "bad key" } }).chat(request),
      (error: unknown) => error instanceof ProviderError && error.code === "API_AUTH" && error.retryable === false,
    );
    await assert.rejects(
      () => make(429, { error: { message: "limit" } }).chat(request),
      (error: unknown) => error instanceof ProviderError && error.code === "API_RATE_LIMIT" && error.retryable === true,
    );
    await assert.rejects(
      () => make(503, { error: { message: "down" } }).chat(request),
      (error: unknown) => error instanceof ProviderError && error.code === "API_SERVER" && error.retryable === true,
    );
    const withUsage = await make(200, {
      model: "deepseek-test",
      choices: [{ message: { content: "{}" } }],
      usage: { prompt_cache_hit_tokens: 10, prompt_cache_miss_tokens: 20, completion_tokens: 30 },
    }).chat(request);
    assert.deepEqual(withUsage.usage, { cacheHitTokens: 10, cacheMissTokens: 20, outputTokens: 30 });
    assert.equal(withUsage.content, "{}");
    const withoutUsage = await make(200, {
      model: "deepseek-test",
      choices: [{ message: { content: "{}" } }],
    }).chat(request);
    assert.equal(withoutUsage.usage, undefined);
    const timeout = new DeepSeekServerTransport({
      apiKey: "test-only",
      model: "deepseek-test",
      baseUrl: "https://api.deepseek.com/v1",
      timeoutMs: 1000,
      maxOutputTokens: 100,
      temperature: 0.1,
      allowNetwork: true,
      fetchImpl: async () => {
        const error = new Error("timeout");
        error.name = "TimeoutError";
        throw error;
      },
    });
    await assert.rejects(
      () => timeout.chat(request),
      (error: unknown) => error instanceof ProviderError && error.code === "API_TIMEOUT" && error.retryable === true,
    );
  });
});
