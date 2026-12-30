/**
 * DS-09.4 · Серверный транспорт для OpenAI-совместимого DeepSeek API.
 *
 * В этой сессии сетевые вызовы провайдера запрещены: адаптер не читает ключи из
 * окружения и по умолчанию жёстко заблокирован. Живой вызов возможен только при
 * явной передаче ключа, `allowNetwork: true` и подтверждённом бюджете/тарифе —
 * эти условия проверяются вызывающим серверным слоем и политикой цикла.
 */

export interface TokenUsageLike {
  cacheHitTokens: number;
  cacheMissTokens: number;
  outputTokens: number;
}

export interface LearningChatRequest {
  system: string;
  user: string;
  maxTokens: number;
  temperature: number;
  timeoutMs?: number;
}

export interface LearningChatResponse {
  content: string;
  model: string;
  usage?: TokenUsageLike;
  confirmedChargeAmount?: number;
  currency?: string;
  tariffVersion?: string;
}

export interface LearningTransport {
  readonly kind: "fixture" | "dry_run" | "live" | "blocked";
  chat(request: LearningChatRequest): Promise<LearningChatResponse>;
}

export type ProviderErrorCode =
  | "API_AUTH"
  | "API_RATE_LIMIT"
  | "API_SERVER"
  | "API_TIMEOUT"
  | "API_NETWORK"
  | "API_BAD_RESPONSE"
  | "NETWORK_DISABLED"
  | "DRY_RUN_NO_PROVIDER_CALL";

export class ProviderError extends Error {
  readonly code: ProviderErrorCode;
  readonly status: number | null;
  readonly retryable: boolean;
  constructor(code: ProviderErrorCode, message: string, options: { status?: number; retryable?: boolean } = {}) {
    super(message);
    this.name = "ProviderError";
    this.code = code;
    this.status = options.status ?? null;
    this.retryable =
      options.retryable ??
      (code === "API_RATE_LIMIT" || code === "API_SERVER" || code === "API_TIMEOUT" || code === "API_NETWORK");
  }
}

export function classifyHttpStatus(status: number, message = ""): ProviderErrorCode {
  if (status === 401 || status === 403) return "API_AUTH";
  if (status === 429) return "API_RATE_LIMIT";
  if (status >= 500) return "API_SERVER";
  if (status === 408) return "API_TIMEOUT";
  return "API_BAD_RESPONSE";
}

export interface DeepSeekServerConfig {
  apiKey: string | null;
  model: string;
  baseUrl: string;
  timeoutMs: number;
  maxOutputTokens: number;
  temperature: number;
  allowNetwork: boolean;
  /** Явная передача fetch только для изолированных unit-тестов; сеть не используется. */
  fetchImpl?: (
    input: string,
    init?: {
      method?: string;
      headers?: Record<string, string>;
      body?: string;
      signal?: AbortSignal;
    },
  ) => Promise<{ ok: boolean; status: number; json: () => Promise<unknown> }>;
}

interface DeepSeekRawResponse {
  model?: string;
  choices?: Array<{ message?: { content?: string } }>;
  usage?: {
    prompt_cache_hit_tokens?: number;
    prompt_cache_miss_tokens?: number;
    completion_tokens?: number;
  };
  charge?: {
    amount?: number;
    currency?: string;
    tariffVersion?: string;
  };
}

export class DeepSeekServerTransport implements LearningTransport {
  readonly kind = "live" as const;
  private readonly config: DeepSeekServerConfig;

  constructor(config: DeepSeekServerConfig) {
    this.config = config;
  }

  async chat(request: LearningChatRequest): Promise<LearningChatResponse> {
    if (!this.config.allowNetwork) {
      throw new ProviderError("NETWORK_DISABLED", "Живой вызов провайдера заблокирован политикой сессии");
    }
    if (!this.config.apiKey) {
      throw new ProviderError("API_AUTH", "Нет явно переданного ключа; ключи из окружения не читаются");
    }
    if (!this.config.fetchImpl) {
      throw new ProviderError("NETWORK_DISABLED", "Сетевой fetch не передан: живой вызов недоступен");
    }
    let response;
    try {
      response = await this.config.fetchImpl(`${this.config.baseUrl.replace(/\/$/, "")}/chat/completions`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${this.config.apiKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          model: this.config.model,
          messages: [
            { role: "system", content: request.system },
            { role: "user", content: request.user },
          ],
          max_tokens: Math.min(request.maxTokens, this.config.maxOutputTokens),
          temperature: request.temperature,
        }),
      signal: AbortSignal.timeout(request.timeoutMs ?? this.config.timeoutMs),
      });
    } catch (error) {
      if (error instanceof ProviderError) throw error;
      const name = error instanceof Error ? error.name : "";
      if (name === "TimeoutError" || name === "AbortError") {
        throw new ProviderError("API_TIMEOUT", "Таймаут запроса к провайдеру", { retryable: true });
      }
      throw new ProviderError("API_NETWORK", "Сетевой сбой запроса к провайдеру", { retryable: true });
    }
    if (!response.ok) {
      const body = (await response.json().catch(() => ({}))) as { error?: { message?: string } };
      const code = classifyHttpStatus(response.status);
      throw new ProviderError(
        code,
        `Провайдер ответил ${response.status}${body.error?.message ? `: ${body.error.message}` : ""}`,
        { status: response.status },
      );
    }
    let body: DeepSeekRawResponse;
    try {
      body = (await response.json()) as DeepSeekRawResponse;
    } catch {
      throw new ProviderError("API_BAD_RESPONSE", "Ответ провайдера не JSON", { retryable: false });
    }
    const content = body.choices?.[0]?.message?.content;
    if (typeof content !== "string" || !content.trim()) {
      throw new ProviderError("API_BAD_RESPONSE", "Пустой ответ модели", { retryable: false });
    }
    const usageCandidate = body.usage;
    const usageComplete =
      usageCandidate !== undefined &&
      usageCandidate !== null &&
      [
        usageCandidate.prompt_cache_hit_tokens,
        usageCandidate.prompt_cache_miss_tokens,
        usageCandidate.completion_tokens,
      ].every((value) => typeof value === "number" && Number.isFinite(value) && value >= 0);
    return {
      content,
      model: body.model ?? this.config.model,
      ...(usageComplete && usageCandidate
        ? {
            usage: {
              cacheHitTokens: usageCandidate.prompt_cache_hit_tokens as number,
              cacheMissTokens: usageCandidate.prompt_cache_miss_tokens as number,
              outputTokens: usageCandidate.completion_tokens as number,
            },
          }
        : {}),
      ...(body.charge?.amount !== undefined
        ? {
            confirmedChargeAmount: body.charge.amount,
            ...(body.charge.currency ? { currency: body.charge.currency } : {}),
            ...(body.charge.tariffVersion ? { tariffVersion: body.charge.tariffVersion } : {}),
          }
        : {}),
    };
  }
}

