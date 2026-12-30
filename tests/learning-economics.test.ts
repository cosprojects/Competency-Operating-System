import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { describe, it } from "node:test";
import { calculateUsageCost } from "../src/methodology/v1/learning-automation/budget.ts";
import { LearningEngine } from "../src/methodology/v1/learning-automation/engine.ts";
import {
  syntheticFocusDraft,
  syntheticFocusInput,
  syntheticOwnSolution,
  syntheticReviewRaw,
} from "../src/methodology/v1/learning-automation/fixtures.ts";
import { InMemoryLearningStore } from "../src/methodology/v1/learning-automation/store.ts";
import { loadSourceAuthority, loadTrackedSnapshot } from "../src/methodology/v1/learning-automation/tracked.ts";
import { FixtureLearningTransport } from "../src/methodology/v1/learning-automation/transport.ts";
import { computeLearningEconomics } from "../src/methodology/v1/learning-economics/compute.ts";
import { runDs094FixtureScenario } from "../src/methodology/v1/learning-economics/ds094-adapter.ts";
import {
  syntheticEconomicsFixture,
  syntheticEconomicsInput,
  SYNTHETIC_TARIFF_B,
} from "../src/methodology/v1/learning-economics/fixtures.ts";
import { SHARED_ALLOCATION_RULE } from "../src/methodology/v1/learning-economics/constants.ts";
import type {
  EconomicsInput,
  EconomicsTariff,
  EconomicsUsageRecord,
  LearnerActivityEntry,
  ManualEntry,
  ReviewOutcome,
  TaskVersionMeta,
  UnitCost,
} from "../src/methodology/v1/learning-economics/types.ts";

const root = process.cwd();
const snapshot = await loadTrackedSnapshot(root);
const authority = await loadSourceAuthority(root);
const NOW = () => new Date("2026-12-29T10:00:00.000Z");

const BASE_TARIFF: EconomicsTariff = {
  version: "test-1",
  model: "model-1",
  currency: "USD",
  cacheHitPerMillion: 0.1,
  cacheMissPerMillion: 1,
  outputPerMillion: 2,
  effectiveFrom: "2026-01-01T00:00:00.000Z",
  effectiveTo: null,
  confirmed: true,
  source: "synthetic-test-rate: not actual provider price",
  syntheticTestRate: true,
  origin: "synthetic_test_rate",
};

const BASE_PERIOD = {
  id: "2026-12",
  from: "2026-12-01T00:00:00.000Z",
  to: "2027-01-01T00:00:00.000Z",
  timezone: "UTC",
};

const TOKENS = { cacheHit: 100, cacheMiss: 200, output: 300 };
const COST_PER_CALL = calculateUsageCost(
  {
    cacheHitTokens: TOKENS.cacheHit,
    cacheMissTokens: TOKENS.cacheMiss,
    outputTokens: TOKENS.output,
  },
  BASE_TARIFF,
);

function approx(actual: number | null | undefined, expected: number, tolerance = 1e-9, message?: string): void {
  assert.ok(typeof actual === "number", `${message ?? "значение"}: ожидалось число, получено ${String(actual)}`);
  assert.ok(
    Math.abs(actual - expected) <= tolerance,
    `${message ?? "значение"}: ожидалось ${expected}, получено ${actual}`,
  );
}

function baseUsage(overrides: Partial<EconomicsUsageRecord> = {}): EconomicsUsageRecord {
  const at = overrides.startedAt ?? "2026-12-10T10:00:00.000Z";
  const tokens =
    overrides.cacheHitTokens !== undefined ||
    overrides.cacheMissTokens !== undefined ||
    overrides.outputTokens !== undefined
      ? null
      : TOKENS;
  return {
    id: "u1",
    operationId: overrides.operationId ?? overrides.id ?? "u1",
    revision: 1,
    cycleId: "c1",
    step: "generator",
    objectiveId: "O1",
    objectiveVersion: 1,
    taskId: "T1",
    taskVersion: 1,
    model: "model-1",
    promptVersion: "v1",
    startedAt: at,
    finishedAt: at,
    cacheHitTokens: tokens ? tokens.cacheHit : null,
    cacheMissTokens: tokens ? tokens.cacheMiss : null,
    outputTokens: tokens ? tokens.output : null,
    tariffVersion: "test-1",
    currency: "USD",
    tariffDate: "2026-01-01T00:00:00.000Z",
    costAmount: COST_PER_CALL,
    costBasis: "usage_calculated",
    status: "succeeded",
    errorCode: null,
    errorMessage: null,
    attempt: 1,
    createdAt: at,
    changeType: "initial_fill",
    professionId: "it.uxui",
    professionIds: ["it.uxui"],
    contextId: "CTX-1",
    variantRole: "base",
    synthetic: true,
    origin: "synthetic_test_rate",
    chargeEvidence: "synthetic_fixture",
    ...overrides,
  };
}

function baseManual(overrides: Partial<ManualEntry> = {}): ManualEntry {
  return {
    id: "m1",
    kind: "manual_review",
    minutes: 30,
    hourlyRate: 60,
    currency: "USD",
    rateVersion: "test-rate-1",
    occurredAt: "2026-12-10T11:00:00.000Z",
    cycleId: "c1",
    objectiveId: "O1",
    objectiveVersion: 1,
    taskId: "T1",
    taskVersion: 1,
    professionId: "it.uxui",
    professionIds: ["it.uxui"],
    contextId: "CTX-1",
    variantRole: "base",
    changeType: "initial_fill",
    synthetic: true,
    origin: "synthetic_test_rate",
    ...overrides,
  };
}

function baseReview(overrides: Partial<ReviewOutcome> = {}): ReviewOutcome {
  return {
    reviewId: "REV-1",
    taskId: "T1",
    taskVersion: 1,
    objectiveId: "O1",
    objectiveVersion: 1,
    cycleId: "c1",
    professionId: "it.uxui",
    contextId: "CTX-1",
    verdict: "accept_pilot",
    reviewKind: "initial",
    reviewedAt: "2026-12-10T12:00:00.000Z",
    independent: true,
    synthetic: true,
    ...overrides,
  };
}

function baseMeta(overrides: Partial<TaskVersionMeta> = {}): TaskVersionMeta {
  return {
    taskId: "T1",
    taskVersion: 1,
    objectiveId: "O1",
    objectiveVersion: 1,
    cycleId: "c1",
    professionId: "it.uxui",
    contextId: "CTX-1",
    variantRole: "base",
    changeType: "initial_fill",
    ...overrides,
  };
}

function minimalInput(overrides: Partial<EconomicsInput> = {}): EconomicsInput {
  return {
    schemaVersion: "ds09.8-input/1",
    label: "test",
    period: { ...BASE_PERIOD },
    tariffs: [BASE_TARIFF],
    usage: [],
    reviews: [],
    taskVersions: [baseMeta()],
    manualEntries: [],
    ...overrides,
  };
}

function reverseAll(input: EconomicsInput): EconomicsInput {
  const clone = structuredClone(input);
  clone.tariffs = [...clone.tariffs].reverse();
  clone.usage = [...clone.usage].reverse();
  clone.reviews = [...(clone.reviews ?? [])].reverse();
  clone.taskVersions = [...(clone.taskVersions ?? [])].reverse();
  clone.manualEntries = [...(clone.manualEntries ?? [])].reverse();
  clone.componentInvestments = [...(clone.componentInvestments ?? [])].reverse();
  clone.learnerActivities = [...(clone.learnerActivities ?? [])].reverse();
  clone.compositeCases = [...(clone.compositeCases ?? [])].reverse();
  clone.updateScenarios = [...(clone.updateScenarios ?? [])].reverse();
  clone.notes = [...(clone.notes ?? [])].reverse();
  return clone;
}

