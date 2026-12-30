import {
  LEARNING_GENERATOR_PROMPT_VERSION,
  LEARNING_METHODOLOGIST_COMPARE_PROMPT_VERSION,
  LEARNING_METHODOLOGIST_OWN_PROMPT_VERSION,
  type BlockingReasonCode,
} from "./constants.ts";
import {
  agentConfigSchema,
  methodologistOwnSolutionSchema,
  orchestrationSettingsSchema,
  validateAgentOrder,
  type AgentConfig,
  type GeneratorOutput,
  type LearningInput,
  type MethodologistReview,
  type OrchestrationSettings,
} from "./schemas.ts";
import {
  BudgetBlockedError,
  BudgetLedger,
  buildCostReport,
  dayKey,
  estimateUpperBoundCost,
  resolveTariff,
  type CostReport,
  type Tariff,
} from "./budget.ts";
import {
  buildGeneratorPrompt,
  buildMethodologistComparePrompt,
  buildMethodologistOwnPrompt,
  buildRevisionPrompt,
  type LearningPrompt,
} from "./prompts.ts";
import {
  checkSnapshotPinned,
  parseLearningInput,
  validateGeneratorOutput,
  validateMethodologistReview,
  validateSettingsAgainstPolicies,
} from "./validators.ts";
import { filterAllowedSources } from "./sources.ts";
import type { SourceAuthority, TrackedSnapshot } from "./tracked.ts";
import {
  InMemoryLearningStore,
  newId,
  parseSettings,
  settingsToRecord,
  stableHash,
  type AgentConfigRecord,
  type AuditRecord,
  type CycleRecord,
  type CycleStepRecord,
  type LearningStore,
  type ObjectiveRecord,
  type PublicationRecord,
  type ReviewRecord,
  type SettingsRecord,
  type TaskVersionRecord,
  type UsageRecord,
} from "./store.ts";
import {
  ProviderError,
  type LearningChatResponse,
  type LearningTransport,
} from "./transport.ts";

export class CycleControlError extends Error {
  readonly code: "PAUSED" | "STOPPED" | "LOCKED";
  constructor(code: "PAUSED" | "STOPPED" | "LOCKED", message: string) {
    super(message);
    this.name = "CycleControlError";
    this.code = code;
  }
}

export interface CycleRunResult {
  status: string;
  cycleId: string | null;
  taskId: string | null;
  taskVersion: number | null;
  objectiveId: string | null;
  verdict: string | null;
  blockingReasons: BlockingReasonCode[];
  issues: string[];
  skipped: string | null;
  transportCalls: number;
  cost: CostReport | null;
}

export interface CycleHooks {
  beforeStep?: (step: string, context: { cycleId: string; taskId: string | null; taskVersion: number | null }) => Promise<void>;
}

export interface RunCycleOptions {
  store: LearningStore;
  transport: LearningTransport;
  authority: SourceAuthority;
  tracked: TrackedSnapshot;
  now?: () => Date;
  hooks?: CycleHooks;
  /** Только для изолированной симуляции тестового каталога; реальная публикация заблокирована. */
  simulationPolicy?: {
    allowProjectPlaceholders?: boolean;
    actorId?: string;
    actorEmail?: string;
  };
  inputOverride?: unknown;
}

export interface EngineContext {
  store: LearningStore;
  transport: LearningTransport;
  authority: SourceAuthority;
  tracked: TrackedSnapshot;
  now: () => Date;
  hooks?: CycleHooks;
}

function nowIso(now: () => Date): string {
  return now().toISOString();
}

function parseJsonObject(content: string): unknown {
  const start = content.indexOf("{");
  const end = content.lastIndexOf("}");
  if (start < 0 || end <= start) throw new Error("В ответе нет JSON-объекта");
  return JSON.parse(content.slice(start, end + 1)) as unknown;
}

function errorCodeOf(error: unknown): BlockingReasonCode {
  if (error instanceof BudgetBlockedError) return error.code;
  return "API_FAILURE";
}

async function saveStep(
  store: LearningStore,
  step: Omit<CycleStepRecord, "id" | "createdAt"> & { id?: string },
  now: () => Date,
): Promise<CycleStepRecord> {
  const record: CycleStepRecord = {
    id: step.id ?? newId("step"),
    createdAt: nowIso(now),
    ...step,
  };
  await store.saveStep(record);
  return record;
}

async function appendAudit(
  store: LearningStore,
  input: {
    actorId?: string | null;
    actorEmail: string;
    action: string;
    targetType: string;
    targetId?: string | null;
    meta?: Record<string, unknown>;
    reason?: string | null;
  },
  now: () => Date,
): Promise<AuditRecord> {
  const record: AuditRecord = {
    id: newId("audit"),
    actorId: input.actorId ?? null,
    actorEmail: input.actorEmail,
    action: input.action,
    targetType: input.targetType,
    targetId: input.targetId ?? null,
    metaJson: input.meta ? JSON.stringify(input.meta) : null,
    reason: input.reason ?? null,
    createdAt: nowIso(now),
  };
  await store.saveAudit(record);
  return record;
}

function resolveEffectiveSettings(record: SettingsRecord, input: LearningInput): OrchestrationSettings {
  const base = parseSettings(record);
  // Явный null/undefined наследует базовый лимит, явный 0 — действующий
  // запрет платных вызовов, а не «нет ограничения».
  const pickLimit = (value: number | null | undefined, fallback: number | null): number | null =>
    value === null || value === undefined ? fallback : value;
  const budget = input.cycle.budget;
  return {
    ...base,
    currency: budget?.currency ?? base.currency,
    limitRunAmount: pickLimit(budget?.limitRunAmount, base.limitRunAmount),
    limitDayAmount: pickLimit(budget?.limitDayAmount, base.limitDayAmount),
    limitMonthAmount: pickLimit(budget?.limitMonthAmount, base.limitMonthAmount),
    tariffVersion: budget?.tariffVersion ?? base.tariffVersion,
  };
}

function livePolicyBlocks(input: LearningInput, settings: OrchestrationSettings): boolean {
  return input.cycle.mode === "live" && (!input.policies.allowPaidCalls || !settings.liveCallsEnabled);
}

function unsupportedLiveSettings(settings: OrchestrationSettings): string[] {
  const issues: string[] = [];
  if (settings.parallelism !== 1) issues.push("parallelism > 1 не поддерживается движком в live-режиме");
  if (settings.batchSize !== 1) issues.push("batchSize > 1 не поддерживается движком в live-режиме");
  return issues;
}

function semanticKeyOf(input: LearningInput): string {
  return [
    input.scope.competencyIds[0] ?? "",
    `L${input.scope.descriptorLevels[0] ?? 0}`,
    input.scope.descriptorPart,
  ].join("|");
}

function canonicalContentHash(input: LearningInput): string {
  const canonicalSources = [...input.allowedSources]
    .map((source) => ({
      sourceId: source.sourceId,
      url: source.url,
      status: source.status,
      discoveryOnly: source.discoveryOnly,
      reviewDecision: source.reviewDecision,
      rights: source.rights,
      fragment: source.fragment,
    }))
    .sort((a, b) => a.sourceId.localeCompare(b.sourceId));
  return stableHash({
    schemaVersion: input.schemaVersion,
    snapshot: input.cycle.snapshot,
    scope: {
      professionId: input.scope.professionId,
      competencyIds: input.scope.competencyIds,
      descriptorLevels: input.scope.descriptorLevels,
      descriptorPart: input.scope.descriptorPart,
      mode: input.scope.mode,
    },
    entities: {
      competency: input.entities.competency,
      knowledgeIds: input.entities.knowledgeIds,
      skillBindingsExisting: input.entities.skillBindingsExisting,
      missingSkill: input.entities.missingSkill ?? null,
      prerequisites: input.entities.prerequisites.map((item) => ({ id: item.id, status: item.status })),
      blockConflict: input.entities.blockConflict ?? null,
    },
    allowedSources: canonicalSources,
  });
}

function deriveRunKey(input: LearningInput): string {
  return (
    input.cycle.runKey ??
    `${input.scope.professionId}:${semanticKeyOf(input)}:${input.cycle.trigger}`
  );
}

function pickAgentRecord(records: AgentConfigRecord[], agent: "generator" | "methodologist"): AgentConfigRecord {
  const found = records.find((item) => item.agent === agent);
  if (!found) throw new Error(`Нет настроек агента ${agent}`);
  return found;
}

function parseAgentRecords(records: AgentConfigRecord[]): AgentConfig[] {
  return records.map((record) =>
    agentConfigSchema.parse({
      agent: record.agent,
      name: record.name,
      model: record.model,
      promptVersion: record.promptVersion,
      enabled: record.enabled,
      order: record.order,
      dependsOn: JSON.parse(record.dependsOnJson) as string[],
    }),
  );
}

function modelForCall(agent: AgentConfigRecord, mode: LearningInput["cycle"]["mode"]): string | null {
  if (agent.model) return agent.model;
  return mode === "live" ? null : "fixture";
}

function resolveTariffForAgent(params: {
  tariffs: Tariff[];
  settings: OrchestrationSettings;
  model: string | null;
  at: Date;
  mode: LearningInput["cycle"]["mode"];
}): { tariff: Tariff | null; reason: BlockingReasonCode | null } {
  if (!params.model) return { tariff: null, reason: "TARIFF_MISSING" };
  if (!params.settings.tariffVersion) {
    return { tariff: null, reason: params.mode === "live" ? "TARIFF_MISSING" : null };
  }
  const resolved = resolveTariff({
    tariffs: params.tariffs,
    version: params.settings.tariffVersion,
    model: params.model,
    at: params.at,
    currency: params.settings.currency,
  });
  return { tariff: resolved.tariff, reason: resolved.reason };
}

async function callAgent(params: {
  store: LearningStore;
  ledger: BudgetLedger;
  settings: OrchestrationSettings;
  transport: LearningTransport;
  cycle: CycleRecord;
  prompt: LearningPrompt;
  step: string;
  agent: string;
  model: string;
  objectiveId: string | null;
  taskId: string | null;
  taskVersion: number | null;
  maxOutputTokens?: number;
  now: () => Date;
}): Promise<{ response: LearningChatResponse; content: string; attempts: number; usageIds: string[] }> {
  const totalAttempts = 1 + params.settings.maxRetryAttempts;
  const maxTokens = params.maxOutputTokens ?? 2500;
  const usageIds: string[] = [];
  let lastError: unknown = null;

  for (let attempt = 1; attempt <= totalAttempts; attempt += 1) {
    const control = await params.store.getCycle(params.cycle.id);
    if (control?.stopRequested) throw new CycleControlError("STOPPED", "Остановка новых вызовов запрошена");
    if (control?.pauseRequested) throw new CycleControlError("PAUSED", "Цикл на паузе");

    const usageId = newId("usage");
    usageIds.push(usageId);
    const upperBound = params.ledger.tariff
      ? estimateUpperBoundCost({
          system: params.prompt.system,
          user: params.prompt.user,
          maxOutputTokens: maxTokens,
          tariff: params.ledger.tariff,
        })
      : 0;
    params.ledger.reserve({ id: usageId, upperBound, scope: params.step });
    const startedAt = nowIso(params.now);
    const draftRecord: UsageRecord = {
      id: usageId,
      cycleId: params.cycle.id,
      step: params.step,
      objectiveId: params.objectiveId,
      taskId: params.taskId,
      taskVersion: params.taskVersion,
      model: params.model,
      promptVersion: params.prompt.version,
      startedAt,
      finishedAt: null,
      cacheHitTokens: null,
      cacheMissTokens: null,
      outputTokens: null,
      tariffVersion: params.ledger.tariff?.version ?? null,
      currency: params.ledger.tariff?.currency ?? params.settings.currency,
      tariffDate: params.ledger.tariff?.effectiveFrom ?? null,
      costAmount: params.ledger.tariff ? upperBound : null,
      costBasis: params.ledger.tariff ? "estimated" : "unknown",
      status: "reserved",
      errorCode: null,
      errorMessage: null,
      attempt,
      createdAt: startedAt,
    };
    await params.store.saveUsage(draftRecord);

    try {
      const response = await params.transport.chat({
        system: params.prompt.system,
        user: params.prompt.user,
        maxTokens,
        temperature: 0.1,
        timeoutMs: params.settings.timeoutMs,
      });
      const committed = params.ledger.commitReservation({
        id: usageId,
        ...(response.usage ? { usage: response.usage } : {}),
        ...(response.confirmedChargeAmount !== undefined
          ? {
              confirmed: {
                amount: response.confirmedChargeAmount,
                ...(response.currency ? { currency: response.currency } : {}),
                ...(response.tariffVersion ? { tariffVersion: response.tariffVersion } : {}),
              },
            }
          : {}),
      });
      const finishedAt = nowIso(params.now);
      await params.store.saveUsage({
        ...draftRecord,
        finishedAt,
        model: response.model || params.model,
        cacheHitTokens: response.usage?.cacheHitTokens ?? null,
        cacheMissTokens: response.usage?.cacheMissTokens ?? null,
        outputTokens: response.usage?.outputTokens ?? null,
        costAmount: committed.costAmount,
        costBasis: committed.costBasis,
        status: "succeeded",
      });
      return { response, content: response.content, attempts: attempt, usageIds };
    } catch (error) {
      const providerError =
        error instanceof ProviderError
          ? error
          : new ProviderError("API_NETWORK", error instanceof Error ? error.message : "Сбой транспорта");
      const willRetry = providerError.retryable && attempt < totalAttempts;
      params.ledger.releaseFailedReservation(usageId, { retryable: willRetry });
      await params.store.saveUsage({
        ...draftRecord,
        finishedAt: nowIso(params.now),
        costAmount: null,
        costBasis: "unknown",
        status: "failed",
        errorCode: providerError.code,
        errorMessage: providerError.message,
      });
      lastError = providerError;
      if (!providerError.retryable || attempt >= totalAttempts) throw providerError;
    }
  }
  throw lastError ?? new Error("API_FAILURE");
}

