import type { RawMarketVacancy } from "../types.ts";
import { MARKET_USER_AGENT, type FetchLike } from "./http.ts";

interface HhItem {
  id?: string;
  name?: string;
  alternate_url?: string;
  published_at?: string;
  employer?: { name?: string };
  area?: { name?: string };
  snippet?: { requirement?: string; responsibility?: string };
  description?: string;
}

interface HhResponse {
  items?: HhItem[];
  found?: number;
  pages?: number;
}

/**
 * hh.ru — только официальный API с токеном приложения. Сайт не парсим.
 * Из ответа берём сниппет требований; полное описание — отдельным запросом,
 * если он разрешён политикой источника.
 */
export async function collectHh(input: {
  professionId: string;
  queries: string[];
  token: string;
  fetchImpl?: FetchLike;
  pages?: number;
  maxItems?: number;
}): Promise<{ vacancies: RawMarketVacancy[]; fetched: number; pages: number; error?: string }> {
  const fetchImpl = input.fetchImpl ?? fetch;

  const vacancies: RawMarketVacancy[] = [];
  let fetched = 0;
  let pages = 0;
  const seen = new Set<string>();
  for (const query of input.queries) {
    for (let page = 0; page < (input.pages ?? 2); page += 1) {
      const url =
        `https://api.hh.ru/vacancies?text=${encodeURIComponent(query)}&area=113&search_field=name&period=30&per_page=100&page=${page}`;
      try {
        const response = await fetchImpl(url, {
          headers: { Authorization: `Bearer ${input.token}`, "User-Agent": MARKET_USER_AGENT },
          signal: AbortSignal.timeout(20_000),
        });
        pages += 1;
        if (!response.ok) {
          return {
            vacancies,
            fetched,
            pages,
            error: `hh ${query}: HTTP ${response.status}`,
          };
        }
        const body = (await response.json()) as HhResponse;
        for (const item of body.items ?? []) {
          if (!item.id || seen.has(item.id)) continue;
          seen.add(item.id);
          const description = [
            item.snippet?.requirement ?? "",
            item.snippet?.responsibility ?? "",
          ]
            .filter(Boolean)
            .join(" ");
          fetched += 1;
          vacancies.push({
            sourceId: "hh",
            sourceVacancyId: item.id,
            url: item.alternate_url ?? `https://hh.ru/vacancy/${item.id}`,
            title: item.name?.trim() || "Без названия",
            ...(item.employer?.name ? { company: item.employer.name } : {}),
            ...(item.published_at ? { publishedAt: item.published_at } : {}),
            // The query is restricted to Russia (113). area.name can be a city.
            country: "Россия",
            professionId: input.professionId,
            description,
            completeness: "snippet",
          });
          if (vacancies.length >= (input.maxItems ?? 200)) return { vacancies, fetched, pages };
        }
        if (page + 1 >= (body.pages ?? 1)) break;
      } catch (error) {
        return {
          vacancies,
          fetched,
          pages,
          error: `hh ${query}: ${error instanceof Error ? error.message : "ошибка"}`,
        };
      }
      await new Promise((resolve) => setTimeout(resolve, 1_000));
    }
  }
  return { vacancies, fetched, pages };
}
