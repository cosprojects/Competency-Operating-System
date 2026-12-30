import { createHash } from "node:crypto";
import { randomUUID } from "node:crypto";
import {
  DEFAULT_AGENT_CONFIGS,
  DEFAULT_ORCHESTRATION_SETTINGS,
  type BlockingReasonCode,
} from "./constants.ts";
import type { OrchestrationSettings } from "./schemas.ts";

export function newId(prefix: string): string {
  return `${prefix}_${randomUUID().replace(/-/g, "").slice(0, 16)}`;
}

export function stableHash(value: unknown): string {
  return createHash("sha256").update(JSON.stringify(value)).digest("hex");
}

export interface CycleRecord {
  id: string;
  runId: string;
  runKey: string;
  contentHash: string;
  semanticKey: string;
  mode: string;
  trigger: string;
  status: string;
  currentStep: string | null;
  snapshotJson: string;
  settingsJson: string;
  inputJson: string;
  requestedBy: string;
  synthetic: boolean;
  publishTarget: string;
  pauseRequested: boolean;
  stopRequested: boolean;
  lastErrorCode: string | null;
  lastErrorMessage: string | null;
  startedAt: string | null;
  finishedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface CycleStepRecord {
  id: string;
  cycleId: string;
  step: string;
  agent: string;
  status: string;
  attempt: number;
  idempotencyKey: string;
  inputHash: string | null;
  outputHash: string | null;
  startedAt: string | null;
  finishedAt: string | null;
  errorCode: string | null;
  errorMessage: string | null;
  metaJson: string;
  createdAt: string;
}

export interface ObjectiveRecord {
  id: string;
  objectiveId: string;
  cycleId: string;
  semanticKey: string;
  contentHash: string;
  competencyId: string;
  descriptorLevel: number;
  descriptorPart: string;
  professionId: string;
  contextId: string;
  version: number;
  status: string;
  idStatus: string;
  payloadJson: string;
  createdAt: string;
  updatedAt: string;
}

export interface TaskVersionRecord {
  id: string;
  taskId: string;
  version: number;
  cycleId: string;
  objectiveId: string;
  professionId: string;
  contextId: string;
  status: string;
  schemaVersion: string;
  contentHash: string;
  conditionPublic: string;
  answerKeyJson: string;
  payloadJson: string;
  authorType: string;
  authorId: string | null;
  changeReason: string | null;
  sourceVersionId: string | null;
  createdAt: string;
}

export interface ReviewRecord {
  id: string;
  reviewId: string;
  taskVersionId: string;
  taskId: string;
  taskVersion: number;
  cycleId: string;
  independent: boolean;
  separateSession: boolean;
  authorSelfAssessmentVisible: boolean;
  reviewerModel: string | null;
  promptVersion: string;
  verdict: string;
  perCriterionJson: string;
  answerChecksJson: string;
  requiredChangesJson: string;
  blockingReasonsJson: string;
  disputedInterpretation: string | null;
  ownSolution: string | null;
  payloadJson: string;
  createdAt: string;
}

export interface UsageRecord {
  id: string;
  cycleId: string;
  step: string;
  objectiveId: string | null;
  taskId: string | null;
  taskVersion: number | null;
  model: string;
  promptVersion: string;
  startedAt: string;
  finishedAt: string | null;
  cacheHitTokens: number | null;
  cacheMissTokens: number | null;
  outputTokens: number | null;
  tariffVersion: string | null;
  currency: string | null;
  tariffDate: string | null;
  costAmount: number | null;
  costBasis: string;
  status: string;
  errorCode: string | null;
  errorMessage: string | null;
  attempt: number;
  createdAt: string;
}

export interface PublicationRecord {
  id: string;
  cycleId: string;
  taskId: string;
  taskVersionId: string;
  version: number;
  target: string;
  status: string;
  simulation: boolean;
  active: boolean;
  publishedBy: string;
  publishedAt: string;
  rolledBackBy: string | null;
  rolledBackAt: string | null;
  rollbackReason: string | null;
  restoredAt: string | null;
}

export interface AuditRecord {
  id: string;
  actorId: string | null;
  actorEmail: string;
  action: string;
  targetType: string;
  targetId: string | null;
  metaJson: string | null;
  reason: string | null;
  createdAt: string;
}

export interface SettingsRecord extends OrchestrationSettings {
  id: string;
  updatedBy: string | null;
  updatedAt: string;
  createdAt: string;
}

export interface AgentConfigRecord {
  id: string;
  agent: string;
  name: string;
  model: string | null;
  promptVersion: string;
  enabled: boolean;
  order: number;
  dependsOnJson: string;
  updatedBy: string | null;
  updatedAt: string;
  createdAt: string;
}

export interface TariffRecord {
  id: string;
  version: string;
  model: string;
  currency: string;
  cacheHitPerMillion: number;
  cacheMissPerMillion: number;
  outputPerMillion: number;
  effectiveFrom: string;
  effectiveTo: string | null;
  confirmed: boolean;
  source: string | null;
  createdBy: string | null;
  createdAt: string;
}

export function defaultSettingsRecord(now = new Date().toISOString()): SettingsRecord {
  return {
    id: "default",
    ...DEFAULT_ORCHESTRATION_SETTINGS,
    updatedBy: null,
    updatedAt: now,
    createdAt: now,
  } as unknown as SettingsRecord;
}

export function defaultAgentRecords(now = new Date().toISOString()): AgentConfigRecord[] {
  return DEFAULT_AGENT_CONFIGS.map((config) => ({
    id: `agent_${config.agent}`,
    agent: config.agent,
    name: config.name,
    model: config.model,
    promptVersion: config.promptVersion,
    enabled: config.enabled,
    order: config.order,
    dependsOnJson: JSON.stringify(config.dependsOn),
    updatedBy: null,
    updatedAt: now,
    createdAt: now,
  }));
}

export interface LearningStore {
  acquireLock(key: string): Promise<boolean>;
  releaseLock(key: string): Promise<void>;
  hasLock(key: string): Promise<boolean>;

