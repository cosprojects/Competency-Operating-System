import type { LifecyclePhase, ReviewVerdict } from "./constants.ts";
import type {
  ChangeType,
  EconomicsInput,
  ReviewKind,
  TaskVersionMeta,
  VariantRole,
} from "./types.ts";
import type {
  NormalizedJournal,
  NormalizedManualEntry,
  NormalizedReview,
  NormalizedUsageEntry,
} from "./normalize.ts";
import { uniqSorted } from "./utils.ts";

export interface VersionInfo {
  key: string;
  taskId: string;
  taskVersion: number;
  objectiveId: string | null;
  objectiveVersion: number;
  objectiveKey: string | null;
  variantKey: string;
  variantRole: VariantRole;
  professionIds: string[];
  cycleId: string | null;
  accepted: boolean;
  latestVerdict: ReviewVerdict | null;
  latestReviewKind: ReviewKind | null;
  acceptedAt: string | null;
  changeType: ChangeType;
}

export interface EntryAttribution {
  objectiveId: string | null;
  objectiveVersion: number;
  objectiveKey: string | null;
  taskId: string | null;
  taskVersion: number | null;
  variantKey: string | null;
  variantRole: VariantRole;
  professionIds: string[];
  cycleId: string | null;
  changeType: ChangeType;
  phase: LifecyclePhase;
  versionKey: string | null;
  objectiveOnly: boolean;
}

export interface AttributedUsage {
  entry: NormalizedUsageEntry;
  attr: EntryAttribution;
}

export interface AttributedManual {
  entry: NormalizedManualEntry;
  attr: EntryAttribution;
}

export interface Attribution {
  versions: Map<string, VersionInfo>;
  activeAcceptedVersions: VersionInfo[];
  activeAcceptedByVariant: Map<string, VersionInfo>;
  acceptedTaskIds: string[];
  acceptedObjectiveKeys: string[];
  acceptedObjectiveKeySet: Set<string>;
  variantRoleByKey: Map<string, VariantRole>;
  variantKeysByTask: Map<string, string[]>;
  usage: AttributedUsage[];
  manual: AttributedManual[];
  reviews: NormalizedReview[];
  deviationVersionKeys: Set<string>;
  recheckReviewCount: number;
  recheckReviewKeys: Set<string>;
}

function versionKey(taskId: string, taskVersion: number): string {
  return `${taskId}@${taskVersion}`;
}

function variantKeyFromMeta(meta: TaskVersionMeta | undefined, taskId: string): string | null {
  if (!meta) return null;
  const part = meta.variantId ?? meta.contextId ?? meta.professionId ?? null;
  return part ? `${taskId}::${part}` : null;
}

function variantKeyFromEntry(
  entry: NormalizedUsageEntry | NormalizedManualEntry,
  taskId: string | null,
): string | null {
  if (!taskId) return null;
  const part = entry.variantKey ? entry.variantKey.split("::").slice(1).join("::") : "";
  if (part) return `${taskId}::${part}`;
  return `${taskId}::default`;
}

function buildVersionMetaLookup(journal: NormalizedJournal): Map<string, TaskVersionMeta> {
  return journal.taskVersionMeta;
}

interface CycleAttribution {
  taskId: string;
  objectiveId: string | null;
  objectiveVersion: number;
  variantKey: string;
  taskVersion: number | null;
}

