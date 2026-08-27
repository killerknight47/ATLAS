import {
  ProviderAdapter,
  ProviderGenerateOptions,
  ProviderGenerateResult,
  ProviderStreamChunk,
  ProviderHealthState,
  ProviderRateLimitState,
  BYOKProviderConfig,
} from './types';
import { withIdleTimeout } from './streamGuard';
import { CapabilityType } from '../types';

export class GroqProviderAdapter implements ProviderAdapter {
  public readonly providerId: string = 'groq';
  public readonly name: string = 'Groq AI Cloud';
  public readonly defaultModel: string;
  public readonly supportedModels: string[];

  private apiKey: string;
  private baseUrl: string;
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
  private latencyEmaMs = 180; // Groq is fast
  private timeoutMs: number;

  constructor(config: BYOKProviderConfig) {
    this.apiKey = config.apiKey || process.env.GROQ_API_KEY || '';
    this.baseUrl = (config.baseUrl || 'https://api.groq.com/openai/v1').replace(/\/+$/, '');
    // llama-3.3-70b-versatile and llama-3.1-8b-instant were decommissioned by
    // Groq on 2026-08-16; gpt-oss is the recommended migration target.
    this.defaultModel = config.defaultModel || 'openai/gpt-oss-120b';
    this.supportedModels = config.supportedModels || [
      'openai/gpt-oss-120b',
      'openai/gpt-oss-20b',
    ];
    this.capabilities = config.capabilities || {
      reasoning: 90,
      planning: 88,
      coding: 85,
      visualization: 70,
      critique: 82,
      synthesis: 88,
      retrieval: 80,
      multimodal: 60,
    };
    this.maxConcurrent = config.concurrencyLimits?.maxConcurrent || 6;
    this.timeoutMs = config.timeoutPolicy?.callTimeoutMs || 10000;
  }

