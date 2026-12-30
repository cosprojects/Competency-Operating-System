import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import path from "node:path";

export interface TrackedSnapshot {
  modelVersion: string;
  competenciesVersion: string;
  registryVersion: string;
  reviewVersion: string;
  releaseId: string;
  releaseStatus: string;
  hashes: {
    releaseManifest: string;
    modelCompetencies: string;
    matrixCompetencies: string;
    catalog: string;
    registry: string;
    sourceReview: string;
  };
}

export interface RegistrySource {
  id: string;
  title: string;
  url: string;
  finalUrl?: string;
  status: string;
  discoveryOnly?: boolean;
  access?: string;
  authority?: string;
  lastChecked?: string;
  license?: string;
  professionIds?: string[];
  summary?: string;
}

export interface SourceReviewRow {
  professionId?: string;
  competencyId: string;
  sourceId: string;
  decision: string;
  reason?: string;
  reviewedBy?: string;
  reviewedAt?: string;
}

export interface DedupedReviewPair {
  competencyId: string;
  sourceId: string;
  decisions: string[];
  acceptedRows: number;
  excludedRows: number;
  conflict: boolean;
  provenance: Array<{ reviewedBy?: string; reviewedAt?: string; decision: string; count: number }>;
}

export interface SourceAuthority {
  registryVersion: string;
  reviewVersion: string;
  sources: Map<string, RegistrySource>;
  review: {
    pairs: Map<string, DedupedReviewPair>;
    duplicateGroups: Array<{ key: string; rows: number; provenance: DedupedReviewPair["provenance"] }>;
    conflicts: DedupedReviewPair[];
  };
  knownIds: Set<string>;
  professions: Set<string>;
}

const MODEL_DIR = "src/methodology/v1/competency/model";

async function readJsonFile<T>(root: string, relativePath: string): Promise<{ value: T; hash: string; raw: string }> {
  const raw = await readFile(path.join(root, relativePath), "utf8");
  const hash = createHash("sha256").update(raw).digest("hex");
  return { value: JSON.parse(raw) as T, hash, raw };
}

export async function loadTrackedSnapshot(root: string): Promise<TrackedSnapshot> {
  const manifest = await readJsonFile<{ releaseId: string; status: string }>(root, "release/beta-1.json");
  const model = await readJsonFile<{ modelVersion: string }>(root, `${MODEL_DIR}/competencies.json`);
  const matrix = await readJsonFile<{ competenciesVersion: string }>(root, "src/methodology/v1/matrix/content/competencies.json");
  const catalog = await readJsonFile<{ catalogVersion: string }>(root, "src/methodology/v1/competency/catalog/it.json");
  const registry = await readJsonFile<{ registryVersion: string }>(root, "src/methodology/v1/learning-sources/registry.json");
  const review = await readJsonFile<{ reviewVersion: string }>(root, "release/beta-1-source-review.json");
  return {
    modelVersion: model.value.modelVersion,
    competenciesVersion: matrix.value.competenciesVersion,
    registryVersion: registry.value.registryVersion,
    reviewVersion: review.value.reviewVersion,
    releaseId: manifest.value.releaseId,
    releaseStatus: manifest.value.status,
    hashes: {
      releaseManifest: manifest.hash,
      modelCompetencies: model.hash,
      matrixCompetencies: matrix.hash,
      catalog: catalog.hash,
      registry: registry.hash,
      sourceReview: review.hash,
    },
  };
}

export function normalizeSourceReviewDecisions(rows: SourceReviewRow[]): SourceAuthority["review"] {
  const groups = new Map<string, { competencyId: string; sourceId: string; decision: string; rows: number; by: Map<string, { reviewedBy?: string; reviewedAt?: string; decision: string; count: number }> }>();
  for (const row of rows) {
    const key = `${row.competencyId}|${row.sourceId}|${row.decision}`;
    let group = groups.get(key);
    if (!group) {
      group = { competencyId: row.competencyId, sourceId: row.sourceId, decision: row.decision, rows: 0, by: new Map() };
      groups.set(key, group);
    }
    group.rows += 1;
    const provenanceKey = `${row.reviewedBy ?? "unknown"}|${row.reviewedAt ?? "unknown"}`;
    const provenance = group.by.get(provenanceKey);
    if (provenance) provenance.count += 1;
    else group.by.set(provenanceKey, { reviewedBy: row.reviewedBy, reviewedAt: row.reviewedAt, decision: row.decision, count: 1 });
  }

  const pairs = new Map<string, DedupedReviewPair>();
  const duplicateGroups: SourceAuthority["review"]["duplicateGroups"] = [];
  for (const group of groups.values()) {
    const pairKey = `${group.competencyId}|${group.sourceId}`;
    let pair = pairs.get(pairKey);
    if (!pair) {
      pair = {
        competencyId: group.competencyId,
        sourceId: group.sourceId,
        decisions: [],
        acceptedRows: 0,
        excludedRows: 0,
        conflict: false,
        provenance: [],
      };
      pairs.set(pairKey, pair);
    }
    if (!pair.decisions.includes(group.decision)) pair.decisions.push(group.decision);
    if (group.decision === "accepted") pair.acceptedRows += group.rows;
    if (group.decision === "excluded") pair.excludedRows += group.rows;
    const provenance = [...group.by.values()];
    pair.provenance.push(...provenance);
    if (group.rows > 1) {
      duplicateGroups.push({ key: `${pairKey}|${group.decision}`, rows: group.rows, provenance });
    }
  }
  for (const pair of pairs.values()) {
    pair.conflict = pair.decisions.includes("accepted") && pair.decisions.includes("excluded");
  }
  const conflicts = [...pairs.values()].filter((pair) => pair.conflict);
  return { pairs, duplicateGroups, conflicts };
}

export async function loadSourceAuthority(root: string): Promise<SourceAuthority> {
  const registry = await readJsonFile<{ registryVersion: string; sources: RegistrySource[] }>(
    root,
    "src/methodology/v1/learning-sources/registry.json",
  );
  const review = await readJsonFile<{ reviewVersion: string; decisions: SourceReviewRow[] }>(
    root,
    "release/beta-1-source-review.json",
  );
  const catalog = await readJsonFile<{ tags?: Array<{ id?: string }>; blocks?: Array<{ id?: string }> }>(
    root,
    "src/methodology/v1/competency/catalog/it.json",
  );
  const model = await readJsonFile<{ competencies?: Array<{ id?: string }> }>(root, `${MODEL_DIR}/competencies.json`);
  const manifest = await readJsonFile<{ professionIds?: string[] }>(root, "release/beta-1.json");
  const identities = await readJsonFile<{ professionIds?: string[] }>(
    root,
    "src/methodology/v1/competency/model/professions.json",
  ).catch(() => ({ value: { professionIds: [] as string[] }, hash: "", raw: "" }));
  const knownIds = new Set<string>();
  for (const block of catalog.value.blocks ?? []) if (block.id) knownIds.add(block.id);
  for (const tag of catalog.value.tags ?? []) if (tag.id) knownIds.add(tag.id);
  for (const competency of model.value.competencies ?? []) if (competency.id) knownIds.add(competency.id);
  const professions = new Set<string>([
    ...(manifest.value.professionIds ?? []),
    ...(identities.value.professionIds ?? []),
  ]);
  const sources = new Map<string, RegistrySource>();
  for (const source of registry.value.sources ?? []) sources.set(source.id, source);
  return {
    registryVersion: registry.value.registryVersion,
    reviewVersion: review.value.reviewVersion,
    sources,
    review: normalizeSourceReviewDecisions(review.value.decisions ?? []),
    knownIds,
    professions,
  };
}
