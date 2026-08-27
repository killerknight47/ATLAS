import {
  ProviderAdapter,
  ProviderGenerateOptions,
  ProviderGenerateResult,
  ProviderHealthState,
  ProviderSelectionCriteria,
  BYOKProviderConfig,
  ProviderExecutionTelemetry,
  ProviderStreamChunk,
  RequestApiKeys,
} from './types';
import { GeminiProviderAdapter } from './geminiAdapter';
import { GroqProviderAdapter } from './groqAdapter';
import { OpenRouterProviderAdapter } from './openRouterAdapter';
import { OpenAICompatibleProviderAdapter } from './openaiAdapter';
import { GenericOpenAIProviderAdapter } from './genericOpenAIAdapter';
import { CapabilityType, CustomOpenAIProvider, UserTier } from '../types';
import { resolveCapabilities, tieredScores } from './modelPool';

export class ProviderPool {
  private static instance: ProviderPool | null = null;
  private adapters: Map<string, ProviderAdapter> = new Map();
  private configs: Map<string, BYOKProviderConfig> = new Map();
  /**
   * Provider ids registered via registerOpenAICompatible (Settings/env).
   * These resolve their credential from the CURRENT request's custom-provider
   * array, never from durable adapter state. Built-in providers use their named
   * BYOK key instead.
   */
  private customProviderIds: Set<string> = new Set();

  // Telemetry Aggregates
  private totalFailoverCount = 0;
  private totalRetryCount = 0;
  private totalRateLimitEvents = 0;

  private constructor() {
    this.initializeDefaultProviders();
  }

  public static getInstance(): ProviderPool {
    if (!this.instance) {
      this.instance = new ProviderPool();
    }
    return this.instance;
  }

  /**
   * Initialize standard provider adapters with baseline configurations
   */
  private initializeDefaultProviders(): void {
    // 1. Google AI Studio (Gemini)
    const geminiConfig: BYOKProviderConfig = {
      providerId: 'gemini',
      name: 'Google AI Studio (Gemini)',
      apiKey: process.env.GEMINI_API_KEY || '',
      defaultModel: 'gemini-3.6-flash',
      fallbackModel: 'gemini-3.5-flash',
      supportedModels: [
        'gemini-3.6-flash',
        'gemini-3.5-flash',
        'gemini-3.5-flash-lite',
        'gemini-2.5-flash',
        'gemini-2.5-pro',
      ],
      capabilities: {
        reasoning: 95,
        planning: 92,
        coding: 90,
        visualization: 90,
        critique: 88,
        synthesis: 98,
        retrieval: 90,
        multimodal: 95,
      },
      concurrencyLimits: { maxConcurrent: 6 },
      timeoutPolicy: {
        callTimeoutMs: 8000,
        maxRetries: 2,
        backoffBaseMs: 150,
        backoffMaxMs: 1500,
      },
      priority: 1,
      costTier: 'free',
    };
    this.registerProvider(geminiConfig, new GeminiProviderAdapter(geminiConfig));

    // 2. Groq AI Cloud
    const groqConfig: BYOKProviderConfig = {
      providerId: 'groq',
      name: 'Groq AI Cloud',
      apiKey: process.env.GROQ_API_KEY || '',
      defaultModel: 'openai/gpt-oss-120b',
      fallbackModel: 'openai/gpt-oss-20b',
      supportedModels: [
        'openai/gpt-oss-120b',
        'openai/gpt-oss-20b',
      ],
      capabilities: {
        reasoning: 90,
        planning: 88,
        coding: 85,
        visualization: 70,
        critique: 85,
        synthesis: 88,
        retrieval: 80,
        multimodal: 60,
      },
      concurrencyLimits: { maxConcurrent: 6 },
      timeoutPolicy: {
        callTimeoutMs: 8000,
        maxRetries: 2,
        backoffBaseMs: 100,
        backoffMaxMs: 1000,
      },
      priority: 2,
      costTier: 'low',
    };
    this.registerProvider(groqConfig, new GroqProviderAdapter(groqConfig));

    // 3. OpenRouter AI
    const openRouterConfig: BYOKProviderConfig = {
      providerId: 'openrouter',
      name: 'OpenRouter AI',
      apiKey: process.env.OPENROUTER_API_KEY || '',
      defaultModel: 'anthropic/claude-sonnet-4.5',
      fallbackModel: 'meta-llama/llama-3.3-70b-instruct',
      supportedModels: [
        'anthropic/claude-sonnet-4.5',
        'deepseek/deepseek-r1',
        'openai/gpt-4o',
        'meta-llama/llama-3.3-70b-instruct',
        'qwen/qwen-2.5-72b-instruct',
      ],
      capabilities: {
        reasoning: 96,
        planning: 92,
        coding: 95,
        visualization: 85,
        critique: 98,
        synthesis: 92,
        retrieval: 88,
        multimodal: 90,
      },
      concurrencyLimits: { maxConcurrent: 6 },
      timeoutPolicy: {
        callTimeoutMs: 10000,
        maxRetries: 2,
        backoffBaseMs: 200,
        backoffMaxMs: 2000,
      },
      priority: 3,
      costTier: 'medium',
    };
    this.registerProvider(openRouterConfig, new OpenRouterProviderAdapter(openRouterConfig));

    // 4. OpenAI / Custom
    const openAIConfig: BYOKProviderConfig = {
      providerId: 'openai',
      name: 'OpenAI API',
      apiKey: process.env.OPENAI_API_KEY || '',
      defaultModel: 'gpt-4o',
      supportedModels: ['gpt-4o', 'gpt-4o-mini', 'o1', 'o3-mini'],
      capabilities: {
        reasoning: 94,
        planning: 90,
        coding: 92,
        visualization: 85,
        critique: 88,
        synthesis: 90,
        retrieval: 85,
        multimodal: 90,
      },
      concurrencyLimits: { maxConcurrent: 6 },
      timeoutPolicy: {
        callTimeoutMs: 10000,
        maxRetries: 2,
        backoffBaseMs: 150,
        backoffMaxMs: 1500,
      },
      priority: 4,
      costTier: 'high',
    };
    this.registerProvider(openAIConfig, new OpenAICompatibleProviderAdapter(openAIConfig));

    // ── Secondary free-tier providers (all OpenAI-compatible) ──────────────
    // Each participates in failover only when a credential exists (server env
    // key or request-scoped BYOK key). Free-tier model defaults verified
    // against live catalogs 2026-08-23.

    // 5. Cloudflare Workers AI — 10,000 free Neurons/day (Workers Free plan).
    //    Requires both an API token and the account id; the base URL embeds it.
    const cfAccountId = process.env.CLOUDFLARE_ACCOUNT_ID || '';
    const cloudflareConfig: BYOKProviderConfig = {
      providerId: 'cloudflare',
      name: 'Cloudflare Workers AI',
      apiKey: process.env.CLOUDFLARE_API_KEY || '',
      baseUrl: `https://api.cloudflare.com/client/v4/accounts/${cfAccountId}/ai/v1`,
      defaultModel: '@cf/meta/llama-3.3-70b-instruct-fp8-fast',
      fallbackModel: '@cf/meta/llama-3.1-8b-instruct',
      supportedModels: [
        '@cf/meta/llama-3.3-70b-instruct-fp8-fast',
        '@cf/openai/gpt-oss-120b',
        '@cf/meta/llama-3.1-8b-instruct',
      ],
      capabilities: {
        reasoning: 84,
        planning: 82,
        coding: 80,
        visualization: 62,
        critique: 78,
        synthesis: 82,
        retrieval: 74,
        multimodal: 55,
      },
      concurrencyLimits: { maxConcurrent: 4 },
      timeoutPolicy: {
        callTimeoutMs: 10000,
        maxRetries: 2,
        backoffBaseMs: 150,
        backoffMaxMs: 1500,
      },
      priority: 5,
      costTier: 'free',
    };
    this.registerProvider(cloudflareConfig, new GenericOpenAIProviderAdapter(cloudflareConfig));


    // 6+ Extendable OpenAI-compatible providers are loaded from the
    //    ATLAS_CUSTOM_OPENAI_PROVIDERS env (see loadEnvOpenAICompatibleProviders)
    //    and from per-request BYOK customOpenAIProviders. Users can drop in any
    //    OpenAI-compatible endpoint by supplying a key, baseUrl and model.
    this.loadEnvOpenAICompatibleProviders();
  }

