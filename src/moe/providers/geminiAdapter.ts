import { GoogleGenAI, Type } from '@google/genai';
import {
  ProviderAdapter,
  ProviderGenerateOptions,
  ProviderGenerateResult,
  ProviderStreamChunk,
  ProviderHealthState,
  ProviderRateLimitState,
  BYOKProviderConfig,
} from './types';
import { withIdleTimeout, streamIdleTimeoutError, STREAM_IDLE_TIMEOUT_MS } from './streamGuard';
import { CapabilityType } from '../types';

export class GeminiProviderAdapter implements ProviderAdapter {
  public readonly providerId: string = 'gemini';
  public readonly name: string = 'Google AI Studio (Gemini)';
  public readonly defaultModel: string;
  public readonly supportedModels: string[];

  private apiKey: string;
  private client: GoogleGenAI | null = null;
  private capabilities: Record<CapabilityType, number>;
  private maxConcurrent: number;
  private activeConcurrency = 0;
  private queuedRequests = 0;
  private healthState: ProviderHealthState = 'HEALTHY';
  private rateLimitState: ProviderRateLimitState = {
    isRateLimited: false,
    rateLimitEvents: 0,
  };
  private failureCount = 0;
  private successCount = 0;
  private latencyEmaMs = 300; // default initial baseline
  private timeoutMs: number;

  constructor(config: BYOKProviderConfig) {
    this.apiKey = config.apiKey || process.env.GEMINI_API_KEY || '';
    this.defaultModel = config.defaultModel || 'gemini-3.6-flash';
    this.supportedModels = config.supportedModels || [
      'gemini-3.6-flash',
      'gemini-3.5-flash',
      'gemini-3.5-flash-lite',
      'gemini-2.5-flash',
      'gemini-2.5-pro',
    ];
    this.capabilities = config.capabilities || {
      reasoning: 95,
      planning: 92,
      coding: 90,
      visualization: 90,
      critique: 88,
      synthesis: 96,
      retrieval: 90,
      multimodal: 95,
    };
    this.maxConcurrent = config.concurrencyLimits?.maxConcurrent || 6;
    this.timeoutMs = config.timeoutPolicy?.callTimeoutMs || 10000;

    if (this.apiKey) {
      this.client = new GoogleGenAI({ apiKey: this.apiKey });
    }
  }

  public updateApiKey(key: string): void {
    this.apiKey = key.trim();
    this.client = this.apiKey ? new GoogleGenAI({ apiKey: this.apiKey }) : null;
    if (this.apiKey && this.healthState === 'UNAVAILABLE') {
      this.healthState = 'HEALTHY';
    }
  }

  public hasApiKey(): boolean {
    return Boolean(this.apiKey && this.apiKey.length > 5);
  }

  public getCapabilities(): Record<CapabilityType, number> {
    return { ...this.capabilities };
  }

  public getRateLimitState(): ProviderRateLimitState {
    this.checkCooldownRecovery();
    return { ...this.rateLimitState };
  }

  public getHealthState(): ProviderHealthState {
    this.checkCooldownRecovery();
    if (!this.hasApiKey()) return 'UNAVAILABLE';
    return this.healthState;
  }

  public getConcurrency(): { active: number; max: number; queued: number } {
    return {
      active: this.activeConcurrency,
      max: this.maxConcurrent,
      queued: this.queuedRequests,
    };
  }

  public getLatencyEmaMs(): number {
    return Math.round(this.latencyEmaMs);
  }

  private checkCooldownRecovery(): void {
    if (this.rateLimitState.isRateLimited && this.rateLimitState.resetTimeMs) {
      if (Date.now() >= this.rateLimitState.resetTimeMs) {
        this.rateLimitState.isRateLimited = false;
        this.rateLimitState.resetTimeMs = undefined;
        this.rateLimitState.retryAfterSeconds = undefined;
        if (this.healthState === 'RATE_LIMITED') {
          this.healthState = 'RECOVERING';
        }
      }
    }
  }

