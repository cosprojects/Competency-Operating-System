import type { PrismaClient } from "@prisma/client";
import {
  DEFAULT_LOCK_TTL_MS,
  defaultAgentRecords,
  defaultSettingsRecord,
  type AgentConfigRecord,
  type AuditRecord,
  type CycleRecord,
  type CycleStepRecord,
  type LearningStore,
  type ObjectiveRecord,
  type PublicationRecord,
  type ReviewRecord,
  type SettingsRecord,
  type TariffRecord,
  type TaskVersionRecord,
  type UsageRecord,
} from "./store.ts";

/**
 * Prisma-хранилище DS-09.4. Используется только с локальной/тестовой БД в этой
 * копии; живые ключи и публикации сюда не передаются. Все записи — fixture/dry-run,
 * пока внешняя политика явно не разрешит иное.
 */

function iso(value: Date | null | undefined): string | null {
  return value ? value.toISOString() : null;
}

function isoRequired(value: Date | string): string {
  return value instanceof Date ? value.toISOString() : value;
}

function date(value: string | null | undefined): Date | null {
  return value ? new Date(value) : null;
}

function dateRequired(value: string): Date {
  return new Date(value);
}

type Row = Record<string, unknown>;

function toCycle(row: Row): CycleRecord {
  return {
    id: String(row.id),
    runId: String(row.runId),
    runKey: String(row.runKey),
    contentHash: String(row.contentHash),
    semanticKey: String(row.semanticKey),
    mode: String(row.mode),
    trigger: String(row.trigger),
    status: String(row.status),
    currentStep: (row.currentStep as string | null) ?? null,
    snapshotJson: String(row.snapshotJson),
    settingsJson: String(row.settingsJson),
    inputJson: String(row.inputJson),
    requestedBy: String(row.requestedBy),
    synthetic: Boolean(row.synthetic),
    publishTarget: String(row.publishTarget),
    pauseRequested: Boolean(row.pauseRequested),
    stopRequested: Boolean(row.stopRequested),
    lastErrorCode: (row.lastErrorCode as string | null) ?? null,
    lastErrorMessage: (row.lastErrorMessage as string | null) ?? null,
    startedAt: iso(row.startedAt as Date | null),
    finishedAt: iso(row.finishedAt as Date | null),
    createdAt: isoRequired(row.createdAt as Date),
    updatedAt: isoRequired(row.updatedAt as Date),
  };
}

function cycleData(cycle: CycleRecord) {
  return {
    runId: cycle.runId,
    runKey: cycle.runKey,
    contentHash: cycle.contentHash,
    semanticKey: cycle.semanticKey,
    mode: cycle.mode,
    trigger: cycle.trigger,
    status: cycle.status,
    currentStep: cycle.currentStep,
    snapshotJson: cycle.snapshotJson,
    settingsJson: cycle.settingsJson,
    inputJson: cycle.inputJson,
    requestedBy: cycle.requestedBy,
    synthetic: cycle.synthetic,
    publishTarget: cycle.publishTarget,
    pauseRequested: cycle.pauseRequested,
    stopRequested: cycle.stopRequested,
    lastErrorCode: cycle.lastErrorCode,
    lastErrorMessage: cycle.lastErrorMessage,
    startedAt: date(cycle.startedAt),
    finishedAt: date(cycle.finishedAt),
    createdAt: dateRequired(cycle.createdAt),
    updatedAt: dateRequired(cycle.updatedAt),
  };
}

function toStep(row: Row): CycleStepRecord {
  return {
    id: String(row.id),
    cycleId: String(row.cycleId),
    step: String(row.step),
    agent: String(row.agent),
    status: String(row.status),
    attempt: Number(row.attempt),
    idempotencyKey: String(row.idempotencyKey),
    inputHash: (row.inputHash as string | null) ?? null,
    outputHash: (row.outputHash as string | null) ?? null,
    startedAt: iso(row.startedAt as Date | null),
    finishedAt: iso(row.finishedAt as Date | null),
    errorCode: (row.errorCode as string | null) ?? null,
    errorMessage: (row.errorMessage as string | null) ?? null,
    metaJson: String(row.metaJson),
    createdAt: isoRequired(row.createdAt as Date),
  };
}

