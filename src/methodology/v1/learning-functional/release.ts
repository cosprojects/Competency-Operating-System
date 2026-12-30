/**
 * DS-10.1 · F6. Сборка версии программы, наблюдение за зависимостями и откат.
 * Допуск содержания, способа оценки и среды разделены. Состав переключается атомарно.
 */
import type { BuiltProgram, BuiltVariant } from "./program.ts";

export type ReleaseEnvironment = "simulated_test_catalog" | "public_catalog";

export interface ReleaseAuthority {
  role: "publisher" | "operator" | "methodologist" | "assessor" | "learner" | "system";
  actorId: string;
  permissions: string[];
}

function authorityAllows(params: {
  authority?: ReleaseAuthority;
  actor: string;
  permission: "release:build" | "release:activate" | "release:rollback" | "release:revoke";
}): { ok: boolean; issues: string[] } {
  // Явные полномочия обязательны: никакого fallback по имени/строке actor.
  if (!params.authority) {
    return { ok: false, issues: ["Явные серверные полномочия обязательны"] };
  }
  const authority = params.authority;
  if (authority.role === "learner") {
    return { ok: false, issues: ["Роль learner не может выполнять действия выпуска даже с правом"] };
  }
  if (!authority.actorId || authority.actorId !== params.actor) {
    return { ok: false, issues: ["actorId полномочий не совпадает с актором действия"] };
  }
  const allowedRoles: Record<typeof params.permission, ReleaseAuthority["role"][]> = {
    "release:build": ["operator", "publisher", "methodologist", "system"],
    "release:activate": ["publisher", "system"],
    "release:rollback": ["publisher", "system"],
    "release:revoke": ["publisher", "operator", "system"],
  };
  if (!allowedRoles[params.permission].includes(authority.role)) {
    return {
      ok: false,
      issues: [`Роль ${authority.role} не может выполнить действие ${params.permission}`],
    };
  }
  if (!Array.isArray(authority.permissions) || !authority.permissions.includes(params.permission)) {
    return {
      ok: false,
      issues: [`Нет явного права ${params.permission} у роли ${authority.role}`],
    };
  }
  return { ok: true, issues: [] };
}

export interface ApprovalRecord {
  id: string;
  targetType: "variant" | "lesson" | "program" | "source";
  targetId: string;
  targetVersion: number;
  kind: "content" | "assessment" | "environment";
  approved: boolean;
  approvedBy: string;
  approvedAt: string;
  region?: string;
  assessorVersion?: string;
  note?: string;
}

export interface ReleaseApprovalInput {
  approvals: ApprovalRecord[];
  environment: ReleaseEnvironment;
  actor: string;
  reason: string;
  predecessorReleaseId?: string | null;
  now?: string;
}

export interface ReadinessDiagnostic {
  positionsTotal: number;
  positionsReady: string[];
  positionsNotReady: Array<{ positionId: string; reasons: string[] }>;
  lessonsTotal: number;
  lessonsOwnComplete: string[];
  lessonsOwnIncomplete: Array<{ lessonId: string; reasons: string[] }>;
  pathReachableLessons: string[];
  pathBlockedLessons: Array<{ lessonId: string; blockedBy: string[] }>;
  contentApproved: boolean;
  assessmentApproved: boolean;
  environmentApproved: boolean;
  fullReleaseAllowed: boolean;
  blockers: Array<{ code: string; targetId: string; message: string }>;
}

export interface ReleaseManifest {
  releaseId: string;
  manifestDigest: string;
  programEdition: string;
  competencyId: string;
  professionId: string;
  language: string;
  environment: ReleaseEnvironment;
  createdAt: string;
  createdBy: string;
  reason: string;
  predecessorReleaseId: string | null;
  snapshot: {
    positions: Array<{
      positionId: string;
      elementId: string;
      primaryVariantId: string;
      reserveVariantId: string;
      primaryVersion: number;
      reserveVersion: number;
      primaryHash: string;
      reserveHash: string;
      taskIds: string[];
    }>;
    lessonIds: string[];
    theoryVersions: string[];
    assessmentPolicyVersion: string;
  };
  diagnostic: ReadinessDiagnostic;
  approvalsUsed: ApprovalRecord[];
  publicReadModel: {
    competencyId: string;
    professionId: string;
    language: string;
    lessons: Array<{
      lessonId: string;
      elementId: string;
      title: string;
      positionIds: string[];
      theory: unknown;
    }>;
    positions: Array<{
      positionId: string;
      variants: Array<{
        variantId: string;
        version: number;
        format: string;
        conditionPublic: string;
        materials: string[];
        criteria: Array<{ code: string; statement: string }>;
        params: unknown;
      }>;
    }>;
  };
  /** Ключи и служебные проверки не выдаются ученику, только на стороне сервера. */
  serverOnly: {
    answerKeys: Record<string, unknown>;
  };
}

export interface ReleaseRegistryState {
  version: 1;
  activeByKey: Record<string, string | null>;
  releases: ReleaseManifest[];
  revoked: Array<{ targetType: string; targetId: string; targetVersion: number; kind?: string; revokedAt: string; reason: string }>;
  journal: Array<{
    action: "build" | "activate" | "rollback" | "revoke" | "blocked";
    releaseId: string | null;
    environment: string;
    actor: string;
    reason: string;
    at: string;
    meta?: Record<string, unknown>;
  }>;
  appliedEvents: Record<string, unknown>;
  builtManifests: Record<
    string,
    {
      digest: string;
      competencyId: string;
      professionId: string;
      programEdition: string;
      environment: ReleaseEnvironment;
    }
  >;
}

