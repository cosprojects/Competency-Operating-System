import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { describe, it } from "node:test";
import {
  LEARNING_DRAFT_SCHEMA_VERSION,
  LEARNING_INPUT_SCHEMA_VERSION,
  LEARNING_REVIEW_SCHEMA_VERSION,
} from "../src/methodology/v1/learning-automation/constants.ts";
import { LearningEngine } from "../src/methodology/v1/learning-automation/engine.ts";
import {
  syntheticAcceptReviewRaw,
  syntheticFocusDraft,
  syntheticFocusInput,
  syntheticOwnSolution,
  syntheticReviewRaw,
} from "../src/methodology/v1/learning-automation/fixtures.ts";
import {
  BudgetBlockedError,
  BudgetLedger,
  calculateUsageCost,
  estimateUpperBoundCost,
  reconcileUnknownUsage,
  resolveTariff,
  type Tariff,
} from "../src/methodology/v1/learning-automation/budget.ts";
import { FixtureLearningTransport, DeepSeekServerTransport, type LearningChatRequest } from "../src/methodology/v1/learning-automation/transport.ts";
import { InMemoryLearningStore, newId, parseSettings } from "../src/methodology/v1/learning-automation/store.ts";
import { loadSourceAuthority, loadTrackedSnapshot } from "../src/methodology/v1/learning-automation/tracked.ts";
import { filterAllowedSources } from "../src/methodology/v1/learning-automation/sources.ts";
import { computeLevelCoverage } from "../src/methodology/v1/learning-automation/coverage.ts";
import { orchestrationSettingsSchema, type LearningInput } from "../src/methodology/v1/learning-automation/schemas.ts";
import { validateMethodologistReview, parseLearningInput } from "../src/methodology/v1/learning-automation/validators.ts";
import { SYNTHETIC_COMPONENT_TASKS } from "../src/methodology/v1/learning-components/fixtures.ts";
import { validateLearningTask } from "../src/methodology/v1/learning-components/validation.ts";
import { computeLearningEconomics } from "../src/methodology/v1/learning-economics/compute.ts";
import { syntheticEconomicsInput, syntheticEconomicsFixture } from "../src/methodology/v1/learning-economics/fixtures.ts";
import { parseSelectionInput } from "../src/methodology/v1/learning-selection/schemas.ts";
import {
  selectNextLearningObjective,
  selectNextLearningObjectiveWithRuntimePolicy,
} from "../src/methodology/v1/learning-selection/engine.ts";
import { syntheticSelectionInput } from "../src/methodology/v1/learning-selection/fixtures.ts";
import {
  analyzeDependencyRemoval,
  bindLessonResources,
  checkObjectiveCompatibility,
  findCycles,
  planProgram,
  rejectUnsupportedBatchScope,
  validateObjectivePrimaryElement,
  type MaterialCandidate,
} from "../src/methodology/v1/learning-functional/planner.ts";
import {
  buildControlProgramFromRepo,
  checkAllVariantKeys,
  checkVariantKey,
  type BuiltProgram,
  type BuiltVariant,
} from "../src/methodology/v1/learning-functional/program.ts";
import {
  buildBlindPackage,
  checkBlindPackageLeak,
  checkRouteLeaks,
  createReviewJournal,
  createReviewManager,
  applyRevision,
  recordFirstPass,
  recordSecondPass,
  reviewProgramComposition,
  startIndependentReview,
} from "../src/methodology/v1/learning-functional/review.ts";
import {
  classifyClarificationQuestion,
  evaluateOpenSolutionWithAi,
  EXPERIMENTAL_TEST_AI_REVIEW_POLICY,
  handleOpenDispute,
  OBSERVE_AI_REVIEW_POLICY,
  simulateLesson6Progress,
  verifyOpenDecisionTable,
  type EvidenceResolver,
} from "../src/methodology/v1/learning-functional/open-review.ts";
import {
  buildLocalTopicSnapshot,
  buildSyntheticTopicSnapshot,
  evaluateF0Acceptance,
  normalizeUrlForRegistry,
} from "../src/methodology/v1/learning-functional/snapshot.ts";
import {
  analyzeReadiness,
  activateRelease,
  analyzeUpdateEvent,
  assertPublicReadModelHasNoKeys,
  buildDefaultApprovals,
  buildReleaseManifest,
  carryDeferredVerdict,
  createReleaseRegistry,
  rebuildAfterEvent,
  revokeApproval,
  rollbackRelease,
  simulateRelease,
} from "../src/methodology/v1/learning-functional/release.ts";
import {
  buildFunctionalCostReport,
  computeE1Estimate,
  planE1Run,
  reconcileFunctionalCostAmounts,
  summarizeE1Budget,
  type FunctionalCostEntry,
} from "../src/methodology/v1/learning-functional/economics.ts";
import { runIntegrated622Flow } from "../src/methodology/v1/learning-functional/flow.ts";
import { runSyntheticChecklist } from "../src/methodology/v1/learning-functional/scenario.ts";
import { getLesson6Components } from "../src/methodology/v1/learning-functional/index.ts";
import {
  assertRouteViewHasNoClosedKeys,
  assertPublicDtoWhitelist,
  PublicLearningRouteService,
} from "../src/methodology/v1/learning-functional/route.ts";
import {
  solveBlindPackageConcrete,
  keyFingerprintOf,
} from "../src/methodology/v1/learning-functional/synthetic-solver.ts";
import { SharedBudgetLedger } from "../src/methodology/v1/learning-functional/budget.ts";
import {
  PersonalLearningService,
  type ServerContext,
} from "../src/methodology/v1/learning-functional/store.ts";
import { CONTROL_PROGRAM_SPEC, type ProgramSpec } from "../src/methodology/v1/learning-functional/control-spec.ts";

const root = process.cwd();
const snapshot = await loadTrackedSnapshot(root);
const authority = await loadSourceAuthority(root);
const NOW = () => new Date("2026-12-29T10:00:00.000Z");

const TEST_TARIFF: Tariff = {
  version: "tariff-functional-1",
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
    effectiveTo: null,
    confirmed: true,
    source: TEST_TARIFF.source ?? null,
    createdBy: "fixture",
    createdAt: NOW().toISOString(),
  });
  const engine = new LearningEngine({ store, transport: new FixtureLearningTransport([]), authority, tracked: snapshot, now: NOW });
  await engine.updateAgentConfig({
    config: {
      agent: "generator",
      name: "Генератор",
      model: "fixture",
      promptVersion: "learning-generator-v1",
      enabled: true,
      order: 1,
      dependsOn: [],
    },
    actor: { email: "fixture@example.test" },
    reason: "синтетическая модель fixture",
  });
  await engine.updateAgentConfig({
    config: {
      agent: "methodologist",
      name: "Методолог",
      model: "fixture",
      promptVersion: "learning-methodologist-own-v1+learning-methodologist-compare-v1",
      enabled: true,
      order: 2,
      dependsOn: ["generator"],
    },
    actor: { email: "fixture@example.test" },
    reason: "синтетическая модель fixture",
  });
  await engine.updateSettings({
    patch: {
      currency: "USD",
      tariffVersion: TEST_TARIFF.version,
      limitRunAmount: 10,
      limitDayAmount: 10,
      limitMonthAmount: 10,
      ...patch,
    },
    actor: { email: "fixture@example.test" },
    reason: "настройка синтетического бюджета",
  });
}

function liveInput(
  runKey = "manual:live:1",
  budget: {
    currency: string | null;
    limitRunAmount: number | null;
    limitDayAmount: number | null;
    limitMonthAmount: number | null;
    tariffVersion: string | null;
  } = { currency: "USD", limitRunAmount: 10, limitDayAmount: 10, limitMonthAmount: 10, tariffVersion: TEST_TARIFF.version },
): LearningInput {
  const input = syntheticFocusInput(snapshot, { runId: `SYNTH-LIVE-${runKey}`, runKey });
  input.cycle.mode = "live";
  input.cycle.budget = budget;
  input.policies.allowPaidCalls = true;
  return input;
}

function envelopeForVariant(variant: BuiltVariant, response: unknown): Record<string, unknown> {
  return {
    variantId: variant.id,
    taskId: variant.task.taskId,
    taskVersion: variant.task.taskVersion,
    componentId: variant.task.componentId,
    componentVersion: variant.task.componentVersion,
    paramsVersion: variant.task.params.paramsVersion,
    responseVersion: variant.task.responseVersion,
    format: variant.task.format,
    response,
  };
}

function deepCloneValue<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

function fixtureAcceptedTransport(input = syntheticFocusInput(snapshot), review = syntheticAcceptReviewRaw()) {
  return new FixtureLearningTransport([
    JSON.stringify(syntheticFocusDraft(input)),
    JSON.stringify(syntheticOwnSolution()),
    JSON.stringify(review),
  ]);
}

describe("DS-10.1 · F0 исходное состояние и воспроизводимость", () => {
  it("F0-01: локальный снимок выводит 8 ID, 8 разборов, 6 accepted-пар, 2 needs_confirmation, 15→14 ссылок и 0 совпадений", async () => {
    const result = await evaluateF0Acceptance(root);
    assert.equal(result.acceptance.ok, true, result.acceptance.differences.join("; "));
    assert.deepEqual(result.acceptance.actual, {
      uniqueElements: 8,
      guides: 8,
      activeAcceptedPairs: 6,
      needsConfirmation: 2,
      guideLinksTotal: 15,
      guideLinksUnique: 14,
      registryMatches: 0,
    });
    assert.equal(result.snapshot.topic.previousTopic, "ux-information-architecture");
    assert.equal(result.snapshot.topic.nextTopic, "ux-requirements");
    assert.equal(result.snapshot.topic.blockId, "comp_e4f2ab2892c2");
    assert.equal(result.snapshot.countsInRealCoverage, true);
    assert.equal((result.snapshot.versions.modelVersion ?? "").length > 0, true);
  });

  it("F0-02: изолированный синтетический случай не засчитывается в фактическое покрытие и имеет отрицательную ветку", () => {
    const positive = buildSyntheticTopicSnapshot({ negative: false });
    const negative = buildSyntheticTopicSnapshot({ negative: true });
    assert.equal(positive.synthetic, true);
    assert.equal(positive.countsInRealCoverage, false);
    assert.notEqual(positive.elements.length, 8);
    assert.equal(positive.elements.some((item) => item.kind === "skill"), true);
    assert.equal(negative.guides.withOkGuide, 0);
    assert.equal(negative.gaps.some((gap) => gap.code === "GUIDE_MISSING"), true);
    assert.equal(negative.gaps.some((gap) => gap.code === "SYNTHETIC_NOT_FACTUAL"), true);
    assert.equal(normalizeUrlForRegistry("https://example.invalid/doc#frag/"), "https://example.invalid/doc");
  });
});