function toObjective(row: Row): ObjectiveRecord {
  return {
    id: String(row.id),
    objectiveId: String(row.objectiveId),
    cycleId: String(row.cycleId),
    semanticKey: String(row.semanticKey),
    contentHash: String(row.contentHash),
    competencyId: String(row.competencyId),
    descriptorLevel: Number(row.descriptorLevel),
    descriptorPart: String(row.descriptorPart),
    professionId: String(row.professionId),
    contextId: String(row.contextId),
    version: Number(row.version),
    status: String(row.status),
    idStatus: String(row.idStatus),
    payloadJson: String(row.payloadJson),
    createdAt: isoRequired(row.createdAt as Date),
    updatedAt: isoRequired(row.updatedAt as Date),
  };
}

function toTaskVersion(row: Row): TaskVersionRecord {
  return {
    id: String(row.id),
    taskId: String(row.taskId),
    version: Number(row.version),
    cycleId: String(row.cycleId),
    objectiveId: String(row.objectiveId),
    professionId: String(row.professionId),
    contextId: String(row.contextId),
    status: String(row.status),
    schemaVersion: String(row.schemaVersion),
    contentHash: String(row.contentHash),
    conditionPublic: String(row.conditionPublic),
    answerKeyJson: String(row.answerKeyJson),
    payloadJson: String(row.payloadJson),
    authorType: String(row.authorType),
    authorId: (row.authorId as string | null) ?? null,
    changeReason: (row.changeReason as string | null) ?? null,
    sourceVersionId: (row.sourceVersionId as string | null) ?? null,
    createdAt: isoRequired(row.createdAt as Date),
  };
}

function toReview(row: Row): ReviewRecord {
  return {
    id: String(row.id),
    reviewId: String(row.reviewId),
    taskVersionId: String(row.taskVersionId),
    taskId: String(row.taskId),
    taskVersion: Number(row.taskVersion),
    cycleId: String(row.cycleId),
    independent: Boolean(row.independent),
    separateSession: Boolean(row.separateSession),
    authorSelfAssessmentVisible: Boolean(row.authorSelfAssessmentVisible),
    reviewerModel: (row.reviewerModel as string | null) ?? null,
    promptVersion: String(row.promptVersion),
    verdict: String(row.verdict),
    perCriterionJson: String(row.perCriterionJson),
    answerChecksJson: String(row.answerChecksJson),
    requiredChangesJson: String(row.requiredChangesJson),
    blockingReasonsJson: String(row.blockingReasonsJson),
    disputedInterpretation: (row.disputedInterpretation as string | null) ?? null,
    ownSolution: (row.ownSolution as string | null) ?? null,
    payloadJson: String(row.payloadJson),
    createdAt: isoRequired(row.createdAt as Date),
  };
}

function toUsage(row: Row): UsageRecord {
  return {
    id: String(row.id),
    cycleId: String(row.cycleId),
    step: String(row.step),
    objectiveId: (row.objectiveId as string | null) ?? null,
    taskId: (row.taskId as string | null) ?? null,
    taskVersion: row.taskVersion === null || row.taskVersion === undefined ? null : Number(row.taskVersion),
    model: String(row.model),
    promptVersion: String(row.promptVersion),
    startedAt: isoRequired(row.startedAt as Date),
    finishedAt: iso(row.finishedAt as Date | null),
    cacheHitTokens: row.cacheHitTokens === null || row.cacheHitTokens === undefined ? null : Number(row.cacheHitTokens),
    cacheMissTokens: row.cacheMissTokens === null || row.cacheMissTokens === undefined ? null : Number(row.cacheMissTokens),
    outputTokens: row.outputTokens === null || row.outputTokens === undefined ? null : Number(row.outputTokens),
    tariffVersion: (row.tariffVersion as string | null) ?? null,
    currency: (row.currency as string | null) ?? null,
    tariffDate: (row.tariffDate as string | null) ?? null,
    costAmount: row.costAmount === null || row.costAmount === undefined ? null : Number(row.costAmount),
    costBasis: String(row.costBasis),
    status: String(row.status),
    errorCode: (row.errorCode as string | null) ?? null,
    errorMessage: (row.errorMessage as string | null) ?? null,
    attempt: Number(row.attempt),
    createdAt: isoRequired(row.createdAt as Date),
  };
}