async function updateUsageTaskIdentity(
  store: LearningStore,
  cycleId: string,
  usageIds: string[],
  taskId: string,
  taskVersion: number,
): Promise<void> {
  const records = await store.listUsage({ cycleId });
  for (const record of records) {
    if (!usageIds.includes(record.id)) continue;
    await store.saveUsage({ ...record, taskId, taskVersion });
  }
}

function buildObjectiveRecord(params: {
  cycle: CycleRecord;
  input: LearningInput;
  output: GeneratorOutput;
  semanticKey: string;
  contentHash: string;
  nowIso: string;
}): ObjectiveRecord {
  const professionId = params.input.scope.professionId;
  const variant =
    params.output.objective.professionVariants.find((item) => item.professionId === professionId) ??
    params.output.objective.professionVariants[0];
  return {
    id: newId("objective"),
    objectiveId: params.output.objective.objectiveId,
    cycleId: params.cycle.id,
    semanticKey: params.semanticKey,
    contentHash: params.contentHash,
    competencyId: params.output.objective.competencyId,
    descriptorLevel: params.output.objective.descriptorLevel,
    descriptorPart: params.output.objective.descriptorPart,
    professionId: variant?.professionId ?? professionId,
    contextId: variant?.contextId ?? "",
    version: params.output.objective.version,
    status: params.output.objective.status,
    idStatus: params.output.objective.idStatus,
    payloadJson: JSON.stringify(params.output.objective),
    createdAt: params.nowIso,
    updatedAt: params.nowIso,
  };
}

function mergeObjectiveVariants(existing: ObjectiveRecord, next: GeneratorOutput): {
  changed: boolean;
  payload: Record<string, unknown>;
  addedContextIds: string[];
} {
  const payload = JSON.parse(existing.payloadJson) as Record<string, unknown>;
  const existingVariants = Array.isArray(payload.professionVariants)
    ? (payload.professionVariants as Array<{ contextId: string; professionId: string }>)
    : [];
  const variants = [...existingVariants];
  const knownContexts = new Set(variants.map((item) => item.contextId));
  const addedContextIds: string[] = [];
  for (const variant of next.objective.professionVariants) {
    if (!knownContexts.has(variant.contextId)) {
      variants.push(variant);
      knownContexts.add(variant.contextId);
      addedContextIds.push(variant.contextId);
    }
  }
  const changed = addedContextIds.length > 0;
  if (changed) payload.professionVariants = variants;
  return { changed, payload, addedContextIds };
}

function taskVersionStatusForVerdict(verdict: string): string {
  if (verdict === "accept_pilot") return "accepted_pilot";
  if (verdict === "revise") return "needs_revision";
  if (verdict === "reject") return "rejected";
  return "needs_human";
}

function objectiveStatusForVerdict(verdict: string): string {
  if (verdict === "accept_pilot") return "accepted_pilot";
  if (verdict === "revise") return "ready_for_review";
  return "needs_methodologist";
}

export class LearningEngine {
  readonly store: LearningStore;
  private readonly transport: LearningTransport;
  private readonly authority: SourceAuthority;
  private readonly tracked: TrackedSnapshot;
  private readonly now: () => Date;

  constructor(options: {
    store?: LearningStore;
    transport: LearningTransport;
    authority: SourceAuthority;
    tracked: TrackedSnapshot;
    now?: () => Date;
  }) {
    this.store = options.store ?? new InMemoryLearningStore({ now: options.now });
    this.transport = options.transport;
    this.authority = options.authority;
    this.tracked = options.tracked;
    this.now = options.now ?? (() => new Date());
  }

  async runCycle(rawInput: unknown, options: { hooks?: CycleHooks; simulationPolicy?: RunCycleOptions["simulationPolicy"] } = {}): Promise<CycleRunResult> {
    const inputResult = parseLearningInput(rawInput);
    if (!inputResult.ok) {
      return {
        status: "blocked",
        cycleId: null,
        taskId: null,
        taskVersion: null,
        objectiveId: null,
        verdict: null,
        blockingReasons: ["SCHEMA_INVALID"],
        issues: inputResult.issues,
        skipped: null,
        transportCalls: 0,
        cost: null,
      };
    }
    const input = inputResult.input;
    const runKey = deriveRunKey(input);
    const semanticKey = semanticKeyOf(input);
    const contentHash = canonicalContentHash(input);
    const lockKey = `cycle:${runKey}`;
    const acquired = await this.store.acquireLock(lockKey);
    if (!acquired) {
      return {
        status: "skipped",
        cycleId: null,
        taskId: null,
        taskVersion: null,
        objectiveId: null,
        verdict: null,
        blockingReasons: [],
        issues: ["Цикл уже выполняется другим воркером"],
        skipped: "LOCKED",
        transportCalls: 0,
        cost: null,
      };
    }
    try {
      const existingCycle =
        (await this.store.findCycleByRunKey(runKey)) ?? (await this.store.findCycleByRunId(input.cycle.runId));
      if (existingCycle) {
        return {
          status: "skipped",
          cycleId: existingCycle.id,
          taskId: null,
          taskVersion: null,
          objectiveId: null,
          verdict: null,
          blockingReasons: [],
          issues: ["Повторный запуск с тем же runKey"],
          skipped: "DUPLICATE_RUN_KEY",
          transportCalls: 0,
          cost: null,
        };
      }
      const existingObjective = await this.store.findObjectiveBySemanticKey(semanticKey);
      if (existingObjective && existingObjective.contentHash === contentHash && !input.scope.forceReReview) {
        const now = nowIso(this.now);
        const skippedCycle: CycleRecord = {
          id: newId("cycle"),
          runId: input.cycle.runId,
          runKey,
          contentHash,
          semanticKey,
          mode: input.cycle.mode,
          trigger: input.cycle.trigger,
          status: "SKIPPED_DUPLICATE",
          currentStep: "dedupe",
          snapshotJson: JSON.stringify(input.cycle.snapshot),
          settingsJson: JSON.stringify(input.cycle.budget ?? null),
          inputJson: JSON.stringify(input),
          requestedBy: input.cycle.requestedBy,
          synthetic: input.synthetic,
          publishTarget: input.cycle.publishTarget,
          pauseRequested: false,
          stopRequested: false,
          lastErrorCode: null,
          lastErrorMessage: null,
          startedAt: now,
          finishedAt: now,
          createdAt: now,
          updatedAt: now,
        };
        await this.store.saveCycle(skippedCycle);
        await saveStep(
          this.store,
          {
            cycleId: skippedCycle.id,
            step: "dedupe",
            agent: "orchestrator",
            status: "skipped",
            attempt: 1,
            idempotencyKey: `${skippedCycle.id}:dedupe`,
            inputHash: contentHash,
            outputHash: existingObjective.contentHash,
            startedAt: now,
            finishedAt: now,
            errorCode: null,
            errorMessage: null,
            metaJson: JSON.stringify({
              semanticKey,
              existingObjectiveId: existingObjective.objectiveId,
              sourcesOrder: input.allowedSources.map((source) => source.sourceId),
              gaps: existingObjective.payloadJson.includes("gaps") ? undefined : [],
              reason: "contentHash совпал; метаданные журнала обновлены, дубль не создан",
            }),
          },
          this.now,
        );
        return {
          status: "skipped",
          cycleId: skippedCycle.id,
          taskId: null,
          taskVersion: null,
          objectiveId: existingObjective.objectiveId,
          verdict: null,
          blockingReasons: [],
          issues: ["Неизменившийся контент: новая цель и версия не создаются"],
          skipped: "DUPLICATE_CONTENT",
          transportCalls: 0,
          cost: null,
        };
      }

      const now = nowIso(this.now);
      const cycle: CycleRecord = {
        id: newId("cycle"),
        runId: input.cycle.runId,
        runKey,
        contentHash,
        semanticKey,
        mode: input.cycle.mode,
        trigger: input.cycle.trigger,
        status: "RUNNING",
        currentStep: "init",
        snapshotJson: JSON.stringify(input.cycle.snapshot),
        settingsJson: JSON.stringify(input.cycle.budget ?? null),
        inputJson: JSON.stringify(input),
        requestedBy: input.cycle.requestedBy,
        synthetic: input.synthetic,
        publishTarget: input.cycle.publishTarget,
        pauseRequested: false,
        stopRequested: false,
        lastErrorCode: null,
        lastErrorMessage: null,
        startedAt: now,
        finishedAt: null,
        createdAt: now,
        updatedAt: now,
      };
      await this.store.saveCycle(cycle);
      const result = await this.processCycle(cycle.id, options.hooks);
      if (options.simulationPolicy) {
        await appendAudit(
          this.store,
          {
            actorId: options.simulationPolicy.actorId ?? null,
            actorEmail: options.simulationPolicy.actorEmail ?? "fixture",
            action: "learning.cycle.run",
            targetType: "LearningCycle",
            targetId: cycle.id,
            meta: { status: result.status, verdict: result.verdict, skipped: result.skipped },
          },
          this.now,
        );
      }
      return result;
    } finally {
      await this.store.releaseLock(lockKey);
    }
  }

  private async blockCycle(
    cycle: CycleRecord,
    status: string,
    code: BlockingReasonCode,
    message: string,
  ): Promise<CycleRunResult> {
    cycle.status = status;
    cycle.lastErrorCode = code;
    cycle.lastErrorMessage = message;
    cycle.finishedAt = nowIso(this.now);
    cycle.updatedAt = nowIso(this.now);
    await this.store.saveCycle(cycle);
    return {
      status,
      cycleId: cycle.id,
      taskId: null,
      taskVersion: null,
      objectiveId: null,
      verdict: null,
      blockingReasons: [code],
      issues: [message],
      skipped: null,
      transportCalls: 0,
      cost: null,
    };
  }

