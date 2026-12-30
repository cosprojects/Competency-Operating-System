/**
 * DS-10.1 · F5. Серверное хранение личной области и продолжение обучения.
 * Общая программа хранится отдельно от личных данных. Личная область —
 * человек, профессия, целевой грейд (или его отсутствие), редакция программы.
 * Идентичность, область, помощь, режим и номер попытки устанавливает сервер.
 */
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import path from "node:path";
import { evaluateAttempt } from "../learning-components/attempts.ts";
import type { LearningTaskDefinition } from "../learning-components/types.ts";
import { validateLearningResponse } from "../learning-components/validation.ts";
import type { BuiltProgram, BuiltVariant } from "./program.ts";
import {
  classifyClarificationQuestion,
  evaluateOpenSolutionWithAi,
  handleOpenDispute,
  OBSERVE_AI_REVIEW_POLICY,
  type AiReviewPolicy,
  type EvidenceResolver,
  type OpenCriterionEvidence,
} from "./open-review.ts";
import type { ServiceResultState } from "./types.ts";

export const PERSONAL_STORE_SCHEMA_VERSION = "ds10-functional-personal/1";

export interface ServerContext {
  /** Определяется сервером после аутентификации; поля запроса не принимаются. */
  authenticatedLearnerRef: string;
  professionId: string;
  gradeId?: string | null;
  programEdition: string;
  /** Полномочия устанавливаются сервером, а не входным запросом. */
  authority?: {
    role: "learner" | "evaluator" | "publisher" | "operator" | "system";
    actorId: string;
    permissions?: string[];
  };
  /** Серверный флаг изолированного синтетического теста; не приходит от клиента. */
  isolatedTestMode?: boolean;
  now?: () => Date;
}

export interface PersonalScope {
  learnerRef: string;
  professionId: string;
  gradeId: string | null;
  programEdition: string;
  key: string;
}

export interface DraftRecord {
  revision: number;
  text: string;
  variantId: string;
  variantVersion: number;
  updatedAt: string;
}

export interface HelpRecord {
  level: number;
  revealing: boolean;
  requiresIndependentReplacement: boolean;
  openedAt: string;
}

export interface AttemptRevisionRecord {
  revision: number;
  kind: "supplement" | "correction" | "dispute";
  text: string;
  createdAt: string;
  resultState: ServiceResultState | "awaiting";
  credited: boolean;
  criteria: OpenCriterionEvidence[];
  reason: string;
}

export interface PersonalAttemptRecord {
  attemptId: string;
  scopeKey: string;
  positionId: string;
  variantId: string;
  variantVersion: number;
  taskId: string;
  taskVersion: number;
  submissionKey: string;
  responseFingerprint: string;
  response: unknown;
  attemptNumber: number;
  hintsUsed: number;
  helpLevel: number;
  mode: string;
  formStatus: string;
  helpStatus: string;
  creditStatus: string;
  state: ServiceResultState | "awaiting";
  credited: boolean;
  evaluation: unknown;
  createdAt: string;
  updatedAt: string;
  revisions: AttemptRevisionRecord[];
  disputeCount: number;
  lateResultApplied: boolean;
  lateResultAuthority?: string | null;
  lateResultReason?: string | null;
}

export interface PositionState {
  currentVariantId: string | null;
  currentVariantVersion: number | null;
  draft: DraftRecord | null;
  help: HelpRecord | null;
  submissionIndex: Record<
    string,
    { fingerprint: string; attemptId: string; variantId?: string; taskId?: string; positionId?: string }
  >;
  attempts: Record<string, PersonalAttemptRecord>;
  credited: boolean;
  creditedAttemptId: string | null;
  creditedVariantId: string | null;
  paused: boolean;
  pauseReason: string | null;
  helpedVariantIds: string[];
  helpVariantId: string | null;
  replacementPending: boolean;
  replacementExhausted: boolean;
  lastAction: string | null;
}

export interface LearnerScopeState {
  learnerRef: string;
  professionId: string;
  gradeId: string | null;
  programEdition: string;
  positions: Record<string, PositionState>;
  analyticsConsent: boolean;
  analyticsEvents: Array<Record<string, unknown>>;
  goalPaused: boolean;
  goalPauseReason: string | null;
}

export interface PersonalStoreState {
  schemaVersion: typeof PERSONAL_STORE_SCHEMA_VERSION;
  scopes: Record<string, LearnerScopeState>;
}

function stableHash(value: string): string {
  let hash = 2166136261;
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(16).padStart(8, "0");
}

function nowIso(context: ServerContext): string {
  return (context.now ?? (() => new Date()))().toISOString();
}

export function scopeKeyOf(params: {
  learnerRef: string;
  professionId: string;
  gradeId?: string | null;
  programEdition: string;
}): string {
  return [
    params.learnerRef,
    params.professionId,
    params.gradeId ?? "no-grade",
    params.programEdition,
  ].join("|");
}

export function resolveServerScope(context: ServerContext): PersonalScope {
  if (!context.authenticatedLearnerRef) throw new Error("Не установлена личность сервера");
  if (!context.professionId) throw new Error("Не установлена профессия области");
  if (!context.programEdition) throw new Error("Не установлена редакция программы");
  const gradeId = context.gradeId ?? null;
  return {
    learnerRef: context.authenticatedLearnerRef,
    professionId: context.professionId,
    gradeId,
    programEdition: context.programEdition,
    key: scopeKeyOf({
      learnerRef: context.authenticatedLearnerRef,
      professionId: context.professionId,
      gradeId,
      programEdition: context.programEdition,
    }),
  };
}

function authorityOf(context: ServerContext): NonNullable<ServerContext["authority"]> {
  return (
    context.authority ?? {
      role: "learner",
      actorId: context.authenticatedLearnerRef,
      permissions: [],
    }
  );
}

function requireRole(
  context: ServerContext,
  allowed: Array<NonNullable<ServerContext["authority"]>["role"]>,
): { ok: true } | { ok: false; error: "FORBIDDEN"; reason: string } {
  const authority = authorityOf(context);
  if (allowed.includes(authority.role)) return { ok: true };
  return {
    ok: false,
    error: "FORBIDDEN",
    reason: `Роль ${authority.role} не имеет права на операцию; требуется: ${allowed.join(", ")}`,
  };
}

function initialView(variant: BuiltVariant) {
  const task = variant.task;
  return {
    taskId: task.taskId,
    taskVersion: task.taskVersion,
    variantId: variant.id,
    variantVersion: variant.version,
    format: task.format,
    componentId: task.componentId,
    componentVersion: task.componentVersion,
    registryVersion: task.registryVersion,
    paramsVersion: task.params.paramsVersion,
    responseVersion: task.responseVersion,
    context: task.context,
    conditionPublic: task.conditionPublic,
    materials: task.materials,
    criteria: task.criteria,
    params: task.params,
    safety: task.safety,
    accessibility: task.accessibility,
    // Доступный ученику минимум: hints/feedback/answerKey не входят в начальную выдачу.
  };
}