  findCycleByRunKey(runKey: string): Promise<CycleRecord | null>;
  findCycleByRunId(runId: string): Promise<CycleRecord | null>;
  getCycle(id: string): Promise<CycleRecord | null>;
  saveCycle(cycle: CycleRecord): Promise<void>;
  listCycles(): Promise<CycleRecord[]>;

  saveStep(step: CycleStepRecord): Promise<void>;
  listSteps(cycleId: string): Promise<CycleStepRecord[]>;

  saveObjective(objective: ObjectiveRecord): Promise<void>;
  updateObjective(objective: ObjectiveRecord): Promise<void>;
  listObjectives(cycleId?: string): Promise<ObjectiveRecord[]>;
  findObjectiveBySemanticKey(semanticKey: string): Promise<ObjectiveRecord | null>;

  saveTaskVersion(version: TaskVersionRecord): Promise<void>;
  setTaskVersionStatus(taskId: string, version: number, status: string): Promise<void>;
  listTaskVersions(taskId: string): Promise<TaskVersionRecord[]>;
  getTaskVersion(taskId: string, version: number): Promise<TaskVersionRecord | null>;
  listAllTaskVersions(): Promise<TaskVersionRecord[]>;

  saveReview(review: ReviewRecord): Promise<void>;
  listReviews(taskId: string): Promise<ReviewRecord[]>;
  listAllReviews(): Promise<ReviewRecord[]>;

  saveUsage(usage: UsageRecord): Promise<void>;
  listUsage(filter?: { cycleId?: string; taskId?: string }): Promise<UsageRecord[]>;

