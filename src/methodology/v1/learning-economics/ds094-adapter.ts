import {
  LearningEngine,
} from "../learning-automation/engine.ts";
import { buildCostReport } from "../learning-automation/budget.ts";
import {
  syntheticFocusDraft,
  syntheticFocusInput,
  syntheticOwnSolution,
  syntheticReviewRaw,
} from "../learning-automation/fixtures.ts";
import {
  InMemoryLearningStore,
} from "../learning-automation/store.ts";
import { loadSourceAuthority, loadTrackedSnapshot } from "../learning-automation/tracked.ts";
import { FixtureLearningTransport } from "../learning-automation/transport.ts";
import { ECONOMICS_INPUT_SCHEMA_VERSION } from "./constants.ts";
import { computeLearningEconomics, type EconomicsResult } from "./compute.ts";
import type {
  EconomicsInput,
  EconomicsTariff,
  EconomicsUsageRecord,
  ManualEntry,
  ReviewOutcome,
  TaskVersionMeta,
} from "./types.ts";

const FIXED_NOW = () => new Date("2026-12-29T10:00:00.000Z");

const FIXTURE_TARIFF: EconomicsTariff = {
  version: "tariff-fixture-1",
  model: "fixture",
  currency: "USD",
  cacheHitPerMillion: 0.1,
  cacheMissPerMillion: 1,
  outputPerMillion: 2,
  effectiveFrom: "2026-01-01T00:00:00.000Z",
  effectiveTo: null,
  confirmed: true,
  source: "synthetic-test-rate: fixture tariff, не фактический тариф провайдера",
  syntheticTestRate: true,
  origin: "synthetic_test_rate",
};

export interface Ds094Reconciliation {
  scenario: string;
  source: string;
  fixedNow: string;
  tariffVersion: string;
  transportCalls: number;
  cycles: Array<{
    cycleLabel: string;
    engineCostReport: {
      known: number;
      unknownAttempts: number;
      failedAttempts: number;
      retries: number;
      byBasis: Record<string, number>;
      acceptedVersion: {
        taskId: string | null;
        version: number | null;
        known: number;
        unknownAttempts: number;
      };
    };
    economics: {
      modelKnown: number | null;
      unknownAttempts: number;
      failedAttempts: number;
      retries: number;
      byBasis: Record<string, { amount: number; count: number }>;
    };
    matchesEngineJournal: boolean;
  }>;
  acceptedVersionReconciliation: {
    engineAcceptedVersion: { taskId: string | null; version: number | null; known: number; unknownAttempts: number };
    economicsDirectForAcceptedVersion: { known: number; unknownAttempts: number };
    matches: boolean;
  };
  noChangeRerun: {
    status: string;
    skipped: string | null;
    transportCallsDelta: number;
    usageRowsDelta: number;
    economicsCostZero: boolean;
    measuredFrom: string;
  };
  manualEntriesNote: string;
  unitCosts: ReturnType<typeof summarizeUnitCosts>;
}

function summarizeUnit(result: EconomicsResult, id: string) {
  const entry = (result.unitCosts as Record<string, unknown>)[id] as
    | { unit: unknown; reason: string | null; denominator: number }
    | undefined;
  return {
    id,
    unit: entry?.unit ?? null,
    reason: entry?.reason ?? null,
    denominator: entry?.denominator ?? 0,
  };
}

function summarizeUnitCosts(result: EconomicsResult) {
  return {
    acceptedObjective: summarizeUnit(result, "acceptedObjective"),
    acceptedTaskVersion: summarizeUnit(result, "acceptedTaskVersion"),
    additionalVariant: summarizeUnit(result, "additionalVariant"),
    recheck: summarizeUnit(result, "recheck"),
  };
}