  private async processCycle(cycleId: string, hooks?: CycleHooks): Promise<CycleRunResult> {
    const cycle = await this.store.getCycle(cycleId);
    if (!cycle) throw new Error("Цикл не найден");
    const input = JSON.parse(cycle.inputJson) as LearningInput;
    const snapshotCheck = checkSnapshotPinned(input.cycle.snapshot, this.tracked);
    if (!snapshotCheck.ok) {
      return this.blockCycle(cycle, "BLOCKED", "VERSION_CONFLICT", snapshotCheck.issues.join("; "));
    }
    if (input.cycle.mode === "live" && (!input.policies.allowPaidCalls || !parseSettings(await this.store.getSettings()).liveCallsEnabled)) {
      return this.blockCycle(cycle, "BLOCKED", "NO_BUDGET", "Платный запуск заблокирован политикой: live-режим не подтверждён");
    }

    const settingsRecord = await this.store.getSettings();
    const settings = resolveEffectiveSettings(settingsRecord, input);
    if (input.cycle.mode === "live") {
      if (livePolicyBlocks(input, settings)) {
        return this.blockCycle(cycle, "BLOCKED", "NO_BUDGET", "Платный запуск заблокирован политикой: live-режим не подтверждён");
      }
      const unsupported = unsupportedLiveSettings(settings);
      if (unsupported.length > 0) {
        return this.blockCycle(cycle, "BLOCKED", "UNSUPPORTED_SETTING", unsupported.join("; "));
      }
    }
    const agentRecords = await this.store.listAgentConfigs();
    const agents = parseAgentRecords(agentRecords);
    const agentIssues = validateAgentOrder(agents);
    if (agentIssues.length > 0) {
      return this.blockCycle(cycle, "BLOCKED", "VERSION_CONFLICT", agentIssues.join("; "));
    }
    const generatorConfig = pickAgentRecord(agentRecords, "generator");
    const methodologistConfig = pickAgentRecord(agentRecords, "methodologist");
    const generatorModel = modelForCall(generatorConfig, input.cycle.mode);
    const tariffs = await this.store.listTariffs();
    const cycleTariff = resolveTariffForAgent({
      tariffs,
      settings,
      model: generatorModel,
      at: this.now(),
      mode: input.cycle.mode,
    });
    if (input.cycle.mode === "live" && !cycleTariff.tariff) {
      return this.blockCycle(
        cycle,
        "BLOCKED",
        cycleTariff.reason ?? "TARIFF_MISSING",
        "Платный запуск заблокирован: нет подтверждённого актуального тарифа",
      );
    }
    const ledger = await BudgetLedger.create({
      store: this.store,
      settings,
      mode: input.cycle.mode,
      tariff: cycleTariff.tariff,
      tariffReason: cycleTariff.reason,
      cycleId: cycle.id,
      now: this.now,
    });

    const sourceFilter = filterAllowedSources({
      sources: input.allowedSources,
      competencyId: input.scope.competencyIds[0] ?? "",
      authority: this.authority,
    });
    if (sourceFilter.searchRequest || sourceFilter.accepted.length === 0) {
      const reason = sourceFilter.blockingReasons[0] ?? "SRC_NO_FRAGMENT";
      const now = nowIso(this.now);
      await saveStep(
        this.store,
        {
          cycleId: cycle.id,
          step: "source_filter",
          agent: "orchestrator",
          status: "blocked",
          attempt: 1,
          idempotencyKey: `${cycle.id}:source_filter`,
          inputHash: stableHash(input.allowedSources.map((source) => source.sourceId)),
          outputHash: null,
          startedAt: now,
          finishedAt: now,
          errorCode: reason,
          errorMessage: sourceFilter.issues.flatMap((issue) => issue.messages).join("; ") || "Нет разрешённого основания",
          metaJson: JSON.stringify({ issues: sourceFilter.issues, blockingReasons: sourceFilter.blockingReasons }),
        },
        this.now,
      );
      cycle.currentStep = "source_filter";
      const blocked = await this.blockCycle(
        cycle,
        "BLOCKED",
        reason,
        "Нет разрешённого основания: возвращён запрос на поиск источника",
      );
      blocked.blockingReasons = sourceFilter.blockingReasons.length > 0 ? sourceFilter.blockingReasons : [reason];
      return blocked;
    }

    const existingTaskVersionsForCycle = (await this.store.listAllTaskVersions()).filter((item) => item.cycleId === cycle.id);
    let taskVersionRecord = existingTaskVersionsForCycle.sort((a, b) => b.version - a.version)[0] ?? null;
    let objective = (await this.store.listObjectives(cycle.id))[0] ?? null;

    try {
      if (!taskVersionRecord) {
        await hooks?.beforeStep?.("generator", { cycleId: cycle.id, taskId: null, taskVersion: null });
        cycle.currentStep = "generator";
        cycle.updatedAt = nowIso(this.now);
        await this.store.saveCycle(cycle);
        const plannedVersion = 1;
        const prompt = buildGeneratorPrompt({ input, version: plannedVersion });
        const stepStarted = nowIso(this.now);
        let callResult;
        try {
          callResult = await callAgent({
            store: this.store,
            ledger,
            settings,
            transport: this.transport,
            cycle,
            prompt,
            step: "generator",
            agent: "generator",
            model: generatorModel ?? "fixture",
            objectiveId: null,
            taskId: null,
            taskVersion: plannedVersion,
            now: this.now,
          });
        } catch (error) {
          if (error instanceof CycleControlError) {
            cycle.status = error.code === "PAUSED" ? "PAUSED" : "STOPPED";
            cycle.updatedAt = nowIso(this.now);
            if (error.code === "STOPPED") cycle.finishedAt = nowIso(this.now);
            await this.store.saveCycle(cycle);
            return this.resultForCycle(cycle, [], [error.message], null);
          }
          if (error instanceof BudgetBlockedError) {
            const blocked = await this.blockCycle(cycle, "BLOCKED", error.code, error.message);
            blocked.issues = [`Шаг generator: ${error.message}`];
            blocked.cost = buildCostReport({
              usage: await this.store.listUsage({ cycleId: cycle.id }),
              acceptedTaskId: null,
              acceptedVersion: null,
              timezone: settings.timezone,
              now: this.now(),
              currency: settings.currency,
            });
            return blocked;
          }
          const code = errorCodeOf(error);
          const blocked = await this.blockCycle(cycle, "FAILED", "API_FAILURE", error instanceof Error ? error.message : "Сбой API");
          await saveStep(
            this.store,
            {
              cycleId: cycle.id,
              step: "generator",
              agent: "generator",
              status: "failed",
              attempt: 1,
              idempotencyKey: `${cycle.id}:generator`,
              inputHash: prompt.inputHash,
              outputHash: null,
              startedAt: stepStarted,
              finishedAt: nowIso(this.now),
              errorCode: code,
              errorMessage: error instanceof Error ? error.message : "Сбой API",
              metaJson: JSON.stringify({ retriesExhausted: true }),
            },
            this.now,
          );
          blocked.cost = buildCostReport({
            usage: await this.store.listUsage({ cycleId: cycle.id }),
            acceptedTaskId: null,
            acceptedVersion: null,
            timezone: settings.timezone,
            now: this.now(),
            currency: settings.currency,
          });
          return blocked;
        }

        let raw: unknown;
        try {
          raw = parseJsonObject(callResult.content);
        } catch (error) {
          await saveStep(
            this.store,
            {
              cycleId: cycle.id,
              step: "generator",
              agent: "generator",
              status: "failed",
              attempt: callResult.attempts,
              idempotencyKey: `${cycle.id}:generator`,
              inputHash: prompt.inputHash,
              outputHash: null,
              startedAt: stepStarted,
              finishedAt: nowIso(this.now),
              errorCode: "SCHEMA_INVALID",
              errorMessage: error instanceof Error ? error.message : "Не JSON",
              metaJson: JSON.stringify({ attempts: callResult.attempts }),
            },
            this.now,
          );
          return this.blockCycle(cycle, "BLOCKED", "SCHEMA_INVALID", error instanceof Error ? error.message : "Ответ генератора не JSON");
        }
        const validation = validateGeneratorOutput({
          raw,
          input,
          authority: this.authority,
          tracked: this.tracked,
        });
        if (!validation.valid || !validation.parsed) {
          const reason = validation.blockingReasons.find((item) =>
            ["SCHEMA_INVALID", "LEAK_ANSWER", "SAFETY_FAIL", "ACCESSIBILITY_FAIL", "SRC_NOT_ALLOWED", "SRC_DISCOVERY_ONLY", "SRC_NO_FRAGMENT", "SRC_NO_ACCEPTED_DECISION"].includes(item),
          ) ?? validation.blockingReasons[0] ?? "SCHEMA_INVALID";
          await saveStep(
            this.store,
            {
              cycleId: cycle.id,
              step: "generator",
              agent: "generator",
              status: "failed",
              attempt: callResult.attempts,
              idempotencyKey: `${cycle.id}:generator`,
              inputHash: prompt.inputHash,
              outputHash: null,
              startedAt: stepStarted,
              finishedAt: nowIso(this.now),
              errorCode: reason,
              errorMessage: validation.issues.join("; "),
              metaJson: JSON.stringify({ blockingReasons: validation.blockingReasons, issues: validation.issues }),
            },
            this.now,
          );
          const blocked = await this.blockCycle(cycle, "BLOCKED", reason, validation.issues.join("; ") || "Ответ генератора не прошёл проверку");
          blocked.blockingReasons = validation.blockingReasons;
          blocked.issues = validation.issues;
          blocked.cost = buildCostReport({
            usage: await this.store.listUsage({ cycleId: cycle.id }),
            acceptedTaskId: null,
            acceptedVersion: null,
            timezone: settings.timezone,
            now: this.now(),
            currency: settings.currency,
          });
          return blocked;
        }

        const output = validation.parsed;
        if (
          output.run.runId !== input.cycle.runId ||
          output.run.snapshot.modelVersion !== input.cycle.snapshot.modelVersion ||
          output.run.snapshot.competenciesVersion !== input.cycle.snapshot.competenciesVersion ||
          output.run.snapshot.registryVersion !== input.cycle.snapshot.registryVersion ||
          output.run.snapshot.reviewVersion !== input.cycle.snapshot.reviewVersion ||
          output.run.snapshot.releaseId !== input.cycle.snapshot.releaseId
        ) {
          return this.blockCycle(cycle, "BLOCKED", "SCHEMA_INVALID", "Run/снимок ответа не совпадает со входом");
        }

        const existingObjective = await this.store.findObjectiveBySemanticKey(cycle.semanticKey);
        let detectedDependencyChange = false;
        let mergedContextIds: string[] = [];
        const allVersionsForTaskBefore = await this.store.listTaskVersions(output.task.taskId);
        const previousTaskVersion = allVersionsForTaskBefore.at(-1);
        const previousDraft = previousTaskVersion ? (JSON.parse(previousTaskVersion.payloadJson) as GeneratorOutput) : null;
        let materiallyDifferent = false;
        if (existingObjective) {
          const merge = mergeObjectiveVariants(existingObjective, output);
          mergedContextIds = merge.addedContextIds;
          const oldPayload = JSON.parse(existingObjective.payloadJson) as GeneratorOutput["objective"];
          if (
            oldPayload.descriptorText !== output.objective.descriptorText ||
            JSON.stringify(oldPayload.sourceEvidence) !== JSON.stringify(output.objective.sourceEvidence)
          ) {
            detectedDependencyChange = true;
            if (!output.objective.blockingReasons.includes("DEPENDENCY_CHANGED")) {
              output.objective.blockingReasons.push("DEPENDENCY_CHANGED");
            }
          }
          if (previousDraft) {
            materiallyDifferent =
              JSON.stringify(previousDraft.task.criteria) !== JSON.stringify(output.task.criteria) ||
              previousDraft.objective.observableAction !== output.objective.observableAction ||
              previousDraft.objective.conditions !== output.objective.conditions ||
              previousDraft.task.conditionPublic !== output.task.conditionPublic;
          }
          if (merge.changed || detectedDependencyChange) {
            const nextObjectivePayload = merge.changed
              ? merge.payload
              : { ...(output.objective as unknown as Record<string, unknown>) };
            if (!merge.changed) {
              (nextObjectivePayload as Record<string, unknown>).professionVariants = oldPayload.professionVariants;
            }
            existingObjective.payloadJson = JSON.stringify(nextObjectivePayload);
            existingObjective.updatedAt = nowIso(this.now);
            existingObjective.status = output.objective.status;
            await this.store.updateObjective(existingObjective);
          }
          objective = existingObjective;
        } else {
          objective = buildObjectiveRecord({
            cycle,
            input,
            output,
            semanticKey: cycle.semanticKey,
            contentHash: cycle.contentHash,
            nowIso: nowIso(this.now),
          });
          await this.store.saveObjective(objective);
        }

        const allVersionsForTask = allVersionsForTaskBefore;
        const maxVersion = allVersionsForTask.reduce((max, item) => Math.max(max, item.version), 0);
        const shouldCreateTaskVersion =
          !existingObjective ||
          mergedContextIds.length > 0 ||
          maxVersion === 0 ||
          input.scope.forceReReview ||
          detectedDependencyChange ||
          materiallyDifferent;
        if (shouldCreateTaskVersion) {
          const nextVersion = maxVersion + 1;
          output.task.version = nextVersion;
          if (mergedContextIds.length > 0) {
            const preferredVariant =
              output.objective.professionVariants.find((variant) => variant.professionId === input.scope.professionId) ??
              output.objective.professionVariants[0];
            if (preferredVariant) output.task.contextId = preferredVariant.contextId;
          }
          const taskContentHash = stableHash({
            objectiveId: output.objective.objectiveId,
            contextId: output.task.contextId,
            task: output.task,
            evidence: output.objective.sourceEvidence,
          });
          taskVersionRecord = {
            id: newId("taskver"),
            taskId: output.task.taskId,
            version: nextVersion,
            cycleId: cycle.id,
            objectiveId: output.objective.objectiveId,
            professionId: input.scope.professionId,
            contextId: output.task.contextId,
            status: detectedDependencyChange ? "needs_recheck" : "needs_review",
            schemaVersion: output.schemaVersion,
            contentHash: taskContentHash,
            conditionPublic: output.task.conditionPublic,
            answerKeyJson: JSON.stringify(output.task.answerKey),
            payloadJson: JSON.stringify(output),
            authorType: "generator",
            authorId: "generator-agent",
            changeReason: detectedDependencyChange
              ? "DEPENDENCY_CHANGED"
              : materiallyDifferent
                ? "DIFFERENT_CRITERIA"
                : null,
            sourceVersionId: allVersionsForTask.length > 0 ? allVersionsForTask[allVersionsForTask.length - 1]?.id ?? null : null,
            createdAt: nowIso(this.now),
          };
          await updateUsageTaskIdentity(this.store, cycle.id, callResult.usageIds, output.task.taskId, nextVersion);
          await this.store.saveTaskVersion(taskVersionRecord);
        } else {
          await updateUsageTaskIdentity(this.store, cycle.id, callResult.usageIds, output.task.taskId, 1);
        }
        await saveStep(
          this.store,
          {
            cycleId: cycle.id,
            step: "generator",
            agent: "generator",
            status: "succeeded",
            attempt: callResult.attempts,
            idempotencyKey: `${cycle.id}:generator`,
            inputHash: prompt.inputHash,
            outputHash: taskVersionRecord?.contentHash ?? null,
            startedAt: stepStarted,
            finishedAt: nowIso(this.now),
            errorCode: null,
            errorMessage: null,
            metaJson: JSON.stringify({
              blockingReasons: validation.blockingReasons,
              issues: validation.issues,
              dependencyChanged: detectedDependencyChange,
              mergedContextIds,
              taskId: output.task.taskId,
              taskVersion: taskVersionRecord?.version ?? null,
            }),
          },
          this.now,
        );
        if (detectedDependencyChange && taskVersionRecord) {
          await this.store.setTaskVersionStatus(taskVersionRecord.taskId, taskVersionRecord.version, "needs_recheck");
        }
      }

      if (!taskVersionRecord || !objective) {
        return this.blockCycle(cycle, "BLOCKED", "SCHEMA_INVALID", "Нет сохранённой версии задания");
      }

      const existingReviews = await this.store.listReviews(taskVersionRecord.taskId);
      const reviewForVersion = existingReviews.find((item) => item.taskVersion === taskVersionRecord?.version) ?? null;
      if (!reviewForVersion) {
        await hooks?.beforeStep?.("methodologist_own", {
          cycleId: cycle.id,
          taskId: taskVersionRecord.taskId,
          taskVersion: taskVersionRecord.version,
        });
        const draft = JSON.parse(taskVersionRecord.payloadJson) as GeneratorOutput;
        const objectiveBlockers = new Set<BlockingReasonCode>(
          (await this.store.findObjectiveBySemanticKey(cycle.semanticKey))?.payloadJson
            ? ((JSON.parse((await this.store.findObjectiveBySemanticKey(cycle.semanticKey))?.payloadJson ?? "{}") as GeneratorOutput["objective"]).blockingReasons as BlockingReasonCode[])
            : [],
        );
        const ownPrompt = buildMethodologistOwnPrompt({ input, draft });
        const ownStarted = nowIso(this.now);
        let ownCall;
        cycle.currentStep = "methodologist_own";
        await this.store.saveCycle(cycle);
        try {
          ownCall = await callAgent({
            store: this.store,
            ledger,
            settings,
            transport: this.transport,
            cycle,
            prompt: ownPrompt,
            step: "methodologist_own",
            agent: "methodologist",
            model: modelForCall(methodologistConfig, input.cycle.mode) ?? "fixture",
            objectiveId: objective.objectiveId,
            taskId: taskVersionRecord.taskId,
            taskVersion: taskVersionRecord.version,
            now: this.now,
          });
        } catch (error) {
          if (error instanceof CycleControlError) {
            cycle.status = error.code === "PAUSED" ? "PAUSED" : "STOPPED";
            cycle.updatedAt = nowIso(this.now);
            if (error.code === "STOPPED") cycle.finishedAt = nowIso(this.now);
            await this.store.saveCycle(cycle);
            return this.resultForCycle(cycle, [...objectiveBlockers], [error.message], null);
          }
          const code = error instanceof BudgetBlockedError ? error.code : "API_FAILURE";
          const status = error instanceof BudgetBlockedError ? "BLOCKED" : "FAILED";
          const blocked = await this.blockCycle(cycle, status, code, error instanceof Error ? error.message : "Сбой API");
          await saveStep(
            this.store,
            {
              cycleId: cycle.id,
              step: "methodologist_own",
              agent: "methodologist",
              status: "failed",
              attempt: 1,
              idempotencyKey: `${cycle.id}:methodologist_own:${taskVersionRecord.version}`,
              inputHash: ownPrompt.inputHash,
              outputHash: null,
              startedAt: ownStarted,
              finishedAt: nowIso(this.now),
              errorCode: errorCodeOf(error),
              errorMessage: error instanceof Error ? error.message : "Сбой API",
              metaJson: JSON.stringify({ step: "methodologist_own" }),
            },
            this.now,
          );
          blocked.cost = buildCostReport({
            usage: await this.store.listUsage({ cycleId: cycle.id }),
            acceptedTaskId: taskVersionRecord?.taskId ?? null,
            acceptedVersion: taskVersionRecord?.version ?? null,
            timezone: settings.timezone,
            now: this.now(),
            currency: settings.currency,
          });
          return blocked;
        }
        let ownParsed;
        try {
          ownParsed = methodologistOwnSolutionSchema.parse(parseJsonObject(ownCall.content));
        } catch (error) {
          await saveStep(
            this.store,
            {
              cycleId: cycle.id,
              step: "methodologist_own",
              agent: "methodologist",
              status: "failed",
              attempt: ownCall.attempts,
              idempotencyKey: `${cycle.id}:methodologist_own:${taskVersionRecord.version}`,
              inputHash: ownPrompt.inputHash,
              outputHash: null,
              startedAt: ownStarted,
              finishedAt: nowIso(this.now),
              errorCode: "SCHEMA_INVALID",
              errorMessage: error instanceof Error ? error.message : "Невалидный ответ методолога",
              metaJson: JSON.stringify({}),
            },
            this.now,
          );
          return this.blockCycle(cycle, "BLOCKED", "SCHEMA_INVALID", "Методолог вернул невалидное собственное решение");
        }
        await saveStep(
          this.store,
          {
            cycleId: cycle.id,
            step: "methodologist_own",
            agent: "methodologist",
            status: "succeeded",
            attempt: ownCall.attempts,
            idempotencyKey: `${cycle.id}:methodologist_own:${taskVersionRecord.version}`,
            inputHash: ownPrompt.inputHash,
            outputHash: stableHash(ownParsed),
            startedAt: ownStarted,
            finishedAt: nowIso(this.now),
            errorCode: null,
            errorMessage: null,
            metaJson: JSON.stringify({ blind: true }),
          },
          this.now,
        );

        await hooks?.beforeStep?.("methodologist_compare", {
          cycleId: cycle.id,
          taskId: taskVersionRecord.taskId,
          taskVersion: taskVersionRecord.version,
        });
        cycle.currentStep = "methodologist_compare";
        await this.store.saveCycle(cycle);
        const reviewId = `REVIEW-${cycle.runId}-${taskVersionRecord.version}`;
        const comparePrompt = buildMethodologistComparePrompt({
          input,
          draft,
          ownSolution: ownParsed.ownSolution,
          reviewId,
        });
        const compareStarted = nowIso(this.now);
        let compareCall;
        try {
          compareCall = await callAgent({
            store: this.store,
            ledger,
            settings,
            transport: this.transport,
            cycle,
            prompt: comparePrompt,
            step: "methodologist_compare",
            agent: "methodologist",
            model: modelForCall(methodologistConfig, input.cycle.mode) ?? "fixture",
            objectiveId: objective.objectiveId,
            taskId: taskVersionRecord.taskId,
            taskVersion: taskVersionRecord.version,
            now: this.now,
          });
        } catch (error) {
          if (error instanceof CycleControlError) {
            cycle.status = error.code === "PAUSED" ? "PAUSED" : "STOPPED";
            cycle.updatedAt = nowIso(this.now);
            if (error.code === "STOPPED") cycle.finishedAt = nowIso(this.now);
            await this.store.saveCycle(cycle);
            return this.resultForCycle(cycle, [...objectiveBlockers], [error.message], null);
          }
          const code = error instanceof BudgetBlockedError ? error.code : "API_FAILURE";
          const status = error instanceof BudgetBlockedError ? "BLOCKED" : "FAILED";
          const blocked = await this.blockCycle(cycle, status, code, error instanceof Error ? error.message : "Сбой API");
          await saveStep(
            this.store,
            {
              cycleId: cycle.id,
              step: "methodologist_compare",
              agent: "methodologist",
              status: "failed",
              attempt: 1,
              idempotencyKey: `${cycle.id}:methodologist_compare:${taskVersionRecord.version}`,
              inputHash: comparePrompt.inputHash,
              outputHash: null,
              startedAt: compareStarted,
              finishedAt: nowIso(this.now),
              errorCode: errorCodeOf(error),
              errorMessage: error instanceof Error ? error.message : "Сбой API",
              metaJson: JSON.stringify({ step: "methodologist_compare" }),
            },
            this.now,
          );
          blocked.cost = buildCostReport({
            usage: await this.store.listUsage({ cycleId: cycle.id }),
            acceptedTaskId: taskVersionRecord?.taskId ?? null,
            acceptedVersion: taskVersionRecord?.version ?? null,
            timezone: settings.timezone,
            now: this.now(),
            currency: settings.currency,
          });
          return blocked;
        }
        let rawReview: unknown;
        try {
          rawReview = parseJsonObject(compareCall.content);
        } catch (error) {
          await saveStep(
            this.store,
            {
              cycleId: cycle.id,
              step: "methodologist_compare",
              agent: "methodologist",
              status: "failed",
              attempt: compareCall.attempts,
              idempotencyKey: `${cycle.id}:methodologist_compare:${taskVersionRecord.version}`,
              inputHash: comparePrompt.inputHash,
              outputHash: null,
              startedAt: compareStarted,
              finishedAt: nowIso(this.now),
              errorCode: "SCHEMA_INVALID",
              errorMessage: error instanceof Error ? error.message : "Не JSON",
              metaJson: JSON.stringify({}),
            },
            this.now,
          );
          return this.blockCycle(cycle, "BLOCKED", "SCHEMA_INVALID", "Заключение методолога не JSON");
        }
        const validation = validateMethodologistReview({
          raw: rawReview,
          objectiveCriteria: draft.objective.criteria,
          ownSolution: ownParsed.ownSolution,
          openCase: Boolean(input.entities.openCase) || draft.objective.competencyId === "ux-wireframes",
        });
        if (!validation.schemaValid || !validation.review) {
          await saveStep(
            this.store,
            {
              cycleId: cycle.id,
              step: "methodologist_compare",
              agent: "methodologist",
              status: "failed",
              attempt: compareCall.attempts,
              idempotencyKey: `${cycle.id}:methodologist_compare:${taskVersionRecord.version}`,
              inputHash: comparePrompt.inputHash,
              outputHash: null,
              startedAt: compareStarted,
              finishedAt: nowIso(this.now),
              errorCode: "SCHEMA_INVALID",
              errorMessage: validation.issues.join("; "),
              metaJson: JSON.stringify({ issues: validation.issues }),
            },
            this.now,
          );
          const blocked = await this.blockCycle(cycle, "BLOCKED", "SCHEMA_INVALID", validation.issues.join("; ") || "Невалидное заключение методолога");
          blocked.issues = validation.issues;
          return blocked;
        }
        const review = validation.review;
        const reviewRecord: ReviewRecord = {
          id: newId("review"),
          reviewId: review.reviewId,
          taskVersionId: taskVersionRecord.id,
          taskId: taskVersionRecord.taskId,
          taskVersion: taskVersionRecord.version,
          cycleId: cycle.id,
          independent: review.independent,
          separateSession: review.separateSession,
          authorSelfAssessmentVisible: review.authorSelfAssessmentVisible,
          reviewerModel: compareCall.response.model ?? modelForCall(methodologistConfig, input.cycle.mode) ?? "fixture",
          promptVersion: `${LEARNING_METHODOLOGIST_OWN_PROMPT_VERSION}+${LEARNING_METHODOLOGIST_COMPARE_PROMPT_VERSION}`,
          verdict: review.verdict,
          perCriterionJson: JSON.stringify(review.perCriterion),
          answerChecksJson: JSON.stringify(review.answerChecks),
          requiredChangesJson: JSON.stringify(review.requiredChanges),
          blockingReasonsJson: JSON.stringify(reviewReviewBlocking(review, objectiveBlockers)),
          disputedInterpretation: review.disputedInterpretation,
          ownSolution: ownParsed.ownSolution,
          payloadJson: JSON.stringify(review),
          createdAt: nowIso(this.now),
        };
        await this.store.saveReview(reviewRecord);
        await this.store.setTaskVersionStatus(
          taskVersionRecord.taskId,
          taskVersionRecord.version,
          taskVersionStatusForVerdict(review.verdict),
        );
        if (objective) {
          const payload = JSON.parse(objective.payloadJson) as Record<string, unknown>;
          payload.status = objectiveStatusForVerdict(review.verdict);
          objective.payloadJson = JSON.stringify(payload);
          objective.status = objectiveStatusForVerdict(review.verdict);
          objective.updatedAt = nowIso(this.now);
          await this.store.updateObjective(objective);
        }
        await saveStep(
          this.store,
          {
            cycleId: cycle.id,
            step: "methodologist_compare",
            agent: "methodologist",
            status: "succeeded",
            attempt: compareCall.attempts,
            idempotencyKey: `${cycle.id}:methodologist_compare:${taskVersionRecord.version}`,
            inputHash: comparePrompt.inputHash,
            outputHash: stableHash(review),
            startedAt: compareStarted,
            finishedAt: nowIso(this.now),
            errorCode: null,
            errorMessage: null,
            metaJson: JSON.stringify({ verdict: review.verdict, issues: validation.issues }),
          },
          this.now,
        );
        cycle.status = review.verdict === "accept_pilot" ? "COMPLETED" : "AWAITING_REVIEW";
        cycle.finishedAt = nowIso(this.now);
        cycle.updatedAt = nowIso(this.now);
        cycle.lastErrorCode =
          review.verdict === "revise"
            ? "METHODOLOGIST_REVISE"
            : review.verdict === "reject"
              ? "METHODOLOGIST_REJECT"
              : review.verdict === "send_to_human"
                ? "METHODOLOGIST_SEND_HUMAN"
                : cycle.lastErrorCode;
        await this.store.saveCycle(cycle);
        const cost = buildCostReport({
          usage: await this.store.listUsage({ cycleId: cycle.id }),
          acceptedTaskId: taskVersionRecord.taskId,
          acceptedVersion: taskVersionRecord.version,
          timezone: settings.timezone,
          now: this.now(),
          currency: settings.currency,
        });
        return {
          status: cycle.status,
          cycleId: cycle.id,
          taskId: taskVersionRecord.taskId,
          taskVersion: taskVersionRecord.version,
          objectiveId: objective.objectiveId,
          verdict: review.verdict,
          blockingReasons: reviewReviewBlocking(review, objectiveBlockers),
          issues: validation.issues,
          skipped: null,
          transportCalls: 3,
          cost,
        };
      }

      const reviewRecord = reviewForVersion;
      const review = JSON.parse(reviewRecord.payloadJson) as MethodologistReview;
      const objectiveBlockers = new Set<BlockingReasonCode>(
        ((JSON.parse(objective.payloadJson) as GeneratorOutput["objective"]).blockingReasons as BlockingReasonCode[]) ?? [],
      );
      const cost = buildCostReport({
        usage: await this.store.listUsage({ cycleId: cycle.id }),
        acceptedTaskId: taskVersionRecord.taskId,
        acceptedVersion: taskVersionRecord.version,
        timezone: settings.timezone,
        now: this.now(),
        currency: settings.currency,
      });
      return {
        status: cycle.status,
        cycleId: cycle.id,
        taskId: taskVersionRecord.taskId,
        taskVersion: taskVersionRecord.version,
        objectiveId: objective.objectiveId,
        verdict: review.verdict,
        blockingReasons: reviewReviewBlocking(review, objectiveBlockers),
        issues: [],
        skipped: null,
        transportCalls: 0,
        cost,
      };
    } catch (error) {
      if (error instanceof CycleControlError) {
        cycle.status = error.code === "PAUSED" ? "PAUSED" : "STOPPED";
        cycle.updatedAt = nowIso(this.now);
        if (error.code === "STOPPED") cycle.finishedAt = nowIso(this.now);
        await this.store.saveCycle(cycle);
        return this.resultForCycle(cycle, [], [error.message], null);
      }
      const blocked = await this.blockCycle(
        cycle,
        "FAILED",
        "API_FAILURE",
        error instanceof Error ? error.message : "Непредвиденный сбой цикла",
      );
      blocked.issues = [error instanceof Error ? error.message : "Непредвиденный сбой цикла"];
      return blocked;
    }
  }

