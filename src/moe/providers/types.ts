import { CapabilityType } from '../types';

export type ProviderHealthState =
  | 'HEALTHY'
  | 'DEGRADED'
  | 'RATE_LIMITED'
  | 'UNAVAILABLE'
  | 'RECOVERING';

export type ProviderCostTier = 'free' | 'low' | 'medium' | 'high';

export interface ProviderRateLimitState {
  isRateLimited: boolean;
  resetTimeMs?: number;
  retryAfterSeconds?: number;
  last429Ms?: number;
  rateLimitEvents: number;
}

export interface ProviderTimeoutPolicy {
  callTimeoutMs: number;
  maxRetries: number;
  backoffBaseMs: number;
  backoffMaxMs: number;
}

export interface ProviderConcurrencyLimit {
  maxConcurrent: number;
}

export interface BYOKProviderConfig {
  providerId: string;
  name: string;
  baseUrl?: string;
  apiKey?: string;
  supportedModels: string[];
  defaultModel: string;
  fallbackModel?: string;
  capabilities: Record<CapabilityType, number>;
  concurrencyLimits: ProviderConcurrencyLimit;
  timeoutPolicy: ProviderTimeoutPolicy;
  priority: number; // 1 (highest) to 10 (lowest)
  costTier: ProviderCostTier;
  healthState?: ProviderHealthState;
  rateLimitState?: ProviderRateLimitState;
  customHeaders?: Record<string, string>;
  /** User tiers permitted to use this provider (model pool gate). */
  allowedTiers?: import('../types').UserTier[];
}

export interface ProviderGenerateOptions {
  model?: string;
  systemInstruction: string;
  prompt: string;
  temperature?: number;
  maxTokens?: number;
  jsonSchema?: any;
  plainText?: boolean;
  responseMimeType?: string;
  signal?: AbortSignal;
  timeoutMs?: number;
  /**
   * Request-scoped credential resolved from the authenticated user's BYOK
   * store. When present, adapters MUST use it for this call only and MUST NOT
   * persist it into adapter/global state.
   */
  apiKey?: string;
  /** Full per-request BYOK key set, keyed by provider id. */
  requestApiKeys?: RequestApiKeys;
}

export interface RequestApiKeys {
  geminiKey?: string;
  groqKey?: string;
  openRouterKey?: string;
  openAIKey?: string;
  cloudflareKey?: string;
  /** Cloudflare Workers AI account id — paired with cloudflareKey. */
  cloudflareAccountId?: string;
  /** Extendable OpenAI-compatible providers the user added. */
  customOpenAIProviders?: CustomOpenAICredential[];
}

export interface CustomOpenAICredential {
  id?: string;
  name: string;
  baseUrl: string;
  apiKey?: string;
  defaultModel: string;
  fallbackModel?: string;
  supportedModels?: string[];
  capabilities?: Partial<Record<import('../types').CapabilityType, number>>;
  allowedTiers?: import('../types').UserTier[];
}

export interface ProviderStreamChunk {
  textChunk: string;
  done: boolean;
  error?: string;
}

export interface ProviderGenerateResult {
  rawText: string;
  providerId: string;
  modelId: string;
  promptTokens: number;
  completionTokens: number;
  latencyMs: number;
  queueWaitMs?: number;
  rateLimitRemaining?: number;
}

export interface ProviderAdapter {
  readonly providerId: string;
  readonly name: string;
  readonly defaultModel: string;
  readonly supportedModels: string[];
  
  generate(options: ProviderGenerateOptions): Promise<ProviderGenerateResult>;
  stream(
    options: ProviderGenerateOptions,
    onChunk: (chunk: ProviderStreamChunk) => void
  ): Promise<ProviderGenerateResult>;
  
  getCapabilities(): Record<CapabilityType, number>;
  healthCheck(): Promise<boolean>;
  getRateLimitState(): ProviderRateLimitState;
  getHealthState(): ProviderHealthState;
  getConcurrency(): { active: number; max: number; queued: number };
  getLatencyEmaMs(): number;
  
  markRateLimited(retryAfterSeconds?: number): void;
  markFailure(isTransientOr5xx: boolean, errorMsg?: string): void;
  markSuccess(latencyMs: number): void;
  
  updateApiKey(key: string): void;
  hasApiKey(): boolean;
}

/**
 * Failover shaping for a single execute call. All fields optional; when
 * absent the pool preserves its historical behavior (full candidate cascade,
 * 12s cooldown-rescue cap, no deadline).
 */
export interface FailoverPolicy {
  /** Absolute wall-clock deadline (Date.now() based). No new attempt starts past it. */
  deadlineMs?: number;
  /** Cap how many ranked candidates are attempted before giving up. */
  maxCandidates?: number;
  /** Cap the last-resort cooldown-rescue wait in ms. 0 disables the rescue. */
  cooldownWaitCapMs?: number;
  /** Clamp applied to every individual provider attempt's timeout. */
  attemptTimeoutCapMs?: number;
  /**
   * Streaming hedge delay: when set and >=2 candidates exist, the #2
   * candidate is started in parallel if the leader has not emitted its first
   * token within this many ms. First token wins; the loser's stream is
   * dropped pre-token, so the client never sees duplicated text.
   */
  hedgeDelayMs?: number;
}

export interface ProviderSelectionCriteria {
  requiredCapability?: CapabilityType;
  minimumCapabilityScore?: number;
  preferredProviderId?: string;
  preferredModel?: string;
  /**
   * Hard allowlist: only these provider ids may appear in the candidate
   * cascade. Used by the Tier-1 fast path to bound the failover set to
   * known-fast providers. Undefined = no restriction.
   */
  allowedProviderIds?: string[];
  temperature?: number;
  maxTokens?: number;
  /** Optional failover shaping (deadline, candidate cap, rescue cap). */
  failoverPolicy?: FailoverPolicy;
  /**
   * Scoring profile for candidate ranking. 'balanced' (default) weights
   * capability highest; 'fast' weights latency EMA highest — used by the
   * latency-critical Tier-1 path so quick free-tier providers outrank a
   * slow primary.
   */
  scoringProfile?: 'balanced' | 'fast';
  /**
   * Requester's account tier. Used by the model pool to steer lower tiers
   * toward capacity-appropriate models and unlock higher tiers' full strength.
   * Defaults to 'free' when absent.
   */
  userTier?: import('../types').UserTier;
}

export interface ProviderExecutionTelemetry {
  providerId: string;
  modelId: string;
  providerQueueWaitMs: number;
  providerLatencyMs: number;
  providerRetryCount: number;
  providerFailureCount: number;
  providerFailoverCount: number;
  providerConcurrency: number;
  providerRateLimitEvents: number;
}