describe("DS-09.8 · эталон, детерминизм и нормализация журнала", () => {
  it("ручной эталон: цель, задание, версия, ручная проверка и машиночитаемый результат", () => {
    const input = minimalInput({
      usage: [
        baseUsage({ id: "u1", operationId: "u1", step: "generator" }),
        baseUsage({ id: "u2", operationId: "u2", step: "methodologist_own" }),
        baseUsage({ id: "u3", operationId: "u3", step: "methodologist_compare" }),
      ],
      manualEntries: [baseManual()],
      reviews: [baseReview()],
    });
    const result = computeLearningEconomics(input);
    approx(COST_PER_CALL, 0.00081, 1e-12);
    approx(result.totals.model.knownAmount, 0.00243);
    approx(result.totals.manual.knownAmount, 30);
    approx(result.totals.combined.knownAmount, 30.00243);
    assert.equal(result.totals.combined.complete, true);
    assert.equal(result.totals.combined.currency, "USD");
    assert.equal(result.totals.combined.totalAmount, 30.00243);
    assert.equal(result.accepted.objectives.length, 2 - 1);
    approx(result.unitCosts.acceptedObjective!.unit?.combined, 30.00243);
    approx(result.unitCosts.acceptedObjective!.unit?.model, 0.00243);
    approx(result.unitCosts.acceptedObjective!.unit?.manual, 30);
    assert.equal(result.unitCosts.acceptedObjective!.denominator, 1);
    approx(result.unitCosts.acceptedTask!.unit?.combined, 30.00243);
    approx(result.unitCosts.acceptedTaskVersion!.unit?.combined, 30.00243);
    approx(result.unitCosts.manualReview!.unit?.combined, 30);
    assert.equal(result.unitCosts.recheck!.unit, null);
    assert.equal(result.unitCosts.recheck!.reason, "ZERO_RECHECKS");
    assert.equal(result.unitCosts.acceptedObjective!.additive, false);
    assert.equal(result.meta.syntheticOnly, true);
    assert.equal(result.meta.actualChargesProven, false);
    assert.equal(result.meta.inputHash.length, 64);
    assert.equal(result.privacy.answerKeysIncluded, false);
    assert.equal(result.privacy.secretsIncluded, false);
    assert.equal(result.privacy.externalRequests, false);
    const again = computeLearningEconomics(input);
    assert.equal(JSON.stringify(again), JSON.stringify(result));
  });

  it("перестановка строк и повторное воспроизведение дают идентичный результат", () => {
    const input = syntheticEconomicsInput();
    const first = computeLearningEconomics(input);
    const second = computeLearningEconomics(syntheticEconomicsInput());
    assert.equal(JSON.stringify(first), JSON.stringify(second));
    const permuted = computeLearningEconomics(reverseAll(input));
    assert.equal(permuted.meta.inputHash, first.meta.inputHash);
    assert.equal(JSON.stringify(permuted), JSON.stringify(first));
  });

  it("дубли сворачиваются, уточнение оценки оплатой не складывается, конфликт исключается и делает полноту false", () => {
    const good = baseUsage({ id: "good", operationId: "good", objectiveId: "O2", taskId: "T2", taskVersion: 1 });
    const input = minimalInput({
      usage: [
        // Дубль одной операции.
        baseUsage({ id: "dup-a", operationId: "dup", objectiveId: "O2", taskId: "T2" }),
        baseUsage({ id: "dup-b", operationId: "dup", objectiveId: "O2", taskId: "T2" }),
        // Уточнение: estimated revision 1 заменён confirmed_charge revision 2.
        baseUsage({
          id: "refine-r1",
          operationId: "refine",
          revision: 1,
          objectiveId: "O2",
          taskId: "T2",
          costBasis: "estimated",
          costAmount: 0.05,
          cacheHitTokens: null,
          cacheMissTokens: null,
          outputTokens: null,
          status: "reserved",
        }),
        baseUsage({
          id: "refine-r2",
          operationId: "refine",
          revision: 2,
          objectiveId: "O2",
          taskId: "T2",
          costBasis: "confirmed_charge",
          costAmount: 0.004,
          chargeEvidence: "synthetic_fixture",
        }),
        // Конфликт одной ревизии: две разные суммы подтверждённого расчёта.
        baseUsage({ id: "conflict-a", operationId: "conflict", objectiveId: "O2", taskId: "T2", costAmount: 0.00081 }),
        baseUsage({
          id: "conflict-b",
          operationId: "conflict",
          objectiveId: "O2",
          taskId: "T2",
          costAmount: 0.0009,
          cacheHitTokens: 200,
        }),
        good,
      ],
      manualEntries: [
        baseManual({ id: "m-ok", operationId: "m-ok", objectiveId: "O2", taskId: "T2", minutes: 60 }),
        baseManual({ id: "m-bad-a", operationId: "m-bad", objectiveId: "O2", taskId: "T2", minutes: 60 }),
        baseManual({ id: "m-bad-b", operationId: "m-bad", objectiveId: "O2", taskId: "T2", minutes: 90 }),
      ],
    });
    const result = computeLearningEconomics(input);
    assert.equal(result.journal.stats.duplicatesCollapsed, 1);
    assert.equal(result.journal.stats.revisionSuperseded, 1);
    assert.ok(result.journal.stats.conflictsRejected >= 2);
    assert.ok(result.journal.conflicts.some((item) => item.reason === "AMOUNT_CONFLICT"));
    assert.ok(result.journal.conflicts.some((item) => item.reason === "CONFLICTING_MANUAL_RECORDS"));
    // good + refine-r2 (0.004) дают известную сумму; estimated 0.05 и дубль не добавлены.
    approx(result.totals.model.knownAmount, 0.00081 * 2 + 0.004);
    assert.equal(result.totals.model.complete, false);
    assert.equal(result.totals.model.totalAmount, null);
    assert.equal(result.totals.model.unknownCount, 1);
    assert.ok(result.totals.model.gapCodes.includes("CONFLICTING_RECORDS"));
    // Ручная работа: только m-ok 60 USD/ч * 1 ч; конфликтная пара не суммируется.
    approx(result.totals.manual.knownAmount, 60);
    assert.equal(result.totals.manual.complete, false);
    assert.equal(result.totals.manual.totalAmount, null);
    assert.equal(result.totals.manual.unknownCount, 1);
    assert.ok(result.journal.gaps.some((gap) => gap.code === "CONFLICTING_RECORDS"));
    assert.ok(result.journal.gaps.some((gap) => gap.code === "CONFLICTING_MANUAL_RECORDS"));
  });

  it("реальный повтор запроса — не дубль; сбой и неизвестная стоимость не равны нулю", () => {
    const failed = baseUsage({
      id: "u-fail",
      operationId: "u-fail",
      cycleId: "c-retry",
      attempt: 1,
      status: "failed",
      errorCode: "API_SERVER",
      costBasis: "unknown",
      costAmount: null,
      cacheHitTokens: null,
      cacheMissTokens: null,
      outputTokens: null,
    });
    const retry = baseUsage({
      id: "u-retry",
      operationId: "u-retry",
      cycleId: "c-retry",
      attempt: 2,
      status: "succeeded",
    });
    const result = computeLearningEconomics(
      minimalInput({
        usage: [failed, retry],
        taskVersions: [baseMeta({ cycleId: "c-retry" })],
        reviews: [baseReview({ cycleId: "c-retry" })],
      }),
    );
    assert.equal(result.journal.stats.usageOperations, 2);
    assert.equal(result.journal.stats.duplicatesCollapsed, 0);
    approx(result.totals.model.knownAmount, COST_PER_CALL);
    assert.equal(result.totals.model.unknownCount, 1);
    assert.equal(result.totals.model.complete, false);
    assert.equal(result.totals.model.totalAmount, null);
    assert.equal(result.totals.model.reason, "INCOMPLETE_DATA");
    assert.ok(result.totals.model.gapCodes.includes("UNKNOWN_COST"));
    assert.equal(result.qualityCosts.failedAttempts.count, 1);
    assert.equal(result.qualityCosts.failedAttempts.total.model.unknownCount, 1);
    assert.equal(result.qualityCosts.failedAttempts.total.model.totalAmount, null);
    assert.equal(result.qualityCosts.retries.count, 1);
    approx(result.qualityCosts.retries.total.model.knownAmount, COST_PER_CALL);
    // Неудачная попытка входит в жизненный цикл принятой версии, поэтому версия неполная, но известная часть видна.
    approx(result.unitCosts.acceptedTaskVersion!.numerator.model.knownAmount, COST_PER_CALL);
    assert.equal(result.unitCosts.acceptedTaskVersion!.unit?.combined, null);
    assert.equal(result.unitCosts.acceptedTaskVersion!.reason, "INCOMPLETE_DATA");
    assert.ok(result.unitCosts.acceptedTaskVersion!.criterion.includes("accept_pilot"));
  });

  it("отсутствие цены, токенов, ставки и валюты не превращается в ноль", () => {
    const noTokens = baseUsage({
      id: "no-tokens",
      operationId: "no-tokens",
      objectiveId: "O2",
      taskId: "T2",
      cacheHitTokens: null,
      cacheMissTokens: null,
      outputTokens: null,
      costAmount: null,
    });
    const noTariff = baseUsage({
      id: "no-tariff",
      operationId: "no-tariff",
      objectiveId: "O2",
      taskId: "T2",
      tariffVersion: null,
      tariffDate: null,
    });
    const validEstimate = baseUsage({
      id: "estimate-ok",
      operationId: "estimate-ok",
      objectiveId: "O2",
      taskId: "T2",
      revision: 1,
      costBasis: "estimated",
      costAmount: 0.03,
      cacheHitTokens: null,
      cacheMissTokens: null,
      outputTokens: null,
      status: "reserved",
    });
    const result = computeLearningEconomics(
      minimalInput({
        usage: [noTokens, noTariff, validEstimate],
        manualEntries: [
          baseManual({ id: "m-no-rate", operationId: "m-no-rate", objectiveId: "O2", taskId: "T2", hourlyRate: null }),
          baseManual({ id: "m-no-currency", operationId: "m-no-currency", objectiveId: "O2", taskId: "T2", currency: null }),
        ],
      }),
    );
    assert.equal(result.totals.model.unknownCount, 2);
    assert.equal(result.totals.model.complete, false);
    assert.equal(result.totals.model.totalAmount, null);
    approx(result.totals.model.byBasis.estimated!.amount, 0.03);
    assert.equal(result.totals.model.byBasis.estimated!.count, 1);
    const gapCodes = new Set(result.journal.gaps.map((gap) => gap.code));
    assert.ok(gapCodes.has("MISSING_TOKENS"));
    assert.ok(gapCodes.has("TARIFF_MISSING"));
    assert.ok(gapCodes.has("MISSING_RATE"));
    assert.ok(gapCodes.has("MISSING_CURRENCY"));
    assert.equal(result.totals.manual.unknownCount, 2);
    assert.equal(result.totals.manual.totalAmount, null);
    assert.equal(result.qualityCosts.failedAttempts.count, 0);
  });

  it("нулевой знаменатель даёт null с причиной", () => {
    const result = computeLearningEconomics(
      minimalInput({
        usage: [baseUsage({ id: "u1", operationId: "u1" })],
        reviews: [],
        manualEntries: [],
      }),
    );
    assert.equal(result.unitCosts.acceptedObjective!.unit, null);
    assert.equal(result.unitCosts.acceptedObjective!.denominator, 0);
    assert.equal(result.unitCosts.acceptedObjective!.reason, "ZERO_ACCEPTED_OBJECTIVES");
    assert.equal(result.unitCosts.acceptedTask!.reason, "ZERO_ACCEPTED_TASKS");
    assert.equal(result.unitCosts.acceptedTaskVersion!.reason, "ZERO_ACCEPTED_TASK_VERSIONS");
    assert.equal(result.unitCosts.additionalVariant!.reason, "ZERO_ACCEPTED_ADDITIONAL_VARIANTS");
    assert.equal(result.unitCosts.recheck!.reason, "ZERO_RECHECKS");
    assert.equal(result.unitCosts.manualReview!.reason, "ZERO_MANUAL_REVIEWS");
    assert.equal(result.unitCosts.manualRevision!.reason, "ZERO_MANUAL_REVISIONS");
    assert.equal(result.unitCosts.manualCorrection!.reason, "ZERO_MANUAL_CORRECTIONS");
    for (const unit of Object.values(result.unitCosts).filter(
      (item): item is UnitCost => typeof item === "object" && item !== null && "unit" in item,
    )) {
      assert.equal(unit.unit, null);
    }
  });
});

