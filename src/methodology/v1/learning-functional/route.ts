/**
 * DS-10.1 · Единый публичный безопасный сервис маршрута.
 * Отдаёт только белые публичные DTO: прогресс этапов/занятий/позиций,
 * доступность переходов, возобновление, помощь, черновик, разбор,
 * уточнение и спор. Сырые attempt/evaluation/stored, внутренние
 * идентификаторы и закрытые ключи клиенту не отдаются.
 */
import type { BuiltProgram, BuiltVariant } from "./program.ts";
import type { PersonalLearningService, ServerContext } from "./store.ts";
import { assessOpenTextAgainstRubric } from "./synthetic-solver.ts";
import type { OpenCriterionEvidence } from "./open-review.ts";
import { OBSERVE_AI_REVIEW_POLICY } from "./open-review.ts";

export type RoutePositionStatus =
  | "not_started"
  | "in_progress"
  | "needs_revision"
  | "needs_clarification"
  | "awaiting_review"
  | "credited";

export interface RoutePositionView {
  positionId: string;
  lessonId: string;
  stageId: string;
  title: string;
  format: string;
  status: RoutePositionStatus;
  accessible: boolean;
  credited: boolean;
  awaitingReview: boolean;
  needsClarification: boolean;
  helpLevel: number;
  draftRevision: number | null;
  replacementRequired: boolean;
}

export interface RouteLessonView {
  lessonId: string;
  elementId: string;
  order: number;
  title: string;
  stageId: string;
  status: "not_started" | "in_progress" | "awaiting_review" | "completed";
  positionIds: string[];
  creditedCount: number;
  awaitingCount: number;
  total: number;
}

export interface RouteStageView {
  stageId: string;
  order: number;
  title: string;
  result: string;
  status: "not_started" | "in_progress" | "awaiting_review" | "completed";
  lessonIds: string[];
  creditedPositions: number;
  awaitingPositions: number;
  totalPositions: number;
}

export interface PublicRouteView {
  competencyId: string;
  edition: string;
  professionId: string;
  grade: null;
  gradeAwarded: false;
  mastered: boolean;
  stages: RouteStageView[];
  lessons: RouteLessonView[];
  positions: RoutePositionView[];
  progress: {
    stagesTotal: number;
    stagesCompleted: number;
    lessonsTotal: number;
    lessonsCompleted: number;
    lessonsAwaitingReview: number;
    positionsTotal: number;
    positionsCredited: number;
    positionsAwaitingReview: number;
    positionsNeedingRevision: number;
    positionsNeedingClarification: number;
    currentPositionId: string | null;
    nextAction: string;
    mastered: boolean;
    openAssessorMode: "observe" | "isolated_synthetic_test";
    openCreditAllowed: boolean;
  };
  safety: {
    includesClosedKeys: false;
    rawAttemptExposed: false;
    gradeAssigned: false;
  };
}

export interface PublicVariantDto {
  positionId: string;
  format: string;
  responseContract: {
    componentId: string;
    componentVersion: number;
    paramsVersion: string;
    responseVersion: string;
  };
  conditionPublic: string;
  materials: string[];
  criteria: Array<{ code: string; statement: string }>;
  params: unknown;
  safety: string;
  accessibility: string;
}

export interface PublicHelpDto {
  level: number;
  hint: string | null;
  revealing: boolean;
  requiresIndependentReplacement: boolean;
  replacementAvailable: boolean;
}

export interface PublicDraftDto {
  revision: number;
  text: string;
  updatedAt: string;
}

export interface PublicCheckDto {
  code: string;
  statement: string;
  verdict: "pass" | "fail" | "pending" | "unknown";
  reason: string;
  quote: string | null;
}

export interface PublicExplanationDto {
  title: string;
  text: string;
}

export interface PublicAttemptResultDto {
  ok: true;
  positionId: string;
  state: string;
  credit: { status: string; credited: boolean };
  helpUsed: boolean;
  checks: PublicCheckDto[];
  explanation: PublicExplanationDto;
  openAssessment: {
    mode: "observe" | "isolated_synthetic_test";
    credited: boolean;
    verdict: string;
    checks: PublicCheckDto[];
    explanation: string | null;
  } | null;
  nextAction: string;
  route: PublicRouteView;
  grade: null;
  gradeAwarded: false;
  mastered: boolean;
}

function publicHelpDto(help: { level: number; revealing: boolean; requiresIndependentReplacement: boolean } | null | undefined, replacementAvailable = false): PublicHelpDto | null {
  if (!help) return null;
  return {
    level: help.level,
    hint: null,
    revealing: help.revealing,
    requiresIndependentReplacement: help.requiresIndependentReplacement,
    replacementAvailable,
  };
}

function publicDraftDto(draft: { revision: number; text: string; updatedAt: string } | null | undefined): PublicDraftDto | null {
  if (!draft) return null;
  return { revision: draft.revision, text: draft.text, updatedAt: draft.updatedAt };
}