describe("DS-10.1 · Аудит run3: строгие права, защита выпуска, публичные DTO и полный маршрут 20/20", () => {
  it("R3-ROUTE-02: изолированный тестовый зачёт открытых решений даёт 20/20, 8 занятий, 5 этапов и освоение без грейда", async () => {
    const tempDir = await mkdtemp(path.join(os.tmpdir(), "axiona-route-iso-"));
    const filePath = path.join(tempDir, "personal.json");
    try {
      const program = await buildControlProgramFromRepo(root);
      let clock = Date.parse("2026-12-29T16:00:00.000Z");
      const context = (): ServerContext => ({
        authenticatedLearnerRef: "SYN-ROUTE-ISO-LEARNER",
        professionId: "it.uxui",
        gradeId: "designer",
        programEdition: program.version,
        now: () => new Date((clock += 30_000)),
      });
      const service = await PersonalLearningService.load({ filePath });
      service.registerProgram({ edition: program.version, program });
      const route = new PublicLearningRouteService({ service, program, isolatedSyntheticTestMode: true });
      const initial = await route.getRoute(context());
      assert.equal(initial.ok, true);
      if (!initial.ok) return;
      assert.equal(initial.route.progress.openAssessorMode, "isolated_synthetic_test");
      assert.equal(initial.route.progress.openCreditAllowed, true);
      assert.equal(initial.route.grade, null);
      assert.equal(initial.route.gradeAwarded, false);
      const orderIds = initial.route.positions.map((item) => item.positionId);
      for (const positionId of orderIds) {
        const opened = await route.openPosition(context(), positionId);
        assert.equal(opened.ok, true, `${positionId}: ${"error" in opened ? opened.error : ""}`);
        if (!opened.ok) return;
        assert.equal(assertPublicDtoWhitelist(opened).ok, true, assertPublicDtoWhitelist(opened).issues.join("; "));
        const variant = program.positions.find((item) => item.id === positionId)!.variants[0]!;
        const solution = solveBlindPackageConcrete(buildBlindPackage({ variant })).solution;
        const result = await route.submitPosition(context(), {
          positionId,
          submissionKey: `iso-${positionId}`,
          response: solution,
        });
        assert.equal(result.ok, true, `${positionId}: ${"error" in result ? result.error : ""}`);
        if (!result.ok) return;
        assert.equal(assertPublicDtoWhitelist(result).ok, true, assertPublicDtoWhitelist(result).issues.join("; "));
        assert.equal(result.credit.credited, true, positionId);
        assert.equal(result.credit.status, "credited");
        assert.equal(result.route.positions.find((item) => item.positionId === positionId)?.status, "credited");
        assert.equal(result.grade, null);
        assert.equal(result.gradeAwarded, false);
        if (variant.format === "open_solution") {
          assert.equal((result.openAssessment as any)?.mode, "isolated_synthetic_test");
          assert.equal((result.openAssessment as any)?.credited, true);
        }
      }
      const final = await route.getRoute(context());
      assert.equal(final.ok, true);
      if (!final.ok) return;
      assert.equal(final.route.progress.positionsCredited, 20);
      assert.equal(final.route.progress.positionsAwaitingReview, 0);
      assert.equal(final.route.progress.lessonsCompleted, 8);
      assert.equal(final.route.progress.stagesCompleted, 5);
      assert.equal(final.route.mastered, true);
      assert.equal(final.route.progress.mastered, true);
      assert.equal(final.route.grade, null);
      assert.equal(final.route.gradeAwarded, false);
      assert.equal(final.route.safety.gradeAssigned, false);
      assert.equal(final.route.safety.includesClosedKeys, false);
      assert.equal(final.route.positions.every((item) => item.status === "credited"), true);
      assert.equal(assertPublicDtoWhitelist(final.route).ok, true);
    } finally {
      await rm(tempDir, { recursive: true, force: true });
    }
  });

  it("R3-ROUTE-03: публичные DTO без сырых данных; уточнение не открывает шаг, старое ожидание не скрывает новую ошибку; помощь/черновик/разбор/спор через сервис", async () => {
    const tempDir = await mkdtemp(path.join(os.tmpdir(), "axiona-route-dto-"));
    const filePath = path.join(tempDir, "personal.json");
    try {
      const program = await buildControlProgramFromRepo(root);
      let clock = Date.parse("2026-12-29T17:00:00.000Z");
      const context = (overrides: Partial<ServerContext> = {}): ServerContext => ({
        authenticatedLearnerRef: "SYN-ROUTE-DTO-LEARNER",
        professionId: "it.uxui",
        gradeId: "designer",
        programEdition: program.version,
        now: () => new Date((clock += 30_000)),
        ...overrides,
      });
      const service = await PersonalLearningService.load({ filePath });
      service.registerProgram({ edition: program.version, program });
      const route = new PublicLearningRouteService({ service, program });
      const opened11 = await route.openPosition(context(), "1.1");
      assert.equal(opened11.ok, true);
      if (!opened11.ok) return;
      assert.equal("variantId" in (opened11.lessonView.variant as any), false);
      assert.equal("taskId" in (opened11.lessonView.variant as any), false);
      assert.equal(assertPublicDtoWhitelist(opened11).ok, true, assertPublicDtoWhitelist(opened11).issues.join("; "));
      // Ошибка: публичный DTO с проверкой критериев и пояснением, без сырого attempt/evaluation/stored.
      const wrong = await route.submitPosition(context(), {
        positionId: "1.1",
        submissionKey: "dto-1.1-wrong",
        response: { selectedOptionIds: ["q1-a"] },
      });
      assert.equal(wrong.ok, true);
      if (!wrong.ok) return;
      assert.equal(wrong.state, "wrong_answer");
      assert.equal(wrong.checks.length > 0, true);
      assert.equal(typeof wrong.explanation.text, "string");
      assert.equal(Object.prototype.hasOwnProperty.call(wrong, "attempt"), false);
      assert.equal(Object.prototype.hasOwnProperty.call(wrong, "evaluation"), false);
      assert.equal(Object.prototype.hasOwnProperty.call(wrong, "stored"), false);
      assert.equal("attemptId" in wrong, false);
      assert.equal("scopeKey" in wrong, false);
      assert.equal(assertPublicDtoWhitelist(wrong).ok, true, assertPublicDtoWhitelist(wrong).issues.join("; "));
      // Помощь и черновик: только через сервис, с проверкой доступности и без внутренних ID.
      const lockedDraft = await route.saveDraft(context(), {
        positionId: "1.2",
        draftText: "Нельзя сохранить в закрытую позицию",
        expectedRevision: null,
      });
      assert.equal(lockedDraft.ok, false);
      assert.equal("error" in lockedDraft && lockedDraft.error, "POSITION_LOCKED");
      const draft = await route.saveDraft(context(), {
        positionId: "1.1",
        draftText: "Черновик через публичный сервис",
        expectedRevision: null,
      });
      assert.equal(draft.ok, true);
      if (draft.ok) {
        assert.equal(draft.draft.text, "Черновик через публичный сервис");
        assert.equal("variantId" in (draft.draft as any), false);
        assert.equal(assertPublicDtoWhitelist(draft).ok, true);
      }
      const lockedHelp = await route.openHelp(context(), { positionId: "1.2", level: 1 });
      assert.equal(lockedHelp.ok, false);
      assert.equal("error" in lockedHelp && lockedHelp.error, "POSITION_LOCKED");
      const explanation = await route.openExplanation(context(), { positionId: "1.1" });
      assert.equal(explanation.ok, true);
      if (explanation.ok) {
        assert.equal("rationale" in (explanation as any), false);
        assert.equal("referenceSolution" in (explanation as any), false);
        assert.equal("attemptId" in (explanation as any), false);
        assert.equal(assertPublicDtoWhitelist(explanation).ok, true);
      }
      // Закрываем доступные закрытые позиции до первой открытой 2.3.
      const closedPrefix = ["1.1", "1.2", "2.1", "2.2"];
      for (const positionId of closedPrefix) {
        const variant = program.positions.find((item) => item.id === positionId)!.variants[0]!;
        const response = solveBlindPackageConcrete(buildBlindPackage({ variant })).solution;
        const submitted = await route.submitPosition(context(), {
          positionId,
          submissionKey: `dto-pass-${positionId}`,
          response,
        });
        assert.equal(submitted.ok, true, positionId);
        if (submitted.ok) assert.equal(submitted.credit.credited, true, positionId);
      }
      const help = await route.openHelp(context(), { positionId: "1.1", level: 1 });
      assert.equal(help.ok, true);
      if (help.ok) {
        assert.equal("variantId" in (help as any), false);
        assert.equal("replacementVariantId" in (help as any), false);
        assert.equal(assertPublicDtoWhitelist(help).ok, true);
      }
      const open23 = await route.openPosition(context(), "2.3");
      assert.equal(open23.ok, true);
      const partialText = "Связаны шаг, наблюдение и затруднение. Дополнительный текст без новых критериев и без лишних деталей, чтобы ответ соответствовал объёму и условию учебного задания.";
      const clarifySubmit = await route.submitPosition(context(), {
        positionId: "2.3",
        submissionKey: "dto-2.3-partial",
        response: { text: partialText },
      });
      assert.equal(clarifySubmit.ok, true);
      if (!clarifySubmit.ok) return;
      assert.equal(clarifySubmit.state, "clarification");
      assert.equal(clarifySubmit.credit.credited, false);
      assert.equal(clarifySubmit.route.positions.find((item) => item.positionId === "2.3")?.status, "needs_clarification");
      assert.equal(clarifySubmit.route.positions.find((item) => item.positionId === "3.1")?.accessible, false);
      assert.equal(clarifySubmit.route.progress.positionsNeedingClarification, 1);
      assert.equal(assertPublicDtoWhitelist(clarifySubmit).ok, true);
      const lockedClarify = await route.clarifyPosition(context(), { positionId: "3.1", supplement: "Уточнение" });
      assert.equal(lockedClarify.ok, false);
      assert.equal("error" in lockedClarify && lockedClarify.error, "POSITION_LOCKED");
      const good23 = solveBlindPackageConcrete(
        buildBlindPackage({ variant: program.positions.find((item) => item.id === "2.3")!.variants[0]! }),
      ).solution as { text: string };
      const clarified = await route.clarifyPosition(context(), { positionId: "2.3", supplement: good23.text });
      assert.equal(clarified.ok, true);
      if (clarified.ok) {
        assert.equal(clarified.route.positions.find((item) => item.positionId === "2.3")?.status, "awaiting_review");
        assert.equal(clarified.route.positions.find((item) => item.positionId === "3.1")?.accessible, true);
        assert.equal(assertPublicDtoWhitelist(clarified).ok, true);
      }
      // Новая ошибка поверх старого ожидания: последняя релевантная попытка важнее.
      const wrongOpenText = "Короткий ответ без подробностей, просто набор слов для достаточной длины, чтобы формальная проверка объёма прошла успешно и без лишних замечаний.";
      const newWrong = await route.submitPosition(context(), {
        positionId: "2.3",
        submissionKey: "dto-2.3-wrong",
        response: { text: wrongOpenText },
      });
      assert.equal(newWrong.ok, true);
      if (!newWrong.ok) return;
      assert.equal(newWrong.state, "wrong_answer");
      assert.equal(newWrong.route.positions.find((item) => item.positionId === "2.3")?.status, "needs_revision");
      assert.equal(newWrong.route.positions.find((item) => item.positionId === "3.1")?.accessible, false);
      const disputed = await route.disputePosition(context(), { positionId: "2.3", text: good23.text });
      assert.equal(disputed.ok, true);
      if (disputed.ok) {
        assert.equal(assertPublicDtoWhitelist(disputed).ok, true);
      }
      const secondDispute = await route.disputePosition(context(), { positionId: "2.3", text: good23.text });
      assert.equal(secondDispute.ok, false);
      assert.equal("error" in secondDispute && secondDispute.error, "DISPUTE_LIMIT");
      // Чужая область и чужая роль не получают доступ.
      const otherLearner = context({ authenticatedLearnerRef: "SYN-ROUTE-DTO-OTHER" });
      const foreignOpen = await route.openPosition(otherLearner, "2.3");
      assert.equal(foreignOpen.ok, false);
      assert.equal("error" in foreignOpen && foreignOpen.error, "POSITION_LOCKED");
      const evaluatorRoute = await route.getRoute(context({ authority: { role: "evaluator", actorId: "e1", permissions: ["assessment:write"] } }));
      assert.equal(evaluatorRoute.ok, false);
      assert.equal("error" in evaluatorRoute && evaluatorRoute.error, "FORBIDDEN");
    } finally {
      await rm(tempDir, { recursive: true, force: true });
    }
  });

  it("R3-LATE-01: assessment:observe/write не дают зачёт даже с policyAllowsCredit; синтетический зачёт только system+synthetic_credit+isolatedTestMode", async () => {
    const program = await buildControlProgramFromRepo(root);
    const service = await PersonalLearningService.load();
    service.registerProgram({ edition: program.version, program });
    const variant = program.positions.find((item) => item.id === "6.3")!.variants[0]!;
    const solution = solveBlindPackageConcrete(buildBlindPackage({ variant })).solution as { text: string };
    const attemptFor = async (learner: string): Promise<string> => {
      const context: ServerContext = {
        authenticatedLearnerRef: learner,
        professionId: "it.uxui",
        gradeId: "designer",
        programEdition: program.version,
      };
      await service.openLesson(context, { positionId: "6.3" });
      const submitted = await service.submit(context, {
        positionId: "6.3",
        submissionKey: `late-key-${learner}`,
        payload: envelopeForVariant(variant, solution),
      });
      assert.equal(submitted.ok, true);
      return "attempt" in submitted ? submitted.attempt!.attemptId : "";
    };
    const cases: Array<{
      name: string;
      authority: NonNullable<ServerContext["authority"]>;
      isolatedTestMode?: boolean;
      policyAllowsCredit: boolean;
      expectCredited: boolean;
    }> = [
      {
        name: "observe-with-credit-flag",
        authority: { role: "evaluator", actorId: "e-obs", permissions: ["assessment:observe"] },
        policyAllowsCredit: true,
        expectCredited: false,
      },
      {
        name: "write-with-credit-flag",
        authority: { role: "evaluator", actorId: "e-write", permissions: ["assessment:write"] },
        policyAllowsCredit: true,
        expectCredited: false,
      },
      {
        name: "system-synthetic-credit-not-isolated",
        authority: { role: "system", actorId: "s-noiso", permissions: ["assessment:synthetic_credit"] },
        policyAllowsCredit: true,
        expectCredited: false,
      },
      {
        name: "system-observe-isolated",
        authority: { role: "system", actorId: "s-obs", permissions: ["assessment:observe"] },
        isolatedTestMode: true,
        policyAllowsCredit: true,
        expectCredited: false,
      },
      {
        name: "system-synthetic-credit-isolated",
        authority: { role: "system", actorId: "s-iso", permissions: ["assessment:synthetic_credit"] },
        isolatedTestMode: true,
        policyAllowsCredit: true,
        expectCredited: true,
      },
    ];
    for (const item of cases) {
      const learner = `SYN-LATE-${item.name}`;
      const attemptId = await attemptFor(learner);
      const context: ServerContext = {
        authenticatedLearnerRef: learner,
        professionId: "it.uxui",
        gradeId: "designer",
        programEdition: program.version,
        authority: item.authority,
        isolatedTestMode: item.isolatedTestMode,
      };
      const applied = await service.applyLateResult(context, {
        attemptId,
        lateResult: { verdict: "passed", policyAllowsCredit: item.policyAllowsCredit, reason: item.name },
      });
      assert.equal(applied.ok, true, item.name);
      assert.equal("credited" in applied && applied.credited, item.expectCredited, item.name);
      if (item.expectCredited) {
        assert.equal("state" in applied && applied.state, "independent_success", item.name);
        assert.equal("creditStatus" in applied && applied.creditStatus, "credited", item.name);
      } else {
        assert.equal("state" in applied && applied.state, "awaiting", item.name);
        assert.equal("creditStatus" in applied && applied.creditStatus, "pending_policy", item.name);
      }
    }
    const noPermission = await service.applyLateResult(
      {
        authenticatedLearnerRef: "SYN-LATE-NOPERM",
        professionId: "it.uxui",
        gradeId: "designer",
        programEdition: program.version,
        authority: { role: "system", actorId: "s-none", permissions: [] },
        isolatedTestMode: true,
      },
      { attemptId: await attemptFor("SYN-LATE-NOPERM"), lateResult: { verdict: "passed", policyAllowsCredit: true } },
    );
    assert.equal(noPermission.ok, false);
    assert.equal("error" in noPermission && noPermission.error, "FORBIDDEN");
  });

  it("R3-RELEASE-01: нет fallback по имени, запрет learner даже с правом, защита манифеста/чужой версии/среды/отзыва", async () => {
    const program = await buildControlProgramFromRepo(root);
    const registry = createReleaseRegistry();
    const approvals = buildDefaultApprovals({ program, environment: "simulated_test_catalog" });
    // Нет полномочий — отказ даже для «fixture-owner» и даже с правом у learner.
    assert.equal(
      simulateRelease({
        program,
        registry,
        input: { approvals, environment: "simulated_test_catalog", actor: "fixture-owner", reason: "без authority" },
      }).ok,
      false,
    );
    assert.equal(
      simulateRelease({
        program,
        registry,
        input: { approvals, environment: "simulated_test_catalog", actor: "fixture-owner", reason: "чужой actorId" },
        authority: { role: "system", actorId: "other-actor", permissions: ["release:build"] },
      }).ok,
      false,
    );
    assert.equal(
      simulateRelease({
        program,
        registry,
        input: { approvals, environment: "simulated_test_catalog", actor: "learner-1", reason: "learner с правом" },
        authority: { role: "learner", actorId: "learner-1", permissions: ["release:build", "release:activate"] },
      }).ok,
      false,
    );
    const trustedBuild = simulateRelease({
      program,
      registry,
      input: { approvals, environment: "simulated_test_catalog", actor: "fixture-owner", reason: "доверенная сборка" },
      authority: { role: "system", actorId: "fixture-owner", permissions: ["release:build"] },
    });
    assert.equal(trustedBuild.ok, true);
    const trustedManifest = trustedBuild.manifest;
    const publisher = { role: "publisher" as const, actorId: "pub-1", permissions: ["release:activate", "release:rollback", "release:revoke"] };
    // Роль не подходит к праву активации.
    assert.equal(
      activateRelease({
        registry,
        manifest: trustedManifest,
        actor: "fixture-owner",
        reason: "methodologist activate",
        authority: { role: "methodologist", actorId: "fixture-owner", permissions: ["release:activate"] },
      }).ok,
      false,
    );
    assert.equal(
      activateRelease({
        registry,
        manifest: trustedManifest,
        actor: "pub-1",
        reason: "operator activate",
        authority: { role: "operator", actorId: "pub-1", permissions: ["release:activate"] },
      }).ok,
      false,
    );
    // Активация доверенного манифеста.
    const activated = activateRelease({
      registry,
      manifest: trustedManifest,
      actor: "pub-1",
      reason: "активация",
      authority: publisher,
    });
    assert.equal(activated.ok, true);
    // Подмена манифеста после сборки/активации.
    const tamperedSnapshot = deepCloneValue(trustedManifest);
    tamperedSnapshot.snapshot.lessonIds = ["tampered-lesson"];
    const tamperedActivate = activateRelease({
      registry,
      manifest: tamperedSnapshot,
      actor: "pub-1",
      reason: "подмена",
      authority: publisher,
    });
    assert.equal(tamperedActivate.ok, false);
    assert.ok(tamperedActivate.issues.some((issue) => issue.includes("digest") || issue.includes("подмен")));
    assert.equal(registry.activeByKey["ux-user-flows:simulated_test_catalog"], trustedManifest.releaseId);
    // Чужой/несуществующий выпуск и смена среды.
    const foreign = deepCloneValue(trustedManifest);
    foreign.releaseId = "REL-FOREIGN-1";
    foreign.competencyId = "other-comp";
    assert.equal(
      activateRelease({ registry, manifest: foreign, actor: "pub-1", reason: "чужой", authority: publisher }).ok,
      false,
    );
    const envChanged = deepCloneValue(trustedManifest);
    envChanged.environment = "public_catalog";
    const envAttempt = activateRelease({ registry, manifest: envChanged, actor: "pub-1", reason: "смена среды", authority: publisher });
    assert.equal(envAttempt.ok, false);
    // Откат в чужую компетенцию/среду и без прав.
    const foreignRollback = rollbackRelease({
      registry,
      competencyId: "other-comp",
      environment: "simulated_test_catalog",
      targetReleaseId: trustedManifest.releaseId,
      actor: "pub-1",
      reason: "чужой откат",
      authority: publisher,
    });
    assert.equal(foreignRollback.ok, false);
    assert.ok(foreignRollback.issues.some((issue) => issue.includes("чужой")));
    const envRollback = rollbackRelease({
      registry,
      competencyId: "ux-user-flows",
      environment: "public_catalog",
      targetReleaseId: trustedManifest.releaseId,
      actor: "pub-1",
      reason: "смена среды отката",
      authority: publisher,
    });
    assert.equal(envRollback.ok, false);
    // Отзыв: без прав нельзя, learner даже с правом нельзя, после отзыва активация/откат блокируются.
    assert.equal(
      revokeApproval({
        registry,
        targetType: "variant",
        targetId: "1.1-primary",
        targetVersion: 1,
        kind: "content",
        actor: "fixture-owner",
        reason: "без полномочий",
      }).ok,
      false,
    );
    assert.equal(
      revokeApproval({
        registry,
        targetType: "variant",
        targetId: "1.1-primary",
        targetVersion: 1,
        kind: "content",
        actor: "learner-1",
        reason: "learner с правом",
        authority: { role: "learner", actorId: "learner-1", permissions: ["release:revoke"] },
      }).revoked,
      false,
    );
    const revoked = revokeApproval({
      registry,
      targetType: "variant",
      targetId: "1.1-primary",
      targetVersion: 1,
      kind: "content",
      actor: "pub-1",
      reason: "законный отзыв",
      authority: publisher,
    });
    assert.equal(revoked.ok, true);
    const activationAfterRevoke = activateRelease({
      registry,
      manifest: trustedManifest,
      actor: "pub-1",
      reason: "активация после отзыва",
      authority: publisher,
    });
    assert.equal(activationAfterRevoke.ok, false);
    assert.ok(activationAfterRevoke.issues.some((issue) => issue.includes("отозван")));
    const rollbackAfterRevoke = rollbackRelease({
      registry,
      competencyId: "ux-user-flows",
      environment: "simulated_test_catalog",
      targetReleaseId: trustedManifest.releaseId,
      actor: "pub-1",
      reason: "откат после отзыва",
      authority: publisher,
    });
    assert.equal(rollbackAfterRevoke.ok, false);
    assert.ok(rollbackAfterRevoke.issues.some((issue) => issue.includes("отозван")));
  });
});

