import { normalizePhrase, tokenize, tokensMatch, type Token } from "./normalize.ts";
import type {
  MarketAliasesFile,
  MarketConfidence,
  MatchBucket,
  RequirementSegment,
} from "./types.ts";

/** Минимальные формы, которые нужны из модели, блоков и матрицы. */
export interface LexiconCompetency {
  id: string;
  title: string;
  titleEn?: string;
}

export interface LexiconBlockComponent {
  title?: string;
  titleEn?: string;
}

export interface LexiconBlockTag {
  title?: string;
  kind?: string;
  aliases?: string[];
}

export interface LexiconBlock {
  canonicalIds?: string[];
  title?: string;
  titleEn?: string;
  aliases?: string[];
  components?: LexiconBlockComponent[];
  tags?: LexiconBlockTag[];
}

export interface AliasEntry {
  phrase: string;
  normalized: string;
  tokens: Token[];
  competencyId: string;
  competencyTitle: string;
  kind: "competency" | "tool";
  /** 5 — название модели, 4 — название блока, 3 — алиас блока, 2 — компонент/тег/ручной алиас. */
  priority: number;
  outsideMatrix: boolean;
}

export interface AliasIndex {
  entries: AliasEntry[];
  competencyTitles: Record<string, string>;
  pool: string[];
}

export interface SegmentMatch {
  bucket: MatchBucket;
  competencyId?: string;
  matchedPhrase?: string;
  confidence?: MarketConfidence;
  note?: string;
}

const TOOL_TITLES = [
  "figma",
  "figma design",
  "figjam",
  "framer",
  "adobe photoshop",
  "photoshop",
  "adobe illustrator",
  "illustrator",
  "after effects",
  "adobe after effects",
  "blender",
  "cinema 4d",
  "sketch",
  "webflow",
  "tilda",
  "miro",
  "jira",
  "notion",
  "прототип в figma",
];

/** Сегменты, которые не являются требованием к компетенции. */
const NON_COMPETENCY =
  /^(квалификация|специализация|опыт работы|образование|зарплата|график|занятость|локация|формат работы|компания|отрасль|язык|english level)\s*:/i;

function tokenLength(tokens: Token[]): number {
  return tokens.length;
}

function addEntry(
  entries: Map<string, AliasEntry>,
  input: {
    phrase: string;
    competencyId: string;
    competencyTitle: string;
    priority: number;
    kind: "competency" | "tool";
    outsideMatrix: boolean;
    stop: Set<string>;
    ambiguous: Set<string>;
  },
): void {
  const phrase = input.phrase.replace(/\s+/g, " ").trim();
  if (phrase.length < 2) return;
  const normalized = normalizePhrase(phrase);
  if (!normalized || normalized.length < 2) return;
  if (input.stop.has(normalized) || input.ambiguous.has(normalized)) return;
  const tokens = tokenize(phrase);
  if (tokens.length === 0) return;
  if (tokens.length === 1 && tokens[0]!.stem.length < 2) return;
  const key = `${input.kind}|${input.competencyId}|${normalized}`;
  const existing = entries.get(key);
  if (existing && existing.priority >= input.priority) return;
  entries.set(key, {
    phrase,
    normalized,
    tokens,
    competencyId: input.competencyId,
    competencyTitle: input.competencyTitle,
    kind: input.kind,
    priority: input.priority,
    outsideMatrix: input.outsideMatrix,
  });
}

/**
 * Индекс алиасов: курируемые названия модели/блоков + ручные дополнения.
 * Это не «обученная модель», а проверяемый словарь: каждое совпадение можно
 * объяснить фразой и источником.
 */