export class PersonalLearningService {
  private state: PersonalStoreState;
  private readonly filePath: string | null;
  private readonly programs = new Map<string, BuiltProgram>();
  private writeQueue: Promise<void> = Promise.resolve();
  private operationQueue: Promise<unknown> = Promise.resolve();

  private constructor(state: PersonalStoreState, filePath: string | null) {
    this.state = state;
    this.filePath = filePath;
  }

  static fromSnapshot(state: PersonalStoreState): PersonalLearningService {
    if (state.schemaVersion !== PERSONAL_STORE_SCHEMA_VERSION || !state.scopes) throw new Error("PERSONAL_SCHEMA_MISMATCH");
    return new PersonalLearningService(structuredClone(state), null);
  }

  static async load(params: { filePath?: string | null } = {}): Promise<PersonalLearningService> {
    let state: PersonalStoreState = { schemaVersion: PERSONAL_STORE_SCHEMA_VERSION, scopes: {} };
    if (params.filePath) {
      try {
        const raw = await readFile(params.filePath, "utf8");
        const parsed = JSON.parse(raw) as PersonalStoreState;
        if (parsed && parsed.schemaVersion === PERSONAL_STORE_SCHEMA_VERSION && parsed.scopes) state = parsed;
        else throw new Error("Несовместимый формат хранилища");
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
      }
    }
    return new PersonalLearningService(state, params.filePath ?? null);
  }

  registerProgram(params: { edition: string; program: BuiltProgram }): void {
    this.programs.set(params.edition, params.program);
  }

  private programFor(scope: PersonalScope): BuiltProgram {
    const program = this.programs.get(scope.programEdition);
    if (!program) throw new Error(`Редакция программы ${scope.programEdition} не найдена`);
    return program;
  }

  private ensureScope(scope: PersonalScope): LearnerScopeState {
    let record = this.state.scopes[scope.key];
    if (!record) {
      record = {
        learnerRef: scope.learnerRef,
        professionId: scope.professionId,
        gradeId: scope.gradeId,
        programEdition: scope.programEdition,
        positions: {},
        analyticsConsent: false,
        analyticsEvents: [],
        goalPaused: false,
        goalPauseReason: null,
      };
      this.state.scopes[scope.key] = record;
    }
    return record;
  }

  private ensurePosition(record: LearnerScopeState, positionId: string): PositionState {
    let position = record.positions[positionId];
    if (!position) {
      position = {
        currentVariantId: null,
        currentVariantVersion: null,
        draft: null,
        help: null,
        submissionIndex: {},
        attempts: {},
        credited: false,
        creditedAttemptId: null,
        creditedVariantId: null,
        paused: false,
        pauseReason: null,
        helpedVariantIds: [],
        helpVariantId: null,
        replacementPending: false,
        replacementExhausted: false,
        lastAction: null,
      };
      record.positions[positionId] = position;
    }
    if (!Array.isArray(position.helpedVariantIds)) position.helpedVariantIds = [];
    position.helpVariantId = position.helpVariantId ?? null;
    position.replacementPending = Boolean(position.replacementPending);
    position.replacementExhausted = Boolean(position.replacementExhausted);
    return position;
  }

  private runSerialized<T>(operation: () => Promise<T>): Promise<T> {
    const run = this.operationQueue.then(operation, operation);
    this.operationQueue = run.then(() => undefined, () => undefined);
    return run as Promise<T>;
  }

  /** Вариант выбирает только сервер: текущий серверный или основной. */
  private serverVariantFor(positionDef: BuiltProgram["positions"][number], position: PositionState): BuiltVariant {
    if (position.currentVariantId) {
      const current = positionDef.variants.find((item) => item.id === position.currentVariantId);
      if (current) return current;
    }
    return positionDef.variants[0]!;
  }

  private nextReplacementVariant(positionDef: BuiltProgram["positions"][number], position: PositionState): BuiltVariant | null {
    const candidates = positionDef.variants.filter(
      (item) => !position.helpedVariantIds.includes(item.id) && item.id !== position.creditedVariantId,
    );
    return candidates[0] ?? null;
  }

  private responseFingerprintFor(params: {
    positionId: string;
    variant: BuiltVariant;
    responsePayload: unknown;
  }): string {
    return stableHash(
      JSON.stringify({
        positionId: params.positionId,
        variantId: params.variant.id,
        variantVersion: params.variant.version,
        taskId: params.variant.task.taskId,
        taskVersion: params.variant.task.taskVersion,
        response: params.responsePayload,
      }),
    );
  }

  private findSubmissionKey(
    record: LearnerScopeState,
    submissionKey: string,
  ): { positionId: string; position: PositionState; index: PositionState["submissionIndex"][string] } | null {
    for (const [positionId, position] of Object.entries(record.positions)) {
      const index = position.submissionIndex[submissionKey];
      if (index) return { positionId, position, index };
    }
    return null;
  }

  private async persist(): Promise<void> {
    if (!this.filePath) return;
    const dir = path.dirname(this.filePath);
    await mkdir(dir, { recursive: true });
    const temp = `${this.filePath}.tmp-${process.pid}-${Math.random().toString(36).slice(2, 8)}`;
    await writeFile(temp, JSON.stringify(this.state, null, 2), "utf8");
    await rename(temp, this.filePath);
  }

  private persistOrdered(): Promise<void> {
    const next = this.writeQueue.then(() => this.persist(), () => this.persist());
    this.writeQueue = next.then(() => undefined, () => undefined);
    return next;
  }

  private variantFor(program: BuiltProgram, positionId: string, variantId?: string | null): BuiltVariant {
    const position = program.positions.find((item) => item.id === positionId);
    if (!position) throw new Error(`Позиция ${positionId} отсутствует в программе`);
    if (variantId) {
      const found = position.variants.find((item) => item.id === variantId);
      if (!found) throw new Error(`Вариант ${variantId} отсутствует в позиции ${positionId}`);
      return found;
    }
    return position.variants[0]!;
  }

  /** Чтение занятия: открытые данные, теория/материалы, подтверждённый прогресс, следующее действие. */
  async openLesson(context: ServerContext, params: { positionId: string; variantId?: string | null }) {
    return this.runSerialized(() => this.openLessonUnsafe(context, params));
  }