  public updateApiKey(key: string): void {
    this.apiKey = key.trim();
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
    if (errorMsg && (errorMsg.includes('429') || errorMsg.includes('rate limit') || errorMsg.includes('quota'))) {
      const retryMatch = errorMsg.match(/retry in ([0-9.]+)s/i) || errorMsg.match(/([0-9]+) seconds/i);
      const seconds = retryMatch ? Math.max(1, Math.ceil(parseFloat(retryMatch[1]))) : 10;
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

  public async healthCheck(): Promise<boolean> {
    if (!this.hasApiKey()) return false;
    try {
      const resp = await fetch(`${this.baseUrl}/models`, {
        headers: { Authorization: `Bearer ${this.apiKey}` },
      });
      const ok = resp.ok;
      if (ok) this.markSuccess(80);
      else this.markFailure(false, `Status ${resp.status}`);
      return ok;
    } catch (err: any) {
      this.markFailure(true, err?.message);
      return false;
    }
  }

  public async generate(options: ProviderGenerateOptions): Promise<ProviderGenerateResult> {
    const effectiveKey = options.apiKey?.trim() || this.apiKey;
    if (!effectiveKey || effectiveKey.length <= 5) {
      throw new Error(`Provider [${this.providerId}] is missing API key configuration.`);
    }

    this.checkCooldownRecovery();
    if (this.rateLimitState.isRateLimited) {
      throw new Error(`Provider [${this.providerId}] is currently rate limited. Retry after ${this.rateLimitState.retryAfterSeconds || 10}s`);
    }

    const queueStart = Date.now();
    await this.acquireSlot();
    const queueWaitMs = Date.now() - queueStart;

    const callStart = Date.now();
    const controller = new AbortController();
    const timeoutMs = options.timeoutMs || this.timeoutMs;
    const timer = setTimeout(() => controller.abort(), timeoutMs);

    try {
      const targetModel = options.model || this.defaultModel;
      const isPlain = options.plainText || options.responseMimeType === 'text/plain';
      const requestBody: any = {
        model: targetModel,
        messages: [
          {
            role: 'system',
            content: isPlain
              ? options.systemInstruction
              : `${options.systemInstruction}\nReturn ONLY valid JSON matching requested output schema.`,
          },
          { role: 'user', content: options.prompt },
        ],
        temperature: options.temperature ?? 0.3,
        max_tokens: options.maxTokens || 2048,
      };

      if (!isPlain) {
        requestBody.response_format = { type: 'json_object' };
      }

      const resp = await fetch(`${this.baseUrl}/chat/completions`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${effectiveKey}`,
        },
        body: JSON.stringify(requestBody),
        signal: options.signal || controller.signal,
      });
      clearTimeout(timer);

      if (resp.status === 429) {
        const retryHeader = resp.headers.get('retry-after');
        const seconds = retryHeader ? parseInt(retryHeader, 10) : 10;
        this.markRateLimited(seconds);
        throw new Error(`Groq rate limit exceeded (HTTP 429). Retry in ${seconds}s.`);
      }

      if (!resp.ok) {
        const errText = await resp.text();
        this.markFailure(resp.status >= 500, `HTTP ${resp.status}: ${errText}`);
        throw new Error(`Groq HTTP ${resp.status}: ${errText}`);
      }

      const data = await resp.json();
      const latencyMs = Date.now() - callStart;
      this.markSuccess(latencyMs);

      const rawText = data.choices?.[0]?.message?.content || '';
      const promptTokens = data.usage?.prompt_tokens || Math.ceil(options.prompt.length / 4);
      const completionTokens = data.usage?.completion_tokens || Math.ceil(rawText.length / 4);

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
      clearTimeout(timer);
      const msg = err?.message || String(err);
      this.markFailure(true, msg);
      throw new Error(`Groq Provider Error: ${msg}`);
    } finally {
      this.releaseSlot();
    }
  }

  public async stream(
    options: ProviderGenerateOptions,
    onChunk: (chunk: ProviderStreamChunk) => void
  ): Promise<ProviderGenerateResult> {
    const effectiveKey = options.apiKey?.trim() || this.apiKey;
    if (!effectiveKey || effectiveKey.length <= 5) {
      throw new Error(`Provider [${this.providerId}] is missing API key configuration.`);
    }

    this.checkCooldownRecovery();
    const queueStart = Date.now();
    await this.acquireSlot();
    const queueWaitMs = Date.now() - queueStart;

    const callStart = Date.now();
    try {
      const targetModel = options.model || this.defaultModel;
      const resp = await fetch(`${this.baseUrl}/chat/completions`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${effectiveKey}`,
        },
        body: JSON.stringify({
          model: targetModel,
          messages: [
            { role: 'system', content: options.systemInstruction },
            { role: 'user', content: options.prompt },
          ],
          stream: true,
          temperature: options.temperature ?? 0.3,
          max_tokens: options.maxTokens || 2048,
        }),
      });

      if (!resp.ok) {
        const errText = await resp.text();
        throw new Error(`Groq Stream HTTP ${resp.status}: ${errText}`);
      }

      const reader = resp.body?.getReader();
      const decoder = new TextDecoder();
      let accumulated = '';

      const guard = withIdleTimeout(() => reader!.read(), this.providerId, options.timeoutMs);
      if (reader) {
        let done = false;
        while (!done) {
          const { value, done: readerDone } = await guard.read();
          done = readerDone;
          if (value) {
            const raw = decoder.decode(value);
            const lines = raw.split('\n').filter((l) => l.startsWith('data: '));
            for (const line of lines) {
              const payload = line.replace(/^data:\s*/, '').trim();
              if (payload === '[DONE]') continue;
              try {
                const parsed = JSON.parse(payload);
                const text = parsed.choices?.[0]?.delta?.content || '';
                if (text) {
                  accumulated += text;
                  onChunk({ textChunk: text, done: false });
                }
              } catch {}
            }
          }
        }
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
      throw new Error(`Groq Stream Error: ${msg}`);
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