describe("DS-10.1 · F2 планировщик программы и содержание", () => {
  it("F2-01: контрольный план выводит 5 этапов, 8 занятий и 20 позиций без зашитых чисел планировщика", async () => {
    const program = await buildControlProgramFromRepo(root);
    assert.equal(program.plan.stages.length, 5);
    assert.equal(program.plan.lessons.length, 8);
    assert.equal(program.plan.positions.length, 20);
    assert.deepEqual(program.plan.coverage.byFormat, {
      quiz: 4,
      comparison: 4,
      error_finding: 4,
      sequence: 3,
      open_solution: 5,
    });
    assert.equal(program.plan.coverage.elementsWithLesson, 8);
    assert.equal(program.plan.orderReasoning.length, 20);
    assert.equal(program.plan.table.length, 20);
    assert.equal(program.plan.gaps.some((gap) => gap.code === "THEORY_SEARCH_REQUEST"), true);
    assert.equal(program.plan.gaps.some((gap) => gap.code === "READING_SEARCH_REQUEST"), true);
  });

  it("F2-02: малый синтетический пример с другим составом и порядком переносим", () => {
    const syntheticSpec: ProgramSpec = {
      professionId: "it.graphic",
      professionLabel: "Графический дизайнер",
      competencyId: "syn-topic",
      blockId: "syn_block",
      language: "ru",
      contextId: "CTX-SYN",
      roleContext: "Синтетический контекст",
      topic: "Синтетическая тема",
      elements: [
        { id: "syn_tag_s1", kind: "skill", title: "Навык 1", order: 2 },
        { id: "syn_tag_k1", kind: "knowledge", title: "Знание 1", order: 1 },
      ],
      stages: [
        { id: "s1", order: 1, title: "Этап 1", result: "Результат 1" },
        { id: "s2", order: 2, title: "Этап 2", result: "Результат 2" },
      ],
      positions: [
        {
          id: "1.1",
          elementId: "syn_tag_k1",
          stage: "s1",
          stageOrder: 1,
          lessonOrder: 1,
          stageResult: "Результат 1",
          orderRationale: "Сначала знание",
          title: "Знание",
          action: "распознать признак",
          conditions: "Даны два признака",
          result: "Выбран верный признак",
          criteria: ["Признак выбран верно"],
          primary: {
            format: "quiz",
            question: "Какой признак верный?",
            selectionMode: "single",
            options: [{ id: "a", label: "Верный" }, { id: "b", label: "Неверный" }],
            correctIds: ["a"],
            rationale: "Верный признак подтверждён условием.",
          },
          reserve: {
            format: "quiz",
            question: "Какой другой признак верный?",
            selectionMode: "single",
            options: [{ id: "a2", label: "Верный" }, { id: "b2", label: "Неверный" }],
            correctIds: ["a2"],
            rationale: "Верный признак подтверждён условием резерва.",
          },
        },
        {
          id: "2.1",
          elementId: "syn_tag_s1",
          stage: "s2",
          stageOrder: 2,
          lessonOrder: 2,
          stageResult: "Результат 2",
          orderRationale: "После знания",
          title: "Навык",
          action: "применить действие",
          conditions: "Дано действие",
          result: "Действие выполнено",
          criteria: ["Действие выполнено верно"],
          mandatoryPrerequisites: ["1.1"],
          primary: {
            format: "comparison",
            prompt: "Какой вариант лучше?",
            options: [{ id: "v1", label: "Вариант 1" }, { id: "v2", label: "Вариант 2" }],
            criteria: [{ id: "c1", label: "Критерий", optionValues: { v1: "Да", v2: "Нет" } }],
            preferredOptionId: "v1",
            acceptedOptionIds: ["v1"],
            rationale: "Вариант 1 удовлетворяет критерию.",
          },
          reserve: {
            format: "comparison",
            prompt: "Какой другой вариант лучше?",
            options: [{ id: "w1", label: "Вариант 1" }, { id: "w2", label: "Вариант 2" }],
            criteria: [{ id: "c1", label: "Критерий", optionValues: { w1: "Да", w2: "Нет" } }],
            preferredOptionId: "w1",
            acceptedOptionIds: ["w1"],
            rationale: "Вариант 1 удовлетворяет критерию резерва.",
          },
        },
      ],
      contextFacts: ["Синтетический факт"],
      contextLimits: ["Синтетическое ограничение"],
      sourcesNote: "Синтетика",
    };
    const snap = buildSyntheticTopicSnapshot({ negative: false });
    const plan = planProgram({ spec: syntheticSpec, snapshot: snap });
    assert.equal(plan.coverage.positions, 2);
    assert.equal(plan.coverage.byFormat.quiz, 1);
    assert.equal(plan.coverage.byFormat.comparison, 1);
    assert.equal(plan.dependencies.mandatory.length, 1);
    assert.equal(plan.blocks.length, 0);
  });

  it("F2-03: основной элемент знания не требует выдуманного навыка, конфликт ID явный", () => {
    const knowledgeOk = validateObjectivePrimaryElement({
      objectiveId: "OBJ-K",
      elementId: "tag_k",
      primaryElement: { kind: "knowledge", id: "tag_k" },
      knowledgeIds: ["tag_k"],
      skillBindingsExisting: [],
    });
    assert.equal(knowledgeOk.length, 0);
    const missing = validateObjectivePrimaryElement({
      objectiveId: "OBJ-LEGACY",
      elementId: "tag_k",
      legacySkillOnly: true,
    });
    assert.equal(missing.some((item) => item.code === "PRIMARY_ELEMENT_MISSING"), true);
    const conflict = validateObjectivePrimaryElement({
      objectiveId: "OBJ-CONFLICT",
      elementId: "tag_other",
      primaryElement: { kind: "skill", id: "tag_skill" },
    });
    assert.equal(conflict.some((item) => item.code === "PRIMARY_ELEMENT_CONFLICT"), true);
  });

  it("F2-04: удаление обязательной зависимости блокирует только затронутые шаги", () => {
    const spec: ProgramSpec = JSON.parse(JSON.stringify(CONTROL_PROGRAM_SPEC));
    spec.positions.find((item) => item.id === "6.2")!.mandatoryPrerequisites = ["6.1"];
    const snap = buildSyntheticTopicSnapshot({ negative: false });
    const plan = planProgram({ spec, snapshot: snap });
    const removal = analyzeDependencyRemoval(plan, { from: "6.1", to: "6.2" });
    assert.deepEqual(removal.blockedPositions, ["6.2"]);
    assert.equal(removal.unaffectedPositions.includes("6.1"), true);
    assert.equal(removal.unaffectedPositions.includes("7.1"), true);
    assert.equal(removal.affectedLessons.length, 1);
    assert.ok(removal.unaffectedLessons.length >= 7);
  });

  it("F2-05: выявляются циклы, пропуски и недостижимые позиции", () => {
    const spec: ProgramSpec = JSON.parse(JSON.stringify(CONTROL_PROGRAM_SPEC));
    spec.positions.find((item) => item.id === "6.1")!.mandatoryPrerequisites = ["6.2"];
    spec.positions.find((item) => item.id === "6.2")!.mandatoryPrerequisites = ["6.1"];
    spec.positions.find((item) => item.id === "7.1")!.mandatoryPrerequisites = ["missing-position"];
    const plan = planProgram({ spec, snapshot: buildSyntheticTopicSnapshot({ negative: false }) });
    assert.equal(plan.blocks.some((item) => item.code === "DEPENDENCY_CYCLE"), true);
    assert.equal(plan.blocks.some((item) => item.code === "MISSING_PREREQUISITE"), true);
    assert.equal(findCycles({ nodes: ["a", "b"], edges: [{ from: "a", to: "b" }, { from: "b", to: "a" }] }).length, 1);
  });

  it("F2-06: совместимость общего знания проверяется по действию, условиям и критерию, а не по названию", () => {
    const sameTitleDifferent = checkObjectiveCompatibility(
      { title: "Пользовательские сценарии", action: "построить путь", conditions: "одна форма", criteria: ["путь связен"] },
      { title: "Пользовательские сценарии", action: "сравнить паттерны", conditions: "три товара", criteria: ["паттерн выбран"] },
    );
    assert.equal(sameTitleDifferent.compatible, false);
    assert.equal(sameTitleDifferent.titleOnly, true);
    const compatible = checkObjectiveCompatibility(
      { title: "A", action: "построить путь", conditions: "одна форма", criteria: ["путь связен"] },
      { title: "B", action: "построить путь", conditions: "одна форма", criteria: ["путь связен"] },
    );
    assert.equal(compatible.compatible, true);
  });

  it("F2-07: неподтверждённый источник не становится допущенным, discoveryOnly не основание, поиск без выдуманного ID", async () => {
    const local = await buildLocalTopicSnapshot(root);
    const registry = JSON.parse(await readFile("src/methodology/v1/learning-sources/registry.json", "utf8"));
    const review = JSON.parse(await readFile("release/beta-1-source-review.json", "utf8"));
    const candidates: MaterialCandidate[] = [
      {
        id: "material_a4346a1e6d96",
        title: "Неподтверждённый материал",
        url: "https://habr.com/ru/articles/166077/",
        elementIds: ["tag_2ec2ac0348f8"],
        purpose: "student_reading",
        reviewStatus: "needs_confirmation",
        rights: "unconfirmed",
        fragment: null,
        registryStatus: "active",
        reviewDecision: "accepted",
      },
      {
        id: "webdev-accessibility",
        title: "discoveryOnly",
        url: "https://web.dev/learn/accessibility/",
        elementIds: ["tag_2ec2ac0348f8"],
        purpose: "author_basis",
        discoveryOnly: true,
        rights: "confirmed",
        date: "2026-12-29",
        fragment: { quote: "q", locator: "l", retrievedAt: "2026-12-29", supports: "s" },
      } as unknown as MaterialCandidate,
    ];
    const bound = bindLessonResources({
      snapshot: local,
      registry,
      review,
      elementId: "tag_2ec2ac0348f8",
      candidates,
      conditionFacts: ["Факт задан условием"],
    });
    assert.equal(bound.allowed.length, 0);
    assert.equal(bound.rejected.some((item) => item.id === "material_a4346a1e6d96"), true);
    assert.equal(bound.rejected.find((item) => item.id === "webdev-accessibility")?.reasons.some((reason) => reason.includes("discoveryOnly")), true);
    assert.equal(bound.searchTasks.length >= 1, true);
    assert.ok(bound.searchTasks.every((task) => task.inventedMaterialId === null));
    assert.equal(bound.videoOptional, true);
  });

  it("F2-08: пакетная область явно отклоняется целиком", () => {
    const rejected = rejectUnsupportedBatchScope({ competencyIds: ["a", "b"], descriptorLevels: [2] });
    assert.equal(rejected.accepted, false);
    assert.equal(rejected.issues.length, 1);
    assert.equal(rejectUnsupportedBatchScope({ competencyIds: ["a"], descriptorLevels: [2] }).accepted, true);
  });
});