function publicVariantDto(positionId: string, variant: BuiltVariant): PublicVariantDto {
  return {
    positionId,
    format: variant.format,
    responseContract: {
      componentId: variant.task.componentId,
      componentVersion: variant.task.componentVersion,
      paramsVersion: variant.task.params.paramsVersion,
      responseVersion: variant.task.responseVersion,
    },
    conditionPublic: variant.task.conditionPublic,
    materials: [...variant.task.materials],
    criteria: variant.task.criteria.map((criterion) => ({ code: criterion.code, statement: criterion.statement })),
    params: variant.task.params,
    safety: variant.task.safety,
    accessibility: variant.task.accessibility,
  };
}

function publicTheory(lesson: any): unknown {
  if (!lesson?.theory) return null;
  return {
    status: lesson.theory.status,
    principle: lesson.theory.principle,
    sections: lesson.theory.sections,
    conditionFacts: lesson.theory.conditionFacts,
    boundaries: lesson.theory.boundaries,
    hiddenUntilAttempt: lesson.theory.hiddenUntilAttempt,
    searchTasks: lesson.theory.searchTasks,
  };
}

function publicMaterials(resources: any): unknown {
  if (!resources) return null;
  return {
    allowed: (resources.allowed ?? []).map((item: any) => ({
      id: item.id,
      title: item.title,
      url: item.url,
      purpose: item.purpose,
    })),
    searchTasks: (resources.searchTasks ?? []).map((item: any) => ({
      id: item.id,
      purpose: item.purpose,
      requestedKind: item.requestedKind,
      query: item.query,
    })),
    videoOptional: resources.videoOptional,
    factsFromCondition: resources.factsFromCondition,
  };
}

function checkDtoFromUnknown(value: any): PublicCheckDto[] {
  if (!Array.isArray(value)) return [];
  return value.map((item) => ({
    code: String(item.code ?? ""),
    statement: String(item.statement ?? ""),
    verdict:
      item.verdict === "pass" || item.verdict === "fail" || item.verdict === "pending" || item.verdict === "unknown"
        ? item.verdict
        : item.verdict === "not_auto"
          ? "pending"
          : "unknown",
    reason: String(item.reason ?? ""),
    quote: typeof item.quote === "string" ? item.quote : null,
  }));
}

function checksForVariant(variant: BuiltVariant, evaluation: any): PublicCheckDto[] {
  if (variant.format === "open_solution") {
    const rubric = (variant.task.params as any).rubric as Array<{ code: string; statement: string }>;
    const rawChecks = Array.isArray(evaluation?.checks) ? evaluation.checks : [];
    return rubric.map((item) => {
      const found = rawChecks.find((check: any) => check.code === item.code);
      return {
        code: item.code,
        statement: item.statement,
        verdict: found?.verdict === "pass" ? "pass" : found?.verdict === "fail" ? "fail" : "pending",
        reason: String(found?.reason ?? "Ожидает проверки по рубрике."),
        quote: null,
      };
    });
  }
  return checkDtoFromUnknown(evaluation?.checks).map((item) => ({
    ...item,
    statement: variant.task.criteria.find((criterion) => criterion.code === item.code)?.statement ?? item.statement,
  }));
}

function explanationText(variant: BuiltVariant, evaluation: any, state: string): PublicExplanationDto {
  const title =
    state === "independent_success"
      ? "Ответ зачтён"
      : state === "wrong_answer"
        ? "Ответ не прошёл проверку"
        : state === "clarification"
          ? "Нужно уточнение"
          : state === "correct_with_help"
            ? "Содержание выполнено с помощью"
            : state === "awaiting"
              ? "Ответ ожидает проверки"
              : "Ответ сохранён";
  const base = variant.task.feedback;
  const failed = checksForVariant(variant, evaluation).filter((item) => item.verdict === "fail");
  const details = failed.length > 0 ? ` Не пройдено: ${failed.map((item) => item.code).join(", ")}.` : "";
  return { title, text: `${base}${details}` };
}

function sanitizeResultForPublic(
  variant: BuiltVariant,
  state: string,
  creditStatus: string,
  credited: boolean,
  evaluation: any,
  openAssessment: PublicAttemptResultDto["openAssessment"],
): Omit<PublicAttemptResultDto, "route" | "nextAction" | "grade" | "gradeAwarded" | "mastered"> {
  const criterionChecks = openAssessment && openAssessment.checks.length > 0 ? openAssessment.checks : checksForVariant(variant, evaluation);
  return {
    ok: true,
    positionId: variant.positionId,
    state,
    credit: { status: creditStatus, credited },
    helpUsed: evaluation?.supportLevel === "assisted" || evaluation?.supportLevel === "with_hint" || Boolean(evaluation?.hintsUsed),
    checks: criterionChecks,
    explanation: explanationText(variant, evaluation, state),
    openAssessment,
  };
}

export class PublicLearningRouteService {
  private readonly service: PersonalLearningService;
  private readonly program: BuiltProgram;
  private readonly isolatedSyntheticTestMode: boolean;