  savePublication(publication: PublicationRecord): Promise<void>;
  listPublications(taskId: string): Promise<PublicationRecord[]>;
  getActivePublication(taskId: string): Promise<PublicationRecord | null>;
  commitPublication(publication: PublicationRecord, previousActiveIds: string[]): Promise<void>;
  commitRollback(options: {
    restored: PublicationRecord;
    rolledBack: PublicationRecord;
    audit: AuditRecord;
  }): Promise<void>;
  listSimulatedCatalog(): Promise<PublicationRecord[]>;

  saveAudit(audit: AuditRecord): Promise<void>;
  listAudit(): Promise<AuditRecord[]>;

  getSettings(): Promise<SettingsRecord>;
  saveSettings(settings: SettingsRecord, audit?: AuditRecord): Promise<void>;
  listAgentConfigs(): Promise<AgentConfigRecord[]>;
  saveAgentConfig(config: AgentConfigRecord, audit?: AuditRecord): Promise<void>;

  getTariff(version: string): Promise<TariffRecord | null>;
  listTariffs(): Promise<TariffRecord[]>;
  saveTariff(tariff: TariffRecord): Promise<void>;
}

export const DEFAULT_LOCK_TTL_MS = 15 * 60 * 1000;

export class InMemoryLearningStore implements LearningStore {
  cycles = new Map<string, CycleRecord>();
  steps: CycleStepRecord[] = [];
  objectives: ObjectiveRecord[] = [];
  taskVersions: TaskVersionRecord[] = [];
  reviews: ReviewRecord[] = [];
  usage: UsageRecord[] = [];
  publications: PublicationRecord[] = [];
  audit: AuditRecord[] = [];
  tariffs: TariffRecord[] = [];
  settings: SettingsRecord;
  agentConfigs: AgentConfigRecord[];
  locks = new Map<string, number>();
  failNextPublication = false;
  failNextRollback = false;
  now: () => Date;

  constructor(options: { now?: () => Date } = {}) {
    this.now = options.now ?? (() => new Date());
    const now = this.now().toISOString();
    this.settings = defaultSettingsRecord(now);
    this.agentConfigs = defaultAgentRecords(now);
  }

  async acquireLock(key: string): Promise<boolean> {
    const now = Date.now();
    const existing = this.locks.get(key);
    if (existing && existing > now) return false;
    this.locks.set(key, now + DEFAULT_LOCK_TTL_MS);
    return true;
  }

  async releaseLock(key: string): Promise<void> {
    this.locks.delete(key);
  }

  async hasLock(key: string): Promise<boolean> {
    const existing = this.locks.get(key);
    return Boolean(existing && existing > Date.now());
  }

  async findCycleByRunKey(runKey: string): Promise<CycleRecord | null> {
    return [...this.cycles.values()].find((cycle) => cycle.runKey === runKey) ?? null;
  }

  async findCycleByRunId(runId: string): Promise<CycleRecord | null> {
    return [...this.cycles.values()].find((cycle) => cycle.runId === runId) ?? null;
  }

  async getCycle(id: string): Promise<CycleRecord | null> {
    return this.cycles.get(id) ?? null;
  }

  async saveCycle(cycle: CycleRecord): Promise<void> {
    this.cycles.set(cycle.id, cycle);
  }

  async listCycles(): Promise<CycleRecord[]> {
    return [...this.cycles.values()];
  }

  async saveStep(step: CycleStepRecord): Promise<void> {
    const index = this.steps.findIndex((item) => item.id === step.id);
    if (index >= 0) this.steps[index] = step;
    else this.steps.push(step);
  }

  async listSteps(cycleId: string): Promise<CycleStepRecord[]> {
    return this.steps.filter((step) => step.cycleId === cycleId);
  }

  async saveObjective(objective: ObjectiveRecord): Promise<void> {
    this.objectives.push(objective);
  }

  async updateObjective(objective: ObjectiveRecord): Promise<void> {
    const index = this.objectives.findIndex(
      (item) => item.objectiveId === objective.objectiveId && item.version === objective.version,
    );
    if (index >= 0) this.objectives[index] = objective;
    else this.objectives.push(objective);
  }

