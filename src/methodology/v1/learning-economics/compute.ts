import { stableHash } from "../learning-automation/store.ts";
import {
  COST_BASES,
  COST_BASIS_FIDELITY,
  ECONOMICS_POLICY_VERSION,
  ECONOMICS_RESULT_SCHEMA_VERSION,
  FORMULA_DEFINITIONS,
  LIMITATIONS,
  OBJECTIVE_POOL_ALLOCATION_RULE,
  SHARED_ALLOCATION_RULE,
  type CostBasis,
  type CostOrigin,
  type LifecyclePhase,
  type ManualEntryKind,
  type OperationCategory,
} from "./constants.ts";
import type {
  CostSlice,
  EconomicsInput,
  Gap,
  ManualMinutesPlan,
  MoneyTotal,
  OperationCounts,
  UnitCost,
  UnitValue,
  UpdateScenario,
} from "./types.ts";
import {
  buildAttribution,
  type AttributedManual,
  type AttributedUsage,
  type Attribution,
  type EntryAttribution,
} from "./attribution.ts";
import {
  buildComponents,
  buildLearners,
  buildManualWork,
  buildSensitivity,
  type ComponentsResult,
  type LearnerResult,
  type ManualWorkResult,
  type SensitivityResult,
} from "./human.ts";
import {
  buildMoneyTotal,
  costSliceFromEntries,
  makeUnitCost,
  unitValues,
  type MoneyItem,
} from "./money.ts";
import {
  normalizeEconomicsJournal,
  type NormalizedJournal,
  type NormalizedManualEntry,
  type NormalizedUsageEntry,
} from "./normalize.ts";
import { computeManualRate, computeOperationRates, type OperationRate, type OperationRates } from "./rates.ts";
import { roundNumber, uniqSorted } from "./utils.ts";

function sliceWhere(
  attribution: Attribution,
  predUsage: (entry: NormalizedUsageEntry, attr: EntryAttribution) => boolean,
  predManual: (entry: NormalizedManualEntry, attr: EntryAttribution) => boolean,
): CostSlice {
  const usage = attribution.usage.filter(({ entry, attr }) => predUsage(entry, attr)).map(({ entry }) => entry);
  const manual = attribution.manual.filter(({ entry, attr }) => predManual(entry, attr)).map(({ entry }) => entry);
  return costSliceFromEntries(usage, manual);
}

function entriesWhere(
  attribution: Attribution,
  predUsage: (entry: NormalizedUsageEntry, attr: EntryAttribution) => boolean,
  predManual: (entry: NormalizedManualEntry, attr: EntryAttribution) => boolean,
): { usage: NormalizedUsageEntry[]; manual: NormalizedManualEntry[] } {
  return {
    usage: attribution.usage.filter(({ entry, attr }) => predUsage(entry, attr)).map(({ entry }) => entry),
    manual: attribution.manual.filter(({ entry, attr }) => predManual(entry, attr)).map(({ entry }) => entry),
  };
}

function scaleEntriesForShare(
  usage: NormalizedUsageEntry[],
  manual: NormalizedManualEntry[],
  factor: number,
): { usage: NormalizedUsageEntry[]; manual: NormalizedManualEntry[] } {
  const scaledUsage = usage.map((entry) => ({
    ...entry,
    amount: entry.known && entry.amount !== null ? roundNumber(entry.amount * factor) : null,
  }));
  const scaledManual = manual.map((entry) => ({
    ...entry,
    amount: entry.known && entry.amount !== null ? roundNumber(entry.amount * factor) : null,
  }));
  return { usage: scaledUsage, manual: scaledManual };
}

function addGap(
  gaps: Gap[],
  code: string,
  message: string,
  options: {
    recordId?: string | null;
    operationId?: string | null;
    field?: string | null;
    severity?: "error" | "warning";
  } = {},
): void {
  gaps.push({
    code,
    message,
    recordId: options.recordId ?? null,
    operationId: options.operationId ?? null,
    field: options.field ?? null,
    severity: options.severity ?? "error",
  });
}

function canonicalInputForHash(input: EconomicsInput): unknown {
  const sortItems = <T>(items: T[] | undefined): T[] =>
    [...(items ?? [])].sort((a, b) => stableHash(a).localeCompare(stableHash(b)));
  return {
    ...input,
    tariffs: sortItems(input.tariffs),
    usage: sortItems(input.usage),
    reviews: sortItems(input.reviews),
    taskVersions: sortItems(input.taskVersions),
    manualEntries: sortItems(input.manualEntries),
    componentInvestments: sortItems(input.componentInvestments),
    learnerActivities: sortItems(input.learnerActivities),
    compositeCases: sortItems(input.compositeCases),
    updateScenarios: sortItems(input.updateScenarios),
    acceptedObjectives: sortItems(input.acceptedObjectives),
    notes: [...(input.notes ?? [])].sort(),
  };
}

function sumMoneyByCurrency(
  money: MoneyTotal,
  factor = 1,
): Record<string, { knownAmount: number; unknownCount: number; complete: boolean; totalAmount: number | null; currency: string }> {
  const result: Record<string, { knownAmount: number; unknownCount: number; complete: boolean; totalAmount: number | null; currency: string }> = {};
  for (const [currency, row] of Object.entries(money.byCurrency)) {
    result[currency] = {
      currency,
      knownAmount: roundNumber(row.knownAmount * factor),
      unknownCount: row.unknownCount,
      complete: row.complete,
      totalAmount: row.complete ? roundNumber(row.knownAmount * factor) : null,
    };
  }
  return result;
}

interface OperationScenarioPart {
  items: MoneyItem[];
  money: MoneyTotal;
  gapCodes: string[];
}

function rateAverageForCurrency(rate: OperationRate, currency: string): number | null {
  return rate.byCurrency[currency]?.average ?? null;
}

function buildScenarioPart(params: {
  operations: OperationCounts;
  minutes: ManualMinutesPlan;
  rates: OperationRates;
  manual: NormalizedManualEntry[];
  prefix: string;
  gaps: Gap[];
}): OperationScenarioPart {
  const items: MoneyItem[] = [];
  const gapCodes: string[] = [];
  const opEntries: Array<[keyof OperationCounts, OperationRate, string]> = [
    ["generator", params.rates.generator, "generator"],
    ["generatorRevision", params.rates.generatorRevision, "generatorRevision"],
    ["methodologistOwn", params.rates.methodologistOwn, "methodologistOwn"],
    ["methodologistCompare", params.rates.methodologistCompare, "methodologistCompare"],
    ["recheckOwn", params.rates.recheckOwn, "recheckOwn"],
    ["recheckCompare", params.rates.recheckCompare, "recheckCompare"],
  ];
  for (const [field, rate, label] of opEntries) {
    const count = params.operations[field];
    if (!count || count <= 0) continue;
    const currencies = Object.keys(rate.byCurrency).sort();
    if (currencies.length === 0 || !rate.complete) {
      const code = `${params.prefix}_NO_RATE:${label}`;
      gapCodes.push(code);
      items.push({
        currency: rate.currency,
        known: false,
        amount: null,
        basis: "scenario_unit_rate",
        gapCode: code,
      });
      addGap(params.gaps, "SCENARIO_RATE_MISSING", `В сценарии обновления нет удельной ставки ${label}`, {
        field: `updateScenario.${label}`,
        severity: "error",
      });
      continue;
    }
    for (const currency of currencies) {
      const average = rateAverageForCurrency(rate, currency);
      if (average === null) {
        const code = `${params.prefix}_NO_RATE:${label}:${currency}`;
        gapCodes.push(code);
        items.push({
          currency,
          known: false,
          amount: null,
          basis: "scenario_unit_rate",
          gapCode: code,
        });
        continue;
      }
      items.push({
        currency,
        known: true,
        amount: roundNumber(average * count),
        basis: "scenario_unit_rate",
      });
    }
  }
  const manualKinds: Array<[keyof ManualMinutesPlan, ManualEntryKind, string]> = [
    ["review", "manual_review", "manual_review"],
    ["revision", "manual_revision", "manual_revision"],
    ["correction", "manual_correction", "manual_correction"],
  ];
  for (const [field, kind, label] of manualKinds) {
    const minutes = params.minutes[field];
    if (!minutes || minutes <= 0) continue;
    let rate = computeManualRate(params.manual, kind);
    if (Object.keys(rate.byCurrency).length === 0) {
      rate = computeManualRate(params.manual, "any");
    }
    const currencies = Object.keys(rate.byCurrency).sort();
    if (currencies.length === 0 || !rate.complete) {
      const code = `${params.prefix}_NO_MANUAL_RATE:${label}`;
      gapCodes.push(code);
      items.push({
        currency: rate.currency,
        known: false,
        amount: null,
        basis: "manual_time",
        gapCode: code,
      });
      addGap(params.gaps, "SCENARIO_MANUAL_RATE_MISSING", `В сценарии обновления нет ставки ручной работы ${label}`, {
        field: `updateScenario.manual.${label}`,
        severity: "error",
      });
      continue;
    }
    for (const currency of currencies) {
      const hourlyRate = rate.byCurrency[currency]?.hourlyRate ?? null;
      if (hourlyRate === null) {
        const code = `${params.prefix}_NO_MANUAL_RATE:${label}:${currency}`;
        gapCodes.push(code);
        items.push({
          currency,
          known: false,
          amount: null,
          basis: "manual_time",
          gapCode: code,
        });
        continue;
      }
      items.push({
        currency,
        known: true,
        amount: roundNumber((minutes / 60) * hourlyRate),
        basis: "manual_time",
      });
    }
  }
  return { items, money: buildMoneyTotal(items), gapCodes };
}