  constructor(params: {
    service: PersonalLearningService;
    program: BuiltProgram;
    /** Серверный параметр изолированного тестового зачёта; не приходит из запроса. */
    isolatedSyntheticTestMode?: boolean;
  }) {
    this.service = params.service;
    this.program = params.program;
    this.isolatedSyntheticTestMode = params.isolatedSyntheticTestMode === true;
    params.service.registerProgram({ edition: params.program.version, program: params.program });
  }

  private variantByPosition(positionId: string, variantId?: string | null): BuiltVariant {
    const position = this.program.positions.find((item) => item.id === positionId);
    if (!position) throw new Error(`Позиция ${positionId} отсутствует`);
    return position.variants.find((item) => item.id === variantId) ?? position.variants[0]!;
  }

  private lessonForPosition(positionId: string) {
    return this.program.plan.lessons.find((lesson) => lesson.positions.some((position) => position.id === positionId)) ?? null;
  }

  private latestAttemptForPosition(position: any): any | null {
    const attempts = Object.values(position?.attempts ?? {}) as any[];
    if (attempts.length === 0) return null;
    return [...attempts].sort((left, right) => {
      const numberDiff = (right.attemptNumber ?? 0) - (left.attemptNumber ?? 0);
      if (numberDiff !== 0) return numberDiff;
      const timeDiff = Date.parse(right.createdAt ?? 0) - Date.parse(left.createdAt ?? 0);
      if (timeDiff !== 0) return timeDiff;
      return String(right.attemptId ?? "").localeCompare(String(left.attemptId ?? ""));
    })[0];
  }