  async listObjectives(cycleId?: string): Promise<ObjectiveRecord[]> {
    return cycleId ? this.objectives.filter((item) => item.cycleId === cycleId) : [...this.objectives];
  }

  async findObjectiveBySemanticKey(semanticKey: string): Promise<ObjectiveRecord | null> {
    return this.objectives.find((item) => item.semanticKey === semanticKey) ?? null;
  }

  async saveTaskVersion(version: TaskVersionRecord): Promise<void> {
    const exists = this.taskVersions.some((item) => item.taskId === version.taskId && item.version === version.version);
    if (exists) throw new Error(`Версия ${version.taskId}@${version.version} уже существует и неизменяема`);
    this.taskVersions.push(version);
  }

  async setTaskVersionStatus(taskId: string, version: number, status: string): Promise<void> {
    const record = this.taskVersions.find((item) => item.taskId === taskId && item.version === version);
    if (!record) throw new Error(`Версия ${taskId}@${version} не найдена`);
    record.status = status;
  }

  async listTaskVersions(taskId: string): Promise<TaskVersionRecord[]> {
    return this.taskVersions.filter((item) => item.taskId === taskId).sort((a, b) => a.version - b.version);
  }

  async getTaskVersion(taskId: string, version: number): Promise<TaskVersionRecord | null> {
    return this.taskVersions.find((item) => item.taskId === taskId && item.version === version) ?? null;
  }

  async listAllTaskVersions(): Promise<TaskVersionRecord[]> {
    return [...this.taskVersions];
  }

  async saveReview(review: ReviewRecord): Promise<void> {
    if (this.reviews.some((item) => item.reviewId === review.reviewId)) {
      throw new Error(`Повтор reviewId: ${review.reviewId}`);
    }
    this.reviews.push(review);
  }

  async listReviews(taskId: string): Promise<ReviewRecord[]> {
    return this.reviews.filter((item) => item.taskId === taskId);
  }

  async listAllReviews(): Promise<ReviewRecord[]> {
    return [...this.reviews];
  }

  async saveUsage(usage: UsageRecord): Promise<void> {
    const index = this.usage.findIndex((item) => item.id === usage.id);
    if (index >= 0) this.usage[index] = usage;
    else this.usage.push(usage);
  }

  async listUsage(filter: { cycleId?: string; taskId?: string } = {}): Promise<UsageRecord[]> {
    return this.usage.filter(
      (item) =>
        (!filter.cycleId || item.cycleId === filter.cycleId) &&
        (!filter.taskId || item.taskId === filter.taskId),
    );
  }

  async savePublication(publication: PublicationRecord): Promise<void> {
    const index = this.publications.findIndex((item) => item.id === publication.id);
    if (index >= 0) this.publications[index] = publication;
    else this.publications.push(publication);
  }

  async listPublications(taskId: string): Promise<PublicationRecord[]> {
    return this.publications.filter((item) => item.taskId === taskId);
  }

  async getActivePublication(taskId: string): Promise<PublicationRecord | null> {
    return this.publications.find((item) => item.taskId === taskId && item.active) ?? null;
  }

  async commitPublication(publication: PublicationRecord, previousActiveIds: string[]): Promise<void> {
    if (this.failNextPublication) {
      this.failNextPublication = false;
      throw new Error("Сбой записи публикации (симуляция)");
    }
    for (const id of previousActiveIds) {
      const previous = this.publications.find((item) => item.id === id);
      if (previous) {
        previous.active = false;
        previous.status = "superseded";
      }
    }
    this.publications.push(publication);
  }