export function buildAliasIndex(input: {
  pool: string[];
  matrixCompetencies: Record<string, { title: string }>;
  modelCompetencies: LexiconCompetency[];
  blocks: LexiconBlock[];
  aliases: MarketAliasesFile;
}): AliasIndex {
  const pool = new Set(input.pool);
  const stop = new Set(input.aliases.stopPhrases.map(normalizePhrase));
  const ambiguous = new Set(input.aliases.ambiguous.map(normalizePhrase));
  const entries = new Map<string, AliasEntry>();
  const competencyTitles: Record<string, string> = {};

  const modelById = new Map(input.modelCompetencies.map((item) => [item.id, item]));
  for (const item of input.modelCompetencies) {
    competencyTitles[item.id] = input.matrixCompetencies[item.id]?.title ?? item.title;
  }
  for (const id of input.pool) {
    const title = input.matrixCompetencies[id]?.title ?? modelById.get(id)?.title ?? id;
    competencyTitles[id] = title;
  }

  // 1. Матрица и модель: базовые названия.
  for (const id of input.pool) {
    const matrix = input.matrixCompetencies[id];
    const model = modelById.get(id);
    for (const [phrase, priority] of [
      [matrix?.title, 5],
      [model?.title, 5],
      [model?.titleEn, 5],
    ] as const) {
      if (!phrase) continue;
      addEntry(entries, {
        phrase,
        competencyId: id,
        competencyTitle: competencyTitles[id] ?? id,
        priority,
        kind: "competency",
        outsideMatrix: false,
        stop,
        ambiguous,
      });
    }
  }

  // 2. Курируемые блоки: названия, алиасы, компоненты и знания/навыки.
  for (const block of input.blocks) {
    for (const id of block.canonicalIds ?? []) {
      const inPool = pool.has(id);
      const title = competencyTitles[id] ?? modelById.get(id)?.title ?? id;
      if (!inPool) continue;
      for (const [phrase, priority] of [
        [block.title, 4],
        [block.titleEn, 4],
        ...(block.aliases ?? []).map((alias) => [alias, 3] as const),
        ...(block.components ?? []).flatMap((component) => [
          [component.title, 2] as const,
          [component.titleEn, 2] as const,
        ]),
      ] as const) {
        if (!phrase) continue;
        addEntry(entries, {
          phrase,
          competencyId: id,
          competencyTitle: title,
          priority,
          kind: "competency",
          outsideMatrix: false,
          stop,
          ambiguous,
        });
      }
      for (const tag of block.tags ?? []) {
        if (!tag.title) continue;
        const isTool = tag.kind === "tool";
        addEntry(entries, {
          phrase: tag.title,
          competencyId: id,
          competencyTitle: title,
          priority: 2,
          kind: isTool ? "tool" : "competency",
          outsideMatrix: false,
          stop,
          ambiguous,
        });
        for (const alias of tag.aliases ?? []) {
          addEntry(entries, {
            phrase: alias,
            competencyId: id,
            competencyTitle: title,
            priority: 2,
            kind: isTool ? "tool" : "competency",
            outsideMatrix: false,
            stop,
            ambiguous,
          });
        }
      }
    }
  }

  // 3. Компетенции модели вне пула: нужны для отчёта «вне матрицы», не для рекомендаций.
  for (const item of input.modelCompetencies) {
    if (pool.has(item.id)) continue;
    for (const phrase of [item.title, item.titleEn]) {
      if (!phrase) continue;
      addEntry(entries, {
        phrase,
        competencyId: item.id,
        competencyTitle: item.title,
        priority: 5,
        kind: "competency",
        outsideMatrix: true,
        stop,
        ambiguous,
      });
    }
  }

  // 4. Ручные алиасы для компетенций без курируемых блоков.
  for (const [id, values] of Object.entries(input.aliases.extra)) {
    if (!pool.has(id)) continue;
    const title = competencyTitles[id] ?? modelById.get(id)?.title ?? id;
    for (const phrase of [...(values.ru ?? []), ...(values.en ?? [])]) {
      addEntry(entries, {
        phrase,
        competencyId: id,
        competencyTitle: title,
        priority: 2,
        kind: "competency",
        outsideMatrix: false,
        stop,
        ambiguous,
      });
    }
  }

  // 5. Инструменты: отдельный слой, не спрос.
  for (const title of TOOL_TITLES) {
    addEntry(entries, {
      phrase: title,
      competencyId: `tool:${normalizePhrase(title)}`,
      competencyTitle: title,
      priority: 6,
      kind: "tool",
      outsideMatrix: true,
      stop,
      ambiguous,
    });
  }

  return {
    entries: [...entries.values()].sort((a, b) => tokenLength(b.tokens) - tokenLength(a.tokens)),
    competencyTitles,
    pool: [...pool],
  };
}