  private resultForCycle(
    cycle: CycleRecord,
    blockingReasons: BlockingReasonCode[],
    issues: string[],
    verdict: string | null,
  ): CycleRunResult {
    return {
      status: cycle.status,
      cycleId: cycle.id,
      taskId: null,
      taskVersion: null,
      objectiveId: null,
      verdict,
      blockingReasons,
      issues,
      skipped: null,
      transportCalls: 0,
      cost: null,
    };
  }

  async pauseCycle(cycleId: string, actor: { id?: string | null; email: string }, reason: string): Promise<CycleRecord> {
    const cycle = await this.store.getCycle(cycleId);
    if (!cycle) throw new Error("Цикл не найден");
    cycle.pauseRequested = true;
    cycle.status = "PAUSED";
    cycle.updatedAt = nowIso(this.now);
    await this.store.saveCycle(cycle);
    await appendAudit(
      this.store,
      {
        actorId: actor.id ?? null,
        actorEmail: actor.email,
        action: "learning.cycle.pause",
        targetType: "LearningCycle",
        targetId: cycleId,
        reason,
      },
      this.now,
    );
    return cycle;
  }

  async stopCycle(cycleId: string, actor: { id?: string | null; email: string }, reason: string): Promise<CycleRecord> {
    const cycle = await this.store.getCycle(cycleId);
    if (!cycle) throw new Error("Цикл не найден");
    cycle.stopRequested = true;
    cycle.status = "STOPPED";
    cycle.finishedAt = nowIso(this.now);
    cycle.updatedAt = nowIso(this.now);
    await this.store.saveCycle(cycle);
    await appendAudit(
      this.store,
      {
        actorId: actor.id ?? null,
        actorEmail: actor.email,
        action: "learning.cycle.stop",
        targetType: "LearningCycle",
        targetId: cycleId,
        reason,
      },
      this.now,
    );
    return cycle;
  }