  private async openLessonUnsafe(context: ServerContext, params: { positionId: string; variantId?: string | null }) {
    const roleCheck = requireRole(context, ["learner", "system"]);
    if (!roleCheck.ok) return roleCheck;
    const scope = resolveServerScope(context);
    const program = this.programFor(scope);
    const record = this.ensureScope(scope);
    const positionDef = program.positions.find((item) => item.id === params.positionId);
    if (!positionDef) {
      return {
        ok: false as const,
        state: "no_available_task" as const,
        reason: "Позиция отсутствует в активной редакции программы",
        scope,
      };
    }
    const position = this.ensurePosition(record, params.positionId);
    // Сохраняем попытку с помощью. При следующем входе нужна самостоятельная задача.
    const last = Object.values(position.attempts).sort((a,b) => b.attemptNumber - a.attemptNumber)[0];
    if (!position.credited && last?.state === "correct_with_help" && last.variantId === position.currentVariantId) {
      if (!position.helpedVariantIds.includes(last.variantId)) position.helpedVariantIds.push(last.variantId);
      const replacement = this.nextReplacementVariant(positionDef, position);
      if (!replacement) {
        position.replacementExhausted = true;
        await this.persistOrdered();
        return { ok: false as const, error: "NO_AVAILABLE_TASK" as const, state: "no_available_task" as const,
          reason: "Для самостоятельной попытки нужен новый вариант" };
      }
      position.currentVariantId = replacement.id;
      position.currentVariantVersion = replacement.version;
      position.help = null;
      position.helpVariantId = null;
      position.draft = null;
      position.replacementPending = false;
    }
    const variant = this.serverVariantFor(positionDef, position);
    if (params.variantId !== undefined && params.variantId !== null && params.variantId !== variant.id) {
      return {
        ok: false as const,
        error: "VARIANT_SELECTION_FORBIDDEN" as const,
        message: "Клиент не выбирает вариант: вариант назначает сервер",
        serverVariantId: variant.id,
      };
    }
    position.currentVariantId = variant.id;
    position.currentVariantVersion = variant.version;
    position.lastAction = "open_lesson";
    await this.persistOrdered();
    const lesson = program.plan.lessons.find((item) => item.positions.some((position) => position.id === params.positionId));
    const creditedPositions = Object.entries(record.positions)
      .filter(([, value]) => value.credited)
      .map(([key]) => key)
      .sort();
    const nextPosition = program.positions.find((item) => !record.positions[item.id]?.credited)?.id ?? null;
    return {
      ok: true as const,
      scope,
      positionId: params.positionId,
      variant: initialView(variant),
      theory: lesson?.theory ?? null,
      materials: lesson?.resources ?? null,
      progress: {
        creditedPositions,
        positionCredited: position.credited,
        completedPositions: creditedPositions.length,
        totalPositions: program.positions.length,
        nextPosition,
        gradeAwarded: false as const,
      },
      draft: position.draft,
      help: position.help,
      replacementVariantId:
        position.replacementPending || position.help?.requiresIndependentReplacement
          ? this.nextReplacementVariant(positionDef, position)?.id ?? null
          : null,
      paused: position.paused || record.goalPaused,
      nextAction: creditedPositions.includes(params.positionId)
        ? nextPosition
          ? `Перейти к позиции ${nextPosition}.`
          : "Обязательные позиции программы пройдены; грейд не начисляется."
        : position.draft
          ? "Продолжить с сохранённого черновика."
          : "Ответить на текущий вариант или сохранить черновик.",
    };
  }

  /** Сохранение черновика: оптимистическая ревизия и конфликт одновременной правки. */
  async saveDraft(
    context: ServerContext,
    params: {
      positionId: string;
      variantId: string;
      variantVersion: number;
      draftText: string;
      expectedRevision: number | null;
      submissionKey?: string;
    },
  ) {
    return this.runSerialized(() => this.saveDraftUnsafe(context, params));
  }

  private async saveDraftUnsafe(
    context: ServerContext,
    params: {
      positionId: string;
      variantId: string;
      variantVersion: number;
      draftText: string;
      expectedRevision: number | null;
      submissionKey?: string;
    },
  ) {
    const roleCheck = requireRole(context, ["learner", "system"]);
    if (!roleCheck.ok) return roleCheck;
    const scope = resolveServerScope(context);
    const program = this.programFor(scope);
    const record = this.ensureScope(scope);
    const positionDef = program.positions.find((item) => item.id === params.positionId);
    if (!positionDef) return { ok: false as const, error: "NO_AVAILABLE_TASK" as const, state: "no_available_task" as const };
    const position = this.ensurePosition(record, params.positionId);
    const variant = this.serverVariantFor(positionDef, position);
    if (params.variantId !== variant.id && params.variantId !== undefined && params.variantId !== null) {
      return {
        ok: false as const,
        error: "VARIANT_SELECTION_FORBIDDEN" as const,
        message: "Черновик относится к варианту, назначенному не сервером",
        serverVariantId: variant.id,
      };
    }
    if (variant.version !== params.variantVersion) {
      return {
        ok: false as const,
        error: "VARIANT_VERSION_CONFLICT" as const,
        message: "Черновик относится к другой версии варианта",
        currentVersion: variant.version,
      };
    }
    if (position.draft) {
      const expected = params.expectedRevision === undefined
        ? position.draft.revision
        : params.expectedRevision === null
          ? 0
          : params.expectedRevision;
      if (expected !== position.draft.revision) {
        return {
          ok: false as const,
          error: "DRAFT_CONFLICT" as const,
          message: "Черновик уже изменён в другой вкладке",
          current: position.draft,
        };
      }
    } else if (params.expectedRevision !== null && params.expectedRevision !== 0 && params.expectedRevision !== undefined) {
      return {
        ok: false as const,
        error: "DRAFT_CONFLICT" as const,
        message: "Ожидаемая ревизия не совпадает с пустым черновиком",
        current: null,
      };
    }
    const revision = (position.draft?.revision ?? 0) + 1;
    const draft: DraftRecord = {
      revision,
      text: params.draftText,
      variantId: variant.id,
      variantVersion: variant.version,
      updatedAt: nowIso(context),
    };
    position.draft = draft;
    position.currentVariantId = variant.id;
    position.currentVariantVersion = variant.version;
    position.lastAction = "save_draft";
    await this.persistOrdered();
    return { ok: true as const, draft, revision };
  }

  /** Открытие помощи отдельной операцией; помощь не меняет попытку до отправки. */
  async openHelp(
    context: ServerContext,
    params: { positionId: string; level: number; variantId?: string | null },
  ) {
    return this.runSerialized(() => this.openHelpUnsafe(context, params));
  }

