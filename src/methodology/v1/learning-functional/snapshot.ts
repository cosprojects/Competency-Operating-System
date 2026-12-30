/**
 * DS-10.1 · F0. Локальный снимок метаданных темы без сетевых вызовов.
 * Снимок читает версионированные файлы репозитория и сверяет их с канвасом.
 * Публичный JSON не заменяет реестр происхождения: реестр и решения читаются отдельно.
 */
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import path from "node:path";

export const FUNCTIONAL_TOPIC = Object.freeze({
  professionId: "it.uxui",
  professionSlug: "uxui",
  competencyId: "ux-user-flows",
  blockId: "comp_e4f2ab2892c2",
  title: "Пользовательские сценарии и флоу",
  previousTopic: "ux-information-architecture",
  nextTopic: "ux-requirements",
});

export interface ElementSnapshot {
  id: string;
  kind: "knowledge" | "skill";
  title: string;
  order: number;
  guideStatus: string | null;
  guideSections: number;
  guideCompetencyTitle: string | null;
  guideLinkCount: number;
}

export interface GuideLink {
  elementId: string;
  title: string;
  url: string;
  normalizedUrl: string;
  lang: string | null;
}

export interface MaterialSnapshot {
  id: string;
  title: string;
  url: string;
  reviewStatus: string;
  registryStatus: string | null;
  registryActive: boolean;
  acceptedForCompetency: boolean;
  decisionConflict: boolean;
}

export interface ReviewPairSnapshot {
  competencyId: string;
  sourceId: string;
  decisions: string[];
  rows: number;
  conflict: boolean;
}

export interface TopicSnapshot {
  kind: "local_metadata_report" | "synthetic_isolated";
  synthetic: boolean;
  countsInRealCoverage: boolean;
  root: string;
  versions: Record<string, string | null>;
  hashes: Record<string, string>;
  profession: { id: string; slug: string; title: string };
  topic: {
    competencyId: string;
    blockId: string;
    title: string;
    previousTopic: string | null;
    nextTopic: string | null;
  };
  elements: ElementSnapshot[];
  guides: {
    total: number;
    withOkGuide: number;
    byId: Record<string, { status: string | null; sections: number; title: string | null }>;
  };
  canvas: {
    materials: MaterialSnapshot[];
    materialsTotal: number;
    activeAccepted: number;
    needsConfirmation: string[];
    guideLinksTotal: number;
    guideLinksUnique: number;
    registryMatches: string[];
    reviewRows: number;
    reviewPairs: ReviewPairSnapshot[];
    activeAcceptedPairs: number;
  };
  facts: {
    assignment: string;
    sourceOfTruth: string[];
    boundaries: string[];
  };
  gaps: Array<{ code: string; subject: string; message: string }>;
}

export interface F0Acceptance {
  expected: {
    uniqueElements: number;
    guides: number;
    activeAcceptedPairs: number;
    needsConfirmation: number;
    guideLinksTotal: number;
    guideLinksUnique: number;
    registryMatches: number;
  };
  actual: F0Acceptance["expected"];
  matches: Record<keyof F0Acceptance["expected"], boolean>;
  differences: string[];
  ok: boolean;
}

function sha256(raw: string): string {
  return createHash("sha256").update(raw).digest("hex");
}

async function readJson(root: string, relative: string): Promise<{ value: any; hash: string }> {
  const raw = await readFile(path.join(root, relative), "utf8");
  return { value: JSON.parse(raw), hash: sha256(raw) };
}

/**
 * Нормализация из документа 19: убрать фрагмент и конечную косую черту.
 * Хост и схема сравниваются без изменений, чтобы не скрывать опечатки.
 */
