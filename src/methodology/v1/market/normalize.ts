import { createHash } from "node:crypto";
import { htmlToText } from "../requirement-collection/text.ts";
import type { MarketLanguage, MarketSourceId, MarketVacancy } from "./types.ts";

const CYRILLIC = /[а-яё]/i;
const LATIN = /[a-z]/i;

const REQUIREMENT_MARKERS =
  /требован|обязанност|должен|нужно|необходим|опыт|владени|знани|навык|уверенн|понимани|умение|required|requirements|must|experience|proficien|knowledge|skills|familiar/i;

const BOILERPLATE =
  /^(о компании|о нас|мы предлагаем|условия|что мы предлагаем|почему мы|benefits|about us|we offer|equal opportunity|зарплата|оплата|график|оформление|адрес)/i;

const CONTACT_PATTERNS: RegExp[] = [
  /[\w.+-]+@[\w-]+\.[\w.-]+/gi,
  /(?:https?:\/\/)?t\.me\/[^\s,;]+/gi,
  /(?:\+?\d[\d\s()-]{8,}\d)/g,
];

/** Убираем контакты до записи raw: в снимке и в git им не место. */
export function stripContacts(value: string): string {
  return CONTACT_PATTERNS.reduce((text, pattern) => text.replace(pattern, " "), value);
}