  private async openHelpUnsafe(
    context: ServerContext,
    params: { positionId: string; level: number; variantId?: string | null },
  ) {
    const roleCheck = requireRole(context, ["learner", "system"]);
    if (!roleCheck.ok) return roleCheck;
    const scope = resolveServerScope(context);
    const program = this.programFor(scope);
    if (!Number.isInteger(params.level) || params.level < 1 || params.level > 4) {
      return { ok: false as const, error: "INVALID_HELP_LEVEL" as const };
    }
    const record = this.ensureScope(scope);
    const position = this.ensurePosition(record, params.positionId);
    const positionDef = program.positions.find((item) => item.id === params.positionId);
    if (!positionDef) return { ok: false as const, error: "NO_AVAILABLE_TASK" as const, state: "no_available_task" as const };
    const variant = this.serverVariantFor(positionDef, position);
    if (params.variantId !== undefined && params.variantId !== null && params.variantId !== variant.id) {
      return {
        ok: false as const,
        error: "VARIANT_SELECTION_FORBIDDEN" as const,
        message: "Помощь открывается только для варианта, назначенного сервером",
        serverVariantId: variant.id,
      };
    }
    position.currentVariantId = variant.id;
    position.currentVariantVersion = variant.version;
    const hint = variant.task.hints[params.level - 1] ?? null;
    const revealing = params.level >= 4;
    const help: HelpRecord = {
      level: Math.max(position.help?.level ?? 0, params.level),
      revealing: Boolean(position.help?.revealing) || revealing,
      requiresIndependentReplacement: Boolean(position.help?.revealing) || revealing,
      openedAt: nowIso(context),
    };
    position.help = help;
    position.helpVariantId = variant.id;
    if (revealing) {
      position.replacementPending = true;
      if (!position.helpedVariantIds.includes(variant.id)) position.helpedVariantIds.push(variant.id);
      const replacement = this.nextReplacementVariant(positionDef, position);
      if (replacement) {
        position.currentVariantId = replacement.id;
        position.currentVariantVersion = replacement.version;
      } else {
        position.replacementExhausted = true;
        position.replacementPending = false;
      }
    }
    position.lastAction = `open_help:${params.level}`;
    await this.persistOrdered();
    return {
      ok: true as const,
      level: params.level,
      hint,
      help,
      variantId: variant.id,
      variantVersion: variant.version,
      replacementVariantId: revealing ? this.nextReplacementVariant(positionDef, position)?.id ?? null : null,
      nextVariantId: revealing ? this.nextReplacementVariant(positionDef, position)?.id ?? null : variant.id,
    };
  }

  /** Отправка типизированного ответа: ключ повтора и вся идентичность устанавливаются сервером. */
  async submit(
    context: ServerContext,
    params: {
      positionId: string;
      submissionKey: string;
      payload: Record<string, unknown>;
      revision?: number | null;
    },
  ) {
    return this.runSerialized(() => this.submitUnsafe(context, params));
  }