  async resumeCycle(cycleId: string, actor: { id?: string | null; email: string }, options: { transport?: LearningTransport; hooks?: CycleHooks } = {}): Promise<CycleRunResult> {
    const original = await this.store.getCycle(cycleId);
    if (!original) throw new Error("Цикл не найден");
    if (original.stopRequested) throw new Error("Остановленный цикл не возобновляется");
    original.pauseRequested = false;
    original.status = "RUNNING";
    original.updatedAt = nowIso(this.now);
    await this.store.saveCycle(original);
    await appendAudit(
      this.store,
      {
        actorId: actor.id ?? null,
        actorEmail: actor.email,
        action: "learning.cycle.resume",
        targetType: "LearningCycle",
        targetId: cycleId,
        reason: "Продолжение с сохранённого шага",
      },
      this.now,
    );
    if (options.transport) {
      const resumedEngine = new LearningEngine({
        store: this.store,
        transport: options.transport,
        authority: this.authority,
        tracked: this.tracked,
        now: this.now,
      });
      return resumedEngine.processCyclePublic(cycleId, options.hooks);
    }
    return this.processCyclePublic(cycleId, options.hooks);
  }

  async processCyclePublic(cycleId: string, hooks?: CycleHooks): Promise<CycleRunResult> {
    return this.processCycle(cycleId, hooks);
  }

  async retryFailedStep(cycleId: string, actor: { id?: string | null; email: string }, options: { transport?: LearningTransport; hooks?: CycleHooks } = {}): Promise<CycleRunResult> {
    const cycle = await this.store.getCycle(cycleId);
    if (!cycle) throw new Error("Цикл не найден");
    if (cycle.stopRequested || cycle.status === "STOPPED") {
      return {
        ...this.resultForCycle(cycle, [], ["Остановленный цикл нельзя продолжить как повтор"], null),
        status: "STOPPED",
      };
    }
    cycle.pauseRequested = false;
    cycle.lastErrorCode = null;
    cycle.lastErrorMessage = null;
    cycle.status = "RUNNING";
    cycle.finishedAt = null;
    cycle.updatedAt = nowIso(this.now);
    await this.store.saveCycle(cycle);
    await appendAudit(
      this.store,
      {
        actorId: actor.id ?? null,
        actorEmail: actor.email,
        action: "learning.cycle.retry",
        targetType: "LearningCycle",
        targetId: cycleId,
        reason: "Повтор шага после ошибки",
      },
      this.now,
    );
    if (options.transport) {
      const retriedEngine = new LearningEngine({
        store: this.store,
        transport: options.transport,
        authority: this.authority,
        tracked: this.tracked,
        now: this.now,
      });
      return retriedEngine.processCyclePublic(cycleId, options.hooks);
    }
    return this.processCyclePublic(cycleId, options.hooks);
  }

