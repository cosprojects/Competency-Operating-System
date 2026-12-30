-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "public";

-- CreateTable
CREATE TABLE "LearningSettings" (
    "id" TEXT NOT NULL DEFAULT 'default',
    "scheduleEnabled" BOOLEAN NOT NULL DEFAULT false,
    "timezone" TEXT NOT NULL DEFAULT 'UTC',
    "scheduleFrequencyMinutes" INTEGER,
    "maxRevisionsPerTask" INTEGER NOT NULL DEFAULT 2,
    "maxRetryAttempts" INTEGER NOT NULL DEFAULT 2,
    "timeoutMs" INTEGER NOT NULL DEFAULT 120000,
    "parallelism" INTEGER NOT NULL DEFAULT 1,
    "batchSize" INTEGER NOT NULL DEFAULT 1,
    "maxCallsPerRun" INTEGER NOT NULL DEFAULT 20,
    "limitRunAmount" DOUBLE PRECISION,
    "limitDayAmount" DOUBLE PRECISION,
    "limitMonthAmount" DOUBLE PRECISION,
    "currency" TEXT,
    "tariffVersion" TEXT,
    "liveCallsEnabled" BOOLEAN NOT NULL DEFAULT false,
    "publicAutopublishEnabled" BOOLEAN NOT NULL DEFAULT false,
    "updatedBy" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "LearningSettings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LearningAgentConfig" (
    "id" TEXT NOT NULL,
    "agent" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "model" TEXT,
    "promptVersion" TEXT NOT NULL,
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "order" INTEGER NOT NULL DEFAULT 0,
    "dependsOnJson" TEXT NOT NULL DEFAULT '[]',
    "updatedBy" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "LearningAgentConfig_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LearningLock" (
    "key" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "LearningLock_pkey" PRIMARY KEY ("key")
);

-- CreateTable
CREATE TABLE "LearningCycle" (
    "id" TEXT NOT NULL,
    "runId" TEXT NOT NULL,
    "runKey" TEXT NOT NULL,
    "contentHash" TEXT NOT NULL,
    "semanticKey" TEXT NOT NULL,
    "mode" TEXT NOT NULL DEFAULT 'fixture',
    "trigger" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "currentStep" TEXT,
    "snapshotJson" TEXT NOT NULL,
    "settingsJson" TEXT NOT NULL,
    "inputJson" TEXT NOT NULL,
    "requestedBy" TEXT NOT NULL,
    "synthetic" BOOLEAN NOT NULL DEFAULT true,
    "publishTarget" TEXT NOT NULL DEFAULT 'disabled',
    "pauseRequested" BOOLEAN NOT NULL DEFAULT false,
    "stopRequested" BOOLEAN NOT NULL DEFAULT false,
    "lastErrorCode" TEXT,
    "lastErrorMessage" TEXT,
    "startedAt" TIMESTAMP(3),
    "finishedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "LearningCycle_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LearningCycleStep" (
    "id" TEXT NOT NULL,
    "cycleId" TEXT NOT NULL,
    "step" TEXT NOT NULL,
    "agent" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "attempt" INTEGER NOT NULL DEFAULT 1,
    "idempotencyKey" TEXT NOT NULL,
    "inputHash" TEXT,
    "outputHash" TEXT,
    "startedAt" TIMESTAMP(3),
    "finishedAt" TIMESTAMP(3),
    "errorCode" TEXT,
    "errorMessage" TEXT,
    "metaJson" TEXT NOT NULL DEFAULT '{}',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "LearningCycleStep_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LearningObjective" (
    "id" TEXT NOT NULL,
    "objectiveId" TEXT NOT NULL,
    "cycleId" TEXT NOT NULL,
    "semanticKey" TEXT NOT NULL,
    "contentHash" TEXT NOT NULL,
    "competencyId" TEXT NOT NULL,
    "descriptorLevel" INTEGER NOT NULL,
    "descriptorPart" TEXT NOT NULL,
    "professionId" TEXT NOT NULL,
    "contextId" TEXT NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "status" TEXT NOT NULL,
    "idStatus" TEXT NOT NULL,
    "payloadJson" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "LearningObjective_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LearningTaskVersion" (
    "id" TEXT NOT NULL,
    "taskId" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "cycleId" TEXT NOT NULL,
    "objectiveId" TEXT NOT NULL,
    "professionId" TEXT NOT NULL,
    "contextId" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "schemaVersion" TEXT NOT NULL,
    "contentHash" TEXT NOT NULL,
    "conditionPublic" TEXT NOT NULL,
    "answerKeyJson" TEXT NOT NULL,
    "payloadJson" TEXT NOT NULL,
    "authorType" TEXT NOT NULL DEFAULT 'generator',
    "authorId" TEXT,
    "changeReason" TEXT,
    "sourceVersionId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "LearningTaskVersion_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LearningMethodologistReview" (
    "id" TEXT NOT NULL,
    "reviewId" TEXT NOT NULL,
    "taskVersionId" TEXT NOT NULL,
    "taskId" TEXT NOT NULL,
    "taskVersion" INTEGER NOT NULL,
    "cycleId" TEXT NOT NULL,
    "independent" BOOLEAN NOT NULL DEFAULT true,
    "separateSession" BOOLEAN NOT NULL DEFAULT true,
    "authorSelfAssessmentVisible" BOOLEAN NOT NULL DEFAULT false,
    "reviewerModel" TEXT,
    "promptVersion" TEXT NOT NULL,
    "verdict" TEXT NOT NULL,
    "perCriterionJson" TEXT NOT NULL,
    "answerChecksJson" TEXT NOT NULL,
    "requiredChangesJson" TEXT NOT NULL,
    "blockingReasonsJson" TEXT NOT NULL,
    "disputedInterpretation" TEXT,
    "ownSolution" TEXT,
    "payloadJson" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "LearningMethodologistReview_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LearningLlmUsage" (
    "id" TEXT NOT NULL,
    "cycleId" TEXT NOT NULL,
    "step" TEXT NOT NULL,
    "objectiveId" TEXT,
    "taskId" TEXT,
    "taskVersion" INTEGER,
    "model" TEXT NOT NULL,
    "promptVersion" TEXT NOT NULL,
    "startedAt" TIMESTAMP(3) NOT NULL,
    "finishedAt" TIMESTAMP(3),
    "cacheHitTokens" INTEGER,
    "cacheMissTokens" INTEGER,
    "outputTokens" INTEGER,
    "tariffVersion" TEXT,
    "currency" TEXT,
    "tariffDate" TEXT,
    "costAmount" DOUBLE PRECISION,
    "costBasis" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "errorCode" TEXT,
    "errorMessage" TEXT,
    "attempt" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "LearningLlmUsage_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LearningTariff" (
    "id" TEXT NOT NULL,
    "version" TEXT NOT NULL,
    "model" TEXT NOT NULL,
    "currency" TEXT NOT NULL,
    "cacheHitPerMillion" DOUBLE PRECISION NOT NULL,
    "cacheMissPerMillion" DOUBLE PRECISION NOT NULL,
    "outputPerMillion" DOUBLE PRECISION NOT NULL,
    "effectiveFrom" TIMESTAMP(3) NOT NULL,
    "effectiveTo" TIMESTAMP(3),
    "confirmed" BOOLEAN NOT NULL DEFAULT false,
    "source" TEXT,
    "createdBy" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "LearningTariff_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LearningPublication" (
    "id" TEXT NOT NULL,
    "cycleId" TEXT NOT NULL,
    "taskId" TEXT NOT NULL,
    "taskVersionId" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "target" TEXT NOT NULL DEFAULT 'simulated_test_catalog',
    "status" TEXT NOT NULL DEFAULT 'published',
    "simulation" BOOLEAN NOT NULL DEFAULT true,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "publishedBy" TEXT NOT NULL,
    "publishedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "rolledBackBy" TEXT,
    "rolledBackAt" TIMESTAMP(3),
    "rollbackReason" TEXT,
    "restoredAt" TIMESTAMP(3),

    CONSTRAINT "LearningPublication_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "LearningAgentConfig_agent_key" ON "LearningAgentConfig"("agent");

-- CreateIndex
CREATE UNIQUE INDEX "LearningCycle_runId_key" ON "LearningCycle"("runId");

-- CreateIndex
CREATE UNIQUE INDEX "LearningCycle_runKey_key" ON "LearningCycle"("runKey");

-- CreateIndex
CREATE INDEX "LearningCycle_status_createdAt_idx" ON "LearningCycle"("status", "createdAt");

-- CreateIndex
CREATE INDEX "LearningCycle_semanticKey_idx" ON "LearningCycle"("semanticKey");

-- CreateIndex
CREATE INDEX "LearningCycleStep_cycleId_idx" ON "LearningCycleStep"("cycleId");

-- CreateIndex
CREATE INDEX "LearningCycleStep_idempotencyKey_idx" ON "LearningCycleStep"("idempotencyKey");

-- CreateIndex
CREATE INDEX "LearningObjective_semanticKey_idx" ON "LearningObjective"("semanticKey");

-- CreateIndex
CREATE UNIQUE INDEX "LearningObjective_objectiveId_version_key" ON "LearningObjective"("objectiveId", "version");

-- CreateIndex
CREATE INDEX "LearningTaskVersion_status_idx" ON "LearningTaskVersion"("status");

-- CreateIndex
CREATE INDEX "LearningTaskVersion_cycleId_idx" ON "LearningTaskVersion"("cycleId");

-- CreateIndex
CREATE UNIQUE INDEX "LearningTaskVersion_taskId_version_key" ON "LearningTaskVersion"("taskId", "version");

-- CreateIndex
CREATE UNIQUE INDEX "LearningMethodologistReview_reviewId_key" ON "LearningMethodologistReview"("reviewId");

-- CreateIndex
CREATE INDEX "LearningMethodologistReview_taskId_taskVersion_idx" ON "LearningMethodologistReview"("taskId", "taskVersion");

-- CreateIndex
CREATE INDEX "LearningMethodologistReview_cycleId_idx" ON "LearningMethodologistReview"("cycleId");

-- CreateIndex
CREATE INDEX "LearningLlmUsage_cycleId_step_idx" ON "LearningLlmUsage"("cycleId", "step");

-- CreateIndex
CREATE INDEX "LearningLlmUsage_taskId_taskVersion_idx" ON "LearningLlmUsage"("taskId", "taskVersion");

-- CreateIndex
CREATE INDEX "LearningLlmUsage_createdAt_idx" ON "LearningLlmUsage"("createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "LearningTariff_version_key" ON "LearningTariff"("version");

-- CreateIndex
CREATE INDEX "LearningPublication_taskId_active_idx" ON "LearningPublication"("taskId", "active");

-- CreateIndex
CREATE INDEX "LearningPublication_cycleId_idx" ON "LearningPublication"("cycleId");

-- CreateIndex
CREATE INDEX "LearningPublication_target_idx" ON "LearningPublication"("target");

-- AddForeignKey
ALTER TABLE "LearningCycleStep" ADD CONSTRAINT "LearningCycleStep_cycleId_fkey" FOREIGN KEY ("cycleId") REFERENCES "LearningCycle"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LearningObjective" ADD CONSTRAINT "LearningObjective_cycleId_fkey" FOREIGN KEY ("cycleId") REFERENCES "LearningCycle"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LearningTaskVersion" ADD CONSTRAINT "LearningTaskVersion_cycleId_fkey" FOREIGN KEY ("cycleId") REFERENCES "LearningCycle"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LearningMethodologistReview" ADD CONSTRAINT "LearningMethodologistReview_cycleId_fkey" FOREIGN KEY ("cycleId") REFERENCES "LearningCycle"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LearningLlmUsage" ADD CONSTRAINT "LearningLlmUsage_cycleId_fkey" FOREIGN KEY ("cycleId") REFERENCES "LearningCycle"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LearningPublication" ADD CONSTRAINT "LearningPublication_cycleId_fkey" FOREIGN KEY ("cycleId") REFERENCES "LearningCycle"("id") ON DELETE CASCADE ON UPDATE CASCADE;