describe("DS-09.8 · тарифы, валюты, версии и профили", () => {
  it("разные валюты не смешиваются; итог и удельная цена не суммируются между валютами", () => {
    const eurTariff: EconomicsTariff = {
      ...BASE_TARIFF,
      version: "test-eur",
      currency: "EUR",
      model: "model-1",
      effectiveFrom: "2026-01-01T00:00:00.000Z",
    };
    const usd = baseUsage({ id: "u-usd", operationId: "u-usd" });
    const eur = baseUsage({
      id: "u-eur",
      operationId: "u-eur",
      step: "methodologist_own",
      tariffVersion: "test-eur",
      currency: "EUR",
    });
    const result = computeLearningEconomics(
      minimalInput({
        tariffs: [BASE_TARIFF, eurTariff],
        usage: [usd, eur],
        reviews: [baseReview()],
      }),
    );
    assert.equal(result.totals.combined.currency, null);
    assert.equal(result.totals.combined.knownAmount, null);
    assert.equal(result.totals.combined.totalAmount, null);
    assert.equal(result.totals.combined.reason, "MULTIPLE_CURRENCIES");
    approx(result.totals.combined.byCurrency.USD!.knownAmount, COST_PER_CALL);
    approx(result.totals.combined.byCurrency.EUR!.knownAmount, COST_PER_CALL);
    assert.equal(result.unitCosts.acceptedObjective!.unit, null);
    assert.equal(result.unitCosts.acceptedObjective!.denominator, 1);
    assert.equal(result.unitCosts.acceptedObjective!.reason, "MULTIPLE_CURRENCIES");
    assert.equal(result.unitCosts.acceptedTaskVersion!.unit, null);
    assert.equal(result.unitCosts.acceptedTaskVersion!.reason, "MULTIPLE_CURRENCIES");
    assert.ok(result.unitCosts.acceptedTaskVersion!.unitByCurrency.USD);
    assert.ok(result.unitCosts.acceptedTaskVersion!.unitByCurrency.EUR);
    approx(result.unitCosts.acceptedTaskVersion!.unitByCurrency.USD!.combined, COST_PER_CALL);
    approx(result.unitCosts.acceptedTaskVersion!.unitByCurrency.EUR!.combined, COST_PER_CALL);
  });

  it("смена тарифа, модель, дата, валюта, токены и расхождение расчёта проверяются", () => {
    const tariffB: EconomicsTariff = {
      ...BASE_TARIFF,
      version: "test-2",
      model: "model-2",
      cacheHitPerMillion: 0.2,
      cacheMissPerMillion: 2,
      outputPerMillion: 4,
      effectiveFrom: "2026-12-15T00:00:00.000Z",
    };
    const tariffA: EconomicsTariff = {
      ...BASE_TARIFF,
      effectiveTo: "2026-12-15T00:00:00.000Z",
    };
    const before = baseUsage({
      id: "before",
      operationId: "before",
      objectiveId: "O2",
      taskId: "T2",
      startedAt: "2026-12-10T10:00:00.000Z",
      tariffVersion: "test-1",
      model: "model-1",
      tariffDate: "2026-01-01T00:00:00.000Z",
      costAmount: COST_PER_CALL,
    });
    const afterTokens = calculateUsageCost(
      { cacheHitTokens: 100, cacheMissTokens: 200, outputTokens: 300 },
      tariffB,
    );
    const after = baseUsage({
      id: "after",
      operationId: "after",
      objectiveId: "O2",
      taskId: "T2",
      startedAt: "2026-12-20T10:00:00.000Z",
      tariffVersion: "test-2",
      model: "model-2",
      tariffDate: tariffB.effectiveFrom,
      costAmount: afterTokens,
    });
    const stale = baseUsage({
      id: "stale",
      operationId: "stale",
      objectiveId: "O2",
      taskId: "T2",
      startedAt: "2026-12-20T11:00:00.000Z",
      tariffVersion: "test-1",
      model: "model-1",
      tariffDate: "2026-01-01T00:00:00.000Z",
      costAmount: COST_PER_CALL,
    });
    const modelMismatch = baseUsage({
      id: "model-mismatch",
      operationId: "model-mismatch",
      objectiveId: "O2",
      taskId: "T2",
      startedAt: "2026-12-20T12:00:00.000Z",
      tariffVersion: "test-2",
      model: "model-1",
      tariffDate: tariffB.effectiveFrom,
      costAmount: afterTokens,
    });
    const dateMismatch = baseUsage({
      id: "date-mismatch",
      operationId: "date-mismatch",
      objectiveId: "O2",
      taskId: "T2",
      startedAt: "2026-12-20T13:00:00.000Z",
      tariffVersion: "test-2",
      model: "model-2",
      tariffDate: "2026-02-01T00:00:00.000Z",
      costAmount: afterTokens,
    });
    const costMismatch = baseUsage({
      id: "cost-mismatch",
      operationId: "cost-mismatch",
      objectiveId: "O2",
      taskId: "T2",
      startedAt: "2026-12-20T14:00:00.000Z",
      tariffVersion: "test-2",
      model: "model-2",
      tariffDate: tariffB.effectiveFrom,
      costAmount: 999,
    });
    const result = computeLearningEconomics(
      minimalInput({
        tariffs: [tariffA, tariffB],
        usage: [before, after, stale, modelMismatch, dateMismatch, costMismatch],
      }),
    );
    approx(result.totals.model.knownAmount, COST_PER_CALL + afterTokens);
    assert.equal(result.totals.model.unknownCount, 4);
    assert.equal(result.totals.model.totalAmount, null);
    const codes = new Set(result.journal.gaps.map((gap) => gap.code));
    for (const code of ["TARIFF_STALE", "MODEL_MISMATCH", "TARIFF_DATE_MISMATCH", "COST_MISMATCH"]) {
      assert.ok(codes.has(code), `ожидался код ${code}`);
    }
    // Разные тарифы дают разные расчёты по токенам, но обе записи в одной валюте.
    assert.ok(afterTokens > COST_PER_CALL);
  });

  it("синтетический confirmed_charge не доказывает фактическое списание", () => {
    const syntheticCharge = baseUsage({
      id: "charge-synthetic",
      operationId: "charge-synthetic",
      costBasis: "confirmed_charge",
      costAmount: 1.23,
      cacheHitTokens: null,
      cacheMissTokens: null,
      outputTokens: null,
      tariffVersion: null,
      tariffDate: null,
      chargeEvidence: "synthetic_fixture",
      synthetic: true,
    });
    const result = computeLearningEconomics(
      minimalInput({
        usage: [syntheticCharge],
        reviews: [baseReview()],
      }),
    );
    assert.equal(result.totals.model.complete, true);
    approx(result.totals.model.knownAmount, 1.23);
    assert.equal(result.totals.model.byBasis.confirmed_charge!.amount, 1.23);
    assert.equal(result.totals.model.confirmedCharge.count, 1);
    assert.equal(result.totals.model.confirmedCharge.syntheticCount, 1);
    assert.equal(result.totals.model.confirmedCharge.provenActualChargeCount, 0);
    assert.equal(result.totals.model.confirmedCharge.proven, false);
    assert.equal(result.meta.actualChargesProven, false);
    assert.ok(result.totals.model.confirmedCharge.note.includes("не доказывают"));
  });

  it("разные версии: отклонённая v1 входит в стоимость принятой v2 и показана отдельно", () => {
    const input = minimalInput({
      taskVersions: [
        baseMeta({ taskVersion: 1, changeType: "initial_fill" }),
        baseMeta({ taskVersion: 2, changeType: "update" }),
      ],
      usage: [
        baseUsage({ id: "u-v1-gen", operationId: "u-v1-gen", taskVersion: 1 }),
        baseUsage({
          id: "u-v1-own",
          operationId: "u-v1-own",
          step: "methodologist_own",
          taskVersion: 1,
        }),
        baseUsage({
          id: "u-v1-compare",
          operationId: "u-v1-compare",
          step: "methodologist_compare",
          taskVersion: 1,
        }),
        baseUsage({
          id: "u-v2-rev",
          operationId: "u-v2-rev",
          step: "generator_revision_v2",
          taskVersion: 2,
          changeType: "update",
        }),
        baseUsage({
          id: "u-v2-own",
          operationId: "u-v2-own",
          step: "methodologist_own",
          taskVersion: 2,
          reviewKind: "recheck",
          changeType: "update",
        }),
        baseUsage({
          id: "u-v2-compare",
          operationId: "u-v2-compare",
          step: "methodologist_compare",
          taskVersion: 2,
          reviewKind: "recheck",
          changeType: "update",
        }),
      ],
      manualEntries: [
        baseManual({ id: "m-rev", operationId: "m-rev", kind: "manual_revision", minutes: 20, taskVersion: 1, changeType: "update" }),
        baseManual({ id: "m-corr", operationId: "m-corr", kind: "manual_correction", minutes: 15, taskVersion: 2, changeType: "update" }),
      ],
      reviews: [
        baseReview({ reviewId: "REV-V1", taskVersion: 1, verdict: "revise", reviewKind: "initial" }),
        baseReview({
          reviewId: "REV-V2",
          taskVersion: 2,
          verdict: "accept_pilot",
          reviewKind: "recheck",
          reviewedAt: "2026-12-17T12:00:00.000Z",
        }),
      ],
    });
    const result = computeLearningEconomics(input);
    assert.equal(result.accepted.objectives.length, 1);
    assert.equal(result.accepted.taskVersions.length, 1);
    assert.equal(result.accepted.taskVersions[0]!.taskVersion, 2);
    assert.deepEqual(result.accepted.taskVersions[0]!.lifecycleVersionsIncluded, [1, 2]);
    // В числителе все 6 вызовов и обе ручные работы.
    approx(result.unitCosts.acceptedTaskVersion!.numerator.model.knownAmount, COST_PER_CALL * 6);
    approx(result.unitCosts.acceptedTaskVersion!.numerator.manual.knownAmount, 20 + 15);
    assert.equal(result.unitCosts.acceptedTaskVersion!.denominator, 1);
    approx(result.unitCosts.recheck!.numerator.model.knownAmount, COST_PER_CALL * 2);
    assert.equal(result.unitCosts.recheck!.denominator, 1);
    assert.equal(result.qualityCosts.deviations.count, 1);
    approx(result.qualityCosts.deviations.total.model.knownAmount, COST_PER_CALL * 3);
    assert.equal(result.qualityCosts.manualRevision.count, 1);
    assert.equal(result.qualityCosts.manualCorrections.count, 1);
    assert.equal(result.unitCosts.nonAdditive, true);
    assert.ok(result.unitCosts.acceptedTaskVersion!.overlapsWith.includes("recheck"));
  });

  it("период: записи вне периода исключены, некорректный период фиксируется", () => {
    const input = minimalInput({
      usage: [
        baseUsage({ id: "in", operationId: "in" }),
        baseUsage({
          id: "out",
          operationId: "out",
          startedAt: "2027-01-02T10:00:00.000Z",
          finishedAt: "2027-01-02T10:00:00.000Z",
        }),
      ],
      reviews: [baseReview()],
    });
    const result = computeLearningEconomics(input);
    assert.equal(result.journal.stats.outsidePeriod, 1);
    assert.equal(result.journal.stats.usageOperations, 1);
    approx(result.totals.model.knownAmount, COST_PER_CALL);
    const invalid = computeLearningEconomics(
      minimalInput({ period: { ...BASE_PERIOD, from: "2027-01-01T00:00:00.000Z", to: "2026-12-01T00:00:00.000Z" } }),
    );
    assert.ok(invalid.journal.gaps.some((gap) => gap.code === "INVALID_PERIOD"));
    assert.equal(invalid.definitions.completeness.monetaryComplete, false);
  });
});