export function normalizeUrlForRegistry(value: string): string {
  try {
    const url = new URL(value.trim());
    url.hash = "";
    return url.toString().replace(/\/$/, "");
  } catch {
    return value.trim().replace(/#.*$/, "").replace(/\/$/, "");
  }
}

export async function buildLocalTopicSnapshot(root: string): Promise<TopicSnapshot> {
  const [model, modelTracked, catalog, guides, registry, review, canvas, manifest, matrix] = await Promise.all([
    readJson(root, "src/methodology/v1/competency/model/profession-competencies/uxui.json"),
    readJson(root, "src/methodology/v1/competency/model/competencies.json"),
    readJson(root, "src/methodology/v1/competency/catalog/it.json"),
    readJson(root, "src/methodology/v1/guides/content/it.json"),
    readJson(root, "src/methodology/v1/learning-sources/registry.json"),
    readJson(root, "release/beta-1-source-review.json"),
    readJson(root, "apps/web/src/content/generated/beta-1.json"),
    readJson(root, "release/beta-1.json"),
    readJson(root, "src/methodology/v1/matrix/content/competencies.json"),
  ]);
  return buildSnapshotFromValues({
    root,
    kind: "local_metadata_report",
    synthetic: false,
    versions: {
      modelVersion: String(modelTracked.value.modelVersion ?? ""),
      competenciesVersion: String(matrix.value.competenciesVersion ?? ""),
      catalogVersion: String(catalog.value.catalogVersion ?? ""),
      guidesVersion: String(guides.value.guidesVersion ?? ""),
      registryVersion: String(registry.value.registryVersion ?? ""),
      reviewVersion: String(review.value.reviewVersion ?? ""),
      releaseId: String(manifest.value.releaseId ?? ""),
    },
    hashes: {
      professionModel: model.hash,
      modelCompetencies: modelTracked.hash,
      catalog: catalog.hash,
      guides: guides.hash,
      registry: registry.hash,
      sourceReview: review.hash,
      canvas: canvas.hash,
      releaseManifest: manifest.hash,
      matrix: matrix.hash,
    },
    model: model.value,
    catalog: catalog.value,
    guides: guides.value,
    registry: registry.value,
    review: review.value,
    canvas: canvas.value,
  });
}

export function buildSnapshotFromValues(params: {
  root: string;
  kind: TopicSnapshot["kind"];
  synthetic: boolean;
  versions: Record<string, string | null>;
  hashes: Record<string, string>;
  model: any;
  catalog: any;
  guides: any;
  registry: any;
  review: any;
  canvas: any;
  competencyId?: string;
  blockId?: string;
  previousTopic?: string | null;
  nextTopic?: string | null;
}): TopicSnapshot {
  const professionId = FUNCTIONAL_TOPIC.professionId;
  const competencyId = params.competencyId ?? FUNCTIONAL_TOPIC.competencyId;
  const blockId = params.blockId ?? FUNCTIONAL_TOPIC.blockId;
  const synthetic = params.synthetic;
  const professionModel = params.model.competencies?.find
    ? params.model
    : Array.isArray(params.model.professions)
      ? params.model.professions.find((item: any) => item.professionId === professionId)
      : params.model;
  const modelCompetencies: any[] = professionModel?.competencies ?? [];
  const modelIndex = modelCompetencies.findIndex((item) => item.competencyId === competencyId);
  const previousTopic =
    params.previousTopic !== undefined
      ? params.previousTopic
      : modelIndex > 0
        ? modelCompetencies[modelIndex - 1]?.competencyId ?? null
        : null;
  const nextTopic =
    params.nextTopic !== undefined
      ? params.nextTopic
      : modelIndex >= 0 && modelIndex < modelCompetencies.length - 1
        ? modelCompetencies[modelIndex + 1]?.competencyId ?? null
        : null;

  const canvasProfession = (params.canvas.professions ?? []).find((item: any) => item.id === professionId) ?? {
    id: professionId,
    slug: FUNCTIONAL_TOPIC.professionSlug,
    title: professionId,
    sections: [],
  };
  let canvasCompetency: any = null;
  for (const section of canvasProfession.sections ?? []) {
    for (const item of section.competencies ?? []) {
      if (item.id === competencyId) canvasCompetency = item;
    }
  }
  if (!canvasCompetency && synthetic) {
    canvasCompetency = {
      id: competencyId,
      title: params.catalog?.block?.title ?? "Синтетическая тема",
      knowledge: [],
      skills: [],
      sources: [],
    };
  }
  const knowledge: any[] = canvasCompetency?.knowledge ?? [];
  const skills: any[] = canvasCompetency?.skills ?? [];
  const elementsRaw = [
    ...knowledge.map((item, index) => ({ ...item, kind: "knowledge" as const, order: index + 1 })),
    ...skills.map((item, index) => ({ ...item, kind: "skill" as const, order: knowledge.length + index + 1 })),
  ];

  const guideItems: Record<string, any> = params.guides?.items ?? params.guides ?? {};
  const guideLinks: GuideLink[] = [];
  const elements: ElementSnapshot[] = elementsRaw.map((item) => {
    const guide = guideItems[item.id] ?? null;
    const sources: any[] = guide?.sources ?? [];
    for (const source of sources) {
      if (typeof source?.url === "string" && source.url.trim()) {
        guideLinks.push({
          elementId: item.id,
          title: String(source.title ?? ""),
          url: source.url,
          normalizedUrl: normalizeUrlForRegistry(source.url),
          lang: source.lang ?? null,
        });
      }
    }
    return {
      id: item.id,
      kind: item.kind,
      title: String(item.title ?? guide?.title ?? item.id),
      order: item.order,
      guideStatus: guide?.status ?? null,
      guideSections: Array.isArray(guide?.sections) ? guide.sections.length : 0,
      guideCompetencyTitle: guide?.competencyTitle ?? null,
      guideLinkCount: sources.length,
    };
  });

  const registrySources: any[] = params.registry?.sources ?? [];
  const registryIndex = new Map<string, any>(registrySources.map((item) => [item.id, item]));
  const normalizedRegistryUrls = new Set<string>();
  for (const source of registrySources) {
    for (const value of [source.url, source.finalUrl]) {
      if (typeof value === "string" && value.trim()) normalizedRegistryUrls.add(normalizeUrlForRegistry(value));
    }
  }
  const uniqueGuideUrls = [...new Set(guideLinks.map((item) => item.normalizedUrl))];
  const registryMatches = uniqueGuideUrls.filter((url) => normalizedRegistryUrls.has(url));

  const decisions: any[] = params.review?.decisions ?? [];
  const reviewRows = decisions.filter((row) => row.competencyId === competencyId);
  const pairMap = new Map<string, { decisions: Set<string>; rows: number }>();
  for (const row of reviewRows) {
    const key = `${row.competencyId}|${row.sourceId}`;
    const entry = pairMap.get(key) ?? { decisions: new Set<string>(), rows: 0 };
    entry.rows += 1;
    entry.decisions.add(row.decision);
    pairMap.set(key, entry);
  }
  const reviewPairs: ReviewPairSnapshot[] = [...pairMap.entries()]
    .map(([key, value]) => {
      const [pairCompetency, sourceId] = key.split("|");
      const list = [...value.decisions].sort();
      return {
        competencyId: pairCompetency!,
        sourceId: sourceId!,
        decisions: list,
        rows: value.rows,
        conflict: list.includes("accepted") && list.includes("excluded"),
      };
    })
    .sort((a, b) => a.sourceId.localeCompare(b.sourceId));
  const pairBySource = new Map(reviewPairs.map((pair) => [pair.sourceId, pair]));

  const materials: MaterialSnapshot[] = (canvasCompetency?.sources ?? []).map((source: any) => {
    const registry = registryIndex.get(source.id) ?? null;
    const pair = pairBySource.get(source.id);
    const reviewStatus = String(source.reviewStatus ?? "not_marked");
    const acceptedForCompetency = Boolean(
      registry &&
        registry.status === "active" &&
        !registry.discoveryOnly &&
        pair?.decisions.includes("accepted") &&
        !pair.conflict,
    );
    return {
      id: source.id,
      title: String(source.title ?? source.id),
      url: String(source.url ?? ""),
      reviewStatus,
      registryStatus: registry ? String(registry.status) : null,
      registryActive: Boolean(registry && registry.status === "active" && !registry.discoveryOnly),
      acceptedForCompetency,
      decisionConflict: Boolean(pair?.conflict),
    };
  });
  const needsConfirmation = materials
    .filter((item) => item.reviewStatus === "needs_confirmation" || !item.acceptedForCompetency)
    .map((item) => item.id);
  const activeAccepted = materials.filter((item) => item.acceptedForCompetency).length;
  const activeAcceptedPairs = reviewPairs.filter(
    (pair) => !pair.conflict && pair.decisions.includes("accepted"),
  ).length;

  const gaps: TopicSnapshot["gaps"] = [];
  for (const element of elements) {
    if (!element.guideStatus || element.guideStatus !== "ok") {
      gaps.push({
        code: "GUIDE_MISSING",
        subject: element.id,
        message: `Нет разбора status=ok для ${element.id}`,
      });
    }
  }
  for (const material of materials) {
    if (material.reviewStatus === "needs_confirmation") {
      gaps.push({
        code: "MATERIAL_NEEDS_CONFIRMATION",
        subject: material.id,
        message: "Материал канваса требует подтверждения связи/языка/содержания",
      });
    }
  }
  if (synthetic) {
    gaps.push({
      code: "SYNTHETIC_NOT_FACTUAL",
      subject: competencyId,
      message: "Синтетические основания нельзя засчитывать в фактическое покрытие",
    });
  }

  return {
    kind: params.kind,
    synthetic,
    countsInRealCoverage: !synthetic,
    root: params.root,
    versions: params.versions,
    hashes: params.hashes,
    profession: {
      id: canvasProfession.id ?? professionId,
      slug: canvasProfession.slug ?? FUNCTIONAL_TOPIC.professionSlug,
      title: canvasProfession.title ?? professionId,
    },
    topic: {
      competencyId,
      blockId,
      title: canvasCompetency?.title ?? params.catalog?.block?.title ?? competencyId,
      previousTopic,
      nextTopic,
    },
    elements,
    guides: {
      total: elements.length,
      withOkGuide: elements.filter((item) => item.guideStatus === "ok").length,
      byId: Object.fromEntries(
        elements.map((item) => [
          item.id,
          { status: item.guideStatus, sections: item.guideSections, title: item.guideCompetencyTitle },
        ]),
      ),
    },
    canvas: {
      materials,
      materialsTotal: materials.length,
      activeAccepted,
      needsConfirmation,
      guideLinksTotal: guideLinks.length,
      guideLinksUnique: uniqueGuideUrls.length,
      registryMatches,
      reviewRows: reviewRows.length,
      reviewPairs,
      activeAcceptedPairs,
    },
    facts: {
      assignment:
        "Локальный отчёт по версионированным метаданным it.uxui / ux-user-flows; внешние запросы не выполнялись.",
      sourceOfTruth: [
        "src/methodology/v1/competency/model/profession-competencies/uxui.json",
        "src/methodology/v1/competency/catalog/it.json",
        "src/methodology/v1/matrix/content/competencies.json",
        "src/methodology/v1/guides/content/it.json",
        "src/methodology/v1/learning-sources/registry.json",
        "release/beta-1-source-review.json",
        "apps/web/src/content/generated/beta-1.json (сверка канваса)",
      ],
      boundaries: [
        "Статус accepted подтверждает связь с темой, но не пригодность конкретного фрагмента для утверждения.",
        "Ссылки разборов проверены только по строкам адресов, без внешних перенаправлений и содержания.",
        "Один учебный кейс возврата не подтверждает уровень 3 (нужно два примера).",
      ],
    },
    gaps,
  };
}

/** Изолированный синтетический случай: другой состав, порядок и отрицательная ветка. */
export function buildSyntheticTopicSnapshot(options: { negative?: boolean } = {}): TopicSnapshot {
  const negative = Boolean(options.negative);
  const knowledge = negative
    ? [{ id: "syn_tag_k1", title: "Синтетическое знание 1" }]
    : [
        { id: "syn_tag_k2", title: "Синтетическое знание 2" },
        { id: "syn_tag_k1", title: "Синтетическое знание 1" },
      ];
  const skills = negative
    ? []
    : [{ id: "syn_tag_s1", title: "Синтетический навык 1" }];
  const canvasSources = negative
    ? [{ id: "syn_material_missing", title: "Синтетический материал без подтверждения", url: "https://example.invalid/missing", reviewStatus: "needs_confirmation" }]
    : [
        { id: "syn_material_ok", title: "Синтетический допущенный материал", url: "https://example.invalid/ok", reviewStatus: "confirmed" },
        { id: "syn_material_wait", title: "Синтетический неподтверждённый материал", url: "https://example.invalid/wait", reviewStatus: "needs_confirmation" },
      ];
  const guideItems: Record<string, any> = {};
  if (!negative) {
    guideItems.syn_tag_k1 = {
      id: "syn_tag_k1",
      title: "Синтетическое знание 1",
      kind: "knowledge",
      status: "ok",
      competencyTitle: "Синтетическая тема",
      sections: [{ title: "Принцип" }, { title: "Пример" }],
      sources: [{ title: "Синтетический разбор", url: "https://example.invalid/ok", lang: "ru" }],
    };
    guideItems.syn_tag_k2 = {
      id: "syn_tag_k2",
      title: "Синтетическое знание 2",
      kind: "knowledge",
      status: "ok",
      competencyTitle: "Синтетическая тема",
      sections: [{ title: "Принцип" }],
      sources: [{ title: "Синтетический разбор 2", url: "https://example.invalid/doc2", lang: "ru" }],
    };
    guideItems.syn_tag_s1 = {
      id: "syn_tag_s1",
      title: "Синтетический навык 1",
      kind: "skill",
      status: "ok",
      competencyTitle: "Синтетическая тема",
      sections: [{ title: "Действие" }],
      sources: [{ title: "Синтетический разбор 3", url: "https://example.invalid/doc3#fragment", lang: "ru" }],
    };
  }
  return buildSnapshotFromValues({
    root: "synthetic://isolated",
    kind: "synthetic_isolated",
    synthetic: true,
    versions: {
      modelVersion: "synthetic-model-1",
      competenciesVersion: "synthetic-matrix-1",
      catalogVersion: "synthetic-catalog-1",
      guidesVersion: "synthetic-guides-1",
      registryVersion: "synthetic-registry-1",
      reviewVersion: "synthetic-review-1",
      releaseId: "synthetic-release",
    },
    hashes: { synthetic: sha256(`synthetic-${negative ? "negative" : "positive"}`) },
    model: {
      professionId: "synthetic.demo",
      competencies: [
        { competencyId: "syn-topic", order: 1 },
        { competencyId: "syn-next", order: 2 },
      ],
    },
    catalog: { block: { title: "Синтетическая тема" } },
    guides: { items: guideItems },
    registry: {
      sources: negative
        ? []
        : [
            { id: "syn_material_ok", url: "https://example.invalid/ok/", status: "active" },
            { id: "syn_material_wait", url: "https://example.invalid/wait", status: "active" },
          ],
    },
    review: {
      decisions: negative
        ? []
        : [
            { competencyId: "syn-topic", sourceId: "syn_material_ok", decision: "accepted" },
            { competencyId: "syn-topic", sourceId: "syn_material_wait", decision: "accepted" },
          ],
    },
    canvas: {
      professions: [
        {
          id: "it.uxui",
          slug: "uxui",
          title: "Синтетическая профессия",
          sections: [{ competencies: [{ id: "syn-topic", title: "Синтетическая тема", knowledge, skills, sources: canvasSources }] }],
        },
      ],
    },
    competencyId: "syn-topic",
    blockId: "syn_block",
    previousTopic: null,
    nextTopic: "syn-next",
  });
}

export async function evaluateF0Acceptance(root: string): Promise<{
  snapshot: TopicSnapshot;
  acceptance: F0Acceptance;
  synthetic: TopicSnapshot;
}> {
  const snapshot = await buildLocalTopicSnapshot(root);
  const expected: F0Acceptance["expected"] = {
    uniqueElements: 8,
    guides: 8,
    activeAcceptedPairs: 6,
    needsConfirmation: 2,
    guideLinksTotal: 15,
    guideLinksUnique: 14,
    registryMatches: 0,
  };
  const actual: F0Acceptance["expected"] = {
    uniqueElements: new Set(snapshot.elements.map((item) => item.id)).size,
    guides: snapshot.guides.withOkGuide,
    activeAcceptedPairs: snapshot.canvas.activeAcceptedPairs,
    needsConfirmation: snapshot.canvas.needsConfirmation.length,
    guideLinksTotal: snapshot.canvas.guideLinksTotal,
    guideLinksUnique: snapshot.canvas.guideLinksUnique,
    registryMatches: snapshot.canvas.registryMatches.length,
  };
  const matches = Object.fromEntries(
    Object.keys(expected).map((key) => [key, expected[key as keyof typeof expected] === actual[key as keyof typeof actual]]),
  ) as F0Acceptance["matches"];
  const differences = Object.entries(matches)
    .filter(([, value]) => !value)
    .map(([key]) => `${key}: ожидалось ${expected[key as keyof typeof expected]}, фактически ${actual[key as keyof typeof actual]}`);
  return {
    snapshot,
    acceptance: {
      expected,
      actual,
      matches,
      differences,
      ok: differences.length === 0,
    },
    synthetic: buildSyntheticTopicSnapshot({ negative: false }),
  };
}
