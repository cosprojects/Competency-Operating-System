export const MARKET_USER_AGENT =
  process.env.MARKET_USER_AGENT ??
  "AxionaMarketBot/0.1 (+https://app.axiona.world; hi.axiona@protonmail.com)";

export type FetchLike = (
  input: string,
  init?: { headers?: Record<string, string>; signal?: AbortSignal },
) => Promise<{ ok: boolean; status: number; text: () => Promise<string>; json: () => Promise<unknown> }>;

export async function fetchText(
  url: string,
  fetchImpl: FetchLike = fetch as unknown as FetchLike,
): Promise<{ ok: boolean; status: number; body: string }> {
  const response = await fetchImpl(url, {
    headers: {
      "User-Agent": MARKET_USER_AGENT,
      Accept: "text/html,application/json",
    },
    signal: AbortSignal.timeout(20_000),
  });
  return { ok: response.ok, status: response.status, body: await response.text() };
}

export async function fetchJson(
  url: string,
  fetchImpl: FetchLike = fetch as unknown as FetchLike,
  headers: Record<string, string> = {},
): Promise<{ ok: boolean; status: number; body: unknown }> {
  const response = await fetchImpl(url, {
    headers: { "User-Agent": MARKET_USER_AGENT, Accept: "application/json", ...headers },
    signal: AbortSignal.timeout(20_000),
  });
  return { ok: response.ok, status: response.status, body: await response.json().catch(() => null) };
}

/** JSON-LD без DOM-парсера: достаточно script-блоков schema.org. */
export function jsonLdBlocks(html: string): unknown[] {
  const blocks: unknown[] = [];
  const pattern = /<script[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi;
  for (const match of html.matchAll(pattern)) {
    const raw = match[1]?.trim();
    if (!raw) continue;
    try {
      const parsed = JSON.parse(raw) as unknown;
      if (Array.isArray(parsed)) blocks.push(...parsed);
      else blocks.push(parsed);
    } catch {
      // Битый JSON-LD не должен ронять страницу источника.
    }
  }
  return blocks;
}

export interface JobPostingLd {
  "@type"?: string;
  title?: string;
  description?: string;
  datePosted?: string;
  url?: string;
  identifier?: { value?: string; name?: string };
  hiringOrganization?: { name?: string };
  jobLocation?: {
    address?: {
      addressLocality?: string;
      addressCountry?: string | { name?: string };
    };
  };
  jobLocationType?: string;
  estimatedSalary?: {
    currency?: string;
    value?: { minValue?: number; maxValue?: number; unitText?: string };
  };
}

export function asJobPostings(blocks: unknown[]): JobPostingLd[] {
  return blocks.filter(
    (block): block is JobPostingLd =>
      Boolean(block) && typeof block === "object" && (block as JobPostingLd)["@type"] === "JobPosting",
  );
}

export function addressCountry(value: JobPostingLd["jobLocation"]): string | undefined {
  const country = value?.address?.addressCountry;
  if (typeof country === "string") return country;
  return country?.name;
}