describe("DS-10.1 · F3/F4 форматы, 40 вариантов и независимое ревью", () => {
  it("F4-01: собраны 20 позиций и 40 комплектов, все ключи проходят исчерпывающую проверку", async () => {
    const program = await buildControlProgramFromRepo(root);
    assert.equal(program.positions.length, 20);
    assert.equal(program.variants.length, 40);
    assert.equal(program.variants.filter((item) => item.format === "open_solution").length, 10);
    for (const variant of program.variants) {
      assert.notEqual(variant.task.taskId.includes("-P-01"), variant.task.taskId.includes("-R-01"));
      assert.equal(validateLearningTask(variant.task).ok, true);
    }
    const keys = checkAllVariantKeys(program);
    assert.equal(keys.ok, true, keys.issues.join("; "));
    assert.equal(keys.failedCases, 0);
    assert.ok(keys.totalCases >= 500);
    for (const position of program.positions) {
      assert.equal(position.primaryElement.id, position.elementId);
      assert.ok(position.primaryElement.kind === "knowledge" || position.primaryElement.kind === "skill");
      assert.ok(position.criteria.length > 0);
      assert.equal(position.variants.length, 2);
    }
  });

  it("F4-02: проверка каждого формата даёт ожидаемые исходы, открытый различает форму и содержание", async () => {
    const program = await buildControlProgramFromRepo(root);
    for (const format of ["quiz", "comparison", "error_finding", "sequence", "open_solution"] as const) {
      const variant = program.variants.find((item) => item.format === format)!;
      const result = checkVariantKey({
        task: variant.task,
        variantId: variant.id,
        positionId: variant.positionId,
        role: variant.variantRole,
      });
      assert.equal(result.cases.length > 0, true, format);
      assert.equal(result.cases.every((item) => item.ok), true, format);
      if (format === "open_solution") {
        assert.equal(result.cases.find((item) => item.name === "open:valid-form")?.actual, "pending_expert");
      }
      if (format === "error_finding") {
        assert.equal(variant.task.criteria.length, 2);
      }
    }
  });

  it("F3-01: занятие 6 содержит 3 позиции и 6 вариантов, у каждого свои ключ, данные и версия", async () => {
    const program = await buildControlProgramFromRepo(root);
    const lesson6 = getLesson6Components(program);
    assert.deepEqual(lesson6.positions, ["6.1", "6.2", "6.3"]);
    assert.equal(lesson6.variantCount, 6);
    assert.equal(lesson6.variants.every((item) => item.hasOwnKey && item.hasOwnCheck && item.version === 1), true);
    const primary61 = program.positions.find((item) => item.id === "6.1")!.variants[0]!;
    const reserve61 = program.positions.find((item) => item.id === "6.1")!.variants[1]!;
    assert.notEqual(JSON.stringify(primary61.task.params), JSON.stringify(reserve61.task.params));
    assert.notEqual(primary61.contentHash, reserve61.contentHash);
    assert.notEqual(JSON.stringify(primary61.task.answerKey), JSON.stringify(reserve61.task.answerKey));
    const open63 = program.positions.find((item) => item.id === "6.3")!.variants[0]!;
    assert.equal(open63.task.format, "open_solution");
    assert.equal((open63.task.params as any).rubric.length, 4);
  });

  it("F4-03: слепой пакет первого прохода не содержит ключа, альтернатив, ошибок, разбора и подсказок", async () => {
    const program = await buildControlProgramFromRepo(root);
    for (const variant of program.variants) {
      const blind = buildBlindPackage({ variant });
      const leak = checkBlindPackageLeak({ blind, task: variant.task });
      assert.equal(leak.ok, true, `${variant.id}: ${leak.issues.join("; ")}`);
      const text = JSON.stringify(blind.payload);
      for (const marker of ["answerKey", "rationale", "referenceSolution", "correctOptionIds", "correctFixId", "correctOrder", "alternatives", "typicalErrors", "feedback", "hints"]) {
        assert.equal(text.includes(marker), false, `${variant.id}: ${marker}`);
      }
    }
  });

  it("F4-04: независимость ревью подтверждается журналом; без неё и при отклонении альтернативы версия не допускается", async () => {
    const program = await buildControlProgramFromRepo(root);
    const variant = program.variants[0]!;
    const journal = createReviewJournal();
    const same = startIndependentReview({ journal, variant, authorSessionId: "s1", reviewerSessionId: "s1" });
    assert.equal(same.ok, false);
    assert.equal(same.blockedReasons.includes("REVIEWER_SESSION_SAME_AS_AUTHOR"), true);
    const separateJournal = createReviewJournal();
    const started = startIndependentReview({ journal: separateJournal, variant, authorSessionId: "author-1", reviewerSessionId: "reviewer-1" });
    assert.equal(started.ok, true);
    recordFirstPass({ journal: separateJournal, entry: started.entry, variant, sessionId: "reviewer-1" });
    recordSecondPass({
      journal: separateJournal,
      entry: started.entry,
      variant,
      sessionId: "reviewer-1",
      answerChecks: { alternative: "reject" },
      verdict: "accept_content",
    });
    assert.equal(started.entry.verdict, "revise");
    assert.equal(started.entry.blockedReasons.some((reason) => reason.includes("ALTERNATIVE_REJECTED")), true);
    const composition = reviewProgramComposition({ program, journal: separateJournal });
    assert.equal(composition.accepted, false);
    assert.ok(composition.incompleteVariants.length > 0);
  });

  it("F4-05: два прохода фиксируются по порядку, маршрут не раскрывает следующие ответы, доработка создаёт версию", async () => {
    const program = await buildControlProgramFromRepo(root);
    const journal = createReviewJournal();
    for (const variant of program.variants) {
      const started = startIndependentReview({
        journal,
        variant,
        authorSessionId: `author:${variant.id}`,
        reviewerSessionId: `reviewer:${variant.id}`,
      });
      assert.equal(started.ok, true);
      recordFirstPass({ journal, entry: started.entry, variant, sessionId: `reviewer:${variant.id}` });
      recordSecondPass({ journal, entry: started.entry, variant, sessionId: `reviewer:${variant.id}`, verdict: "accept_content" });
    }
    const composition = reviewProgramComposition({ program, journal });
    assert.equal(composition.accepted, true, composition.issues.join("; "));
    const leaks = checkRouteLeaks(program);
    assert.equal(leaks.ok, true, leaks.issues.join("; "));
    const manager = createReviewManager(2);
    const variant = program.variants[0]!;
    const r1 = applyRevision({ state: manager, variant, feedback: "уточнить формулировку", defectCode: "AMBIGUITY" });
    assert.equal(r1.allowed, true);
    assert.equal(r1.newVersion, 2);
    const r2 = applyRevision({ state: manager, variant, feedback: "ещё раз", defectCode: "AMBIGUITY" });
    assert.equal(r2.allowed, false);
    assert.equal(r2.reason, "REPEATED_DEFECT_STOP");
    assert.equal(r2.branchStopped, true);
    const another = createReviewManager(1);
    const v = program.variants[0]!;
    assert.equal(applyRevision({ state: another, variant: v, feedback: "1", defectCode: "A" }).allowed, true);
    const limit = applyRevision({ state: another, variant: v, feedback: "2", defectCode: "B" });
    assert.equal(limit.allowed, false);
    assert.equal(limit.reason, "REVISION_LIMIT");
  });

  it("F3-02: логика 81 сочетания: 65 доработок, 15 уточнений, одно полное соответствие", () => {
    const table = verifyOpenDecisionTable();
    assert.deepEqual(table.counts, { revise: 65, clarify: 15, fullMatch: 1, total: 81 });
  });

  it("F3-03: наблюдение не даёт зачёт, тестовая политика недоступна из запроса, уточнение без подсказки не помощь", async () => {
    const program = await buildControlProgramFromRepo(root);
    const task = program.positions.find((item) => item.id === "6.3")!.variants[0]!.task;
    const answer = (task.answerKey as any).referenceSolution as string;
    const resolver: EvidenceResolver = ({ fullText }) => [
      { code: "product_saved", state: "confirmed", quote: "выбранный товар", reason: "сохранён" },
      { code: "existing_request", state: "confirmed", quote: "статус", reason: "показан" },
      { code: "confirmed_absent", state: "confirmed", quote: "заполненной форме", reason: "продолжение" },
      { code: "unknown_status", state: "confirmed", quote: fullText.includes("проверку статуса") ? "проверку статуса" : "статус", reason: "безопасно" },
    ];
    const observe = evaluateOpenSolutionWithAi(
      { attemptId: "a1", variantVersion: 1, answer, taskPolicy: { mode: "experimental_test", allowCredit: true } },
      resolver,
      OBSERVE_AI_REVIEW_POLICY,
    );
    assert.equal(observe.state, "awaiting");
    assert.equal(observe.credited, false);
    assert.equal(observe.realProgressChanged, false);
    assert.ok(observe.policyWarnings.length > 0);
    const test = evaluateOpenSolutionWithAi(
      { attemptId: "a2", variantVersion: 1, answer },
      resolver,
      EXPERIMENTAL_TEST_AI_REVIEW_POLICY,
    );
    assert.equal(test.state, "independent_success");
    assert.equal(test.credited, true);
    assert.equal(classifyClarificationQuestion("Повторить что?").hintsAction, false);
    assert.equal(classifyClarificationQuestion("Проверь статус и не отправляй").hintsAction, true);
    assert.equal(simulateLesson6Progress({ lesson63Credited: false }).lesson6Fraction, "2/3");
    assert.equal(simulateLesson6Progress({ lesson63Credited: true }).lesson6Fraction, "3/3");
    assert.equal(simulateLesson6Progress({ lesson63Credited: true }).pathFraction, "6/8");
  });

  it("F3-04: дополнение проверяется целиком; спор — один повтор без первого вердикта; сбой не ошибка ученика", async () => {
    const program = await buildControlProgramFromRepo(root);
    const task = program.positions.find((item) => item.id === "6.3")!.variants[0]!.task;
    const answer = (task.answerKey as any).referenceSolution as string;
    const confirmAll: EvidenceResolver = ({ fullText }) => [
      { code: "product_saved", state: "confirmed", quote: "выбранный товар", reason: "сохранён" },
      { code: "existing_request", state: "confirmed", quote: "статус", reason: "показан" },
      { code: "confirmed_absent", state: "confirmed", quote: "заполненной форме", reason: "продолжение" },
      {
        code: "unknown_status",
        state: fullText.includes("проверку статуса") ? "confirmed" : "unknown",
        quote: fullText.includes("проверку статуса") ? "проверку статуса" : "Повторить",
        reason: "проверяется весь текст",
      },
    ];
    const initial = evaluateOpenSolutionWithAi(
      {
        attemptId: "a3",
        variantVersion: 1,
        answer: "Покажу выбранный товар. Если заявка есть, покажу статус. Если заявки точно нет, верну к заполненной форме. Если статус неизвестен, покажу кнопку «Повторить».",
      },
      confirmAll,
      OBSERVE_AI_REVIEW_POLICY,
    );
    assert.equal(initial.state, "clarification");
    assert.equal(initial.helpUsed, false);
    const clarified = evaluateOpenSolutionWithAi(
      {
        attemptId: "a3",
        variantVersion: 1,
        answer: "Покажу выбранный товар. Если заявка есть, покажу статус. Если заявки точно нет, верну к заполненной форме. Если статус неизвестен, покажу кнопку «Повторить».",
        clarification: { question: "Повторить что?", supplement: "Повторю проверку статуса, форму не отправляю." },
      },
      confirmAll,
      EXPERIMENTAL_TEST_AI_REVIEW_POLICY,
    );
    assert.equal(clarified.state, "independent_success");
    assert.equal(clarified.credited, true);
    let receivedFirst = false;
    const isolated: EvidenceResolver = (args) => {
      if ((args as any).firstVerdict !== undefined) receivedFirst = true;
      return confirmAll(args);
    };
    const dispute1 = handleOpenDispute({ input: { attemptId: "a3", variantVersion: 1, answer }, firstResult: initial, evidenceResolver: isolated });
    assert.equal(dispute1.allowed, true);
    assert.equal(dispute1.retryContextExcludesFirstVerdict, true);
    assert.equal(receivedFirst, false);
    const dispute2 = handleOpenDispute({ input: { attemptId: "a3", variantVersion: 1, answer }, firstResult: initial, evidenceResolver: isolated, disputeCount: 1 });
    assert.equal(dispute2.allowed, false);
    assert.ok(["equivalent_check", "open_requirement"].includes(dispute2.fallback));
    const technical = evaluateOpenSolutionWithAi(
      { attemptId: "a4", variantVersion: 1, answer },
      () => {
        throw new Error("fixture tech failure");
      },
      OBSERVE_AI_REVIEW_POLICY,
    );
    assert.equal(technical.state, "technical_failure");
    assert.equal(technical.credited, false);
    assert.equal(answer.length > 80, true);
  });
});