function matchTokens(haystack: Token[], needle: Token[]): number {
  if (needle.length === 0 || needle.length > haystack.length) return -1;
  for (let start = 0; start <= haystack.length - needle.length; start += 1) {
    let ok = true;
    for (let index = 0; index < needle.length; index += 1) {
      if (!tokensMatch(haystack[start + index]!, needle[index]!)) {
        ok = false;
        break;
      }
    }
    if (ok) return start;
  }
  return -1;
}

interface Candidate {
  entry: AliasEntry;
  length: number;
  priority: number;
}

/**
 * Сопоставление одного фрагмента. Правила:
 * - длинная фраза важнее короткой; при равенстве — приоритет источника;
 * - если лучшие кандидаты указывают на разные компетенции — ambiguous, не считаем;
 * - инструмент не становится компетенцией;
 * - квалификация/опыт/зарплата не считаются требованием.
 */
export function matchSegment(text: string, index: AliasIndex): SegmentMatch {
  const value = text.trim();
  if (value.length < 2) return { bucket: "unmapped", note: "пустой фрагмент" };
  if (NON_COMPETENCY.test(value)) return { bucket: "unmapped", note: "не требование к компетенции" };
  const tokens = tokenize(value);
  if (tokens.length === 0) return { bucket: "unmapped", note: "нет слов" };

  const candidates: Candidate[] = [];
  for (const entry of index.entries) {
    if (matchTokens(tokens, entry.tokens) === -1) continue;
    // Short, generic prefixes cannot establish an accessibility or planning skill.
    if (entry.phrase.toLowerCase() === "доступность" && !/доступност/iu.test(value)) continue;
    if (entry.phrase.toLowerCase() === "приоритеты" && !/приоритет[ыао]|приоритизац/iu.test(value)) continue;
    candidates.push({ entry, length: entry.tokens.length, priority: entry.priority });
  }
  if (candidates.length === 0) return { bucket: "unmapped", note: "нет алиаса" };

  candidates.sort((a, b) => b.length - a.length || b.priority - a.priority);
  const best = candidates[0]!;
  const top = candidates.filter((item) => item.length === best.length && item.priority === best.priority);
  const distinct = new Set(top.map((item) => `${item.entry.kind}:${item.entry.competencyId}`));
  if (distinct.size > 1) {
    return {
      bucket: "ambiguous",
      note: top.map((item) => item.entry.phrase).slice(0, 4).join(" | "),
    };
  }
  const entry = best.entry;
  const confidence: MarketConfidence = entry.priority >= 4 ? "high" : "medium";
  if (entry.kind === "tool") {
    return { bucket: "tool", matchedPhrase: entry.phrase, confidence };
  }
  return {
    bucket: entry.outsideMatrix ? "outside_matrix" : "matrix",
    competencyId: entry.competencyId,
    matchedPhrase: entry.phrase,
    confidence,
  };
}

export function mapSegments(
  segments: Array<{ text: string; place: string }>,
  index: AliasIndex,
): RequirementSegment[] {
  return segments.map((segment) => {
    const match = matchSegment(segment.text, index);
    return {
      text: segment.text,
      place: segment.place,
      ...match,
    };
  });
}

/** Инструменты ищем по всему тексту: они часто живут в строке «Инструменты: …». */
export function findToolMentions(text: string, index: AliasIndex): string[] {
  const tokens = tokenize(text);
  const found = new Set<string>();
  for (const entry of index.entries) {
    if (entry.kind !== "tool") continue;
    if (matchTokens(tokens, entry.tokens) === -1) continue;
    found.add(entry.phrase);
  }
  return [...found];
}

export function competencyIdForPhrase(phrase: string, index: AliasIndex): string | undefined {
  const match = matchSegment(phrase, index);
  return match.bucket === "matrix" ? match.competencyId : undefined;
}