describe("DS-09.8 · две профессии, обновления, ручной труд, прохождение и чувствительность", () => {
  it("общая цель двух профессий учитывается один раз и распределяется равными долями", () => {
    const { input, compositeCaseEvaluation } = syntheticEconomicsFixture();
    const result = computeLearningEconomics(input);
    assert.equal(compositeCaseEvaluation.completed, true);
    assert.equal(compositeCaseEvaluation.completedActions, 4);
    assert.equal(compositeCaseEvaluation.attempts, 5);
    const shared = result.accepted.sharedObjectives.find((item) => item.objectiveId === "OBJ-A11Y-FOCUS");
    assert.ok(shared);
    assert.deepEqual(shared!.professionIds, ["it.graphic", "it.uxui"]);
    assert.equal(shared!.allocationRule, SHARED_ALLOCATION_RULE);
    assert.equal(shared!.shares.length, 2);
    const totalKnown = shared!.total.combined.byCurrency.USD!.knownAmount;
    const shareSum = shared!.shares.reduce(
      (sum, share) => sum + (share.allocatedByCurrency.USD?.knownAmount ?? 0),
      0,
    );
    approx(shareSum, totalKnown);
    assert.equal(shared!.shares[0]!.share, 0.5);
    assert.equal(shared!.shares[1]!.share, 0.5);
    // В принятых целях focus один раз, а не по числу профессий; дополнительный вариант имеет свою цену.
    assert.equal(
      result.accepted.objectives.filter((item) => item.objectiveId === "OBJ-A11Y-FOCUS").length,
      1,
    );
    assert.equal(result.accepted.objectives.length, 2);
    assert.equal(result.unitCosts.acceptedObjective!.denominator, 2);
    assert.equal(result.unitCosts.additionalVariant!.denominator, 1);
    assert.equal(result.unitCosts.additionalVariant!.unit?.currency, "USD");
    approx(result.unitCosts.additionalVariant!.unit?.combined, 45.00512);
    const professionAllocation = result.accepted.professionAllocation;
    assert.equal(professionAllocation.length, 2);
    const allocatedSum = professionAllocation.reduce(
      (sum, item) => sum + (item.allocatedShared.byCurrency.USD?.knownAmount ?? 0),
      0,
    );
    approx(allocatedSum, totalKnown);
  });

  it("обновление профессии: отсутствие изменений, частичное и полное на UX/UI и графическом дизайне", () => {
    const result = computeLearningEconomics(syntheticEconomicsInput());
    const scenarios = result.professionUpdates.scenarios;
    assert.equal(scenarios.length, 6);
    const byId = new Map(scenarios.map((item) => [item.id, item]));
    const noUx = byId.get("uxui-no-change")!;
    const noGraphic = byId.get("graphic-no-change")!;
    assert.equal(noUx.professionView.knownAmount, 0);
    assert.equal(noGraphic.professionView.knownAmount, 0);
    assert.equal(noUx.complete, true);
    assert.equal(noGraphic.complete, true);

    const partialUx = byId.get("uxui-partial-update")!;
    const partialGraphic = byId.get("graphic-partial-update")!;
    const fullUx = byId.get("uxui-full-update")!;
    const fullGraphic = byId.get("graphic-full-update")!;
    approx(partialUx.professionView.knownAmount, 5.00288);
    approx(partialGraphic.professionView.knownAmount, 10.00864);
    approx(partialUx.sharedPool.knownAmount, 10.00576);
    approx(partialGraphic.sharedPool.knownAmount, 10.00576);
    assert.equal(partialUx.allocatedSharedShare, 0.5);
    assert.equal(partialGraphic.allocatedSharedShare, 0.5);
    assert.ok(partialGraphic.professionView.knownAmount! > partialUx.professionView.knownAmount!);
    assert.ok(fullUx.professionView.knownAmount! > partialUx.professionView.knownAmount!);
    assert.ok(fullGraphic.professionView.knownAmount! > partialGraphic.professionView.knownAmount!);
    approx(fullUx.professionView.knownAmount, 35.01704);
    approx(fullGraphic.professionView.knownAmount, 25.01704);
    assert.equal(fullUx.complete, true);
    assert.equal(fullGraphic.complete, true);
    // Все сценарные планы помечены как допущение, а не фактические трудозатраты.
    for (const scenario of scenarios) {
      assert.equal(scenario.origin, "scenario_assumption");
      assert.equal(scenario.sharedAllocationRule, "equal_split_across_participating_professions");
    }
    const combined = result.professionUpdates.combined;
    const combinedNo = combined.find((item) => item.mode === "no_change")!;
    const combinedPartial = combined.find((item) => item.mode === "partial_update")!;
    const combinedFull = combined.find((item) => item.mode === "full_update")!;
    assert.equal(combinedNo.total.knownAmount, 0);
    assert.equal(combinedNo.total.complete, true);
    approx(combinedPartial.total.knownAmount, 15.01152);
    approx(combinedFull.total.knownAmount, 60.03408);
    // Сумма профессиональных долей равна глобальной сумме: общая цель учтена один раз.
    approx(
      combinedPartial.total.knownAmount,
      partialUx.professionView.knownAmount! + partialGraphic.professionView.knownAmount!,
    );
    approx(
      combinedFull.total.knownAmount,
      fullUx.professionView.knownAmount! + fullGraphic.professionView.knownAmount!,
    );
    assert.equal(combinedFull.sharedPools.length, 1);
    assert.ok(combinedFull.sharedPools[0]!.key.includes("OBJ-A11Y-FOCUS"));
    const specifics = fullUx.professionSpecific.knownAmount! + fullGraphic.professionSpecific.knownAmount!;
    approx(combinedFull.total.knownAmount, specifics + fullUx.sharedPool.knownAmount!);
  });

  it("ручная проверка/доработка, разовая разработка, поддержка и амортизация", () => {
    const result = computeLearningEconomics(syntheticEconomicsInput());
    assert.equal(result.humanWork.totalMinutes, 80);
    const review = result.humanWork.review!;
    assert.equal(review.kind, "manual_review");
    assert.equal(review.minutes, 30);
    assert.equal(review.events, 1);
    assert.equal(review.rates[0]!.hourlyRate, 60);
    assert.equal(review.rates[0]!.currency, "USD");
    assert.equal(review.rates[0]!.origin, "synthetic_test_rate");
    approx(review.total.combined.knownAmount, 30);
    approx(result.unitCosts.manualReview!.unit?.combined, 30);
    approx(result.humanWork.revision!.total.combined.knownAmount, 20);
    approx(result.humanWork.correction!.total.combined.knownAmount, 15);
    approx(result.humanWork.publication!.total.combined.knownAmount, 5);
    approx(result.humanWork.rollback!.total.combined.knownAmount, 10);
    approx(result.totals.manual.knownAmount, 80);

    const component = result.components.components[0]!;
    assert.equal(component.componentId, "learning-error-finding");
    approx(component.developmentCost, 2400);
    approx(component.supportCost, 480);
    approx(component.totalFixedCost, 2880);
    approx(component.amortizedPerUse, 0.288);
    assert.equal(component.complete, true);
    assert.equal(result.components.separateFromOperatingCosts, true);
    assert.equal(result.components.totalDevelopmentHours, 40);
    assert.equal(result.components.totalSupportHours, 8);
    assert.equal(result.components.fixedPool.complete, true);
    approx(result.components.fixedPool.knownAmount, 2880);

    const reuse = result.sensitivity.reuseScale.components;
    const byUses = new Map(reuse.map((item) => [item.totalUses, item]));
    approx(byUses.get(100)!.amortizedPerUse, 28.8);
    approx(byUses.get(1000)!.amortizedPerUse, 2.88);
    approx(byUses.get(10000)!.amortizedPerUse, 0.288);
    assert.ok(byUses.get(100)!.amortizedPerUse! > byUses.get(1000)!.amortizedPerUse!);

    const missingRate = computeLearningEconomics(
      minimalInput({
        componentInvestments: [
          {
            id: "comp-missing",
            componentId: "learning-quiz",
            componentVersion: "1.0.0",
            developmentHours: 10,
            developmentHourlyRate: null,
            supportHoursPerPeriod: 0,
            supportPeriods: 1,
            supportHourlyRate: null,
            expectedTotalUses: 100,
            currency: "USD",
            synthetic: true,
            origin: "scenario_assumption",
          },
        ],
      }),
    );
    assert.equal(missingRate.components.components[0]!.amortizedPerUse, null);
    assert.equal(missingRate.components.components[0]!.complete, false);
    assert.ok(missingRate.components.components[0]!.reason?.includes("INCOMPLETE_DATA"));
    assert.equal(missingRate.components.fixedPool.complete, false);
    assert.equal(missingRate.components.fixedPool.totalAmount, null);
  });

  it("прохождение: локальная проверка, необязательный вызов модели, эксперт и комплексный кейс DS-09.7", () => {
    const { input } = syntheticEconomicsFixture();
    const result = computeLearningEconomics(input);
    assert.equal(result.learners.attempts, 5);
    assert.equal(result.learners.completedTasks, 4);
    assert.equal(result.learners.localCheckAttempts, 3);
    assert.equal(result.learners.modelAttempts, 1);
    assert.equal(result.learners.expertAttempts, 1);
    assert.equal(result.learners.localCheck.providerCalls, 0);
    assert.equal(result.learners.localCheck.cost, 0);
    assert.equal(result.learners.localCheck.basis, "contract_rule");
    const learnerUsageCost = calculateUsageCost(
      { cacheHitTokens: 50, cacheMissTokens: 100, outputTokens: 100 },
      SYNTHETIC_TARIFF_B,
    );
    approx(result.learners.total.model.knownAmount, learnerUsageCost);
    approx(result.learners.total.manual.knownAmount, 22.5);
    approx(result.learners.total.combined.knownAmount, learnerUsageCost + 22.5);
    approx(result.learners.costPerAttempt.unit?.combined, (learnerUsageCost + 22.5) / 5);
    approx(result.learners.costPerCompletedTask.unit?.combined, (learnerUsageCost + 22.5) / 4);
    assert.equal(result.learners.compositeCases.length, 1);
    const composite = result.learners.compositeCases[0]!;
    assert.equal(composite.caseId, "SYNTH-CASE-UXUI");
    assert.equal(composite.source, "ds09.7-evaluateCompositeCase");
    assert.equal(composite.totalActions, 4);
    assert.equal(composite.completedActions, 4);
    assert.equal(composite.caseCompleted, true);
    assert.equal(composite.attempts, 5);
    assert.equal(composite.localChecks, 3);
    assert.equal(composite.modelAttempts, 1);
    assert.equal(composite.expertAttempts, 1);
    approx(composite.total.combined.knownAmount, learnerUsageCost + 22.5);
    approx(composite.costPerCompletedAction!.combined, (learnerUsageCost + 22.5) / 4);
    approx(composite.costPerCase!.combined, learnerUsageCost + 22.5);

    // Локальная проверка без вызова модели: 0 известных затрат, а не unknown.
    const localOnly = minimalInput({
      learnerActivities: [
        {
          id: "l1",
          attemptId: "a1",
          taskId: "T1",
          taskVersion: 1,
          professionId: "it.uxui",
          occurredAt: "2026-12-10T10:00:00.000Z",
          outcome: "correct",
          checkMode: "local",
          completed: true,
          synthetic: true,
        },
        {
          id: "l2",
          attemptId: "a2",
          taskId: "T1",
          taskVersion: 1,
          professionId: "it.uxui",
          occurredAt: "2026-12-10T10:05:00.000Z",
          outcome: "wrong",
          checkMode: "local",
          completed: false,
          synthetic: true,
        },
      ] satisfies LearnerActivityEntry[],
    });
    const localResult = computeLearningEconomics(localOnly);
    assert.equal(localResult.learners.attempts, 2);
    assert.equal(localResult.learners.completedTasks, 1);
    assert.equal(localResult.learners.localCheckAttempts, 2);
    assert.equal(localResult.learners.total.combined.knownAmount, 0);
    assert.equal(localResult.learners.total.combined.complete, true);
    assert.equal(localResult.learners.total.combined.empty, true);
    approx(localResult.learners.costPerAttempt.unit?.combined, 0);

    // Модельный режим без записи usage — unknown, не ноль.
    const missingModel = minimalInput({
      learnerActivities: [
        {
          id: "l3",
          attemptId: "a3",
          taskId: "T1",
          taskVersion: 1,
          professionId: "it.uxui",
          occurredAt: "2026-12-10T10:00:00.000Z",
          outcome: "correct",
          checkMode: "model",
          completed: true,
          synthetic: true,
        },
      ],
    });
    const missingResult = computeLearningEconomics(missingModel);
    assert.equal(missingResult.learners.total.combined.complete, false);
    assert.equal(missingResult.learners.total.combined.totalAmount, null);
    assert.ok(missingResult.journal.gaps.some((gap) => gap.code === "LEARNER_MODEL_USAGE_MISSING"));
    assert.equal(missingResult.learners.costPerAttempt.unit, null);
    assert.equal(missingResult.learners.costPerAttempt.reason, "INCOMPLETE_DATA");
  });

  it("чувствительность: доля возвратов, цена/объём токенов, доля эксперта и масштаб повторного использования", () => {
    const result = computeLearningEconomics(syntheticEconomicsInput());
    const sensitivity = result.sensitivity;
    const returns = sensitivity.returnShare;
    assert.deepEqual(returns.map((item) => item.returnShare), [0, 0.1, 0.25, 0.5]);
    approx(returns[0]!.extraPerAcceptedVersion, 0);
    assert.ok(returns[1]!.extraPerAcceptedVersion! > returns[0]!.extraPerAcceptedVersion!);
    assert.ok(returns[3]!.extraPerAcceptedVersion! > returns[2]!.extraPerAcceptedVersion!);
    assert.ok(returns[3]!.costPerAcceptedVersion! > returns[0]!.costPerAcceptedVersion!);
    approx(
      returns[3]!.extraPerAcceptedVersion,
      returns[3]!.revisionBundleCost! * 0.5,
    );
    assert.ok(returns.every((item) => item.origin === "scenario_assumption"));
    approx(returns[3]!.totalExtraCost, returns[3]!.extraPerAcceptedVersion! * 3);

    const tokenRows = sensitivity.tokenPriceVolume;
    const base = tokenRows.find((item) => item.priceMultiplier === 1 && item.volumeMultiplier === 1)!;
    const double = tokenRows.find((item) => item.priceMultiplier === 2 && item.volumeMultiplier === 2)!;
    assert.equal(base.coveredEntries, 15);
    assert.equal(base.learnerEntries, 1);
    assert.equal(base.coveredBasis, "usage_calculated");
    approx(base.totalTokenCost, 0.02816);
    approx(base.learnerTokenCost, 0.000244);
    approx(double.totalTokenCost, base.totalTokenCost! * 4);
    approx(double.perAcceptedObjective, base.perAcceptedObjective! * 4);
    approx(double.perAcceptedTaskVersion, base.perAcceptedTaskVersion! * 4);
    assert.equal(base.complete, true);
    assert.ok(base.note.includes("usage_calculated"));

    const experts = sensitivity.expertReviewShare;
    assert.deepEqual(experts.map((item) => item.expertShare), [0, 0.1, 0.25, 0.5]);
    approx(experts[0]!.expertUnitCost, 22.5);
    approx(experts[0]!.costPerAttempt, 0.0000488);
    assert.ok(experts[1]!.costPerAttempt! > experts[0]!.costPerAttempt!);
    assert.ok(experts[3]!.costPerAttempt! > experts[2]!.costPerAttempt!);
    approx(experts[3]!.costPerAttempt, 0.0000488 + 11.25);
    approx(experts[3]!.costPerCompletedTask, (0.000244 + 56.25) / 4);
    assert.equal(experts[3]!.complete, true);

    const sharedReuse = sensitivity.reuseScale.sharedObjectives;
    const shared = result.accepted.sharedObjectives[0]!;
    const sharedTotal = shared.total.combined.byCurrency.USD!.knownAmount;
    const byCount = new Map(sharedReuse.map((item) => [item.professionCount, item]));
    approx(byCount.get(1)!.allocatedSharePerProfession, sharedTotal);
    approx(byCount.get(2)!.allocatedSharePerProfession, sharedTotal / 2);
    approx(byCount.get(4)!.allocatedSharePerProfession, sharedTotal / 4);
    assert.ok(byCount.get(1)!.allocatedSharePerProfession! > byCount.get(2)!.allocatedSharePerProfession!);
    assert.equal(byCount.get(4)!.complete, true);
  });
});

