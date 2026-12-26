import {
  cleanDescription,
  detectGradeHint,
  detectLanguage,
  extractHabrSkills,
  extractRequirementSegments,
  normalizeCompany,
  publishedDate,
  regionForCountry,
  stripContacts,
  vacancyDedupeHash,
  vacancyId,
} from "./normalize.ts";
import { findToolMentions, mapSegments, type AliasIndex } from "./lexicon.ts";
import type {
  MarketVacancy,
  RawMarketVacancy,
  RequirementSegment,
  ToolMention,
} from "./types.ts";

function segmentsFor(raw: RawMarketVacancy): Array<{ text: string; place: string }> {
  // HH already separates requirements and responsibilities from the job ad.
  if (raw.sourceId === "hh" && raw.completeness === "snippet") {
    return raw.description.replace(/([a-zа-я])\s*-\s*([a-zа-я])/gi, "$1-$2").split(/[;\n]+|(?<=[.!?])\s+/)
      .flatMap(sentence => sentence.split(/,\s+(?=[а-яa-z])/i))
      .map(text => text.trim()).filter(text => text.length >= 3)
      .map(text => ({ text: text.slice(0, 300), place: "snippet" }));
  }
  if (raw.sourceId === "habr") {
    const skills = extractHabrSkills(raw.description);
    if (skills.length > 0) return skills;
  }
  return extractRequirementSegments(raw.description);
}

export function mapRawVacancy(raw: RawMarketVacancy, index: AliasIndex): MarketVacancy {
  const description = stripContacts(cleanDescription(raw.description));
  const gradeHint = raw.gradeHint ?? detectGradeHint(raw.title, description);
  const segments = mapSegments(segmentsFor({ ...raw, description }), index);
  const toolMentions: ToolMention[] = [];
  const seenTools = new Set<string>();
  for (const title of findToolMentions(`${raw.title} ${description}`, index)) {
    if (seenTools.has(title)) continue;
    seenTools.add(title);
    toolMentions.push({
      title,
      matchedPhrase: title,
      sourceId: raw.sourceId,
      url: raw.url,
    });
  }

  return {
    id: vacancyId(raw.sourceId, raw.sourceVacancyId),
    sourceId: raw.sourceId,
    sourceVacancyId: raw.sourceVacancyId,
    url: raw.url,
    title: raw.title.replace(/\s+/g, " ").trim().slice(0, 200),
    ...(normalizeCompany(raw.company) ? { company: normalizeCompany(raw.company) } : {}),
    ...(publishedDate(raw.publishedAt) ? { publishedAt: publishedDate(raw.publishedAt) } : {}),
    ...(raw.country ? { country: raw.country } : {}),
    region: regionForCountry(raw.country),
    language: detectLanguage(`${raw.title} ${description}`),
    professionId: raw.professionId,
    descriptionCompleteness: raw.completeness ?? "full",
    segments,
    toolMentions,
    ...(gradeHint ? { gradeHint } : {}),
  };
}

/**
 * Одна вакансия — один голос. Дубли внутри одного источника и перепечатки
 * на разных площадках склеиваются по нормализованному заголовку, компании и
 * началу описания; берём самый полный текст.
 */
export function dedupeRawVacancies(vacancies: RawMarketVacancy[]): RawMarketVacancy[] {
  const byHash = new Map<string, RawMarketVacancy>();
  for (const vacancy of vacancies) {
    const hash = vacancyDedupeHash({
      title: vacancy.title,
      ...(vacancy.company ? { company: vacancy.company } : {}),
      description: vacancy.description,
    });
    const existing = byHash.get(vacancy.professionId + ":" + hash);
    if (!existing || vacancy.description.length > existing.description.length) {
      byHash.set(vacancy.professionId + ":" + hash, vacancy);
    }
  }
  return [...byHash.values()];
}

export function mapRawVacancies(vacancies: RawMarketVacancy[], index: AliasIndex): MarketVacancy[] {
  return dedupeRawVacancies(vacancies).map((vacancy) => mapRawVacancy(vacancy, index));
}

export function matrixCompetencyIds(segments: RequirementSegment[]): string[] {
  return [
    ...new Set(
      segments
        .filter((segment) => segment.bucket === "matrix" && segment.competencyId)
        .map((segment) => segment.competencyId as string),
    ),
  ];
}