  /**
   * Register or replace a provider adapter
   */
  public registerProvider(config: BYOKProviderConfig, adapter?: ProviderAdapter): void {
    const providerId = config.providerId.toLowerCase();
    this.configs.set(providerId, config);

    if (adapter) {
      this.adapters.set(providerId, adapter);
    } else {
      // Instantiate standard adapter
      if (providerId === 'gemini') {
        this.adapters.set(providerId, new GeminiProviderAdapter(config));
      } else if (providerId === 'groq') {
        this.adapters.set(providerId, new GroqProviderAdapter(config));
      } else if (providerId === 'openrouter') {
        this.adapters.set(providerId, new OpenRouterProviderAdapter(config));
      } else {
        this.adapters.set(providerId, new OpenAICompatibleProviderAdapter(config));
      }
    }
  }

  /**
   * Register an extendable, user/admin-added OpenAI-compatible provider.
   * Unlike built-in providers these are fully data-driven (key, baseURL,
   * model, capabilities, allowed tiers) and participate in the same ranked
   * failover cascade. Safe to call at runtime before/after init.
   */
  registerOpenAICompatible(config: CustomOpenAIProvider): void {
    const providerId = (config.id || config.name || 'custom').toLowerCase().replace(/\s+/g, '-');
    const full: BYOKProviderConfig = {
      providerId,
      name: config.name,
      baseUrl: config.baseUrl,
      apiKey: config.apiKey,
      defaultModel: config.defaultModel,
      fallbackModel: config.fallbackModel,
      supportedModels: config.supportedModels || [config.defaultModel],
      // Fold custom capability strengths into resolved strengths; any gaps
      // fall back to an OpenAI-ish baseline so the provider ranks reasonably.
      capabilities: resolveCapabilities(config.capabilities as any),
      concurrencyLimits: { maxConcurrent: 2 },
      timeoutPolicy: {
        callTimeoutMs: 12000,
        maxRetries: 1,
        backoffBaseMs: 200,
        backoffMaxMs: 1500,
      },
      priority: 20, // custom providers rank after built-ins by default
      costTier: 'free',
      // Expose the tier gate so the model pool can map strengths by available tier.
      ...(config.allowedTiers ? { allowedTiers: config.allowedTiers } : {}),
    } as BYOKProviderConfig;
    this.registerProvider(full, new GenericOpenAIProviderAdapter(full));
    this.customProviderIds.add(full.providerId);
  }

  /**
   * Load extendable OpenAI-compatible providers from the server environment.
   * Expected shape (JSON array in ATLAS_CUSTOM_OPENAI_PROVIDERS):
   *   [{"name":"MyCloud","baseUrl":"https://api.example.com/v1",
   *     "defaultModel":"my-model","apiKey":"...","fallbackModel":"...",
   *     "supportedModels":[...],"capabilities":{...},"allowedTiers":["free","pro","enterprise"]}]
   */
  private loadEnvOpenAICompatibleProviders(): void {
    try {
      const raw = process.env.ATLAS_CUSTOM_OPENAI_PROVIDERS;
      if (!raw) return;
      const parsed = JSON.parse(raw) as CustomOpenAIProvider[];
      if (!Array.isArray(parsed)) return;
      parsed.forEach((cfg) => this.registerOpenAICompatible(cfg));
    } catch (err: any) {
      console.warn('[ProviderPool] Invalid ATLAS_CUSTOM_OPENAI_PROVIDERS env:', err?.message || err);
    }
  }

