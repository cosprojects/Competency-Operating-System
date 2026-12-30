/**
 * DS-10.1 · Тонкий CLI локального функционального контура.
 * По умолчанию не обращается к сети, не читает секреты и не меняет каталог/БД.
 */
import { mkdir, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import {
  analyzeReadiness,
  activateRelease,
  analyzeUpdateEvent,
  buildDefaultApprovals,
  buildReleaseManifest,
  createReleaseRegistry,
  rollbackRelease,
  simulateRelease,
} from "./release.ts";
import { buildLocalTopicSnapshot, buildSyntheticTopicSnapshot, evaluateF0Acceptance, FUNCTIONAL_TOPIC } from "./snapshot.ts";
import { buildControlProgramFromRepo, checkAllVariantKeys, type BuiltProgram } from "./program.ts";
import {
  applyRevision,
  buildBlindPackage,
  checkBlindPackageLeak,
  checkRouteLeaks,
  createReviewJournal,
  createReviewManager,
  recordFirstPass,
  recordSecondPass,
  reviewProgramComposition,
  solveBlindPackage,
  startIndependentReview,
} from "./review.ts";
import {
  evaluateOpenSolutionWithAi,
  EXPERIMENTAL_TEST_AI_REVIEW_POLICY,
  OBSERVE_AI_REVIEW_POLICY,
  simulateLesson6Progress,
  verifyOpenDecisionTable,
  type EvidenceResolver,
  type OpenCriterionEvidence,
} from "./open-review.ts";
import { getLesson6Components } from "./index.ts";
import { runIntegrated622Flow } from "./flow.ts";
import { runSyntheticChecklist } from "./scenario.ts";
import { summarizeE1Budget } from "./economics.ts";

function parseArgs(argv: string[]): { command: string; flags: Record<string, string | boolean> } {
  const [command = "help", ...rest] = argv;
  const flags: Record<string, string | boolean> = {};
  for (let index = 0; index < rest.length; index += 1) {
    const token = rest[index]!;
    if (!token.startsWith("--")) continue;
    const key = token.slice(2);
    const next = rest[index + 1];
    if (next && !next.startsWith("--")) {
      flags[key] = next;
      index += 1;
    } else {
      flags[key] = true;
    }
  }
  return { command, flags };
}

function checkEnvironment(): Record<string, string> {
  return {
    node: process.version,
    platform: process.platform,
    networkPolicy: "disabled: локальный режим не выполняет fetch/HTTP-запросов",
    deepseekKeyPresence: process.env.DEEPSEEK_API_KEY ? "present(not used, value not read)" : "absent",
    databasePolicy: "не читается и не изменяется; проверки хранения в памяти/файле синтетического хранилища",
  };
}

function validateScope(flags: Record<string, string | boolean>): { ok: boolean; profession: string; topic: string; issues: string[] } {
  const profession = typeof flags.profession === "string" ? flags.profession : FUNCTIONAL_TOPIC.professionId;
  const topic = typeof flags.topic === "string" ? flags.topic : FUNCTIONAL_TOPIC.competencyId;
  const issues: string[] = [];
  if (profession !== "it.uxui") issues.push(`Поддерживается контрольный вход it.uxui, получено ${profession}`);
  if (topic !== "ux-user-flows") issues.push(`Поддерживается контрольная тема ux-user-flows, получено ${topic}`);
  return { ok: issues.length === 0, profession, topic, issues };
}

function programPublicArtifact(params: {
  program: BuiltProgram;
  snapshot: Awaited<ReturnType<typeof buildLocalTopicSnapshot>>;
  plan: ReturnType<typeof analyzeReadiness>;
}) {
  return {
    artifact: "ds10-functional-program",
    synthetic: true,
    note: "Синтетический состав для локальной проверки; ключи, подсказки и разборы не включены в клиентский артефакт.",
    professionId: params.program.spec.professionId,
    competencyId: params.program.competencyId,
    blockId: params.program.blockId,
    edition: params.program.version,
    language: params.program.language,
    context: {
      facts: params.program.contextFacts,
      limits: params.program.contextLimits,
      sourcesNote: params.program.spec.sourcesNote,
    },
    sourceModel: {
      versions: params.snapshot.versions,
      hashes: params.snapshot.hashes,
      facts: {
        uniqueElements: params.snapshot.elements.length,
        guidesWithOk: params.snapshot.guides.withOkGuide,
        activeAcceptedPairs: params.snapshot.canvas.activeAcceptedPairs,
        needsConfirmation: params.snapshot.canvas.needsConfirmation,
        guideLinks: {
          total: params.snapshot.canvas.guideLinksTotal,
          unique: params.snapshot.canvas.guideLinksUnique,
          registryMatches: params.snapshot.canvas.registryMatches,
        },
      },
      gaps: params.snapshot.gaps,
      countsInRealCoverage: false,
    },
    stages: params.program.plan.stages,
    lessons: params.program.plan.lessons.map((lesson) => ({
      id: lesson.id,
      order: lesson.order,
      elementId: lesson.elementId,
      elementKind: lesson.elementKind,
      title: lesson.title,
      stage: lesson.stage,
      positions: lesson.positions.map((position) => position.id),
      theoryStatus: lesson.theory.status,
      theory: {
        principle: lesson.theory.principle,
        sections: lesson.theory.sections,
        conditionFacts: lesson.theory.conditionFacts,
        boundaries: lesson.theory.boundaries,
        searchTasks: lesson.theory.searchTasks,
        hiddenUntilAttempt: lesson.theory.hiddenUntilAttempt,
      },
      resources: lesson.resources,
    })),
    positions: params.program.positions.map((position) => ({
      id: position.id,
      elementId: position.elementId,
      elementKind: position.elementKind,
      stage: position.stage,
      action: position.action,
      conditions: position.conditions,
      result: position.result,
      criteria: position.criteria,
      primaryElement: position.primaryElement,
      variants: position.variants.map((variant) => ({
        variantId: variant.id,
        role: variant.role,
        version: variant.version,
        format: variant.format,
        taskId: variant.task.taskId,
        taskVersion: variant.task.taskVersion,
        contentHash: variant.contentHash,
        public: {
          context: variant.publicTask.context,
          conditionPublic: variant.publicTask.conditionPublic,
          materials: variant.publicTask.materials,
          criteria: variant.task.criteria.map((criterion: { code: string; statement: string }) => ({ code: criterion.code, statement: criterion.statement })),
          params: variant.publicTask.params,
        },
      })),
    })),
    dependencies: params.program.plan.dependencies,
    orderReasoning: params.program.plan.orderReasoning,
    diagnostics: params.plan,
  };
}

function coverageArtifact(params: {
  snapshot: Awaited<ReturnType<typeof buildLocalTopicSnapshot>>;
  syntheticNegative: Awaited<ReturnType<typeof buildLocalTopicSnapshot>>;
  keyChecks: ReturnType<typeof checkAllVariantKeys>;
  routeLeaks: ReturnType<typeof checkRouteLeaks>;
  releaseDiagnostic: ReturnType<typeof analyzeReadiness>;
  lesson6: ReturnType<typeof getLesson6Components>;
}) {
  return {
    artifact: "ds10-functional-coverage",
    realModelFacts: {
      note: "Фактическая модель: покрытие программы не равно покрытию ученика и не является выпуском заданий.",
      versions: params.snapshot.versions,
      uniqueElements: params.snapshot.elements.length,
      guides: {
        withOk: params.snapshot.guides.withOkGuide,
        total: params.snapshot.guides.total,
        byId: params.snapshot.guides.byId,
      },
      canvas: {
        materialsTotal: params.snapshot.canvas.materialsTotal,
        activeAccepted: params.snapshot.canvas.activeAccepted,
        needsConfirmation: params.snapshot.canvas.needsConfirmation,
        activeAcceptedPairs: params.snapshot.canvas.activeAcceptedPairs,
        reviewRows: params.snapshot.canvas.reviewRows,
        guideLinks: {
          total: params.snapshot.canvas.guideLinksTotal,
          unique: params.snapshot.canvas.guideLinksUnique,
          registryMatches: params.snapshot.canvas.registryMatches,
        },
      },
      gaps: params.snapshot.gaps,
      factualGeneratedTasks: 0,
    },
    syntheticIsolated: {
      note: "Синтетические основания нельзя засчитывать в фактическое покрытие.",
      positive: {
        elements: buildSyntheticTopicSnapshot({ negative: false }).elements.length,
        activeAcceptedPairs: buildSyntheticTopicSnapshot({ negative: false }).canvas.activeAcceptedPairs,
        needsConfirmation: buildSyntheticTopicSnapshot({ negative: false }).canvas.needsConfirmation.length,
      },
      negative: {
        elements: params.syntheticNegative.elements.length,
        guidesWithOk: params.syntheticNegative.guides.withOkGuide,
        activeAcceptedPairs: params.syntheticNegative.canvas.activeAcceptedPairs,
        gaps: params.syntheticNegative.gaps.map((gap) => gap.code),
      },
      countsInRealCoverage: false,
    },
    syntheticProgram: {
      countsInRealCoverage: false,
      positions: 20,
      variants: 40,
      openVariants: 10,
      lesson6Variants: params.lesson6.variantCount,
      keyChecks: {
        ok: params.keyChecks.ok,
        totalCases: params.keyChecks.totalCases,
        failedCases: params.keyChecks.failedCases,
        variants: params.keyChecks.reports.length,
        issues: params.keyChecks.issues,
      },
      linkChecks: {
        routeLeaksOk: params.routeLeaks.ok,
        routeLeaksIssues: params.routeLeaks.issues,
        checks: params.routeLeaks.checks,
      },
      releaseReadinessExample: {
        note: "Пример диагностики без допуска оценщика 6.3: не фактический статус выпуска.",
        positionsReady: params.releaseDiagnostic.positionsReady.length,
        positionsTotal: params.releaseDiagnostic.positionsTotal,
        lessonsOwnComplete: params.releaseDiagnostic.lessonsOwnComplete.length,
        lessonsTotal: params.releaseDiagnostic.lessonsTotal,
        pathReachableLessons: params.releaseDiagnostic.pathReachableLessons.length,
        pathBlockedLessons: params.releaseDiagnostic.pathBlockedLessons,
        fullReleaseAllowed: params.releaseDiagnostic.fullReleaseAllowed,
        blockers: params.releaseDiagnostic.blockers.map((item) => item.code),
      },
    },
  };
}

export async function main(argv = process.argv.slice(2)): Promise<void> {
  const { command, flags } = parseArgs(argv);
  const root = process.cwd();
  if (command === "help" || command === "--help") {
    console.log(
      JSON.stringify(
        {
          commands: {
            snapshot: "F0: локальный отчёт метаданных без сети",
            "dry-run": "F2/F7: состав, пробелы и расчёт бюджета без генерации и оплаты",
            run: "F0–F7: локальный синтетический сценарий по it.uxui / ux-user-flows",
          },
          flags: { "--profession": "по умолчанию it.uxui", "--topic": "по умолчанию ux-user-flows", "--out": "каталогfunctional-run" },
          environment: checkEnvironment(),
        },
        null,
        2,
      ),
    );
    return;
  }
  const scope = validateScope(flags);
  if (!scope.ok) {
    console.error(JSON.stringify({ ok: false, issues: scope.issues }));
    process.exitCode = 2;
    return;
  }
  const environment = checkEnvironment();
  const f0 = await evaluateF0Acceptance(root);
  if (command === "snapshot") {
    console.log(
      JSON.stringify(
        {
          ok: f0.acceptance.ok,
          environment,
          acceptance: f0.acceptance,
          snapshot: f0.snapshot,
          synthetic: f0.synthetic,
        },
        null,
        2,
      ),
    );
    if (!f0.acceptance.ok) process.exitCode = 1;
    return;
  }
  if (command === "dry-run") {
    const program = await buildControlProgramFromRepo(root);
    const approvals = buildDefaultApprovals({ program, skipAssessmentForPosition: "6.3" });
    const diagnostic = analyzeReadiness({
      program,
      approvals,
      environment: "simulated_test_catalog",
    });
    console.log(
      JSON.stringify(
        {
          ok: f0.acceptance.ok && diagnostic.fullReleaseAllowed === false,
          mode: "dry_run",
          network: "disabled",
          payment: "forbidden (0 USD default, 0 calls)",
          environment,
          f0: f0.acceptance,
          composition: {
            stages: program.plan.stages.length,
            lessons: program.plan.lessons.length,
            positions: program.positions.length,
            variants: program.variants.length,
            coverage: program.plan.coverage,
          },
          gaps: program.plan.gaps,
          diagnostic,
          e1: summarizeE1Budget(),
          externalCalls: 0,
        },
        null,
        2,
      ),
    );
    if (!f0.acceptance.ok) process.exitCode = 1;
    return;
  }
  if (command === "run") {
    const program = await buildControlProgramFromRepo(root);
    const keyChecks = checkAllVariantKeys(program);
    const routeLeaks = checkRouteLeaks(program);
    // Независимое ревью всех 40 вариантов в раздельных сессиях.
    const journal = createReviewJournal();
    for (const variant of program.variants) {
      const started = startIndependentReview({
        journal,
        variant,
        authorSessionId: `author:${variant.id}`,
        reviewerSessionId: `reviewer:${variant.id}`,
        model: "fixture-independent-reviewer",
        reviewMode: "synthetic_simulation",
      });
      if (!started.ok) continue;
      const blind = buildBlindPackage({ variant });
      const leak = checkBlindPackageLeak({ blind, task: variant.task });
      if (!leak.ok) continue;
      recordFirstPass({
        journal,
        entry: started.entry,
        variant,
        sessionId: `reviewer:${variant.id}`,
      });
      recordSecondPass({
        journal,
        entry: started.entry,
        variant,
        sessionId: `reviewer:${variant.id}`,
      });
    }
    const compositionReview = reviewProgramComposition({ program, journal });
    const lesson6 = getLesson6Components(program);
    const table = verifyOpenDecisionTable();
    const sample63 = program.positions.find((position) => position.id === "6.3")!;
    const sampleAnswer = sample63.variants[0]!.task.answerKey as { referenceSolution: string };
    const resolver: EvidenceResolver = ({ fullText }) => {
      const quotes: Array<string | null> = [
        fullText.includes("сохранённый выбранный товар") || fullText.includes("выбранный товар") ? "выбранный товар" : null,
        fullText.includes("статус") ? "статус" : null,
        fullText.includes("формы") || fullText.includes("форму") ? "форму" : null,
        fullText.includes("проверку статуса") ? "проверку статуса" : null,
      ];
      const states = ["confirmed", "confirmed", "confirmed", "confirmed"] as const;
      return [
        { code: "product_saved", state: states[0], quote: quotes[0] ?? null, reason: "Выбор сохранён" },
        { code: "existing_request", state: states[1], quote: quotes[1] ?? null, reason: "Статус существующей заявки показан" },
        { code: "confirmed_absent", state: states[2], quote: quotes[2] ?? null, reason: "Продолжение из формы" },
        { code: "unknown_status", state: states[3], quote: quotes[3] ?? null, reason: "Статус проверяется, повторной отправки нет" },
      ] satisfies OpenCriterionEvidence[];
    };
    const observeResult = evaluateOpenSolutionWithAi(
      { attemptId: "attempt-observe", variantVersion: 1, answer: sampleAnswer.referenceSolution },
      resolver,
      OBSERVE_AI_REVIEW_POLICY,
    );
    const testResult = evaluateOpenSolutionWithAi(
      { attemptId: "attempt-test", variantVersion: 1, answer: sampleAnswer.referenceSolution },
      resolver,
      EXPERIMENTAL_TEST_AI_REVIEW_POLICY,
    );
    const progressBefore = simulateLesson6Progress({ lesson63Credited: false });
    const progressAfter = simulateLesson6Progress({ lesson63Credited: true });

    const approvalsSkipped = buildDefaultApprovals({ program, skipAssessmentForPosition: "6.3" });
    const releaseDiagnostic = analyzeReadiness({
      program,
      approvals: approvalsSkipped,
      environment: "simulated_test_catalog",
    });
    const registry = createReleaseRegistry();
    const incomplete = simulateRelease({
      program,
      registry,
      input: {
        approvals: approvalsSkipped,
        environment: "simulated_test_catalog",
        actor: "fixture-owner",
        reason: "диагностика неполного допуска 6.3",
      },
      authority: { role: "system", actorId: "fixture-owner", permissions: ["release:build"] },
    });
    const completeApprovals = buildDefaultApprovals({ program, environment: "simulated_test_catalog" });
    const fullBuild = buildReleaseManifest({
      program,
      registry,
      input: {
        approvals: completeApprovals,
        environment: "simulated_test_catalog",
        actor: "fixture-owner",
        reason: "локальная изолированная сборка",
      },
      authority: { role: "system", actorId: "fixture-owner", permissions: ["release:build"] },
    });
    const activation = activateRelease({
      registry,
      manifest: fullBuild.release,
      actor: "fixture-owner",
      reason: "локальная изолированная активация",
      now: "2026-12-29T12:10:00.000Z",
      authority: { role: "system", actorId: "fixture-owner", permissions: ["release:activate"] },
    });
    const update = analyzeUpdateEvent({
      program,
      registry,
      event: {
        eventId: "EVT-RETRY-SAME-ID-1",
        objectType: "learning_condition",
        objectId: "lesson6-retry-rule",
        newVersion: "2",
        ruleChange: "retry_same_id_returns_original",
      },
    });
    const duplicateUpdate = analyzeUpdateEvent({
      program,
      registry,
      event: {
        eventId: "EVT-RETRY-SAME-ID-1",
        objectType: "learning_condition",
        objectId: "lesson6-retry-rule",
        newVersion: "2",
        ruleChange: "retry_same_id_returns_original",
      },
    });
    const revoke = (await import("./release.ts")).revokeApproval({
      registry,
      targetType: "source",
      targetId: "synthetic-user-flows-case",
      targetVersion: 1,
      actor: "fixture-owner",
      reason: "синтетическая проверка отзыва права",
      now: "2026-12-29T12:20:00.000Z",
      authority: { role: "system", actorId: "fixture-owner", permissions: ["release:revoke"] },
    });
    const rollbackAttempt = rollbackRelease({
      registry,
      competencyId: program.competencyId,
      environment: "simulated_test_catalog",
      targetReleaseId: fullBuild.release.releaseId,
      actor: "fixture-owner",
      reason: "проверка запрета отката к отозванной версии",
      authority: { role: "system", actorId: "fixture-owner", permissions: ["release:rollback"] },
    });

    const flow = await runIntegrated622Flow(root);
    const syntheticScenario = await runSyntheticChecklist();
    const e1 = summarizeE1Budget();
    const reviewManager = createReviewManager(2);
    const firstVariant = program.variants[0]!;
    const revision = applyRevision({ state: reviewManager, variant: firstVariant, feedback: "уточнить формулировку", defectCode: "AMBIGUITY" });
    const repeatedDefect = applyRevision({ state: reviewManager, variant: firstVariant, feedback: "повтор", defectCode: "AMBIGUITY" });

    const outDir =
      typeof flags.out === "string"
        ? path.resolve(flags.out)
        : path.join(root, "local-axiona/DS-10/functional-run");
    await mkdir(outDir, { recursive: true });
    await writeFile(
      path.join(outDir, "program.json"),
      JSON.stringify(programPublicArtifact({ program, snapshot: f0.snapshot, plan: releaseDiagnostic }), null, 2),
      "utf8",
    );
    await writeFile(
      path.join(outDir, "coverage.json"),
      JSON.stringify(
        coverageArtifact({
          snapshot: f0.snapshot,
          syntheticNegative: buildSyntheticTopicSnapshot({ negative: true }),
          keyChecks,
          routeLeaks,
          releaseDiagnostic,
          lesson6,
        }),
        null,
        2,
      ),
      "utf8",
    );

    const summary = {
      ok:
        f0.acceptance.ok &&
        keyChecks.ok &&
        routeLeaks.ok &&
        compositionReview.accepted &&
        compositionReview.simulationOnly === true &&
        compositionReview.realModelReviewQualified === false &&
        flow.ok &&
        syntheticScenario.ok &&
        activation.ok &&
        update.affected.some((item) => item.targetId.includes("6.2")) &&
        update.affected.some((item) => item.targetId.includes("6.3")) &&
        duplicateUpdate.duplicate &&
        !rollbackAttempt.ok &&
        table.counts.revise === 65 &&
        table.counts.clarify === 15 &&
        table.counts.fullMatch === 1 &&
        observeResult.credited === false &&
        testResult.credited === true &&
        progressBefore.lesson6Fraction === "2/3" &&
        progressAfter.lesson6Fraction === "3/3" &&
        progressAfter.pathFraction === "6/8",
      stage: "F0–F7 локальный контур",
      environment,
      f0: f0.acceptance,
      f1: flow,
      f2: {
        stages: program.plan.stages.length,
        lessons: program.plan.lessons.length,
        positions: program.plan.positions.length,
        coverage: program.plan.coverage,
        gaps: program.plan.gaps,
        blockers: program.plan.blocks,
      },
      f3: {
        lesson6,
        openDecisionTable: table,
        observeMode: { state: observeResult.state, credited: observeResult.credited, realProgressChanged: observeResult.realProgressChanged },
        experimentalTestPolicy: { state: testResult.state, credited: testResult.credited },
        progressBefore,
        progressAfter,
      },
      f4: {
        variants: program.variants.length,
        keyChecks: { ok: keyChecks.ok, totalCases: keyChecks.totalCases, failedCases: keyChecks.failedCases, issues: keyChecks.issues },
        compositionReview: { accepted: compositionReview.accepted, issues: compositionReview.issues, incompleteVariants: compositionReview.incompleteVariants.length },
        reviewMode: {
          simulationOnly: compositionReview.simulationOnly,
          realModelReviewQualified: compositionReview.realModelReviewQualified,
          note: "Локальный прогон использует синтетический независимый решатель; это не реальное независимое ревью модели.",
        },
        routeLeaks: { ok: routeLeaks.ok, issues: routeLeaks.issues },
        revisionExample: { revision, repeatedDefect, stoppedBranches: reviewManager.stoppedBranches },
      },
      f5: {
        syntheticChecklist: syntheticScenario,
        storage: "Файловое синтетическое хранилище. PostgreSQL проверяется отдельно через learning:functional:postgres.",
      },
      f6: {
        incomplete: {
          ok: incomplete.ok,
          positionsReady: incomplete.diagnostic.positionsReady.length,
          positionsTotal: incomplete.diagnostic.positionsTotal,
          lessonsOwnComplete: incomplete.diagnostic.lessonsOwnComplete.length,
          lessonsTotal: incomplete.diagnostic.lessonsTotal,
          pathReachableLessons: incomplete.diagnostic.pathReachableLessons.length,
          blockers: incomplete.blockers.map((item) => item.code),
        },
        activation: { ok: activation.ok, activeReleaseId: activation.activeReleaseId, previousReleaseId: activation.previousReleaseId },
        update: {
          affected: update.affected.map((item) => `${item.targetType}:${item.targetId}`),
          skippedCount: update.skipped.length,
          dependencyChecks: update.dependencyChecks,
          duplicateEventIdempotent: duplicateUpdate.duplicate,
          realCatalogChanged: update.realCatalogChanged,
        },
        revoke: { issuanceStopped: revoke.issuanceStopped },
        rollbackToRevokedBlocked: !rollbackAttempt.ok,
        publicReadHasNoKeys: (await import("./release.ts")).assertPublicReadModelHasNoKeys(fullBuild.release),
      },
      f7: {
        e1,
        externalCalls: 0,
        realCatalogChanged: false,
      },
      artifacts: {
        program: path.join(outDir, "program.json"),
        coverage: path.join(outDir, "coverage.json"),
      },
    };
    await writeFile(path.join(outDir, "run-summary.json"), JSON.stringify(summary, null, 2), "utf8");
    console.log(JSON.stringify(summary, null, 2));
    if (!summary.ok) process.exitCode = 1;
    return;
  }
  if (command === "checks") {
    console.log(JSON.stringify({ command: "checks", recommended: ["node --experimental-strip-types --test tests/learning-*.test.ts", "npm run typecheck", "npm run test", "npm run copy:check"] }, null, 2));
    return;
  }
  if (command === "db-check") {
    // Проверка настроек без подключения и без вывода значения URL/секретов.
    const raw = process.env.DATABASE_URL ?? "";
    let databaseName: string | null = null;
    let host: string | null = null;
    if (raw) {
      try {
        const parsed = new URL(raw);
        databaseName = parsed.pathname.replace(/^\//, "") || null;
        host = parsed.hostname || null;
      } catch {
        databaseName = null;
      }
    }
    const looksIsolatedTestDb =
      Boolean(databaseName) &&
      /(test|functional|sandbox|tmp)/i.test(databaseName ?? "") &&
      !/(prod|production|live)/i.test(databaseName ?? "");
    console.log(
      JSON.stringify(
        {
          command: "db-check",
          databaseUrlConfigured: Boolean(raw),
          databaseName,
          host,
          looksIsolatedTestDb,
          connectsToDatabase: false,
          appliedMigrations: false,
          note: "Проверка только по имени БД; подключение и миграции не выполняются. Для проверки перезапуска используй learning:functional:postgres.",
        },
        null,
        2,
      ),
    );
    if (!looksIsolatedTestDb) process.exitCode = 1;
    return;
  }
  console.error(JSON.stringify({ ok: false, issues: [`Неизвестная команда: ${command}`] }));
  process.exitCode = 2;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch((error) => {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  });
}