describe("DS-10.1 · F1 сквозной поток 6.2 и регрессия D-01–D-23", () => {
  it("F1-01/D-06/D-16/D-17: сквозной поток DS-09.4→09.5→09.6→попытка→09.7 без ручных подстановок", async () => {
    const flow = await runIntegrated622Flow(root);
    assert.equal(flow.ok, true, flow.issues.join("; "));
    assert.equal(flow.engine.status, "COMPLETED");
    assert.equal(flow.engine.verdict, "accept_pilot");
    assert.equal(flow.objectiveStatusAfterReview, "accepted_pilot");
    assert.equal(flow.ds095.valid, true);
    assert.equal(flow.ds095.format, "error_finding");
    assert.equal(flow.selection.outcome, "selected");
    assert.equal(flow.selection.answerKeyIncluded, false);
    assert.equal(flow.attempts?.negative.state, "wrong_answer");
    assert.deepEqual(flow.attempts?.negative.criterionVerdicts, { C1: "pass", C2: "fail" });
    assert.equal(flow.attempts?.replaySameKey.replayed, true);
    assert.equal(flow.attempts?.replaySameKey.attemptsCount, 1);
    assert.equal(flow.attempts?.correction.credited, true);
    assert.equal(flow.attempts?.secondSuccess.creditStatus, "already_credited");
    assert.equal(flow.attempts?.creditedAttempts, 1);
    assert.equal(flow.attempts?.reentry?.positionCredited, true);
    assert.equal(flow.ds097.ok, true);
    assert.equal(flow.ds097.savedStepPreserved, true);
    assert.equal(flow.sourceBlocking.confirmedBlockedOnMissingRights, true);
    assert.equal(flow.sourceBlocking.confirmedBlockedOnConflict, true);
  });

  it("D-01/D-04: live-повтор после 429 проходит, unknown сохраняется и блокирует новые расходы до сверки без дубля", async () => {
    const store = new InMemoryLearningStore({ now: NOW });
    await configureBudget(store, { liveCallsEnabled: true, maxRetryAttempts: 1 });
    const input = liveInput("manual:live:retry");
    const transport = new FixtureLearningTransport([
      { error: { code: "API_RATE_LIMIT", status: 429 } },
      JSON.stringify(syntheticFocusDraft(input)),
      JSON.stringify(syntheticOwnSolution()),
      JSON.stringify(syntheticReviewRaw()),
    ]);
    const engine = new LearningEngine({ store, transport, authority, tracked: snapshot, now: NOW });
    const result = await engine.runCycle(input);
    assert.equal(result.status, "COMPLETED");
    assert.equal(transport.calls.length, 4);
    const usage = await store.listUsage({ cycleId: result.cycleId! });
    assert.equal(usage.length, 4);
    assert.equal(usage[0]?.status, "failed");
    assert.equal(usage[0]?.costBasis, "unknown");
    assert.equal(usage[0]?.costAmount, null);
    assert.equal(usage.slice(1).every((item) => item.status === "succeeded" && item.costBasis === "usage_calculated"), true);
    // Новый платный цикл блокируется неизвестной стоимостью.
    const nextTransport = new FixtureLearningTransport([], { usage: null });
    const nextEngine = new LearningEngine({ store, transport: nextTransport, authority, tracked: snapshot, now: NOW });
    const nextInput = liveInput("manual:live:next");
    nextInput.scope.forceReReview = true;
    const blocked = await nextEngine.runCycle(nextInput);
    assert.equal(blocked.status, "BLOCKED");
    assert.ok(blocked.blockingReasons.includes("COST_UNKNOWN"));
    assert.equal(nextTransport.calls.length, 0);
    // Подтверждённая сверка разрешает повтор и не создаёт дубль.
    const firstReconcile = await reconcileUnknownUsage({
      store,
      usageIds: [usage[0]!.id],
      cycleId: result.cycleId!,
      amount: 0.0001,
      currency: "USD",
      tariffVersion: TEST_TARIFF.version,
      reason: "подтверждённый usage провайдера",
    });
    const secondReconcile = await reconcileUnknownUsage({
      store,
      usageIds: [usage[0]!.id],
      cycleId: result.cycleId!,
      amount: 0.0001,
      currency: "USD",
      reason: "повтор сверки",
    });
    assert.deepEqual(firstReconcile.updated, [usage[0]!.id]);
    assert.deepEqual(secondReconcile.updated, []);
    const afterInput = liveInput("manual:live:after-reconcile");
    afterInput.scope.forceReReview = true;
    const afterReconcile = await new LearningEngine({
      store,
      transport: nextTransport,
      authority,
      tracked: snapshot,
      now: NOW,
    }).runCycle(afterInput);
    assert.notEqual(afterReconcile.blockingReasons.includes("COST_UNKNOWN"), true);
    // Неполный usage не становится нулём.
    const transportWithEmpty = new DeepSeekServerTransport({
      apiKey: "test-only",
      model: "deepseek-test",
      baseUrl: "https://api.deepseek.com/v1",
      timeoutMs: 1000,
      maxOutputTokens: 100,
      temperature: 0.1,
      allowNetwork: true,
      fetchImpl: async () => ({ ok: true, status: 200, json: async () => ({ model: "deepseek-test", choices: [{ message: { content: "{}" } }], usage: {} }) }),
    });
    const incomplete = await transportWithEmpty.chat({ system: "s", user: "u", maxTokens: 100, temperature: 0.1 });
    assert.equal(incomplete.usage, undefined);
  });

  it("D-02: нулевой лимит блокирует live-вызовы, null наследует базовый лимит", async () => {
    const store = new InMemoryLearningStore({ now: NOW });
    await configureBudget(store, { liveCallsEnabled: true });
    const zeroInput = liveInput("manual:live:zero", { currency: "USD", limitRunAmount: 0, limitDayAmount: 0, limitMonthAmount: 0, tariffVersion: TEST_TARIFF.version });
    const zeroTransport = new FixtureLearningTransport([]);
    const zero = await new LearningEngine({ store, transport: zeroTransport, authority, tracked: snapshot, now: NOW }).runCycle(zeroInput);
    assert.equal(zero.status, "BLOCKED");
    assert.ok(zero.blockingReasons.includes("BUDGET_LIMIT"));
    assert.equal(zeroTransport.calls.length, 0);
    assert.equal((await store.listUsage()).length, 0);
    const nullInput = liveInput("manual:live:null", { currency: "USD", limitRunAmount: null, limitDayAmount: null, limitMonthAmount: null, tariffVersion: TEST_TARIFF.version });
    const nullTransport = new FixtureLearningTransport([
      JSON.stringify(syntheticFocusDraft(nullInput)),
      JSON.stringify(syntheticOwnSolution()),
      JSON.stringify(syntheticReviewRaw()),
    ]);
    const inherited = await new LearningEngine({ store, transport: nullTransport, authority, tracked: snapshot, now: NOW }).runCycle(nullInput);
    assert.equal(inherited.status, "COMPLETED");
  });

  it("D-03/D-20: отключение live-политики блокирует доработку и ревью; остановленный цикл не оживает; сбой ревью не оставляет RUNNING", async () => {
    const store = new InMemoryLearningStore({ now: NOW });
    await configureBudget(store, { liveCallsEnabled: true });
    const input = liveInput("manual:live:review-base");
    const transport = new FixtureLearningTransport([
      JSON.stringify(syntheticFocusDraft(input)),
      JSON.stringify(syntheticOwnSolution()),
      JSON.stringify(syntheticReviewRaw()),
    ]);
    const engine = new LearningEngine({ store, transport, authority, tracked: snapshot, now: NOW });
    const accepted = await engine.runCycle(input);
    assert.equal(accepted.verdict, "accept_pilot");
    await engine.updateSettings({
      patch: { liveCallsEnabled: false },
      actor: { email: "fixture@example.test" },
      reason: "выключить платные вызовы",
    });
    const reviseTransport = new FixtureLearningTransport([]);
    const revised = await engine.reviseTask({
      taskId: accepted.taskId!,
      taskVersion: accepted.taskVersion!,
      feedback: "проверка запрета",
      transport: reviseTransport,
    });
    assert.equal(revised.status, "BLOCKED");
    assert.ok(revised.blockingReasons.includes("NO_BUDGET"));
    assert.equal(reviseTransport.calls.length, 0);
    const reviewTransport = new FixtureLearningTransport([]);
    const reviewed = await engine.reviewVersion({
      taskId: accepted.taskId!,
      taskVersion: accepted.taskVersion!,
      transport: reviewTransport,
    });
    assert.equal(reviewed.status, "BLOCKED");
    assert.equal(reviewTransport.calls.length, 0);
    const stopped = await engine.stopCycle(accepted.cycleId!, { email: "fixture@example.test" }, "проверка остановки");
    assert.equal(stopped.status, "STOPPED");
    const retryTransport = new FixtureLearningTransport([]);
    const retried = await engine.retryFailedStep(accepted.cycleId!, { email: "fixture@example.test" }, { transport: retryTransport });
    assert.equal(retried.status, "STOPPED");
    assert.equal(retryTransport.calls.length, 0);
    // Сбой ревью (fixture-режим) не оставляет цикл RUNNING.
    const store2 = new InMemoryLearningStore({ now: NOW });
    const fixtureInput = syntheticFocusInput(snapshot, { runId: "SYNTH-REVIEW-FAIL", runKey: "manual:review-fail" });
    const accepted2 = await new LearningEngine({ store: store2, transport: fixtureAcceptedTransport(fixtureInput), authority, tracked: snapshot, now: NOW }).runCycle(fixtureInput);
    const failTransport = new FixtureLearningTransport([
      { error: { code: "API_AUTH", status: 401, retryable: false } },
      { error: { code: "API_AUTH", status: 401, retryable: false } },
    ]);
    const failEngine = new LearningEngine({ store: store2, transport: failTransport, authority, tracked: snapshot, now: NOW });
    const failedReview = await failEngine.reviewVersion({
      taskId: accepted2.taskId!,
      taskVersion: accepted2.taskVersion!,
      transport: failTransport,
    });
    assert.notEqual(failedReview.status, "RUNNING");
    const cycleAfter = await store2.getCycle(accepted2.cycleId!);
    assert.notEqual(cycleAfter?.status, "RUNNING");
    const steps = await store2.listSteps(accepted2.cycleId!);
    assert.ok(steps.some((step) => step.status === "failed"));
  });

  it("D-05/D-07: строгие вердикты, отсутствие подстановок независимости, уникальные reviewId", () => {
    const negative = syntheticAcceptReviewRaw() as any;
    negative.answerChecks = {
      correct: { verdict: "not_accept", reason: "отрицание" },
      alternative: { verdict: "unacceptable", reason: "отрицание" },
      wrong: { verdict: "do_not_reject", reason: "отрицание" },
    };
    const validation = validateMethodologistReview({
      raw: negative,
      objectiveCriteria: [{ code: "C1", checkModes: ["auto"] }],
      ownSolution: "решение",
    });
    assert.equal(validation.schemaValid, false);
    assert.equal(validation.review, null);
    const missing = { ...(syntheticAcceptReviewRaw() as any) };
    delete missing.independent;
    delete missing.ownSolutionBeforeCompare;
    const missingValidation = validateMethodologistReview({
      raw: missing,
      objectiveCriteria: [{ code: "C1", checkModes: ["auto"] }],
      ownSolution: "решение",
    });
    assert.equal(missingValidation.schemaValid, false);
    const first = syntheticReviewRaw();
    const second = syntheticReviewRaw();
    assert.notEqual(first.reviewId, second.reviewId);
  });

  it("D-08: симуляция сохраняет все блокеры в результате и аудите, allowProjectPlaceholders их не скрывает", async () => {
    const store = new InMemoryLearningStore({ now: NOW });
    const input = syntheticFocusInput(snapshot, { runId: "SYNTH-PUB-ALL", runKey: "manual:pub-all" });
    const engine = new LearningEngine({ store, transport: fixtureAcceptedTransport(input), authority, tracked: snapshot, now: NOW });
    const result = await engine.runCycle(input);
    assert.equal(result.verdict, "accept_pilot");
    const strict = await engine.simulateTestPublication({
      taskId: result.taskId!,
      version: result.taskVersion!,
      actor: { email: "fixture@example.test" },
      allowProjectPlaceholders: false,
    });
    assert.equal(strict.ok, false);
    assert.ok(strict.blockingReasons.includes("SRC_CONFLICT"));
    const simulated = await engine.simulateTestPublication({
      taskId: result.taskId!,
      version: result.taskVersion!,
      actor: { email: "fixture@example.test" },
      allowProjectPlaceholders: true,
    });
    assert.ok(simulated.blockingReasons.includes("SRC_CONFLICT"));
    const audit = await store.listAudit();
    const publicationAudit = audit.find((item) => item.action === "learning.publication.simulate");
    assert.ok(publicationAudit?.metaJson?.includes("allBlockers"));
    assert.ok(publicationAudit?.metaJson?.includes("SRC_CONFLICT"));
  });

  it("D-14: timeoutMs доходит до транспорта, неподдержанные live-настройки отклоняются", async () => {
    const store = new InMemoryLearningStore({ now: NOW });
    await configureBudget(store, { timeoutMs: 1000 });
    const input = syntheticFocusInput(snapshot, { runId: "SYNTH-TIMEOUT", runKey: "manual:timeout" });
    const seen: Array<number | undefined> = [];
    const inner = fixtureAcceptedTransport(input);
    const wrapper = {
      kind: "fixture" as const,
      async chat(request: LearningChatRequest) {
        seen.push(request.timeoutMs);
        return inner.chat(request);
      },
    };
    const result = await new LearningEngine({ store, transport: wrapper, authority, tracked: snapshot, now: NOW }).runCycle(input);
    assert.equal(result.status, "COMPLETED");
    assert.equal(seen.length, 3);
    assert.equal(seen.every((value) => value === 1000), true);
    const liveStore = new InMemoryLearningStore({ now: NOW });
    await configureBudget(liveStore, { liveCallsEnabled: true, parallelism: 2 });
    const liveTransport = new FixtureLearningTransport([]);
    const blocked = await new LearningEngine({ store: liveStore, transport: liveTransport, authority, tracked: snapshot, now: NOW }).runCycle(liveInput("manual:live:parallel"));
    assert.equal(blocked.status, "BLOCKED");
    assert.ok(blocked.blockingReasons.includes("UNSUPPORTED_SETTING"));
    assert.equal(liveTransport.calls.length, 0);
  });

  it("D-15: квиз не требует недоступного интерактивного действия", () => {
    const quiz = SYNTHETIC_COMPONENT_TASKS.find((task) => task.taskId === "SYNTH-QUIZ-UXUI-01")!;
    assert.equal(validateLearningTask(quiz).ok, true);
    assert.equal(quiz.conditionPublic.includes("Пройди её клавиатурой"), false);
    assert.ok(quiz.materials.some((item) => item.includes("Протокол")));
  });

  it("D-17/D-18/D-22: ответ попытки не принимается во вход выбора, пакетная область и клиентский synthetic не открывают обход", () => {
    const selectionInput = syntheticSelectionInput("it.uxui", { includeSecondary: false });
    const withResponse = {
      ...selectionInput,
      attempts: [
        {
          attemptId: "ATT-RAW",
          taskId: (selectionInput.tasks[0]!.task as any).taskId,
          taskVersion: 1,
          taskFormat: "quiz",
          componentId: "learning-quiz",
          componentVersion: 1,
          paramsVersion: "x",
          responseVersion: "y",
          attemptNumber: 1,
          hintsUsed: 0,
          response: { selectedOptionIds: ["secret@example.test"] },
          status: "auto_checked",
          evaluation: null,
          createdAt: "2026-12-29T10:00:00.000Z",
          updatedAt: "2026-12-29T10:00:00.000Z",
        },
      ],
    };
    assert.equal(parseSelectionInput(withResponse).ok, false);
    const multi = syntheticFocusInput(snapshot);
    (multi.scope as any).competencyIds = ["ux-user-flows", "ux-information-architecture"];
    assert.equal(parseLearningInput(multi).ok, false);
    const serverPolicy = selectNextLearningObjectiveWithRuntimePolicy(selectionInput, { fixtureRuntime: false });
    assert.notEqual("outcome" in serverPolicy && serverPolicy.outcome, "selected");
    const fixtureDecision = selectNextLearningObjective(selectionInput);
    assert.equal(fixtureDecision.outcome, "selected");
  });

  it("D-19/D-21/D-23: права и дубли источников различаются, симуляция не даёт реального покрытия, верхняя граница консервативна", () => {
    const input = syntheticFocusInput(snapshot);
    const rightsMissing = filterAllowedSources({
      sources: [{ ...input.allowedSources[0]!, rights: { ...input.allowedSources[0]!.rights, state: "missing" } }],
      competencyId: "ui-accessibility",
      authority,
    });
    assert.ok(rightsMissing.blockingReasons.includes("RIGHTS_MISSING"));
    assert.equal(rightsMissing.blockingReasons.includes("SRC_NO_FRAGMENT"), false);
    const conflict = filterAllowedSources({
      sources: [input.allowedSources[0]!, { ...input.allowedSources[0]!, url: "https://wybex.ru/other/" }],
      competencyId: "ui-accessibility",
      authority,
    });
    assert.ok(conflict.blockingReasons.includes("SRC_CONFLICT"));
    assert.ok(conflict.issues.some((item) => item.reasons.includes("SRC_CONFLICT")));
    const same = filterAllowedSources({
      sources: [input.allowedSources[0]!, { ...input.allowedSources[0]! }],
      competencyId: "ui-accessibility",
      authority,
    });
    assert.equal(same.duplicates?.length, 1);
    assert.equal(same.duplicates?.[0]?.conflict, false);
    const coverage = computeLevelCoverage({
      descriptor: "Проверяет контраст, фокус, alt (1+ пример)",
      descriptorLevel: 2,
      artifacts: [
        { id: "s1", targetId: "OBJ", targetVersion: 1, status: "simulated_published", kind: "goal", part: "focus" },
      ],
    });
    assert.equal(coverage.completedExamples, 0);
    assert.equal(coverage.ratio, 0);
    assert.equal(coverage.simulatedOnly, 1);
    const manyPrompt = { system: "Привет! ".repeat(5000) + JSON.stringify({ text: "Кириллица и JSON" }), user: "Ответь: ёлка".repeat(5000) };
    const upper = estimateUpperBoundCost({
      system: manyPrompt.system,
      user: manyPrompt.user,
      maxOutputTokens: 4096,
      tariff: TEST_TARIFF,
    });
    const actualWorst = calculateUsageCost(
      { cacheHitTokens: 0, cacheMissTokens: (manyPrompt.system + manyPrompt.user).length, outputTokens: 4096 },
      TEST_TARIFF,
    );
    assert.ok(upper >= actualWorst);
    assert.throws(() => estimateUpperBoundCost({ system: "x", user: "y", maxOutputTokens: -1, tariff: TEST_TARIFF }));
  });
});