function usageData(usage: UsageRecord) {
  return {
    cycleId: usage.cycleId,
    step: usage.step,
    objectiveId: usage.objectiveId,
    taskId: usage.taskId,
    taskVersion: usage.taskVersion,
    model: usage.model,
    promptVersion: usage.promptVersion,
    startedAt: dateRequired(usage.startedAt),
    finishedAt: date(usage.finishedAt),
    cacheHitTokens: usage.cacheHitTokens,
    cacheMissTokens: usage.cacheMissTokens,
    outputTokens: usage.outputTokens,
    tariffVersion: usage.tariffVersion,
    currency: usage.currency,
    tariffDate: usage.tariffDate,
    costAmount: usage.costAmount,
    costBasis: usage.costBasis,
    status: usage.status,
    errorCode: usage.errorCode,
    errorMessage: usage.errorMessage,
    attempt: usage.attempt,
    createdAt: dateRequired(usage.createdAt),
  };
}

function toPublication(row: Row): PublicationRecord {
  return {
    id: String(row.id),
    cycleId: String(row.cycleId),
    taskId: String(row.taskId),
    taskVersionId: String(row.taskVersionId),
    version: Number(row.version),
    target: String(row.target),
    status: String(row.status),
    simulation: Boolean(row.simulation),
    active: Boolean(row.active),
    publishedBy: String(row.publishedBy),
    publishedAt: isoRequired(row.publishedAt as Date),
    rolledBackBy: (row.rolledBackBy as string | null) ?? null,
    rolledBackAt: iso(row.rolledBackAt as Date | null),
    rollbackReason: (row.rollbackReason as string | null) ?? null,
    restoredAt: iso(row.restoredAt as Date | null),
  };
}

function publicationData(pub: PublicationRecord) {
  return {
    cycleId: pub.cycleId,
    taskId: pub.taskId,
    taskVersionId: pub.taskVersionId,
    version: pub.version,
    target: pub.target,
    status: pub.status,
    simulation: pub.simulation,
    active: pub.active,
    publishedBy: pub.publishedBy,
    publishedAt: dateRequired(pub.publishedAt),
    rolledBackBy: pub.rolledBackBy,
    rolledBackAt: date(pub.rolledBackAt),
    rollbackReason: pub.rollbackReason,
    restoredAt: date(pub.restoredAt),
  };
}

function toAudit(row: Row): AuditRecord {
  return {
    id: String(row.id),
    actorId: (row.actorId as string | null) ?? null,
    actorEmail: String(row.actorEmail),
    action: String(row.action),
    targetType: String(row.targetType),
    targetId: (row.targetId as string | null) ?? null,
    metaJson: (row.metaJson as string | null) ?? null,
    reason: (row.reason as string | null) ?? null,
    createdAt: isoRequired(row.createdAt as Date),
  };
}

function toSettings(row: Row): SettingsRecord {
  return {
    id: String(row.id),
    scheduleEnabled: Boolean(row.scheduleEnabled),
    timezone: String(row.timezone),
    scheduleFrequencyMinutes:
      row.scheduleFrequencyMinutes === null || row.scheduleFrequencyMinutes === undefined
        ? null
        : Number(row.scheduleFrequencyMinutes),
    maxRevisionsPerTask: Number(row.maxRevisionsPerTask),
    maxRetryAttempts: Number(row.maxRetryAttempts),
    timeoutMs: Number(row.timeoutMs),
    parallelism: Number(row.parallelism),
    batchSize: Number(row.batchSize),
    maxCallsPerRun: Number(row.maxCallsPerRun),
    limitRunAmount: row.limitRunAmount === null || row.limitRunAmount === undefined ? null : Number(row.limitRunAmount),
    limitDayAmount: row.limitDayAmount === null || row.limitDayAmount === undefined ? null : Number(row.limitDayAmount),
    limitMonthAmount: row.limitMonthAmount === null || row.limitMonthAmount === undefined ? null : Number(row.limitMonthAmount),
    currency: (row.currency as string | null) ?? null,
    tariffVersion: (row.tariffVersion as string | null) ?? null,
    liveCallsEnabled: Boolean(row.liveCallsEnabled),
    publicAutopublishEnabled: Boolean(row.publicAutopublishEnabled),
    updatedBy: (row.updatedBy as string | null) ?? null,
    updatedAt: isoRequired(row.updatedAt as Date),
    createdAt: isoRequired(row.createdAt as Date),
  };
}

