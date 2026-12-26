import type { RawMarketVacancy } from "../types.ts";
import { addressCountry, asJobPostings, fetchText, jsonLdBlocks, type FetchLike } from "./http.ts";

/**
 * rabota.ru: чистые пути `/vacancy/<профессия>/` + `?page=`.
 * robots запрещает произвольные query-строки, поэтому путь задаётся конфигом,
 * а не поиском с параметрами.
 */
export function parseRabotaPage(html: string, professionId: string): RawMarketVacancy[] {
  const postings = asJobPostings(jsonLdBlocks(html));
  const result: RawMarketVacancy[] = [];
  for (const posting of postings) {
    const url = posting.url;
    if (!url) continue;
    const match = url.match(/\/vacancy\/(\d+)/);
    const sourceVacancyId = match?.[1] ?? posting.identifier?.value;
    if (!sourceVacancyId) continue;
    result.push({
      sourceId: "rabota",
      sourceVacancyId,
      url,
      title: posting.title?.trim() || "Без названия",
      ...(posting.hiringOrganization?.name ? { company: posting.hiringOrganization.name } : {}),
      ...(posting.datePosted ? { publishedAt: posting.datePosted } : {}),
      ...(addressCountry(posting.jobLocation)
        ? { country: addressCountry(posting.jobLocation) }
        : {}),
      professionId,
      description: posting.description ?? "",
      completeness: "full",
    });
  }
  return result;
}

export async function collectRabota(input: {
  professionId: string;
  paths: string[];
  pages?: number;
  fetchImpl?: FetchLike;
  maxItems?: number;
}): Promise<{ vacancies: RawMarketVacancy[]; fetched: number; pages: number; error?: string }> {
  const fetchImpl = input.fetchImpl;
  const maxItems = input.maxItems ?? 200;
  const vacancies: RawMarketVacancy[] = [];
  let fetched = 0;
  let pages = 0;
  const seen = new Set<string>();
  for (const path of input.paths) {
    for (let page = 1; page <= (input.pages ?? 2); page += 1) {
      const url = `https://www.rabota.ru/vacancy/${encodeURIComponent(path)}/${page > 1 ? `?page=${page}` : ""}`;
      try {
        const response = await fetchText(url, fetchImpl);
        if (!response.ok) {
          return { vacancies, fetched, pages, error: `rabota ${path}: HTTP ${response.status}` };
        }
        pages += 1;
        const parsed = parseRabotaPage(response.body, input.professionId);
        fetched += parsed.length;
        for (const vacancy of parsed) {
          if (seen.has(vacancy.sourceVacancyId)) continue;
          seen.add(vacancy.sourceVacancyId);
          if (vacancies.length >= maxItems) break;
          vacancies.push(vacancy);
        }
      } catch (error) {
        return {
          vacancies,
          fetched,
          pages,
          error: `rabota ${path}: ${error instanceof Error ? error.message : "ошибка"}`,
        };
      }
      // 1 запрос/с — не давим на источник.
      await new Promise((resolve) => setTimeout(resolve, 1_000));
    }
  }
  return { vacancies, fetched, pages };
}