describe("DS-09.8 · настоящий fixture-цикл DS-09.4 и пропуск по лимиту", () => {
  it("fixture-цикл DS-09.4 в памяти сверяется с журналом, включая сбой, повтор, v2, откат и отсутствие изменений", async () => {
    const scenario = await runDs094FixtureScenario();
    const { result, reconciliation } = scenario;
    assert.equal(reconciliation.fixedNow, "2026-12-29T10:00:00.000Z");
    assert.equal(reconciliation.tariffVersion, "tariff-fixture-1");
    assert.equal(reconciliation.cycles.length, 2);
    assert.deepEqual(
      reconciliation.cycles.map((item) => item.cycleLabel),
      ["cycle-1", "cycle-2"],
    );
    assert.ok(reconciliation.cycles.every((item) => item.matchesEngineJournal));
    const first = reconciliation.cycles[0]!;
    assert.equal(first.engineCostReport.unknownAttempts, 1);
    assert.equal(first.engineCostReport.failedAttempts, 1);
    assert.equal(first.engineCostReport.retries, 1);
    assert.ok(first.engineCostReport.known > 0);
    assert.ok(first.economics.byBasis.usage_calculated);
    assert.equal(first.economics.unknownAttempts, 1);
    assert.equal(reconciliation.acceptedVersionReconciliation.matches, true);
    assert.equal(reconciliation.acceptedVersionReconciliation.engineAcceptedVersion.version, 2);
    assert.equal(reconciliation.noChangeRerun.status, "skipped");
    assert.equal(reconciliation.noChangeRerun.skipped, "DUPLICATE_CONTENT");
    assert.equal(reconciliation.noChangeRerun.transportCallsDelta, 0);
    assert.equal(reconciliation.noChangeRerun.usageRowsDelta, 0);
    assert.equal(reconciliation.noChangeRerun.economicsCostZero, true);
    assert.ok(reconciliation.transportCalls > 0);

    assert.equal(result.journal.stats.usageRowsRead, 9);
    assert.equal(result.journal.stats.usageUnknown, 1);
    assert.ok(result.journal.gaps.some((gap) => gap.code === "UNKNOWN_COST"));
    assert.equal(result.totals.model.complete, false);
    assert.equal(result.totals.model.totalAmount, null);
    // Принятая версия неполна из-за неизвестного сбоя, но известная часть и причина видны.
    assert.equal(result.unitCosts.acceptedObjective!.unit?.combined, null);
    assert.equal(result.unitCosts.acceptedObjective!.reason, "INCOMPLETE_DATA");
    assert.equal(result.unitCosts.acceptedObjective!.numerator.model.unknownCount, 1);
    assert.ok(result.unitCosts.acceptedObjective!.numerator.model.knownAmount! > 0);
    // Повторная проверка v2 после ручной редактуры — известная величина.
    assert.equal(result.unitCosts.recheck!.denominator, 1);
    assert.equal(result.unitCosts.recheck!.unit?.complete, true);
    assert.ok(result.unitCosts.recheck!.unit!.combined! > 0);
    assert.equal(result.unitCosts.manualRevision!.denominator, 1);
    approx(result.unitCosts.manualRevision!.unit?.combined, 25);
    // Откат и публикация не дают дополнительных вызовов модели и учтены ручными минутами.
    assert.equal(result.qualityCosts.rollback.count, 1);
    assert.equal(result.qualityCosts.publication.count, 1);
    assert.equal(result.meta.syntheticOnly, true);
    assert.equal(result.meta.actualChargesProven, false);
    assert.equal(result.privacy.answerKeysIncluded, false);
    assert.equal(result.privacy.externalRequests, false);
    // Детерминированность повторного запуска сценария.
    const again = await runDs094FixtureScenario();
    assert.equal(JSON.stringify(again.reconciliation), JSON.stringify(reconciliation));
  });

  it("остановка по лимиту вызовов не создаёт лишних списаний и сверяется с журналом", async () => {
    const store = new InMemoryLearningStore({ now: NOW });
    await store.saveTariff({
      id: "tariff-limit",
      version: "test-1",
      model: "fixture",
      currency: "USD",
      cacheHitPerMillion: 0.1,
      cacheMissPerMillion: 1,
      outputPerMillion: 2,
      effectiveFrom: "2026-01-01T00:00:00.000Z",
      effectiveTo: null,
      confirmed: true,
      source: "synthetic-test-rate",
      createdBy: "fixture",
      createdAt: NOW().toISOString(),
    });
    const bootstrap = new LearningEngine({
      store,
      transport: new FixtureLearningTransport([]),
      authority,
      tracked: snapshot,
      now: NOW,
    });
    const settings = await bootstrap.updateSettings({
      patch: {
        currency: "USD",
        tariffVersion: "test-1",
        limitRunAmount: 10,
        limitDayAmount: 10,
        limitMonthAmount: 10,
        maxCallsPerRun: 1,
      },
      actor: { email: "fixture@example.test" },
      reason: "проверка пропуска по лимиту вызовов",
    });
    assert.equal(settings.ok, true, settings.issues.join("; "));
    const input = syntheticFocusInput(snapshot);
    const transport = new FixtureLearningTransport([
      JSON.stringify(syntheticFocusDraft(input)),
      JSON.stringify(syntheticOwnSolution()),
      JSON.stringify(syntheticReviewRaw()),
    ]);
    const engine = new LearningEngine({ store, transport, authority, tracked: snapshot, now: NOW });
    const blocked = await engine.runCycle(input);
    assert.equal(blocked.status, "BLOCKED");
    assert.ok(blocked.blockingReasons.includes("BUDGET_LIMIT"));
    assert.equal(transport.calls.length, 1, "после лимита методолог не вызывается");
    const usage = await store.listUsage();
    assert.equal(usage.length, 1);
    const economicsInput: EconomicsInput = {
      schemaVersion: "ds09.8-input/1",
      label: "limit-blocked cycle",
      period: {
        id: "2026-12-29",
        from: "2026-12-29T00:00:00.000Z",
        to: "2026-12-30T00:00:00.000Z",
        timezone: "UTC",
      },
      tariffs: [
        {
          ...BASE_TARIFF,
          version: "test-1",
          model: "fixture",
          effectiveFrom: "2026-01-01T00:00:00.000Z",
        },
      ],
      usage: usage.map((record, index) => ({
        ...record,
        id: `limit-u-${index + 1}`,
        operationId: `limit-u-${index + 1}`,
        cycleId: "limit-cycle-1",
        synthetic: true,
        origin: "synthetic_test_rate",
        chargeEvidence: "synthetic_fixture",
      })),
      reviews: [],
      taskVersions: [],
    };
    const result = computeLearningEconomics(economicsInput);
    assert.equal(result.journal.byCycle.length, 1);
    const cycle = result.journal.byCycle[0]!;
    const report = buildCycleReport(usage);
    approx(cycle.model.knownAmount, report.known);
    assert.equal(cycle.model.unknownCount, report.unknownAttempts);
    assert.equal(cycle.model.complete, true);
    assert.equal(cycle.failedAttempts, 0);
    assert.equal(cycle.retries, 0);
    assert.equal(result.qualityCosts.failedAttempts.count, 0);
    assert.equal(result.unitCosts.acceptedObjective!.reason, "ZERO_ACCEPTED_OBJECTIVES");
  });
});