function settingsData(settings: SettingsRecord) {
  return {
    scheduleEnabled: settings.scheduleEnabled,
    timezone: settings.timezone,
    scheduleFrequencyMinutes: settings.scheduleFrequencyMinutes,
    maxRevisionsPerTask: settings.maxRevisionsPerTask,
    maxRetryAttempts: settings.maxRetryAttempts,
    timeoutMs: settings.timeoutMs,
    parallelism: settings.parallelism,
    batchSize: settings.batchSize,
    maxCallsPerRun: settings.maxCallsPerRun,
    limitRunAmount: settings.limitRunAmount,
    limitDayAmount: settings.limitDayAmount,
    limitMonthAmount: settings.limitMonthAmount,
    currency: settings.currency,
    tariffVersion: settings.tariffVersion,
    liveCallsEnabled: settings.liveCallsEnabled,
    publicAutopublishEnabled: settings.publicAutopublishEnabled,
    updatedBy: settings.updatedBy,
  };
}

function toAgentConfig(row: Row): AgentConfigRecord {
  return {
    id: String(row.id),
    agent: String(row.agent),
    name: String(row.name),
    model: (row.model as string | null) ?? null,
    promptVersion: String(row.promptVersion),
    enabled: Boolean(row.enabled),
    order: Number(row.order),
    dependsOnJson: String(row.dependsOnJson),
    updatedBy: (row.updatedBy as string | null) ?? null,
    updatedAt: isoRequired(row.updatedAt as Date),
    createdAt: isoRequired(row.createdAt as Date),
  };
}

function toTariff(row: Row): TariffRecord {
  return {
    id: String(row.id),
    version: String(row.version),
    model: String(row.model),
    currency: String(row.currency),
    cacheHitPerMillion: Number(row.cacheHitPerMillion),
    cacheMissPerMillion: Number(row.cacheMissPerMillion),
    outputPerMillion: Number(row.outputPerMillion),
    effectiveFrom: isoRequired(row.effectiveFrom as Date),
    effectiveTo: iso(row.effectiveTo as Date | null),
    confirmed: Boolean(row.confirmed),
    source: (row.source as string | null) ?? null,
    createdBy: (row.createdBy as string | null) ?? null,
    createdAt: isoRequired(row.createdAt as Date),
  };
}

function isUniqueError(error: unknown): boolean {
  return Boolean(
    error &&
      typeof error === "object" &&
      "code" in error &&
      (error as { code?: string }).code === "P2002",
  );
}

export class PrismaLearningStore implements LearningStore {
  private readonly db: PrismaClient;
  private readonly now: () => Date;

  constructor(db: PrismaClient, options: { now?: () => Date } = {}) {
    this.db = db;
    this.now = options.now ?? (() => new Date());
  }

  async acquireLock(key: string): Promise<boolean> {
    const now = this.now();
    const expiresAt = new Date(now.getTime() + DEFAULT_LOCK_TTL_MS);
    await this.db.learningLock.deleteMany({ where: { key, expiresAt: { lt: now } } });
    try {
      await this.db.learningLock.create({ data: { key, expiresAt } });
      return true;
    } catch (error) {
      if (isUniqueError(error)) return false;
      throw error;
    }
  }

  async releaseLock(key: string): Promise<void> {
    await this.db.learningLock.deleteMany({ where: { key } });
  }