  async reviseTask(params: {
    taskId: string;
    taskVersion: number;
    feedback: string;
    cycleId?: string;
    actor?: { id?: string | null; email: string };
    transport?: LearningTransport;
  }): Promise<CycleRunResult> {
    const taskVersion = await this.store.getTaskVersion(params.taskId, params.taskVersion);
    if (!taskVersion) throw new Error("Версия задания не найдена");
    const cycle = await this.store.getCycle(taskVersion.cycleId);
    if (!cycle) throw new Error("Цикл версии не найден");
    const input = JSON.parse(cycle.inputJson) as LearningInput;
    const settingsRecord = await this.store.getSettings();
    const settings = resolveEffectiveSettings(settingsRecord, input);
    if (cycle.stopRequested || cycle.status === "STOPPED") {
      return { ...this.resultForCycle(cycle, [], ["Остановленный цикл нельзя дорабатывать"], null), status: "STOPPED" };
    }
    if (livePolicyBlocks(input, settings)) {
      return this.blockCycle(cycle, "BLOCKED", "NO_BUDGET", "Платный запуск заблокирован политикой: live-режим не подтверждён");
    }
    if (input.cycle.mode === "live") {
      const unsupported = unsupportedLiveSettings(settings);
      if (unsupported.length > 0) return this.blockCycle(cycle, "BLOCKED", "UNSUPPORTED_SETTING", unsupported.join("; "));
    }
    const versions = await this.store.listTaskVersions(params.taskId);
    const revisionsCount = versions.filter((item) => item.version > 1).length;
    if (revisionsCount >= settings.maxRevisionsPerTask) {
      const blocked = await this.blockCycle(
        cycle,
        "BLOCKED",
        "REVISION_LIMIT",
        `Достигнут лимит доработок на задание: ${settings.maxRevisionsPerTask}`,
      );
      return blocked;
    }
    const transport = params.transport ?? this.transport;
    const engine = params.transport
      ? new LearningEngine({ store: this.store, transport, authority: this.authority, tracked: this.tracked, now: this.now })
      : this;
    const draft = JSON.parse(taskVersion.payloadJson) as GeneratorOutput;
    const nextVersion = versions.reduce((max, item) => Math.max(max, item.version), 0) + 1;
    const prompt = buildRevisionPrompt({ input, previous: draft, feedback: params.feedback, version: nextVersion });
    const agentRecords = await this.store.listAgentConfigs();
    const generatorConfig = pickAgentRecord(agentRecords, "generator");
    const generatorModel = modelForCall(generatorConfig, input.cycle.mode) ?? "fixture";
    const tariffResolution = resolveTariffForAgent({
      tariffs: await this.store.listTariffs(),
      settings,
      model: generatorModel,
      at: this.now(),
      mode: input.cycle.mode,
    });
    const ledger = await BudgetLedger.create({
      store: this.store,
      settings,
      mode: input.cycle.mode,
      tariff: tariffResolution.tariff,
      tariffReason: tariffResolution.reason,
      cycleId: cycle.id,
      now: this.now,
    });
    cycle.status = "RUNNING";
    cycle.currentStep = "generator_revision";
    cycle.updatedAt = nowIso(this.now);
    await this.store.saveCycle(cycle);
    let callResult;
    const stepStarted = nowIso(this.now);
    try {
      callResult = await engine.callAgentPublic({
        ledger,
        settings,
        cycle,
        prompt,
        step: `generator_revision_v${nextVersion}`,
        agent: "generator",
        model: generatorModel,
        objectiveId: taskVersion.objectiveId,
        taskId: params.taskId,
        taskVersion: nextVersion,
      });
    } catch (error) {
      const code = error instanceof BudgetBlockedError ? error.code : errorCodeOf(error);
      const blocked = await this.blockCycle(cycle, "FAILED", code, error instanceof Error ? error.message : "Сбой доработки");
      await saveStep(
        this.store,
        {
          cycleId: cycle.id,
          step: `generator_revision_v${nextVersion}`,
          agent: "generator",
          status: "failed",
          attempt: 1,
          idempotencyKey: `${cycle.id}:revision:${nextVersion}`,
          inputHash: prompt.inputHash,
          outputHash: null,
          startedAt: stepStarted,
          finishedAt: nowIso(this.now),
          errorCode: errorCodeOf(error),
          errorMessage: error instanceof Error ? error.message : "Сбой",
          metaJson: JSON.stringify({ feedback: params.feedback }),
        },
        this.now,
      );
      return blocked;
    }
    let raw: unknown;
    try {
      raw = parseJsonObject(callResult.content);
    } catch {
      return this.blockCycle(cycle, "BLOCKED", "SCHEMA_INVALID", "Доработка вернула не JSON");
    }
    const validation = validateGeneratorOutput({ raw, input, authority: this.authority, tracked: this.tracked });
    if (!validation.valid || !validation.parsed) {
      const reason = validation.blockingReasons[0] ?? "SCHEMA_INVALID";
      return this.blockCycle(cycle, "BLOCKED", reason, validation.issues.join("; ") || "Доработка не прошла проверку");
    }
    const output = validation.parsed;
    output.task.version = nextVersion;
    output.task.taskId = params.taskId;
    const newRecord: TaskVersionRecord = {
      id: newId("taskver"),
      taskId: params.taskId,
      version: nextVersion,
      cycleId: cycle.id,
      objectiveId: taskVersion.objectiveId,
      professionId: taskVersion.professionId,
      contextId: output.task.contextId,
      status: "needs_review",
      schemaVersion: output.schemaVersion,
      contentHash: stableHash({ task: output.task, evidence: output.objective.sourceEvidence }),
      conditionPublic: output.task.conditionPublic,
      answerKeyJson: JSON.stringify(output.task.answerKey),
      payloadJson: JSON.stringify(output),
      authorType: "generator",
      authorId: "generator-agent",
      changeReason: params.feedback,
      sourceVersionId: taskVersion.id,
      createdAt: nowIso(this.now),
    };
    await this.store.saveTaskVersion(newRecord);
    await saveStep(
      this.store,
      {
        cycleId: cycle.id,
        step: `generator_revision_v${nextVersion}`,
        agent: "generator",
        status: "succeeded",
        attempt: callResult.attempts,
        idempotencyKey: `${cycle.id}:revision:${nextVersion}`,
        inputHash: prompt.inputHash,
        outputHash: newRecord.contentHash,
        startedAt: stepStarted,
        finishedAt: nowIso(this.now),
        errorCode: null,
        errorMessage: null,
        metaJson: JSON.stringify({ feedback: params.feedback, newVersion: nextVersion }),
      },
      this.now,
    );
    if (params.actor) {
      await appendAudit(
        this.store,
        {
          actorId: params.actor.id ?? null,
          actorEmail: params.actor.email,
          action: "learning.task.revise",
          targetType: "LearningTaskVersion",
          targetId: `${params.taskId}@${nextVersion}`,
          reason: params.feedback,
        },
        this.now,
      );
    }
    try {
      // Новая версия возвращается на независимое ревью.
      return await this.reviewTaskVersion({
        taskId: newRecord.taskId,
        taskVersion: newRecord.version,
        cycle,
        input,
        settings,
        transport,
        agentRecords,
      });
    } catch (error) {
      const code = error instanceof BudgetBlockedError ? error.code : errorCodeOf(error);
      const status = error instanceof BudgetBlockedError ? "BLOCKED" : "FAILED";
      const blocked = await this.blockCycle(cycle, status, code, error instanceof Error ? error.message : "Сбой ревью доработки");
      await saveStep(
        this.store,
        {
          cycleId: cycle.id,
          step: "methodologist_review",
          agent: "methodologist",
          status: "failed",
          attempt: 1,
          idempotencyKey: `${cycle.id}:review:${newRecord.version}`,
          inputHash: null,
          outputHash: null,
          startedAt: nowIso(this.now),
          finishedAt: nowIso(this.now),
          errorCode: code,
          errorMessage: error instanceof Error ? error.message : "Сбой ревью",
          metaJson: JSON.stringify({ taskId: newRecord.taskId, taskVersion: newRecord.version }),
        },
        this.now,
      );
      return blocked;
    }
  }

  async reviewVersion(params: {
    taskId: string;
    taskVersion: number;
    transport?: LearningTransport;
  }): Promise<CycleRunResult> {
    const record = await this.store.getTaskVersion(params.taskId, params.taskVersion);
    if (!record) throw new Error("Версия задания не найдена");
    const cycle = await this.store.getCycle(record.cycleId);
    if (!cycle) throw new Error("Цикл версии не найден");
    const input = JSON.parse(cycle.inputJson) as LearningInput;
    const settings = resolveEffectiveSettings(await this.store.getSettings(), input);
    if (cycle.stopRequested || cycle.status === "STOPPED") {
      return { ...this.resultForCycle(cycle, [], ["Остановленный цикл нельзя отправлять на ревью"], null), status: "STOPPED" };
    }
    if (livePolicyBlocks(input, settings)) {
      return this.blockCycle(cycle, "BLOCKED", "NO_BUDGET", "Платный запуск заблокирован политикой: live-режим не подтверждён");
    }
    if (input.cycle.mode === "live") {
      const unsupported = unsupportedLiveSettings(settings);
      if (unsupported.length > 0) return this.blockCycle(cycle, "BLOCKED", "UNSUPPORTED_SETTING", unsupported.join("; "));
    }
    const agentRecords = await this.store.listAgentConfigs();
    cycle.status = "RUNNING";
    cycle.updatedAt = nowIso(this.now);
    await this.store.saveCycle(cycle);
    try {
      return await this.reviewTaskVersion({
        taskId: params.taskId,
        taskVersion: params.taskVersion,
        cycle,
        input,
        settings,
        transport: params.transport ?? this.transport,
        agentRecords,
      });
    } catch (error) {
      const code = error instanceof BudgetBlockedError ? error.code : errorCodeOf(error);
      const status = error instanceof BudgetBlockedError ? "BLOCKED" : "FAILED";
      const blocked = await this.blockCycle(cycle, status, code, error instanceof Error ? error.message : "Сбой ревью");
      await saveStep(
        this.store,
        {
          cycleId: cycle.id,
          step: "methodologist_review",
          agent: "methodologist",
          status: "failed",
          attempt: 1,
          idempotencyKey: `${cycle.id}:review:${params.taskVersion}`,
          inputHash: null,
          outputHash: null,
          startedAt: nowIso(this.now),
          finishedAt: nowIso(this.now),
          errorCode: code,
          errorMessage: error instanceof Error ? error.message : "Сбой ревью",
          metaJson: JSON.stringify({ taskId: params.taskId, taskVersion: params.taskVersion }),
        },
        this.now,
      );
      return blocked;
    }
  }

  private async reviewTaskVersion(params: {
    taskId: string;
    taskVersion: number;
    cycle: CycleRecord;
    input: LearningInput;
    settings: OrchestrationSettings;
    transport: LearningTransport;
    agentRecords: AgentConfigRecord[];
  }): Promise<CycleRunResult> {
    const record = await this.store.getTaskVersion(params.taskId, params.taskVersion);
    if (!record) throw new Error("Версия для ревью не найдена");
    const draft = JSON.parse(record.payloadJson) as GeneratorOutput;
    const methodologistConfig = pickAgentRecord(params.agentRecords, "methodologist");
    const tariffResolution = resolveTariffForAgent({
      tariffs: await this.store.listTariffs(),
      settings: params.settings,
      model: modelForCall(methodologistConfig, params.input.cycle.mode) ?? "fixture",
      at: this.now(),
      mode: params.input.cycle.mode,
    });
    const ledger = await BudgetLedger.create({
      store: this.store,
      settings: params.settings,
      mode: params.input.cycle.mode,
      tariff: tariffResolution.tariff,
      tariffReason: tariffResolution.reason,
      cycleId: params.cycle.id,
      now: this.now,
    });
    const ownPrompt = buildMethodologistOwnPrompt({ input: params.input, draft });
    const ownCall = await callAgent({
      store: this.store,
      ledger,
      settings: params.settings,
      transport: params.transport,
      cycle: params.cycle,
      prompt: ownPrompt,
      step: "methodologist_own",
      agent: "methodologist",
      model: modelForCall(methodologistConfig, params.input.cycle.mode) ?? "fixture",
      objectiveId: record.objectiveId,
      taskId: params.taskId,
      taskVersion: params.taskVersion,
      now: this.now,
    });
    const ownParsed = methodologistOwnSolutionSchema.parse(parseJsonObject(ownCall.content));
    const comparePrompt = buildMethodologistComparePrompt({
      input: params.input,
      draft,
      ownSolution: ownParsed.ownSolution,
      reviewId: `REVIEW-${params.cycle.runId}-${params.taskVersion}`,
    });
    const compareCall = await callAgent({
      store: this.store,
      ledger,
      settings: params.settings,
      transport: params.transport,
      cycle: params.cycle,
      prompt: comparePrompt,
      step: "methodologist_compare",
      agent: "methodologist",
      model: modelForCall(methodologistConfig, params.input.cycle.mode) ?? "fixture",
      objectiveId: record.objectiveId,
      taskId: params.taskId,
      taskVersion: params.taskVersion,
      now: this.now,
    });
    const validation = validateMethodologistReview({
      raw: parseJsonObject(compareCall.content),
      objectiveCriteria: draft.objective.criteria,
      ownSolution: ownParsed.ownSolution,
      openCase: Boolean(params.input.entities.openCase) || draft.objective.competencyId === "ux-wireframes",
    });
    if (!validation.schemaValid || !validation.review) {
      return this.blockCycle(params.cycle, "BLOCKED", "SCHEMA_INVALID", validation.issues.join("; "));
    }
    const review = validation.review;
    const objective = (await this.store.listObjectives(params.cycle.id))[0];
    const objectiveBlockers = new Set<BlockingReasonCode>(
      objective ? ((JSON.parse(objective.payloadJson) as GeneratorOutput["objective"]).blockingReasons as BlockingReasonCode[]) : [],
    );
    const reviewRecord: ReviewRecord = {
      id: newId("review"),
      reviewId: review.reviewId,
      taskVersionId: record.id,
      taskId: params.taskId,
      taskVersion: params.taskVersion,
      cycleId: params.cycle.id,
      independent: review.independent,
      separateSession: review.separateSession,
      authorSelfAssessmentVisible: review.authorSelfAssessmentVisible,
      reviewerModel: compareCall.response.model ?? methodologistConfig.model ?? "fixture",
      promptVersion: `${LEARNING_METHODOLOGIST_OWN_PROMPT_VERSION}+${LEARNING_METHODOLOGIST_COMPARE_PROMPT_VERSION}`,
      verdict: review.verdict,
      perCriterionJson: JSON.stringify(review.perCriterion),
      answerChecksJson: JSON.stringify(review.answerChecks),
      requiredChangesJson: JSON.stringify(review.requiredChanges),
      blockingReasonsJson: JSON.stringify(reviewReviewBlocking(review, objectiveBlockers)),
      disputedInterpretation: review.disputedInterpretation,
      ownSolution: ownParsed.ownSolution,
      payloadJson: JSON.stringify(review),
      createdAt: nowIso(this.now),
    };
    await this.store.saveReview(reviewRecord);
    await this.store.setTaskVersionStatus(params.taskId, params.taskVersion, taskVersionStatusForVerdict(review.verdict));
    if (objective) {
      const payload = JSON.parse(objective.payloadJson) as Record<string, unknown>;
      payload.status = objectiveStatusForVerdict(review.verdict);
      objective.payloadJson = JSON.stringify(payload);
      objective.status = objectiveStatusForVerdict(review.verdict);
      objective.updatedAt = nowIso(this.now);
      await this.store.updateObjective(objective);
    }
    params.cycle.status = review.verdict === "accept_pilot" ? "COMPLETED" : "AWAITING_REVIEW";
    params.cycle.finishedAt = nowIso(this.now);
    params.cycle.updatedAt = nowIso(this.now);
    await this.store.saveCycle(params.cycle);
    return {
      status: params.cycle.status,
      cycleId: params.cycle.id,
      taskId: params.taskId,
      taskVersion: params.taskVersion,
      objectiveId: record.objectiveId,
      verdict: review.verdict,
      blockingReasons: reviewReviewBlocking(review, objectiveBlockers),
      issues: validation.issues,
      skipped: null,
      transportCalls: 2,
      cost: buildCostReport({
        usage: await this.store.listUsage({ cycleId: params.cycle.id }),
        acceptedTaskId: params.taskId,
        acceptedVersion: params.taskVersion,
        timezone: params.settings.timezone,
        now: this.now(),
        currency: params.settings.currency,
      }),
    };
  }