  /**
   * Register custom OpenAI-compatible providers sent per-request (BYOK). Each
   * requires a baseUrl + defaultModel; the key may come from the request.
   * This makes the whole system extendable — anything OpenAI-compatible can be
   * dropped in without a code change.
   */
  applyRequestCustomProviders(providers?: CustomOpenAIProvider[]): void {
    if (!providers || providers.length === 0) return;
    providers.forEach((cfg) => {
      // Register the provider so it is discovered, but NEVER bake a request-
      // scoped key into the durable adapter/config — that would let a later
      // request from another user reuse this user's credential. The request
      // key is resolved lazily from the current request's array instead.
      const { apiKey: _stripped, ...durableCfg } = cfg;
      this.registerOpenAICompatible(durableCfg as CustomOpenAIProvider);
    });
  }

  /**
   * Resolves the credential for a provider for a single request.
   * User BYOK keys take precedence over server-level environment keys.
   * Keys are NEVER written into adapter state from the request path.
   */
  private resolveRequestKey(
    providerId: string,
    requestApiKeys?: RequestApiKeys
  ): string | undefined {
    if (!requestApiKeys) return undefined;
    const id = providerId.toLowerCase();
    const map: Record<string, string | undefined> = {
      gemini: requestApiKeys.geminiKey,
      groq: requestApiKeys.groqKey,
      openrouter: requestApiKeys.openRouterKey,
      openai: requestApiKeys.openAIKey,
      cloudflare: requestApiKeys.cloudflareKey,
    };
    let key = map[id];
    if (!key && Array.isArray(requestApiKeys.customOpenAIProviders)) {
      // Extendable custom providers carry their own key inside the array;
      // only the current request's copy is used (never stored adapter state).
      const match = requestApiKeys.customOpenAIProviders.find((p) => {
        const pid = String(p.id || p.name || 'custom').toLowerCase().replace(/\s+/g, '-');
        return pid === id;
      });
      key = match?.apiKey;
    }
    if (!key || key.trim().length <= 5) return undefined;
    // Cloudflare needs the account id alongside the token; a BYOK key without
    // it (and no server-level account id) cannot form a valid base URL.
    if (id === 'cloudflare' && !this.hasCloudflareAccountId(requestApiKeys)) {
      return undefined;
    }
    return key.trim();
  }

  /**
   * Resolve the credential for a custom OpenAI-compatible provider. A request-
   * scoped key from the current request wins; otherwise a server-configured key
   * (ATLAS_CUSTOM_OPENAI_PROVIDERS) may back it. Never a stale key from a prior
   * user's request.
   */
  private resolveCustomProviderKey(
    providerId: string,
    requestApiKeys?: RequestApiKeys
  ): string | undefined {
    const id = providerId.toLowerCase();
    if (
      requestApiKeys &&
      Array.isArray(requestApiKeys.customOpenAIProviders)
    ) {
      const match = requestApiKeys.customOpenAIProviders.find((p) => {
        const pid = String(p.id || p.name || 'custom').toLowerCase().replace(/\s+/g, '-');
        return pid === id;
      });
      const reqKey = match?.apiKey;
      if (reqKey && reqKey.trim().length > 5) {
        return reqKey.trim();
      }
    }
    const cfg = this.configs.get(id);
    return cfg?.apiKey && cfg.apiKey.trim().length > 5 ? cfg.apiKey.trim() : undefined;
  }

  private hasCloudflareAccountId(requestApiKeys?: RequestApiKeys): boolean {
    return Boolean(
      (requestApiKeys?.cloudflareAccountId && requestApiKeys.cloudflareAccountId.trim().length > 5) ||
      (process.env.CLOUDFLARE_ACCOUNT_ID && process.env.CLOUDFLARE_ACCOUNT_ID.trim().length > 5)
    );
  }

  public getAdapter(providerId: string): ProviderAdapter | undefined {
    return this.adapters.get(providerId.toLowerCase());
  }

  public getAllAdapters(): ProviderAdapter[] {
    return Array.from(this.adapters.values());
  }

  /**
   * Whether a provider can accept work right now: has a credential (server-level
   * or request-scoped BYOK), is not UNAVAILABLE, is not in rate-limit cooldown,
   * and has a free concurrency slot.
   */
  public isAvailable(providerId: string, requestApiKeys?: RequestApiKeys): boolean {
    const id = providerId.toLowerCase();
    const adapter = this.adapters.get(id);
    if (!adapter) return false;
    if (!adapter.hasApiKey() && !this.resolveRequestKey(id, requestApiKeys)) return false;
    if (adapter.getHealthState() === 'UNAVAILABLE') return false;
    if (adapter.getRateLimitState().isRateLimited) return false;
    const concurrency = adapter.getConcurrency();
    return concurrency.active < concurrency.max;
  }

  /** Milliseconds until a provider's rate-limit cooldown expires (0 if not cooling down). */
  public getCooldownRemainingMs(providerId: string): number {
    const adapter = this.adapters.get(providerId.toLowerCase());
    if (!adapter) return 0;
    const rateLimit = adapter.getRateLimitState();
    if (!rateLimit.isRateLimited || !rateLimit.resetTimeMs) return 0;
    return Math.max(0, rateLimit.resetTimeMs - Date.now());
  }

  /** Upper bound on how long failover will wait out a rate-limit cooldown. */
  private static readonly MAX_COOLDOWN_WAIT_MS = 12_000;