function buildCycleReport(usage: Array<{ costAmount: number | null; costBasis: string; status: string; attempt: number }>) {
  let known = 0;
  let unknownAttempts = 0;
  let retries = 0;
  for (const record of usage) {
    if (record.costAmount === null || record.costBasis === "unknown") unknownAttempts += 1;
    else known += record.costAmount;
    if (record.attempt > 1) retries += 1;
  }
  return { known, unknownAttempts, retries };
}

describe("DS-09.8 · приватность и отсутствие утечек", () => {
  it("результат не содержит ответов/эталонов/ключей, исходники не читают env и не ходят в сеть", async () => {
    const result = computeLearningEconomics(syntheticEconomicsInput());
    const serialized = JSON.stringify(result);
    for (const forbidden of [
      "\"answerKey\":",
      "SYNTHETIC_ANSWER",
      "DEEPSEEK_API_KEY",
      "process.env",
      "Bearer ",
      "response",
    ]) {
      assert.equal(serialized.includes(forbidden), false, `результат не должен содержать ${forbidden}`);
    }
    assert.equal(result.privacy.answerKeysIncluded, false);
    assert.equal(result.privacy.rawAnswersIncluded, false);
    assert.equal(result.privacy.secretsIncluded, false);
    assert.equal(result.privacy.personalDataIncluded, false);
    assert.equal(result.privacy.environmentRead, false);
    assert.equal(result.privacy.databaseRead, false);
    assert.equal(result.privacy.externalRequests, false);
    const files = [
      "constants.ts",
      "types.ts",
      "utils.ts",
      "normalize.ts",
      "money.ts",
      "attribution.ts",
      "rates.ts",
      "human.ts",
      "compute.ts",
      "fixtures.ts",
      "ds094-adapter.ts",
      "cli.ts",
      "index.ts",
    ];
    for (const file of files) {
      const source = await readFile(`src/methodology/v1/learning-economics/${file}`, "utf8");
      for (const forbidden of ["process.env", "DEEPSEEK_API_KEY", "apiKey", "fetch(", "PrismaClient", "child_process"]) {
        assert.equal(source.includes(forbidden), false, `${file} не должен содержать ${forbidden}`);
      }
    }
  });
});