  private async buildRoute(context: ServerContext): Promise<PublicRouteView> {
    const state = await this.service.getScopedState(context);
    const positionState = state?.positions ?? {};
    const rawPositions = this.program.plan.positions.map((position) => {
      const lesson = this.lessonForPosition(position.id);
      const saved = positionState[position.id];
      const latest = this.latestAttemptForPosition(saved);
      const credited = Boolean(saved?.credited);
      let status: RoutePositionStatus = "not_started";
      if (credited) status = "credited";
      else if (latest) {
        if (latest.state === "awaiting") status = "awaiting_review";
        else if (latest.state === "clarification") status = "needs_clarification";
        else if (
          latest.state === "wrong_answer" ||
          latest.state === "invalid_form" ||
          latest.state === "correct_with_help"
        ) {
          status = "needs_revision";
        } else if (latest.state === "independent_success") {
          status = "awaiting_review";
        } else {
          status = "in_progress";
        }
      } else if (saved?.draft || saved?.help) status = "in_progress";
      return {
        positionId: position.id,
        lessonId: lesson?.id ?? "unknown",
        stageId: position.stage,
        title: position.title,
        format: position.formats,
        status,
        credited,
        awaitingReview: status === "awaiting_review",
        needsClarification: status === "needs_clarification",
        helpLevel: saved?.helpVariantId && saved?.help ? saved.help.level : 0,
        draftRevision: saved?.draft?.revision ?? null,
        replacementRequired: Boolean(saved?.help?.requiresIndependentReplacement),
      };
    });
    // Переход открывает только зачтённая или принятая в наблюдении попытка.
    // Уточнение и новая ошибка не открывают следующий шаг; старое ожидание
    // не скрывает более позднюю релевантную попытку.
    const positions = rawPositions.map((item, index) => {
      const previous = index > 0 ? rawPositions[index - 1]! : null;
      const previousUnlockedNext =
        previous === null ||
        previous.status === "credited" ||
        previous.status === "awaiting_review";
      const resumable =
        item.status === "in_progress" ||
        item.status === "needs_revision" ||
        item.status === "needs_clarification" ||
        item.status === "awaiting_review" ||
        item.status === "credited";
      return { ...item, accessible: previousUnlockedNext || resumable };
    });
    const lessons = this.program.plan.lessons.map((lesson) => {
      const lessonPositions = positions.filter((item) => item.lessonId === lesson.id);
      const creditedCount = lessonPositions.filter((item) => item.credited).length;
      const awaitingCount = lessonPositions.filter((item) => item.awaitingReview).length;
      const started = lessonPositions.some((item) => item.status !== "not_started");
      let status: RouteLessonView["status"] = "not_started";
      if (lessonPositions.length > 0 && creditedCount === lessonPositions.length) status = "completed";
      else if (lessonPositions.length > 0 && creditedCount === 0 && awaitingCount === lessonPositions.length) status = "awaiting_review";
      else if (creditedCount > 0 && creditedCount + awaitingCount === lessonPositions.length) status = "awaiting_review";
      else if (started) status = "in_progress";
      return {
        lessonId: lesson.id,
        elementId: lesson.elementId,
        order: lesson.order,
        title: lesson.title,
        stageId: lesson.stage,
        status,
        positionIds: lessonPositions.map((item) => item.positionId),
        creditedCount,
        awaitingCount,
        total: lessonPositions.length,
      };
    });
    const stages = this.program.plan.stages.map((stage) => {
      const stageLessons = lessons.filter((lesson) => lesson.stageId === stage.id);
      const stagePositions = positions.filter((item) => item.stageId === stage.id);
      const creditedPositions = stagePositions.filter((item) => item.credited).length;
      const awaitingPositions = stagePositions.filter((item) => item.awaitingReview).length;
      let status: RouteStageView["status"] = "not_started";
      if (stagePositions.length > 0 && creditedPositions === stagePositions.length) status = "completed";
      else if (stagePositions.length > 0 && creditedPositions + awaitingPositions === stagePositions.length && creditedPositions < stagePositions.length) {
        status = "awaiting_review";
      } else if (stagePositions.some((item) => item.status !== "not_started")) status = "in_progress";
      return {
        stageId: stage.id,
        order: stage.order,
        title: stage.title,
        result: stage.result,
        status,
        lessonIds: stageLessons.map((lesson) => lesson.lessonId),
        creditedPositions,
        awaitingPositions,
        totalPositions: stagePositions.length,
      };
    });
    const current =
      positions.find((item) => item.accessible && item.status !== "credited" && item.status !== "awaiting_review") ??
      positions.find((item) => item.accessible && item.status !== "credited") ??
      null;
    const creditedPositions = positions.filter((item) => item.credited).length;
    const awaitingPositions = positions.filter((item) => item.awaitingReview).length;
    const needingRevision = positions.filter((item) => item.status === "needs_revision").length;
    const needingClarification = positions.filter((item) => item.status === "needs_clarification").length;
    const lessonsCompleted = lessons.filter((lesson) => lesson.status === "completed").length;
    const lessonsAwaiting = lessons.filter((lesson) => lesson.status === "awaiting_review").length;
    const mastered = positions.length > 0 && creditedPositions === positions.length;
    const nextAction = current
      ? current.status === "needs_revision"
        ? `Исправить ответ в позиции ${current.positionId}; закрытые ключи не выдаются.`
        : current.status === "needs_clarification"
          ? `Ответить на уточнение в позиции ${current.positionId}; следующий шаг закрыт до снятия неопределённости.`
          : `Продолжить позицию ${current.positionId}.`
      : awaitingPositions > 0
        ? "Открытые ответы ожидают проверки в режиме наблюдения; грейд не начисляется."
        : creditedPositions === positions.length
          ? "Все обязательные позиции зачтены; грейд не начисляется."
          : "Доступных действий нет.";
    return {
      competencyId: this.program.competencyId,
      edition: this.program.version,
      professionId: this.program.spec.professionId,
      grade: null,
      gradeAwarded: false,
      mastered,
      stages,
      lessons,
      positions,
      progress: {
        stagesTotal: stages.length,
        stagesCompleted: stages.filter((stage) => stage.status === "completed").length,
        lessonsTotal: lessons.length,
        lessonsCompleted,
        lessonsAwaitingReview: lessonsAwaiting,
        positionsTotal: positions.length,
        positionsCredited: creditedPositions,
        positionsAwaitingReview: awaitingPositions,
        positionsNeedingRevision: needingRevision,
        positionsNeedingClarification: needingClarification,
        currentPositionId: current?.positionId ?? null,
        nextAction,
        mastered,
        openAssessorMode: this.isolatedSyntheticTestMode ? "isolated_synthetic_test" : "observe",
        openCreditAllowed: this.isolatedSyntheticTestMode,
      },
      safety: {
        includesClosedKeys: false,
        rawAttemptExposed: false,
        gradeAssigned: false,
      },
    };
  }

  private assertNoInternalLeak(value: unknown): void {
    const text = JSON.stringify(value);
    for (const marker of [
      "answerKey",
      "referenceSolution",
      "correctOptionIds",
      "correctOrder",
      "correctFixId",
      "correctErrorItemIds",
      "acceptedOptionIds",
      "rationale",
      "expertInstructions",
      "confidenceBoundaries",
      "attemptId",
      "scopeKey",
      "responseFingerprint",
      "submissionKey",
    ]) {
      if (text.includes(marker)) {
        throw new Error(`PUBLIC_DTO_LEAK:${marker}`);
      }
    }
  }

  private safeLessonView(positionId: string, variant: BuiltVariant): {
    positionId: string;
    variant: PublicVariantDto;
    theory: unknown;
    materials: unknown;
  } {
    const lesson = this.lessonForPosition(positionId);
    return {
      positionId,
      variant: publicVariantDto(positionId, variant),
      theory: publicTheory(lesson),
      materials: publicMaterials(lesson?.resources),
    };
  }