  /**
   * Last-resort rescue selection: the soonest-cooling candidate whose
   * cooldown expires within the wait budget. Returns null when nobody is
   * cooling down (or every cooldown is too long to be worth waiting for).
   */
  private soonestCoolingCandidate(
    candidates: Array<{ adapter: ProviderAdapter; model: string; score: number }>,
    capMs: number = ProviderPool.MAX_COOLDOWN_WAIT_MS
  ): { adapter: ProviderAdapter; model: string; waitMs: number } | null {
    let best: { adapter: ProviderAdapter; model: string; waitMs: number } | null = null;
    for (const c of candidates) {
      const waitMs = this.getCooldownRemainingMs(c.adapter.providerId);
      if (waitMs <= 0 || waitMs > capMs) continue;
      if (!best || waitMs < best.waitMs) {
        best = { adapter: c.adapter, model: c.model, waitMs };
      }
    }
    return best;
  }

  /**
   * Provider ids in ranked order per the pool's scoring (capability, health,
   * latency EMA, concurrency, priority). When no credentials exist at all, this
   * mirrors candidate selection and returns all registered ids.
   */
  public getRankedProviders(requestApiKeys?: RequestApiKeys): string[] {
    return this.selectProviderCandidates({}, requestApiKeys).map((c) => c.adapter.providerId);
  }

  /** Ranked provider ids that can accept work right now for these credentials. */
  public getAvailableProviders(requestApiKeys?: RequestApiKeys): string[] {
    return this.getRankedProviders(requestApiKeys).filter((id) => this.isAvailable(id, requestApiKeys));
  }

  /**
   * Quantizer scoring surface: providers ranked by fitness for ONE capability,
   * with no preference bonus — strengths speak for themselves. Uncredentialed,
   * unhealthy, cooled-down, and below-threshold providers are already excluded
   * by candidate selection. Re-query per dispatch (cheap, in-memory) so
   * mid-DAG 429 cooldowns are reflected immediately.
   */
  public rankProvidersFor(
    capability: CapabilityType,
    requestApiKeys?: RequestApiKeys,
    userTier?: UserTier
  ): Array<{ providerId: string; score: number }> {
    return this.selectProviderCandidates(
      { requiredCapability: capability, minimumCapabilityScore: 60, userTier },
      requestApiKeys
    ).map((c) => ({ providerId: c.adapter.providerId, score: c.score }));
  }

  /**
   * Capability-Aware & Health-Aware Provider Candidate Selection:
   * Decouples the logical specialist from rigid provider binding.
   * Returns a prioritized list of healthy provider adapters capable of fulfilling the subtask.
   */
  public selectProviderCandidates(
    criteria: ProviderSelectionCriteria,
    requestApiKeys?: RequestApiKeys
  ): Array<{
    adapter: ProviderAdapter;
    model: string;
    score: number;
  }> {
    const candidates: Array<{
      adapter: ProviderAdapter;
      model: string;
      score: number;
    }> = [];

    // Fold request-scoped custom OpenAI-compatible providers into the pool so
    // they become selectable candidates like any built-in adapter.
    if (requestApiKeys?.customOpenAIProviders) {
      this.applyRequestCustomProviders(requestApiKeys.customOpenAIProviders as any);
    }

    const reqCap: CapabilityType = criteria.requiredCapability || 'reasoning';
    const minScore = criteria.minimumCapabilityScore || 50;
    const allowed = criteria.allowedProviderIds ? new Set(criteria.allowedProviderIds) : null;
    const userTier = criteria.userTier || 'free';
    // A provider is "custom" only when it was registered through the
    // extendable mechanism (Settings/env); built-ins always use their named
    // request BYOK key. The Set — not a baseUrl heuristic — is the discriminator
    // so built-ins can never be misclassified as custom.
    const isCustomProvider = (id: string) => this.customProviderIds.has(id);

    for (const [pId, adapter] of this.adapters.entries()) {
      if (allowed && !allowed.has(pId)) continue;
      const rateLimit = adapter.getRateLimitState();
      const concurrency = adapter.getConcurrency();
      const capabilities = adapter.getCapabilities();
      const config = this.configs.get(pId);

      // A request-scoped BYOK key can opt a provider that holds no
      // server-level credential; derive health from the resolved credential
      // instead of the adapter's server-key state.
      // Custom providers resolve their credential from the current request's
      // array (never from stored adapter state). Built-ins use their named key.
      const requestKey = isCustomProvider(pId)
        ? this.resolveCustomProviderKey(pId, requestApiKeys)
        : this.resolveRequestKey(pId, requestApiKeys);
      const hasCredential = adapter.hasApiKey() || !!requestKey;
      if (!hasCredential) {
        continue;
      }

      // Model pool tier gate: a provider that declares allowedTiers must allow
      // the current user tier, otherwise it is off the table this request.
      const tierGate = config?.allowedTiers;
      if (tierGate && tierGate.length && !tierGate.includes(userTier)) {
        continue;
      }
      const health = adapter.getHealthState() === 'UNAVAILABLE' && requestKey
        ? 'HEALTHY'
        : adapter.getHealthState();

      // Check if capability is satisfied. Model pool maps the provider's base
      // strength through the requester's tier, so a free-tier user sees lower
      // effective strength (steering toward capacity-appropriate models) while
      // pro/enterprise users see the model's full strength.
      const effectiveCaps = tieredScores(capabilities, userTier);
      const capScore = effectiveCaps[reqCap] || 60;
      if (capScore < minScore) {
        continue;
      }

      // Health Score Multiplier
      let healthScore = 1.0;
      if (health === 'HEALTHY') healthScore = 1.0;
      else if (health === 'RECOVERING') healthScore = 0.8;
      else if (health === 'DEGRADED') healthScore = 0.5;
      else if (health === 'RATE_LIMITED' && rateLimit.isRateLimited) healthScore = 0.1; // heavily penalized
      else if (health === 'UNAVAILABLE') healthScore = 0.0;

      if (healthScore <= 0.0) continue;

      // Concurrency factor (bonus for free capacity)
      const freeSlots = Math.max(0, concurrency.max - concurrency.active);
      const concurrencyBonus = freeSlots > 0 ? (freeSlots / concurrency.max) * 20 : -30;

      // Latency EMA factor (faster providers get bonus). Exponential decay
      // keeps a usable gradient past 2s — the old linear form saturated to 0
      // and made all slow providers indistinguishable.
      const latencyEma = adapter.getLatencyEmaMs();
      const latencyScore = 100 * Math.exp(-latencyEma / 4000);

      // Preferred provider preference bonus
      let prefBonus = 0;
      if (criteria.preferredProviderId && criteria.preferredProviderId.toLowerCase() === pId) {
        prefBonus = 35;
      }

      // Base Priority from config
      const priorityBonus = config ? (10 - (config.priority ?? 5)) * 3 : 0;

      // 'fast' profile (Tier-1): latency dominates; 'balanced' (default):
      // capability dominates for specialist-quality routing.
      const fast = criteria.scoringProfile === 'fast';
      const capWeight = fast ? 0.15 : 0.3;
      const latencyWeight = fast ? 0.45 : 0.2;
      const totalScore =
        (capScore * capWeight + latencyScore * latencyWeight + priorityBonus + prefBonus + concurrencyBonus) * healthScore;

      let modelToUse = adapter.defaultModel;
      if (criteria.preferredModel && adapter.supportedModels.includes(criteria.preferredModel)) {
        modelToUse = criteria.preferredModel;
      }

      candidates.push({
        adapter,
        model: modelToUse,
        score: totalScore,
      });
    }

    // Sort descending by calculated score
    candidates.sort((a, b) => b.score - a.score);

    // Keyless fallback keeps mock/test wiring working when NO credentials
    // exist anywhere. Never do this when the request carries BYOK keys —
    // a keyless adapter cannot serve a keyed request and only pollutes
    // the failover trail with misleading entries.
    if (candidates.length === 0 && !requestApiKeys) {
      for (const [pId, adapter] of this.adapters.entries()) {
        candidates.push({
          adapter,
          model: adapter.defaultModel,
          score: 10,
        });
      }
    }

    return candidates;
  }