  async commitRollback(options: {
    restored: PublicationRecord;
    rolledBack: PublicationRecord;
    audit: AuditRecord;
  }): Promise<void> {
    if (this.failNextRollback) {
      this.failNextRollback = false;
      throw new Error("Сбой отката (симуляция)");
    }
    const restored = this.publications.find((item) => item.id === options.restored.id);
    const rolledBack = this.publications.find((item) => item.id === options.rolledBack.id);
    if (!restored || !rolledBack) throw new Error("Публикация для отката не найдена");
    Object.assign(restored, options.restored);
    Object.assign(rolledBack, options.rolledBack);
    this.audit.push(options.audit);
  }

  async listSimulatedCatalog(): Promise<PublicationRecord[]> {
    return this.publications.filter((item) => item.simulation && item.target === "simulated_test_catalog");
  }

  async saveAudit(audit: AuditRecord): Promise<void> {
    this.audit.push(audit);
  }

  async listAudit(): Promise<AuditRecord[]> {
    return [...this.audit];
  }

  async getSettings(): Promise<SettingsRecord> {
    return this.settings;
  }

  async saveSettings(settings: SettingsRecord, audit?: AuditRecord): Promise<void> {
    this.settings = settings;
    if (audit) this.audit.push(audit);
  }

  async listAgentConfigs(): Promise<AgentConfigRecord[]> {
    return [...this.agentConfigs].sort((a, b) => a.order - b.order);
  }

  async saveAgentConfig(config: AgentConfigRecord, audit?: AuditRecord): Promise<void> {
    const index = this.agentConfigs.findIndex((item) => item.agent === config.agent);
    if (index >= 0) this.agentConfigs[index] = config;
    else this.agentConfigs.push(config);
    if (audit) this.audit.push(audit);
  }

  async getTariff(version: string): Promise<TariffRecord | null> {
    return this.tariffs.find((item) => item.version === version) ?? null;
  }

  async listTariffs(): Promise<TariffRecord[]> {
    return [...this.tariffs];
  }

  async saveTariff(tariff: TariffRecord): Promise<void> {
    this.tariffs.push(tariff);
  }
}

export function parseSettings(record: SettingsRecord): OrchestrationSettings {
  return {
    scheduleEnabled: record.scheduleEnabled,
    timezone: record.timezone,
    scheduleFrequencyMinutes: record.scheduleFrequencyMinutes,
    maxRevisionsPerTask: record.maxRevisionsPerTask,
    maxRetryAttempts: record.maxRetryAttempts,
    timeoutMs: record.timeoutMs,
    parallelism: record.parallelism,
    batchSize: record.batchSize,
    maxCallsPerRun: record.maxCallsPerRun,
    limitRunAmount: record.limitRunAmount,
    limitDayAmount: record.limitDayAmount,
    limitMonthAmount: record.limitMonthAmount,
    currency: record.currency,
    tariffVersion: record.tariffVersion,
    liveCallsEnabled: record.liveCallsEnabled,
    publicAutopublishEnabled: record.publicAutopublishEnabled,
  };
}

export function settingsToRecord(settings: OrchestrationSettings, updatedBy: string | null, now: string): SettingsRecord {
  return { id: "default", ...settings, updatedBy, updatedAt: now, createdAt: now };
}

export function usageSummaryByBasis(records: UsageRecord[]): {
  knownTotal: number;
  unknownCount: number;
  byBasis: Record<string, number>;
  failedAttempts: number;
  retries: number;
} {
  let knownTotal = 0;
  let unknownCount = 0;
  let failedAttempts = 0;
  let retries = 0;
  const byBasis: Record<string, number> = {};
  for (const record of records) {
    if (record.costBasis === "unknown" || record.costAmount === null) {
      unknownCount += 1;
    } else {
      knownTotal += record.costAmount;
      byBasis[record.costBasis] = (byBasis[record.costBasis] ?? 0) + record.costAmount;
    }
    if (record.status === "failed") failedAttempts += 1;
    if (record.attempt > 1) retries += 1;
  }
  return { knownTotal, unknownCount, byBasis, failedAttempts, retries };
}

export type { BlockingReasonCode };