describe("DS-10.1 · F5/F6/F7 хранение, выпуск, обновление и экономика", () => {
  it("F5-01: синтетический чек-лист хранения, конкуренции бюджета, восстановления и аналитики", async () => {
    const checklist = await runSyntheticChecklist();
    assert.equal(checklist.ok, true, JSON.stringify(Object.entries(checklist.checks).filter(([, value]) => !value)));
    assert.equal(checklist.externalCalls, 0);
    assert.equal(checklist.checks.draft_optimistic_conflict, true);
    assert.equal(checklist.checks.help_level4_records_revealing, true);
    assert.equal(checklist.checks.restart_restores_state, true);
    assert.equal(checklist.checks.scope_isolation, true);
    assert.equal(checklist.checks.account_switch_forbidden, true);
    assert.equal(checklist.checks.budget_parallel_reserve, true);
    assert.equal(checklist.checks.unknown_blocks_and_reconciles_once, true);
    assert.equal(checklist.checks.analytics_privacy, true);
  });

  it("F6-01: без допуска 6.3 полный выпуск заблокирован, но 19/20 позиций, 7/8 занятий и 6/8 пути видны раздельно", async () => {
    const program = await buildControlProgramFromRepo(root);
    const approvals = buildDefaultApprovals({ program, skipAssessmentForPosition: "6.3" });
    const registry = createReleaseRegistry();
    const simulated = simulateRelease({
      program,
      registry,
      input: { approvals, environment: "simulated_test_catalog", actor: "fixture-owner", reason: "неполный допуск" },
      authority: { role: "system", actorId: "fixture-owner", permissions: ["release:build"] },
    });
    assert.equal(simulated.ok, false);
    assert.equal(simulated.diagnostic.positionsReady.length, 19);
    assert.equal(simulated.diagnostic.positionsTotal, 20);
    assert.equal(simulated.diagnostic.lessonsOwnComplete.length, 7);
    assert.equal(simulated.diagnostic.pathReachableLessons.length, 6);
    assert.equal(simulated.diagnostic.pathBlockedLessons.some((item) => item.lessonId.includes("lesson-7")), true);
    assert.ok(simulated.blockers.some((item) => item.code === "ASSESSMENT_APPROVAL_MISSING"));
    assert.equal(simulated.realCatalogChanged, false);
    assert.equal(registry.activeByKey["ux-user-flows:simulated_test_catalog"] ?? null, null);
    const activate = activateRelease({
      registry,
      manifest: simulated.manifest,
      actor: "fixture-owner",
      reason: "попытка активации",
      authority: { role: "system", actorId: "fixture-owner", permissions: ["release:activate"] },
    });
    assert.equal(activate.ok, false);
    assert.equal(activate.activeReleaseId, null);
  });

  it("F6-02: полный допуск переключает состав атомарно; сбой оставляет прежнюю версию; откат к отозванной запрещён", async () => {
    const program = await buildControlProgramFromRepo(root);
    const registry = createReleaseRegistry();
    const approvals = buildDefaultApprovals({ program, environment: "simulated_test_catalog" });
    const build = buildReleaseManifest({
      program,
      registry,
      input: { approvals, environment: "simulated_test_catalog", actor: "fixture-owner", reason: "полная сборка" },
      authority: { role: "system", actorId: "fixture-owner", permissions: ["release:build"] },
    });
    assert.equal(build.allowed, true, build.blockers.map((item) => item.message).join("; "));
    assert.equal(assertPublicReadModelHasNoKeys(build.release).ok, true);
    assert.equal(JSON.stringify(build.release.publicReadModel).includes("referenceSolution"), false);
    const activated = activateRelease({
      registry,
      manifest: build.release,
      actor: "fixture-owner",
      reason: "активация",
      now: "2026-12-29T12:00:00.000Z",
      authority: { role: "system", actorId: "fixture-owner", permissions: ["release:activate"] },
    });
    assert.equal(activated.ok, true);
    const duplicate = activateRelease({
      registry,
      manifest: build.release,
      actor: "fixture-owner",
      reason: "повтор",
      now: "2026-12-29T12:01:00.000Z",
      authority: { role: "system", actorId: "fixture-owner", permissions: ["release:activate"] },
    });
    assert.equal(duplicate.duplicate, true);
    assert.equal(registry.journal.filter((item) => item.action === "activate").length, 1);
    // Пересборка с идентичными данными идемпотентна, сбой сохраняет прежнюю версию.
    const rebuilt = rebuildAfterEvent({
      registry,
      program,
      event: { eventId: "EVT-IDEMPOTENT", objectType: "learning_condition", objectId: "lesson6-retry-rule", newVersion: "2", ruleChange: "retry_same_id_returns_original" },
      approvals: { approvals, environment: "simulated_test_catalog", actor: "fixture-owner", reason: "повторная сборка", now: "2026-12-29T12:05:00.000Z" },
      authority: { role: "system", actorId: "fixture-owner", permissions: ["release:build", "release:activate"] },
    });
    assert.equal(rebuilt.ok, true);
    const failed = rebuildAfterEvent({
      registry,
      program,
      event: { eventId: "EVT-FAIL", objectType: "learning_condition", objectId: "lesson6-retry-rule", newVersion: "3", ruleChange: "retry_same_id_returns_original" },
      approvals: { approvals, environment: "simulated_test_catalog", actor: "fixture-owner", reason: "сбой", now: "2026-12-29T12:06:00.000Z" },
      authority: { role: "system", actorId: "fixture-owner", permissions: ["release:build", "release:activate"] },
      simulateFailure: true,
    });
    assert.equal(failed.ok, false);
    assert.equal(failed.previousKept, true);
    assert.equal(registry.activeByKey["ux-user-flows:simulated_test_catalog"], build.release.releaseId);
    // Отзыв права: выдача остановлена, откат к отозванной версии запрещён.
    const revoke = revokeApproval({
      registry,
      targetType: "source",
      targetId: "synthetic-user-flows-case",
      targetVersion: 1,
      actor: "fixture-owner",
      reason: "отзыв права",
      now: "2026-12-29T12:10:00.000Z",
      authority: { role: "system", actorId: "fixture-owner", permissions: ["release:revoke"] },
    });
    assert.equal(revoke.issuanceStopped, true);
    const rollback = rollbackRelease({
      registry,
      competencyId: "ux-user-flows",
      environment: "simulated_test_catalog",
      targetReleaseId: build.release.releaseId,
      actor: "fixture-owner",
      reason: "откат к отозванной версии",
      now: "2026-12-29T12:11:00.000Z",
      authority: { role: "system", actorId: "fixture-owner", permissions: ["release:rollback"] },
    });
    assert.equal(rollback.ok, false);
    assert.equal(rollback.activeReleaseId, build.release.releaseId);
    const carried = carryDeferredVerdict({
      verdict: { attemptId: "a1", targetVersion: 1, verdict: "awaiting_expert" },
      fromEdition: "1.0.0",
      toEdition: "1.1.0",
      targetVersionInNewEdition: 2,
    });
    assert.equal(carried.carried, false);
    assert.equal(carried.requiresRecheck, true);
  });

  it("F6-03: изменение правила повтора затрагивает теорию, 6.2, 6.3, контрольные ответы и зависимые 7.2–7.3; 6.1 пропускается; повтор события идемпотентен", async () => {
    const program = await buildControlProgramFromRepo(root);
    const registry = createReleaseRegistry();
    const event = {
      eventId: "EVT-RETRY-SAME-ID",
      objectType: "learning_condition",
      objectId: "lesson6-retry-rule",
      newVersion: "2",
      ruleChange: "retry_same_id_returns_original" as const,
    };
    const first = analyzeUpdateEvent({ program, registry, event });
    const ids = first.affected.map((item) => `${item.targetType}:${item.targetId}`);
    assert.ok(ids.includes("theory:theory-lesson-6"));
    assert.ok(ids.includes("variant:6.2-primary"));
    assert.ok(ids.includes("variant:6.3-primary"));
    assert.ok(ids.includes("control_answer:6.2-controls"));
    assert.ok(ids.includes("control_answer:6.3-controls"));
    assert.ok(ids.includes("variant:7.2"));
    assert.ok(ids.includes("variant:7.3"));
    assert.equal(first.skipped.some((item) => item.targetId === "6.1"), true);
    assert.equal(first.dependencyChecks.find((item) => item.targetId === "6.1")?.dependsOnRetryRule, false);
    assert.equal(first.dependencyChecks.find((item) => item.targetId === "7.2")?.dependsOnRetryRule, true);
    assert.equal(first.realCatalogChanged, false);
    const duplicate = analyzeUpdateEvent({ program, registry, event });
    assert.equal(duplicate.duplicate, true);
    assert.equal(duplicate.applied, false);
  });

  it("F7-01: расчёт E1 совпадает с проверяемой арифметикой, платные вызовы не выполнялись", () => {
    const summary = summarizeE1Budget();
    assert.deepEqual(summary.checks, {
      e1aOffpeakMatches: true,
      e1TotalOffpeakMatches: true,
      e1bOffpeakMatches: true,
      e1aPeakMatches: true,
      e1TotalPeakMatches: true,
    });
    assert.equal(summary.externalCalls, 0);
    assert.equal(computeE1Estimate().externalCallsExecuted, 0);
    assert.equal(planE1Run({ stage: "first_stage", ownerConfirmedArea: true, syntheticInputApproved: true, concurrencyReserveVerified: true, availableUsd: 0 }).allowed, false);
    assert.equal(planE1Run({ stage: "first_stage", ownerConfirmedArea: true, syntheticInputApproved: true, concurrencyReserveVerified: true, availableUsd: 1 }).allowed, true);
  });

  it("F7-02: категории расходов, сверка журнала и отчёта, неизвестные и необъявленные подстановки", () => {
    const entries: FunctionalCostEntry[] = [
      {
        id: "e1",
        category: "production",
        operation: "variant",
        versionTarget: "6.2-primary@v2",
        status: "accepted",
        basis: "usage_calculated",
        amount: 0.0027,
        currency: "USD",
        synthetic: true,
        declaredInputs: ["6.2"],
        undeclaredSubstitutions: [],
      },
      {
        id: "e2",
        category: "qualification",
        operation: "review",
        versionTarget: "6.2-primary@v2",
        status: "retry",
        basis: "estimated",
        amount: 0.00792,
        currency: "USD",
        synthetic: true,
        declaredInputs: ["rubric"],
        undeclaredSubstitutions: [],
      },
      {
        id: "e3",
        category: "production",
        operation: "failed_call",
        versionTarget: "6.2-primary@v2",
        status: "failed",
        basis: "unknown",
        amount: null,
        currency: "USD",
        synthetic: true,
        declaredInputs: ["6.2"],
        undeclaredSubstitutions: [],
      },
      {
        id: "e4",
        category: "learner",
        operation: "open_check",
        versionTarget: "6.3-primary@v1",
        status: "completed",
        basis: "estimated",
        amount: 0.00231,
        currency: "USD",
        synthetic: true,
        declaredInputs: ["rubric"],
        undeclaredSubstitutions: [],
      },
    ];
    const report = buildFunctionalCostReport({ entries, externalCalls: 0 });
    assert.equal(report.reconciliation.every((row) => row.ok), true);
    assert.deepEqual(report.unknownEntries, ["e3"]);
    assert.equal(report.confirmedChargeUsd, 0);
    assert.equal(report.estimatedUsd > 0, true);
    assert.equal(report.byCategory.production.USD!.includesFailures, 1);
    assert.equal(report.byCategory.qualification.USD!.includesRetries, 1);
    assert.equal(report.versionCosts.find((item) => item.versionTarget === "6.2-primary@v2")?.noUndeclaredSubstitutions, true);
    const bad = buildFunctionalCostReport({
      entries: [{ ...entries[0]!, id: "bad", undeclaredSubstitutions: ["скрытая подстановка"] }],
    });
    assert.equal(reconcileFunctionalCostAmounts(bad).ok, false);
    assert.ok(reconcileFunctionalCostAmounts(report).issues.some((issue) => issue.includes("подтверждённые списания отсутствуют")));
  });

  it("F7-03/D-09/D-10/D-11/D-12/D-13: экономика DS-09.8 пересчитана без двойного учёта и с раздельными пулами", async () => {
    const result = computeLearningEconomics(syntheticEconomicsInput());
    const globalKnown = result.totals.combined.knownAmount;
    const professionSum = Object.values(result.totals.byProfession).reduce(
      (sum, row) => sum + (row.total.combined.knownAmount ?? 0),
      0,
    );
    assert.ok(Math.abs(professionSum - (globalKnown ?? 0)) < 1e-9, `${professionSum} != ${globalKnown}`);
    assert.ok(Math.abs((result.unitCosts.acceptedTaskVersion.numerator.combined.knownAmount ?? 0) - 65.02304) < 1e-9);
    const baseSensitivity = result.sensitivity.tokenPriceVolume.find((item) => item.priceMultiplier === 1 && item.volumeMultiplier === 1)!;
    assert.equal(baseSensitivity.coveredEntries, 15);
    assert.ok(Math.abs((baseSensitivity.totalTokenCost ?? 0) - 0.02816) < 1e-9);
    assert.equal(baseSensitivity.learnerEntries, 1);
    assert.ok(Math.abs((baseSensitivity.learnerTokenCost ?? 0) - 0.000244) < 1e-9);
    assert.equal(result.sensitivity.expertReviewShare[0]!.expertUnitCost, 22.5);
    const { input } = syntheticEconomicsFixture();
    const wrong = input.learnerActivities!.find((item) => item.id === "la-case-wrong")!;
    const success = input.learnerActivities!.find((item) => item.id === "la-case-3")!;
    assert.equal(wrong.taskId, success.taskId);
    assert.ok(Date.parse(wrong.occurredAt) < Date.parse(success.occurredAt));
    assert.equal(wrong.completed, false);
    const reportText = await readFile("local-axiona/DS-09/DS-09.8-report.md", "utf8");
    assert.equal(reportText.includes("57,03435 / 3"), false);
    assert.equal(reportText.includes("65,02304 / 3"), true);
  });
});