  private async submitUnsafe(
    context: ServerContext,
    params: {
      positionId: string;
      submissionKey: string;
      payload: Record<string, unknown>;
      revision?: number | null;
    },
  ) {
    const roleCheck = requireRole(context, ["learner", "system"]);
    if (!roleCheck.ok) return roleCheck;
    const scope = resolveServerScope(context);
    const program = this.programFor(scope);
    const record = this.ensureScope(scope);
    if (!params.submissionKey || params.submissionKey.trim().length === 0) {
      return { ok: false as const, error: "SUBMISSION_KEY_REQUIRED" as const };
    }
    const positionDef = program.positions.find((item) => item.id === params.positionId);
    if (!positionDef) return { ok: false as const, error: "NO_AVAILABLE_TASK" as const, state: "no_available_task" as const };
    const position = this.ensurePosition(record, params.positionId);
    const payload = params.payload ?? {};
    const responsePayload = "response" in payload ? payload.response : payload;
    // Коллизия ключа идемпотентности проверяется по всей области, а не только по позиции.
    const existingAnywhere = this.findSubmissionKey(record, params.submissionKey);
    if (existingAnywhere) {
      if (existingAnywhere.positionId !== params.positionId) {
        return {
          ok: false as const,
          error: "IDEMPOTENCY_CONFLICT" as const,
          message: "Ключ отправки уже использован в другой позиции",
          previousAttemptId: existingAnywhere.index.attemptId,
        };
      }
      const payloadVariant =
        positionDef.variants.find(
          (item) =>
            (typeof payload.variantId === "string" && item.id === payload.variantId) ||
            (typeof payload.taskId === "string" && item.task.taskId === payload.taskId),
        ) ??
        positionDef.variants.find((item) => item.id === existingAnywhere.index.variantId);
      if (!payloadVariant) {
        return {
          ok: false as const,
          error: "IDEMPOTENCY_CONFLICT" as const,
          message: "Ключ отправки уже использован; вариант запроса не распознан",
          previousAttemptId: existingAnywhere.index.attemptId,
        };
      }
      const fingerprint = this.responseFingerprintFor({
        positionId: params.positionId,
        variant: payloadVariant,
        responsePayload,
      });
      if (existingAnywhere.index.fingerprint !== fingerprint) {
        return {
          ok: false as const,
          error: "IDEMPOTENCY_CONFLICT" as const,
          message: "Ключ отправки уже использован с другим содержанием или вариантом",
          previousAttemptId: existingAnywhere.index.attemptId,
        };
      }
      const previous = existingAnywhere.position.attempts[existingAnywhere.index.attemptId];
      return {
        ok: true as const,
        replayed: true,
        attempt: previous,
        state: previous?.state ?? "awaiting",
        result: previous?.evaluation ?? null,
        creditStatus: previous?.creditStatus ?? "not_credited",
      };
    }
    const variant = this.serverVariantFor(positionDef, position);
    if (payload.variantId !== undefined && typeof payload.variantId !== "string") {
      return { ok: false as const, error: "UNKNOWN_VARIANT" as const, serverVariantId: variant.id };
    }
    if (payload.taskId !== undefined && typeof payload.taskId !== "string") {
      return { ok: false as const, error: "UNKNOWN_TASK_ID" as const, serverTaskId: variant.task.taskId };
    }
    if (typeof payload.variantId === "string" && payload.variantId !== variant.id) {
      return {
        ok: false as const,
        error: positionDef.variants.some((item) => item.id === payload.variantId)
          ? ("VARIANT_SELECTION_FORBIDDEN" as const)
          : ("UNKNOWN_VARIANT" as const),
        serverVariantId: variant.id,
      };
    }
    if (typeof payload.taskId === "string" && payload.taskId !== variant.task.taskId) {
      return {
        ok: false as const,
        error: positionDef.variants.some((item) => item.task.taskId === payload.taskId)
          ? ("VARIANT_SELECTION_FORBIDDEN" as const)
          : ("UNKNOWN_TASK_ID" as const),
        serverTaskId: variant.task.taskId,
      };
    }
    if (
      (typeof payload.taskVersion === "number" && payload.taskVersion !== variant.task.taskVersion) ||
      (typeof payload.variantVersion === "number" && payload.variantVersion !== variant.version)
    ) {
      return { ok: false as const, error: "VARIANT_VERSION_CONFLICT" as const, serverVariantId: variant.id, serverVersion: variant.version };
    }
    const identityMismatches: string[] = [];
    if (typeof payload.componentId === "string" && payload.componentId !== variant.task.componentId) identityMismatches.push("componentId");
    if (typeof payload.componentVersion === "number" && payload.componentVersion !== variant.task.componentVersion) identityMismatches.push("componentVersion");
    if (typeof payload.paramsVersion === "string" && payload.paramsVersion !== variant.task.params.paramsVersion) identityMismatches.push("paramsVersion");
    if (typeof payload.responseVersion === "string" && payload.responseVersion !== variant.task.responseVersion) identityMismatches.push("responseVersion");
    if (typeof payload.format === "string" && payload.format !== variant.task.format) identityMismatches.push("format");
    if (identityMismatches.length > 0) {
      return {
        ok: false as const,
        error: "TASK_IDENTITY_MISMATCH" as const,
        fields: identityMismatches,
      };
    }
    const responseFingerprint = this.responseFingerprintFor({
      positionId: params.positionId,
      variant,
      responsePayload,
    });
    if (variant.task.format !== "open_solution") {
      const effectiveHelpLevel = position.helpVariantId === variant.id ? position.help?.level ?? 0 : 0;
      const envelope: Record<string, unknown> = {
        taskId: variant.task.taskId,
        taskVersion: variant.task.taskVersion,
        componentId: variant.task.componentId,
        componentVersion: variant.task.componentVersion,
        paramsVersion: variant.task.params.paramsVersion,
        responseVersion: variant.task.responseVersion,
        format: variant.task.format,
        hintsUsed: effectiveHelpLevel,
        response: responsePayload,
      };
      const validation = validateLearningResponse({ task: variant.task, raw: envelope });
      const evaluation = evaluateAttempt({
        task: variant.task,
        rawResponse: envelope,
        attemptNumber: Object.keys(position.attempts).length + 1,
      });
      return this.finalizeAttempt({
        context,
        scope,
        record,
        position,
        positionDef,
        variant,
        envelope,
        evaluation,
        responseFingerprint,
        submissionKey: params.submissionKey,
        validationOk: validation.ok,
      });
    }
    // Открытое решение: форма проверяется автоматически, содержание — по политике.
    const effectiveOpenHelpLevel = position.helpVariantId === variant.id ? position.help?.level ?? 0 : 0;
    const evaluation = evaluateAttempt({
      task: variant.task,
      rawResponse: {
        taskId: variant.task.taskId,
        taskVersion: variant.task.taskVersion,
        componentId: variant.task.componentId,
        componentVersion: variant.task.componentVersion,
        paramsVersion: variant.task.params.paramsVersion,
        responseVersion: variant.task.responseVersion,
        format: variant.task.format,
        hintsUsed: effectiveOpenHelpLevel,
        response: { text: String((responsePayload as any)?.text ?? "") },
      },
      attemptNumber: Object.keys(position.attempts).length + 1,
    });
    const evaluationRecord = this.finalizeAttempt({
      context,
      scope,
      record,
      position,
      positionDef,
      variant,
      envelope: {
        taskId: variant.task.taskId,
        taskVersion: variant.task.taskVersion,
        componentId: variant.task.componentId,
        componentVersion: variant.task.componentVersion,
        paramsVersion: variant.task.params.paramsVersion,
        responseVersion: variant.task.responseVersion,
        format: variant.task.format,
        hintsUsed: effectiveOpenHelpLevel,
        response: responsePayload,
      },
      evaluation,
      responseFingerprint,
      submissionKey: params.submissionKey,
      validationOk: evaluation.status !== "invalid_response",
    });
    return evaluationRecord;
  }

  private async finalizeAttempt(params: {
    context: ServerContext;
    scope: PersonalScope;
    record: LearnerScopeState;
    position: PositionState;
    positionDef: BuiltProgram["positions"][number];
    variant: BuiltVariant;
    envelope: Record<string, unknown>;
    evaluation: ReturnType<typeof evaluateAttempt>;
    responseFingerprint: string;
    submissionKey: string;
    validationOk: boolean;
  }) {
    const { context, scope, record, position, variant, evaluation } = params;
    const helpLevel = position.helpVariantId === variant.id ? position.help?.level ?? 0 : 0;
    const supportLevel = evaluation.supportLevel;
    const formStatus = evaluation.status;
    let state: ServiceResultState | "awaiting";
    let creditStatus: string;
    let credited = false;
    if (formStatus === "invalid_response") {
      state = "invalid_form";
      creditStatus = "invalid_form";
    } else if (formStatus === "failed") {
      state = "wrong_answer";
      creditStatus = "not_credited";
    } else if (formStatus === "passed") {
      if (supportLevel !== "independent" || helpLevel > 0) {
        state = "correct_with_help";
        creditStatus = "not_credited_help";
      } else if (position.credited) {
        state = "independent_success";
        creditStatus = "already_credited";
      } else {
        state = "independent_success";
        creditStatus = "credited";
        credited = true;
      }
    } else {
      state = "awaiting";
      creditStatus = "pending";
    }
    const attemptId = `attempt-${stableHash(
      `${scope.key}|${variant.id}|${params.submissionKey}|${position.attempts ? Object.keys(position.attempts).length + 1 : 1}`,
    )}-${Object.keys(position.attempts).length + 1}`;
    const now = nowIso(context);
    const attempt: PersonalAttemptRecord = {
      attemptId,
      scopeKey: scope.key,
      positionId: params.positionDef.id,
      variantId: variant.id,
      variantVersion: variant.version,
      taskId: variant.task.taskId,
      taskVersion: variant.task.taskVersion,
      submissionKey: params.submissionKey,
      responseFingerprint: params.responseFingerprint,
      response: params.envelope.response,
      attemptNumber: Object.keys(position.attempts).length + 1,
      hintsUsed: helpLevel,
      helpLevel,
      mode: variant.task.format === "open_solution" ? "expert_rubric" : "auto",
      formStatus,
      helpStatus: supportLevel,
      creditStatus,
      state,
      credited,
      evaluation,
      createdAt: now,
      updatedAt: now,
      revisions: [],
      disputeCount: 0,
      lateResultApplied: false,
    };
    position.attempts[attemptId] = attempt;
    position.submissionIndex[params.submissionKey] = {
      fingerprint: params.responseFingerprint,
      attemptId,
      variantId: variant.id,
      taskId: variant.task.taskId,
      positionId: params.positionDef.id,
    };
    if (credited) {
      position.credited = true;
      position.creditedAttemptId = attemptId;
      position.creditedVariantId = variant.id;
    }
    if (position.help?.revealing && position.helpVariantId === variant.id) {
      if (!position.helpedVariantIds.includes(variant.id)) position.helpedVariantIds.push(variant.id);
      const replacement = this.nextReplacementVariant(params.positionDef, position);
      if (replacement) {
        position.currentVariantId = replacement.id;
        position.currentVariantVersion = replacement.version;
        position.replacementPending = true;
      } else {
        position.replacementExhausted = true;
        position.replacementPending = false;
      }
    }
    if (position.draft) {
      // Отправка фиксирует черновик; сам черновик остаётся доступным в истории.
      position.draft = position.draft;
    }
    position.lastAction = "submit";
    if (record.analyticsConsent) {
      record.analyticsEvents.push({
        type: "attempt_submitted",
        attemptId,
        taskId: variant.task.taskId,
        taskVersion: variant.task.taskVersion,
        formStatus,
        creditStatus,
        helpLevel,
        occurredAt: now,
      });
    }
    await this.persistOrdered();
    return {
      ok: true as const,
      replayed: false,
      attempt,
      attemptId,
      state,
      result: evaluation,
      creditStatus,
      formStatus,
      helpStatus: supportLevel,
      credited,
    };
  }