  public markRateLimited(retryAfterSeconds: number = 10): void {
    const now = Date.now();
    this.rateLimitState.isRateLimited = true;
    this.rateLimitState.last429Ms = now;
    this.rateLimitState.retryAfterSeconds = retryAfterSeconds;
    this.rateLimitState.resetTimeMs = now + retryAfterSeconds * 1000;
    this.rateLimitState.rateLimitEvents++;
    this.healthState = 'RATE_LIMITED';
  }

  public markFailure(isTransientOr5xx: boolean, errorMsg?: string): void {
    this.failureCount++;
    if (errorMsg && (errorMsg.includes('429') || errorMsg.includes('RESOURCE_EXHAUSTED') || errorMsg.includes('quota'))) {
      const retryMatch = errorMsg.match(/retry in ([0-9.]+)s/i) || errorMsg.match(/retryDelay":"([0-9]+)s"/);
      const seconds = retryMatch ? Math.max(1, Math.ceil(parseFloat(retryMatch[1]))) : 8;
      this.markRateLimited(seconds);
      return;
    }

    if (this.failureCount >= 3) {
      this.healthState = isTransientOr5xx ? 'DEGRADED' : 'UNAVAILABLE';
    } else {
      this.healthState = 'DEGRADED';
    }
  }

  public markSuccess(latencyMs: number): void {
    this.successCount++;
    this.failureCount = Math.max(0, this.failureCount - 1);
    this.latencyEmaMs = this.latencyEmaMs * 0.7 + latencyMs * 0.3;

    if (this.healthState === 'RECOVERING' || this.healthState === 'DEGRADED') {
      this.healthState = 'HEALTHY';
    }
    this.rateLimitState.isRateLimited = false;
  }

  // Some model/key combinations reject `thinkingConfig` on one endpoint while
  // accepting it on another (observed: 400 INVALID_ARGUMENT from
  // streamGenerateContent with thinkingBudget on gemini-3.x flash). Retry
  // once without the field instead of failing the whole request, and remember
  // the rejection per model+endpoint so subsequent calls skip the wasted
  // 400 round-trip entirely (a full request's worth of latency on Tier-1).
  private thinkingConfigRejected = new Set<string>();

  // Without thinkingBudget: 0, Gemini 3.x models think by default and THINKING
  // TOKENS COUNT AGAINST maxOutputTokens. A small output cap (Tier-1 uses 256)
  // would be eaten by hidden thinking and truncate the visible answer
  // mid-sentence with a clean finish — so the no-thinking-config path must
  // carry explicit headroom.
  private withThinkingHeadroom(cfg: any): any {
    const cap = typeof cfg.maxOutputTokens === 'number' ? cfg.maxOutputTokens : 1024;
    return { ...cfg, maxOutputTokens: Math.max(cap + 2048, 4096) };
  }

  private callWithThinkingConfigRetry(
    client: GoogleGenAI,
    model: string,
    contents: string,
    genConfig: any,
    stream = false
  ): Promise<any> {
    const invoke = (cfg: any): Promise<any> =>
      stream
        ? client.models.generateContentStream({ model, contents, config: cfg })
        : client.models.generateContent({ model, contents, config: cfg });

    const rejectKey = `${model}:${stream ? 'stream' : 'generate'}`;
    if (genConfig.thinkingConfig && this.thinkingConfigRejected.has(rejectKey)) {
      const { thinkingConfig, ...rest } = genConfig;
      return invoke(this.withThinkingHeadroom(rest));
    }

    let call = invoke(genConfig);
    if (genConfig.thinkingConfig) {
      call = call.catch((err: any) => {
        const msg = err?.message || String(err);
        if (!/\b400\b|INVALID_ARGUMENT/i.test(msg)) throw err;
        console.warn(`[gemini] thinkingConfig rejected on ${stream ? 'stream' : 'generate'} for ${model}; retrying without it (remembered for this session)`);
        this.thinkingConfigRejected.add(rejectKey);
        const { thinkingConfig, ...rest } = genConfig;
        return invoke(this.withThinkingHeadroom(rest));
      });
    }
    return call;
  }

  public async healthCheck(): Promise<boolean> {
    if (!this.hasApiKey()) return false;
    try {
      if (!this.client) {
        this.client = new GoogleGenAI({ apiKey: this.apiKey });
      }
      const test = await this.client.models.generateContent({
        model: this.defaultModel,
        contents: 'PING: respond with OK',
        config: { maxOutputTokens: 5 },
      });
      const ok = Boolean(test.text);
      if (ok) this.markSuccess(100);
      return ok;
    } catch (err: any) {
      this.markFailure(true, err?.message);
      return false;
    }
  }

  public async generate(options: ProviderGenerateOptions): Promise<ProviderGenerateResult> {
    const requestKey = options.apiKey?.trim();
    if (!requestKey && !this.hasApiKey()) {
      throw new Error(`Provider [${this.providerId}] is missing API key configuration.`);
    }

    this.checkCooldownRecovery();
    if (this.rateLimitState.isRateLimited) {
      throw new Error(`Provider [${this.providerId}] is currently rate limited. Retry after ${this.rateLimitState.retryAfterSeconds || 8}s`);
    }

    const queueStart = Date.now();
    await this.acquireSlot();
    const queueWaitMs = Date.now() - queueStart;

    const callStart = Date.now();
    try {
      // Request-scoped credentials never touch adapter state.
      const client = requestKey
        ? new GoogleGenAI({ apiKey: requestKey })
        : (this.client || (this.client = new GoogleGenAI({ apiKey: this.apiKey })));

      const targetModel = options.model || this.defaultModel;
      const timeoutMs = options.timeoutMs || this.timeoutMs;

      const isPlain = options.plainText || options.responseMimeType === 'text/plain';
      const genConfig: any = {
        systemInstruction: options.systemInstruction,
        temperature: options.temperature ?? 0.3,
        maxOutputTokens: options.maxTokens || 1024,
      };

      // Tier-1 fast path: disable thinking for minimum latency on flash models.
      // Thinking mode on Gemini 3.x flash adds significant pre-generation latency.
      // Only disable for plain-text direct calls — structured JSON needs reasoning.
      if (isPlain) {
        genConfig.thinkingConfig = { thinkingBudget: 0 };
      }

      if (!isPlain) {
        genConfig.responseMimeType = 'application/json';
        if (options.jsonSchema) {
          genConfig.responseSchema = options.jsonSchema;
        } else {
          genConfig.responseSchema = {
            type: Type.OBJECT,
            properties: {
              headline: { type: Type.STRING },
              argumentType: { type: Type.STRING },
              thoughtProcess: { type: Type.STRING },
              content: { type: Type.STRING },
              confidenceScore: { type: Type.INTEGER },
              verifiedFacts: {
                type: Type.ARRAY,
                items: { type: Type.STRING },
              },
              calculations: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    expression: { type: Type.STRING },
                    evaluatedResult: { type: Type.STRING },
                  },
                  required: ['expression', 'evaluatedResult'],
                },
              },
            },
            required: ['headline', 'argumentType', 'thoughtProcess', 'content', 'confidenceScore'],
          };
        }
      }

