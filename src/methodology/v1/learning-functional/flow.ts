/**
 * DS-10.1 · F1. Сквозной поток позиции 6.2:
 * вход DS-09.4 → независимое ревью → преобразование DS-09.5 →
 * изолированная выдача → выбор DS-09.6 → попытка и возврат DS-09.7.
 * Без ручной замены ID, ключей, истории или статусов.
 */
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import {
  LEARNING_REVIEW_SCHEMA_VERSION,
  LEARNING_INPUT_SCHEMA_VERSION,
  LEARNING_DRAFT_SCHEMA_VERSION,
} from "../learning-automation/constants.ts";
import { LearningEngine } from "../learning-automation/engine.ts";
import {
  syntheticFocusInput,
  syntheticOwnSolution,
} from "../learning-automation/fixtures.ts";
import {
  FixtureLearningTransport,
} from "../learning-automation/transport.ts";
import { InMemoryLearningStore } from "../learning-automation/store.ts";
import { loadSourceAuthority, loadTrackedSnapshot } from "../learning-automation/tracked.ts";
import { learningTaskFromGeneratorOutput } from "../learning-components/integration.ts";
import { validateLearningTask } from "../learning-components/validation.ts";
import {
  evaluateReturnScenarioSafe,
  type EngagementScenarioInput,
} from "../learning-engagement/index.ts";
import {
  SELECTION_INPUT_SCHEMA_VERSION,
  selectNextLearningObjective,
  type SelectionInput,
} from "../learning-selection/index.ts";
import { buildControlProgramFromRepo, type BuiltProgram } from "./program.ts";
import { PersonalLearningService, resolveServerScope, type ServerContext } from "./store.ts";

const SYNTH_SOURCE_ID = "synthetic-user-flows-case";
const SYNTH_QUOTE =
  "После обрыва связи исход заявки неизвестен: повторная отправка при неизвестном статусе может создать дубль, поэтому сначала проверяют статус по номеру заказа.";
const SYNTH_LOCATOR = "Учебный кейс: ошибочные состояния и восстановление";

const FIXED_NOW = "2026-12-29T12:00:00.000Z";

function envelopeFor(
  task: { taskId: string; taskVersion: number; componentId: string; componentVersion: number; params: { paramsVersion: string }; responseVersion: string; format: string },
  response: unknown,
): Record<string, unknown> {
  return {
    taskId: task.taskId,
    taskVersion: task.taskVersion,
    componentId: task.componentId,
    componentVersion: task.componentVersion,
    paramsVersion: task.params.paramsVersion,
    responseVersion: task.responseVersion,
    format: task.format,
    hintsUsed: 0,
    response,
  };
}