  /** Отдельная операция разбора после фиксации события. */
  async openExplanation(context: ServerContext, params: { positionId: string; attemptId: string }) {
    const roleCheck = requireRole(context, ["learner", "system"]);
    if (!roleCheck.ok) return roleCheck;
    const scope = resolveServerScope(context);
    const record = this.state.scopes[scope.key];
    if (!record) return { ok: false as const, error: "ATTEMPT_NOT_FOUND" as const };
    const position = record.positions[params.positionId];
    const attempt = position?.attempts[params.attemptId];
    if (!position || !attempt) return { ok: false as const, error: "ATTEMPT_NOT_FOUND" as const };
    if (attempt.scopeKey !== scope.key) return { ok: false as const, error: "AREA_FORBIDDEN" as const };
    const program = this.programFor(scope);
    const variant = this.variantFor(program, params.positionId, attempt.variantId);
    const key = variant.task.answerKey as any;
    position.lastAction = "open_explanation";
    await this.persistOrdered();
    return {
      ok: true as const,
      attemptId: attempt.attemptId,
      explanation: variant.task.feedback,
      rationale: key.rationale ?? key.referenceSolution ?? null,
      confidenceBoundaries: key.confidenceBoundaries ?? null,
      criteria: variant.task.criteria.map((criterion) => ({
        code: criterion.code,
        statement: criterion.statement,
      })),
      revealedAfterEvent: true as const,
    };
  }

  async getAttempt(context: ServerContext, attemptId: string) {
    const scope = resolveServerScope(context);
    const record = this.state.scopes[scope.key];
    if (!record) return { ok: false as const, error: "ATTEMPT_NOT_FOUND" as const };
    for (const [positionId, position] of Object.entries(record.positions)) {
      const attempt = position.attempts[attemptId];
      if (attempt) {
        if (attempt.scopeKey !== scope.key) return { ok: false as const, error: "AREA_FORBIDDEN" as const };
        return { ok: true as const, positionId, attempt };
      }
    }
    return { ok: false as const, error: "ATTEMPT_NOT_FOUND" as const };
  }

  async getScopedState(context: ServerContext) {
    const scope = resolveServerScope(context);
    const record = this.state.scopes[scope.key];
    if (!record) return null;
    return JSON.parse(JSON.stringify(record)) as LearnerScopeState;
  }

  /** Уточнение/исправление/спор открытого ответа: новая связанная редакция, исходный текст сохранён. */
  async reviseOpenAttempt(
    context: ServerContext,
    params: {
      attemptId: string;
      kind: "supplement" | "correction" | "dispute";
      text: string;
      evidence: OpenCriterionEvidence[] | EvidenceResolver;
      policy?: AiReviewPolicy;
      reason?: string;
    },
  ) {
    return this.runSerialized(() => this.reviseOpenAttemptUnsafe(context, params));
  }

