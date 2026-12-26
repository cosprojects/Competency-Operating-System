/**
 * Рыночный слой P0: открытые вакансии → требования → компетенции матрицы.
 *
 * Это производный слой, а не часть модели профессии. Он ничего не меняет в
 * компетенциях, дескрипторах, грейдах и fit. В снимок попадают только агрегаты
 * и короткие цитаты; полные тексты остаются в gitignored `data/market/raw`.
 */

export type MarketRegionId = "cis" | "europe";

export type MarketStatus = "ready" | "demo" | "empty";

export type MarketSourceId = "rabota" | "habr" | "hh";

export type MarketLanguage = "ru" | "en" | "other";

export type MarketConfidence = "high" | "medium";

/** Степень востребованности: только три уровня + unknown, без ложной точности. */
export type MarketDemandLevel = "high" | "medium" | "low" | "unknown";

export type MatchBucket = "matrix" | "outside_matrix" | "tool" | "unmapped" | "ambiguous";

/** Один сегмент требования: цитата + место в тексте, чтобы решение можно было проверить. */
export interface RequirementSegment {
  text: string;
  place: string;
  bucket: MatchBucket;
  competencyId?: string;
  matchedPhrase?: string;
  confidence?: MarketConfidence;
  /** Почему фраза не сопоставлена: для отчёта и ручных алиасов. */
  note?: string;
}

/** Признак инструмента: Figma и т.п. не считаются спросом на компетенцию. */
export interface ToolMention {
  title: string;
  matchedPhrase: string;
  sourceId: MarketSourceId;
  url: string;
}

/** Сырая вакансия источника до извлечения требований. */
export interface RawMarketVacancy {
  sourceId: MarketSourceId;
  sourceVacancyId: string;
  url: string;
  title: string;
  company?: string;
  publishedAt?: string;
  country?: string;
  professionId: string;
  description: string;
  completeness?: "full" | "snippet";
  gradeHint?: string;
}

/** Нормализованная вакансия до агрегации. */
export interface MarketVacancy {
  /** source + sourceVacancyId, повторный прогон не плодит дубли. */
  id: string;
  sourceId: MarketSourceId;
  sourceVacancyId: string;
  url: string;
  title: string;
  company?: string;
  publishedAt?: string;
  country?: string;
  region: MarketRegionId | "remote_global" | "other";
  language: MarketLanguage;
  professionId: string;
  descriptionCompleteness: "full" | "snippet";
  segments: RequirementSegment[];
  toolMentions: ToolMention[];
  /** Только явные токены источника; в P0 не используется в расчётах. */
  gradeHint?: string;
}

export interface MarketQuote {
  text: string;
  sourceId: MarketSourceId;
  url: string;
  date?: string;
}

export interface CompetencyDemand {
  competencyId: string;
  title: string;
  /** Сколько разобранных вакансий упоминают требование. Вакансия считается один раз. */
  mentions: number;
  /** Знаменатель: вакансии с хотя бы одним сопоставленным требованием. */
  sample: number;
  /** mentions / sample; null при малой выборке. */
  share: number | null;
  level: MarketDemandLevel;
  confidence: MarketConfidence;
  evidence: MarketQuote[];
}

export interface OutsideMatrixDemand {
  competencyId: string;
  title: string;
  kind: "tool" | "knowledge" | "unknown";
  mentions: number;
}

export interface MarketCoverage {
  segments: number;
  mappedSegments: number;
  ambiguousSegments: number;
  unmappedSegments: number;
}

export interface ProfessionMarket {
  professionId: string;
  title: string;
  family: string;
  /** Собрано вакансий по запросу профессии. */
  vacancies: number;
  /** Прошло нормализацию и имеет текст требований. */
  analyzed: number;
  /** Есть хотя бы одно сопоставленное требование P0-пула. */
  mapped: number;
  employers: number;
  employersUnknown: number;
  largestEmployerShare?: number;
  coverage: MarketCoverage;
  competencies: CompetencyDemand[];
  outside: OutsideMatrixDemand[];
  warnings: string[];
}