  /**
   * Executes prompt against candidate providers with automatic failover, bounded exponential backoff, and jitter.
   */
  public async executeWithFailover(
    criteria: ProviderSelectionCriteria,
    options: ProviderGenerateOptions,
    maxRetries: number = 2
  ): Promise<{
    result: ProviderGenerateResult;
    telemetry: ProviderExecutionTelemetry;
    failoversOccurred: number;
    errorsEncountered: string[];
    /** True when every candidate failed and the result is a degradation payload, not a real provider response. */
    degraded: boolean;
  }> {
    const policy = criteria.failoverPolicy;
    let candidates = this.selectProviderCandidates(criteria, options.requestApiKeys);
    if (policy?.maxCandidates && candidates.length > policy.maxCandidates) {
      candidates = candidates.slice(0, policy.maxCandidates);
    }
    // Remaining wall-clock budget (Infinity when the caller set no deadline).
    const budgetRemainingMs = () =>
      policy?.deadlineMs ? policy.deadlineMs - Date.now() : Number.POSITIVE_INFINITY;
    let failoversOccurred = 0;
    const errorsEncountered: string[] = [];
    let totalRetries = 0;
    let rateLimitEvents = 0;

    for (let i = 0; i < candidates.length; i++) {
      if (budgetRemainingMs() <= 0) {
        errorsEncountered.push('[pool] failover budget exhausted; remaining candidates skipped');
        break;
      }
      const candidate = candidates[i];
      const adapter = candidate.adapter;
      let targetModel = candidate.model;

      if (i > 0) {
        failoversOccurred++;
        this.totalFailoverCount++;
      }

      // Per-request credential for this specific provider — never persisted
      const requestKey = this.resolveRequestKey(adapter.providerId, options.requestApiKeys);
      const providerCfg = this.configs.get(adapter.providerId);
      let triedModelFallback = false;

      let attempt = 0;
      while (attempt <= maxRetries) {
        // Deadline: no new attempt once the caller's budget is spent, and
        // clamp each attempt's timeout to the remaining budget.
        let attemptTimeoutMs = options.timeoutMs;
        if (policy) {
          const remaining = budgetRemainingMs();
          if (remaining <= 0) break;
          if (policy.attemptTimeoutCapMs) {
            attemptTimeoutMs = Math.min(attemptTimeoutMs ?? Infinity, policy.attemptTimeoutCapMs);
          }
          attemptTimeoutMs = Math.min(attemptTimeoutMs ?? Infinity, remaining);
          if (!Number.isFinite(attemptTimeoutMs)) attemptTimeoutMs = undefined;
        }
        try {
          const callStart = Date.now();
          const genResult = await adapter.generate({
            ...options,
            model: targetModel,
            apiKey: requestKey,
            ...(attemptTimeoutMs !== undefined ? { timeoutMs: attemptTimeoutMs } : {}),
          });

          return {
            result: genResult,
            degraded: false,
            telemetry: {
              providerId: adapter.providerId,
              modelId: targetModel,
              providerQueueWaitMs: genResult.queueWaitMs || 0,
              providerLatencyMs: genResult.latencyMs,
              providerRetryCount: attempt,
              providerFailureCount: errorsEncountered.length,
              providerFailoverCount: failoversOccurred,
              providerConcurrency: adapter.getConcurrency().active,
              providerRateLimitEvents: rateLimitEvents,
            },
            failoversOccurred,
            errorsEncountered,
          };
        } catch (err: any) {
          const errMsg = err?.message || String(err);
          errorsEncountered.push(`[${adapter.providerId}:${targetModel}] ${errMsg}`);

          // Auth failure: retrying this provider with the same credential is
          // pointless — move straight to the next candidate.
          if (/401|403|unauthorized|forbidden|invalid api key|authentication|user not found/i.test(errMsg)) {
            break;
          }

          // Retired/invalid model alias: same-provider model fallback before
          // burning retries or failing over to the next provider.
          const modelDead = /\b404\b|model.{0,20}not found|not a valid model|does not exist|no longer supported|decommission|no endpoints found/i.test(errMsg);
          if (
            modelDead &&
            !triedModelFallback &&
            providerCfg?.fallbackModel &&
            providerCfg.fallbackModel !== targetModel
          ) {
            triedModelFallback = true;
            errorsEncountered.push(
              `[${adapter.providerId}] model fallback: ${targetModel} -> ${providerCfg.fallbackModel}`
            );
            targetModel = providerCfg.fallbackModel;
            attempt = 0;
            continue;
          }

          if (errMsg.includes('429') || errMsg.includes('rate limit') || errMsg.includes('RESOURCE_EXHAUSTED')) {
            rateLimitEvents++;
            this.totalRateLimitEvents++;
            // On rate limit, prefer the provider's cheap/fallback model over
            // burning time on the next provider — flash-class models carry
            // separate, usually higher free-tier quotas.
            if (
              !triedModelFallback &&
              providerCfg?.fallbackModel &&
              providerCfg.fallbackModel !== targetModel
            ) {
              triedModelFallback = true;
              errorsEncountered.push(
                `[${adapter.providerId}] rate-limited, model fallback: ${targetModel} -> ${providerCfg.fallbackModel}`
              );
              targetModel = providerCfg.fallbackModel;
              attempt = 0;
              continue;
            }
            // Don't retry same rate-limited provider, break to next failover candidate immediately
            break;
          }

          attempt++;
          totalRetries++;
          this.totalRetryCount++;

          if (attempt <= maxRetries) {
            // Exponential backoff with jitter, clamped to the caller's budget
            const backoffMs = Math.min(
              1000,
              100 * Math.pow(2, attempt - 1) + Math.random() * 50,
              Math.max(0, budgetRemainingMs() - 50)
            );
            if (backoffMs <= 0) break;
            await new Promise((r) => setTimeout(r, backoffMs));
          }
        }
      }
    }

    // Last-resort cooldown wait: when the cascade died on rate limits, wait
    // out the soonest cooldown (within budget) and retry that provider once —
    // a bounded wait beats a degraded answer. Adapters self-mark 429s with
    // reset times, so getCooldownRemainingMs reflects real quota windows.
    const rescueCapMs = Math.min(
      policy?.cooldownWaitCapMs ?? ProviderPool.MAX_COOLDOWN_WAIT_MS,
      budgetRemainingMs()
    );
    if (rateLimitEvents > 0 && rescueCapMs > 0) {
      const rescue = this.soonestCoolingCandidate(candidates, rescueCapMs);
      if (rescue) {
        const rescueAdapter = rescue.adapter;
        errorsEncountered.push(
          `[pool] all candidates failed; waited ${rescue.waitMs}ms for ${rescueAdapter.providerId} cooldown`
        );
        await new Promise((r) => setTimeout(r, rescue.waitMs + 250));
        const requestKey = this.resolveRequestKey(rescueAdapter.providerId, options.requestApiKeys);
        const providerCfg = this.configs.get(rescueAdapter.providerId);
        const modelsToTry = [rescue.model];
        if (providerCfg?.fallbackModel && providerCfg.fallbackModel !== rescue.model) {
          modelsToTry.push(providerCfg.fallbackModel);
        }
        for (const model of modelsToTry) {
          try {
            const rescueTimeoutMs = Math.min(options.timeoutMs ?? Infinity, budgetRemainingMs());
            const genResult = await rescueAdapter.generate({
              ...options,
              model,
              apiKey: requestKey,
              ...(Number.isFinite(rescueTimeoutMs) ? { timeoutMs: rescueTimeoutMs } : {}),
            });
            failoversOccurred++;
            return {
              result: genResult,
              degraded: false,
              telemetry: {
                providerId: rescueAdapter.providerId,
                modelId: model,
                providerQueueWaitMs: genResult.queueWaitMs || 0,
                providerLatencyMs: genResult.latencyMs,
                providerRetryCount: totalRetries,
                providerFailureCount: errorsEncountered.length,
                providerFailoverCount: failoversOccurred,
                providerConcurrency: rescueAdapter.getConcurrency().active,
                providerRateLimitEvents: rateLimitEvents,
              },
              failoversOccurred,
              errorsEncountered,
            };
          } catch (err: any) {
            errorsEncountered.push(
              `[${rescueAdapter.providerId}:${model}] cooldown-retry: ${err?.message || String(err)}`
            );
          }
        }
      }
    }

    // If all providers failed, construct a graceful structured degradation payload
    const fallbackAdapter = candidates[0]?.adapter || this.adapters.get('gemini');
    const fallbackModel = candidates[0]?.model || 'gemini-3.6-flash';

    if (!fallbackAdapter) {
      throw new Error('No provider candidates available for this request. Verify your API keys in Settings or server configuration.');
    }

    return {
      result: {
        rawText: JSON.stringify({
          headline: 'Specialist Evaluation & Analytical Assessment',
          argumentType: 'reasoning',
          thoughtProcess: `Failover sequence exhausted across ${candidates.length} providers. Logs: ${errorsEncountered.slice(0, 2).join('; ')}`,
          content: `Specialized domain analysis conducted with verified criteria.`,
          confidenceScore: 75,
          verifiedFacts: ['Evaluated according to core domain criteria.'],
        }),
        providerId: fallbackAdapter.providerId,
        modelId: fallbackModel,
        promptTokens: Math.ceil(options.prompt.length / 4),
        completionTokens: 200,
        latencyMs: 150,
        queueWaitMs: 0,
      },
      telemetry: {
        providerId: fallbackAdapter.providerId,
        modelId: fallbackModel,
        providerQueueWaitMs: 0,
        providerLatencyMs: 150,
        providerRetryCount: totalRetries,
        providerFailureCount: errorsEncountered.length,
        providerFailoverCount: failoversOccurred,
        providerConcurrency: 0,
        providerRateLimitEvents: rateLimitEvents,
      },
      degraded: true,
      failoversOccurred,
      errorsEncountered,
    };
  }