  async hasLock(key: string): Promise<boolean> {
    const row = await this.db.learningLock.findUnique({ where: { key } });
    return Boolean(row && row.expiresAt.getTime() > this.now().getTime());
  }

  async findCycleByRunKey(runKey: string): Promise<CycleRecord | null> {
    const row = await this.db.learningCycle.findUnique({ where: { runKey } });
    return row ? toCycle(row as unknown as Row) : null;
  }

  async findCycleByRunId(runId: string): Promise<CycleRecord | null> {
    const row = await this.db.learningCycle.findUnique({ where: { runId } });
    return row ? toCycle(row as unknown as Row) : null;
  }

  async getCycle(id: string): Promise<CycleRecord | null> {
    const row = await this.db.learningCycle.findUnique({ where: { id } });
    return row ? toCycle(row as unknown as Row) : null;
  }

  async saveCycle(cycle: CycleRecord): Promise<void> {
    await this.db.learningCycle.upsert({
      where: { id: cycle.id },
      create: { id: cycle.id, ...cycleData(cycle) },
      update: cycleData(cycle),
    });
  }

  async listCycles(): Promise<CycleRecord[]> {
    const rows = await this.db.learningCycle.findMany({ orderBy: { createdAt: "desc" } });
    return rows.map((row) => toCycle(row as unknown as Row));
  }

  async saveStep(step: CycleStepRecord): Promise<void> {
    const data = {
      cycleId: step.cycleId,
      step: step.step,
      agent: step.agent,
      status: step.status,
      attempt: step.attempt,
      idempotencyKey: step.idempotencyKey,
      inputHash: step.inputHash,
      outputHash: step.outputHash,
      startedAt: date(step.startedAt),
      finishedAt: date(step.finishedAt),
      errorCode: step.errorCode,
      errorMessage: step.errorMessage,
      metaJson: step.metaJson,
      createdAt: dateRequired(step.createdAt),
    };
    await this.db.learningCycleStep.upsert({
      where: { id: step.id },
      create: { id: step.id, ...data },
      update: data,
    });
  }

  async listSteps(cycleId: string): Promise<CycleStepRecord[]> {
    const rows = await this.db.learningCycleStep.findMany({ where: { cycleId }, orderBy: { createdAt: "asc" } });
    return rows.map((row) => toStep(row as unknown as Row));
  }

  private objectiveData(objective: ObjectiveRecord) {
    return {
      objectiveId: objective.objectiveId,
      cycleId: objective.cycleId,
      semanticKey: objective.semanticKey,
      contentHash: objective.contentHash,
      competencyId: objective.competencyId,
      descriptorLevel: objective.descriptorLevel,
      descriptorPart: objective.descriptorPart,
      professionId: objective.professionId,
      contextId: objective.contextId,
      version: objective.version,
      status: objective.status,
      idStatus: objective.idStatus,
      payloadJson: objective.payloadJson,
      createdAt: dateRequired(objective.createdAt),
      updatedAt: dateRequired(objective.updatedAt),
    };
  }

  async saveObjective(objective: ObjectiveRecord): Promise<void> {
    await this.db.learningObjective.create({ data: { id: objective.id, ...this.objectiveData(objective) } });
  }

  async updateObjective(objective: ObjectiveRecord): Promise<void> {
    await this.db.learningObjective.upsert({
      where: { objectiveId_version: { objectiveId: objective.objectiveId, version: objective.version } },
      create: { id: objective.id, ...this.objectiveData(objective) },
      update: this.objectiveData(objective),
    });
  }

  async listObjectives(cycleId?: string): Promise<ObjectiveRecord[]> {
    const rows = await this.db.learningObjective.findMany({
      ...(cycleId ? { where: { cycleId } } : {}),
      orderBy: { createdAt: "asc" },
    });
    return rows.map((row) => toObjective(row as unknown as Row));
  }

  async findObjectiveBySemanticKey(semanticKey: string): Promise<ObjectiveRecord | null> {
    const row = await this.db.learningObjective.findFirst({
      where: { semanticKey },
      orderBy: { createdAt: "asc" },
    });
    return row ? toObjective(row as unknown as Row) : null;
  }