function buildCycleAttribution(
  journal: NormalizedJournal,
  versions: Map<string, VersionInfo>,
): Map<string, CycleAttribution> {
  const byCycle = new Map<string, Set<string>>();
  const cycleEntries = new Map<string, Array<{ taskId: string; objectiveId: string | null; variantKey: string; taskVersion: number | null }>>();
  const add = (
    cycleId: string | null,
    taskId: string | null,
    objectiveId: string | null,
    variantKey: string | null,
    taskVersion: number | null,
  ): void => {
    if (!cycleId || !taskId) return;
    const combo = `${taskId}|${objectiveId ?? ""}|${variantKey ?? `${taskId}::default`}`;
    const set = byCycle.get(cycleId) ?? new Set<string>();
    set.add(combo);
    byCycle.set(cycleId, set);
    const list = cycleEntries.get(cycleId) ?? [];
    list.push({
      taskId,
      objectiveId,
      variantKey: variantKey ?? `${taskId}::default`,
      taskVersion,
    });
    cycleEntries.set(cycleId, list);
  };
  for (const version of versions.values()) {
    add(version.cycleId, version.taskId, version.objectiveId, version.variantKey, version.taskVersion);
  }
  for (const entry of journal.usage) {
    add(entry.cycleId, entry.taskId, entry.objectiveId, entry.variantKey, entry.taskVersion);
  }
  for (const entry of journal.manual) {
    add(entry.cycleId, entry.taskId, entry.objectiveId, entry.variantKey, entry.taskVersion);
  }
  for (const review of journal.reviews) {
    add(review.cycleId, review.taskId, review.objectiveId, null, review.taskVersion);
  }
  const result = new Map<string, CycleAttribution>();
  for (const [cycleId, combos] of byCycle.entries()) {
    if (combos.size !== 1) continue;
    const list = cycleEntries.get(cycleId)!;
    const sorted = [...list].sort((a, b) => {
      const delta = (a.taskVersion ?? 0) - (b.taskVersion ?? 0);
      if (delta !== 0) return delta;
      return `${a.taskId}|${a.objectiveId ?? ""}|${a.variantKey}`.localeCompare(
        `${b.taskId}|${b.objectiveId ?? ""}|${b.variantKey}`,
      );
    });
    const first = sorted[0]!;
    const versionsSet = new Set(sorted.map((item) => item.taskVersion));
    result.set(cycleId, {
      taskId: first.taskId,
      objectiveId: first.objectiveId,
      objectiveVersion: 1,
      variantKey: first.variantKey,
      taskVersion: versionsSet.size === 1 ? first.taskVersion : null,
    });
  }
  return result;
}

function buildVersions(input: EconomicsInput, journal: NormalizedJournal): {
  versions: Map<string, VersionInfo>;
  metaByKey: Map<string, TaskVersionMeta>;
} {
  const metaByKey = buildVersionMetaLookup(journal);
  const keys = new Set<string>();
  for (const key of metaByKey.keys()) keys.add(key);
  for (const entry of journal.usage) {
    if (entry.taskId && entry.taskVersion !== null) keys.add(versionKey(entry.taskId, entry.taskVersion));
  }
  for (const entry of journal.manual) {
    if (entry.taskId && entry.taskVersion !== null) keys.add(versionKey(entry.taskId, entry.taskVersion));
  }
  for (const review of journal.reviews) keys.add(versionKey(review.taskId, review.taskVersion));

  const usageByVersion = new Map<string, NormalizedUsageEntry[]>();
  for (const entry of journal.usage) {
    if (!entry.taskId || entry.taskVersion === null) continue;
    const key = versionKey(entry.taskId, entry.taskVersion);
    const list = usageByVersion.get(key) ?? [];
    list.push(entry);
    usageByVersion.set(key, list);
  }
  const manualByVersion = new Map<string, NormalizedManualEntry[]>();
  for (const entry of journal.manual) {
    if (!entry.taskId || entry.taskVersion === null) continue;
    const key = versionKey(entry.taskId, entry.taskVersion);
    const list = manualByVersion.get(key) ?? [];
    list.push(entry);
    manualByVersion.set(key, list);
  }
  const reviewByVersion = new Map<string, NormalizedReview[]>();
  for (const review of journal.reviews) {
    const key = versionKey(review.taskId, review.taskVersion);
    const list = reviewByVersion.get(key) ?? [];
    list.push(review);
    reviewByVersion.set(key, list);
  }

  const versions = new Map<string, VersionInfo>();
  for (const key of [...keys].sort()) {
    const meta = metaByKey.get(key);
    const usage = usageByVersion.get(key) ?? [];
    const manual = manualByVersion.get(key) ?? [];
    const reviews = reviewByVersion.get(key) ?? [];
    const [taskIdPart, versionPart] = key.split("@");
    const taskId = meta?.taskId ?? taskIdPart ?? "";
    const taskVersion = meta?.taskVersion ?? Number(versionPart ?? "0");
    if (!taskId || !Number.isInteger(taskVersion) || taskVersion <= 0) continue;
    const objectiveCandidates = uniqSorted([
      meta?.objectiveId,
      ...reviews.map((item) => item.objectiveId),
      ...usage.map((item) => item.objectiveId),
      ...manual.map((item) => item.objectiveId),
    ]);
    const objectiveId = objectiveCandidates[0] ?? null;
    const objectiveVersions = [
      meta?.objectiveVersion,
      ...reviews.map((item) => item.objectiveVersion),
      ...usage.map((item) => item.objectiveVersion),
      ...manual.map((item) => item.objectiveVersion),
    ].filter((item): item is number => typeof item === "number" && Number.isInteger(item) && item > 0);
    const objectiveVersion = objectiveVersions.length > 0 ? Math.max(...objectiveVersions) : 1;
    const variantCandidates = uniqSorted([
      variantKeyFromMeta(meta, taskId),
      ...usage.map((item) => item.variantKey),
      ...manual.map((item) => item.variantKey),
    ]);
    const variantKey = variantCandidates[0] ?? `${taskId}::default`;
    const professionIds = uniqSorted([
      meta?.professionId,
      ...usage.flatMap((item) => item.professionIds),
      ...manual.flatMap((item) => item.professionIds),
      ...reviews.map((item) => item.professionId),
    ]);
    const latestReview = journal.latestReviews.get(key) ?? null;
    const explicitAccepted = meta?.accepted === true;
    const accepted = latestReview
      ? latestReview.verdict === "accept_pilot" && latestReview.independent !== false
      : explicitAccepted;
    const changeType: ChangeType =
      meta?.changeType ??
      (taskVersion > 1 || usage.some((item) => item.changeType === "update") ? "update" : "initial_fill");
    versions.set(key, {
      key,
      taskId,
      taskVersion,
      objectiveId,
      objectiveVersion,
      objectiveKey: objectiveId ? `${objectiveId}@${objectiveVersion}` : null,
      variantKey,
      variantRole: "unknown",
      professionIds,
      cycleId: meta?.cycleId ?? usage[0]?.cycleId ?? manual[0]?.cycleId ?? latestReview?.cycleId ?? null,
      accepted,
      latestVerdict: latestReview?.verdict ?? null,
      latestReviewKind: latestReview?.reviewKind ?? null,
      acceptedAt: accepted ? (latestReview?.reviewedAt ?? null) : null,
      changeType,
    });
  }
  return { versions, metaByKey };
}