function releaseKey(competencyId: string, environment: string): string {
  return `${competencyId}:${environment}`;
}

function hashShort(value: string): string {
  let hash = 2166136261;
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(16).padStart(8, "0");
}

function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map((item) => canonicalJson(item)).join(",")}]`;
  if (value && typeof value === "object") {
    const entries = Object.entries(value as Record<string, unknown>)
      .filter(([, child]) => child !== undefined)
      .sort(([left], [right]) => left.localeCompare(right))
      .map(([key, child]) => `${JSON.stringify(key)}:${canonicalJson(child)}`);
    return `{${entries.join(",")}}`;
  }
  return JSON.stringify(value ?? null);
}

function manifestDigestOf(manifest: ReleaseManifest): string {
  const copy = { ...manifest } as Record<string, unknown>;
  delete copy.manifestDigest;
  let hash = 2166136261;
  const text = canonicalJson(copy);
  for (let index = 0; index < text.length; index += 1) {
    hash ^= text.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(16).padStart(8, "0");
}

function lessonCompletionDependencies(): Array<{ lessonIndex: number; dependsOnPosition: string; reason: string }> {
  return [
    { lessonIndex: 7, dependsOnPosition: "6.3", reason: "7.2–7.3 переносят состояние и действие из № 6" },
  ];
}

export function analyzeReadiness(params: {
  program: BuiltProgram;
  approvals: ApprovalRecord[];
  environment: ReleaseEnvironment;
  revoked?: ReleaseRegistryState["revoked"];
}): ReadinessDiagnostic {
  const { program, approvals, environment } = params;
  const revoked = params.revoked ?? [];
  const blockers: ReadinessDiagnostic["blockers"] = [];
  const isRevoked = (targetType: string, targetId: string, targetVersion: number, kind?: string) =>
    revoked.some(
      (item) =>
        item.targetType === targetType &&
        item.targetId === targetId &&
        item.targetVersion === targetVersion &&
        (!kind || item.kind === kind),
    );
  const approvedFor = (
    targetType: ApprovalRecord["targetType"],
    targetId: string,
    targetVersion: number,
    kind: ApprovalRecord["kind"],
  ): boolean => {
    if (isRevoked(targetType, targetId, targetVersion, kind)) return false;
    return approvals.some(
      (item) =>
        item.targetType === targetType &&
        item.targetId === targetId &&
        item.targetVersion === targetVersion &&
        item.kind === kind &&
        item.approved,
    );
  };

  const positionsReady: string[] = [];
  const positionsNotReady: ReadinessDiagnostic["positionsNotReady"] = [];
  for (const position of program.positions) {
    const reasons: string[] = [];
    for (const variant of position.variants) {
      const contentKeyType = "variant" as const;
      if (!approvedFor(contentKeyType, variant.id, variant.version, "content")) {
        reasons.push(`Нет допуска содержания ${variant.id}@v${variant.version}`);
        blockers.push({
          code: isRevoked(contentKeyType, variant.id, variant.version, "content") ? "APPROVAL_REVOKED" : "CONTENT_APPROVAL_MISSING",
          targetId: `${variant.id}@${variant.version}`,
          message: `Нет допуска содержания ${variant.id}@v${variant.version}`,
        });
      }
      if (variant.task.criteria.some((criterion) => criterion.checkModes.includes("expert")) && variant.format === "open_solution") {
        if (!approvedFor(contentKeyType, variant.id, variant.version, "assessment")) {
          reasons.push(`Нет допуска способа оценки ${variant.id}@v${variant.version}`);
          blockers.push({
            code: "ASSESSMENT_APPROVAL_MISSING",
            targetId: `${variant.id}@${variant.version}`,
            message: `Нет допуска оценщика для открытой позиции ${variant.id}@v${variant.version}`,
          });
        }
      }
    }
    if (reasons.length === 0) positionsReady.push(position.id);
    else positionsNotReady.push({ positionId: position.id, reasons });
  }

  const lessonsOwnComplete: string[] = [];
  const lessonsOwnIncomplete: ReadinessDiagnostic["lessonsOwnIncomplete"] = [];
  for (const lesson of program.plan.lessons) {
    const incomplete = lesson.positions.filter((position) => !positionsReady.includes(position.id));
    if (incomplete.length === 0 && lesson.positions.length > 0) lessonsOwnComplete.push(lesson.id);
    else {
      lessonsOwnIncomplete.push({
        lessonId: lesson.id,
        reasons: incomplete.map((position) => `Позиция ${position.id} не готова`),
      });
    }
  }
  const pathReachableLessons = [...lessonsOwnComplete];
  const pathBlockedLessons: ReadinessDiagnostic["pathBlockedLessons"] = [];
  for (const dependency of lessonCompletionDependencies()) {
    const lesson = program.plan.lessons.find((item) => item.order === dependency.lessonIndex);
    if (!lesson) continue;
    const dependencyPositionReady = positionsReady.includes(dependency.dependsOnPosition);
    const ownComplete = lessonsOwnComplete.includes(lesson.id);
    if (!dependencyPositionReady && pathReachableLessons.includes(lesson.id)) {
      pathReachableLessons.splice(pathReachableLessons.indexOf(lesson.id), 1);
    }
    if (!dependencyPositionReady && ownComplete) {
      pathBlockedLessons.push({ lessonId: lesson.id, blockedBy: [dependency.dependsOnPosition] });
    }
  }
  const contentApproved = program.variants.every((variant) => approvedFor("variant", variant.id, variant.version, "content"));
  const assessmentApproved = program.variants.every(
    (variant) =>
      variant.format !== "open_solution" ||
      approvedFor("variant", variant.id, variant.version, "assessment"),
  );
  const environmentApproved =
    environment === "simulated_test_catalog"
      ? approvedFor("program", program.competencyId, 1, "environment")
      : false;
  if (environment !== "simulated_test_catalog") {
    blockers.push({
      code: "PUBLIC_RELEASE_DISABLED",
      targetId: environment,
      message: "Публичный выпуск и публичная публикация в этом задании запрещены",
    });
  } else if (!environmentApproved) {
    blockers.push({
      code: "ENVIRONMENT_APPROVAL_MISSING",
      targetId: "simulated_test_catalog",
      message: "Нет допуска изолированной среды",
    });
  }
  const fullReleaseAllowed =
    positionsReady.length === program.positions.length &&
    lessonsOwnIncomplete.length === 0 &&
    pathReachableLessons.length === program.plan.lessons.length &&
    contentApproved &&
    assessmentApproved &&
    environmentApproved &&
    blockers.length === 0;
  return {
    positionsTotal: program.positions.length,
    positionsReady,
    positionsNotReady,
    lessonsTotal: program.plan.lessons.length,
    lessonsOwnComplete,
    lessonsOwnIncomplete,
    pathReachableLessons,
    pathBlockedLessons,
    contentApproved,
    assessmentApproved,
    environmentApproved,
    fullReleaseAllowed,
    blockers,
  };
}

export function buildReleaseManifest(params: {
  program: BuiltProgram;
  registry: ReleaseRegistryState;
  input: ReleaseApprovalInput;
  authority?: ReleaseAuthority;
  registerCandidate?: boolean;
}): { release: ReleaseManifest; allowed: boolean; blockers: ReadinessDiagnostic["blockers"] } {
  const permission = authorityAllows({
    authority: params.authority,
    actor: params.input.actor,
    permission: "release:build",
  });
  const now = params.input.now ?? new Date().toISOString();
  const diagnostic = analyzeReadiness({
    program: params.program,
    approvals: params.input.approvals,
    environment: params.input.environment,
    revoked: params.registry.revoked,
  });
  const releaseId = `REL-${params.program.competencyId}-${params.program.version}-${hashShort(
    JSON.stringify({
      environment: params.input.environment,
      positions: params.program.positions.map((position) => [
        position.id,
        position.variants.map((variant) => [variant.id, variant.version, variant.contentHash]),
      ]),
    }),
  )}`;
  const publicReadModel: ReleaseManifest["publicReadModel"] = {
    competencyId: params.program.competencyId,
    professionId: params.program.spec.professionId,
    language: params.program.language,
    lessons: params.program.plan.lessons.map((lesson) => ({
      lessonId: lesson.id,
      elementId: lesson.elementId,
      title: lesson.title,
      positionIds: lesson.positions.map((position) => position.id),
      theory: {
        principle: lesson.theory.principle,
        sections: lesson.theory.sections,
        conditionFacts: lesson.theory.conditionFacts,
        boundaries: lesson.theory.boundaries,
        hiddenUntilAttempt: lesson.theory.hiddenUntilAttempt,
      },
    })),
    positions: params.program.positions.map((position) => ({
      positionId: position.id,
      variants: position.variants.map((variant) => ({
        variantId: variant.id,
        version: variant.version,
        format: variant.format,
        conditionPublic: variant.task.conditionPublic,
        materials: variant.task.materials,
        criteria: variant.task.criteria.map((criterion) => ({ code: criterion.code, statement: criterion.statement })),
        params: variant.task.params,
      })),
    })),
  };
  const answerKeys = Object.fromEntries(
    params.program.variants.map((variant) => [
      `${variant.id}@v${variant.version}`,
      {
        answerKey: variant.task.answerKey,
        hints: variant.task.hints,
        feedback: variant.task.feedback,
      },
    ]),
  );
  const releaseBase: Omit<ReleaseManifest, "manifestDigest"> = {
    releaseId,
    programEdition: params.program.version,
    competencyId: params.program.competencyId,
    professionId: params.program.spec.professionId,
    language: params.program.language,
    environment: params.input.environment,
    createdAt: now,
    createdBy: params.input.actor,
    reason: params.input.reason,
    predecessorReleaseId: params.input.predecessorReleaseId ?? null,
    snapshot: {
      positions: params.program.positions.map((position) => ({
        positionId: position.id,
        elementId: position.elementId,
        primaryVariantId: position.variants[0].id,
        reserveVariantId: position.variants[1].id,
        primaryVersion: position.variants[0].version,
        reserveVersion: position.variants[1].version,
        primaryHash: position.variants[0].contentHash,
        reserveHash: position.variants[1].contentHash,
        taskIds: position.variants.map((variant) => variant.task.taskId),
      })),
      lessonIds: params.program.plan.lessons.map((lesson) => lesson.id),
      theoryVersions: params.program.plan.lessons.map((lesson) => lesson.theory.snapshotVersion),
      assessmentPolicyVersion: "ds10-assessment-policy/1",
    },
    diagnostic,
    approvalsUsed: params.input.approvals.filter((item) => item.approved),
    publicReadModel,
    serverOnly: { answerKeys },
  };
  const manifestDigest = manifestDigestOf({ ...releaseBase, manifestDigest: "" } as ReleaseManifest);
  const release: ReleaseManifest = { ...releaseBase, manifestDigest };
  if (!permission.ok) {
    return {
      release,
      allowed: false,
      blockers: [...diagnostic.blockers, { code: "PUBLICATION_BLOCKED", targetId: "authority", message: permission.issues.join("; ") }],
    };
  }
  const existing = params.registry.releases.find((item) => item.releaseId === releaseId);
  if (existing) {
    if (!params.registry.builtManifests) params.registry.builtManifests = {};
    params.registry.builtManifests[releaseId] = {
      digest: existing.manifestDigest,
      competencyId: existing.competencyId,
      professionId: existing.professionId,
      programEdition: existing.programEdition,
      environment: existing.environment,
    };
    return {
      release: existing,
      allowed: existing.diagnostic.fullReleaseAllowed && diagnostic.fullReleaseAllowed,
      blockers: diagnostic.blockers,
    };
  }
  if (params.registerCandidate !== false) {
    if (!params.registry.builtManifests) params.registry.builtManifests = {};
    params.registry.builtManifests[releaseId] = {
      digest: manifestDigest,
      competencyId: release.competencyId,
      professionId: release.professionId,
      programEdition: release.programEdition,
      environment: release.environment,
    };
  }
  return { release, allowed: diagnostic.fullReleaseAllowed, blockers: diagnostic.blockers };
}

export function createReleaseRegistry(): ReleaseRegistryState {
  return {
    version: 1,
    activeByKey: {},
    releases: [],
    revoked: [],
    journal: [],
    appliedEvents: {},
    builtManifests: {},
  };
}

export function simulateRelease(params: {
  program: BuiltProgram;
  registry: ReleaseRegistryState;
  input: ReleaseApprovalInput;
  authority?: ReleaseAuthority;
}): {
  ok: boolean;
  manifest: ReleaseManifest;
  diagnostic: ReadinessDiagnostic;
  blockers: ReadinessDiagnostic["blockers"];
  activeReleaseId: string | null;
  realCatalogChanged: false;
} {
  const permission = authorityAllows({
    authority: params.authority,
    actor: params.input.actor,
    permission: "release:build",
  });
  if (!permission.ok) {
    const key = releaseKey(params.program.competencyId, params.input.environment);
    params.registry.journal.push({
      action: "blocked",
      releaseId: null,
      environment: params.input.environment,
      actor: params.input.actor,
      reason: params.input.reason,
      at: params.input.now ?? new Date().toISOString(),
      meta: { error: "FORBIDDEN", issues: permission.issues },
    });
    const built = buildReleaseManifest({ ...params, registerCandidate: false });
    return {
      ok: false,
      manifest: built.release,
      diagnostic: built.release.diagnostic,
      blockers: [...built.blockers, { code: "PUBLICATION_BLOCKED", targetId: "authority", message: permission.issues.join("; ") }],
      activeReleaseId: params.registry.activeByKey[key] ?? null,
      realCatalogChanged: false,
    };
  }
  const built = buildReleaseManifest(params);
  const key = releaseKey(params.program.competencyId, params.input.environment);
  params.registry.journal.push({
    action: built.allowed ? "build" : "blocked",
    releaseId: built.release.releaseId,
    environment: params.input.environment,
    actor: params.input.actor,
    reason: params.input.reason,
    at: params.input.now ?? new Date().toISOString(),
    meta: { allowed: built.allowed, blockers: built.blockers.map((item) => item.code) },
  });
  return {
    ok: built.allowed,
    manifest: built.release,
    diagnostic: built.release.diagnostic,
    blockers: built.blockers,
    activeReleaseId: params.registry.activeByKey[key] ?? null,
    realCatalogChanged: false,
  };
}

export function activateRelease(params: {
  registry: ReleaseRegistryState;
  manifest: ReleaseManifest;
  actor: string;
  reason: string;
  authority?: ReleaseAuthority;
  now?: string;
}): {
  ok: boolean;
  previousReleaseId: string | null;
  activeReleaseId: string | null;
  issues: string[];
  duplicate: boolean;
} {
  const { registry, manifest } = params;
  const permission = authorityAllows({
    authority: params.authority,
    actor: params.actor,
    permission: "release:activate",
  });
  if (!permission.ok) {
    const key = releaseKey(manifest.competencyId, manifest.environment);
    const previous = registry.activeByKey[key] ?? null;
    registry.journal.push({
      action: "blocked",
      releaseId: manifest.releaseId,
      environment: manifest.environment,
      actor: params.actor,
      reason: params.reason,
      at: params.now ?? new Date().toISOString(),
      meta: { error: "FORBIDDEN", issues: permission.issues },
    });
    return {
      ok: false,
      previousReleaseId: previous,
      activeReleaseId: previous,
      issues: permission.issues,
      duplicate: false,
    };
  }
  if (!registry.builtManifests) registry.builtManifests = {};
  const storedRelease = registry.releases.find((item) => item.releaseId === manifest.releaseId) ?? null;
  const candidate = registry.builtManifests[manifest.releaseId] ?? null;
  const recomputedDigest = manifestDigestOf(manifest);
  const integrityIssues: string[] = [];
  if (!manifest.manifestDigest || manifest.manifestDigest !== recomputedDigest) {
    integrityIssues.push("Манифест изменён после сборки (digest не совпадает)");
  }
  if (storedRelease) {
    if (storedRelease.manifestDigest !== manifest.manifestDigest || manifestDigestOf(storedRelease) !== storedRelease.manifestDigest) {
      integrityIssues.push("Сохранённый выпуск повреждён или подменён");
    }
    if (
      storedRelease.competencyId !== manifest.competencyId ||
      storedRelease.environment !== manifest.environment ||
      storedRelease.programEdition !== manifest.programEdition ||
      storedRelease.professionId !== manifest.professionId
    ) {
      integrityIssues.push("Подмена области/версии/среды сохранённого выпуска");
    }
  }
  if (
    !candidate ||
    candidate.digest !== manifest.manifestDigest ||
    candidate.competencyId !== manifest.competencyId ||
    candidate.professionId !== manifest.professionId ||
    candidate.programEdition !== manifest.programEdition ||
    candidate.environment !== manifest.environment
  ) {
    integrityIssues.push("Манифест не соответствует доверенной сборке или относится к чужой версии/среде");
  }
  if (manifest.environment !== "simulated_test_catalog") {
    integrityIssues.push("Смена среды на публичную/неизолированную запрещена");
  }
  if (integrityIssues.length > 0) {
    const blockedKey = releaseKey(manifest.competencyId, manifest.environment);
    const blockedPrevious = registry.activeByKey[blockedKey] ?? null;
    registry.journal.push({
      action: "blocked",
      releaseId: manifest.releaseId,
      environment: manifest.environment,
      actor: params.actor,
      reason: params.reason,
      at: params.now ?? new Date().toISOString(),
      meta: { error: "MANIFEST_INTEGRITY_FAILED", issues: integrityIssues },
    });
    return {
      ok: false,
      previousReleaseId: blockedPrevious,
      activeReleaseId: blockedPrevious,
      issues: integrityIssues,
      duplicate: false,
    };
  }
  const key = releaseKey(manifest.competencyId, manifest.environment);
  const previous = registry.activeByKey[key] ?? null;
  if (manifest.environment !== "simulated_test_catalog" || !manifest.diagnostic.fullReleaseAllowed) {
    registry.journal.push({
      action: "blocked",
      releaseId: manifest.releaseId,
      environment: manifest.environment,
      actor: params.actor,
      reason: params.reason,
      at: params.now ?? new Date().toISOString(),
      meta: { error: "RELEASE_NOT_ALLOWED" },
    });
    return {
      ok: false,
      previousReleaseId: previous,
      activeReleaseId: previous,
      issues: ["Выпуск заблокирован: неполный допуск содержания, оценки или среды"],
      duplicate: false,
    };
  }
  const revokedTargets = registry.revoked.filter((item) =>
    manifest.approvalsUsed.some((approval) => {
      if (approval.targetType === item.targetType && approval.targetId === item.targetId && approval.targetVersion === item.targetVersion) {
        return !item.kind || item.kind === approval.kind;
      }
      if (item.targetType === "program" && approval.targetType === "program") {
        return item.targetId === manifest.competencyId;
      }
      return false;
    }),
  );
  if (revokedTargets.length > 0) {
    return {
      ok: false,
      previousReleaseId: previous,
      activeReleaseId: previous,
      issues: ["Выпуск содержит отозванный допуск"],
      duplicate: false,
    };
  }
  if (previous === manifest.releaseId && registry.releases.some((item) => item.releaseId === manifest.releaseId)) {
    return {
      ok: true,
      previousReleaseId: previous,
      activeReleaseId: previous,
      issues: [],
      duplicate: true,
    };
  }
  const existing = registry.releases.find((item) => item.releaseId === manifest.releaseId);
  if (!existing) registry.releases.push(JSON.parse(JSON.stringify(manifest)) as ReleaseManifest);
  registry.activeByKey[key] = manifest.releaseId;
  registry.journal.push({
    action: "activate",
    releaseId: manifest.releaseId,
    environment: manifest.environment,
    actor: params.actor,
    reason: params.reason,
    at: params.now ?? new Date().toISOString(),
    meta: { previousReleaseId: previous },
  });
  return {
    ok: true,
    previousReleaseId: previous,
    activeReleaseId: manifest.releaseId,
    issues: [],
    duplicate: false,
  };
}

export function revokeApproval(params: {
  registry: ReleaseRegistryState;
  targetType: string;
  targetId: string;
  targetVersion: number;
  kind?: string;
  actor: string;
  reason: string;
  authority?: ReleaseAuthority;
  now?: string;
}): {
  ok: boolean;
  revoked: boolean;
  activeReleaseId: string | null;
  issuanceStopped: boolean;
} {
  const { registry } = params;
  const permission = authorityAllows({
    authority: params.authority,
    actor: params.actor,
    permission: "release:revoke",
  });
  if (!permission.ok) {
    return { ok: false, revoked: false, activeReleaseId: null, issuanceStopped: false };
  }
  const activeEnvironmentKey = Object.keys(registry.activeByKey).find((key) =>
    registry.releases.some((release) => release.releaseId === registry.activeByKey[key]),
  );
  const activeReleaseId = activeEnvironmentKey ? registry.activeByKey[activeEnvironmentKey] ?? null : null;
  const duplicated = registry.revoked.some(
    (item) =>
      item.targetType === params.targetType &&
      item.targetId === params.targetId &&
      item.targetVersion === params.targetVersion &&
      (!params.kind || item.kind === params.kind),
  );
  if (!duplicated) {
    registry.revoked.push({
      targetType: params.targetType,
      targetId: params.targetId,
      targetVersion: params.targetVersion,
      ...(params.kind ? { kind: params.kind } : {}),
      revokedAt: params.now ?? new Date().toISOString(),
      reason: params.reason,
    });
  }
  registry.journal.push({
    action: "revoke",
    releaseId: activeReleaseId,
    environment: activeEnvironmentKey ?? "unknown",
    actor: params.actor,
    reason: params.reason,
    at: params.now ?? new Date().toISOString(),
    meta: { targetType: params.targetType, targetId: params.targetId, targetVersion: params.targetVersion },
  });
  const activeRelease = registry.releases.find((item) => item.releaseId === activeReleaseId);
  const affectsActive = Boolean(
    activeRelease?.approvalsUsed.some(
      (approval) =>
        (approval.targetType === params.targetType &&
          approval.targetId === params.targetId &&
          approval.targetVersion === params.targetVersion) ||
        (params.targetType === "source" && approval.targetType === "program"),
    ),
  );
  void activeRelease;
  return { ok: true, revoked: true, activeReleaseId, issuanceStopped: affectsActive };
}

export function rollbackRelease(params: {
  registry: ReleaseRegistryState;
  competencyId: string;
  environment: ReleaseEnvironment;
  targetReleaseId: string;
  actor: string;
  reason: string;
  authority?: ReleaseAuthority;
  now?: string;
}): {
  ok: boolean;
  activeReleaseId: string | null;
  previousReleaseId: string | null;
  issues: string[];
  duplicate: boolean;
} {
  const { registry } = params;
  const permission = authorityAllows({
    authority: params.authority,
    actor: params.actor,
    permission: "release:rollback",
  });
  if (!permission.ok) {
    const key = releaseKey(params.competencyId, params.environment);
    const current = registry.activeByKey[key] ?? null;
    registry.journal.push({
      action: "blocked",
      releaseId: params.targetReleaseId,
      environment: params.environment,
      actor: params.actor,
      reason: params.reason,
      at: params.now ?? new Date().toISOString(),
      meta: { error: "FORBIDDEN", issues: permission.issues },
    });
    return {
      ok: false,
      activeReleaseId: current,
      previousReleaseId: current,
      issues: permission.issues,
      duplicate: false,
    };
  }
  const key = releaseKey(params.competencyId, params.environment);
  const current = registry.activeByKey[key] ?? null;
  const target = registry.releases.find((item) => item.releaseId === params.targetReleaseId);
  if (!target) {
    return {
      ok: false,
      activeReleaseId: current,
      previousReleaseId: current,
      issues: ["Целевой выпуск не найден"],
      duplicate: false,
    };
  }
  if (!registry.builtManifests) registry.builtManifests = {};
  const targetCandidate = registry.builtManifests[target.releaseId] ?? null;
  const targetIntegrityIssues: string[] = [];
  if (target.competencyId !== params.competencyId) {
    targetIntegrityIssues.push("Целевой выпуск относится к чужой компетенции/версии");
  }
  if (target.environment !== params.environment || target.environment !== "simulated_test_catalog") {
    targetIntegrityIssues.push("Смена среды или откат в другой среде запрещены");
  }
  if (!target.manifestDigest || manifestDigestOf(target) !== target.manifestDigest) {
    targetIntegrityIssues.push("Манифест целевого выпуска повреждён или подменён");
  }
  if (
    !targetCandidate ||
    targetCandidate.digest !== target.manifestDigest ||
    targetCandidate.competencyId !== target.competencyId ||
    targetCandidate.programEdition !== target.programEdition ||
    targetCandidate.environment !== target.environment
  ) {
    targetIntegrityIssues.push("Целевой выпуск отсутствует в доверенных сборках или подменён");
  }
  if (!target.diagnostic.fullReleaseAllowed || target.diagnostic.blockers.length > 0) {
    targetIntegrityIssues.push("Целевой выпуск не был полностью допущен");
  }
  if (targetIntegrityIssues.length > 0) {
    registry.journal.push({
      action: "blocked",
      releaseId: params.targetReleaseId,
      environment: params.environment,
      actor: params.actor,
      reason: params.reason,
      at: params.now ?? new Date().toISOString(),
      meta: { error: "ROLLBACK_INTEGRITY_FAILED", issues: targetIntegrityIssues },
    });
    return {
      ok: false,
      activeReleaseId: current,
      previousReleaseId: current,
      issues: targetIntegrityIssues,
      duplicate: false,
    };
  }
  const revoked = registry.revoked.some((item) =>
    target.approvalsUsed.some(
      (approval) =>
        (item.targetType === approval.targetType &&
          item.targetId === approval.targetId &&
          item.targetVersion === approval.targetVersion) ||
        (item.targetType === "source" && approval.targetType === "program"),
    ),
  );
  if (revoked) {
    registry.journal.push({
      action: "blocked",
      releaseId: params.targetReleaseId,
      environment: params.environment,
      actor: params.actor,
      reason: params.reason,
      at: params.now ?? new Date().toISOString(),
      meta: { error: "ROLLBACK_TO_REVOKED_FORBIDDEN" },
    });
    return {
      ok: false,
      activeReleaseId: current,
      previousReleaseId: current,
      issues: ["Откат к отозванной версии запрещён"],
      duplicate: false,
    };
  }
  if (current === params.targetReleaseId) {
    return {
      ok: true,
      activeReleaseId: current,
      previousReleaseId: current,
      issues: [],
      duplicate: true,
    };
  }
  if (!target.diagnostic.fullReleaseAllowed) {
    return {
      ok: false,
      activeReleaseId: current,
      previousReleaseId: current,
      issues: ["Целевой выпуск не был допущен"],
      duplicate: false,
    };
  }
  registry.activeByKey[key] = params.targetReleaseId;
  registry.journal.push({
    action: "rollback",
    releaseId: params.targetReleaseId,
    environment: params.environment,
    actor: params.actor,
    reason: params.reason,
    at: params.now ?? new Date().toISOString(),
    meta: { previousReleaseId: current },
  });
  return {
    ok: true,
    activeReleaseId: params.targetReleaseId,
    previousReleaseId: current,
    issues: [],
    duplicate: false,
  };
}

export interface UpdateEvent {
  eventId: string;
  objectType: string;
  objectId: string;
  newVersion: string;
  ruleChange: "retry_same_id_returns_original" | "url_relocated" | "source_rights_revoked" | "unspecified";
  targetCompetencyId?: string;
  targetElementId?: string;
}

export interface UpdateDiagnostic {
  eventId: string;
  duplicate: boolean;
  applied: boolean;
  affected: Array<{ targetType: "variant" | "theory" | "control_answer" | "lesson" | "program"; targetId: string; version: number | string; reason: string }>;
  skipped: Array<{ targetId: string; reason: string }>;
  dependencyChecks: Array<{ targetId: string; dependsOnRetryRule: boolean; reason: string }>;
  estimatedOperations: Array<{ operation: string; count: number; basis: string }>;
  realCatalogChanged: false;
}

/**
 * Наблюдение события изменения правила: повтор с тем же идентификатором возвращает
 * исходный результат. Повтор события не создаёт второй план и не оплачивает его дважды.
 */
export function analyzeUpdateEvent(params: {
  program: BuiltProgram;
  event: UpdateEvent;
  registry?: ReleaseRegistryState;
}): UpdateDiagnostic {
  const eventKey = `${params.event.objectType}:${params.event.objectId}:${params.event.newVersion}:${params.event.ruleChange}`;
  if (params.registry?.appliedEvents[eventKey]) {
    const previous = params.registry.appliedEvents[eventKey] as UpdateDiagnostic;
    return { ...previous, duplicate: true, applied: false };
  }
  const affected: UpdateDiagnostic["affected"] = [];
  const skipped: UpdateDiagnostic["skipped"] = [];
  const dependencyChecks: UpdateDiagnostic["dependencyChecks"] = [];
  if (params.event.ruleChange === "retry_same_id_returns_original") {
    const lesson6 = params.program.plan.lessons.find((lesson) => lesson.order === 6);
    if (lesson6) {
      affected.push({
        targetType: "theory",
        targetId: "theory-lesson-6",
        version: lesson6.theory.snapshotVersion,
        reason: "Теория № 6 может содержать безусловный запрет повтора: уточнить границы утверждения",
      });
    }
    const position62 = params.program.positions.find((item) => item.id === "6.2");
    const position63 = params.program.positions.find((item) => item.id === "6.3");
    for (const position of [position62, position63]) {
      if (!position) continue;
      affected.push({
        targetType: "variant",
        targetId: `${position.id}-primary`,
        version: position.variants[0].version,
        reason:
          position.id === "6.2"
            ? "Старый ключ исключает допустимое исправление при повторе с тем же идентификатором"
            : "Рубрика может ошибочно отвергнуть повтор с тем же идентификатором",
      });
      affected.push({
        targetType: "control_answer",
        targetId: `${position.id}-controls`,
        version: position.variants[0].version,
        reason: "Контрольные ответы пересматриваются вместе с ключом/рубрикой",
      });
    }
    const checks: Array<[string, boolean, string]> = [
      ["6.1", false, "Факт подтверждения не зависит от способа повторной отправки; ключ и объяснение остаются верными"],
      ["7.2", true, "7.2 переносит состояние и действие из № 6; зависимость есть"],
      ["7.3", true, "7.3 адаптирует ветку восстановления из № 6; зависимость есть"],
    ];
    for (const [targetId, depends, reason] of checks) {
      dependencyChecks.push({ targetId, dependsOnRetryRule: depends, reason });
      if (depends) {
        affected.push({
          targetType: "variant",
          targetId,
          version: params.program.positions.find((item) => item.id === targetId)?.variants[0].version ?? 1,
          reason,
        });
      } else {
        skipped.push({ targetId, reason: "Нет зависимости от изменённого правила" });
      }
    }
    for (const position of params.program.positions) {
      if (["6.1", "6.2", "6.3", "7.2", "7.3"].includes(position.id)) continue;
      skipped.push({ targetId: position.id, reason: "Не изменилось и не зависит от правила повтора" });
    }
  } else if (params.event.ruleChange === "url_relocated") {
    skipped.push({ targetId: params.event.objectId, reason: "Переезд адреса: проверить адрес и отпечаток, содержание не пересобирать" });
  } else if (params.event.ruleChange === "source_rights_revoked") {
    affected.push({
      targetType: "program",
      targetId: params.program.competencyId,
      version: params.program.version,
      reason: "Отзыв права источника требует остановить зависимую выдачу и проверить откат",
    });
  } else {
    affected.push({
      targetType: "program",
      targetId: params.program.competencyId,
      version: params.program.version,
      reason: "Неуточнённое изменение требует диагностики связанных версий",
    });
  }
  const estimatedOperations = [
    { operation: "curator_fragment_check", count: Math.max(1, affected.length), basis: "проверка затронутых фрагментов" },
    { operation: "content_revision_plan", count: affected.filter((item) => item.targetType === "variant").length, basis: "пересборка только изменённых вариантов" },
    { operation: "independent_review", count: affected.filter((item) => item.targetType === "variant").length * 2, basis: "два прохода ревью на изменённый вариант" },
  ];
  const diagnostic: UpdateDiagnostic = {
    eventId: params.event.eventId,
    duplicate: false,
    applied: true,
    affected,
    skipped,
    dependencyChecks,
    estimatedOperations,
    realCatalogChanged: false,
  };
  if (params.registry) params.registry.appliedEvents[eventKey] = diagnostic;
  return diagnostic;
}

export function rebuildAfterEvent(params: {
  registry: ReleaseRegistryState;
  program: BuiltProgram;
  event: UpdateEvent;
  approvals: ReleaseApprovalInput;
  authority?: ReleaseAuthority;
  simulateFailure?: boolean;
}): {
  ok: boolean;
  activeReleaseId: string | null;
  previousKept: boolean;
  issues: string[];
  release: ReleaseManifest | null;
} {
  const key = releaseKey(params.program.competencyId, params.approvals.environment);
  const previous = params.registry.activeByKey[key] ?? null;
  if (params.simulateFailure) {
    params.registry.journal.push({
      action: "blocked",
      releaseId: null,
      environment: params.approvals.environment,
      actor: params.approvals.actor,
      reason: params.approvals.reason,
      at: params.approvals.now ?? new Date().toISOString(),
      meta: { error: "REBUILD_FAILED", previousReleaseId: previous },
    });
    return {
      ok: false,
      activeReleaseId: previous,
      previousKept: true,
      issues: ["Сбой пересборки: прежняя допустимая версия остаётся активной"],
      release: null,
    };
  }
  const simulation = simulateRelease({
    program: params.program,
    registry: params.registry,
    input: { ...params.approvals, predecessorReleaseId: previous },
    authority: params.authority,
  });
  if (!simulation.ok) {
    return {
      ok: false,
      activeReleaseId: previous,
      previousKept: true,
      issues: simulation.blockers.map((item) => item.message),
      release: simulation.manifest,
    };
  }
  const activation = activateRelease({
    registry: params.registry,
    manifest: simulation.manifest,
    actor: params.approvals.actor,
    reason: params.approvals.reason,
    now: params.approvals.now,
    authority: params.authority,
  });
  return {
    ok: activation.ok,
    activeReleaseId: activation.activeReleaseId,
    previousKept: !activation.ok ? previous !== null : false,
    issues: activation.issues,
    release: simulation.manifest,
  };
}

/** Отложенный вердикт относится к своей попытке/версии и не переносится в новую редакцию. */
export function carryDeferredVerdict(params: {
  verdict: { attemptId: string; targetVersion: number; verdict: string };
  fromEdition: string;
  toEdition: string;
  targetVersionInNewEdition: number;
  compatible?: boolean;
}): {
  carried: boolean;
  reason: string;
  requiresRecheck: boolean;
  newVerdict: null;
} {
  if (params.fromEdition !== params.toEdition && params.targetVersionInNewEdition !== params.verdict.targetVersion) {
    return {
      carried: false,
      reason: "Отложенный вердикт не переносится автоматически в другую редакцию версии",
      requiresRecheck: true,
      newVerdict: null,
    };
  }
  if (!params.compatible) {
    return {
      carried: false,
      reason: "Совместимость не подтверждена: нужна отдельная проверка",
      requiresRecheck: true,
      newVerdict: null,
    };
  }
  return {
    carried: false,
    reason: "Вердикт зафиксирован за исходной попыткой и версией",
    requiresRecheck: false,
    newVerdict: null,
  };
}

export function buildDefaultApprovals(params: {
  program: BuiltProgram;
  skipAssessmentForPosition?: string;
  environment?: ReleaseEnvironment;
  now?: string;
}): ApprovalRecord[] {
  const now = params.now ?? new Date().toISOString();
  const approvals: ApprovalRecord[] = [];
  let index = 0;
  for (const variant of params.program.variants) {
    approvals.push({
      id: `approval-content-${index++}`,
      targetType: "variant",
      targetId: variant.id,
      targetVersion: variant.version,
      kind: "content",
      approved: true,
      approvedBy: "fixture-methodologist",
      approvedAt: now,
    });
    if (variant.format === "open_solution") {
      const skip = params.skipAssessmentForPosition && variant.positionId === params.skipAssessmentForPosition;
      approvals.push({
        id: `approval-assessment-${index++}`,
        targetType: "variant",
        targetId: variant.id,
        targetVersion: variant.version,
        kind: "assessment",
        approved: !skip,
        approvedBy: "fixture-assessor-gate",
        approvedAt: now,
        assessorVersion: "ds10-open-review-policy/1",
        ...(skip ? { note: "Оценщик ещё не допущен" } : {}),
      });
    }
  }
  approvals.push({
    id: `approval-environment-${index++}`,
    targetType: "program",
    targetId: params.program.competencyId,
    targetVersion: 1,
    kind: "environment",
    approved: (params.environment ?? "simulated_test_catalog") === "simulated_test_catalog",
    approvedBy: "fixture-owner",
    approvedAt: now,
    region: "isolated_synthetic_only",
  });
  return approvals;
}

export function assertPublicReadModelHasNoKeys(release: ReleaseManifest): {
  ok: boolean;
  issues: string[];
} {
  const text = JSON.stringify(release.publicReadModel);
  const issues: string[] = [];
  for (const marker of ["answerKey", "referenceSolution", "correctOptionIds", "correctFixId", "correctOrder", "rationale", "expertInstructions", "hints", "feedback"]) {
    if (text.includes(marker)) issues.push(`Публичная модель выпуска содержит служебное поле ${marker}`);
  }
  return { ok: issues.length === 0, issues };
}