      const geminiCall = this.callWithThinkingConfigRetry(client, targetModel, options.prompt, genConfig);

      let timeoutId: any;
      const timeoutPromise = new Promise<never>((_, reject) => {
        timeoutId = setTimeout(() => {
          reject(new Error(`Gemini [${targetModel}] call timed out after ${timeoutMs}ms`));
        }, timeoutMs);
      });

      const response = await Promise.race([geminiCall, timeoutPromise]);
      clearTimeout(timeoutId);

      const latencyMs = Date.now() - callStart;
      this.markSuccess(latencyMs);

      const rawText = response.text || '';
      const promptTokens = response.usageMetadata?.promptTokenCount || Math.ceil(options.prompt.length / 4);
      const completionTokens = response.usageMetadata?.candidatesTokenCount || Math.ceil(rawText.length / 4);

      return {
        rawText,
        providerId: this.providerId,
        modelId: targetModel,
        promptTokens,
        completionTokens,
        latencyMs,
        queueWaitMs,
      };
    } catch (err: any) {
      const latencyMs = Date.now() - callStart;
      const msg = err?.message || String(err);
      this.markFailure(true, msg);
      throw new Error(`Gemini Provider Error: ${msg}`);
    } finally {
      this.releaseSlot();
    }
  }

  public async stream(
    options: ProviderGenerateOptions,
    onChunk: (chunk: ProviderStreamChunk) => void
  ): Promise<ProviderGenerateResult> {
    const requestKey = options.apiKey?.trim();
    if (!requestKey && !this.hasApiKey()) {
      throw new Error(`Provider [${this.providerId}] is missing API key configuration.`);
    }

    this.checkCooldownRecovery();
    const queueStart = Date.now();
    await this.acquireSlot();
    const queueWaitMs = Date.now() - queueStart;

    const callStart = Date.now();
    try {
      const client = requestKey
        ? new GoogleGenAI({ apiKey: requestKey })
        : (this.client || (this.client = new GoogleGenAI({ apiKey: this.apiKey })));

      const targetModel = options.model || this.defaultModel;

      // Same Tier-1 latency optimizations as generate(): cap output and
      // disable thinking mode for plain-text fast-path calls.
      const isPlain = options.plainText || options.responseMimeType === 'text/plain';
      const genConfig: any = {
        systemInstruction: options.systemInstruction,
        temperature: options.temperature ?? 0.3,
        maxOutputTokens: options.maxTokens || 1024,
      };
      if (isPlain) {
        genConfig.thinkingConfig = { thinkingBudget: 0 };
      }

      const streamResult = await this.callWithThinkingConfigRetry(client, targetModel, options.prompt, genConfig, true);

      // Idle-timeout guard: iterate the SDK async generator manually and race
      // each next() against a reset idle timer so a stalled stream can never
      // hang the SSE connection forever (generate() has a race timeout; the
      // stream path did not).
      const iterator = (streamResult as AsyncIterable<any>)[Symbol.asyncIterator]();
      const idleMs = options.timeoutMs || STREAM_IDLE_TIMEOUT_MS;
      const guard = withIdleTimeout(() => iterator.next(), this.providerId, idleMs);

      let accumulated = '';
      let finishReason: string | undefined;
      for (;;) {
        let next: IteratorResult<any>;
        try {
          next = await guard.read();
        } catch (idleErr) {
          await iterator.return?.().catch(() => {});
          throw idleErr;
        }
        if (next.done) break;
        const chunkVal = next.value as any;
        const text = chunkVal?.text || '';
        const fr = chunkVal?.candidates?.[0]?.finishReason;
        if (fr) finishReason = fr;
        if (text) {
          accumulated += text;
          onChunk({ textChunk: text, done: false });
        }
      }
      guard.cancel();

      if (finishReason === 'MAX_TOKENS') {
        // The visible answer was cut by the output cap (often because hidden
        // thinking consumed the budget). Never silent — surface in logs.
        console.warn(`[gemini] stream truncated at MAX_TOKENS for ${targetModel} (visible ${accumulated.length} chars)`);
      }

      onChunk({ textChunk: '', done: true });
      const latencyMs = Date.now() - callStart;
      this.markSuccess(latencyMs);

      return {
        rawText: accumulated,
        providerId: this.providerId,
        modelId: targetModel,
        promptTokens: Math.ceil(options.prompt.length / 4),
        completionTokens: Math.ceil(accumulated.length / 4),
        latencyMs,
        queueWaitMs,
      };
    } catch (err: any) {
      const msg = err?.message || String(err);
      onChunk({ textChunk: '', done: true, error: msg });
      this.markFailure(true, msg);
      throw new Error(`Gemini Stream Error: ${msg}`);
    } finally {
      this.releaseSlot();
    }
  }

  private async acquireSlot(): Promise<void> {
    if (this.activeConcurrency < this.maxConcurrent) {
      this.activeConcurrency++;
      return;
    }

    this.queuedRequests++;
    return new Promise((resolve) => {
      const check = () => {
        if (this.activeConcurrency < this.maxConcurrent) {
          this.activeConcurrency++;
          this.queuedRequests = Math.max(0, this.queuedRequests - 1);
          resolve();
        } else {
          setTimeout(check, 15);
        }
      };
      setTimeout(check, 15);
    });
  }

  private releaseSlot(): void {
    this.activeConcurrency = Math.max(0, this.activeConcurrency - 1);
  }
}