function allocateItems(items: MoneyItem[], factor: number): MoneyItem[] {
  return items.map((item) =>
    item.known && item.amount !== null
      ? { ...item, amount: roundNumber(item.amount * factor) }
      : { ...item },
  );
}

export function computeLearningEconomics(rawInput: EconomicsInput): ReturnType<typeof buildResultInternal> {
  return buildResultInternal(rawInput);
}

function buildResultInternal(input: EconomicsInput) {
  const journal: NormalizedJournal = normalizeEconomicsJournal(input);
  const gaps = journal.gaps;
  const attribution = buildAttribution(input, journal);
  const operationRates = computeOperationRates(journal.usage);
  const manualWork: ManualWorkResult = buildManualWork(journal, attribution);
  const components: ComponentsResult = buildComponents(input, gaps);
  const learners: LearnerResult = buildLearners(input, journal, gaps);

  const usageEntries = journal.usage;
  const manualEntries = journal.manual;
  const total = costSliceFromEntries(usageEntries, manualEntries);

  // Разрез по фазам/категориям/шагам/циклам.
  const phases = new Set<LifecyclePhase>([
    "initial_fill",
    "update",
    "recheck",
    "publication",
    "rollback",
    "learning",
    "component",
    "unlinked",
  ]);
  const byPhase: Record<string, CostSlice> = {};
  for (const phase of phases) {
    const slice = sliceWhere(
      attribution,
      (_entry, attr) => attr.phase === phase,
      (_entry, attr) => attr.phase === phase,
    );
    if (!slice.combined.empty) byPhase[phase] = slice;
  }
  const categories = new Set<OperationCategory>();
  for (const { entry } of attribution.usage) categories.add(entry.category);
  for (const { entry } of attribution.manual) categories.add(entry.category);
  const byCategory: Record<string, CostSlice> = {};
  for (const category of [...categories].sort()) {
    byCategory[category] = sliceWhere(
      attribution,
      (entry) => entry.category === category,
      (entry) => entry.category === category,
    );
  }
  const steps = uniqSorted(attribution.usage.map(({ entry }) => entry.step));
  const byStep: Record<string, CostSlice> = {};
  for (const step of steps) {
    byStep[step] = sliceWhere(
      attribution,
      (entry) => entry.step === step,
      () => false,
    );
  }
  const manualByKind: Record<string, CostSlice> = {};
  for (const kind of [...new Set(attribution.manual.map(({ entry }) => entry.kind))].sort()) {
    manualByKind[kind] = sliceWhere(
      attribution,
      () => false,
      (entry) => entry.kind === kind,
    );
  }
  const cycleIds = uniqSorted([
    ...attribution.usage.map(({ entry }) => entry.cycleId),
    ...attribution.manual.map(({ attr }) => attr.cycleId),
  ]);
  const byCycle = cycleIds.map((cycleId) => {
    const usageForCycle = attribution.usage.filter(({ entry }) => entry.cycleId === cycleId).map(({ entry }) => entry);
    const manualForCycle = attribution.manual.filter(({ attr }) => attr.cycleId === cycleId).map(({ entry }) => entry);
    const slice = costSliceFromEntries(usageForCycle, manualForCycle);
    const byBasis: Record<string, { amount: number; count: number }> = {};
    for (const entry of usageForCycle) {
      const row = byBasis[entry.basis] ?? { amount: 0, count: 0 };
      if (entry.known && entry.amount !== null) row.amount = roundNumber(row.amount + entry.amount);
      row.count += 1;
      byBasis[entry.basis] = row;
    }
    return {
      cycleId,
      usageAttempts: usageForCycle.length,
      manualEntries: manualForCycle.length,
      failedAttempts: usageForCycle.filter((entry) => entry.status === "failed").length,
      retries: usageForCycle.filter((entry) => entry.attempt > 1).length,
      unknownUsageCount: usageForCycle.filter((entry) => !entry.known).length,
      byBasis,
      total: slice,
      model: slice.model,
      reconciliation: {
        known: slice.model.currency ? slice.model.byCurrency[slice.model.currency]?.knownAmount ?? 0 : null,
        knownAmount: slice.model.knownAmount,
        unknownAttempts: slice.model.unknownCount,
        failedAttempts: usageForCycle.filter((entry) => entry.status === "failed").length,
        retries: usageForCycle.filter((entry) => entry.attempt > 1).length,
      },
    };
  });

  const totalTokens = attribution.usage.reduce(
    (acc, { entry }) => {
      if (!entry.tokens) return acc;
      acc.cacheHit += entry.tokens.cacheHit;
      acc.cacheMiss += entry.tokens.cacheMiss;
      acc.output += entry.tokens.output;
      acc.records += 1;
      return acc;
    },
    { cacheHit: 0, cacheMiss: 0, output: 0, records: 0 },
  );

  // Качество/отказы/ручные работы.
  const failedSlice = sliceWhere(
    attribution,
    (entry) => entry.status === "failed",
    () => false,
  );
  const retriesSlice = sliceWhere(
    attribution,
    (entry) => entry.attempt > 1,
    () => false,
  );
  const deviationsSlice = sliceWhere(
    attribution,
    (_entry, attr) => attr.versionKey !== null && attribution.deviationVersionKeys.has(attr.versionKey),
    (_entry, attr) => attr.versionKey !== null && attribution.deviationVersionKeys.has(attr.versionKey),
  );
  const rollbackSlice = sliceWhere(
    attribution,
    (entry, attr) => entry.category === "rollback" || attr.phase === "rollback",
    (entry, attr) => entry.kind === "rollback" || attr.phase === "rollback",
  );
  const publicationSlice = sliceWhere(
    attribution,
    (entry, attr) => entry.category === "publication" || attr.phase === "publication",
    (entry, attr) => entry.kind === "publication" || attr.phase === "publication",
  );
  const manualCorrectionSlice = sliceWhere(
    attribution,
    () => false,
    (entry) => entry.kind === "manual_correction",
  );
  const manualRevisionSliceQuality = sliceWhere(
    attribution,
    () => false,
    (entry) => entry.kind === "manual_revision",
  );
  const manualReviewSliceQuality = sliceWhere(
    attribution,
    () => false,
    (entry) => entry.kind === "manual_review",
  );
  const localCheckSlice = sliceWhere(
    attribution,
    () => false,
    (entry) => entry.kind === "local_check",
  );
  const expertReviewSlice = sliceWhere(
    attribution,
    () => false,
    (entry) => entry.kind === "expert_review",
  );

  const qualityCosts = {
    failedAttempts: {
      count: attribution.usage.filter(({ entry }) => entry.status === "failed").length,
      total: failedSlice,
      overlapsWith: ["retries", "acceptedObjective", "acceptedTask", "acceptedTaskVersion"],
      note: "Неудачные попытки входят в стоимость цикла; неизвестная стоимость не заменяется нулём",
    },
    retries: {
      count: attribution.usage.filter(({ entry }) => entry.attempt > 1).length,
      total: retriesSlice,
      overlapsWith: ["failedAttempts", "acceptedObjective", "acceptedTask", "acceptedTaskVersion"],
      note: "Повторные запросы учитываются отдельно; повтор с attempt>1 не является дублем одной операции",
    },
    deviations: {
      count: attribution.versions.size > 0
        ? [...attribution.versions.values()].filter((version) => attribution.deviationVersionKeys.has(version.key)).length
        : 0,
      versionKeys: [...attribution.deviationVersionKeys].sort(),
      total: deviationsSlice,
      overlapsWith: ["acceptedObjective", "acceptedTask", "acceptedTaskVersion", "manifest"],
      note: "Отклонения и возвраты на доработку включают модель и ручную работу по версиям с вердиктом revise/reject/send_to_human",
    },
    manualCorrections: {
      count: attribution.manual.filter(({ entry }) => entry.kind === "manual_correction").length,
      total: manualCorrectionSlice,
      overlapsWith: ["acceptedObjective", "acceptedTask", "acceptedTaskVersion", "manualWork"],
      note: "Ручные исправления — отдельно от ручной проверки и доработки по ревью",
    },
    manualRevision: {
      count: attribution.manual.filter(({ entry }) => entry.kind === "manual_revision").length,
      total: manualRevisionSliceQuality,
      overlapsWith: ["acceptedObjective", "acceptedTask", "acceptedTaskVersion", "manualWork", "deviations"],
      note: "Ручная доработка по замечаниям ревью",
    },
    manualReview: {
      count: attribution.manual.filter(({ entry }) => entry.kind === "manual_review").length,
      total: manualReviewSliceQuality,
      overlapsWith: ["acceptedObjective", "acceptedTask", "acceptedTaskVersion", "manualWork"],
      note: "Ручная проверка методологом/человеком",
    },
    localChecks: {
      count: attribution.manual.filter(({ entry }) => entry.kind === "local_check").length,
      total: localCheckSlice,
      overlapsWith: ["acceptedObjective", "acceptedTask", "acceptedTaskVersion", "manualWork"],
      note: "Локальная проверка не является обращением к провайдеру",
    },
    expertReviews: {
      count: attribution.manual.filter(({ entry }) => entry.kind === "expert_review").length,
      total: expertReviewSlice,
      overlapsWith: ["acceptedObjective", "acceptedTask", "acceptedTaskVersion", "manualWork"],
      note: "Экспертная проверка отделена от локальной и от вызова модели",
    },
    rollback: {
      count:
        attribution.usage.filter(({ entry, attr }) => entry.category === "rollback" || attr.phase === "rollback").length +
        attribution.manual.filter(({ entry, attr }) => entry.kind === "rollback" || attr.phase === "rollback").length,
      total: rollbackSlice,
      overlapsWith: ["retries", "acceptedObjective", "acceptedTask", "acceptedTaskVersion"],
      note: "Откат публикации: модель (если была) и ручная работа по откату",
    },
    publication: {
      count:
        attribution.usage.filter(({ entry, attr }) => entry.category === "publication" || attr.phase === "publication").length +
        attribution.manual.filter(({ entry, attr }) => entry.kind === "publication" || attr.phase === "publication").length,
      total: publicationSlice,
      overlapsWith: ["acceptedObjective", "acceptedTask", "acceptedTaskVersion"],
      note: "Публикация в тестовый каталог/симуляцию",
    },
  };

  // Общие цели нескольких профессий.
  const objectiveProfessions = new Map<string, Set<string>>();
  const objectiveProfessionVersions = new Map<string, Set<string>>();
  for (const { entry, attr } of attribution.usage) {
    if (!attr.objectiveId) continue;
    const set = objectiveProfessions.get(attr.objectiveId) ?? new Set<string>();
    for (const professionId of attr.professionIds) set.add(professionId);
    objectiveProfessions.set(attr.objectiveId, set);
    const versions = objectiveProfessionVersions.get(attr.objectiveId) ?? new Set<string>();
    versions.add(attr.objectiveKey ?? attr.objectiveId);
    objectiveProfessionVersions.set(attr.objectiveId, versions);
  }
  for (const { entry, attr } of attribution.manual) {
    if (!attr.objectiveId) continue;
    const set = objectiveProfessions.get(attr.objectiveId) ?? new Set<string>();
    for (const professionId of attr.professionIds) set.add(professionId);
    objectiveProfessions.set(attr.objectiveId, set);
  }
  for (const version of attribution.versions.values()) {
    if (!version.objectiveId) continue;
    const set = objectiveProfessions.get(version.objectiveId) ?? new Set<string>();
    for (const professionId of version.professionIds) set.add(professionId);
    objectiveProfessions.set(version.objectiveId, set);
  }
  const objectiveEntries = (objectiveId: string): { usage: NormalizedUsageEntry[]; manual: NormalizedManualEntry[] } =>
    entriesWhere(
      attribution,
      (_entry, attr) => attr.objectiveId === objectiveId,
      (_entry, attr) => attr.objectiveId === objectiveId,
    );
  const sharedObjectives = [...objectiveProfessions.entries()]
    .filter(([, professions]) => professions.size > 1)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([objectiveId, professionsSet]) => {
      const professionIds = [...professionsSet].sort();
      const entries = objectiveEntries(objectiveId);
      const totalSlice = costSliceFromEntries(entries.usage, entries.manual);
      const shareWeight = professionIds.length > 0 ? 1 / professionIds.length : 0;
      const shares = professionIds.map((professionId) => ({
        professionId,
        share: roundNumber(shareWeight),
        allocatedByCurrency: Object.fromEntries(
          Object.entries(totalSlice.combined.byCurrency).map(([currency, row]) => [
            currency,
            {
              knownAmount: roundNumber(row.knownAmount * shareWeight),
              unknownCount: row.unknownCount,
              complete: row.complete,
              totalAmount: row.complete ? roundNumber(row.knownAmount * shareWeight) : null,
            },
          ]),
        ),
        note: "Равная доля общей цели; глобально затрата учитывается один раз",
      }));
      return {
        objectiveId,
        objectiveVersions: [...(objectiveProfessionVersions.get(objectiveId) ?? new Set<string>())].sort(),
        professionIds,
        total: totalSlice,
        allocationRule: SHARED_ALLOCATION_RULE,
        shares,
        note: "Затраты общей цели нескольких профессий учитываются в глобальной сумме один раз и распределяются равными долями для профессий",
      };
    });

  // Принятые цели, задания, версии.
  const acceptedVersionsByObjective = new Map<string, number>();
  for (const version of attribution.activeAcceptedVersions) {
    if (!version.objectiveKey) continue;
    acceptedVersionsByObjective.set(
      version.objectiveKey,
      (acceptedVersionsByObjective.get(version.objectiveKey) ?? 0) + 1,
    );
  }
  const acceptedObjectives = attribution.acceptedObjectiveKeys.map((key) => {
    const at = key.lastIndexOf("@");
    const objectiveId = at >= 0 ? key.slice(0, at) : key;
    const objectiveVersion = at >= 0 ? Number(key.slice(at + 1)) || 1 : 1;
    const versions = attribution.activeAcceptedVersions.filter((version) => version.objectiveKey === key);
    const entries = entriesWhere(
      attribution,
      (_entry, attr) => attr.objectiveKey === key,
      (_entry, attr) => attr.objectiveKey === key,
    );
    const professionIds = uniqSorted([
      ...versions.flatMap((version) => version.professionIds),
      ...entries.usage.flatMap((entry) => entry.professionIds),
      ...entries.manual.flatMap((entry) => entry.professionIds),
    ]);
    return {
      objectiveId,
      objectiveVersion,
      key,
      activeVersions: versions.map((version) => ({
        taskId: version.taskId,
        taskVersion: version.taskVersion,
        variantKey: version.variantKey,
        variantRole: version.variantRole,
        professionIds: version.professionIds,
      })),
      acceptanceCriterion: "последнее независимое ревью версии задания — accept_pilot",
      acceptedTaskVersions: versions.length,
      professionIds,
      shared: professionIds.length > 1,
      total: costSliceFromEntries(entries.usage, entries.manual),
    };
  });

  const objectiveOnlyEntriesForObjectives = (objectiveKeys: Set<string>) =>
    entriesWhere(
      attribution,
      (_entry, attr) => attr.objectiveOnly && attr.objectiveKey !== null && objectiveKeys.has(attr.objectiveKey),
      (_entry, attr) => attr.objectiveOnly && attr.objectiveKey !== null && objectiveKeys.has(attr.objectiveKey),
    );

  const activeVersionDirectEntries = (version: (typeof attribution.activeAcceptedVersions)[number]) =>
    entriesWhere(
      attribution,
      (entry, attr) =>
        attr.taskId === version.taskId &&
        attr.variantKey === version.variantKey &&
        (attr.taskVersion === null || attr.taskVersion <= version.taskVersion),
      (_entry, attr) =>
        attr.taskId === version.taskId &&
        attr.variantKey === version.variantKey &&
        (attr.taskVersion === null || attr.taskVersion <= version.taskVersion),
    );

  const objectiveKeysWithActiveVersions = new Set(
    attribution.activeAcceptedVersions
      .map((version) => version.objectiveKey)
      .filter((key): key is string => key !== null),
  );
  const acceptedVersionDirect = attribution.activeAcceptedVersions.map((version) => {
    const direct = activeVersionDirectEntries(version);
    const objectiveKey = version.objectiveKey;
    const nVersions = objectiveKey ? (acceptedVersionsByObjective.get(objectiveKey) ?? 1) : 1;
    const objectiveOnly = objectiveKey
      ? entriesWhere(
          attribution,
          (_entry, attr) => attr.objectiveOnly && attr.objectiveKey === objectiveKey,
          (_entry, attr) => attr.objectiveOnly && attr.objectiveKey === objectiveKey,
        )
      : { usage: [], manual: [] };
    const share = scaleEntriesForShare(objectiveOnly.usage, objectiveOnly.manual, nVersions > 0 ? 1 / nVersions : 0);
    const directSlice = costSliceFromEntries(direct.usage, direct.manual);
    const shareSlice = costSliceFromEntries(share.usage, share.manual);
    const combinedEntries = costSliceFromEntries(
      [...direct.usage, ...share.usage],
      [...direct.manual, ...share.manual],
    );
    return {
      taskId: version.taskId,
      taskVersion: version.taskVersion,
      variantKey: version.variantKey,
      variantRole: version.variantRole,
      objectiveId: version.objectiveId,
      objectiveVersion: version.objectiveVersion,
      professionIds: version.professionIds,
      acceptedAt: version.acceptedAt,
      lifecycleVersionsIncluded: [...attribution.versions.values()]
        .filter(
          (item) =>
            item.taskId === version.taskId &&
            item.variantKey === version.variantKey &&
            item.taskVersion <= version.taskVersion,
        )
        .map((item) => item.taskVersion)
        .sort((a, b) => a - b),
      direct: directSlice,
      objectivePoolShare: {
        shareOfPool: roundNumber(nVersions > 0 ? 1 / nVersions : 0),
        poolVersionsCount: nVersions,
        slice: shareSlice,
      },
      total: combinedEntries,
    };
  });

  const acceptedTaskIds = attribution.acceptedTaskIds;
  const acceptedTasks = acceptedTaskIds.map((taskId) => {
    const versions = attribution.activeAcceptedVersions.filter((version) => version.taskId === taskId);
    const direct = entriesWhere(
      attribution,
      (_entry, attr) => attr.taskId === taskId,
      (_entry, attr) => attr.taskId === taskId,
    );
    const objectiveKeys = new Set(
      versions.map((version) => version.objectiveKey).filter((key): key is string => key !== null),
    );
    let sharedUsage: NormalizedUsageEntry[] = [];
    let sharedManual: NormalizedManualEntry[] = [];
    for (const version of versions) {
      if (!version.objectiveKey) continue;
      const nVersions = acceptedVersionsByObjective.get(version.objectiveKey) ?? 1;
      const pool = entriesWhere(
        attribution,
        (_entry, attr) => attr.objectiveOnly && attr.objectiveKey === version.objectiveKey,
        (_entry, attr) => attr.objectiveOnly && attr.objectiveKey === version.objectiveKey,
      );
      const scaled = scaleEntriesForShare(pool.usage, pool.manual, nVersions > 0 ? 1 / nVersions : 0);
      sharedUsage = [...sharedUsage, ...scaled.usage];
      sharedManual = [...sharedManual, ...scaled.manual];
    }
    return {
      taskId,
      acceptedVersions: versions.map((version) => version.taskVersion).sort((a, b) => a - b),
      variantKeys: uniqSorted(versions.map((version) => version.variantKey)),
      objectiveKeys: [...objectiveKeys].sort(),
      professionIds: uniqSorted(versions.flatMap((version) => version.professionIds)),
      direct: costSliceFromEntries(direct.usage, direct.manual),
      objectivePoolShare: costSliceFromEntries(sharedUsage, sharedManual),
      total: costSliceFromEntries([...direct.usage, ...sharedUsage], [...direct.manual, ...sharedManual]),
    };
  });

  // Числители удельных показателей (не складывать их между собой!).
  const objectiveNumerator = entriesWhere(
    attribution,
    (_entry, attr) => attr.objectiveKey !== null && attribution.acceptedObjectiveKeySet.has(attr.objectiveKey),
    (_entry, attr) => attr.objectiveKey !== null && attribution.acceptedObjectiveKeySet.has(attr.objectiveKey),
  );
  const objectiveNumeratorSlice = costSliceFromEntries(objectiveNumerator.usage, objectiveNumerator.manual);

  const acceptedVersionLifecycleEntries = entriesWhere(
    attribution,
    (_entry, attr) =>
      attribution.activeAcceptedVersions.some(
        (version) =>
          attr.taskId === version.taskId &&
          attr.variantKey === version.variantKey &&
          (attr.taskVersion === null || attr.taskVersion <= version.taskVersion),
      ),
    (_entry, attr) =>
      attribution.activeAcceptedVersions.some(
        (version) =>
          attr.taskId === version.taskId &&
          attr.variantKey === version.variantKey &&
          (attr.taskVersion === null || attr.taskVersion <= version.taskVersion),
      ),
  );
  const objectiveOnlyAcceptedVersions = objectiveOnlyEntriesForObjectives(objectiveKeysWithActiveVersions);
  const acceptedVersionNumeratorSlice = costSliceFromEntries(
    [...acceptedVersionLifecycleEntries.usage, ...objectiveOnlyAcceptedVersions.usage],
    [...acceptedVersionLifecycleEntries.manual, ...objectiveOnlyAcceptedVersions.manual],
  );

  const acceptedTaskNumerator = entriesWhere(
    attribution,
    (_entry, attr) => attr.taskId !== null && attribution.acceptedTaskIds.includes(attr.taskId),
    (_entry, attr) => attr.taskId !== null && attribution.acceptedTaskIds.includes(attr.taskId),
  );
  const objectiveKeysOfAcceptedTasks = new Set(
    attribution.activeAcceptedVersions
      .map((version) => version.objectiveKey)
      .filter((key): key is string => key !== null),
  );
  const objectiveOnlyAcceptedTasks = objectiveOnlyEntriesForObjectives(objectiveKeysOfAcceptedTasks);
  const acceptedTaskNumeratorSlice = costSliceFromEntries(
    [...acceptedTaskNumerator.usage, ...objectiveOnlyAcceptedTasks.usage],
    [...acceptedTaskNumerator.manual, ...objectiveOnlyAcceptedTasks.manual],
  );

  const activeAdditionalVersions = attribution.activeAcceptedVersions.filter(
    (version) => version.variantRole === "additional",
  );
  const additionalVariantEntries = entriesWhere(
    attribution,
    (_entry, attr) =>
      activeAdditionalVersions.some(
        (version) =>
          attr.taskId === version.taskId &&
          attr.variantKey === version.variantKey &&
          (attr.taskVersion === null || attr.taskVersion <= version.taskVersion),
      ),
    (_entry, attr) =>
      activeAdditionalVersions.some(
        (version) =>
          attr.taskId === version.taskId &&
          attr.variantKey === version.variantKey &&
          (attr.taskVersion === null || attr.taskVersion <= version.taskVersion),
      ),
  );
  const additionalVariantSlice = costSliceFromEntries(
    additionalVariantEntries.usage,
    additionalVariantEntries.manual,
  );

  const recheckEntries = entriesWhere(
    attribution,
    (entry, attr) =>
      entry.category === "recheck" ||
      entry.reviewKind === "recheck" ||
      entry.reviewKind === "manual_edit_recheck" ||
      (attr.versionKey !== null &&
        attribution.recheckReviewKeys.has(attr.versionKey) &&
        entry.category === "methodologist_review"),
    (entry, attr) =>
      entry.category === "recheck" ||
      entry.reviewKind === "recheck" ||
      entry.reviewKind === "manual_edit_recheck" ||
      (attr.versionKey !== null &&
        attribution.recheckReviewKeys.has(attr.versionKey) &&
        entry.kind === "manual_review"),
  );
  const recheckSlice = costSliceFromEntries(recheckEntries.usage, recheckEntries.manual);
  const recheckDenominator =
    attribution.recheckReviewCount > 0
      ? attribution.recheckReviewCount
      : uniqSorted(
          [...recheckEntries.usage, ...recheckEntries.manual]
            .map((entry) => entry.cycleId)
            .filter((item): item is string => Boolean(item)),
        ).length;

  const manualReviewEntries = attribution.manual.filter(({ entry }) => entry.kind === "manual_review");
  const manualReviewSlice = costSliceFromEntries(
    [],
    manualReviewEntries.map(({ entry }) => entry),
  );
  const manualRevisionEntries = attribution.manual.filter(({ entry }) => entry.kind === "manual_revision");
  const manualRevisionSlice = costSliceFromEntries(
    [],
    manualRevisionEntries.map(({ entry }) => entry),
  );
  const manualCorrectionEntries = attribution.manual.filter(({ entry }) => entry.kind === "manual_correction");
  const manualCorrectionUnitSlice = costSliceFromEntries(
    [],
    manualCorrectionEntries.map(({ entry }) => entry),
  );

  const unitCosts = {
    acceptedObjective: makeUnitCost({
      id: "acceptedObjective",
      title: "Стоимость одной принятой учебной цели",
      numerator: objectiveNumeratorSlice,
      denominator: attribution.acceptedObjectiveKeys.length,
      denominatorLabel: "принятых учебных целей",
      denominatorReason: "ZERO_ACCEPTED_OBJECTIVES",
      criterion: FORMULA_DEFINITIONS.costPerAcceptedObjective.acceptance,
      formula: FORMULA_DEFINITIONS.costPerAcceptedObjective.formula,
      overlapsWith: [
        "acceptedTask",
        "acceptedTaskVersion",
        "additionalVariant",
        "recheck",
        "manualReview",
        "failedAttempts",
        "deviations",
      ],
    }),
    acceptedTask: makeUnitCost({
      id: "acceptedTask",
      title: "Стоимость одного принятого задания",
      numerator: acceptedTaskNumeratorSlice,
      denominator: acceptedTaskIds.length,
      denominatorLabel: "принятых заданий (уникальных taskId)",
      denominatorReason: "ZERO_ACCEPTED_TASKS",
      criterion: FORMULA_DEFINITIONS.costPerAcceptedTask.acceptance,
      formula: FORMULA_DEFINITIONS.costPerAcceptedTask.formula,
      overlapsWith: ["acceptedObjective", "acceptedTaskVersion", "additionalVariant", "recheck", "manualReview"],
    }),
    acceptedTaskVersion: makeUnitCost({
      id: "acceptedTaskVersion",
      title: "Стоимость принятой версии задания (жизненный цикл)",
      numerator: acceptedVersionNumeratorSlice,
      denominator: attribution.activeAcceptedVersions.length,
      denominatorLabel: "активных принятых версий задания",
      denominatorReason: "ZERO_ACCEPTED_TASK_VERSIONS",
      criterion: FORMULA_DEFINITIONS.costPerAcceptedTaskVersion.acceptance,
      formula: FORMULA_DEFINITIONS.costPerAcceptedTaskVersion.formula,
      overlapsWith: ["acceptedObjective", "acceptedTask", "additionalVariant", "recheck", "manualReview", "failedAttempts", "deviations"],
    }),
    additionalVariant: makeUnitCost({
      id: "additionalVariant",
      title: "Стоимость дополнительного варианта",
      numerator: additionalVariantSlice,
      denominator: activeAdditionalVersions.length,
      denominatorLabel: "принятых дополнительных вариантов",
      denominatorReason: "ZERO_ACCEPTED_ADDITIONAL_VARIANTS",
      criterion: FORMULA_DEFINITIONS.costPerAdditionalVariant.acceptance,
      formula: FORMULA_DEFINITIONS.costPerAdditionalVariant.formula,
      overlapsWith: ["acceptedObjective", "acceptedTask", "acceptedTaskVersion", "recheck"],
    }),
    recheck: makeUnitCost({
      id: "recheck",
      title: "Стоимость повторной проверки",
      numerator: recheckSlice,
      denominator: recheckDenominator,
      denominatorLabel: "завершённых повторных проверок",
      denominatorReason: "ZERO_RECHECKS",
      criterion: FORMULA_DEFINITIONS.costPerRecheck.acceptance,
      formula: FORMULA_DEFINITIONS.costPerRecheck.formula,
      overlapsWith: ["acceptedObjective", "acceptedTask", "acceptedTaskVersion", "additionalVariant"],
    }),
    manualReview: makeUnitCost({
      id: "manualReview",
      title: "Стоимость одной ручной проверки",
      numerator: manualReviewSlice,
      denominator: manualReviewEntries.length,
      denominatorLabel: "событий ручной проверки",
      denominatorReason: "ZERO_MANUAL_REVIEWS",
      criterion: FORMULA_DEFINITIONS.manualWork.acceptance,
      formula: FORMULA_DEFINITIONS.manualWork.formula,
      overlapsWith: ["acceptedObjective", "acceptedTask", "acceptedTaskVersion", "recheck", "deviations"],
      origin: "synthetic_test_rate",
    }),
    manualRevision: makeUnitCost({
      id: "manualRevision",
      title: "Стоимость одной ручной доработки",
      numerator: manualRevisionSlice,
      denominator: manualRevisionEntries.length,
      denominatorLabel: "событий ручной доработки",
      denominatorReason: "ZERO_MANUAL_REVISIONS",
      criterion: FORMULA_DEFINITIONS.manualWork.acceptance,
      formula: FORMULA_DEFINITIONS.manualWork.formula,
      overlapsWith: ["acceptedObjective", "acceptedTask", "acceptedTaskVersion", "deviations"],
      origin: "synthetic_test_rate",
    }),
    manualCorrection: makeUnitCost({
      id: "manualCorrection",
      title: "Стоимость одного ручного исправления",
      numerator: manualCorrectionUnitSlice,
      denominator: manualCorrectionEntries.length,
      denominatorLabel: "событий ручного исправления",
      denominatorReason: "ZERO_MANUAL_CORRECTIONS",
      criterion: FORMULA_DEFINITIONS.manualWork.acceptance,
      formula: FORMULA_DEFINITIONS.manualWork.formula,
      overlapsWith: ["acceptedObjective", "acceptedTask", "acceptedTaskVersion"],
      origin: "synthetic_test_rate",
    }),
  } satisfies Record<string, UnitCost>;

  // Профессиональное распределение (прямые без общих целей + равная доля общих).
  const sharedObjectiveIdSet = new Set(sharedObjectives.map((item) => item.objectiveId));
  const allProfessions = uniqSorted(
    [
      ...attribution.usage.flatMap(({ attr }) => attr.professionIds),
      ...attribution.manual.flatMap(({ attr }) => attr.professionIds),
      ...[...attribution.versions.values()].flatMap((version) => version.professionIds),
    ],
  );
  const professionAllocation = allProfessions.map((professionId) => {
    const direct = entriesWhere(
      attribution,
      (_entry, attr) =>
        attr.professionIds.includes(professionId) &&
        !(attr.objectiveId !== null && sharedObjectiveIdSet.has(attr.objectiveId)),
      (_entry, attr) =>
        attr.professionIds.includes(professionId) &&
        !(attr.objectiveId !== null && sharedObjectiveIdSet.has(attr.objectiveId)),
    );
    const directSlice = costSliceFromEntries(direct.usage, direct.manual);
    const allocatedItems: MoneyItem[] = [];
    for (const shared of sharedObjectives) {
      if (!shared.professionIds.includes(professionId)) continue;
      const share = 1 / shared.professionIds.length;
      for (const [currency, row] of Object.entries(shared.total.combined.byCurrency)) {
        allocatedItems.push({
          currency,
          known: row.complete && row.unknownCount === 0,
          amount: readRound(row.knownAmount * share),
          basis: "shared_objective_allocation",
        });
        for (let index = 0; index < row.unknownCount; index += 1) {
          allocatedItems.push({
            currency,
            known: false,
            amount: null,
            basis: "shared_objective_allocation",
            gapCode: "SHARED_OBJECTIVE_INCOMPLETE",
          });
        }
      }
    }
    const allocated = buildMoneyTotal(allocatedItems);
    const directItems: MoneyItem[] = [];
    for (const entry of direct.usage) {
      directItems.push({
        currency: entry.currency,
        known: entry.known && entry.amount !== null && entry.currency !== null,
        amount: entry.amount,
        basis: entry.basis,
        gapCode: entry.gapCodes[0] ?? null,
        confirmedCharge: entry.basis === "confirmed_charge",
        confirmedChargeProven: entry.confirmedChargeProven,
        confirmedChargeSynthetic: entry.basis === "confirmed_charge" && !entry.confirmedChargeProven,
      });
    }
    for (const entry of direct.manual) {
      directItems.push({
        currency: entry.currency,
        known: entry.known && entry.amount !== null && entry.currency !== null,
        amount: entry.amount,
        basis: "manual_time",
        gapCode: entry.gapCodes[0] ?? null,
      });
    }
    const combined = buildMoneyTotal([...directItems, ...allocatedItems]);
    return {
      professionId,
      direct: directSlice,
      allocatedShared: allocated,
      total: {
        model: directSlice.model,
        manual: directSlice.manual,
        combined,
      },
      allocationRule: SHARED_ALLOCATION_RULE,
      note: "Прямые затраты профессии плюс равная доля общих целей; глобальные суммы не удваиваются",
    };
  });

  // Сценарии обновления профессии.
  const updateScenariosInput = [...(input.updateScenarios ?? [])].sort((a, b) =>
    a.id.localeCompare(b.id),
  );
  const scenarioResults = updateScenariosInput.map((scenario: UpdateScenario) => {
    const specific = buildScenarioPart({
      operations: scenario.professionSpecificOperations,
      minutes: scenario.manualMinutes,
      rates: operationRates,
      manual: journal.manual,
      prefix: `scenario_${scenario.id}_specific`,
      gaps,
    });
    const sharedOps = scenario.sharedOperations ?? {
      generator: 0,
      generatorRevision: 0,
      methodologistOwn: 0,
      methodologistCompare: 0,
      recheckOwn: 0,
      recheckCompare: 0,
    };
    const sharedMinutes = scenario.sharedManualMinutes ?? { review: 0, revision: 0, correction: 0 };
    const shared = buildScenarioPart({
      operations: sharedOps,
      minutes: sharedMinutes,
      rates: operationRates,
      manual: journal.manual,
      prefix: `scenario_${scenario.id}_shared`,
      gaps,
    });
    const participantsSet = new Set<string>();
    for (const objectiveId of scenario.sharedObjectives) {
      for (const professionId of objectiveProfessions.get(objectiveId) ?? []) participantsSet.add(professionId);
    }
    for (const other of updateScenariosInput) {
      if (other.sharedObjectives.some((id) => scenario.sharedObjectives.includes(id))) {
        participantsSet.add(other.professionId);
      }
    }
    if (participantsSet.size === 0) participantsSet.add(scenario.professionId);
    const participants = [...participantsSet].sort();
    const shareWeight = participants.length > 0 ? 1 / participants.length : 0;
    const allocatedSharedItems = allocateItems(shared.items, shareWeight);
    const professionViewItems = [...specific.items, ...allocatedSharedItems];
    return {
      id: scenario.id,
      professionId: scenario.professionId,
      mode: scenario.mode,
      changedObjectives: scenario.changedObjectives,
      changedTaskVariants: scenario.changedTaskVariants,
      sharedObjectives: scenario.sharedObjectives,
      sharedParticipants: participants,
      professionSpecificOperations: scenario.professionSpecificOperations,
      sharedOperations: sharedOps,
      manualMinutes: scenario.manualMinutes,
      sharedManualMinutes: sharedMinutes,
      origin: scenario.origin ?? "scenario_assumption",
      professionSpecific: specific.money,
      sharedPool: shared.money,
      sharedAllocationRule: SHARED_ALLOCATION_RULE,
      allocatedSharedShare: roundNumber(shareWeight),
      allocatedShared: buildMoneyTotal(allocatedSharedItems),
      professionView: buildMoneyTotal(professionViewItems),
      complete:
        specific.gapCodes.length === 0 &&
        shared.gapCodes.length === 0 &&
        specific.money.complete &&
        shared.money.complete,
      gapCodes: [...specific.gapCodes, ...shared.gapCodes],
      note: scenario.note ?? "План обновления — сценарное допущение; удельные ставки взяты из журнала",
    };
  });
  const modeGroups = new Map<string, typeof scenarioResults>();
  for (const scenario of scenarioResults) {
    const list = modeGroups.get(scenario.mode) ?? [];
    list.push(scenario);
    modeGroups.set(scenario.mode, list);
  }
  const combinedUpdates = [...modeGroups.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([mode, scenarios]) => {
      const sorted = [...scenarios].sort((a, b) => a.id.localeCompare(b.id));
      const items: MoneyItem[] = [];
      for (const scenario of sorted) {
        for (const [currency, row] of Object.entries(scenario.professionSpecific.byCurrency)) {
          items.push({
            currency,
            known: row.complete && row.unknownCount === 0,
            amount: row.knownAmount,
            basis: "scenario_profession_specific",
          });
          for (let i = 0; i < row.unknownCount; i += 1) {
            items.push({
              currency,
              known: false,
              amount: null,
              basis: "scenario_profession_specific",
              gapCode: "SCENARIO_INCOMPLETE",
            });
          }
        }
      }
      const sharedKeys = uniqSorted(sorted.map((item) => item.sharedObjectives.join(",")).filter(Boolean));
      const sharedPools: Array<{ key: string; money: MoneyTotal; participants: string[]; allocationRule: string }> = [];
      for (const key of sharedKeys) {
        const representative = sorted.find((item) => item.sharedObjectives.join(",") === key);
        if (!representative) continue;
        const participants = uniqSorted([
          ...representative.sharedParticipants,
          ...sorted
            .filter((item) => item.sharedObjectives.join(",") === key)
            .map((item) => item.professionId),
        ]);
        for (const [currency, row] of Object.entries(representative.sharedPool.byCurrency)) {
          items.push({
            currency,
            known: row.complete && row.unknownCount === 0,
            amount: row.knownAmount,
            basis: "scenario_shared_once",
          });
          for (let i = 0; i < row.unknownCount; i += 1) {
            items.push({
              currency,
              known: false,
              amount: null,
              basis: "scenario_shared_once",
              gapCode: "SCENARIO_INCOMPLETE",
            });
          }
        }
        sharedPools.push({
          key,
          money: representative.sharedPool,
          participants,
          allocationRule: SHARED_ALLOCATION_RULE,
        });
      }
      return {
        mode,
        scenarioIds: sorted.map((item) => item.id),
        professionIds: uniqSorted(sorted.map((item) => item.professionId)),
        sharedPools,
        total: buildMoneyTotal(items),
        allocationRule: SHARED_ALLOCATION_RULE,
        note: "Объединённый сценарий: доля каждой профессии отдельно, общие цели учтены один раз",
      };
    });
  const professionUpdates = {
    scenarios: scenarioResults,
    combined: combinedUpdates,
    operationRates,
    manualRates: {
      review: computeManualRate(journal.manual, "manual_review"),
      revision: computeManualRate(journal.manual, "manual_revision"),
      correction: computeManualRate(journal.manual, "manual_correction"),
      any: computeManualRate(journal.manual, "any"),
    },
    note:
      "Сравниваются no_change/partial_update/full_update на it.uxui и it.graphic; план операций — сценарное допущение, удельные ставки — из fixture-журнала",
  };

  // Считаем learners/components раньше для чувствительности (уже сделано выше).
  const sensitivity: SensitivityResult = buildSensitivity({
    input: { sensitivity: input.sensitivity },
    journal,
    attribution,
    operationRates,
    components,
    learners,
    acceptedTaskVersionUnitByCurrency: unitCosts.acceptedTaskVersion!.unitByCurrency,
    sharedObjectiveTotals: sharedObjectives.map((item) => ({
      objectiveId: item.objectiveId,
      professionIds: item.professionIds,
      total: item.total,
    })),
  });

  const errorGaps = gaps.filter((gap) => gap.severity === "error");
  const warnings = gaps.filter((gap) => gap.severity === "warning");
  const allSynthetic =
    usageEntries.every((entry) => entry.synthetic) &&
    manualEntries.every((entry) => entry.synthetic) &&
    journal.learners.every((entry) => entry.synthetic);
  const tariffsUsed = uniqSorted([
    ...journal.usage.map((entry) => entry.tariffVersion),
    ...input.tariffs.map((tariff) => tariff.version),
  ]);
  const actualChargesProven = journal.usage.some((entry) => entry.confirmedChargeProven);

  const measured = [
    {
      item: "Строки журнала usage прочитаны",
      value: journal.stats.usageRowsRead,
      source: input.label ?? "economics input",
      scope: "local_fixture_only",
    },
    {
      item: "Уникальные операции usage в периоде",
      value: journal.stats.usageOperations,
      source: "normalizeEconomicsJournal",
      scope: "local_fixture_only",
    },
    {
      item: "Известная стоимость usage по валютам (по базисам раздельно)",
      value: Object.fromEntries(
        Object.entries(total.model.byCurrency).map(([currency, row]) => [
          currency,
          { knownAmount: row.knownAmount, unknownCount: row.unknownCount, byBasis: row.byBasis },
        ]),
      ),
      source: "usage journal + tariff calc",
      scope: "local_fixture_only",
    },
    {
      item: "Токены cache hit / cache miss / output в записях журнала",
      value: totalTokens,
      source: "usage journal fields",
      scope: "local_fixture_only",
    },
    {
      item: "Минуты ручной работы по журналу",
      value: manualWork.totalMinutes,
      source: "manual entries",
      scope: "local_fixture_only",
    },
    {
      item: "Принятые учебные цели и активные версии заданий",
      value: {
        acceptedObjectives: attribution.acceptedObjectiveKeys.length,
        activeAcceptedVersions: attribution.activeAcceptedVersions.length,
        acceptedTaskIds: attribution.acceptedTaskIds.length,
      },
      source: "review outcomes + task metadata",
      scope: "local_fixture_only",
    },
    {
      item: "Неудачные попытки и повторы",
      value: {
        failedAttempts: journal.stats.usageOperations > 0
          ? attribution.usage.filter(({ entry }) => entry.status === "failed").length
          : 0,
        retries: attribution.usage.filter(({ entry }) => entry.attempt > 1).length,
      },
      source: "usage journal status/attempt",
      scope: "local_fixture_only",
    },
    {
      item: "Попытки прохождения в комплексном кейсе DS-09.7",
      value: learners.compositeCases.map((item) => ({
        caseId: item.caseId,
        attempts: item.attempts,
        completedActions: item.completedActions,
        totalActions: item.totalActions,
      })),
      source: "DS-09.7 evaluateCompositeCase + learner activities",
      scope: "local_fixture_only",
    },
    {
      item: "Сверка с журналом DS-09.4",
      value: { cycles: byCycle.length, periodExcluded: journal.stats.outsidePeriod },
      source: "byCycle reconciliation",
      scope: "local_fixture_only",
    },
  ];

  const assumptions = [
    {
      item: "Тарифы провайдера",
      value: [...input.tariffs]
        .sort((a, b) => a.version.localeCompare(b.version))
        .map((tariff) => ({
          version: tariff.version,
          model: tariff.model,
          currency: tariff.currency,
          syntheticTestRate: tariff.syntheticTestRate === true,
          origin: tariff.origin ?? "unknown",
        })),
      origin: "synthetic_test_rate" as CostOrigin,
      note: "Все ставки явно тестовые; фактический тариф и себестоимость не утверждаются",
    },
    {
      item: "Ставки ручной работы",
      value: manualWork.byKind.map((item) => ({
        kind: item.kind,
        rates: item.rates,
        minutes: item.minutes,
      })),
      origin: "synthetic_test_rate" as CostOrigin,
      note: "Минуты из журнала; ставка — явно маркированное тестовое/сценарное допущение",
    },
    {
      item: "План обновления профессий",
      value: updateScenariosInput.map((scenario) => ({
        id: scenario.id,
        professionId: scenario.professionId,
        mode: scenario.mode,
        changedObjectives: scenario.changedObjectives,
        changedTaskVariants: scenario.changedTaskVariants,
      })),
      origin: "scenario_assumption" as CostOrigin,
      note: "Число операций и минут обновления — сценарное допущение, не измерение продукта",
    },
    {
      item: "Разработка и поддержка компонентов",
      value: components.components.map((item) => ({
        componentId: item.componentId,
        developmentHours: item.developmentHours,
        supportHoursPerPeriod: item.supportHoursPerPeriod,
        supportPeriods: item.supportPeriods,
        expectedTotalUses: item.expectedTotalUses,
      })),
      origin: "scenario_assumption" as CostOrigin,
      note: "Часы и объём повторного использования — сценарий; амортизация отделена от переменных затрат",
    },
    {
      item: "Чувствительность: доля возвратов, цена/объём токенов, доля эксперта, масштаб повторного использования",
      value: {
        returnShares: input.sensitivity?.returnShares ?? [0, 0.1, 0.25, 0.5],
        priceMultipliers: input.sensitivity?.priceMultipliers ?? [0.5, 1, 1.5, 2],
        volumeMultipliers: input.sensitivity?.volumeMultipliers ?? [0.75, 1, 1.5, 2],
        expertShares: input.sensitivity?.expertShares ?? [0, 0.1, 0.25, 0.5],
        reuseScales: input.sensitivity?.reuseScales ?? [100, 1000, 5000, 10000],
      },
      origin: "scenario_assumption" as CostOrigin,
      note: "Сценарные множители и доли, не фактические данные",
    },
  ];

  const result = {
    meta: {
      schemaVersion: ECONOMICS_RESULT_SCHEMA_VERSION,
      policyVersion: ECONOMICS_POLICY_VERSION,
      inputSchemaVersion: input.schemaVersion ?? "ds09.8-input/1",
      label: input.label ?? "unnamed",
      deterministic: true,
      syntheticOnly: allSynthetic,
      actualChargesProven,
      productionDataUsed: false,
      externalRequests: false,
      inputHash: stableHash(canonicalInputForHash(input)),
      limitations: [...LIMITATIONS],
      basisOrder: [...COST_BASES],
      basisFidelity: COST_BASIS_FIDELITY,
    },
    definitions: {
      units: {
        money: "денежные единицы валюты записи (3-буквенный код ISO 4217); валюты не смешиваются",
        time: "минуты и часы; 60 минут = 1 час",
        counts: "операции, попытки, принятые цели/задания/версии",
      },
      period: {
        id: input.period.id,
        from: input.period.from,
        to: input.period.to,
        boundary: "[from, to) — полуинтервал",
        timezone: input.period.timezone,
      },
      source: {
        label: input.label ?? "unnamed",
        journal: "DS-09.4 UsageRecord + экономические метаданные; синтетические записи и серверный fixture-цикл DS-09.4 в памяти",
        exclusion: "логи сессий, env, ключи, БД, пользовательские записи не читались",
      },
      formulas: FORMULA_DEFINITIONS,
      allocationRules: {
        sharedObjectives: SHARED_ALLOCATION_RULE,
        objectivePoolToAcceptedVersions: OBJECTIVE_POOL_ALLOCATION_RULE,
        explanation:
          "Общая цель нескольких профессий учитывается в глобальной сумме один раз; для профессионального среза делится равными долями. Objective-only пул делится равными долями между активными принятыми версиями цели.",
      },
      basisSemantics: {
        estimated: "оценка/резерв по тарифу; не фактическое списание",
        usage_calculated: "расчёт по usage и подтверждённому тарифу (ставка может быть тестовой)",
        confirmed_charge: "сумма, помеченная как подтверждённое списание; синтетическая запись не доказывает фактическое списание",
        unknown: "неизвестно; не равно нулю, не входит в известную сумму и делает полноту false",
      },
      completeness: {
        monetaryComplete: total.combined.complete && errorGaps.length === 0,
        usageComplete: total.model.complete,
        manualComplete: total.manual.complete,
        errorGaps: errorGaps.length,
        warningGaps: warnings.length,
        gaps: gaps,
        rule: "Известная часть показывается отдельно; если есть unknown/конфликты, totalAmount = null с причиной",
      },
      nonAdditivity: {
        unitMetricsAdditive: false,
        note: "Удельные показатели пересекаются (цель включает задание и повторную проверку; ручной труд входит в цикл); суммировать их нельзя",
      },
    },
    journal: {
      stats: journal.stats,
      conflicts: journal.conflicts,
      gaps,
      tariffs: [...input.tariffs]
        .sort((a, b) => a.version.localeCompare(b.version))
        .map((tariff) => ({
          version: tariff.version,
          model: tariff.model,
          currency: tariff.currency,
          effectiveFrom: tariff.effectiveFrom,
          effectiveTo: tariff.effectiveTo ?? null,
          confirmed: tariff.confirmed,
          syntheticTestRate: tariff.syntheticTestRate === true,
          origin: tariff.origin ?? "unknown",
          source: tariff.source ?? null,
        })),
      byCycle,
      reconciliationNote:
        "Суммы usage по циклу/принятой версии сверяются с buildCostReport DS-09.4; ручной труд и сценарные сценарии в эту сверку не входят",
    },
    totals: {
      combined: total.combined,
      model: total.model,
      manual: total.manual,
      byPhase,
      byCategory,
      byStep,
      manualByKind,
      byCycle,
      byProfession: professionAllocation,
      tokens: totalTokens,
    },
    qualityCosts,
    accepted: {
      objectives: acceptedObjectives,
      taskVersions: acceptedVersionDirect,
      tasks: acceptedTasks,
      sharedObjectives,
      professionAllocation,
    },
    unitCosts: {
      ...unitCosts,
      nonAdditive: true,
      overlapGraph: {
        acceptedObjective: ["acceptedTask", "acceptedTaskVersion", "additionalVariant", "recheck", "manualReview"],
        acceptedTask: ["acceptedObjective", "acceptedTaskVersion", "additionalVariant", "recheck"],
        acceptedTaskVersion: ["acceptedObjective", "acceptedTask", "additionalVariant", "recheck"],
        additionalVariant: ["acceptedObjective", "acceptedTaskVersion", "recheck"],
        recheck: ["acceptedObjective", "acceptedTaskVersion"],
        manualReview: ["acceptedObjective", "acceptedTaskVersion", "recheck"],
        manualRevision: ["acceptedObjective", "acceptedTaskVersion"],
        manualCorrection: ["acceptedObjective", "acceptedTaskVersion"],
      },
      note: "Не суммировать пересекающиеся удельные показатели; один результат может входить в несколько показателей",
    },
    professionUpdates,
    humanWork: manualWork,
    components,
    learners,
    sensitivity,
    measuredVsAssumptions: {
      measured,
      assumptions,
      reliablyMeasured:
        "В этой сессии достоверно измерены только арифметика и факты локального синтетического журнала и fixture-цикла DS-09.4 в памяти (число операций, статусы, токены из фикстуры, минуты из фикстуры, решения ревью). Фактические списания провайдера, продакшен-нагрузка и себестоимость не измерялись.",
      hypotheses:
        "Тарифы, ставки, планы обновления, доля возвратов, доля экспертной проверки, объём токенов, масштаб повторного использования и состав целевого каталога остаются сценарными допущениями/гипотезами до живой калибровки.",
    },
    privacy: {
      answerKeysIncluded: false,
      rawAnswersIncluded: false,
      secretsIncluded: false,
      personalDataIncluded: false,
      environmentRead: false,
      databaseRead: false,
      externalRequests: false,
      note: "Результат содержит только агрегаты, ID, статусы, ставки и сценарные параметры; ответы, эталоны и ключи не возвращаются",
    },
  };
  return result;
}

function readRound(value: number): number {
  return roundNumber(value);
}

export type EconomicsResult = ReturnType<typeof computeLearningEconomics>;