export async function runIntegrated622Flow(root: string, options: { filePath?: string } = {}): Promise<{
  ok: boolean;
  issues: string[];
  engine: {
    status: string | null;
    verdict: string | null;
    blockingReasons: string[];
    cycleId: string | null;
    taskId: string | null;
    taskVersion: number | null;
    objectiveId: string | null;
  };
  objectiveStatusAfterReview: string | null;
  ds095: {
    valid: boolean;
    issues: string[];
    taskId: string | null;
    taskVersion: number | null;
    format: string | null;
  };
  selection: {
    outcome: string;
    selectedTaskId: string | null;
    selectedTaskVersion: number | null;
    reasonCodes: string[];
    explanation: string;
    answerKeyIncluded: boolean;
  };
  attempts: {
    negative: { state: string; formStatus: string; creditStatus: string; criterionVerdicts: Record<string, string>; attemptId: string | null };
    replaySameKey: { replayed: boolean; attemptsCount: number };
    correction: { state: string; formStatus: string; creditStatus: string; credited: boolean; attemptId: string | null };
    secondSuccess: { state: string; creditStatus: string; credited: boolean; attemptsCount: number };
    creditedPositions: string[];
    creditedAttempts: number;
    reentry: { ok: boolean; positionCredited: boolean; draftRevision: number | null; nextAction: string } | null;
  } | null;
  ds097: {
    ok: boolean;
    issues?: string[];
    selectedNextTaskId?: string | null;
    returnMode?: string;
    savedStepPreserved?: boolean;
    progressPreserved?: boolean;
    attemptCounts?: Record<string, number>;
  };
  sourceBlocking: { confirmedBlockedOnMissingRights: boolean; confirmedBlockedOnConflict: boolean };
  externalCalls: 0;
}> {
  const issues: string[] = [];
  const program = await buildControlProgramFromRepo(root);
  const position = program.positions.find((item) => item.id === "6.2");
  if (!position) throw new Error("В программе нет позиции 6.2");
  const variant = position.variants[0]!;
  const task = variant.task;
  const snapshot = await loadTrackedSnapshot(root);
  const baseAuthority = await loadSourceAuthority(root);

  const objectiveId = "OBJ-UXUI-USER-FLOWS-RECOVERY-622";
  const taskId = task.taskId;

  // Изолированное синтетическое основание для fixture-входа DS-09.4.
  const authority = {
    ...baseAuthority,
    sources: new Map(baseAuthority.sources),
    review: {
      ...baseAuthority.review,
      pairs: new Map(baseAuthority.review.pairs),
      duplicateGroups: [...baseAuthority.review.duplicateGroups],
      conflicts: [...baseAuthority.review.conflicts],
    },
    knownIds: new Set([...baseAuthority.knownIds, objectiveId, taskId, "tag_7ab9e6e0fd16", "ux-user-flows"]),
    professions: new Set([...baseAuthority.professions, "it.uxui"]),
  };
  authority.sources.set(SYNTH_SOURCE_ID, {
    id: SYNTH_SOURCE_ID,
    title: "Синтетический учебный кейс возврата",
    url: "https://example.invalid/user-flows-case",
    status: "active",
    discoveryOnly: false,
    access: "synthetic",
    authority: "synthetic_fixture",
  });
  authority.review.pairs.set(`ux-user-flows|${SYNTH_SOURCE_ID}`, {
    competencyId: "ux-user-flows",
    sourceId: SYNTH_SOURCE_ID,
    decisions: ["accepted"],
    acceptedRows: 1,
    excludedRows: 0,
    conflict: false,
    provenance: [{ reviewedBy: "fixture", reviewedAt: "2026-12-29", decision: "accepted", count: 1 }],
  });

  const input = syntheticFocusInput(snapshot, {
    runId: "SYNTH-UXFLOW-622-RUN-01",
    runKey: "manual:it.uxui:ux-user-flows:recovery:6.2",
  });
  input.schemaVersion = LEARNING_INPUT_SCHEMA_VERSION;
  input.synthetic = false;
  input.cycle.snapshot = {
    modelVersion: snapshot.modelVersion,
    competenciesVersion: snapshot.competenciesVersion,
    registryVersion: snapshot.registryVersion,
    reviewVersion: snapshot.reviewVersion,
    releaseId: snapshot.releaseId,
  };
  input.scope = {
    professionId: "it.uxui",
    competencyIds: ["ux-user-flows"],
    descriptorLevels: [2],
    descriptorPart: "recovery",
    mode: "task_generate",
    forceReReview: false,
  };
  const entities = input.entities as any;
  entities.competency = {
    id: "ux-user-flows",
    descriptorL2: "Проектирует восстановление после сбоя и ветки сценария возврата",
    descriptorPart: "recovery",
    grade: { "it.uxui": "designer=2" },
  };
  entities.knowledgeIds = [];
  entities.skillBindingsExisting = [{ id: "tag_7ab9e6e0fd16", relation: "primary_skill" }];
  delete entities.missingSkill;
  delete entities.blockConflict;
  entities.prerequisites = [];
  input.allowedSources = [
    {
      sourceId: SYNTH_SOURCE_ID,
      url: "https://example.invalid/user-flows-case",
      title: "Синтетический учебный кейс возврата",
      status: "active",
      discoveryOnly: false,
      access: "synthetic",
      authority: "synthetic_fixture",
      lastChecked: "2026-12-29",
      license: "synthetic-only",
      reviewDecision: "accepted",
      rights: {
        registryAccess: "synthetic",
        explicitLicense: "synthetic-only",
        state: "confirmed",
        usage: "local_synthetic_test_only",
      },
      fragment: {
        quote: SYNTH_QUOTE,
        locator: SYNTH_LOCATOR,
        retrievedAt: "2026-12-29",
        supports: "two_criteria_error_location_and_fix",
      },
    },
  ];
  input.policies = {
    allowPaidCalls: false,
    publication: "forbidden",
    discoveryOnlyForbidden: true,
    answerKeySeparate: true,
    executableCodeForbidden: true,
  };

  const taskCriteria = task.criteria.map((criterion) => ({
    code: criterion.code,
    statement: criterion.statement,
    checkModes: [...criterion.checkModes],
    ...("autoCheck" in criterion && criterion.autoCheck ? { autoCheck: criterion.autoCheck } : {}),
  }));
  const draft = {
    schemaVersion: LEARNING_DRAFT_SCHEMA_VERSION,
    synthetic: false,
    run: {
      runId: input.cycle.runId,
      trigger: input.cycle.trigger,
      mode: input.cycle.mode,
      publishTarget: input.cycle.publishTarget,
      snapshot: input.cycle.snapshot,
    },
    objective: {
      objectiveId,
      idStatus: "real",
      version: 1,
      status: "needs_methodologist",
      competencyId: "ux-user-flows",
      descriptorLevel: 2,
      descriptorPart: "recovery",
      descriptorText: entities.competency.descriptorL2,
      professionVariants: [
        {
          contextId: program.spec.contextId,
          professionId: "it.uxui",
          roleContext: program.spec.roleContext,
          taskConstraints: ["только синтетический учебный случай", "без реальных данных", "без сети"],
          deviceMode: "desktop; мобильный режим — явная симуляция",
          assistancePolicy: "H1–H3 допустимы; H4 фиксирует помощь",
        },
      ],
      knowledgeIds: [],
      skillBindings: [{ id: "tag_7ab9e6e0fd16", relation: "primary_skill", idStatus: "real", note: "ошибочные состояния и восстановление" }],
      prerequisites: [],
      observableAction: position.action,
      conditions: position.conditions,
      result: position.result,
      criteria: taskCriteria,
      alternatives: ["альтернативная формулировка того же исправления без смены ID"],
      typicalErrors: [
        {
          error: "предложено повторить отправку при неизвестном статусе",
          why: "повтор может создать дубль; сначала проверяют статус",
          sourceBacked: "partial",
        },
      ],
      guessRisk: "средний: два критерия — место и исправление, проверяются раздельно",
      sourceEvidence: [
        {
          sourceId: SYNTH_SOURCE_ID,
          url: "https://example.invalid/user-flows-case",
          quote: SYNTH_QUOTE,
          locator: SYNTH_LOCATOR,
          retrievedAt: "2026-12-29",
          lastChecked: "2026-12-29",
          license: "synthetic-only",
          rightsState: "confirmed",
          reviewDecision: "accepted",
          supports: "two_criteria_error_location_and_fix",
        },
      ],
      confidence: "medium",
      gaps: ["один синтетический кейс не доказывает уровень 3"],
      conflicts: [],
      blockingReasons: [],
      review: null,
    },
    task: {
      taskId,
      objectiveId,
      contextId: program.spec.contextId,
      version: 1,
      componentRequest: {
        componentId: "learning-error-finding",
        componentVersion: 1,
        neededInteraction: "поиск ошибки в сообщении: отдельно место и исправление",
        expectedCoverage: "два критерия: error_items_match и fix_matches",
      },
      params: task.params,
      complexity: "medium",
      conditionPublic: task.conditionPublic,
      materials: task.materials,
      answerKey: { storedSeparately: true, value: JSON.stringify(task.answerKey) },
      criteria: taskCriteria,
      alternatives: ["выбор исправления по данным без повтора"],
      typicalErrors: [
        { error: "повторная отправка", why: "создаёт дубль при неизвестном статусе", sourceBacked: "partial" },
        { error: "скрыть выбранный товар", why: "ломает сохранение выбора", sourceBacked: false },
      ],
      feedback: task.feedback,
      hints: { H1: task.hints[0]!, H2: task.hints[1]!, H3: task.hints[2]!, H4: task.hints[3]! },
      independentVariant: "резервный вариант 6.2 с другим артефактом и точкой возврата",
      transferVariant: "другая ветка обслуживания с тем же различением известного и неизвестного исхода",
      testExamples: {
        correct: {
          answer: "Место: основной текст сообщения. Исправление: проверить статус заявки по заказу и не отправлять форму повторно.",
          expected: "pass",
          criteria: ["C1", "C2"],
          explanation: "Оба критерия пройдены раздельно.",
        },
        alternative: {
          answer: "Место то же; исправление сформулировано иначе, но требует проверки статуса без повторной отправки.",
          expected: "accept_alternative",
          criteria: ["C1", "C2"],
          explanation: "Допустимая формулировка того же исправления.",
        },
        wrong: {
          answer: "Место верно, но исправление — «Повторить отправку» без проверки статуса.",
          expected: "fail",
          criteria: ["C1"],
          explanation: "Место верно, исправление создаёт риск дубля.",
        },
      },
      safety: task.safety,
      accessibility: task.accessibility,
      status: "needs_methodologist",
    },
  };

  const reviewRaw = {
    schemaVersion: LEARNING_REVIEW_SCHEMA_VERSION,
    synthetic: false,
    reviewId: `REVIEW-UXFLOW-622-${Date.now()}`,
    independent: true,
    separateSession: true,
    authorSelfAssessmentVisible: false,
    received: {
      objectiveId,
      competencyId: "ux-user-flows",
      descriptorPart: "recovery",
      sourceEvidence: `${SYNTH_SOURCE_ID}: ${SYNTH_LOCATOR}`,
      conditionPublic: task.conditionPublic,
      criteria: ["C1", "C2"],
    },
    ownSolutionBeforeCompare:
      "Собственное решение до сверки: после обрыва связи нельзя утверждать, что заявка отклонена или отменена; нужно проверить статус по заказу и не повторять отправку при неизвестном статусе.",
    perCriterion: [
      { code: "C1", verdict: "pass", reason: "Место ошибки — неподтверждённый основной текст сообщения." },
      { code: "C2", verdict: "pass", reason: "Исправление соответствует данным: проверить статус, не отправлять повторно." },
    ],
    answerChecks: {
      correct: { verdict: "accept", reason: "Верное место и верное исправление проходят оба критерия." },
      alternative: { verdict: "accept_alternative", reason: "Иная формулировка того же исправления допустима; отдельного ID в формате нет." },
      wrong: { verdict: "reject_answer", reason: "Повторная отправка при неизвестном статусе создаёт риск дубля." },
    },
    verdict: "accept_pilot",
    blockingReasons: [],
    requiredChanges: [],
    disputedInterpretation: null,
  };

  const store = new InMemoryLearningStore({ now: () => new Date(FIXED_NOW) });
  const transport = new FixtureLearningTransport([
    JSON.stringify(draft),
    JSON.stringify(syntheticOwnSolution()),
    JSON.stringify(reviewRaw),
  ]);
  const engine = new LearningEngine({
    store,
    transport,
    authority: authority as any,
    tracked: snapshot,
    now: () => new Date(FIXED_NOW),
  });
  const cycleResult = await engine.runCycle(input);
  const engineSummary = {
    status: cycleResult.status,
    verdict: cycleResult.verdict,
    blockingReasons: cycleResult.blockingReasons,
    cycleId: cycleResult.cycleId,
    taskId: cycleResult.taskId,
    taskVersion: cycleResult.taskVersion,
    objectiveId: cycleResult.objectiveId,
  };
  if (cycleResult.verdict !== "accept_pilot") {
    issues.push(`DS-09.4 не принял задание: ${cycleResult.blockingReasons.join(", ")} ${cycleResult.issues.join("; ")}`);
  }
  const objectives = await store.listObjectives(cycleResult.cycleId ?? "");
  const objectiveRecord = objectives[0] ?? (await store.listObjectives())[0];
  const objectiveStatusAfterReview = objectiveRecord?.status ?? null;
  const taskVersions = await store.listTaskVersions(taskId);
  const taskVersionRecord = taskVersions.find((item) => item.version === cycleResult.taskVersion) ?? taskVersions.at(-1);

  // Преобразование DS-09.4 → DS-09.5.
  let ds095 = { valid: false, issues: [] as string[], taskId: null as string | null, taskVersion: null as number | null, format: null as string | null };
  let validatedTask: ReturnType<typeof validateLearningTask>["task"] = null;
  if (taskVersionRecord) {
    const output = JSON.parse(taskVersionRecord.payloadJson);
    const converted = learningTaskFromGeneratorOutput({ output, professionId: "it.uxui", professionLabel: program.spec.professionLabel });
    if (!converted.ok) {
      ds095.issues = converted.issues;
    } else {
      const validation = validateLearningTask(converted.rawTask);
      ds095 = {
        valid: validation.ok,
        issues: validation.issues,
        taskId: validation.task?.taskId ?? null,
        taskVersion: validation.task?.taskVersion ?? null,
        format: validation.task?.format ?? null,
      };
      validatedTask = validation.task;
    }
  }
  if (!ds095.valid) issues.push(`DS-09.5 не принял задание: ${ds095.issues.join("; ")}`);

  // Выбор DS-09.6 без ручной замены статуса/ID/истории.
  const now = FIXED_NOW;
  const selectionInput: SelectionInput = {
    schemaVersion: SELECTION_INPUT_SCHEMA_VERSION,
    synthetic: false,
    computedAt: now,
    professionId: "it.uxui",
    targetGrade: { gradeId: "designer", level: 2 },
    availableTimeMinutes: 30,
    objectives: objectiveRecord
      ? [
          {
            objective: JSON.parse(objectiveRecord.payloadJson),
            gradeId: "designer",
            gradeLevel: 2,
            priority: 80,
          },
        ]
      : [],
    tasks: validatedTask
      ? [
          {
            task: validatedTask,
            objectiveId,
            objectiveVersion: 1,
            variantKind: "practice",
            durationMinutes: 15,
          },
        ]
      : [],
    prerequisites: [],
    gaps: [],
    attempts: [],
    errors: [],
    hints: [],
    skips: [],
    reviews: [
      {
        reviewId: reviewRaw.reviewId,
        targetKind: "objective",
        targetId: objectiveId,
        targetVersion: 1,
        verdict: "accept_pilot",
        independent: true,
        reviewedAt: now,
      },
      {
        reviewId: `${reviewRaw.reviewId}-task`,
        targetKind: "task",
        targetId: taskId,
        targetVersion: 1,
        verdict: "accept_pilot",
        independent: true,
        reviewedAt: now,
      },
    ],
    intervalPolicy: {
      hypothesisId: "retention-default",
      windowsDays: [1, 7, 30],
      status: "hypothesis",
      source: "ds09.6-policy",
    },
  };
  const decision = selectNextLearningObjective(selectionInput);
  const selection = {
    outcome: decision.outcome,
    selectedTaskId: decision.selected?.taskId ?? null,
    selectedTaskVersion: decision.selected?.taskVersion ?? null,
    reasonCodes: decision.reasonCodes,
    explanation: decision.explanation,
    answerKeyIncluded: decision.safety.answerKeyIncluded,
  };
  if (decision.outcome !== "selected" || !decision.selected) {
    issues.push(`DS-09.6 не выбрал задание: ${decision.outcome} ${decision.reasonCodes.join(", ")}`);
  }

  // Изолированная выдача и попытки через серверный сервис (DS-09.5 проверка ответа).
  const filePath =
    options.filePath ??
    path.join(await mkdtemp(path.join(os.tmpdir(), "axiona-functional-")), "personal-store.json");
  const service = await PersonalLearningService.load({ filePath });
  service.registerProgram({ edition: program.version, program });
  let clock = Date.parse("2026-12-29T11:50:00.000Z");
  const context = (): ServerContext => ({
    authenticatedLearnerRef: "SYN-UXUI-LEARNER-622",
    professionId: "it.uxui",
    gradeId: "designer",
    programEdition: program.version,
    now: () => new Date((clock += 60_000)),
  });
  let attemptsSummary: any = null;
  let negativeAttemptId: string | null = null;
  let correctionAttemptId: string | null = null;
  if (decision.outcome === "selected" && validatedTask) {
    const opener = context();
    await service.openLesson(opener, { positionId: "6.2", variantId: variant.id });
    const draftSaved = await service.saveDraft(opener, {
      positionId: "6.2",
      variantId: variant.id,
      variantVersion: variant.version,
      draftText: "Проверю статус заявки перед продолжением.",
      expectedRevision: null,
    });
    const negativePayload = envelopeFor(task, { errorItemIds: ["z6-b"], fixId: "f6-resend" });
    const negative = await service.submit(opener, {
      positionId: "6.2",
      submissionKey: "submit-622-negative-1",
      payload: negativePayload,
    });
    const replay = await service.submit(opener, {
      positionId: "6.2",
      submissionKey: "submit-622-negative-1",
      payload: negativePayload,
    });
    const stateAfterReplay = await service.getScopedState(context());
    const attemptsAfterReplay = Object.keys(stateAfterReplay?.positions?.["6.2"]?.attempts ?? {}).length;
    const correctionPayload = envelopeFor(task, { errorItemIds: ["z6-b"], fixId: "f6-status" });
    const correction = await service.submit(context(), {
      positionId: "6.2",
      submissionKey: "submit-622-correction-1",
      payload: correctionPayload,
    });
    const repeatCorrection = await service.submit(context(), {
      positionId: "6.2",
      submissionKey: "submit-622-correction-1",
      payload: correctionPayload,
    });
    const secondSuccess = await service.submit(context(), {
      positionId: "6.2",
      submissionKey: "submit-622-correction-2",
      payload: correctionPayload,
    });
    const state = await service.getScopedState(context());
    const creditedPositions = Object.entries(state?.positions ?? {})
      .filter(([, value]) => value.credited)
      .map(([key]) => key);
    const allAttempts = Object.values(state?.positions?.["6.2"]?.attempts ?? {});
    const negativeRecord: any = "attempt" in negative ? negative.attempt : null;
    const correctionRecord: any = "attempt" in correction ? correction.attempt : null;
    negativeAttemptId = negativeRecord?.attemptId ?? null;
    correctionAttemptId = correctionRecord?.attemptId ?? null;
    attemptsSummary = {
      negative: {
        state: negativeRecord?.state ?? ("error" in negative ? negative.error : "unknown"),
        formStatus: negativeRecord?.formStatus ?? "",
        creditStatus: negativeRecord?.creditStatus ?? "",
        criterionVerdicts: Object.fromEntries(
          ((negativeRecord?.evaluation?.checks ?? []) as Array<{ code: string; verdict: string }>).map((check) => [check.code, check.verdict]),
        ),
        attemptId: negativeAttemptId,
      },
      replaySameKey: {
        replayed: "replayed" in replay ? Boolean(replay.replayed) : false,
        attemptsCount: attemptsAfterReplay,
      },
      correction: {
        state: correctionRecord?.state ?? "",
        formStatus: correctionRecord?.formStatus ?? "",
        creditStatus: correctionRecord?.creditStatus ?? "",
        credited: Boolean(correctionRecord?.credited),
        attemptId: correctionAttemptId,
      },
      secondSuccess: {
        state: "attempt" in secondSuccess ? secondSuccess.attempt?.state ?? "" : "",
        creditStatus: "attempt" in secondSuccess ? secondSuccess.attempt?.creditStatus ?? "" : "",
        credited: "attempt" in secondSuccess ? Boolean(secondSuccess.attempt?.credited) : false,
        attemptsCount: allAttempts.length,
      },
      creditedPositions,
      creditedAttempts: allAttempts.filter((item) => item.credited).length,
      reentry: null as null | { ok: boolean; positionCredited: boolean; draftRevision: number | null; nextAction: string },
    };
    // Повторный вход: новое чтение из файла тестового хранилища.
    const reopened = await PersonalLearningService.load({ filePath });
    reopened.registerProgram({ edition: program.version, program });
    const reopenedLesson = await reopened.openLesson(context(), { positionId: "6.2" });
    attemptsSummary.reentry = {
      ok: reopenedLesson.ok,
      positionCredited: reopenedLesson.ok ? reopenedLesson.progress.positionCredited : false,
      draftRevision: reopenedLesson.ok
        ? reopenedLesson.draft?.revision ?? ("revision" in draftSaved ? draftSaved.revision : null)
        : null,
      nextAction: reopenedLesson.ok ? reopenedLesson.nextAction : "",
    };
    if (attemptsSummary.negative.state !== "wrong_answer" || attemptsSummary.negative.criterionVerdicts.C1 !== "pass" || attemptsSummary.negative.criterionVerdicts.C2 !== "fail") {
      issues.push("Отрицательный ответ не дал ожидаемых раздельных вердиктов C1=pass, C2=failed");
    }
    if (!attemptsSummary.replaySameKey.replayed) issues.push("Повтор той же отправки не вернул прежний результат");
    if (allAttempts.length !== 3) issues.push(`Ожидалось 3 попытки (ошибка, исправление, повторный успех без дубля), получено ${allAttempts.length}`);
    if (attemptsSummary.creditedAttempts !== 1 || !attemptsSummary.correction.credited) issues.push("Зачёт должен быть ровно один");
    if (!attemptsSummary.reentry?.positionCredited) issues.push("Повторный вход не восстановил зачёт");
  } else {
    if (filePath) await rm(path.dirname(filePath), { recursive: true, force: true });
  }

  // Возврат DS-09.7: сценарий с сохранённым шагом и историей попыток.
  let ds097: any = { ok: false };
  if (decision.outcome === "selected" && attemptsSummary) {
    const state = await service.getScopedState(context());
    const storedAttempts = Object.values(state?.positions?.["6.2"]?.attempts ?? {});
    const evidence = storedAttempts.map((attempt) => ({
      attemptId: attempt.attemptId,
      taskId: attempt.taskId,
      taskVersion: attempt.taskVersion,
      objectiveId,
      objectiveVersion: 1,
      contextId: program.spec.contextId,
      baseContextId: program.spec.contextId,
      variantKind: "practice" as const,
      attemptNumber: attempt.attemptNumber,
      status: (
        attempt.formStatus === "passed"
          ? "passed"
          : attempt.formStatus === "failed"
            ? "failed"
            : attempt.formStatus === "invalid_response"
              ? "invalid_response"
              : "draft"
      ) as "passed" | "failed" | "invalid_response" | "draft",
      supportLevel: (
        attempt.helpStatus === "assisted"
          ? "assisted"
          : attempt.helpStatus === "with_hint"
            ? "with_hint"
            : "independent"
      ) as "assisted" | "with_hint" | "independent",
      hintsUsed: attempt.hintsUsed,
      errorCodes: attempt.formStatus === "failed" ? ["fix_mismatch"] : [],
      occurredAt: attempt.createdAt,
    }));
    const scenarioInput: EngagementScenarioInput = {
      schemaVersion: "ds09.7-scenario-input/1",
      synthetic: false,
      computedAt: FIXED_NOW,
      learnerRef: "SYN-UXUI-LEARNER-622",
      professionId: "it.uxui",
      targetGrade: { gradeId: "designer", level: 2 },
      timezone: "UTC",
      selectionInput,
      goalActions: [],
      savedStep: {
        taskId,
        taskVersion: 1,
        objectiveId,
        objectiveVersion: 1,
        contextId: program.spec.contextId,
        variantKind: "practice",
        stepId: "6.2-step-2",
        stepIndex: 2,
        totalSteps: 4,
        savedAt: "2026-12-29T11:45:00.000Z",
      },
      attempts: evidence,
      achievementLedger: [],
      archived: { objectiveIds: [], tasks: [] },
      currentGrade: null,
      selfAssessment: null,
    };
    const scenario = evaluateReturnScenarioSafe(scenarioInput);
    if (!scenario.ok) {
      ds097 = { ok: false, issues: scenario.issues };
      issues.push(`DS-09.7 отклонил сценарий: ${scenario.issues.join("; ")}`);
    } else {
      const result = scenario.result;
      ds097 = {
        ok: true,
        selectedNextTaskId: result.returnPlan.nextTask?.taskId ?? null,
        returnMode: result.returnPlan.mode,
        savedStepPreserved: result.returnPlan.savedStepPreserved,
        progressPreserved: result.returnPlan.progressPreserved,
        attemptCounts: result.attemptClassification.counts,
      };
    }
  }

  // Блокировка источника не исчезает после отрицательного сценария: проверяем инвариант.
  const { filterAllowedSources } = await import("../learning-automation/sources.ts");
  const allowedSource = input.allowedSources[0]!;
  const missingRights = filterAllowedSources({
    sources: [{ ...allowedSource, rights: { ...allowedSource.rights, state: "missing" } }],
    competencyId: "ux-user-flows",
    authority: authority as any,
  });
  const conflictingAuthority = {
    ...authority,
    review: {
      ...authority.review,
      pairs: new Map(authority.review.pairs),
    },
  };
  conflictingAuthority.review.pairs.set(`ux-user-flows|${SYNTH_SOURCE_ID}`, {
    ...authority.review.pairs.get(`ux-user-flows|${SYNTH_SOURCE_ID}`)!,
    decisions: ["accepted", "excluded"],
    conflict: true,
  });
  const conflictBlocked = filterAllowedSources({
    sources: [allowedSource],
    competencyId: "ux-user-flows",
    authority: conflictingAuthority as any,
  });
  const sourceBlocking = {
    confirmedBlockedOnMissingRights: missingRights.accepted.length === 0 && missingRights.blockingReasons.includes("RIGHTS_MISSING"),
    confirmedBlockedOnConflict: conflictBlocked.accepted.length === 0 && conflictBlocked.blockingReasons.includes("SRC_CONFLICT"),
  };
  if (!sourceBlocking.confirmedBlockedOnMissingRights || !sourceBlocking.confirmedBlockedOnConflict) {
    issues.push("Блокировка источника не сохраняется при отсутствии прав или конфликте");
  }
  if (options.filePath === undefined) {
    await rm(path.dirname(filePath), { recursive: true, force: true });
  }

  return {
    ok: issues.length === 0,
    issues,
    engine: engineSummary,
    objectiveStatusAfterReview,
    ds095,
    selection,
    attempts: attemptsSummary,
    ds097,
    sourceBlocking,
    externalCalls: 0,
  };
}