export async function runDs094FixtureScenario(): Promise<{
  input: EconomicsInput;
  result: EconomicsResult;
  reconciliation: Ds094Reconciliation;
}> {
  const root = process.cwd();
  const snapshot = await loadTrackedSnapshot(root);
  const authority = await loadSourceAuthority(root);
  const store = new InMemoryLearningStore({ now: FIXED_NOW });
  await store.saveTariff({
    id: "tariff-fixture-1",
    version: FIXTURE_TARIFF.version,
    model: FIXTURE_TARIFF.model,
    currency: FIXTURE_TARIFF.currency,
    cacheHitPerMillion: FIXTURE_TARIFF.cacheHitPerMillion,
    cacheMissPerMillion: FIXTURE_TARIFF.cacheMissPerMillion,
    outputPerMillion: FIXTURE_TARIFF.outputPerMillion,
    effectiveFrom: FIXTURE_TARIFF.effectiveFrom,
    effectiveTo: null,
    confirmed: true,
    source: FIXTURE_TARIFF.source ?? null,
    createdBy: "fixture",
    createdAt: FIXED_NOW().toISOString(),
  });
  const bootstrapEngine = new LearningEngine({
    store,
    transport: new FixtureLearningTransport([]),
    authority,
    tracked: snapshot,
    now: FIXED_NOW,
  });
  const settingsResult = await bootstrapEngine.updateSettings({
    patch: {
      currency: "USD",
      tariffVersion: FIXTURE_TARIFF.version,
      limitRunAmount: 100,
      limitDayAmount: 100,
      limitMonthAmount: 100,
      maxRetryAttempts: 1,
    },
    actor: { id: "fixture-admin", email: "fixture@example.test" },
    reason: "DS-09.8 fixture budget for local reconciliation",
  });
  if (!settingsResult.ok) throw new Error(settingsResult.issues.join("; "));

  // 1. Настоящий fixture-цикл DS-09.4: сбой API, повтор, генерация, ревью.
  const inputUx = syntheticFocusInput(snapshot);
  const draftUx = syntheticFocusDraft(inputUx);
  const transportUx = new FixtureLearningTransport([
    { error: { code: "API_RATE_LIMIT", status: 429 } },
    JSON.stringify(draftUx),
    JSON.stringify(syntheticOwnSolution()),
    JSON.stringify(syntheticReviewRaw({ reviewId: "REVIEW-UX-1" })),
  ]);
  const engine = new LearningEngine({
    store,
    transport: transportUx,
    authority,
    tracked: snapshot,
    now: FIXED_NOW,
  });
  const initial = await engine.runCycle(inputUx);
  if (initial.verdict !== "accept_pilot" || !initial.cycleId) {
    throw new Error(`Fixture-цикл DS-09.4 не принят: ${initial.status}/${initial.verdict}`);
  }
  const firstCycleId = initial.cycleId;
  const firstReport = await engine.costReportForCycle(firstCycleId);

  // 2. Публикация v1 в изолированную симуляцию.
  const publishV1 = await engine.simulateTestPublication({
    taskId: "PRJ-TASK-A11Y-FOCUS-01",
    version: 1,
    actor: { id: "fixture-publisher", email: "publisher@example.test" },
    reason: "DS-09.8 fixture simulation",
    allowProjectPlaceholders: true,
  });
  if (!publishV1.ok) throw new Error(`Fixture-публикация v1 не прошла: ${publishV1.blockingReasons.join(",")}`);

  // 3. Ручная редактура v2 + повторное независимое ревью.
  const edited = await engine.editDraftVersion({
    taskId: "PRJ-TASK-A11Y-FOCUS-01",
    baseVersion: 1,
    edits: {
      task: {
        conditionPublic: `${draftUx.task && (draftUx.task as any).conditionPublic} Уточни запись для разработчика.`,
      },
    },
    author: { id: "fixture-editor", email: "editor@example.test" },
    reason: "DS-09.8 fixture manual edit",
  });
  if (!edited.ok) throw new Error(edited.issues.join("; "));
  const reviewV2Transport = new FixtureLearningTransport([
    JSON.stringify(syntheticOwnSolution()),
    JSON.stringify(syntheticReviewRaw({ reviewId: "REVIEW-UX-2" })),
  ]);
  const reviewedV2 = await engine.reviewVersion({
    taskId: "PRJ-TASK-A11Y-FOCUS-01",
    taskVersion: 2,
    transport: reviewV2Transport,
  });
  if (reviewedV2.verdict !== "accept_pilot") {
    throw new Error(`Повторное ревью v2 не принято: ${reviewedV2.verdict}`);
  }
  const publishV2 = await engine.simulateTestPublication({
    taskId: "PRJ-TASK-A11Y-FOCUS-01",
    version: 2,
    actor: { id: "fixture-publisher", email: "publisher@example.test" },
    reason: "DS-09.8 fixture simulation v2",
    allowProjectPlaceholders: true,
  });
  if (!publishV2.ok) throw new Error(`Fixture-публикация v2 не прошла: ${publishV2.blockingReasons.join(",")}`);
  const rolledBack = await engine.rollbackPublication({
    taskId: "PRJ-TASK-A11Y-FOCUS-01",
    targetVersion: 1,
    actor: { id: "fixture-publisher", email: "publisher@example.test" },
    reason: "DS-09.8 fixture rollback",
  });
  if (!rolledBack.ok) throw new Error(`Fixture-откат не прошёл: ${rolledBack.blockingReasons.join(",")}`);
  const firstReportAfterV2 = await engine.costReportForCycle(firstCycleId);

  // 4. Неизменный контент: реальный повтор без вызовов и без новых записей.
  const callsBeforeNoChange = transportUx.calls.length;
  const usageBeforeNoChange = (await store.listUsage()).length;
  const inputNoChange = syntheticFocusInput(snapshot, {
    runId: "SYNTH-RUN-NOCHANGE",
    runKey: "manual:nochange",
  });
  const noChange = await engine.runCycle(inputNoChange);
  const callsAfterNoChange = transportUx.calls.length;
  const usageAfterNoChange = (await store.listUsage()).length;

  // 5. Второй контекст графического дизайна для той же цели.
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
  const engineGraphic = new LearningEngine({
    store,
    transport: transportGraphic,
    authority,
    tracked: snapshot,
    now: FIXED_NOW,
  });
  const graphicResult = await engineGraphic.runCycle(inputGraphic);
  if (graphicResult.verdict !== "accept_pilot" || !graphicResult.cycleId) {
    throw new Error(`Graphic fixture-цикл не принят: ${graphicResult.status}/${graphicResult.verdict}`);
  }
  const secondCycleId = graphicResult.cycleId;
  const secondReport = await engine.costReportForCycle(secondCycleId);

  // 6. Детерминированное преобразование журнала DS-09.4 в экономический вход.
  const rawUsage = await store.listUsage();
  const rawReviews = await store.listAllReviews();
  const rawVersions = await store.listAllTaskVersions();
  const cycleMap = new Map<string, string>();
  for (const record of rawUsage) {
    if (!cycleMap.has(record.cycleId)) cycleMap.set(record.cycleId, `cycle-${cycleMap.size + 1}`);
  }
  const usageIdMap = new Map<string, string>();
  rawUsage.forEach((record, index) => usageIdMap.set(record.id, `u-${index + 1}`));

  const versionByKey = new Map<string, (typeof rawVersions)[number]>();
  for (const version of rawVersions) versionByKey.set(`${version.taskId}@${version.version}`, version);
  const versionMeta: TaskVersionMeta[] = rawVersions.map((version) => {
    const sameTask = rawVersions
      .filter((item) => item.taskId === version.taskId)
      .sort((a, b) => a.version - b.version);
    const variantKeyOf = (item: (typeof rawVersions)[number]) =>
      `${item.taskId}::${item.contextId}`;
    const variantKeys = [...new Set(sameTask.map(variantKeyOf))].sort();
    const role = variantKeys.indexOf(variantKeyOf(version)) === 0 ? "base" : "additional";
    return {
      taskId: version.taskId,
      taskVersion: version.version,
      objectiveId: version.objectiveId,
      objectiveVersion: 1,
      cycleId: cycleMap.get(version.cycleId) ?? version.cycleId,
      professionId: version.professionId,
      contextId: version.contextId,
      variantRole: role,
      changeType:
        role === "additional" || version.version > 1 || version.authorType === "manual"
          ? "update"
          : "initial_fill",
    };
  });
  const versionMetaByKey = new Map(versionMeta.map((meta) => [`${meta.taskId}@${meta.taskVersion}`, meta]));
  const reviewKindByVersionKey = new Map<string, ReviewOutcome["reviewKind"]>();
  for (const version of rawVersions) {
    reviewKindByVersionKey.set(
      `${version.taskId}@${version.version}`,
      version.authorType === "manual" ? "manual_edit_recheck" : "initial",
    );
  }
  const usage: EconomicsUsageRecord[] = rawUsage.map((record) => {
    const meta =
      record.taskId !== null && record.taskVersion !== null
        ? versionMetaByKey.get(`${record.taskId}@${record.taskVersion}`)
        : null;
    const versionRecord =
      record.taskId !== null && record.taskVersion !== null
        ? versionByKey.get(`${record.taskId}@${record.taskVersion}`)
        : null;
    const reviewKind =
      record.taskId !== null && record.taskVersion !== null && record.step.startsWith("methodologist")
        ? reviewKindByVersionKey.get(`${record.taskId}@${record.taskVersion}`)
        : undefined;
    return {
      ...record,
      id: usageIdMap.get(record.id) ?? record.id,
      operationId: usageIdMap.get(record.id) ?? record.id,
      cycleId: cycleMap.get(record.cycleId) ?? record.cycleId,
      objectiveId: record.objectiveId ?? versionRecord?.objectiveId ?? meta?.objectiveId ?? null,
      objectiveVersion: 1,
      professionId: versionRecord?.professionId ?? null,
      professionIds: versionRecord?.professionId ? [versionRecord.professionId] : [],
      contextId: versionRecord?.contextId ?? null,
      variantRole: meta?.variantRole ?? "unknown",
      changeType: meta?.changeType ?? (record.taskVersion && record.taskVersion > 1 ? "update" : "initial_fill"),
      reviewKind,
      synthetic: true,
      origin: "synthetic_test_rate",
      chargeEvidence: "synthetic_fixture",
    };
  });
  const reviews: ReviewOutcome[] = rawReviews.map((review) => {
    const versionRecord = versionByKey.get(`${review.taskId}@${review.taskVersion}`);
    return {
      reviewId: review.reviewId,
      taskId: review.taskId,
      taskVersion: review.taskVersion,
      objectiveId: versionRecord?.objectiveId ?? null,
      objectiveVersion: 1,
      cycleId: cycleMap.get(review.cycleId) ?? review.cycleId,
      professionId: versionRecord?.professionId ?? null,
      contextId: versionRecord?.contextId ?? null,
      verdict: review.verdict as ReviewOutcome["verdict"],
      reviewKind:
        versionRecord?.authorType === "manual" ? "manual_edit_recheck" : "initial",
      reviewedAt: review.createdAt,
      independent: review.independent,
      synthetic: true,
    };
  });
  const firstCycleLabel = cycleMap.get(firstCycleId) ?? "cycle-1";
  const manualEntries: ManualEntry[] = [
    {
      id: "m-ds094-manual-edit-v2",
      kind: "manual_revision",
      minutes: 25,
      hourlyRate: 60,
      currency: "USD",
      rateVersion: "synthetic-hourly-rate-1",
      occurredAt: "2026-12-29T10:05:00.000Z",
      cycleId: firstCycleLabel,
      objectiveId: "PRJ-OBJ-A11Y-FOCUS-01",
      taskId: "PRJ-TASK-A11Y-FOCUS-01",
      taskVersion: 2,
      professionId: "it.uxui",
      contextId: "PRJ-CTX-UXUI-FORM",
      variantRole: "base",
      changeType: "update",
      synthetic: true,
      origin: "synthetic_test_rate",
      note: "Ручная редактура черновика: минуты сценарные, ставка тестовая",
    },
    {
      id: "m-ds094-publication",
      kind: "publication",
      minutes: 5,
      hourlyRate: 60,
      currency: "USD",
      rateVersion: "synthetic-hourly-rate-1",
      occurredAt: "2026-12-29T10:06:00.000Z",
      cycleId: firstCycleLabel,
      objectiveId: "PRJ-OBJ-A11Y-FOCUS-01",
      taskId: "PRJ-TASK-A11Y-FOCUS-01",
      taskVersion: 2,
      professionId: "it.uxui",
      contextId: "PRJ-CTX-UXUI-FORM",
      variantRole: "base",
      changeType: "update",
      synthetic: true,
      origin: "synthetic_test_rate",
      note: "Симуляция тестовой публикации: минуты сценарные, ставка тестовая",
    },
    {
      id: "m-ds094-rollback",
      kind: "rollback",
      minutes: 10,
      hourlyRate: 60,
      currency: "USD",
      rateVersion: "synthetic-hourly-rate-1",
      occurredAt: "2026-12-29T10:07:00.000Z",
      cycleId: firstCycleLabel,
      objectiveId: "PRJ-OBJ-A11Y-FOCUS-01",
      taskId: "PRJ-TASK-A11Y-FOCUS-01",
      taskVersion: 2,
      professionId: "it.uxui",
      contextId: "PRJ-CTX-UXUI-FORM",
      variantRole: "base",
      changeType: "update",
      synthetic: true,
      origin: "synthetic_test_rate",
      note: "Симуляция отката: минуты сценарные, ставка тестовая",
    },
  ];

  const economicsInput: EconomicsInput = {
    schemaVersion: ECONOMICS_INPUT_SCHEMA_VERSION,
    label: "DS-09.4 real fixture cycle in memory (synthetic test rates)",
    period: {
      id: "2026-12-29",
      from: "2026-12-29T00:00:00.000Z",
      to: "2026-12-30T00:00:00.000Z",
      timezone: "UTC",
    },
    tariffs: [FIXTURE_TARIFF],
    usage,
    reviews,
    taskVersions: versionMeta,
    manualEntries,
    updateScenarios: [
      {
        id: "uxui-ds094-no-change",
        professionId: "it.uxui",
        mode: "no_change",
        changedObjectives: 0,
        changedTaskVariants: 0,
        sharedObjectives: [],
        professionSpecificOperations: {
          generator: 0,
          generatorRevision: 0,
          methodologistOwn: 0,
          methodologistCompare: 0,
          recheckOwn: 0,
          recheckCompare: 0,
        },
        manualMinutes: { review: 0, revision: 0, correction: 0 },
        origin: "scenario_assumption",
        note: "Подтверждено реальным повтором DS-09.4: 0 вызовов транспорта",
      },
    ],
  };

  const result = computeLearningEconomics(economicsInput);

  const cycleLabels = [...cycleMap.entries()].sort((a, b) => a[1].localeCompare(b[1]));
  const cycles = cycleLabels.map(([rawCycleId, label]) => {
    const report = rawCycleId === firstCycleId ? firstReportAfterV2 : secondReport;
    const economicsCycle = result.journal.byCycle.find((item) => item.cycleId === label);
    const economicsModelKnown = economicsCycle?.model.knownAmount ?? null;
    const economicsUnknown = economicsCycle?.model.unknownCount ?? 0;
    const economicsFailed = economicsCycle?.failedAttempts ?? 0;
    const economicsRetries = economicsCycle?.retries ?? 0;
    const economicsByBasis = economicsCycle?.byBasis ?? {};
    const economicsBasisAmounts = Object.fromEntries(
      Object.entries(economicsByBasis)
        .filter(([basis]) => basis !== "unknown")
        .map(([basis, row]) => [basis, row.amount]),
    );
    const engineBasisAmounts = Object.fromEntries(
      Object.entries(report.cycleTotal.byBasis).sort(([a], [b]) => a.localeCompare(b)),
    );
    const basisKeys = Object.keys(economicsBasisAmounts).sort();
    const engineBasisKeys = Object.keys(engineBasisAmounts).sort();
    const byBasisMatches =
      basisKeys.length === engineBasisKeys.length &&
      basisKeys.every(
        (basis, index) =>
          basis === engineBasisKeys[index] &&
          Math.abs(
            (economicsBasisAmounts[basis] ?? 0) - (engineBasisAmounts[basis] ?? 0),
          ) <= 1e-9,
      );
    const matches =
      economicsModelKnown !== null &&
      Math.abs(economicsModelKnown - report.cycleTotal.known) <= 1e-9 &&
      economicsUnknown === report.cycleTotal.unknownAttempts &&
      economicsFailed === report.cycleTotal.failedAttempts &&
      economicsRetries === report.cycleTotal.retries &&
      byBasisMatches;
    return {
      cycleLabel: label,
      engineCostReport: {
        known: report.cycleTotal.known,
        unknownAttempts: report.cycleTotal.unknownAttempts,
        failedAttempts: report.cycleTotal.failedAttempts,
        retries: report.cycleTotal.retries,
        byBasis: report.cycleTotal.byBasis,
        acceptedVersion: {
          taskId: report.acceptedVersion.taskId,
          version: report.acceptedVersion.version,
          known: report.acceptedVersion.known,
          unknownAttempts: report.acceptedVersion.unknownAttempts,
        },
      },
      economics: {
        modelKnown: economicsModelKnown,
        unknownAttempts: economicsUnknown,
        failedAttempts: economicsFailed,
        retries: economicsRetries,
        byBasis: economicsByBasis,
      },
      matchesEngineJournal: matches,
    };
  });
  const firstCycleReport = cycles.find((item) => item.cycleLabel === firstCycleLabel);
  const acceptedUsageRows = rawUsage.filter(
    (record) =>
      record.cycleId === firstCycleId &&
      record.taskId === firstReportAfterV2.acceptedVersion.taskId &&
      record.taskVersion === firstReportAfterV2.acceptedVersion.version,
  );
  const acceptedKnown = acceptedUsageRows
    .filter((record) => record.costAmount !== null && record.costBasis !== "unknown")
    .reduce((sum, record) => sum + (record.costAmount ?? 0), 0);
  const acceptedUnknown = acceptedUsageRows.filter(
    (record) => record.costAmount === null || record.costBasis === "unknown",
  ).length;
  const acceptedVersionMatches =
    Math.abs(acceptedKnown - firstReportAfterV2.acceptedVersion.known) <= 1e-9 &&
    acceptedUnknown === firstReportAfterV2.acceptedVersion.unknownAttempts;
  const noChangeEconomics = result.journal.byCycle.find((item) => item.cycleId === "cycle-nochange");

  const reconciliation: Ds094Reconciliation = {
    scenario:
      "Реальный fixture-цикл DS-09.4 в памяти: сбой API + повтор, генерация, независимое ревью, публикация v1, ручная редактура v2, повторное ревью, публикация v2, откат к v1, повтор без изменений, общая цель для it.uxui и it.graphic",
    source: "LearningEngine + InMemoryLearningStore + FixtureLearningTransport (локально, без сети)",
    fixedNow: FIXED_NOW().toISOString(),
    tariffVersion: FIXTURE_TARIFF.version,
    transportCalls: transportUx.calls.length + transportGraphic.calls.length + reviewV2Transport.calls.length,
    cycles,
    acceptedVersionReconciliation: {
      engineAcceptedVersion: {
        taskId: firstReportAfterV2.acceptedVersion.taskId,
        version: firstReportAfterV2.acceptedVersion.version,
        known: firstReportAfterV2.acceptedVersion.known,
        unknownAttempts: firstReportAfterV2.acceptedVersion.unknownAttempts,
      },
      economicsDirectForAcceptedVersion: {
        known: acceptedKnown,
        unknownAttempts: acceptedUnknown,
      },
      matches: acceptedVersionMatches,
    },
    noChangeRerun: {
      status: noChange.status,
      skipped: noChange.skipped,
      transportCallsDelta: callsAfterNoChange - callsBeforeNoChange,
      usageRowsDelta: usageAfterNoChange - usageBeforeNoChange,
      economicsCostZero: noChangeEconomics === undefined,
      measuredFrom: "LearningEngine.runCycle on unchanged contentHash",
    },
    manualEntriesNote:
      "Минуты ручной редактуры/публикации/отката и ставка 60 USD/ч — сценарные тестовые значения; они не входят в сверку usage-журнала DS-09.4",
    unitCosts: summarizeUnitCosts(result),
  };
  void firstCycleReport;

  return { input: economicsInput, result, reconciliation };
}