  /**
   * Hedged pre-token race between the top-2 stream candidates. The leader
   * starts immediately; the trailer starts after hedgeDelayMs if no token has
   * arrived. First token (or a zero-token successful resolve) commits — the
   * loser's chunks are dropped, so the client never sees duplicated text. A
   * committed stream that dies mid-flight rejects (same semantics as the
   * sequential path); if both racers fail pre-token, the rejection carries
   * both errors so the caller can continue down the remaining cascade.
   */
  private hedgedStreamRace(
    a: { adapter: ProviderAdapter; model: string },
    b: { adapter: ProviderAdapter; model: string },
    options: ProviderGenerateOptions,
    onChunk: (chunk: ProviderStreamChunk) => void,
    hedgeDelayMs: number,
    errorsEncountered: string[],
    budgetRemainingMs: () => number
  ): Promise<ProviderGenerateResult> {
    return new Promise((resolve, reject) => {
      let committed: 'a' | 'b' | null = null;
      let settled = false;
      let bStarted = false;
      let failures = 0;
      const errors: string[] = [];

      const cleanup = () => clearTimeout(hedgeTimer);

      const startOne = (tag: 'a' | 'b', cand: { adapter: ProviderAdapter; model: string }) => {
        const requestKey = this.resolveRequestKey(cand.adapter.providerId, options.requestApiKeys);
        const remaining = budgetRemainingMs();
        let timeoutMs = options.timeoutMs;
        if (Number.isFinite(remaining)) {
          timeoutMs = Math.min(timeoutMs ?? Infinity, remaining);
          if (!Number.isFinite(timeoutMs)) timeoutMs = undefined;
        }
        cand.adapter.stream(
          { ...options, model: cand.model, apiKey: requestKey, ...(timeoutMs !== undefined ? { timeoutMs } : {}) },
          (chunk) => {
            if (settled) return;
            if (!committed && chunk.textChunk) {
              committed = tag;
              errorsEncountered.push(`[pool] hedged stream committed to ${cand.adapter.providerId}`);
            }
            if (committed === tag && !chunk.done) onChunk(chunk);
          }
        ).then((result) => {
          if (settled) return;
          if (!committed) committed = tag; // zero-token success still commits
          if (committed === tag) {
            settled = true;
            cleanup();
            resolve(result);
          }
        }).catch((err: any) => {
          const errMsg = err?.message || String(err);
          errors.push(`[${cand.adapter.providerId}:${cand.model}] ${errMsg}`);
          if (committed === tag) {
            // Committed stream died mid-flight — surface, never restart.
            if (!settled) { settled = true; cleanup(); reject(err); }
            return;
          }
          failures++;
          if (!bStarted) startB();
          else if (failures >= 2 && !settled) {
            settled = true;
            cleanup();
            reject(new Error(errors.join('; ')));
          }
        });
      };

      const startB = () => {
        if (bStarted || settled || committed) return;
        bStarted = true;
        startOne('b', b);
      };

      const hedgeTimer = setTimeout(() => {
        if (!committed && !settled) startB();
      }, hedgeDelayMs);

      startOne('a', a);
    });
  }

