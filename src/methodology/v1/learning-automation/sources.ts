import type { AllowedSourceInput, LearningInput } from "./schemas.ts";
import type { BlockingReasonCode } from "./constants.ts";
import type { SourceAuthority } from "./tracked.ts";

export interface SourceFilterIssue {
  sourceId: string;
  reasons: BlockingReasonCode[];
  messages: string[];
}

export interface SourceFilterResult {
  accepted: AllowedSourceInput[];
  issues: SourceFilterIssue[];
  blockingReasons: BlockingReasonCode[];
  searchRequest: boolean;
  duplicates?: Array<{ sourceId: string; conflict: boolean; reason: string }>;
}

function normalizeUrl(value: string): string {
  try {
    const url = new URL(value);
    url.hash = "";
    return url.toString().replace(/\/$/, "");
  } catch {
    return value.trim();
  }
}

export function filterAllowedSources(params: {
  sources: AllowedSourceInput[];
  competencyId: string;
  authority: SourceAuthority;
}): SourceFilterResult {
  const issues: SourceFilterIssue[] = [];
  const accepted: AllowedSourceInput[] = [];
  const seen = new Set<string>();
  const seenSources = new Map<string, string>();
  const duplicates: Array<{ sourceId: string; conflict: boolean; reason: string }> = [];
  const allReasons = new Set<BlockingReasonCode>();

  for (const source of params.sources) {
    const canonical = JSON.stringify({
      sourceId: source.sourceId,
      url: normalizeUrl(source.url),
      status: source.status,
      discoveryOnly: source.discoveryOnly,
      reviewDecision: source.reviewDecision,
      rights: source.rights,
      fragment: source.fragment,
    });
    if (seen.has(source.sourceId)) {
      const previous = seenSources.get(source.sourceId);
      if (previous !== canonical) {
        duplicates.push({ sourceId: source.sourceId, conflict: true, reason: "Повтор sourceId с другими данными" });
        issues.push({
          sourceId: source.sourceId,
          reasons: ["SRC_CONFLICT"],
          messages: ["Повтор sourceId с отличающимися URL/фрагментом/правами"],
        });
        allReasons.add("SRC_CONFLICT");
      } else {
        duplicates.push({ sourceId: source.sourceId, conflict: false, reason: "Идентичный дубль свёрнут" });
      }
      continue;
    }
    seen.add(source.sourceId);
    seenSources.set(source.sourceId, canonical);
    const reasons = new Set<BlockingReasonCode>();
    const messages: string[] = [];
    const registry = params.authority.sources.get(source.sourceId);

    if (!registry) {
      reasons.add("SRC_NOT_ALLOWED");
      messages.push("Источник не найден в реестре");
    } else {
      if (registry.discoveryOnly || source.discoveryOnly) {
        reasons.add("SRC_DISCOVERY_ONLY");
        messages.push("discoveryOnly-материал не является основанием");
      }
      if (registry.status !== "active" || source.status !== "active") {
        reasons.add("SRC_NOT_ALLOWED");
        messages.push("Источник не active");
      }
      const registryUrls = [registry.url, registry.finalUrl].filter(Boolean).map((url) => normalizeUrl(url as string));
      if (!registryUrls.includes(normalizeUrl(source.url))) {
        reasons.add("SRC_NOT_ALLOWED");
        messages.push("URL не совпадает с реестром");
      }
    }

    const pair = params.authority.review.pairs.get(`${params.competencyId}|${source.sourceId}`);
    if (pair?.conflict) {
      reasons.add("SRC_CONFLICT");
      messages.push("Конфликт accepted/excluded в source review");
    }
    const decisionMatches = source.reviewDecision === "accepted" && pair?.decisions.includes("accepted");
    if (!source.reviewDecision || source.reviewDecision !== "accepted" || !decisionMatches) {
      reasons.add("SRC_NO_ACCEPTED_DECISION");
      messages.push("Нет accepted-решения для компетенции");
    }

    const fragment = source.fragment;
    if (!fragment.quote || !fragment.locator || !fragment.retrievedAt || !fragment.supports) {
      reasons.add("SRC_NO_FRAGMENT");
      messages.push("Нет точного фрагмента: quote/locator/retrievedAt/supports");
    }
    if (source.rights.state === "missing") {
      reasons.add("RIGHTS_MISSING");
      messages.push("Не указано право использования");
    }
    if (reasons.size > 0) {
      issues.push({ sourceId: source.sourceId, reasons: [...reasons], messages });
      for (const reason of reasons) allReasons.add(reason);
      continue;
    }
    if (source.rights.state === "unconfirmed") {
      allReasons.add("RIGHTS_UNCONFIRMED");
    }
    accepted.push(source);
  }

  const searchRequest = accepted.length === 0;
  return {
    accepted,
    issues,
    blockingReasons: [...allReasons],
    searchRequest,
    duplicates,
  };
}

export function validateEvidenceAgainstAllowed(params: {
  input: LearningInput;
  accepted: AllowedSourceInput[];
  sourceEvidence: Array<{
    sourceId: string;
    url: string;
    quote: string | null;
    locator: string | null;
    retrievedAt: string | null;
    lastChecked: string | null;
    license: string | null;
    rightsState: "confirmed" | "unconfirmed" | "missing";
    reviewDecision: string;
    supports: string | null;
  }>;
}): { issues: string[]; reasons: BlockingReasonCode[] } {
  const issues: string[] = [];
  const reasons = new Set<BlockingReasonCode>();
  const allowedById = new Map(params.accepted.map((source) => [source.sourceId, source]));
  for (const evidence of params.sourceEvidence) {
    const allowed = allowedById.get(evidence.sourceId);
    if (!allowed) {
      issues.push(`Основание ${evidence.sourceId} не входит в разрешённые источники`);
      reasons.add("SRC_NOT_ALLOWED");
      continue;
    }
    if (normalizeUrl(evidence.url) !== normalizeUrl(allowed.url)) {
      issues.push(`URL основания ${evidence.sourceId} не совпадает со входом`);
      reasons.add("SRC_NOT_ALLOWED");
    }
    if (
      evidence.quote !== allowed.fragment.quote ||
      evidence.locator !== allowed.fragment.locator ||
      evidence.retrievedAt !== allowed.fragment.retrievedAt ||
      evidence.supports !== allowed.fragment.supports
    ) {
      issues.push(`Фрагмент основания ${evidence.sourceId} изменён или выдуман`);
      reasons.add("SRC_NO_FRAGMENT");
    }
    if (evidence.rightsState !== allowed.rights.state) {
      issues.push(`Права основания ${evidence.sourceId} не совпадают со входом`);
      reasons.add(evidence.rightsState === "confirmed" ? "SCHEMA_INVALID" : "RIGHTS_UNCONFIRMED");
    }
    if (evidence.reviewDecision !== allowed.reviewDecision) {
      issues.push(`Решение review для ${evidence.sourceId} не совпадает со входом`);
      reasons.add("SRC_NO_ACCEPTED_DECISION");
    }
    if (allowed.rights.state === "unconfirmed") reasons.add("RIGHTS_UNCONFIRMED");
  }
  return { issues, reasons: [...reasons] };
}
