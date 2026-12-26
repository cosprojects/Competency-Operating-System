import type { RawMarketVacancy } from "../types.ts";
import { addressCountry, asJobPostings, fetchText, jsonLdBlocks, type FetchLike } from "./http.ts";

/** Habr Career: список вакансий и детальная страница с JSON-LD JobPosting. */
export function parseHabrList(html: string): string[] {
  const ids = new Set<string>();
  for (const match of html.matchAll(/href="\/vacancies\/(\d+)"/g)) {
    if (match[1]) ids.add(match[1]);
  }
  return [...ids];
}

export function parseHabrVacancy(html: string, professionId: string): RawMarketVacancy | null {
  const posting = asJobPostings(jsonLdBlocks(html))[0];
  if (!posting) return null;
  const urlMatch = posting.url?.match(/\/vacancies\/(\d+)/);
  const sourceVacancyId = posting.identifier?.value ?? urlMatch?.[1];
  if (!sourceVacancyId) return null;
  return {
    sourceId: "habr",
    sourceVacancyId,
    url: posting.url ?? `https://career.habr.com/vacancies/${sourceVacancyId}`,
    title: posting.title?.trim() || "Без названия",
    ...(posting.hiringOrganization?.name ? { company: posting.hiringOrganization.name } : {}),
    ...(posting.datePosted ? { publishedAt: posting.datePosted } : {}),
    ...(addressCountry(posting.jobLocation) ? { country: addressCountry(posting.jobLocation) } : {}),
    professionId,
    description: posting.description ?? "",
    completeness: "snippet",
  };
}

export async function collectHabr(input: {
  professionId: string;
  queries: string[];
  pages?: number;
  fetchImpl?: FetchLike;
  maxItems?: number;
}): Promise<{ vacancies: RawMarketVacancy[]; fetched: number; pages: number; error?: string }> {
  const fetchImpl = input.fetchImpl;
  const maxItems = input.maxItems ?? 120;
  const vacancies: RawMarketVacancy[] = [];
  let fetched = 0;
  let pages = 0;
  const seen = new Set<string>();
  for (const query of input.queries) {
    for (let page = 1; page <= (input.pages ?? 1); page += 1) {
      const listUrl = `https://career.habr.com/vacancies?q=${encodeURIComponent(query)}${page > 1 ? `&page=${page}` : ""}`;
      try {
        const list = await fetchText(listUrl, fetchImpl);
        if (!list.ok) return { vacancies, fetched, pages, error: `habr list: HTTP ${list.status}` };
        pages += 1;
        const ids = parseHabrList(list.body).slice(0, maxItems);
        for (const id of ids) {
          if (seen.has(id)) continue;
          seen.add(id);
          const detail = await fetchText(`https://career.habr.com/vacancies/${id}`, fetchImpl);
          pages += 1;
          if (!detail.ok) continue;
          const vacancy = parseHabrVacancy(detail.body, input.professionId);
          if (!vacancy) continue;
          fetched += 1;
          vacancies.push(vacancy);
          if (vacancies.length >= maxItems) break;
          await new Promise((resolve) => setTimeout(resolve, 1_000));
        }
      } catch (error) {
        return {
          vacancies,
          fetched,
          pages,
          error: `habr ${query}: ${error instanceof Error ? error.message : "ошибка"}`,
        };
      }
      await new Promise((resolve) => setTimeout(resolve, 1_000));
    }
  }
  return { vacancies, fetched, pages };
}