  async saveTaskVersion(version: TaskVersionRecord): Promise<void> {
    await this.db.learningTaskVersion.create({
      data: {
        id: version.id,
        taskId: version.taskId,
        version: version.version,
        cycleId: version.cycleId,
        objectiveId: version.objectiveId,
        professionId: version.professionId,
        contextId: version.contextId,
        status: version.status,
        schemaVersion: version.schemaVersion,
        contentHash: version.contentHash,
        conditionPublic: version.conditionPublic,
        answerKeyJson: version.answerKeyJson,
        payloadJson: version.payloadJson,
        authorType: version.authorType,
        authorId: version.authorId,
        changeReason: version.changeReason,
        sourceVersionId: version.sourceVersionId,
        createdAt: dateRequired(version.createdAt),
      },
    });
  }

  async setTaskVersionStatus(taskId: string, version: number, status: string): Promise<void> {
    await this.db.learningTaskVersion.update({
      where: { taskId_version: { taskId, version } },
      data: { status },
    });
  }

  async listTaskVersions(taskId: string): Promise<TaskVersionRecord[]> {
    const rows = await this.db.learningTaskVersion.findMany({ where: { taskId }, orderBy: { version: "asc" } });
    return rows.map((row) => toTaskVersion(row as unknown as Row));
  }

  async getTaskVersion(taskId: string, version: number): Promise<TaskVersionRecord | null> {
    const row = await this.db.learningTaskVersion.findUnique({
      where: { taskId_version: { taskId, version } },
    });
    return row ? toTaskVersion(row as unknown as Row) : null;
  }

  async listAllTaskVersions(): Promise<TaskVersionRecord[]> {
    const rows = await this.db.learningTaskVersion.findMany({ orderBy: { createdAt: "asc" } });
    return rows.map((row) => toTaskVersion(row as unknown as Row));
  }

  async saveReview(review: ReviewRecord): Promise<void> {
    await this.db.learningMethodologistReview.create({
      data: {
        id: review.id,
        reviewId: review.reviewId,
        taskVersionId: review.taskVersionId,
        taskId: review.taskId,
        taskVersion: review.taskVersion,
        cycleId: review.cycleId,
        independent: review.independent,
        separateSession: review.separateSession,
        authorSelfAssessmentVisible: review.authorSelfAssessmentVisible,
        reviewerModel: review.reviewerModel,
        promptVersion: review.promptVersion,
        verdict: review.verdict,
        perCriterionJson: review.perCriterionJson,
        answerChecksJson: review.answerChecksJson,
        requiredChangesJson: review.requiredChangesJson,
        blockingReasonsJson: review.blockingReasonsJson,
        disputedInterpretation: review.disputedInterpretation,
        ownSolution: review.ownSolution,
        payloadJson: review.payloadJson,
        createdAt: dateRequired(review.createdAt),
      },
    });
  }

  async listReviews(taskId: string): Promise<ReviewRecord[]> {
    const rows = await this.db.learningMethodologistReview.findMany({
      where: { taskId },
      orderBy: { createdAt: "asc" },
    });
    return rows.map((row) => toReview(row as unknown as Row));
  }

  async listAllReviews(): Promise<ReviewRecord[]> {
    const rows = await this.db.learningMethodologistReview.findMany({ orderBy: { createdAt: "asc" } });
    return rows.map((row) => toReview(row as unknown as Row));
  }

  async saveUsage(usage: UsageRecord): Promise<void> {
    const data = usageData(usage);
    await this.db.learningLlmUsage.upsert({
      where: { id: usage.id },
      create: { id: usage.id, ...data },
      update: data,
    });
  }

  async listUsage(filter: { cycleId?: string; taskId?: string } = {}): Promise<UsageRecord[]> {
    const rows = await this.db.learningLlmUsage.findMany({
      where: {
        ...(filter.cycleId ? { cycleId: filter.cycleId } : {}),
        ...(filter.taskId ? { taskId: filter.taskId } : {}),
      },
      orderBy: { createdAt: "asc" },
    });
    return rows.map((row) => toUsage(row as unknown as Row));
  }