  async getRoute(context: ServerContext): Promise<{ ok: true; route: PublicRouteView } | { ok: false; error: string }> {
    if (context.authority && !["learner", "system"].includes(context.authority.role)) {
      return { ok: false, error: "FORBIDDEN" };
    }
    try {
      const route = await this.buildRoute(context);
      this.assertNoInternalLeak(route);
      return { ok: true, route };
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error.message : "ROUTE_UNAVAILABLE" };
    }
  }

  async resume(context: ServerContext): Promise<
    | {
        ok: true;
        route: PublicRouteView;
        current: (ReturnType<PublicLearningRouteService["safeLessonView"]> & { nextAction: string }) | null;
        draft: PublicDraftDto | null;
        help: PublicHelpDto | null;
        grade: null;
        gradeAwarded: false;
        mastered: boolean;
      }
    | { ok: false; error: string }
  > {
    const built = await this.getRoute(context);
    if (!built.ok) return built;
    const currentId = built.route.progress.currentPositionId;
    if (!currentId) {
      return {
        ok: true,
        route: built.route,
        current: null,
        draft: null,
        help: null,
        grade: null,
        gradeAwarded: false,
        mastered: built.route.mastered,
      };
    }
    const opened = await this.service.openLesson(context, { positionId: currentId });
    if (!opened.ok) {
      return { ok: false, error: "error" in opened && typeof opened.error === "string" ? opened.error : "ROUTE_UNAVAILABLE" };
    }
    const variant = this.variantByPosition(currentId, opened.variant.variantId);
    const safe = {
      ...this.safeLessonView(currentId, variant),
      nextAction: opened.nextAction,
    };
    const draft = publicDraftDto(opened.draft);
    const help = publicHelpDto(opened.help, Boolean(opened.help?.requiresIndependentReplacement));
    const payload = {
      ok: true as const,
      route: built.route,
      current: safe,
      draft,
      help,
      grade: null as null,
      gradeAwarded: false as const,
      mastered: built.route.mastered,
    };
    return payload;
  }

  async openPosition(context: ServerContext, positionId: string): Promise<
    | {
        ok: true;
        positionId: string;
        lessonView: ReturnType<PublicLearningRouteService["safeLessonView"]> & {
          draft: PublicDraftDto | null;
          help: PublicHelpDto | null;
          nextAction: string;
        };
        route: PublicRouteView;
        grade: null;
        gradeAwarded: false;
        mastered: boolean;
      }
    | { ok: false; error: string; reason?: string }
  > {
    const built = await this.getRoute(context);
    if (!built.ok) return built;
    const view = built.route.positions.find((item) => item.positionId === positionId);
    if (!view) return { ok: false, error: "UNKNOWN_POSITION" };
    if (!view.accessible) {
      return { ok: false, error: "POSITION_LOCKED", reason: "Сначала завершите предыдущую позицию маршрута" };
    }
    const opened = await this.service.openLesson(context, { positionId });
    if (!opened.ok) {
      return { ok: false, error: "error" in opened && typeof opened.error === "string" ? opened.error : "NO_AVAILABLE_TASK" };
    }
    const variant = this.variantByPosition(positionId, opened.variant.variantId);
    const updated = await this.buildRoute(context);
    const result = {
      ok: true as const,
      positionId,
      lessonView: {
        ...this.safeLessonView(positionId, variant),
        draft: publicDraftDto(opened.draft),
        help: publicHelpDto(opened.help, Boolean(opened.help?.requiresIndependentReplacement)),
        nextAction: opened.nextAction,
      },
      route: updated,
      grade: null as null,
      gradeAwarded: false as const,
      mastered: updated.mastered,
    };
    this.assertNoInternalLeak(result);
    return result;
  }

  async saveDraft(
    context: ServerContext,
    params: { positionId: string; draftText: string; expectedRevision: number | null },
  ): Promise<
    | { ok: true; positionId: string; draft: PublicDraftDto; route: PublicRouteView }
    | { ok: false; error: string; current?: PublicDraftDto | null; reason?: string }
  > {
    const built = await this.getRoute(context);
    if (!built.ok) return built;
    const view = built.route.positions.find((item) => item.positionId === params.positionId);
    if (!view) return { ok: false, error: "UNKNOWN_POSITION" };
    if (!view.accessible) return { ok: false, error: "POSITION_LOCKED", reason: "Позиция закрыта до завершения предыдущего шага" };
    const opened = await this.service.openLesson(context, { positionId: params.positionId });
    if (!opened.ok) return { ok: false, error: "NO_AVAILABLE_TASK" };
    const variant = this.variantByPosition(params.positionId, opened.variant.variantId);
    const saved = await this.service.saveDraft(context, {
      positionId: params.positionId,
      variantId: variant.id,
      variantVersion: variant.version,
      draftText: params.draftText,
      expectedRevision: params.expectedRevision,
    });
    if (!saved.ok) {
      const result: any = { ok: false, error: saved.error };
      if ("current" in saved) result.current = publicDraftDto(saved.current);
      if ("message" in saved && saved.message) result.reason = saved.message;
      return result;
    }
    const updated = await this.buildRoute(context);
    const result = { ok: true as const, positionId: params.positionId, draft: publicDraftDto(saved.draft)!, route: updated };
    this.assertNoInternalLeak(result);
    return result;
  }

  async openHelp(
    context: ServerContext,
    params: { positionId: string; level: number },
  ): Promise<
    | { ok: true; positionId: string; level: number; help: PublicHelpDto; nextAction: string; route: PublicRouteView }
    | { ok: false; error: string; reason?: string }
  > {
    const built = await this.getRoute(context);
    if (!built.ok) return built;
    const view = built.route.positions.find((item) => item.positionId === params.positionId);
    if (!view) return { ok: false, error: "UNKNOWN_POSITION" };
    if (!view.accessible) return { ok: false, error: "POSITION_LOCKED", reason: "Помощь недоступна для закрытой позиции" };
    const opened = await this.service.openLesson(context, { positionId: params.positionId });
    if (!opened.ok) return { ok: false, error: "NO_AVAILABLE_TASK" };
    const variant = this.variantByPosition(params.positionId, opened.variant.variantId);
    const helpResult = await this.service.openHelp(context, { positionId: params.positionId, level: params.level });
    if (!helpResult.ok) {
      return {
        ok: false,
        error: "error" in helpResult && typeof helpResult.error === "string" ? helpResult.error : "HELP_FAILED",
      };
    }
    const replacementAvailable = Boolean(helpResult.replacementVariantId);
    const helpDto: PublicHelpDto = {
      level: helpResult.level,
      hint: helpResult.hint,
      revealing: helpResult.help.revealing,
      requiresIndependentReplacement: helpResult.help.requiresIndependentReplacement,
      replacementAvailable,
    };
    const updated = await this.buildRoute(context);
    const result = {
      ok: true as const,
      positionId: params.positionId,
      level: helpResult.level,
      help: helpDto,
      nextAction: updated.progress.nextAction,
      route: updated,
    };
    // variant используется только для проверки серверного выбора; идентификатор не отдаётся.
    void variant;
    this.assertNoInternalLeak(result);
    return result;
  }

  async submitPosition(
    context: ServerContext,
    params: { positionId: string; submissionKey: string; response?: unknown; payload?: Record<string, unknown> },
  ): Promise<PublicAttemptResultDto | { ok: false; error: string; reason?: string }> {
    const built = await this.getRoute(context);
    if (!built.ok) return built;
    const view = built.route.positions.find((item) => item.positionId === params.positionId);
    if (!view) return { ok: false, error: "UNKNOWN_POSITION" };
    if (!view.accessible) return { ok: false, error: "POSITION_LOCKED", reason: "Сначала завершите предыдущую позицию маршрута" };
    const opened = await this.service.openLesson(context, { positionId: params.positionId });
    if (!opened.ok) return { ok: false, error: "NO_AVAILABLE_TASK" };
    const variant = this.variantByPosition(params.positionId, opened.variant.variantId);
    const responsePayload =
      params.response !== undefined
        ? params.response
        : params.payload && typeof params.payload === "object" && "response" in params.payload
          ? (params.payload as Record<string, unknown>).response
          : params.payload;
    const serverEnvelope = {
      variantId: variant.id,
      taskId: variant.task.taskId,
      taskVersion: variant.task.taskVersion,
      componentId: variant.task.componentId,
      componentVersion: variant.task.componentVersion,
      paramsVersion: variant.task.params.paramsVersion,
      responseVersion: variant.task.responseVersion,
      format: variant.task.format,
      response: responsePayload,
    };
    const submitted = await this.service.submit(context, {
      positionId: params.positionId,
      submissionKey: params.submissionKey,
      payload: serverEnvelope,
    });
    if (!submitted.ok) return submitted;
    let attempt: any = submitted.attempt;
    if (!attempt) return { ok: false, error: "ATTEMPT_NOT_CREATED" };
    let finalState: string = attempt.state;
    let finalCreditStatus: string = attempt.creditStatus;
    let finalCredited = Boolean(attempt.credited);
    let publicOpenAssessment: PublicAttemptResultDto["openAssessment"] = null;
    if (variant.format === "open_solution") {
      const mode = this.isolatedSyntheticTestMode ? "isolated_synthetic_test" : "observe";
      if (!submitted.replayed && !attempt.lateResultApplied && attempt.state === "awaiting") {
        const text = String((attempt.response as any)?.text ?? "");
        const assessment = assessOpenTextAgainstRubric(variant.task, text);
        const passedCriteria = assessment.criteria.filter((item) => item.verdict === "pass").length;
        const verdict: "passed" | "failed" | "invalid_response" | "needs_clarification" = !assessment.formOk
          ? "invalid_response"
          : assessment.allPassed
            ? "passed"
            : passedCriteria > 0
              ? "needs_clarification"
              : "failed";
        const assessorContext: ServerContext = {
          ...context,
          authority: this.isolatedSyntheticTestMode
            ? { role: "system", actorId: "isolated-synthetic-assessor", permissions: ["assessment:synthetic_credit"] }
            : { role: "system", actorId: "isolated-synthetic-assessor", permissions: ["assessment:observe"] },
          isolatedTestMode: this.isolatedSyntheticTestMode,
        };
        const applied = await this.service.applyLateResult(assessorContext, {
          attemptId: attempt.attemptId,
          lateResult: {
            verdict,
            policyAllowsCredit: this.isolatedSyntheticTestMode,
            reason: this.isolatedSyntheticTestMode
              ? "Изолированный синтетический зачёт в тестовом режиме"
              : "Изолированный синтетический оценщик: режим наблюдения без зачёта",
            evaluation: {
              assessorVersion: "ds10-isolated-synthetic-assessor/1",
              mode,
              verdict,
              checks: assessment.criteria,
            },
          },
        });
        const appliedState = applied.ok && "state" in applied && typeof applied.state === "string" ? applied.state : attempt.state;
        const appliedCreditStatus =
          applied.ok && "creditStatus" in applied && typeof applied.creditStatus === "string" ? applied.creditStatus : attempt.creditStatus;
        const appliedCredited = applied.ok && "credited" in applied ? Boolean(applied.credited) : false;
        finalState = appliedState;
        finalCreditStatus = appliedCreditStatus;
        finalCredited = appliedCredited;
        attempt = (await this.service.getAttempt(context, attempt.attemptId));
        attempt = attempt.ok ? attempt.attempt : attempt;
        publicOpenAssessment = {
          mode,
          credited: finalCredited,
          verdict,
          checks: assessment.criteria.map((item) => ({
            code: item.code,
            statement: variant.task.format === "open_solution"
              ? (variant.task.params as any).rubric.find((rubric: any) => rubric.code === item.code)?.statement ?? item.code
              : item.code,
            verdict: item.verdict === "pass" ? "pass" : "fail",
            reason: item.reason,
            quote: item.quote ?? null,
          })),
          explanation: verdict === "passed" ? "Критерии рубрики подтверждены текстом." : "Есть критерии рубрики без подтверждения.",
        };
      } else {
        const evaluation = attempt.evaluation ?? null;
        const checks = checkDtoFromUnknown(evaluation?.checks);
        publicOpenAssessment = {
          mode,
          credited: finalCredited,
          verdict: evaluation?.verdict ?? attempt.formStatus ?? "unknown",
          checks: checks.length > 0 ? checks : checksForVariant(variant, evaluation),
          explanation: evaluation?.mode === "observe" ? "Наблюдение без зачёта." : null,
        };
      }
    }
    const evaluationForDto = attempt?.evaluation ?? null;
    const publicResult = sanitizeResultForPublic(
      variant,
      finalState,
      finalCreditStatus,
      finalCredited,
      evaluationForDto,
      publicOpenAssessment,
    );
    const updated = await this.buildRoute(context);
    const result: PublicAttemptResultDto = {
      ...publicResult,
      nextAction: updated.progress.nextAction,
      route: updated,
      grade: null,
      gradeAwarded: false,
      mastered: updated.mastered,
    };
    this.assertNoInternalLeak(result);
    return result;
  }

  async openExplanation(
    context: ServerContext,
    params: { positionId: string },
  ): Promise<
    | {
        ok: true;
        positionId: string;
        explanation: PublicExplanationDto;
        criteria: Array<{ code: string; statement: string }>;
        checks: PublicCheckDto[];
        revealedAfterEvent: true;
        route: PublicRouteView;
      }
    | { ok: false; error: string; reason?: string }
  > {
    const built = await this.getRoute(context);
    if (!built.ok) return built;
    const view = built.route.positions.find((item) => item.positionId === params.positionId);
    if (!view) return { ok: false, error: "UNKNOWN_POSITION" };
    if (!view.accessible) return { ok: false, error: "POSITION_LOCKED", reason: "Разбор недоступен для закрытой позиции" };
    const state = await this.service.getScopedState(context);
    const latest = this.latestAttemptForPosition(state?.positions?.[params.positionId]);
    if (!latest) return { ok: false, error: "NO_ATTEMPT", reason: "Сначала отправьте ответ" };
    const opened = await this.service.openExplanation(context, {
      positionId: params.positionId,
      attemptId: latest.attemptId,
    });
    if (!opened.ok) return { ok: false, error: "error" in opened && typeof opened.error === "string" ? opened.error : "NO_ATTEMPT" };
    const variant = this.variantByPosition(params.positionId, latest.variantId);
    const result = {
      ok: true as const,
      positionId: params.positionId,
      explanation: { title: explanationText(variant, latest.evaluation, latest.state).title, text: opened.explanation },
      criteria: opened.criteria,
      checks: checksForVariant(variant, latest.evaluation),
      revealedAfterEvent: true as const,
      route: built.route,
    };
    this.assertNoInternalLeak(result);
    return result;
  }

  private openAssessorEvidenceResolver(variant: BuiltVariant) {
    return ({ fullText }: { fullText: string }): OpenCriterionEvidence[] => {
      const assessment = assessOpenTextAgainstRubric(variant.task, fullText);
      const codes = ["product_saved", "existing_request", "confirmed_absent", "unknown_status"] as const;
      const byRubric = new Map(assessment.criteria.map((item) => [item.code, item]));
      const rubric = variant.task.format === "open_solution" ? (variant.task.params as any).rubric : [];
      return codes.map((code, index) => {
        const rubricCode = rubric[index]?.code;
        const found = rubricCode ? byRubric.get(rubricCode) : assessment.criteria[index];
        const passed = found?.verdict === "pass";
        const quote = passed && typeof found?.quote === "string" && found.quote.trim().length > 0 ? found.quote : null;
        return {
          code,
          state: passed && quote ? "confirmed" : "violation",
          quote,
          reason: found?.reason ?? "Нет подтверждения критерия в тексте.",
        };
      });
    };
  }

  private async reviseOpenPosition(
    context: ServerContext,
    params: { positionId: string; kind: "supplement" | "correction" | "dispute"; text: string },
  ): Promise<
    | {
        ok: true;
        positionId: string;
        state: string;
        credit: { status: string; credited: boolean };
        checks: PublicCheckDto[];
        explanation: PublicExplanationDto;
        nextAction: string;
        route: PublicRouteView;
        grade: null;
        gradeAwarded: false;
      }
    | { ok: false; error: string; reason?: string; fallback?: string }
  > {
    const built = await this.getRoute(context);
    if (!built.ok) return built;
    const view = built.route.positions.find((item) => item.positionId === params.positionId);
    if (!view) return { ok: false, error: "UNKNOWN_POSITION" };
    if (!view.accessible) return { ok: false, error: "POSITION_LOCKED", reason: "Операция недоступна для закрытой позиции" };
    const state = await this.service.getScopedState(context);
    const latest = this.latestAttemptForPosition(state?.positions?.[params.positionId]);
    if (!latest) return { ok: false, error: "NO_ATTEMPT", reason: "Нет попытки для уточнения/испора" };
    const variant = this.variantByPosition(params.positionId, latest.variantId);
    if (variant.format !== "open_solution") return { ok: false, error: "NOT_OPEN_SOLUTION" };
    const text =
      params.kind === "supplement"
        ? params.text
        : params.text.trim().length > 0
          ? params.text
          : String((latest.response as any)?.text ?? "");
    const revised = await this.service.reviseOpenAttempt(context, {
      attemptId: latest.attemptId,
      kind: params.kind,
      text,
      evidence: this.openAssessorEvidenceResolver(variant),
      policy: OBSERVE_AI_REVIEW_POLICY,
    });
    if (!revised.ok) {
      const result: any = { ok: false, error: revised.error };
      if ("fallback" in revised && revised.fallback) result.fallback = revised.fallback;
      return result;
    }
    const updated = await this.buildRoute(context);
    const checks = revised.result.criterionResults.map((item) => ({
      code: item.code,
      statement: item.code,
      verdict: item.state === "confirmed" ? ("pass" as const) : ("fail" as const),
      reason: item.reason,
      quote: item.quote ?? null,
    }));
    const result = {
      ok: true as const,
      positionId: params.positionId,
      state: revised.state,
      credit: { status: revised.result.credited ? "credited" : "not_credited", credited: false },
      checks,
      explanation: { title: params.kind === "dispute" ? "Перепроверка" : "Уточнение", text: revised.result.reason },
      nextAction: updated.progress.nextAction,
      route: updated,
      grade: null as null,
      gradeAwarded: false as const,
    };
    this.assertNoInternalLeak(result);
    return result;
  }

  async clarifyPosition(
    context: ServerContext,
    params: { positionId: string; supplement: string },
  ) {
    return this.reviseOpenPosition(context, { positionId: params.positionId, kind: "supplement", text: params.supplement });
  }

  async disputePosition(
    context: ServerContext,
    params: { positionId: string; text?: string },
  ) {
    return this.reviseOpenPosition(context, { positionId: params.positionId, kind: "dispute", text: params.text ?? "" });
  }
}