function assignVariantRoles(versions: Map<string, VersionInfo>, journal: NormalizedJournal): {
  variantRoleByKey: Map<string, VariantRole>;
  variantKeysByTask: Map<string, string[]>;
} {
  const variantKeysByTask = new Map<string, string[]>();
  for (const version of versions.values()) {
    const list = variantKeysByTask.get(version.taskId) ?? [];
    if (!list.includes(version.variantKey)) list.push(version.variantKey);
    variantKeysByTask.set(version.taskId, list);
  }
  for (const list of variantKeysByTask.values()) list.sort();
  const explicit = new Map<string, Set<VariantRole>>();
  const addExplicit = (taskId: string | null, variantKey: string | null, role: VariantRole): void => {
    if (!taskId || !variantKey || role === "unknown") return;
    const key = `${taskId}|${variantKey}`;
    const set = explicit.get(key) ?? new Set<VariantRole>();
    set.add(role);
    explicit.set(key, set);
  };
  for (const meta of journal.taskVersionMeta.values()) {
    addExplicit(meta.taskId, variantKeyFromMeta(meta, meta.taskId), meta.variantRole ?? "unknown");
  }
  for (const entry of journal.usage) addExplicit(entry.taskId, entry.variantKey, entry.variantRole);
  for (const entry of journal.manual) addExplicit(entry.taskId, entry.variantKey, entry.variantRole);

  const variantRoleByKey = new Map<string, VariantRole>();
  for (const [taskId, variantKeys] of variantKeysByTask.entries()) {
    variantKeys.forEach((variantKey, index) => {
      const roles = explicit.get(`${taskId}|${variantKey}`);
      let role: VariantRole;
      if (roles?.has("additional") && !roles.has("base")) role = "additional";
      else if (roles?.has("base") && !roles.has("additional")) role = "base";
      else role = index === 0 ? "base" : "additional";
      variantRoleByKey.set(`${taskId}|${variantKey}`, role);
    });
  }
  for (const version of versions.values()) {
    version.variantRole = variantRoleByKey.get(`${version.taskId}|${version.variantKey}`) ?? "base";
  }
  return { variantRoleByKey, variantKeysByTask };
}