  async savePublication(publication: PublicationRecord): Promise<void> {
    await this.db.learningPublication.upsert({
      where: { id: publication.id },
      create: { id: publication.id, ...publicationData(publication) },
      update: publicationData(publication),
    });
  }

  async listPublications(taskId: string): Promise<PublicationRecord[]> {
    const rows = await this.db.learningPublication.findMany({
      where: { taskId },
      orderBy: { publishedAt: "asc" },
    });
    return rows.map((row) => toPublication(row as unknown as Row));
  }

  async getActivePublication(taskId: string): Promise<PublicationRecord | null> {
    const row = await this.db.learningPublication.findFirst({
      where: { taskId, active: true },
      orderBy: { publishedAt: "desc" },
    });
    return row ? toPublication(row as unknown as Row) : null;
  }

  async commitPublication(publication: PublicationRecord, previousActiveIds: string[]): Promise<void> {
    await this.db.$transaction(async (tx) => {
      if (previousActiveIds.length > 0) {
        await tx.learningPublication.updateMany({
          where: { id: { in: previousActiveIds } },
          data: { active: false, status: "superseded" },
        });
      }
      await tx.learningPublication.create({
        data: { id: publication.id, ...publicationData(publication) },
      });
    });
  }

  async commitRollback(options: {
    restored: PublicationRecord;
    rolledBack: PublicationRecord;
    audit: AuditRecord;
  }): Promise<void> {
    await this.db.$transaction(async (tx) => {
      await tx.learningPublication.update({
        where: { id: options.restored.id },
        data: {
          active: options.restored.active,
          status: options.restored.status,
          restoredAt: date(options.restored.restoredAt),
          rolledBackBy: options.restored.rolledBackBy,
          rolledBackAt: date(options.restored.rolledBackAt),
          rollbackReason: options.restored.rollbackReason,
        },
      });
      await tx.learningPublication.update({
        where: { id: options.rolledBack.id },
        data: {
          active: options.rolledBack.active,
          status: options.rolledBack.status,
          rolledBackBy: options.rolledBack.rolledBackBy,
          rolledBackAt: date(options.rolledBack.rolledBackAt),
          rollbackReason: options.rolledBack.rollbackReason,
        },
      });
      await tx.adminAudit.create({
        data: {
          id: options.audit.id,
          actorId: options.audit.actorId,
          actorEmail: options.audit.actorEmail,
          action: options.audit.action,
          targetType: options.audit.targetType,
          targetId: options.audit.targetId,
          meta: {
            ...(options.audit.metaJson ? (JSON.parse(options.audit.metaJson) as Record<string, unknown>) : {}),
            ...(options.audit.reason ? { reason: options.audit.reason } : {}),
          },
          createdAt: dateRequired(options.audit.createdAt),
        },
      });
    });
  }

  async listSimulatedCatalog(): Promise<PublicationRecord[]> {
    const rows = await this.db.learningPublication.findMany({
      where: { simulation: true, target: "simulated_test_catalog" },
      orderBy: { publishedAt: "asc" },
    });
    return rows.map((row) => toPublication(row as unknown as Row));
  }

  async saveAudit(audit: AuditRecord): Promise<void> {
    await this.db.adminAudit.create({
      data: {
        id: audit.id,
        actorId: audit.actorId,
        actorEmail: audit.actorEmail,
        action: audit.action,
        targetType: audit.targetType,
        targetId: audit.targetId,
        meta: {
          ...(audit.metaJson ? (JSON.parse(audit.metaJson) as Record<string, unknown>) : {}),
          ...(audit.reason ? { reason: audit.reason } : {}),
        },
        createdAt: dateRequired(audit.createdAt),
      },
    });
  }

  async listAudit(): Promise<AuditRecord[]> {
    const rows = await this.db.adminAudit.findMany({
      where: { action: { startsWith: "learning." } },
      orderBy: { createdAt: "desc" },
    });
    return rows.map((row) =>
      toAudit({
        ...row,
        metaJson: row.meta ? JSON.stringify(row.meta) : null,
        reason: row.meta && typeof row.meta === "object" && "reason" in (row.meta as Record<string, unknown>)
          ? (row.meta as Record<string, unknown>).reason
          : null,
      } as unknown as Row),
    );
  }