describe("DS-10.1 · Приёмка run2: доказательное ревью, серверный выбор, маршрут, права и обходы", () => {
  it("N-REVIEW-01: независимый синтетический решатель даёт конкретный ответ, а второй проход не принимает без доказательств", async () => {
    const program = await buildControlProgramFromRepo(root);
    for (const variant of program.variants) {
      const blind = buildBlindPackage({ variant });
      const solution = solveBlindPackageConcrete(blind);
      assert.ok(solution.solution !== undefined && solution.solution !== null, variant.id);
      assert.equal(solution.blindPackageHash, blind.packageHash);
      const text = JSON.stringify(solution.solution);
      if (variant.format === "quiz") assert.ok(text.includes("selectedOptionIds"));
      if (variant.format === "comparison") assert.ok(text.includes("selectedOptionId"));
      if (variant.format === "error_finding") assert.ok(text.includes("errorItemIds") && text.includes("fixId"));
      if (variant.format === "sequence") assert.ok(text.includes("orderedIds"));
      if (variant.format === "open_solution") assert.ok(text.includes("\"text\"") && text.length > 80);
    }
    const variant = program.variants.find((item) => item.format === "quiz")!;
    const journal = createReviewJournal();
    const started = startIndependentReview({
      journal,
      variant,
      authorSessionId: "author-n",
      reviewerSessionId: "reviewer-n",
      reviewMode: "synthetic_simulation",
    });
    assert.equal(started.ok, true);
    assert.equal(started.entry.simulation, true);
    assert.equal(started.entry.reviewMode, "synthetic_simulation");
    recordFirstPass({
      journal,
      entry: started.entry,
      variant,
      sessionId: "reviewer-n",
      ownSolution: { selectedOptionIds: [variant.task.format === "quiz" ? "q1-a" : "wrong"] },
    });
    const second = recordSecondPass({ journal, entry: started.entry, variant, sessionId: "reviewer-n" });
    assert.equal(second.verdict, "revise");
    assert.ok(second.defects.some((defect) => defect.code === "OWN_SOLUTION_MISMATCH"));
    assert.equal(started.entry.verdict, "revise");
    // Без первого прохода второй проход не существует; без второго программа не допускается.
    const emptyJournal = createReviewJournal();
    const onlyStarted = startIndependentReview({
      journal: emptyJournal,
      variant,
      authorSessionId: "author-m",
      reviewerSessionId: "reviewer-m",
    });
    assert.throws(() => recordSecondPass({ journal: emptyJournal, entry: onlyStarted.entry, variant, sessionId: "reviewer-m" }));
    const incomplete = reviewProgramComposition({ program, journal: emptyJournal });
    assert.equal(incomplete.accepted, false);
    assert.ok(incomplete.incompleteVariants.includes(variant.id));
  });

  it("N-REVIEW-02: подмена ключа/версии, смена содержимого и несовпадение сессий блокируют выпуск", async () => {
    const program = await buildControlProgramFromRepo(root);
    const variant = program.variants.find((item) => item.format === "quiz")!;
    // Подмена ключа после первого прохода.
    const keyJournal = createReviewJournal();
    const keyEntry = startIndependentReview({ journal: keyJournal, variant, authorSessionId: "a1", reviewerSessionId: "r1" }).entry;
    recordFirstPass({ journal: keyJournal, entry: keyEntry, variant, sessionId: "r1" });
    const changedKey = deepCloneValue(variant);
    (changedKey.task.answerKey as any).correctOptionIds = ["q1-a"];
    const keySecond = recordSecondPass({ journal: keyJournal, entry: keyEntry, variant: changedKey, sessionId: "r1" });
    assert.equal(keyEntry.verdict, "revise");
    assert.ok(keyEntry.blockedReasons.includes("KEY_CHANGED"));
    assert.ok(keySecond.defects.some((defect) => defect.code === "KEY_CHANGED"));
    // Подмена версии/хеша после первого прохода.
    const versionJournal = createReviewJournal();
    const versionEntry = startIndependentReview({ journal: versionJournal, variant, authorSessionId: "a2", reviewerSessionId: "r2" }).entry;
    recordFirstPass({ journal: versionJournal, entry: versionEntry, variant, sessionId: "r2" });
    const changedVersion = deepCloneValue(variant);
    changedVersion.version = variant.version + 1;
    changedVersion.contentHash = "changed-hash";
    recordSecondPass({ journal: versionJournal, entry: versionEntry, variant: changedVersion, sessionId: "r2" });
    assert.equal(versionEntry.verdict, "revise");
    assert.ok(versionEntry.blockedReasons.includes("VARIANT_CHANGED_AFTER_REVIEW"));
    // Несовпадение сессий первого и второго проходов.
    const sessionJournal = createReviewJournal();
    const sessionEntry = startIndependentReview({ journal: sessionJournal, variant, authorSessionId: "a3", reviewerSessionId: "r3" }).entry;
    recordFirstPass({ journal: sessionJournal, entry: sessionEntry, variant, sessionId: "intruder" });
    assert.ok(sessionEntry.blockedReasons.includes("FIRST_PASS_SESSION_MISMATCH"));
    recordSecondPass({ journal: sessionJournal, entry: sessionEntry, variant, sessionId: "another-intruder" });
    assert.equal(sessionEntry.verdict, "revise");
    assert.ok(sessionEntry.blockedReasons.includes("SECOND_PASS_SESSION_MISMATCH"));
    // Симуляция и реальное ревью явно различаются; реальный режим без подтверждения вызова блокируется.
    const realJournal = createReviewJournal();
    const noEvidence = startIndependentReview({
      journal: realJournal,
      variant,
      authorSessionId: "a4",
      reviewerSessionId: "r4",
      reviewMode: "real_independent_model",
    });
    assert.equal(noEvidence.ok, false);
    assert.ok(noEvidence.blockedReasons.includes("REAL_MODEL_EVIDENCE_MISSING"));
    const fakeEvidence = startIndependentReview({
      journal: createReviewJournal(),
      variant,
      authorSessionId: "a5",
      reviewerSessionId: "r5",
      reviewMode: "real_independent_model",
      realModelEvidence: { calls: 1, model: "fixture-model", promptVersion: "v1", transcriptHash: "hash" },
    });
    assert.equal(fakeEvidence.ok, false);
    assert.ok(fakeEvidence.blockedReasons.includes("REAL_MODEL_EVIDENCE_MISSING"));
    const realJournal2 = createReviewJournal();
    const realStarted = startIndependentReview({
      journal: realJournal2,
      variant,
      authorSessionId: "a6",
      reviewerSessionId: "r6",
      reviewMode: "real_independent_model",
      realModelEvidence: { calls: 2, model: "independent-model-x", promptVersion: "v1", transcriptHash: "sha256:abc" },
    });
    assert.equal(realStarted.ok, true);
    recordFirstPass({ journal: realJournal2, entry: realStarted.entry, variant, sessionId: "r6" });
    recordSecondPass({ journal: realJournal2, entry: realStarted.entry, variant, sessionId: "r6" });
    assert.equal(realStarted.entry.simulation, false);
    assert.equal(realStarted.entry.verdict, "accepted");
    // Полный синтетический журнал явно помечается как симуляция, а не реальное ревью.
    const simJournal = createReviewJournal();
    for (const item of program.variants) {
      const started = startIndependentReview({
        journal: simJournal,
        variant: item,
        authorSessionId: `sim-author:${item.id}`,
        reviewerSessionId: `sim-reviewer:${item.id}`,
        reviewMode: "synthetic_simulation",
      });
      recordFirstPass({ journal: simJournal, entry: started.entry, variant: item, sessionId: `sim-reviewer:${item.id}` });
      recordSecondPass({ journal: simJournal, entry: started.entry, variant: item, sessionId: `sim-reviewer:${item.id}` });
    }
    const composition = reviewProgramComposition({ program, journal: simJournal });
    assert.equal(composition.accepted, true, composition.issues.join("; "));
    assert.equal(composition.simulationOnly, true);
    assert.equal(composition.realModelReviewQualified, false);
    assert.equal(keyFingerprintOf(variant) !== keyFingerprintOf(changedKey), true);
  });

  it("N-STORE-01: клиент не назначает вариант, неизвестный taskId отклоняется, помощь ведёт на резерв, повторный зачёт исключён", async () => {
    const program = await buildControlProgramFromRepo(root);
    const service = await PersonalLearningService.load();
    service.registerProgram({ edition: program.version, program });
    const context: ServerContext = {
      authenticatedLearnerRef: "SYN-STORE-LEARNER-01",
      professionId: "it.uxui",
      gradeId: "designer",
      programEdition: program.version,
    };
    const forgedVariant = await service.openLesson(context, { positionId: "6.2", variantId: "6.2-reserve" });
    assert.equal(forgedVariant.ok, false);
    assert.equal("error" in forgedVariant && forgedVariant.error, "VARIANT_SELECTION_FORBIDDEN");
    const opened = await service.openLesson(context, { positionId: "6.2" });
    assert.equal(opened.ok, true);
    if (!opened.ok) return;
    assert.equal(opened.variant.variantId, "6.2-primary");
    const primary = program.positions.find((item) => item.id === "6.2")!.variants[0]!;
    const reserve = program.positions.find((item) => item.id === "6.2")!.variants[1]!;
    const primarySolution = solveBlindPackageConcrete(buildBlindPackage({ variant: primary })).solution;
    const reserveSolution = solveBlindPackageConcrete(buildBlindPackage({ variant: reserve })).solution;
    const unknownTask = await service.submit(context, {
      positionId: "6.2",
      submissionKey: "n-unknown-task",
      payload: { ...envelopeForVariant(primary, primarySolution), taskId: "TASK-UNKNOWN-999" },
    });
    assert.equal(unknownTask.ok, false);
    assert.equal("error" in unknownTask && unknownTask.error, "UNKNOWN_TASK_ID");
    const forgedReserve = await service.submit(context, {
      positionId: "6.2",
      submissionKey: "n-forged-reserve",
      payload: envelopeForVariant(reserve, reserveSolution),
    });
    assert.equal(forgedReserve.ok, false);
    assert.equal("error" in forgedReserve && forgedReserve.error, "VARIANT_SELECTION_FORBIDDEN");
    const badIdentity = await service.submit(context, {
      positionId: "6.2",
      submissionKey: "n-bad-identity",
      payload: { ...envelopeForVariant(primary, primarySolution), componentId: "learning-quiz" },
    });
    assert.equal(badIdentity.ok, false);
    assert.equal("error" in badIdentity && badIdentity.error, "TASK_IDENTITY_MISMATCH");
    const badVersion = await service.submit(context, {
      positionId: "6.2",
      submissionKey: "n-bad-version",
      payload: { ...envelopeForVariant(primary, primarySolution), taskVersion: 99 },
    });
    assert.equal(badVersion.ok, false);
    assert.equal("error" in badVersion && badVersion.error, "VARIANT_VERSION_CONFLICT");
    // Раскрывающая помощь: попытка с помощью не даёт зачёт, сервер переводит на резерв.
    const help = await service.openHelp(context, { positionId: "6.2", level: 4 });
    assert.equal(help.ok, true);
    const nextOpened = await service.openLesson(context, { positionId: "6.2" });
    assert.equal(nextOpened.ok, true);
    if (nextOpened.ok) assert.equal(nextOpened.variant.variantId, "6.2-reserve");
    const helpedPrimary = await service.submit(context, {
      positionId: "6.2",
      submissionKey: "n-helped-primary",
      payload: envelopeForVariant(primary, primarySolution),
    });
    assert.equal(helpedPrimary.ok, false);
    assert.equal("error" in helpedPrimary && helpedPrimary.error, "VARIANT_SELECTION_FORBIDDEN");
    const repeatPrimary = await service.submit(context, {
      positionId: "6.2",
      submissionKey: "n-repeat-primary",
      payload: envelopeForVariant(primary, primarySolution),
    });
    assert.equal(repeatPrimary.ok, false);
    assert.equal("error" in repeatPrimary && repeatPrimary.error, "VARIANT_SELECTION_FORBIDDEN");
    // H1–H3 (обычная помощь) не переводит на резерв, но лишает самостоятельного зачёта.
    const serviceHint = await PersonalLearningService.load();
    serviceHint.registerProgram({ edition: program.version, program });
    const hintContext: ServerContext = {
      authenticatedLearnerRef: "SYN-STORE-HINT-01",
      professionId: "it.uxui",
      gradeId: "designer",
      programEdition: program.version,
    };
    await serviceHint.openLesson(hintContext, { positionId: "6.1" });
    const variant61 = program.positions.find((item) => item.id === "6.1")!.variants[0]!;
    await serviceHint.openHelp(hintContext, { positionId: "6.1", level: 1 });
    const hinted = await serviceHint.submit(hintContext, {
      positionId: "6.1",
      submissionKey: "n-hinted-61",
      payload: envelopeForVariant(variant61, solveBlindPackageConcrete(buildBlindPackage({ variant: variant61 })).solution),
    });
    assert.equal(hinted.ok, true);
    assert.equal("attempt" in hinted && hinted.attempt?.state, "correct_with_help");
    assert.equal("attempt" in hinted && hinted.attempt?.credited, false);
    const fresh = await serviceHint.openLesson(hintContext, { positionId: "6.1" });
    assert.ok(fresh.ok);
    assert.notEqual(fresh.variant.variantId, variant61.id);
    assert.equal(fresh.help, null);
    const independent = program.positions.find(item => item.id === "6.1")!.variants[1];
    const afterHint = await serviceHint.submit(hintContext, {
      positionId: "6.1", submissionKey: "independent-61",
      payload: envelopeForVariant(independent, solveBlindPackageConcrete(buildBlindPackage({ variant: independent })).solution),
    });
    assert.ok(afterHint.ok && afterHint.attempt?.credited);
    const reservePass = await service.submit(context, {
      positionId: "6.2",
      submissionKey: "n-reserve-pass",
      payload: envelopeForVariant(reserve, reserveSolution),
    });
    assert.equal(reservePass.ok, true);
    assert.equal("attempt" in reservePass && reservePass.attempt?.credited, true);
    const reserveAgain = await service.submit(context, {
      positionId: "6.2",
      submissionKey: "n-reserve-pass-2",
      payload: envelopeForVariant(reserve, reserveSolution),
    });
    assert.equal(reserveAgain.ok, true);
    assert.equal("attempt" in reserveAgain && reserveAgain.attempt?.creditStatus, "already_credited");
    const state = await service.getScopedState(context);
    const attempts62 = Object.values(state?.positions["6.2"]?.attempts ?? {});
    assert.equal(attempts62.filter((item) => item.credited).length, 1);
    // Роль оценщика не может действовать как ученик.
    const evaluatorContext: ServerContext = {
      ...context,
      authority: { role: "evaluator", actorId: "eval-1", permissions: ["assessment:write"] },
    };
    const evaluatorSubmit = await service.submit(evaluatorContext, {
      positionId: "6.2",
      submissionKey: "n-eval-submit",
      payload: envelopeForVariant(reserve, reserveSolution),
    });
    assert.equal(evaluatorSubmit.ok, false);
    assert.equal("error" in evaluatorSubmit && evaluatorSubmit.error, "FORBIDDEN");
  });

  it("N-STORE-02: идемпотентность без коллизий и гонок, поздний результат только с полномочиями", async () => {
    const program = await buildControlProgramFromRepo(root);
    const service = await PersonalLearningService.load();
    service.registerProgram({ edition: program.version, program });
    const context: ServerContext = {
      authenticatedLearnerRef: "SYN-STORE-RACE-01",
      professionId: "it.uxui",
      gradeId: "designer",
      programEdition: program.version,
    };
    const variant61 = program.positions.find((item) => item.id === "6.1")!.variants[0]!;
    const solution61 = solveBlindPackageConcrete(buildBlindPackage({ variant: variant61 })).solution;
    const payload61 = envelopeForVariant(variant61, solution61);
    await service.openLesson(context, { positionId: "6.1" });
    const concurrentSameKey = await Promise.all([
      service.submit(context, { positionId: "6.1", submissionKey: "race-key-1", payload: payload61 }),
      service.submit(context, { positionId: "6.1", submissionKey: "race-key-1", payload: payload61 }),
      service.submit(context, { positionId: "6.1", submissionKey: "race-key-1", payload: payload61 }),
    ]);
    assert.equal(concurrentSameKey.every((item) => item.ok), true);
    assert.equal(concurrentSameKey.filter((item) => "replayed" in item && item.replayed).length, 2);
    const stateAfterRace = await service.getScopedState(context);
    assert.equal(Object.keys(stateAfterRace?.positions["6.1"]?.attempts ?? {}).length, 1);
    assert.equal(Object.values(stateAfterRace?.positions["6.1"]?.attempts ?? {}).filter((item) => item.credited).length, 1);
    const concurrentNewKeys = await Promise.all([
      service.submit(context, { positionId: "6.1", submissionKey: "race-key-2", payload: payload61 }),
      service.submit(context, { positionId: "6.1", submissionKey: "race-key-3", payload: payload61 }),
    ]);
    assert.equal(concurrentNewKeys.every((item) => item.ok), true);
    const stateAfterRace2 = await service.getScopedState(context);
    const attempts61 = Object.values(stateAfterRace2?.positions["6.1"]?.attempts ?? {});
    assert.equal(attempts61.length, 3);
    assert.equal(attempts61.filter((item) => item.credited).length, 1);
    // Тот же ключ в другой позиции — конфликт идемпотентности.
    const crossVariant = program.positions.find((item) => item.id === "6.2")!.variants[0]!;
    const crossSolution = solveBlindPackageConcrete(buildBlindPackage({ variant: crossVariant })).solution;
    await service.openLesson(context, { positionId: "6.2" });
    const cross = await service.submit(context, {
      positionId: "6.2",
      submissionKey: "race-key-1",
      payload: envelopeForVariant(crossVariant, crossSolution),
    });
    assert.equal(cross.ok, false);
    assert.equal("error" in cross && cross.error, "IDEMPOTENCY_CONFLICT");
    // Поздний результат: ученик не может его применить; оценщик может, но только по правилу политики.
    const openVariant = program.positions.find((item) => item.id === "6.3")!.variants[0]!;
    const openSolution = solveBlindPackageConcrete(buildBlindPackage({ variant: openVariant })).solution as { text: string };
    await service.openLesson(context, { positionId: "6.3" });
    const openSubmit = await service.submit(context, {
      positionId: "6.3",
      submissionKey: "open-late-1",
      payload: envelopeForVariant(openVariant, openSolution),
    });
    assert.equal(openSubmit.ok, true);
    const openAttemptId = "attempt" in openSubmit ? openSubmit.attempt!.attemptId : "";
    const unauthorizedLate = await service.applyLateResult(context, {
      attemptId: openAttemptId,
      lateResult: { verdict: "passed", policyAllowsCredit: true },
    });
    assert.equal(unauthorizedLate.ok, false);
    assert.equal("error" in unauthorizedLate && unauthorizedLate.error, "FORBIDDEN");
    const evaluatorContext: ServerContext = {
      ...context,
      authority: { role: "evaluator", actorId: "eval-2", permissions: ["assessment:write"] },
    };
    const observedLate = await service.applyLateResult(evaluatorContext, {
      attemptId: openAttemptId,
      lateResult: { verdict: "passed", policyAllowsCredit: false, reason: "наблюдение" },
    });
    assert.equal(observedLate.ok, true);
    assert.equal("state" in observedLate && observedLate.state, "awaiting");
    assert.equal("credited" in observedLate && observedLate.credited, false);
    const openVariant2 = program.positions.find((item) => item.id === "6.3")!.variants[1]!;
    const openSolution2 = solveBlindPackageConcrete(buildBlindPackage({ variant: openVariant2 })).solution as { text: string };
    // Для проверки положительного позднего результата используем новый открытый ответ на резервном варианте.
    // (Сервер выбирает вариант сам, поэтому создаём отдельную область.)
    const context2: ServerContext = { ...context, authenticatedLearnerRef: "SYN-STORE-RACE-02" };
    await service.openLesson(context2, { positionId: "6.3" });
    const openSubmit2 = await service.submit(context2, {
      positionId: "6.3",
      submissionKey: "open-late-2",
      payload: envelopeForVariant(program.positions.find((item) => item.id === "6.3")!.variants[0]!, (solveBlindPackageConcrete(buildBlindPackage({ variant: program.positions.find((item) => item.id === "6.3")!.variants[0]! })).solution)),
    });
    assert.equal(openSubmit2.ok, true);
    const attempt2 = "attempt" in openSubmit2 ? openSubmit2.attempt!.attemptId : "";
    const creditedLate = await service.applyLateResult(
      {
        ...context2,
        authority: { role: "system", actorId: "eval-2", permissions: ["assessment:synthetic_credit"] },
        isolatedTestMode: true,
      },
      {
        attemptId: attempt2,
        lateResult: { verdict: "passed", policyAllowsCredit: true, reason: "разрешено тестовой политикой" },
      },
    );
    assert.equal(creditedLate.ok, true);
    assert.equal("state" in creditedLate && creditedLate.state, "independent_success");
    assert.equal("credited" in creditedLate && creditedLate.credited, true);
    const repeatLate = await service.applyLateResult(
      {
        ...context2,
        authority: { role: "system", actorId: "eval-2", permissions: ["assessment:synthetic_credit"] },
        isolatedTestMode: true,
      },
      { attemptId: attempt2, lateResult: { verdict: "failed", policyAllowsCredit: true } },
    );
    assert.equal(repeatLate.ok, true);
    assert.equal("lateIgnored" in repeatLate && repeatLate.lateIgnored, true);
    const state2 = await service.getScopedState(context2);
    assert.equal(state2?.positions["6.3"]?.credited, true);
    assert.equal(openVariant2.id !== openVariant.id, true);
    assert.ok(openSolution2.text.length > 0);
  });

  it("Ошибки чтения не обнуляют бюджет и прогресс. Допуск чужой программы не подходит", async () => {
    const filePath = path.join(root, "package.json");
    await assert.rejects(SharedBudgetLedger.load({ filePath }), /формат/);
    await assert.rejects(PersonalLearningService.load({ filePath }), /формат/);
    const program = await buildControlProgramFromRepo(root);
    const approvals = buildDefaultApprovals({ program });
    approvals.find(item => item.kind === "environment")!.targetId = "another-program";
    assert.equal(analyzeReadiness({ program, approvals, environment: "simulated_test_catalog" }).fullReleaseAllowed, false);
  });

  it("N-ROUTE-01: единый публичный маршрут проходит 8 занятий 20 позиций, открытые — в наблюдении без зачёта, с перезапуском и без грейда", async () => {
    const tempDir = await mkdtemp(path.join(os.tmpdir(), "axiona-route-"));
    const filePath = path.join(tempDir, "personal.json");
    try {
      const program = await buildControlProgramFromRepo(root);
      let clock = Date.parse("2026-12-29T14:00:00.000Z");
      const context = (): ServerContext => ({
        authenticatedLearnerRef: "SYN-ROUTE-LEARNER-01",
        professionId: "it.uxui",
        gradeId: "designer",
        programEdition: program.version,
        now: () => new Date((clock += 30_000)),
      });
      let service = await PersonalLearningService.load({ filePath });
      service.registerProgram({ edition: program.version, program });
      let route = new PublicLearningRouteService({ service, program });
      const initial = await route.getRoute(context());
      assert.equal(initial.ok, true);
      if (!initial.ok) return;
      assert.equal(initial.route.progress.positionsTotal, 20);
      assert.equal(initial.route.progress.lessonsTotal, 8);
      assert.equal(initial.route.progress.stagesTotal, 5);
      assert.equal(initial.route.grade, null);
      assert.equal(initial.route.gradeAwarded, false);
      assert.equal(initial.route.safety.gradeAssigned, false);
      assert.equal(assertRouteViewHasNoClosedKeys(initial.route).ok, true);
      assert.equal(initial.route.positions.filter((item) => item.accessible).length, 1);
      const locked = await route.openPosition(context(), "2.1");
      assert.equal(locked.ok, false);
      assert.equal("error" in locked && locked.error, "POSITION_LOCKED");
      const orderIds = initial.route.positions.map((item) => item.positionId);
      let restarted = false;
      for (let index = 0; index < orderIds.length; index += 1) {
        const positionId = orderIds[index]!;
        if (index === 12 && !restarted) {
          restarted = true;
          const beforeRestart = await route.openPosition(context(), positionId);
          assert.equal(beforeRestart.ok, true);
          if (!beforeRestart.ok) return;
          assert.equal(assertPublicDtoWhitelist(beforeRestart).ok, true);
          const draftResult = await route.saveDraft(context(), {
            positionId,
            draftText: "Сохранённый черновик до перезапуска",
            expectedRevision: null,
          });
          assert.equal(draftResult.ok, true);
          assert.equal(assertPublicDtoWhitelist(draftResult).ok, true);
          service = await PersonalLearningService.load({ filePath });
          service.registerProgram({ edition: program.version, program });
          route = new PublicLearningRouteService({ service, program });
          const resumed = await route.resume(context());
          assert.equal(resumed.ok, true);
          if (resumed.ok) {
            assert.equal(resumed.route.progress.currentPositionId, positionId);
            assert.equal((resumed.draft as any)?.text, "Сохранённый черновик до перезапуска");
            assert.equal(resumed.grade, null);
            assert.equal(resumed.gradeAwarded, false);
            assert.equal(assertPublicDtoWhitelist(resumed).ok, true);
          }
        }
        const opened = await route.openPosition(context(), positionId);
        assert.equal(opened.ok, true, `${positionId}: ${"error" in opened ? opened.error : ""}`);
        if (!opened.ok) return;
        assert.equal(JSON.stringify(opened).includes("referenceSolution"), false);
        assert.equal(JSON.stringify(opened).includes("answerKey"), false);
        assert.equal(assertPublicDtoWhitelist(opened).ok, true, assertPublicDtoWhitelist(opened).issues.join("; "));
        const serverVariant = program.positions.find((item) => item.id === positionId)!.variants[0]!;
        const solution = solveBlindPackageConcrete(buildBlindPackage({ variant: serverVariant })).solution;
        if (positionId === "1.1") {
          const wrong = await route.submitPosition(context(), {
            positionId,
            submissionKey: "route-1.1-wrong",
            response: { selectedOptionIds: ["q1-a"] },
          });
          assert.equal(wrong.ok, true);
          if (wrong.ok) {
            assert.equal(wrong.state, "wrong_answer");
            assert.equal(wrong.credit.credited, false);
            assert.equal(wrong.route.positions.find((item) => item.positionId === "1.2")?.accessible, false);
            assert.equal(assertPublicDtoWhitelist(wrong).ok, true);
          }
        }
        const result = await route.submitPosition(context(), {
          positionId,
          submissionKey: `route-${index}-${positionId}`,
          response: solution,
          payload: { taskPolicy: { mode: "experimental_test", allowCredit: true } },
        });
        assert.equal(result.ok, true, `${positionId}: ${"error" in result ? result.error : ""}`);
        if (!result.ok) return;
        assert.equal(result.grade, null);
        assert.equal(result.gradeAwarded, false);
        assert.equal(assertPublicDtoWhitelist(result).ok, true, assertPublicDtoWhitelist(result).issues.join("; "));
        if (serverVariant.format === "open_solution") {
          assert.equal(result.state, "awaiting");
          assert.equal(result.credit.status, "pending_policy");
          assert.equal(result.credit.credited, false);
          assert.equal((result.openAssessment as any)?.mode, "observe");
          assert.equal((result.openAssessment as any)?.credited, false);
          // Повтор того же ключа не создаёт попытку и не даёт зачёт.
          const replay = await route.submitPosition(context(), {
            positionId,
            submissionKey: `route-${index}-${positionId}`,
            response: solution,
          });
          assert.equal(replay.ok, true);
          if (replay.ok) {
            assert.equal(replay.credit.credited, false);
            assert.equal(replay.state, "awaiting");
          }
          const another = await route.submitPosition(context(), {
            positionId,
            submissionKey: `route-${index}-${positionId}-second`,
            response: solution,
          });
          assert.equal(another.ok, true);
          if (another.ok) assert.equal(another.credit.credited, false);
          assert.equal(result.route.positions.find((item) => item.positionId === positionId)?.status, "awaiting_review");
        } else {
          assert.equal(result.credit.credited, true, positionId);
          assert.equal(result.state, "independent_success");
          assert.equal(result.route.positions.find((item) => item.positionId === positionId)?.status, "credited");
        }
      }
      const final = await route.getRoute(context());
      assert.equal(final.ok, true);
      if (!final.ok) return;
      assert.equal(final.route.progress.positionsTotal, 20);
      assert.equal(final.route.progress.positionsCredited, 15);
      assert.equal(final.route.progress.positionsAwaitingReview, 5);
      assert.equal(final.route.progress.lessonsTotal, 8);
      assert.equal(final.route.progress.lessonsCompleted, 3);
      assert.equal(final.route.progress.lessonsAwaitingReview, 5);
      assert.equal(final.route.progress.stagesTotal, 5);
      assert.equal(final.route.progress.stagesCompleted, 1);
      assert.equal(final.route.positions.every((item) => item.status === "credited" || item.status === "awaiting_review"), true);
      assert.equal(final.route.grade, null);
      assert.equal(final.route.gradeAwarded, false);
      assert.equal(final.route.mastered, false);
      assert.equal(final.route.progress.mastered, false);
      assert.equal(final.route.safety.includesClosedKeys, false);
      assert.equal(final.route.safety.rawAttemptExposed, false);
      assert.equal(assertRouteViewHasNoClosedKeys(final.route).ok, true);
      const finalResume = await route.resume(context());
      assert.equal(finalResume.ok, true);
      if (finalResume.ok) {
        assert.equal(finalResume.grade, null);
        assert.equal(finalResume.gradeAwarded, false);
        assert.equal(finalResume.route.progress.openAssessorMode, "observe");
        assert.equal(finalResume.route.progress.openCreditAllowed, false);
        assert.equal(assertPublicDtoWhitelist(finalResume).ok, true);
      }
      assert.equal(restarted, true);
    } finally {
      await rm(tempDir, { recursive: true, force: true });
    }
  });

  it("N-PERM-01: права на выпуск/откат/отзыв и обходы бюджета блокируются", async () => {
    const program = await buildControlProgramFromRepo(root);
    const registry = createReleaseRegistry();
    const approvals = buildDefaultApprovals({ program, environment: "simulated_test_catalog" });
    const forbiddenBuild = simulateRelease({
      program,
      registry,
      input: { approvals, environment: "simulated_test_catalog", actor: "learner-1", reason: "обход" },
      authority: { role: "learner", actorId: "learner-1", permissions: [] },
    });
    assert.equal(forbiddenBuild.ok, false);
    assert.equal(forbiddenBuild.blockers.some((item) => item.code === "PUBLICATION_BLOCKED"), true);
    const publicAttempt = simulateRelease({
      program,
      registry,
      input: { approvals, environment: "public_catalog", actor: "fixture-owner", reason: "публичный обход" },
      authority: { role: "system", actorId: "fixture-owner", permissions: ["release:build"] },
    });
    assert.equal(publicAttempt.ok, false);
    assert.equal(publicAttempt.blockers.some((item) => item.code === "PUBLIC_RELEASE_DISABLED"), true);
    const built = buildReleaseManifest({
      program,
      registry,
      input: { approvals, environment: "simulated_test_catalog", actor: "fixture-owner", reason: "сборка" },
      authority: { role: "system", actorId: "fixture-owner", permissions: ["release:build"] },
    });
    assert.equal(built.allowed, true);
    const forbiddenActivate = activateRelease({
      registry,
      manifest: built.release,
      actor: "publisher-1",
      reason: "без права",
      authority: { role: "publisher", actorId: "publisher-1", permissions: [] },
    });
    assert.equal(forbiddenActivate.ok, false);
    const activated = activateRelease({
      registry,
      manifest: built.release,
      actor: "publisher-1",
      reason: "по праву",
      authority: { role: "publisher", actorId: "publisher-1", permissions: ["release:activate"] },
    });
    assert.equal(activated.ok, true);
    const forbiddenRevoke = revokeApproval({
      registry,
      targetType: "source",
      targetId: "synthetic-user-flows-case",
      targetVersion: 1,
      actor: "operator-1",
      reason: "без права",
      authority: { role: "operator", actorId: "operator-1", permissions: [] },
    });
    assert.equal(forbiddenRevoke.ok, false);
    assert.equal(forbiddenRevoke.revoked, false);
    const revoked = revokeApproval({
      registry,
      targetType: "source",
      targetId: "synthetic-user-flows-case",
      targetVersion: 1,
      actor: "publisher-1",
      reason: "по праву",
      authority: { role: "publisher", actorId: "publisher-1", permissions: ["release:revoke"] },
    });
    assert.equal(revoked.ok, true);
    const forbiddenRollback = rollbackRelease({
      registry,
      competencyId: program.competencyId,
      environment: "simulated_test_catalog",
      targetReleaseId: built.release.releaseId,
      actor: "operator-1",
      reason: "без права",
      authority: { role: "operator", actorId: "operator-1", permissions: [] },
    });
    assert.equal(forbiddenRollback.ok, false);
    const revokedRollback = rollbackRelease({
      registry,
      competencyId: program.competencyId,
      environment: "simulated_test_catalog",
      targetReleaseId: built.release.releaseId,
      actor: "publisher-1",
      reason: "к отозванной версии",
      authority: { role: "publisher", actorId: "publisher-1", permissions: ["release:rollback"] },
    });
    assert.equal(revokedRollback.ok, false);
    assert.equal(revokedRollback.activeReleaseId, built.release.releaseId);
    // Бюджет: отрицательные/NaN/нулевые/чужие значения не обходят резерв.
    const ledger = await SharedBudgetLedger.load({
      limits: { USD: { limitRunAmount: 1, limitDayAmount: 1, limitMonthAmount: 1 } },
      now: () => new Date("2026-12-29T15:00:00.000Z"),
    });
    const period = { currency: "USD", runKey: "run-n", dayKey: "2026-12-29", monthKey: "2026-12" };
    assert.throws(() => ledger.reserve({ id: "neg", upperBound: -1, ...period }));
    assert.throws(() => ledger.reserve({ id: "nan", upperBound: Number.NaN, ...period }));
    assert.throws(() => ledger.reserve({ id: "eur", upperBound: 0.1, ...period, currency: "EUR" }));
    ledger.reserve({ id: "ok-1", upperBound: 0.6, ...period });
    assert.throws(() => ledger.reserve({ id: "ok-1", upperBound: 0.6, ...period, runKey: "another" }));
    assert.throws(() => ledger.reserve({ id: "ok-1", upperBound: 0.7, ...period }));
    assert.throws(() => ledger.reserve({ id: "ok-2", upperBound: 0.6, ...period }));
    ledger.commit({ id: "ok-1", amount: 0.3, basis: "confirmed_charge", currency: "EUR" });
    assert.throws(() => ledger.reserve({ id: "after-currency-mismatch", upperBound: 0.1, ...period }));
    assert.equal(planE1Run({ stage: "first_stage", ownerConfirmedArea: true, syntheticInputApproved: true, concurrencyReserveVerified: true, availableUsd: Number.NaN }).allowed, false);
    assert.equal(planE1Run({ stage: "first_stage", ownerConfirmedArea: true, syntheticInputApproved: true, concurrencyReserveVerified: true, availableUsd: -1 }).allowed, false);
    assert.equal(planE1Run({ stage: "first_stage", ownerConfirmedArea: true, syntheticInputApproved: true, concurrencyReserveVerified: true, availableUsd: 1, targetCurrency: "EUR" }).allowed, false);
    assert.equal(planE1Run({ stage: "first_stage", ownerConfirmedArea: false, syntheticInputApproved: true, concurrencyReserveVerified: true, availableUsd: 1 }).allowed, false);
  });
});