function attributeEntry(
  entry: NormalizedUsageEntry | NormalizedManualEntry,
  versions: Map<string, VersionInfo>,
  variantRoleByKey: Map<string, VariantRole>,
  cycleAttribution: Map<string, CycleAttribution>,
  variantKeysByTask: Map<string, string[]>,
): EntryAttribution {
  const fallback = entry.cycleId ? cycleAttribution.get(entry.cycleId) : null;
  const taskId = entry.taskId ?? fallback?.taskId ?? null;
  const taskVersion = entry.taskVersion ?? (entry.taskId ? fallback?.taskVersion ?? null : null);
  const version =
    taskId && taskVersion !== null ? (versions.get(versionKey(taskId, taskVersion)) ?? null) : null;
  const objectiveId = entry.objectiveId ?? version?.objectiveId ?? fallback?.objectiveId ?? null;
  const objectiveVersion = entry.objectiveVersion ?? version?.objectiveVersion ?? fallback?.objectiveVersion ?? 1;
  const knownVariants = taskId ? (variantKeysByTask.get(taskId) ?? []) : [];
  let variantKey: string | null = null;
  if (taskId) {
    const candidates = [
      version?.variantKey,
      entry.variantKey,
      fallback?.variantKey,
      variantKeyFromEntry(entry, taskId),
      `${taskId}::default`,
    ].filter((item): item is string => Boolean(item));
    variantKey =
      candidates.find((item) => knownVariants.includes(item)) ?? candidates[0] ?? `${taskId}::default`;
  }
  const variantRole =
    (taskId && variantKey ? variantRoleByKey.get(`${taskId}|${variantKey}`) : undefined) ??
    version?.variantRole ??
    "unknown";
  const professionIds =
    entry.professionIds.length > 0 ? entry.professionIds : (version?.professionIds ?? []);
  const objectiveKey = objectiveId ? `${objectiveId}@${objectiveVersion}` : null;
  return {
    objectiveId,
    objectiveVersion,
    objectiveKey,
    taskId,
    taskVersion,
    variantKey,
    variantRole,
    professionIds,
    cycleId: entry.cycleId ?? version?.cycleId ?? null,
    changeType: entry.changeType,
    phase: entry.phase,
    versionKey: taskId && taskVersion !== null ? versionKey(taskId, taskVersion) : null,
    objectiveOnly: taskId === null && objectiveId !== null,
  };
}

export function buildAttribution(input: EconomicsInput, journal: NormalizedJournal): Attribution {
  const { versions } = buildVersions(input, journal);
  const { variantRoleByKey, variantKeysByTask } = assignVariantRoles(versions, journal);
  const cycleAttribution = buildCycleAttribution(journal, versions);

  const activeAcceptedByVariant = new Map<string, VersionInfo>();
  for (const version of [...versions.values()].sort((a, b) =>
    `${a.taskId}@${a.taskVersion}`.localeCompare(`${b.taskId}@${b.taskVersion}`),
  )) {
    if (!version.accepted) continue;
    const existing = activeAcceptedByVariant.get(version.variantKey);
    if (!existing || version.taskVersion > existing.taskVersion) {
      activeAcceptedByVariant.set(version.variantKey, version);
    }
  }
  const activeAcceptedVersions = [...activeAcceptedByVariant.values()].sort((a, b) =>
    `${a.taskId}@${a.variantKey}@${a.taskVersion}`.localeCompare(
      `${b.taskId}@${b.variantKey}@${b.taskVersion}`,
    ),
  );
  const acceptedTaskIds = uniqSorted(activeAcceptedVersions.map((item) => item.taskId));
  const acceptedObjectiveKeySet = new Set<string>();
  for (const version of activeAcceptedVersions) {
    if (version.objectiveKey) acceptedObjectiveKeySet.add(version.objectiveKey);
  }
  for (const item of input.acceptedObjectives ?? []) {
    acceptedObjectiveKeySet.add(`${item.objectiveId}@${item.version ?? 1}`);
  }
  const acceptedObjectiveKeys = [...acceptedObjectiveKeySet].sort();

  const usage = journal.usage.map((entry) => ({
    entry,
    attr: attributeEntry(entry, versions, variantRoleByKey, cycleAttribution, variantKeysByTask),
  }));
  const manual = journal.manual.map((entry) => ({
    entry,
    attr: attributeEntry(entry, versions, variantRoleByKey, cycleAttribution, variantKeysByTask),
  }));

  const deviationVersionKeys = new Set<string>();
  for (const version of versions.values()) {
    if (
      version.latestVerdict === "revise" ||
      version.latestVerdict === "reject" ||
      version.latestVerdict === "send_to_human"
    ) {
      deviationVersionKeys.add(version.key);
    }
  }
  const recheckReviews = journal.reviews.filter(
    (review) => review.reviewKind === "recheck" || review.reviewKind === "manual_edit_recheck",
  );
  const recheckReviewKeys = new Set<string>();
  for (const review of recheckReviews) {
    recheckReviewKeys.add(`${review.taskId}@${review.taskVersion}`);
  }

  return {
    versions,
    activeAcceptedVersions,
    activeAcceptedByVariant,
    acceptedTaskIds,
    acceptedObjectiveKeys,
    acceptedObjectiveKeySet,
    variantRoleByKey,
    variantKeysByTask,
    usage,
    manual,
    reviews: journal.reviews,
    deviationVersionKeys,
    recheckReviewCount: recheckReviews.length,
    recheckReviewKeys,
  };
}