export function normalizeText(value: string): string {
  return value
    .toLowerCase()
    .replace(/ё/g, "е")
    .replace(/[^a-zа-я0-9+#./\s-]/gi, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function normalizePhrase(value: string): string {
  return normalizeText(value)
    .replace(/([a-zа-я])\s*-\s*([a-zа-я])/g, "$1-$2")
    .replace(/[./]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export interface Token {
  raw: string;
  stem: string;
}

const RU_SUFFIXES = [
  "иями",
  "ями",
  "ами",
  "ов",
  "ев",
  "ый",
  "ий",
  "ая",
  "ое",
  "ые",
  "ие",
  "ую",
  "юю",
  "ых",
  "их",
  "ым",
  "им",
  "ом",
  "ем",
  "а",
  "я",
  "ы",
  "и",
  "у",
  "ю",
  "е",
  "о",
  "ь",
];

/** Лёгкое усечение: не заменяет морфологию, но убирает частые падежные хвосты. */
export function stemToken(raw: string): string {
  const token = raw.toLowerCase().replace(/ё/g, "е");
  if (token.length < 5) return token;
  for (const suffix of RU_SUFFIXES) {
    if (token.length - suffix.length >= 4 && token.endsWith(suffix)) {
      return token.slice(0, -suffix.length);
    }
  }
  if (/^[a-z]+$/.test(token) && token.length > 4 && token.endsWith("s")) {
    return token.slice(0, -1);
  }
  return token;
}

export function tokenize(value: string): Token[] {
  return normalizePhrase(value)
    .split(" ")
    .filter(Boolean)
    .map((raw) => ({ raw, stem: stemToken(raw) }));
}

/** Совпадение токена: точное или по общему префиксу; короткие токены — только точно. */
export function tokensMatch(left: Token, right: Token): boolean {
  if (left.stem === right.stem) return true;
  if (left.stem.length < 5 || right.stem.length < 5) return false;
  if (left.raw.split("-").length !== right.raw.split("-").length) return false;
  const min = Math.min(left.stem.length, right.stem.length);
  return left.stem.slice(0, min) === right.stem.slice(0, min) && min >= 5;
}

export function detectLanguage(value: string): MarketLanguage {
  const letters = value.replace(/[^a-zа-яё]/gi, "");
  if (letters.length === 0) return "other";
  const cyrillic = (letters.match(/[а-яё]/gi) ?? []).length;
  const latin = (letters.match(/[a-z]/gi) ?? []).length;
  if (cyrillic / letters.length >= 0.4) return "ru";
  if (latin / letters.length >= 0.6) return "en";
  return "other";
}

export function decodeHtml(value: string): string {
  return htmlToText(value);
}

export function cleanDescription(value: string): string {
  return stripContacts(htmlToText(value)).replace(/\s+/g, " ").trim();
}

export function vacancyId(sourceId: MarketSourceId, sourceVacancyId: string): string {
  return `${sourceId}:${sourceVacancyId}`;
}

/** Один и тот же текст на разных площадках не должен считаться дважды. */
export function vacancyDedupeHash(input: {
  title: string;
  company?: string;
  description: string;
}): string {
  const normalized = normalizeText(
    `${input.title}\n${input.company ?? ""}\n${input.description.slice(0, 800)}`,
  );
  return createHash("sha256").update(normalized).digest("hex").slice(0, 20);
}

export function extractEmployer(description: string, fallback?: string): string | undefined {
  if (fallback?.trim()) return fallback.trim();
  const match = description.match(/вакансия компании\s*:\s*([^<\n]{2,80})/i);
  return match?.[1]?.trim();
}

/** Только явные токены. В P0 нигде не используется для выводов о рынке. */
export function detectGradeHint(title: string, description = ""): string | undefined {
  const haystack = `${title}\n${description.slice(0, 400)}`.toLowerCase();
  if (/(intern|стаж[её]р|интерн)/i.test(haystack)) return "intern";
  if (/(junior|младш)/i.test(haystack)) return "junior";
  if (/(senior|старш)/i.test(haystack)) return "senior";
  if (/(lead|ведущ|лид|principal|head of)/i.test(haystack)) return "lead";
  return undefined;
}

export function isRequirementLike(value: string): boolean {
  const text = value.trim();
  if (text.length < 12 || text.length > 400) return false;
  if (BOILERPLATE.test(text)) return false;
  return REQUIREMENT_MARKERS.test(text) || /^[-•*]\s+/.test(text);
}

export function splitSentences(value: string): string[] {
  return value
    .split(/(?<=[.!?])\s+|\n+/)
    .map((part) => part.replace(/^[-•*]\s*/, "").trim())
    .filter(Boolean);
}

/** Фрагменты требований из полного описания. Без «магии»: строки/предложения с маркерами. */
export function extractRequirementSegments(description: string): Array<{ text: string; place: string }> {
  const text = cleanDescription(description);
  const segments: Array<{ text: string; place: string }> = [];
  const seen = new Set<string>();
  for (const part of splitSentences(text)) {
    if (!isRequirementLike(part)) continue;
    const clean = part.replace(/\s+/g, " ").trim();
    if (clean.length < 12) continue;
    const key = clean.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    segments.push({ text: clean.slice(0, 300), place: "description" });
  }
  return segments;
}

/** Habr отдаёт компактный список: «Навыки: Figma Design, UI/UX дизайн, ...». */
export function extractHabrSkills(description: string): Array<{ text: string; place: string }> {
  const segments: Array<{ text: string; place: string }> = [];
  const skills = description.match(/навыки\s*:\s*([^.<]+)/i)?.[1];
  if (skills) {
    for (const part of skills.split(",")) {
      const text = part.trim();
      if (text.length >= 2) segments.push({ text, place: "habr-skills" });
    }
  }
  const qualification = description.match(/квалификация\s*:\s*([^.<]+)/i)?.[1]?.trim();
  if (qualification) segments.push({ text: `Квалификация: ${qualification}`, place: "habr-qualification" });
  return segments;
}

export function professionTitleForSlug(slug: string): string {
  return slug;
}

export function regionForCountry(country: string | undefined): MarketVacancy["region"] {
  const value = (country ?? "").trim().toLowerCase();
  if (!value) return "other";
  if (/(россия|russia|russian federation|рф)/.test(value)) return "cis";
  if (/(беларус|belarus|казахстан|kazakhstan|узбекистан|uzbekistan|киргиз|kyrgyz|армени|armenia|азербайджан|azerbaijan|молдов|moldova|таджикистан|tajikistan|туркменистан|turkmenistan)/.test(value)) {
    return "cis";
  }
  if (/(германи|germany|deutschland|нидерланд|netherlands|польш|poland|франц|france|итали|italy|испани|spain|великобритани|united kingdom|uk\b|швейцар|switzerland|австри|austria|ирланд|ireland|португал|portugal|швеци|sweden|норвеги|norway|дани|denmark|финлянди|finland|бельги|belgium|чехи|czech|украин|ukraine|серби|serbia)/.test(value)) {
    return "europe";
  }
  return "other";
}

export function normalizeCompany(value: string | undefined): string | undefined {
  const company = value?.replace(/\s+/g, " ").trim();
  return company && company.length > 0 ? company.slice(0, 120) : undefined;
}

export function publishedDate(value: string | undefined): string | undefined {
  if (!value) return undefined;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return undefined;
  return date.toISOString().slice(0, 10);
}

export function withinDays(value: string | undefined, from: Date, days: number): boolean {
  if (!value) return true;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return true;
  const threshold = new Date(from.getTime() - days * 24 * 60 * 60 * 1000);
  return date >= threshold;
}

export function uniqueBy<T>(items: T[], key: (item: T) => string): T[] {
  const seen = new Set<string>();
  const result: T[] = [];
  for (const item of items) {
    const id = key(item);
    if (seen.has(id)) continue;
    seen.add(id);
    result.push(item);
  }
  return result;
}
