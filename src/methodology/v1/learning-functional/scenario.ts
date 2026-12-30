/**
 * DS-10.1 · Синтетический чек-лист F5/F7 (хранение, конкуренция, аналитика, стоимости).
 * Только память и временное файловое хранилище; сеть и действующие БД не используются.
 */
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { SharedBudgetLedger } from "./budget.ts";
import { buildControlProgramFromRepo } from "./program.ts";
import { PersonalLearningService, type ServerContext } from "./store.ts";
import { buildFunctionalCostReport, reconcileFunctionalCostAmounts, type FunctionalCostEntry } from "./economics.ts";
import {
  classifyClarificationQuestion,
  evaluateOpenSolutionWithAi,
  handleOpenDispute,
  OBSERVE_AI_REVIEW_POLICY,
  type EvidenceResolver,
  type OpenCriterionEvidence,
} from "./open-review.ts";

export async function runSyntheticChecklist(): Promise<{
  ok: boolean;
  checks: Record<string, boolean>;
  details: Record<string, unknown>;
  externalCalls: 0;
}> {
  const root = process.cwd();
  const tempDir = await mkdtemp(path.join(os.tmpdir(), "axiona-f5-"));
  const checks: Record<string, boolean> = {};
  const details: Record<string, unknown> = {};
  try {
    const program = await buildControlProgramFromRepo(root);
    const storePath = path.join(tempDir, "personal.json");
    const service = await PersonalLearningService.load({ filePath: storePath });
    service.registerProgram({ edition: program.version, program });
    let clock = Date.parse("2026-12-29T13:00:00.000Z");
    const contextOf = (overrides: Partial<ServerContext> = {}): ServerContext => ({
      authenticatedLearnerRef: "SYN-LIST-LEARNER-01",
      professionId: "it.uxui",
      gradeId: "designer",
      programEdition: program.version,
      now: () => new Date((clock += 60_000)),
      ...overrides,
    });
    const variant = program.positions.find((item) => item.id === "6.2")!.variants[0]!;
    const task = variant.task;
    const ctx = contextOf();
    await service.openLesson(ctx, { positionId: "6.2", variantId: variant.id });
    const draft1 = await service.saveDraft(ctx, {
      positionId: "6.2",
      variantId: variant.id,
      variantVersion: variant.version,
      draftText: "Черновик до связи",
      expectedRevision: null,
    });
    const draftConflict = await service.saveDraft(ctx, {
      positionId: "6.2",
      variantId: variant.id,
      variantVersion: variant.version,
      draftText: "Параллельная правка",
      expectedRevision: null,
    });
    checks.draft_optimistic_conflict = !draftConflict.ok && "error" in draftConflict && draftConflict.error === "DRAFT_CONFLICT" && draft1.ok;
    // Помощь H4 фиксируется отдельной операцией и требует равноценного варианта.
    const help4 = await service.openHelp(ctx, { positionId: "6.2", level: 4 });
    checks.help_level4_records_revealing = help4.ok && help4.help.revealing && help4.help.requiresIndependentReplacement && help4.replacementVariantId !== null;
    const envelope = {
      taskId: task.taskId,
      taskVersion: task.taskVersion,
      componentId: task.componentId,
      componentVersion: task.componentVersion,
      paramsVersion: task.params.paramsVersion,
      responseVersion: task.responseVersion,
      format: task.format,
      hintsUsed: 0,
      response: { errorItemIds: ["z6-b"], fixId: "f6-status" },
    };
    const submit = await service.submit(ctx, {
      positionId: "6.2",
      submissionKey: "list-submit-1",
      payload: envelope,
    });
    const afterHelp = await service.openLesson(ctx, { positionId: "6.2" });
    // После H4 сервер выдаёт резерв; попытка по исходному варианту не принимается и не даёт зачёт.
    const reserveEnvelope = {
      ...envelope,
      taskId: program.positions.find((item) => item.id === "6.2")!.variants[1]!.task.taskId,
      variantId: program.positions.find((item) => item.id === "6.2")!.variants[1]!.id,
      paramsVersion: program.positions.find((item) => item.id === "6.2")!.variants[1]!.task.params.paramsVersion,
      responseVersion: program.positions.find((item) => item.id === "6.2")!.variants[1]!.task.responseVersion,
      componentId: program.positions.find((item) => item.id === "6.2")!.variants[1]!.task.componentId,
      componentVersion: program.positions.find((item) => item.id === "6.2")!.variants[1]!.task.componentVersion,
      response: { errorItemIds: ["z6r-b"], fixId: "f6r-status" },
    };
    const reserveSubmit = await service.submit(ctx, {
      positionId: "6.2",
      submissionKey: "list-submit-reserve-1",
      payload: reserveEnvelope,
    });
    checks.help_prevents_independent_credit =
      !submit.ok &&
      "error" in submit &&
      submit.error === "VARIANT_SELECTION_FORBIDDEN" &&
      afterHelp.ok &&
      afterHelp.variant.variantId === "6.2-reserve" &&
      "attempt" in reserveSubmit &&
      reserveSubmit.attempt?.credited === true;
    // Разбор отдельной операцией после фиксации события.
    const explanation = await service.openExplanation(ctx, {
      positionId: "6.2",
      attemptId: "attempt" in reserveSubmit ? reserveSubmit.attempt!.attemptId : "",
    });
    checks.explanation_after_event = explanation.ok && explanation.revealedAfterEvent;
    // Потеря связи после отправки: повтор с тем же ключом возвращает прежний результат.
    const replay = await service.submit(ctx, {
      positionId: "6.2",
      submissionKey: "list-submit-reserve-1",
      payload: reserveEnvelope,
    });
    const idempotencyConflict = await service.submit(ctx, {
      positionId: "6.2",
      submissionKey: "list-submit-reserve-1",
      payload: { ...reserveEnvelope, response: { errorItemIds: ["z6r-b"], fixId: "f6r-resend" } },
    });
    checks.replay_and_conflict =
      "replayed" in replay && replay.replayed === true &&
      !idempotencyConflict.ok && "error" in idempotencyConflict && idempotencyConflict.error === "IDEMPOTENCY_CONFLICT";
    // Новая попытка после раскрывающей помощи не даёт второго зачёта старому действию.
    const fresh = contextOf();
    await service.openLesson(fresh, { positionId: "6.1", variantId: program.positions.find((item) => item.id === "6.1")!.variants[0]!.id });
    const task61 = program.positions.find((item) => item.id === "6.1")!.variants[0]!.task;
    const payload61 = {
      taskId: task61.taskId,
      taskVersion: task61.taskVersion,
      componentId: task61.componentId,
      componentVersion: task61.componentVersion,
      paramsVersion: task61.params.paramsVersion,
      responseVersion: task61.responseVersion,
      format: task61.format,
      hintsUsed: 0,
      response: { selectedOptionId: "c6-unknown" },
    };
    const pass61 = await service.submit(fresh, { positionId: "6.1", submissionKey: "list-61-1", payload: payload61 });
    const pass61Again = await service.submit(fresh, { positionId: "6.1", submissionKey: "list-61-2", payload: payload61 });
    checks.single_credit =
      "attempt" in pass61 && pass61.attempt?.credited === true &&
      "attempt" in pass61Again && pass61Again.attempt?.credited === false && pass61Again.attempt?.creditStatus === "already_credited";
    // Поздний результат не перезаписывает подтверждённый прогресс/более новую попытку.
    const evaluatorContext: ServerContext = {
      ...fresh,
      authority: { role: "evaluator", actorId: "synthetic-evaluator-1", permissions: ["assessment:write"] },
    };
    const late = await service.applyLateResult(evaluatorContext, {
      attemptId: "attempt" in pass61 ? pass61.attempt!.attemptId : "",
      lateStatus: "failed",
    });
    const stateAfterLate = await service.getScopedState(fresh);
    checks.late_result_ignored =
      late.ok && late.lateIgnored === true && stateAfterLate?.positions["6.1"]?.credited === true;
    // Пауза цели сохраняет прогресс и доступ к работе.
    const paused = await service.setGoalPaused(fresh, { paused: true, reason: "пауза синтетической цели" });
    const lessonPaused = await service.openLesson(contextOf(), { positionId: "6.1" });
    checks.pause_preserves_progress =
      "progressPreserved" in paused && paused.progressPreserved && lessonPaused.ok && lessonPaused.progress.positionCredited === true;
    // Две профессии и два грейда не смешиваются; отсутствие матрицы (gradeId=null) допустимо.
    const otherProfession = contextOf({ professionId: "it.graphic", gradeId: "junior" });
    const otherGrade = contextOf({ professionId: "it.uxui", gradeId: "lead" });
    const noGrade = contextOf({ professionId: "it.uxui", gradeId: null });
    const lessonOtherProf = await service.openLesson(otherProfession, { positionId: "6.1" });
    const lessonOtherGrade = await service.openLesson(otherGrade, { positionId: "6.1" });
    const lessonNoGrade = await service.openLesson(noGrade, { positionId: "6.1" });
    const stateOther = await service.getScopedState(otherProfession);
    checks.scope_isolation =
      lessonOtherProf.ok && lessonOtherGrade.ok && lessonNoGrade.ok &&
      (stateOther?.positions["6.1"]?.credited ?? false) === false &&
      stateOther !== null &&
      (await service.getAttempt(otherProfession, "attempt" in pass61 ? pass61.attempt!.attemptId : ""))?.ok === false;
    // Смена аккаунта: чужой attempt недоступен.
    const otherAccount = contextOf({ authenticatedLearnerRef: "SYN-LIST-LEARNER-02" });
    const foreignAttempt = await service.getAttempt(otherAccount, "attempt" in pass61 ? pass61.attempt!.attemptId : "");
    checks.account_switch_forbidden = !foreignAttempt.ok && "error" in foreignAttempt && foreignAttempt.error === "ATTEMPT_NOT_FOUND";
    // Отказ от аналитики не мешает обучению и не пропускает ответы/ключи.
    await service.setAnalyticsConsent(fresh, false);
    const analyticsOff = await service.recordAnalyticsEvent(fresh, { type: "attempt", response: "SECRET", answerKey: "SECRET" });
    const stillLearns = await service.openLesson(contextOf(), { positionId: "6.1" });
    await service.setAnalyticsConsent(fresh, true);
    const analyticsOn = await service.recordAnalyticsEvent(fresh, {
      type: "attempt_submitted",
      positionId: "6.1",
      state: "independent_success",
      response: "SECRET-RESPONSE",
      answerKey: "SECRET-KEY",
      instructions: "SECRET-INSTRUCTION",
    });
    const analyticsText = JSON.stringify(await service.getAnalyticsEvents(fresh));
    checks.analytics_privacy =
      analyticsOff.ok === false && stillLearns.ok &&
      analyticsOn.ok && !analyticsText.includes("SECRET") && analyticsText.includes("attempt_submitted");
    // Перезапуск процесса/хранилища: черновик, помощь и шаг восстанавливаются из файла.
    const restarted = await PersonalLearningService.load({ filePath: storePath });
    restarted.registerProgram({ edition: program.version, program });
    const restored = await restarted.openLesson(contextOf(), { positionId: "6.2" });
    const restored61 = await restarted.openLesson(contextOf(), { positionId: "6.1" });
    checks.restart_restores_state =
      restored.ok &&
      restored.draft?.text === "Черновик до связи" &&
      restored.help?.level === 4 &&
      restored61.ok &&
      restored61.progress.positionCredited === true;
    // Миграционный план безопасен и ограничен тестовой БД.
    const plan = PersonalLearningService.migrationPlan();
    checks.migration_plan_present = plan.steps.length > 0 && plan.rollback.length > 0 && plan.databaseBoundary.includes("PostgreSQL");
    // Конкуренция общего резерва: два параллельных запроса по 0.60 при остатке 1.00 пропускают ровно один.
    const budgetFile = path.join(tempDir, "budget.json");
    const ledger = await SharedBudgetLedger.load({
      filePath: budgetFile,
      limits: { USD: { limitRunAmount: 1, limitDayAmount: 1, limitMonthAmount: 1 } },
      now: () => new Date("2026-12-29T13:30:00.000Z"),
    });
    const period = { currency: "USD", runKey: "run-1", dayKey: "2026-12-29", monthKey: "2026-12" };
    const results = await Promise.allSettled([
      ledger.reserveAsync({ id: "res-a", upperBound: 0.6, ...period }),
      ledger.reserveAsync({ id: "res-b", upperBound: 0.6, ...period }),
    ]);
    const fulfilled = results.filter((item) => item.status === "fulfilled").length;
    const rejected = results.filter((item) => item.status === "rejected").length;
    checks.budget_parallel_reserve = fulfilled === 1 && rejected === 1;
    const winnerId = results[0]?.status === "fulfilled" ? "res-a" : "res-b";
    const committed = await ledger.commitAsync({ id: winnerId, amount: 0.25, basis: "confirmed_charge" });
    const reloadedLedger = await SharedBudgetLedger.load({ filePath: budgetFile, now: () => new Date("2026-12-29T13:31:00.000Z") });
    checks.budget_persistence = committed.status === "committed" && reloadedLedger.snapshot().records.length === 1;
    // Неизвестный расход блокирует новые; после сверки повтор разрешён без дубля.
    await ledger.reserveAsync({ id: "res-unknown", upperBound: 0.1, ...period });
    await ledger.commitAsync({ id: "res-unknown", amount: null, basis: "unknown" });
    let blockedByUnknown = false;
    try {
      await ledger.reserveAsync({ id: "res-c", upperBound: 0.1, ...period });
    } catch {
      blockedByUnknown = true;
    }
    const reconciled = ledger.reconcileUnknown({ id: "res-unknown", amount: 0.1, reason: "подтверждённый отчёт провайдера" });
    const duplicateReconcile = ledger.reconcileUnknown({ id: "res-unknown", amount: 0.1, reason: "повторная сверка" });
    const afterReconcile = await ledger.reserveAsync({ id: "res-c", upperBound: 0.1, ...period });
    checks.unknown_blocks_and_reconciles_once =
      blockedByUnknown && reconciled.updated && reconciled.record?.spentAmount === 0.1 &&
      duplicateReconcile.duplicate && afterReconcile.status === "reserved";
    details.budget = ledger.totalsFor(period);

    // Экономика: раздельные категории, отклонённые/сбои/повторы/неиспользованные, сверка и неизвестные.
    const entries: FunctionalCostEntry[] = [
      {
        id: "cost-accepted",
        category: "production",
        operation: "variant_generation",
        model: "flash",
        versionTarget: "6.2-primary@v2",
        status: "accepted",
        basis: "usage_calculated",
        amount: 0.0027,
        currency: "USD",
        tokens: { input: 6000, output: 3000 },
        tariffVersion: "deepseek-offpeak-2026-12-29",
        synthetic: true,
        declaredInputs: ["position-6.2", "rules-v1"],
        undeclaredSubstitutions: [],
      },
      {
        id: "cost-rejected",
        category: "production",
        operation: "variant_generation",
        model: "flash",
        versionTarget: "6.2-primary@v1",
        status: "rejected",
        basis: "usage_calculated",
        amount: 0.0027,
        currency: "USD",
        tokens: { input: 6000, output: 3000 },
        tariffVersion: "deepseek-offpeak-2026-12-29",
        synthetic: true,
        declaredInputs: ["position-6.2", "rules-v1"],
        undeclaredSubstitutions: [],
      },
      {
        id: "cost-retry",
        category: "qualification",
        operation: "review_retry",
        model: "pro",
        versionTarget: "6.2-primary@v2",
        status: "retry",
        basis: "estimated",
        amount: 0.00792,
        currency: "USD",
        tariffVersion: "deepseek-offpeak-2026-12-29",
        synthetic: true,
        declaredInputs: ["rubric-open-v1"],
        undeclaredSubstitutions: [],
      },
      {
        id: "cost-unknown",
        category: "production",
        operation: "network_failure",
        model: "flash",
        versionTarget: "6.2-primary@v2",
        status: "failed",
        basis: "unknown",
        amount: null,
        currency: "USD",
        synthetic: true,
        declaredInputs: ["position-6.2"],
        undeclaredSubstitutions: [],
      },
      {
        id: "cost-unused",
        category: "production",
        operation: "unused_reserve",
        model: "flash",
        versionTarget: "6.2-reserve@v2",
        status: "unused",
        basis: "estimated",
        amount: 0.0027,
        currency: "USD",
        synthetic: true,
        declaredInputs: ["reserve-rule-v1"],
        undeclaredSubstitutions: [],
      },
      {
        id: "cost-learner",
        category: "learner",
        operation: "learner_open_check",
        model: "pro",
        versionTarget: "6.3-primary@v1",
        status: "completed",
        basis: "estimated",
        amount: 0.00231,
        currency: "USD",
        synthetic: true,
        declaredInputs: ["rubric-6.3"],
        undeclaredSubstitutions: [],
      },
      {
        id: "cost-support",
        category: "support",
        operation: "monthly_monitoring",
        versionTarget: null,
        status: "completed",
        basis: "estimated",
        amount: 0.06336,
        currency: "USD",
        synthetic: true,
        declaredInputs: ["lessons=8"],
        undeclaredSubstitutions: [],
      },
    ];
    const report = buildFunctionalCostReport({ entries, externalCalls: 0, now: "2026-12-29T13:40:00.000Z" });
    const reconciliation = reconcileFunctionalCostAmounts(report);
    const prod = report.byCategory.production.USD!;
    const qual = report.byCategory.qualification.USD!;
    const learner = report.byCategory.learner.USD!;
    const support = report.byCategory.support.USD!;
    checks.cost_categories_separate =
      prod.knownAmount > 0 &&
      qual.knownAmount > 0 &&
      learner.knownAmount > 0 &&
      support.knownAmount > 0 &&
      prod.includesRejected === 1 &&
      prod.includesFailures === 1 &&
      qual.includesRetries === 1 &&
      prod.includesUnused === 1;
    checks.cost_reconciliation =
      report.reconciliation.every((row) => row.ok) &&
      report.unknownEntries.includes("cost-unknown") &&
      report.confirmedChargeUsd === 0 &&
      report.estimatedUsd > 0 &&
      report.versionCosts.every((item) => item.noUndeclaredSubstitutions);
    details.costs = {
      totals: report.totals.USD,
      reconciliation: report.reconciliation,
      issues: reconciliation.issues,
      versionTargets: report.versionCosts.map((item) => item.versionTarget),
    };

    // F3: уточнение без подсказки не считается помощью; спор — один повтор; сбой не ошибка ученика.
    const neutral = classifyClarificationQuestion("Повторить что?");
    const actionHint = classifyClarificationQuestion("Проверь статус заявки и не отправляй форму");
    const answer = program.positions.find((item) => item.id === "6.3")!.variants[0]!.task.answerKey as { referenceSolution: string };
    const resolver: EvidenceResolver = () => [
      { code: "product_saved", state: "confirmed", quote: "выбранный товар", reason: "сохранён" },
      { code: "existing_request", state: "confirmed", quote: "статус", reason: "показан" },
      { code: "confirmed_absent", state: "confirmed", quote: "заполненной форме", reason: "продолжение" },
      { code: "unknown_status", state: "unknown", quote: "Повторить", reason: "не указан объект" },
    ] satisfies OpenCriterionEvidence[];
    const clarifyResult = evaluateOpenSolutionWithAi(
      { attemptId: "attempt-clarify", variantVersion: 1, answer: answer.referenceSolution },
      resolver,
      OBSERVE_AI_REVIEW_POLICY,
    );
    const dispute = handleOpenDispute({
      input: { attemptId: "attempt-clarify", variantVersion: 1, answer: answer.referenceSolution },
      firstResult: clarifyResult,
      evidenceResolver: resolver,
      policy: OBSERVE_AI_REVIEW_POLICY,
    });
    const technical = evaluateOpenSolutionWithAi(
      { attemptId: "attempt-tech", variantVersion: 1, answer: answer.referenceSolution },
      () => {
        throw new Error("fixture-provider-failure");
      },
      OBSERVE_AI_REVIEW_POLICY,
    );
    checks.open_clarify_not_help =
      !neutral.hintsAction && neutral.kind === "neutral" && actionHint.hintsAction === true &&
      clarifyResult.state === "clarification" && clarifyResult.helpUsed === false &&
      dispute.allowed && dispute.disputeCount === 1 && dispute.retryContextExcludesFirstVerdict &&
      technical.state === "technical_failure" && technical.credited === false;
    details.openReview = {
      neutralQuestion: neutral,
      actionHint,
      clarifyState: clarifyResult.state,
      clarificationQuestion: clarifyResult.clarificationQuestion,
      disputeFallback: dispute.fallback,
    };
  } finally {
    await rm(tempDir, { recursive: true, force: true });
  }
  return {
    ok: Object.values(checks).every(Boolean),
    checks,
    details,
    externalCalls: 0,
  };
}