  private async reviseOpenAttemptUnsafe(
    context: ServerContext,
    params: {
      attemptId: string;
      kind: "supplement" | "correction" | "dispute";
      text: string;
      evidence: OpenCriterionEvidence[] | EvidenceResolver;
      policy?: AiReviewPolicy;
      reason?: string;
    },
  ) {
    const roleCheck = requireRole(context, ["learner", "system"]);
    if (!roleCheck.ok) return roleCheck;
    const scope = resolveServerScope(context);
    const record = this.state.scopes[scope.key];
    if (!record) return { ok: false as const, error: "ATTEMPT_NOT_FOUND" as const };
    let positionId: string | null = null;
    let position: PositionState | null = null;
    let attempt: PersonalAttemptRecord | null = null;
    for (const [key, candidate] of Object.entries(record.positions)) {
      if (candidate.attempts[params.attemptId]) {
        positionId = key;
        position = candidate;
        attempt = candidate.attempts[params.attemptId]!;
      }
    }
    if (!position || !positionId || !attempt) return { ok: false as const, error: "ATTEMPT_NOT_FOUND" as const };
    if (attempt.scopeKey !== scope.key) return { ok: false as const, error: "AREA_FORBIDDEN" as const };
    const program = this.programFor(scope);
    const variant = this.variantFor(program, positionId, attempt.variantId);
    if (variant.task.format !== "open_solution") {
      return { ok: false as const, error: "NOT_OPEN_SOLUTION" as const };
    }
    const originalText =
      attempt.revisions.length > 0
        ? attempt.revisions[attempt.revisions.length - 1]!.text
        : String((attempt.response as any)?.text ?? "");
    if (params.kind === "dispute" && attempt.disputeCount >= 1) {
      return {
        ok: false as const,
        error: "DISPUTE_LIMIT" as const,
        fallback: "equivalent_check_or_open_requirement" as const,
        attemptId: attempt.attemptId,
      };
    }
    const policy = params.policy ?? OBSERVE_AI_REVIEW_POLICY;
    const fullText = params.kind === "supplement" ? `${originalText}\n${params.text}` : params.text;
    const resolver: EvidenceResolver =
      typeof params.evidence === "function"
        ? params.evidence
        : () => params.evidence as OpenCriterionEvidence[];
    const evaluation = evaluateOpenSolutionWithAi(
      {
        attemptId: attempt.attemptId,
        variantVersion: attempt.variantVersion,
        answer: fullText,
        hintsUsed: attempt.hintsUsed,
        ...(params.kind === "supplement"
          ? { clarification: { question: "Уточнение от ученика", supplement: params.text } }
          : {}),
      },
      resolver,
      policy,
    );
    const revisionNumber = attempt.revisions.length + 1;
    const revision: AttemptRevisionRecord = {
      revision: revisionNumber,
      kind: params.kind,
      text: fullText,
      createdAt: nowIso(context),
      resultState: evaluation.state,
      credited: evaluation.credited,
      criteria: evaluation.criterionResults,
      reason: evaluation.reason,
    };
    attempt.revisions.push(revision);
    if (params.kind === "dispute") attempt.disputeCount += 1;
    attempt.updatedAt = nowIso(context);
    if (evaluation.state === "clarification") {
      attempt.state = "clarification";
      attempt.formStatus = "pending_review";
      attempt.creditStatus = "not_credited";
    } else if (evaluation.state === "wrong_answer") {
      attempt.state = "wrong_answer";
      attempt.formStatus = "failed";
      attempt.creditStatus = "not_credited";
    } else if (evaluation.state === "invalid_form") {
      attempt.state = "invalid_form";
      attempt.formStatus = "invalid_response";
      attempt.creditStatus = "invalid_form";
    } else if (evaluation.state === "correct_with_help") {
      attempt.state = "correct_with_help";
      attempt.formStatus = "passed";
      attempt.creditStatus = "not_credited_help";
    } else if (evaluation.state === "awaiting") {
      attempt.state = "awaiting";
      attempt.formStatus = "pending_review";
      attempt.creditStatus = "pending_policy";
    } else if (evaluation.state === "independent_success" && evaluation.credited) {
      if (!position.credited) {
        attempt.state = "independent_success";
        attempt.formStatus = "passed";
        attempt.creditStatus = "credited";
      }
    }
    if (evaluation.credited && !position.credited) {
      position.credited = true;
      position.creditedAttemptId = attempt.attemptId;
      position.creditedVariantId = attempt.variantId;
      attempt.credited = true;
      attempt.creditStatus = "credited";
    }
    await this.persistOrdered();
    return {
      ok: true as const,
      attemptId: attempt.attemptId,
      revisionNumber,
      originalPreserved: true as const,
      fullTextChecked: evaluation.fullTextChecked,
      result: evaluation,
      state: evaluation.state,
      nextAction:
        evaluation.state === "independent_success"
          ? "Действие зачтено; можно перейти дальше."
          : evaluation.state === "clarification"
            ? "Ответить на нейтральный вопрос и перепроверить весь текст."
            : evaluation.state === "wrong_answer"
              ? "Исправить нарушение и отправить новую редакцию."
              : evaluation.state === "technical_failure"
                ? "Сохранить работу и повторить проверку позже."
                : "Продолжить доступным независимым действием.",
    };
  }

  /** Поздний результат не перезаписывает более новую попытку и уже принятый прогресс. */
  async applyLateResult(
    context: ServerContext,
    params: {
      attemptId: string;
      lateStatus?: string;
      lateResult?: {
        verdict: "passed" | "failed" | "invalid_response" | "needs_clarification";
        evaluation?: unknown;
        policyAllowsCredit?: boolean;
        reason?: string;
      };
    },
  ) {
    return this.runSerialized(() => this.applyLateResultUnsafe(context, params));
  }

  private async applyLateResultUnsafe(
    context: ServerContext,
    params: {
      attemptId: string;
      lateStatus?: string;
      lateResult?: {
        verdict: "passed" | "failed" | "invalid_response" | "needs_clarification";
        evaluation?: unknown;
        policyAllowsCredit?: boolean;
        reason?: string;
      };
    },
  ) {
    // Поздний результат применяет только серверный оценщик/система,
    // а не ученик и не клиентский запрос.
    const roleCheck = requireRole(context, ["evaluator", "system"]);
    if (!roleCheck.ok) return roleCheck;
    const authority = authorityOf(context);
    const allowedAssessmentPermissions = ["assessment:write", "assessment:observe", "assessment:synthetic_credit"];
    const explicitPermissions = Array.isArray(authority.permissions) ? authority.permissions : [];
    if (!explicitPermissions.some((permission) => allowedAssessmentPermissions.includes(permission))) {
      return { ok: false as const, error: "FORBIDDEN" as const, reason: "Нужно явное право assessment:write/observe/synthetic_credit" };
    }
    if (!params.lateResult && !params.lateStatus) {
      return { ok: false as const, error: "INVALID_LATE_RESULT" as const };
    }
    const verdict: "passed" | "failed" | "invalid_response" | "needs_clarification" =
      params.lateResult?.verdict ??
      (params.lateStatus === "passed"
        ? "passed"
        : params.lateStatus === "failed"
          ? "failed"
          : params.lateStatus === "invalid_response" || params.lateStatus === "invalid_form"
            ? "invalid_response"
            : params.lateStatus === "clarification" || params.lateStatus === "needs_clarification"
              ? "needs_clarification"
              : "invalid_response");
    const scope = resolveServerScope(context);
    const record = this.state.scopes[scope.key];
    if (!record) return { ok: false as const, error: "ATTEMPT_NOT_FOUND" as const };
    for (const position of Object.values(record.positions)) {
      const attempt = position.attempts[params.attemptId];
      if (!attempt) continue;
      if (attempt.scopeKey !== scope.key) return { ok: false as const, error: "AREA_FORBIDDEN" as const };
      const laterAttemptExists = Object.values(position.attempts).some(
        (item) =>
          item.positionId === attempt.positionId &&
          (item.attemptNumber > attempt.attemptNumber ||
            Date.parse(item.createdAt) > Date.parse(attempt.createdAt)),
      );
      if (laterAttemptExists) {
        return {
          ok: true as const,
          applied: false,
          lateIgnored: true,
          reason: "LATE_RESULT_IGNORED_NEWER_ATTEMPT",
          attemptId: attempt.attemptId,
          creditPreserved: position.credited,
        };
      }
      if (attempt.lateResultApplied || attempt.state !== "awaiting") {
        return {
          ok: true as const,
          applied: false,
          lateIgnored: true,
          reason: "RESULT_ALREADY_FINAL",
          attemptId: attempt.attemptId,
          creditPreserved: position.credited,
        };
      }
      const independent = attempt.helpStatus === "independent" && attempt.hintsUsed === 0;
      // assessment:observe никогда не даёт зачёт даже при policyAllowsCredit.
      // Синтетический зачёт возможен только системной ролью с отдельным правом
      // assessment:synthetic_credit и в явно изолированном тестовом режиме.
      const syntheticCreditAuthorized =
        authority.role === "system" &&
        explicitPermissions.includes("assessment:synthetic_credit") &&
        context.isolatedTestMode === true &&
        params.lateResult?.policyAllowsCredit === true;
      const creditAllowed = syntheticCreditAuthorized;
      if (verdict === "passed") {
        if (!independent) {
          attempt.state = "correct_with_help";
          attempt.creditStatus = "not_credited_help";
          attempt.credited = false;
        } else if (position.credited) {
          attempt.state = "independent_success";
          attempt.creditStatus = "already_credited";
          attempt.credited = false;
      } else if (!creditAllowed) {
          attempt.state = "awaiting";
          attempt.creditStatus = "pending_policy";
          attempt.credited = false;
        } else {
          attempt.state = "independent_success";
          attempt.creditStatus = "credited";
          attempt.credited = true;
          position.credited = true;
          position.creditedAttemptId = attempt.attemptId;
          position.creditedVariantId = attempt.variantId;
        }
        attempt.formStatus = "passed";
      } else if (verdict === "failed") {
        attempt.state = "wrong_answer";
        attempt.formStatus = "failed";
        attempt.creditStatus = "not_credited";
        attempt.credited = false;
      } else if (verdict === "needs_clarification") {
        attempt.state = "clarification";
        attempt.formStatus = "pending_review";
        attempt.creditStatus = "not_credited";
        attempt.credited = false;
      } else {
        attempt.state = "invalid_form";
        attempt.formStatus = "invalid_response";
        attempt.creditStatus = "invalid_form";
        attempt.credited = false;
      }
      attempt.lateResultApplied = true;
      attempt.updatedAt = nowIso(context);
      attempt.lateResultAuthority = `${authority.role}:${authority.actorId}`;
      attempt.lateResultReason = params.lateResult?.reason ?? params.lateStatus ?? null;
      if (params.lateResult?.evaluation !== undefined) attempt.evaluation = params.lateResult.evaluation;
      await this.persistOrdered();
      return {
        ok: true as const,
        applied: true,
        lateIgnored: false,
        attemptId: attempt.attemptId,
        state: attempt.state,
        formStatus: attempt.formStatus,
        creditStatus: attempt.creditStatus,
        credited: attempt.credited,
        authority: attempt.lateResultAuthority,
        creditPreserved: position.credited,
      };
    }
    return { ok: false as const, error: "ATTEMPT_NOT_FOUND" as const };
  }