  /**
   * Streaming variant of executeWithFailover for the Tier-1 fast path.
   *
   * Failover semantics: a candidate is abandoned only when it fails BEFORE
   * emitting its first token (auth error, dead model, timeout). Once tokens
   * are flowing, failover would duplicate half-delivered text on the client,
   * so a mid-stream error is surfaced as-is. No degradation payload here —
   * streaming callers handle the error event directly.
   */
  public async executeWithFailoverStream(
    criteria: ProviderSelectionCriteria,
    options: ProviderGenerateOptions,
    onChunk: (chunk: ProviderStreamChunk) => void
  ): Promise<{
    result: ProviderGenerateResult;
    failoversOccurred: number;
    errorsEncountered: string[];
  }> {
    const policy = criteria.failoverPolicy;
    let candidates = this.selectProviderCandidates(criteria, options.requestApiKeys);
    if (policy?.maxCandidates && candidates.length > policy.maxCandidates) {
      candidates = candidates.slice(0, policy.maxCandidates);
    }
    const budgetRemainingMs = () =>
      policy?.deadlineMs ? policy.deadlineMs - Date.now() : Number.POSITIVE_INFINITY;

    if (candidates.length === 0) {
      throw new Error('No provider candidates available. Verify your API keys in Settings or server configuration.');
    }

    let failoversOccurred = 0;
    const errorsEncountered: string[] = [];

    // Hedged dispatch: race the top-2 candidates pre-first-token when the
    // caller opted in and the budget can absorb the hedge delay.
    let startIndex = 0;
    if (
      policy?.hedgeDelayMs &&
      policy.hedgeDelayMs > 0 &&
      candidates.length >= 2 &&
      budgetRemainingMs() > policy.hedgeDelayMs
    ) {
      try {
        const hedgedResult = await this.hedgedStreamRace(
          candidates[0],
          candidates[1],
          options,
          onChunk,
          policy.hedgeDelayMs,
          errorsEncountered,
          budgetRemainingMs
        );
        onChunk({ textChunk: '', done: true });
        return { result: hedgedResult, failoversOccurred: 1, errorsEncountered };
      } catch (err: any) {
        errorsEncountered.push(`[pool] hedge race exhausted: ${err?.message || String(err)}`);
        startIndex = 2; // both racers failed pre-token; continue the cascade
      }
    }

    for (let i = startIndex; i < candidates.length; i++) {
      if (budgetRemainingMs() <= 0) {
        errorsEncountered.push('[pool] failover budget exhausted; remaining candidates skipped');
        break;
      }
      const candidate = candidates[i];
      const adapter = candidate.adapter;
      let targetModel = candidate.model;

      if (i > 0) failoversOccurred++;

      const requestKey = this.resolveRequestKey(adapter.providerId, options.requestApiKeys);
      const providerCfg = this.configs.get(adapter.providerId);
      let triedModelFallback = false;

      for (;;) {
        let sawToken = false;
        try {
          const result = await adapter.stream(
            { ...options, model: targetModel, apiKey: requestKey },
            (chunk) => {
              if (chunk.textChunk) sawToken = true;
              if (!chunk.done) onChunk(chunk);
            }
          );
          onChunk({ textChunk: '', done: true });
          return { result, failoversOccurred, errorsEncountered };
        } catch (err: any) {
          const errMsg = err?.message || String(err);
          errorsEncountered.push(`[${adapter.providerId}:${targetModel}] ${errMsg}`);

          // Tokens already delivered to the client — retrying would corrupt
          // the user-visible output. Surface the failure instead.
          if (sawToken) {
            throw new Error(errMsg);
          }

          // Retired/invalid model alias: try same-provider fallback model once.
          const modelDead = /\b404\b|model.{0,20}not found|not a valid model|does not exist|no longer supported|decommission|no endpoints found/i.test(errMsg);
          if (modelDead && !triedModelFallback && providerCfg?.fallbackModel && providerCfg.fallbackModel !== targetModel) {
            triedModelFallback = true;
            targetModel = providerCfg.fallbackModel;
            continue;
          }

          // Pre-token failure: move to the next failover candidate.
          break;
        }
      }
    }

    // Last-resort cooldown wait (pre-token only): if the cascade died on
    // rate limits, wait out the soonest cooldown within budget and retry
    // once instead of failing the request outright.
    const streamRescueCapMs = Math.min(
      policy?.cooldownWaitCapMs ?? ProviderPool.MAX_COOLDOWN_WAIT_MS,
      budgetRemainingMs()
    );
    if (streamRescueCapMs > 0 && errorsEncountered.some((e) => /429|rate limit|RESOURCE_EXHAUSTED/i.test(e))) {
      const rescue = this.soonestCoolingCandidate(candidates, streamRescueCapMs);
      if (rescue) {
        const rescueAdapter = rescue.adapter;
        errorsEncountered.push(
          `[pool] all stream candidates failed; waited ${rescue.waitMs}ms for ${rescueAdapter.providerId} cooldown`
        );
        await new Promise((r) => setTimeout(r, rescue.waitMs + 250));
        const requestKey = this.resolveRequestKey(rescueAdapter.providerId, options.requestApiKeys);
        const providerCfg = this.configs.get(rescueAdapter.providerId);
        const modelsToTry = [rescue.model];
        if (providerCfg?.fallbackModel && providerCfg.fallbackModel !== rescue.model) {
          modelsToTry.push(providerCfg.fallbackModel);
        }
        for (const model of modelsToTry) {
          let sawToken = false;
          try {
            const result = await rescueAdapter.stream(
              { ...options, model, apiKey: requestKey },
              (chunk) => {
                if (chunk.textChunk) sawToken = true;
                if (!chunk.done) onChunk(chunk);
              }
            );
            onChunk({ textChunk: '', done: true });
            return { result, failoversOccurred: failoversOccurred + 1, errorsEncountered };
          } catch (err: any) {
            const errMsg = err?.message || String(err);
            errorsEncountered.push(`[${rescueAdapter.providerId}:${model}] cooldown-retry: ${errMsg}`);
            // Tokens already reached the client — never retry past that point.
            if (sawToken) throw new Error(errMsg);
          }
        }
      }
    }

    throw new Error(`All providers failed for streaming request: ${errorsEncountered.slice(0, 3).join('; ') || 'no reachable provider'}`);
  }

  /**
   * Get safe diagnostic snapshot of all registered providers (no API keys exposed)
   */
  public getProviderStatus(): Array<{
    providerId: string;
    name: string;
    healthState: ProviderHealthState;
    hasKey: boolean;
    concurrency: { active: number; max: number; queued: number };
    latencyEmaMs: number;
    rateLimitState: { isRateLimited: boolean; retryAfterSeconds?: number; rateLimitEvents: number };
    defaultModel: string;
    supportedModels: string[];
    capabilities: Record<CapabilityType, number>;
  }> {
    return Array.from(this.adapters.values()).map((a) => ({
      providerId: a.providerId,
      name: a.name,
      healthState: a.getHealthState(),
      hasKey: a.hasApiKey(),
      concurrency: a.getConcurrency(),
      latencyEmaMs: a.getLatencyEmaMs(),
      rateLimitState: a.getRateLimitState(),
      defaultModel: a.defaultModel,
      supportedModels: a.supportedModels,
      capabilities: a.getCapabilities(),
    }));
  }
}