  async getSettings(): Promise<SettingsRecord> {
    const row = await this.db.learningSettings.findUnique({ where: { id: "default" } });
    if (row) return toSettings(row as unknown as Row);
    const defaults = defaultSettingsRecord(this.now().toISOString());
    const data = { ...settingsData(defaults), createdAt: dateRequired(defaults.createdAt) };
    await this.db.learningSettings.upsert({
      where: { id: "default" },
      create: { id: "default", ...data },
      update: settingsData(defaults),
    });
    const created = await this.db.learningSettings.findUnique({ where: { id: "default" } });
    return created ? toSettings(created as unknown as Row) : defaults;
  }

  async saveSettings(settings: SettingsRecord, audit?: AuditRecord): Promise<void> {
    await this.db.learningSettings.upsert({
      where: { id: "default" },
      create: { id: "default", ...settingsData(settings), createdAt: dateRequired(settings.createdAt) },
      update: settingsData(settings),
    });
    if (audit) await this.saveAudit(audit);
  }

  async listAgentConfigs(): Promise<AgentConfigRecord[]> {
    let rows = await this.db.learningAgentConfig.findMany({ orderBy: { order: "asc" } });
    if (rows.length === 0) {
      for (const config of defaultAgentRecords(this.now().toISOString())) {
        await this.db.learningAgentConfig.upsert({
          where: { agent: config.agent },
          create: {
            id: config.id,
            agent: config.agent,
            name: config.name,
            model: config.model,
            promptVersion: config.promptVersion,
            enabled: config.enabled,
            order: config.order,
            dependsOnJson: config.dependsOnJson,
            updatedBy: config.updatedBy,
            createdAt: dateRequired(config.createdAt),
          },
          update: {},
        });
      }
      rows = await this.db.learningAgentConfig.findMany({ orderBy: { order: "asc" } });
    }
    return rows.map((row) => toAgentConfig(row as unknown as Row));
  }

  async saveAgentConfig(config: AgentConfigRecord, audit?: AuditRecord): Promise<void> {
    await this.db.learningAgentConfig.upsert({
      where: { agent: config.agent },
      create: {
        id: config.id,
        agent: config.agent,
        name: config.name,
        model: config.model,
        promptVersion: config.promptVersion,
        enabled: config.enabled,
        order: config.order,
        dependsOnJson: config.dependsOnJson,
        updatedBy: config.updatedBy,
        createdAt: dateRequired(config.createdAt),
      },
      update: {
        name: config.name,
        model: config.model,
        promptVersion: config.promptVersion,
        enabled: config.enabled,
        order: config.order,
        dependsOnJson: config.dependsOnJson,
        updatedBy: config.updatedBy,
      },
    });
    if (audit) await this.saveAudit(audit);
  }

  async getTariff(version: string): Promise<TariffRecord | null> {
    const row = await this.db.learningTariff.findUnique({ where: { version } });
    return row ? toTariff(row as unknown as Row) : null;
  }

  async listTariffs(): Promise<TariffRecord[]> {
    const rows = await this.db.learningTariff.findMany({ orderBy: { effectiveFrom: "desc" } });
    return rows.map((row) => toTariff(row as unknown as Row));
  }

  async saveTariff(tariff: TariffRecord): Promise<void> {
    const data = {
      version: tariff.version,
      model: tariff.model,
      currency: tariff.currency,
      cacheHitPerMillion: tariff.cacheHitPerMillion,
      cacheMissPerMillion: tariff.cacheMissPerMillion,
      outputPerMillion: tariff.outputPerMillion,
      effectiveFrom: dateRequired(tariff.effectiveFrom),
      effectiveTo: date(tariff.effectiveTo),
      confirmed: tariff.confirmed,
      source: tariff.source,
      createdBy: tariff.createdBy,
      createdAt: dateRequired(tariff.createdAt),
    };
    await this.db.learningTariff.upsert({
      where: { version: tariff.version },
      create: { id: tariff.id, ...data },
      update: data,
    });
  }
}