  /** Пауза цели не стирает прогресс и не блокирует доступ к сохранённой работе. */
  async setGoalPaused(context: ServerContext, params: { paused: boolean; reason: string }) {
    return this.runSerialized(() => this.setGoalPausedUnsafe(context, params));
  }

  private async setGoalPausedUnsafe(context: ServerContext, params: { paused: boolean; reason: string }) {
    const roleCheck = requireRole(context, ["learner", "system"]);
    if (!roleCheck.ok) return roleCheck;
    const scope = resolveServerScope(context);
    const record = this.ensureScope(scope);
    record.goalPaused = params.paused;
    record.goalPauseReason = params.reason;
    await this.persistOrdered();
    return {
      ok: true as const,
      paused: record.goalPaused,
      reason: record.goalPauseReason,
      progressPreserved: true as const,
      creditedPositions: Object.entries(record.positions)
        .filter(([, value]) => value.credited)
        .map(([key]) => key),
    };
  }

  async setAnalyticsConsent(context: ServerContext, consent: boolean) {
    return this.runSerialized(() => this.setAnalyticsConsentUnsafe(context, consent));
  }

  private async setAnalyticsConsentUnsafe(context: ServerContext, consent: boolean) {
    const roleCheck = requireRole(context, ["learner", "system"]);
    if (!roleCheck.ok) return roleCheck;
    const scope = resolveServerScope(context);
    const record = this.ensureScope(scope);
    record.analyticsConsent = consent;
    await this.persistOrdered();
    return { ok: true as const, consent, learningAvailable: true as const };
  }

  /** Аналитика без ответов, ключей и инструкций; отказ не мешает обучению. */
  async recordAnalyticsEvent(context: ServerContext, event: Record<string, unknown>) {
    return this.runSerialized(() => this.recordAnalyticsEventUnsafe(context, event));
  }

  private async recordAnalyticsEventUnsafe(context: ServerContext, event: Record<string, unknown>) {
    const roleCheck = requireRole(context, ["learner", "system"]);
    if (!roleCheck.ok) return roleCheck;
    const scope = resolveServerScope(context);
    const record = this.ensureScope(scope);
    if (!record.analyticsConsent) return { ok: false as const, recorded: false, reason: "ANALYTICS_DISABLED" as const };
    const allowed = ["type", "positionId", "variantId", "taskId", "taskVersion", "state", "creditStatus", "helpLevel", "occurredAt"];
    const sanitized: Record<string, unknown> = {};
    for (const key of allowed) {
      if (key in event) sanitized[key] = event[key];
    }
    if (sanitized.type === undefined) sanitized.type = "event";
    record.analyticsEvents.push(sanitized);
    await this.persistOrdered();
    return { ok: true as const, recorded: true, event: sanitized };
  }

  async getAnalyticsEvents(context: ServerContext) {
    const scope = resolveServerScope(context);
    const record = this.state.scopes[scope.key];
    return record?.analyticsEvents ?? [];
  }

  snapshot(): PersonalStoreState {
    return JSON.parse(JSON.stringify(this.state)) as PersonalStoreState;
  }

  /** Безопасный план миграции/отката тестового хранилища (без действующих БД). */
  static migrationPlan(): {
    storageSchema: string;
    steps: string[];
    rollback: string[];
    databaseBoundary: string;
  } {
    return {
      storageSchema: PERSONAL_STORE_SCHEMA_VERSION,
      steps: [
        "Проверить, что целевая БД отдельная пустая тестовая (имя содержит test/functional) и не является действующей.",
        "Снять резервную копию тестовой схемы/таблиц до применения изменений.",
        "Применить только аддитивные таблицы/колонки для программ, областей и попыток; не менять существующие данные.",
        "Заполнить синтетическими записями и выполнить проверки F5 до переключения.",
      ],
      rollback: [
        "Остановить запись в новую схему и сохранить снимок тестовых таблиц.",
        "Вернуть предыдущую схему из резервной копии в пределах тестовой БД.",
        "Убедиться, что действующие БД и реальные сохранения не затронуты.",
      ],
      databaseBoundary:
        "Проверку PostgreSQL выполнять только в новом временном кластере через scripts/learning/verify-f5.mjs. Результат относится только к этому прогону.",
    };
  }
}

export function taskForSubmission(variant: BuiltVariant): LearningTaskDefinition {
  return variant.task;
}