  async callAgentPublic(params: {
    ledger: BudgetLedger;
    settings: OrchestrationSettings;
    cycle: CycleRecord;
    prompt: LearningPrompt;
    step: string;
    agent: string;
    model: string | null;
    objectiveId: string | null;
    taskId: string | null;
    taskVersion: number | null;
  }): Promise<{ response: LearningChatResponse; content: string; attempts: number; usageIds: string[] }> {
    return callAgent({
      store: this.store,
      ledger: params.ledger,
      settings: params.settings,
      transport: this.transport,
      cycle: params.cycle,
      prompt: params.prompt,
      step: params.step,
      agent: params.agent,
      model: params.model ?? "fixture",
      objectiveId: params.objectiveId,
      taskId: params.taskId,
      taskVersion: params.taskVersion,
      now: this.now,
    });
  }

  async editDraftVersion(params: {
    taskId: string;
    baseVersion: number;
    edits: Record<string, unknown>;
    author: { id?: string | null; email: string };
    reason: string;
    now?: () => Date;
  }): Promise<{ ok: boolean; version: TaskVersionRecord | null; issues: string[]; blockingReasons: BlockingReasonCode[] }> {
    if (!params.reason.trim()) {
      return { ok: false, version: null, issues: ["Нужна причина изменения"], blockingReasons: ["SCHEMA_INVALID"] };
    }
    const base = await this.store.getTaskVersion(params.taskId, params.baseVersion);
    if (!base) return { ok: false, version: null, issues: ["Базовая версия не найдена"], blockingReasons: ["SCHEMA_INVALID"] };
    const cycle = await this.store.getCycle(base.cycleId);
    if (!cycle) return { ok: false, version: null, issues: ["Цикл не найден"], blockingReasons: ["SCHEMA_INVALID"] };
    const input = JSON.parse(cycle.inputJson) as LearningInput;
    const payload = JSON.parse(base.payloadJson) as GeneratorOutput;
    const versions = await this.store.listTaskVersions(params.taskId);
    const nextVersion = versions.reduce((max, item) => Math.max(max, item.version), 0) + 1;
    const edited = JSON.parse(JSON.stringify(payload)) as GeneratorOutput;
    const edits = params.edits;
    if (edits.task && typeof edits.task === "object") {
      Object.assign(edited.task, edits.task as Record<string, unknown>);
    }
    if (edits.objective && typeof edits.objective === "object") {
      Object.assign(edited.objective, edits.objective as Record<string, unknown>);
    }
    edited.task.version = nextVersion;
    edited.objective.review = null;
    const validation = validateGeneratorOutput({
      raw: edited,
      input,
      authority: this.authority,
      tracked: this.tracked,
    });
    if (!validation.valid || !validation.parsed) {
      return {
        ok: false,
        version: null,
        issues: validation.issues,
        blockingReasons: validation.blockingReasons,
      };
    }
    const output = validation.parsed;
    output.task.version = nextVersion;
    const record: TaskVersionRecord = {
      id: newId("taskver"),
      taskId: params.taskId,
      version: nextVersion,
      cycleId: base.cycleId,
      objectiveId: base.objectiveId,
      professionId: base.professionId,
      contextId: output.task.contextId,
      status: "needs_review",
      schemaVersion: output.schemaVersion,
      contentHash: stableHash({ task: output.task, evidence: output.objective.sourceEvidence, manual: true }),
      conditionPublic: output.task.conditionPublic,
      answerKeyJson: JSON.stringify(output.task.answerKey),
      payloadJson: JSON.stringify(output),
      authorType: "manual",
      authorId: params.author.id ?? params.author.email,
      changeReason: params.reason,
      sourceVersionId: base.id,
      createdAt: nowIso(params.now ?? this.now),
    };
    await this.store.saveTaskVersion(record);
    await appendAudit(
      this.store,
      {
        actorId: params.author.id ?? null,
        actorEmail: params.author.email,
        action: "learning.task.manual_edit",
        targetType: "LearningTaskVersion",
        targetId: `${params.taskId}@${nextVersion}`,
        reason: params.reason,
        meta: { baseVersion: params.baseVersion, newVersion: nextVersion },
      },
      params.now ?? this.now,
    );
    return { ok: true, version: record, issues: validation.issues, blockingReasons: validation.blockingReasons };
  }

  async compareVersions(params: { taskId: string; leftVersion: number; rightVersion: number }): Promise<{
    taskId: string;
    left: { version: number; status: string; authorType: string; authorId: string | null; changeReason: string | null };
    right: { version: number; status: string; authorType: string; authorId: string | null; changeReason: string | null };
    changedFields: string[];
    answerKeyChanged: boolean;
  }> {
    const left = await this.store.getTaskVersion(params.taskId, params.leftVersion);
    const right = await this.store.getTaskVersion(params.taskId, params.rightVersion);
    if (!left || !right) throw new Error("Версия для сравнения не найдена");
    const leftPayload = JSON.parse(left.payloadJson) as GeneratorOutput;
    const rightPayload = JSON.parse(right.payloadJson) as GeneratorOutput;
    const fields: Array<keyof GeneratorOutput["task"]> = [
      "conditionPublic",
      "params",
      "materials",
      "criteria",
      "alternatives",
      "typicalErrors",
      "feedback",
      "hints",
      "independentVariant",
      "transferVariant",
      "testExamples",
      "complexity",
      "safety",
      "accessibility",
      "componentRequest",
    ];
    const changedFields: string[] = [];
    for (const field of fields) {
      if (JSON.stringify(leftPayload.task[field]) !== JSON.stringify(rightPayload.task[field])) {
        changedFields.push(String(field));
      }
    }
    if (leftPayload.objective.descriptorText !== rightPayload.objective.descriptorText) changedFields.push("objective.descriptorText");
    if (leftPayload.objective.professionVariants.length !== rightPayload.objective.professionVariants.length) {
      changedFields.push("objective.professionVariants");
    }
    return {
      taskId: params.taskId,
      left: { version: left.version, status: left.status, authorType: left.authorType, authorId: left.authorId, changeReason: left.changeReason },
      right: { version: right.version, status: right.status, authorType: right.authorType, authorId: right.authorId, changeReason: right.changeReason },
      changedFields,
      answerKeyChanged: leftPayload.task.answerKey.value !== rightPayload.task.answerKey.value,
    };
  }

  async simulateTestPublication(params: {
    taskId: string;
    version: number;
    actor: { id?: string | null; email: string };
    reason?: string;
    allowProjectPlaceholders?: boolean;
  }): Promise<{ ok: boolean; publication: PublicationRecord | null; blockingReasons: BlockingReasonCode[]; issues: string[] }> {
    const taskVersion = await this.store.getTaskVersion(params.taskId, params.version);
    if (!taskVersion) {
      return { ok: false, publication: null, blockingReasons: ["VERSION_CONFLICT"], issues: ["Версия не найдена"] };
    }
    const cycle = await this.store.getCycle(taskVersion.cycleId);
    if (!cycle) return { ok: false, publication: null, blockingReasons: ["VERSION_CONFLICT"], issues: ["Цикл не найден"] };
    const reviews = await this.store.listReviews(params.taskId);
    const latestReview = [...reviews].filter((item) => item.taskVersion === params.version).at(-1);
    if (!latestReview) {
      return { ok: false, publication: null, blockingReasons: ["NO_METHODOLOGIST_VERDICT"], issues: ["Нет независимого вердикта методолога"] };
    }
    if (latestReview.verdict !== "accept_pilot") {
      const reason: BlockingReasonCode =
        latestReview.verdict === "revise"
          ? "METHODOLOGIST_REVISE"
          : latestReview.verdict === "reject"
            ? "METHODOLOGIST_REJECT"
            : "METHODOLOGIST_SEND_HUMAN";
      return { ok: false, publication: null, blockingReasons: [reason], issues: [`Вердикт методолога: ${latestReview.verdict}`] };
    }
    const objective = (await this.store.listObjectives(cycle.id))[0];
    const objectiveBlockers = objective
      ? ((JSON.parse(objective.payloadJson) as GeneratorOutput["objective"]).blockingReasons as BlockingReasonCode[])
      : [];
    const reviewBlockers = JSON.parse(latestReview.blockingReasonsJson) as BlockingReasonCode[];
    const severe: BlockingReasonCode[] = [
      "LEAK_ANSWER",
      "SAFETY_FAIL",
      "SCHEMA_INVALID",
      "ACCESSIBILITY_FAIL",
      "METHODOLOGIST_REVISE",
      "METHODOLOGIST_REJECT",
      "METHODOLOGIST_SEND_HUMAN",
      "NO_METHODOLOGIST_VERDICT",
    ];
    const blockers = new Set<BlockingReasonCode>([...objectiveBlockers, ...reviewBlockers]);
    const allBlockers = [...blockers];
    for (const code of severe) {
      if (blockers.has(code)) {
        return {
          ok: false,
          publication: null,
          blockingReasons: allBlockers.filter((item) => severe.includes(item)),
          issues: [`Публикация заблокирована: ${code}`],
        };
      }
    }
    const placeholders: BlockingReasonCode[] = ["ID_MISSING", "NEW_SKILL_NEEDS_REVIEW", "RIGHTS_UNCONFIRMED", "BINDING_UNAPPROVED", "EDGE_NO_PROFILE"];
    if (blockers.has("EDGE_NO_PROFILE")) {
      return {
        ok: false,
        publication: null,
        blockingReasons: ["EDGE_NO_PROFILE"],
        issues: ["Публикация запрещена: нет профессии/профиля/грейда"],
      };
    }
    const unresolvedPlaceholders = placeholders.filter((code) => blockers.has(code));
    if (unresolvedPlaceholders.length > 0 && !params.allowProjectPlaceholders) {
      return {
        ok: false,
        publication: null,
        blockingReasons: allBlockers,
        issues: ["Есть неразрешённые блокеры ID/прав/привязок"],
      };
    }
    if (cycle.mode !== "fixture" || !cycle.synthetic) {
      return { ok: false, publication: null, blockingReasons: ["SIMULATION_ONLY"], issues: ["Симуляция доступна только для синтетического fixture-цикла"] };
    }
    const payload = JSON.parse(taskVersion.payloadJson) as GeneratorOutput;
    const leakIssues = validateGeneratorOutput({ raw: payload, input: JSON.parse(cycle.inputJson), authority: this.authority, tracked: this.tracked });
    if (!leakIssues.valid) {
      return { ok: false, publication: null, blockingReasons: leakIssues.blockingReasons, issues: leakIssues.issues };
    }
    const previousActive = await this.store.getActivePublication(params.taskId);
    const now = nowIso(this.now);
    const publication: PublicationRecord = {
      id: newId("pub"),
      cycleId: cycle.id,
      taskId: params.taskId,
      taskVersionId: taskVersion.id,
      version: params.version,
      target: "simulated_test_catalog",
      status: "published",
      simulation: true,
      active: true,
      publishedBy: params.actor.email,
      publishedAt: now,
      rolledBackBy: null,
      rolledBackAt: null,
      rollbackReason: null,
      restoredAt: null,
    };
    try {
      await this.store.commitPublication(publication, previousActive ? [previousActive.id] : []);
    } catch (error) {
      const remaining = await this.store.getActivePublication(params.taskId);
      await appendAudit(
        this.store,
        {
          actorId: params.actor.id ?? null,
          actorEmail: params.actor.email,
          action: "learning.publication.simulate.failed",
          targetType: "LearningTaskVersion",
          targetId: `${params.taskId}@${params.version}`,
          reason: error instanceof Error ? error.message : "Сбой публикации",
          meta: { target: "simulated_test_catalog", activeVersion: remaining?.version ?? null },
        },
        this.now,
      );
      return {
        ok: false,
        publication: remaining,
        blockingReasons: ["PUBLICATION_BLOCKED"],
        issues: [error instanceof Error ? error.message : "Сбой публикации"],
      };
    }
    await this.store.setTaskVersionStatus(params.taskId, params.version, "simulated_published");
    await appendAudit(
      this.store,
      {
        actorId: params.actor.id ?? null,
        actorEmail: params.actor.email,
        action: "learning.publication.simulate",
        targetType: "LearningTaskVersion",
        targetId: `${params.taskId}@${params.version}`,
        reason: params.reason ?? "Симуляция тестовой публикации в изолированном fixture-каталоге",
        meta: {
          target: publication.target,
          simulation: true,
          unresolvedPlaceholders,
          allBlockers,
          realTestCatalogBlocked: true,
        },
      },
      this.now,
    );
    return { ok: true, publication, blockingReasons: allBlockers, issues: [] };
  }