export interface MarketRegionSummary {
  region: MarketRegionId;
  label: string;
  professions: Record<string, ProfessionMarket>;
}

export interface SourceRunSummary {
  sourceId: MarketSourceId;
  status: "ok" | "partial" | "blocked" | "skipped";
  fetched: number;
  accepted: number;
  note?: string;
  legalReview: "pending" | "approved" | "blocked";
}

export interface MarketSnapshot {
  marketVersion: "1.0.0";
  snapshotId: string;
  status: MarketStatus;
  generatedAt: string;
  /** Снимок привязан к версии матрицы: при расхождении сравнение с грейдом отключаем. */
  matrixContentVersion: string;
  period: { from: string; to: string; days: number };
  regions: Partial<Record<MarketRegionId, MarketRegionSummary>>;
  sources: SourceRunSummary[];
  coverage: MarketCoverage;
  warnings: string[];
}

/** Компактный объект для инлайн-подсказок в матрице. */
export interface MarketLookupItem {
  evidence?: MarketQuote[];
  competencyId: string;
  title: string;
  mentions: number;
  sample: number;
  share: number | null;
  level: MarketDemandLevel;
  confidence: MarketConfidence;
}

export type MarketLookup = Record<string, MarketLookupItem>;

/** Компактный объект для блока в рейле профессии. */
export interface MarketBlockView {
  status: MarketStatus;
  professionId: string;
  professionTitle: string;
  region: MarketRegionId;
  regionLabel: string;
  period: { from: string; to: string; days: number };
  sample: number;
  vacancies: number;
  employers: number;
  coverage: MarketCoverage;
  items: MarketLookupItem[];
  warnings: string[];
  insufficient?: boolean;
  sourcesLabel?: string;
  stale?: boolean;
}

export interface MarketSourceConfig {
  id: MarketSourceId;
  title: string;
  region: MarketRegionId;
  access: "public_api" | "public_html";
  home: string;
  /** Проверка robots/ToS: дата и решение. */
  robotsCheckedAt?: string;
  tosUrl?: string;
  attribution: string;
  legalReview: "pending" | "approved" | "blocked";
  enabled: boolean;
  notes?: string;
}

export interface ProfessionQueryConfig {
  professionId: string;
  /** Точные пути rabota.ru (чистые, без query-строк кроме ?page=). */
  rabotaPaths?: string[];
  /** Поисковые запросы Habr Career. */
  habrQueries?: { ru: string[]; en: string[] };
  /** Запросы hh API, если источник включён. */
  hhQueries?: { ru: string[]; en: string[] };
  /** Общие слова, по которым вакансия относится к профессии (для будущего P1). */
  titlePatterns?: string[];
}

export interface MarketQueriesFile {
  queriesVersion: "1.0.0";
  updatedAt: string;
  professions: Record<string, ProfessionQueryConfig>;
}

export interface MarketAliasesFile {
  aliasesVersion: "1.0.0";
  updatedAt: string;
  /** Общие слова, которые не должны давать совпадение. */
  stopPhrases: string[];
  /** Ручные алиасы для компетенций, у которых нет курируемых блоков. */
  extra: Record<string, { ru: string[]; en: string[] }>;
  /** Спорные фразы, которые нельзя разрешать автоматически. */
  ambiguous: string[];
}

export interface GoldenExample {
  text: string;
  professionId: string;
  expected: string[];
  /** Фраза-инструмент, которая не должна стать спросом. */
  tool?: boolean;
}

export interface GoldenFile {
  goldenVersion: "1.0.0";
  description: string;
  examples: GoldenExample[];
}

export interface MarketDemoVacancy {
  id: string;
  sourceId: MarketSourceId;
  url: string;
  title: string;
  company: string;
  publishedAt: string;
  country: string;
  professionId: string;
  language: MarketLanguage;
  description: string;
  completeness?: "full" | "snippet";
  gradeHint?: string;
}

export interface MarketDemoFile {
  demoVersion: "1.0.0";
  generatedAt: string;
  description: string;
  vacancies: MarketDemoVacancy[];
}