export function assertRouteViewHasNoClosedKeys(view: unknown): { ok: boolean; issues: string[] } {
  return assertPublicDtoWhitelist(view);
}

/** Проверка, что публичный DTO не содержит сырых attempt/evaluation/stored и закрытых данных. */
export function assertPublicDtoWhitelist(view: unknown): { ok: boolean; issues: string[] } {
  const text = JSON.stringify(view);
  const issues: string[] = [];
  for (const marker of [
    "\"answerKey\"",
    "\"referenceSolution\"",
    "\"correctOptionIds\"",
    "\"correctOrder\"",
    "\"correctFixId\"",
    "\"correctErrorItemIds\"",
    "\"acceptedOptionIds\"",
    "\"rationale\"",
    "\"expertInstructions\"",
    "\"confidenceBoundaries\"",
    "\"attemptId\"",
    "\"scopeKey\"",
    "\"responseFingerprint\"",
    "\"submissionKey\"",
    "\"stored\"",
    "\"evaluation\"",
    "\"attempt\":",
    "\"variantId\"",
    "\"taskId\"",
    "\"studentResponse\"",
  ]) {
    if (text.includes(marker)) issues.push(`Публичный DTO содержит запрещённый маркер ${marker}`);
  }
  return { ok: issues.length === 0, issues };
}