  async publishToTestCatalog(): Promise<{ ok: false; blockingReasons: BlockingReasonCode[]; issues: string[] }> {
    return {
      ok: false,
      blockingReasons: ["PUBLICATION_BLOCKED", "SIMULATION_ONLY"],
      issues: [
        "Тестовая публикация в настоящий каталог заблокирована в этой сессии",
        "Публичный каталог не изменяется; допустима только изолированная fixture-симуляция",
      ],
    };
  }

  async attemptPublicAutopublish(): Promise<{ ok: false; blockingReasons: BlockingReasonCode[]; issues: string[] }> {
    return {
      ok: false,
      blockingReasons: ["PUBLIC_AUTOPUBLISH_DISABLED"],
      issues: ["Публичная автопубликация выключена по умолчанию и требует отдельного решения владельца"],
    };
  }

  async rollbackPublication(params: {
    taskId: string;
    targetVersion: number;
    actor: { id?: string | null; email: string };
    reason: string;
  }): Promise<{ ok: boolean; publication: PublicationRecord | null; blockingReasons: BlockingReasonCode[]; issues: string[] }> {
    if (!params.reason.trim()) {
      return { ok: false, publication: null, blockingReasons: ["SCHEMA_INVALID"], issues: ["Нужна причина отката"] };
    }
    const publications = await this.store.listPublications(params.taskId);
    const target = [...publications].reverse().find((item) => item.version === params.targetVersion);
    const current = publications.find((item) => item.active) ?? null;
    if (!target || !current) {
      return { ok: false, publication: null, blockingReasons: ["VERSION_CONFLICT"], issues: ["Нет активной или целевой публикации для отката"] };
    }
    if (target.id === current.id) {
      return { ok: false, publication: null, blockingReasons: ["VERSION_CONFLICT"], issues: ["Эта версия уже активна"] };
    }
    const now = nowIso(this.now);
    const restored: PublicationRecord = {
      ...target,
      active: true,
      status: "published",
      restoredAt: now,
      rolledBackBy: null,
      rolledBackAt: null,
      rollbackReason: null,
    };
    const rolledBack: PublicationRecord = {
      ...current,
      active: false,
      status: "rolled_back",
      rolledBackBy: params.actor.email,
      rolledBackAt: now,
      rollbackReason: params.reason,
    };
    const audit: AuditRecord = {
      id: newId("audit"),
      actorId: params.actor.id ?? null,
      actorEmail: params.actor.email,
      action: "learning.publication.rollback",
      targetType: "LearningTask",
      targetId: params.taskId,
      metaJson: JSON.stringify({
        fromVersion: current.version,
        toVersion: target.version,
        target: "simulated_test_catalog",
      }),
      reason: params.reason,
      createdAt: now,
    };
    try {
      await this.store.commitRollback({ restored, rolledBack, audit });
    } catch (error) {
      const remaining = await this.store.getActivePublication(params.taskId);
      return {
        ok: false,
        publication: remaining,
        blockingReasons: ["PUBLICATION_BLOCKED"],
        issues: [error instanceof Error ? error.message : "Сбой отката"],
      };
    }
    await appendAudit(
      this.store,
      {
        actorId: params.actor.id ?? null,
        actorEmail: params.actor.email,
        action: "learning.publication.rollback.confirm",
        targetType: "LearningTask",
        targetId: params.taskId,
        reason: params.reason,
        meta: { fromVersion: current.version, toVersion: target.version },
      },
      this.now,
    );
    return { ok: true, publication: restored, blockingReasons: [], issues: [] };
  }

  async updateSettings(params: {
    patch: Record<string, unknown>;
    actor: { id?: string | null; email: string };
    reason: string;
  }): Promise<{ ok: boolean; settings: SettingsRecord | null; issues: string[] }> {
    const current = await this.store.getSettings();
    const mergedRaw = { ...parseSettings(current), ...params.patch };
    const parsed = orchestrationSettingsSchema.safeParse(mergedRaw);
    if (!parsed.success) {
      return {
        ok: false,
        settings: null,
        issues: parsed.error.issues.map((issue) => `${issue.path.join(".") || "root"}: ${issue.message}`),
      };
    }
    const policyIssues = validateSettingsAgainstPolicies(parsed.data);
    if (policyIssues.length > 0) {
      return { ok: false, settings: null, issues: policyIssues };
    }
    const now = nowIso(this.now);
    const next: SettingsRecord = {
      ...current,
      ...parsed.data,
      updatedBy: params.actor.email,
      updatedAt: now,
    };
    const before = parseSettings(current);
    await appendAudit(
      this.store,
      {
        actorId: params.actor.id ?? null,
        actorEmail: params.actor.email,
        action: "learning.settings.update",
        targetType: "LearningSettings",
        targetId: "default",
        reason: params.reason,
        meta: {
          before,
          after: parsed.data,
        },
      },
      this.now,
    );
    await this.store.saveSettings(next);
    return { ok: true, settings: next, issues: [] };
  }

  async updateAgentConfig(params: {
    config: Record<string, unknown>;
    actor: { id?: string | null; email: string };
    reason: string;
  }): Promise<{ ok: boolean; config: AgentConfigRecord | null; issues: string[] }> {
    const current = await this.store.listAgentConfigs();
    const parsedConfig = agentConfigSchema.safeParse(params.config);
    if (!parsedConfig.success) {
      return {
        ok: false,
        config: null,
        issues: parsedConfig.error.issues.map((issue) => `${issue.path.join(".") || "root"}: ${issue.message}`),
      };
    }
    const others = current
      .filter((item) => item.agent !== parsedConfig.data.agent)
      .map((item) =>
        agentConfigSchema.parse({
          agent: item.agent,
          name: item.name,
          model: item.model,
          promptVersion: item.promptVersion,
          enabled: item.enabled,
          order: item.order,
          dependsOn: JSON.parse(item.dependsOnJson),
        }),
      );
    const orderIssues = validateAgentOrder([...others, parsedConfig.data]);
    if (orderIssues.length > 0) {
      return { ok: false, config: null, issues: orderIssues };
    }
    const now = nowIso(this.now);
    const existing = current.find((item) => item.agent === parsedConfig.data.agent);
    const record: AgentConfigRecord = {
      id: existing?.id ?? `agent_${parsedConfig.data.agent}`,
      agent: parsedConfig.data.agent,
      name: parsedConfig.data.name,
      model: parsedConfig.data.model,
      promptVersion: parsedConfig.data.promptVersion,
      enabled: parsedConfig.data.enabled,
      order: parsedConfig.data.order,
      dependsOnJson: JSON.stringify(parsedConfig.data.dependsOn),
      updatedBy: params.actor.email,
      updatedAt: now,
      createdAt: existing?.createdAt ?? now,
    };
    await appendAudit(
      this.store,
      {
        actorId: params.actor.id ?? null,
        actorEmail: params.actor.email,
        action: "learning.agent.update",
        targetType: "LearningAgentConfig",
        targetId: record.agent,
        reason: params.reason,
        meta: { before: existing ?? null, after: parsedConfig.data },
      },
      this.now,
    );
    await this.store.saveAgentConfig(record);
    return { ok: true, config: record, issues: [] };
  }

  async costReportForCycle(cycleId: string): Promise<CostReport> {
    const cycle = await this.store.getCycle(cycleId);
    if (!cycle) throw new Error("Цикл не найден");
    const settingsRecord = await this.store.getSettings();
    const usage = await this.store.listUsage({ cycleId });
    const latestVersion = (await this.store.listAllTaskVersions())
      .filter((item) => item.cycleId === cycleId)
      .sort((a, b) => b.version - a.version)[0];
    return buildCostReport({
      usage,
      acceptedTaskId: latestVersion?.taskId ?? null,
      acceptedVersion: latestVersion?.version ?? null,
      timezone: settingsRecord.timezone,
      now: this.now(),
      currency: settingsRecord.currency,
    });
  }
}

function reviewReviewBlocking(review: MethodologistReview, objectiveBlockers: Set<BlockingReasonCode>): BlockingReasonCode[] {
  const reasons = new Set<BlockingReasonCode>([...objectiveBlockers, ...review.blockingReasons]);
  if (review.verdict === "revise") reasons.add("METHODOLOGIST_REVISE");
  if (review.verdict === "reject") reasons.add("METHODOLOGIST_REJECT");
  if (review.verdict === "send_to_human") reasons.add("METHODOLOGIST_SEND_HUMAN");
  return [...reasons];
}

/** Расписание: по умолчанию выключено; внешний планировщик вызывает серверный CLI/endpoint. */
export function nextScheduledAt(params: {
  settings: OrchestrationSettings;
  lastScheduledRunAt: Date | null;
  now: Date;
}): Date | null {
  if (!params.settings.scheduleEnabled || !params.settings.scheduleFrequencyMinutes) return null;
  const anchor = params.lastScheduledRunAt ?? params.now;
  return new Date(anchor.getTime() + params.settings.scheduleFrequencyMinutes * 60_000);
}

export function isScheduleDue(params: {
  settings: OrchestrationSettings;
  lastScheduledRunAt: Date | null;
  now: Date;
}): boolean {
  if (!params.settings.scheduleEnabled || !params.settings.scheduleFrequencyMinutes) return false;
  if (!params.lastScheduledRunAt) return true;
  return (
    params.now.getTime() - params.lastScheduledRunAt.getTime() >=
    params.settings.scheduleFrequencyMinutes * 60_000
  );
}

export function scheduleSlotKey(now: Date, timezone: string): string {
  return `schedule:${dayKey(now, timezone)}:${Math.floor(now.getTime() / 60000)}`;
}

export async function runScheduledCycle(params: {
  engine: LearningEngine;
  inputFactory: (slotKey: string) => unknown;
  now?: () => Date;
}): Promise<CycleRunResult> {
  const now = params.now ?? (() => new Date());
  const settings = parseSettings(await params.engine.store.getSettings());
  const cycles = await params.engine.store.listCycles();
  const lastRun = cycles
    .filter((cycle) => cycle.trigger === "schedule" && cycle.status !== "SKIPPED_DUPLICATE")
    .map((cycle) => new Date(cycle.createdAt))
    .sort((a, b) => b.getTime() - a.getTime())[0] ?? null;
  if (!settings.scheduleEnabled) {
    return {
      status: "skipped",
      cycleId: null,
      taskId: null,
      taskVersion: null,
      objectiveId: null,
      verdict: null,
      blockingReasons: ["SCHEDULE_DISABLED"],
      issues: ["Расписание выключено по умолчанию"],
      skipped: "SCHEDULE_DISABLED",
      transportCalls: 0,
      cost: null,
    };
  }
  if (!isScheduleDue({ settings, lastScheduledRunAt: lastRun, now: now() })) {
    return {
      status: "skipped",
      cycleId: null,
      taskId: null,
      taskVersion: null,
      objectiveId: null,
      verdict: null,
      blockingReasons: [],
      issues: ["Следующий запуск ещё не наступил"],
      skipped: "NOT_DUE",
      transportCalls: 0,
      cost: null,
    };
  }
  return params.engine.runCycle(params.inputFactory(scheduleSlotKey(now(), settings.timezone)));
}

export { InMemoryLearningStore };