export interface FixtureReply {
  content: string;
  model?: string;
  usage?: TokenUsageLike | null;
  confirmedChargeAmount?: number;
  currency?: string;
  tariffVersion?: string;
}

export interface FixtureErrorReply {
  error: {
    code: ProviderErrorCode;
    status?: number;
    retryable?: boolean;
    message?: string;
  };
}

export type FixtureQueueItem = FixtureReply | FixtureErrorReply | string;

export class FixtureLearningTransport implements LearningTransport {
  readonly kind = "fixture" as const;
  calls: LearningChatRequest[] = [];
  private readonly queue: FixtureQueueItem[];
  private readonly defaultUsage: TokenUsageLike | null;

  constructor(queue: FixtureQueueItem[], options: { usage?: TokenUsageLike | null } = {}) {
    this.queue = [...queue];
    this.defaultUsage = options.usage === undefined ? { cacheHitTokens: 120, cacheMissTokens: 180, outputTokens: 160 } : options.usage;
  }

  async chat(request: LearningChatRequest): Promise<LearningChatResponse> {
    this.calls.push(request);
    const next = this.queue.shift();
    if (next === undefined) throw new ProviderError("API_BAD_RESPONSE", "FixtureTransport: закончились ответы");
    if (typeof next === "string") {
      return {
        content: next,
        model: "fixture",
        ...(this.defaultUsage ? { usage: { ...this.defaultUsage } } : {}),
      };
    }
    if ("error" in next) {
      throw new ProviderError(next.error.code, next.error.message ?? next.error.code, {
        status: next.error.status,
        retryable: next.error.retryable,
      });
    }
    const hasUsage = Object.prototype.hasOwnProperty.call(next, "usage") ? next.usage !== null : this.defaultUsage !== null;
    const usage = next.usage !== undefined ? next.usage : this.defaultUsage;
    return {
      content: next.content,
      model: next.model ?? "fixture",
      ...(hasUsage && usage ? { usage: { ...usage } } : {}),
      ...(next.confirmedChargeAmount !== undefined ? { confirmedChargeAmount: next.confirmedChargeAmount } : {}),
      ...(next.currency ? { currency: next.currency } : {}),
      ...(next.tariffVersion ? { tariffVersion: next.tariffVersion } : {}),
    };
  }
}

export class DryRunLearningTransport implements LearningTransport {
  readonly kind = "dry_run" as const;
  calls: LearningChatRequest[] = [];
  async chat(request: LearningChatRequest): Promise<LearningChatResponse> {
    this.calls.push(request);
    throw new ProviderError("DRY_RUN_NO_PROVIDER_CALL", "Dry-run не вызывает провайдера");
  }
}

export class HardBlockedLiveTransport implements LearningTransport {
  readonly kind = "blocked" as const;
  calls = 0;
  async chat(_request: LearningChatRequest): Promise<LearningChatResponse> {
    this.calls += 1;
    throw new ProviderError("NETWORK_DISABLED", "Живые вызовы провайдера запрещены в этой сессии");
  }
}

/**
 * Фабрика серверного транспорта. Ключ приходит только явным аргументом;
 * окружение не читается. Без `allowNetwork` и ключа возвращается блокировка.
 */
export function createServerTransport(params: {
  mode: "fixture" | "dry_run" | "live";
  config?: Omit<DeepSeekServerConfig, "apiKey" | "allowNetwork"> & { apiKey?: string | null; allowNetwork?: boolean };
  fixture?: LearningTransport;
}): LearningTransport {
  if (params.mode === "fixture") {
    return params.fixture ?? new HardBlockedLiveTransport();
  }
  if (params.mode === "dry_run") {
    return new DryRunLearningTransport();
  }
  if (!params.config || !params.config.allowNetwork || !params.config.apiKey) {
    return new HardBlockedLiveTransport();
  }
  return new DeepSeekServerTransport({
    ...params.config,
    apiKey: params.config.apiKey,
    allowNetwork: params.config.allowNetwork,
  });
}
