/**
 * High-intensity streaming regression suite.
 *
 * Exercises the real adapter/pool streaming code paths introduced for the
 * Tier-1 fast path. Provider HTTP/SDK boundaries are stubbed because this
 * environment holds no live provider credentials; everything above that
 * boundary (retry logic, failover orchestration, SSE reassembly, decommission
 * migration) runs as real production code.
 *
 * Run: node --experimental-strip-types test/streaming.test.ts
 */
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';

import { GeminiProviderAdapter } from '../src/moe/providers/geminiAdapter';
import { GroqProviderAdapter } from '../src/moe/providers/groqAdapter';
import { OpenRouterProviderAdapter } from '../src/moe/providers/openRouterAdapter';
import { ProviderPool } from '../src/moe/providers/pool';
import { MoEGatingNetwork } from '../src/moe/gating';
import type {
  BYOKProviderConfig,
  ProviderAdapter,
  ProviderGenerateResult,
} from '../src/moe/providers/types';

const CAPS = {
  reasoning: 90, planning: 88, coding: 85, visualization: 70,
  critique: 82, synthesis: 88, retrieval: 80, multimodal: 60,
};

function makeConfig(overrides: Partial<BYOKProviderConfig>): BYOKProviderConfig {
  return {
    providerId: 'test',
    name: 'Test',
    apiKey: 'test-key',
    supportedModels: ['m1'],
    defaultModel: 'm1',
    capabilities: CAPS,
    concurrencyLimits: { maxConcurrent: 4 },
    timeoutPolicy: { callTimeoutMs: 5000, maxRetries: 1, backoffBaseMs: 100, backoffMaxMs: 1000 },
    priority: 5,
    costTier: 'low',
    ...overrides,
  };
}

const STREAM_OPTS = {
  systemInstruction: 'sys',
  prompt: 'hello',
  temperature: 0.3,
  maxTokens: 256,
  plainText: true,
};

function asyncGen(...texts: string[]) {
  return (async function* () {
    for (const t of texts) yield { text: t };
  })();
}

// ---------------------------------------------------------------------------
// Gemini: thinkingConfig 400 retry (root cause of the production 400s)
// ---------------------------------------------------------------------------
describe('Gemini thinkingConfig retry', () => {
  function adapterWithStubClient(stubModels: any): GeminiProviderAdapter {
    const adapter = new GeminiProviderAdapter(
      makeConfig({ providerId: 'gemini', defaultModel: 'gemini-3.6-flash', supportedModels: ['gemini-3.6-flash'] })
    );
    (adapter as any).client = { models: stubModels };
    return adapter;
  }

  test('stream: 400 INVALID_ARGUMENT retries once without thinkingConfig and delivers tokens', async () => {
    const calls: any[] = [];
    const stub = {
      generateContentStream: async (params: any) => {
        calls.push(params);
        if (calls.length === 1) {
          const err: any = new Error('got status: 400 Bad Request. {"error":{"code":400,"status":"INVALID_ARGUMENT"}}');
          err.status = 400;
          throw err;
        }
        return asyncGen('Hello', ' world');
      },
    };
    const adapter = adapterWithStubClient(stub);
    const chunks: string[] = [];
    const result = await adapter.stream({ ...STREAM_OPTS }, (c) => { if (!c.done) chunks.push(c.textChunk); });

    assert.equal(calls.length, 2, 'expected exactly one retry');
    assert.ok(calls[0].config.thinkingConfig, 'first call must attempt thinkingConfig');
    assert.equal(calls[1].config.thinkingConfig, undefined, 'retry must strip thinkingConfig');
    // Without thinkingConfig the model thinks by default and thinking tokens
    // count against maxOutputTokens — the retry must add headroom so the
    // visible answer is not truncated mid-sentence (production bug: Tier-1
    // 256-token cap eaten by hidden thinking).
    assert.ok(calls[1].config.maxOutputTokens >= 4096, 'retry must add thinking headroom to maxOutputTokens');
    assert.equal(chunks.join(''), 'Hello world');
    assert.equal(result.rawText, 'Hello world');
  });

  test('stream: rejection is remembered — subsequent streams skip the wasted 400 round-trip', async () => {
    const calls: any[] = [];
    const stub = {
      generateContentStream: async (params: any) => {
        calls.push(params);
        if (params.config.thinkingConfig) {
          const err: any = new Error('got status: 400 Bad Request. {"error":{"code":400,"status":"INVALID_ARGUMENT"}}');
          err.status = 400;
          throw err;
        }
        return asyncGen('ok');
      },
    };
    const adapter = adapterWithStubClient(stub);
    await adapter.stream({ ...STREAM_OPTS }, () => {});
    await adapter.stream({ ...STREAM_OPTS }, () => {});
    assert.equal(calls.length, 3, 'first stream retries once, second must not');
    assert.ok(calls[2].config.thinkingConfig === undefined, 'second stream omits thinkingConfig from the start');
    assert.ok(calls[2].config.maxOutputTokens >= 4096, 'remembered path also carries thinking headroom');
  });

  test('stream: non-400 failure does NOT retry', async () => {
    const calls: any[] = [];
    const stub = {
      generateContentStream: async (params: any) => {
        calls.push(params);
        throw new Error('401 UNAUTHENTICATED: API key invalid');
      },
    };
    const adapter = adapterWithStubClient(stub);
    await assert.rejects(
      adapter.stream({ ...STREAM_OPTS }, () => {}),
      /401|UNAUTHENTICATED/
    );
    assert.equal(calls.length, 1, 'auth errors must not trigger the thinkingConfig retry');
  });

  test('generate: 400 also retries without thinkingConfig', async () => {
    const calls: any[] = [];
    const stub = {
      generateContent: async (params: any) => {
        calls.push(params);
        if (calls.length === 1) throw new Error('400 INVALID_ARGUMENT: bad field');
        return { text: 'ok', usageMetadata: { promptTokenCount: 3, candidatesTokenCount: 2 } };
      },
    };
    const adapter = adapterWithStubClient(stub);
    const result = await adapter.generate({ ...STREAM_OPTS });

    assert.equal(calls.length, 2);
    assert.equal(calls[1].config.thinkingConfig, undefined);
    assert.equal(result.rawText, 'ok');
  });

  test('stream: success on first attempt sends thinkingConfig and never retries', async () => {
    const calls: any[] = [];
    const stub = {
      generateContentStream: async (params: any) => {
        calls.push(params);
        return asyncGen('fine');
      },
    };
    const adapter = adapterWithStubClient(stub);
    await adapter.stream({ ...STREAM_OPTS }, () => {});
    assert.equal(calls.length, 1);
    assert.deepEqual(calls[0].config.thinkingConfig, { thinkingBudget: 0 });
  });
});

// ---------------------------------------------------------------------------
// Groq: decommissioned Llama models must be gone from defaults (2026-08-16)
// ---------------------------------------------------------------------------
describe('Groq decommissioned model migration', () => {
  test('adapter defaults no longer reference decommissioned llama models', () => {
    const adapter = new GroqProviderAdapter(
      makeConfig({ providerId: 'groq', defaultModel: '', supportedModels: undefined as any })
    );
    assert.equal(adapter.defaultModel, 'openai/gpt-oss-120b');
    assert.ok(!adapter.supportedModels.some((m) => m.includes('llama-3.3-70b-versatile')));
    assert.ok(!adapter.supportedModels.some((m) => m.includes('llama-3.1-8b-instant')));
  });
});

// ---------------------------------------------------------------------------
// OpenRouter: buffered SSE reassembly + max_tokens in stream payload
// ---------------------------------------------------------------------------
describe('OpenRouter stream robustness', () => {
  const originalFetch = globalThis.fetch;

  function stubSseFetch(chunks: string[]): { bodies: any[]; restore: () => void } {
    const bodies: any[] = [];
    const encoder = new TextEncoder();
    globalThis.fetch = (async (_url: any, init: any) => {
      bodies.push(JSON.parse(init.body));
      const stream = new ReadableStream<Uint8Array>({
        start(controller) {
          for (const c of chunks) controller.enqueue(encoder.encode(c));
          controller.close();
        },
      });
      return new Response(stream, { status: 200 });
    }) as any;
    return { bodies, restore: () => { globalThis.fetch = originalFetch; } };
  }

  function makeAdapter(): OpenRouterProviderAdapter {
    return new OpenRouterProviderAdapter(
      makeConfig({ providerId: 'openrouter', defaultModel: 'openai/gpt-oss-120b', supportedModels: ['openai/gpt-oss-120b'] })
    );
  }

  test('data: lines split across TCP chunks are reassembled, nothing dropped', async () => {
    // Deliberately fragment mid-line, mid-JSON, and across the [DONE] marker.
    const { restore } = stubSseFetch([
      'data: {"choices":[{"delta":{"content":"Hel',
      'lo"}}]}\n\nda',
      'ta: {"choices":[{"delta":{"content":" world"}}]}\n\ndata: [DO',
      'NE]\n',
    ]);
    try {
      const adapter = makeAdapter();
      const chunks: string[] = [];
      const result = await adapter.stream({ ...STREAM_OPTS }, (c) => { if (!c.done) chunks.push(c.textChunk); });
      assert.equal(chunks.join(''), 'Hello world', 'fragmented SSE lines must be reassembled losslessly');
      assert.equal(result.rawText, 'Hello world');
    } finally {
      restore();
    }
  });

  test('stream payload includes max_tokens', async () => {
    const { bodies, restore } = stubSseFetch(['data: {"choices":[{"delta":{"content":"x"}}]}\n\ndata: [DONE]\n']);
    try {
      const adapter = makeAdapter();
      await adapter.stream({ ...STREAM_OPTS, maxTokens: 321 }, () => {});
      assert.equal(bodies.length, 1);
      assert.equal(bodies[0].max_tokens, 321);
      assert.equal(bodies[0].stream, true);
    } finally {
      restore();
    }
  });

  test('partial trailing line without newline at [DONE] boundary is still parsed', async () => {
    const { restore } = stubSseFetch([
      'data: {"choices":[{"delta":{"content":"tail"}}]}\n\ndata: [DONE]',
    ]);
    try {
      const adapter = makeAdapter();
      const chunks: string[] = [];
      await adapter.stream({ ...STREAM_OPTS }, (c) => { if (!c.done) chunks.push(c.textChunk); });
      assert.equal(chunks.join(''), 'tail');
    } finally {
      restore();
    }
  });
});

// ---------------------------------------------------------------------------
// Pool: streaming failover orchestration (the core reliability guarantee)
// ---------------------------------------------------------------------------
describe('ProviderPool.executeWithFailoverStream', () => {
  function makeFakeAdapter(providerId: string, behavior: {
    failBeforeToken?: string;
    failAfterTokens?: { chunks: string[]; error: string };
    tokens?: string[];
  }): ProviderAdapter {
    let failures = 0;
    return {
      providerId,
      name: providerId,
      defaultModel: `${providerId}-default`,
      supportedModels: [`${providerId}-default`],
      async generate(): Promise<ProviderGenerateResult> {
        throw new Error('not used in stream tests');
      },
      async stream(options: any, onChunk: (c: any) => void): Promise<ProviderGenerateResult> {
        if (behavior.failBeforeToken) {
          failures++;
          throw new Error(behavior.failBeforeToken);
        }
        if (behavior.failAfterTokens) {
          for (const t of behavior.failAfterTokens.chunks) onChunk({ textChunk: t, done: false });
          failures++;
          throw new Error(behavior.failAfterTokens.error);
        }
        let raw = '';
        for (const t of behavior.tokens || []) {
          raw += t;
          onChunk({ textChunk: t, done: false });
        }
        onChunk({ textChunk: '', done: true });
        return {
          rawText: raw,
          providerId,
          modelId: options.model || `${providerId}-default`,
          promptTokens: 1,
          completionTokens: raw.length,
          latencyMs: 1,
          queueWaitMs: 0,
        };
      },
      getCapabilities: () => ({ ...CAPS }),
      healthCheck: async () => true,
      getRateLimitState: () => ({ isRateLimited: false, remainingRequests: 100, resetAtMs: 0, rateLimitEvents: 0 }),
      getHealthState: () => 'HEALTHY',
      getConcurrency: () => ({ active: 0, max: 5, queued: 0 }),
      getLatencyEmaMs: () => 100,
      markRateLimited: () => {},
      markFailure: () => { failures++; },
      markSuccess: () => {},
      updateApiKey: () => {},
      hasApiKey: () => true,
    } as ProviderAdapter;
  }

  function poolWith(adapters: ProviderAdapter[], fallbacks: Record<string, string> = {}): ProviderPool {
    const pool = ProviderPool.getInstance();
    (pool as any).adapters = new Map(adapters.map((a) => [a.providerId, a]));
    (pool as any).configs = new Map(
      adapters.map((a) => [a.providerId, makeConfig({
        providerId: a.providerId,
        defaultModel: a.defaultModel,
        supportedModels: a.supportedModels,
        fallbackModel: fallbacks[a.providerId],
      })])
    );
    return pool;
  }

  const CRITERIA = { requiredCapability: 'synthesis' as const, minimumCapabilityScore: 50 };

  test('pre-token failure on primary fails over and secondary streams to completion', async () => {
    const pool = poolWith([
      makeFakeAdapter('aaa-primary', { failBeforeToken: '503 overloaded' }),
      makeFakeAdapter('bbb-secondary', { tokens: ['fast ', 'path ', 'works'] }),
    ]);
    const chunks: string[] = [];
    const result = await pool.executeWithFailoverStream(CRITERIA, { ...STREAM_OPTS }, (c) => {
      if (!c.done) chunks.push(c.textChunk);
    });
    assert.equal(result.result.providerId, 'bbb-secondary');
    assert.equal(chunks.join(''), 'fast path works');
    assert.equal(result.result.rawText, 'fast path works');
  });

  test('404 decommissioned model retries same provider with fallbackModel before failing over', async () => {
    const seenModels: string[] = [];
    const flaky = makeFakeAdapter('aaa-groq', { tokens: ['recovered'] });
    const origStream = flaky.stream.bind(flaky);
    let calls = 0;
    flaky.stream = async (options: any, onChunk: any) => {
      calls++;
      seenModels.push(options.model || '(default)');
      if (calls === 1) throw new Error('404: model `llama-3.3-70b-versatile` has been decommissioned');
      return origStream(options, onChunk);
    };
    const pool = poolWith([flaky, makeFakeAdapter('bbb-gemini', { tokens: ['wrong-provider'] })], {
      'aaa-groq': 'openai/gpt-oss-20b',
    });
    const chunks: string[] = [];
    const result = await pool.executeWithFailoverStream(CRITERIA, { ...STREAM_OPTS }, (c) => {
      if (!c.done) chunks.push(c.textChunk);
    });
    assert.equal(calls, 2, 'same-provider fallback model retry expected');
    assert.equal(seenModels[1], 'openai/gpt-oss-20b');
    assert.equal(result.result.providerId, 'aaa-groq', 'must not fail over when fallback model succeeds');
    assert.equal(chunks.join(''), 'recovered');
  });

  test('mid-stream failure surfaces the error and does NOT silently retry with duplicated tokens', async () => {
    const pool = poolWith([
      makeFakeAdapter('aaa-primary', { failAfterTokens: { chunks: ['partial '], error: 'connection reset' } }),
      makeFakeAdapter('bbb-secondary', { tokens: ['SHOULD-NOT-APPEAR'] }),
    ]);
    const chunks: string[] = [];
    await assert.rejects(
      pool.executeWithFailoverStream(CRITERIA, { ...STREAM_OPTS }, (c) => {
        if (!c.done) chunks.push(c.textChunk);
      }),
      /connection reset/
    );
    assert.deepEqual(chunks, ['partial '], 'secondary must not re-stream after partial output');
  });

  test('all providers failing pre-token produces an aggregated failure', async () => {
    const pool = poolWith([
      makeFakeAdapter('aaa-down', { failBeforeToken: '503' }),
      makeFakeAdapter('bbb-down', { failBeforeToken: '429' }),
    ]);
    await assert.rejects(
      pool.executeWithFailoverStream(CRITERIA, { ...STREAM_OPTS }, () => {}),
      /failed|503|429/i
    );
  });

  test('concurrency stress: 25 parallel streams all complete with intact, isolated outputs', async () => {
    const pool = poolWith([
      makeFakeAdapter('aaa-primary', { failBeforeToken: '503 always down' }),
      makeFakeAdapter('bbb-secondary', { tokens: ['shared-'] }),
    ]);
    const results = await Promise.all(
      Array.from({ length: 25 }, async (_, i) => {
        const chunks: string[] = [];
        const res = await pool.executeWithFailoverStream(CRITERIA, { ...STREAM_OPTS, prompt: `q${i}` }, (c) => {
          if (!c.done) chunks.push(c.textChunk);
        });
        return { provider: res.result.providerId, text: chunks.join('') };
      })
    );
    for (const r of results) {
      assert.equal(r.provider, 'bbb-secondary');
      assert.equal(r.text, 'shared-', 'no cross-request token leakage');
    }
  });
});

// ---------------------------------------------------------------------------
// server.ts: stale per-user model overrides must self-heal
// ---------------------------------------------------------------------------
describe('Decommissioned model alias migration', () => {
  test('server.ts migration map covers both decommissioned Groq llama models', async () => {
    const { readFileSync } = await import('node:fs');
    const src = readFileSync(new URL('../server.ts', import.meta.url), 'utf8');
    const mapMatch = src.match(/DECOMMISSIONED_MODEL_MAP[^=]*=\s*(\{[^}]+\})/s);
    assert.ok(mapMatch, 'DECOMMISSIONED_MODEL_MAP must exist in server.ts');
    const map = mapMatch[1];
    assert.ok(map.includes("'llama-3.3-70b-versatile'"), 'llama-3.3-70b-versatile must be mapped');
    assert.ok(map.includes("'llama-3.1-8b-instant'"), 'llama-3.1-8b-instant must be mapped');
    assert.ok(map.includes('openai/gpt-oss-120b'), 'must map to gpt-oss-120b');
    assert.ok(map.includes('openai/gpt-oss-20b'), 'must map to gpt-oss-20b');
  });
});

// ---------------------------------------------------------------------------
// Stream idle-timeout guard (all four adapters) — a stalled stream must fail,
// not hang forever.
// ---------------------------------------------------------------------------
describe('Stream idle-timeout guard', () => {
  test('withIdleTimeout rejects when a read goes idle past the budget', async () => {
    const { withIdleTimeout } = await import('../src/moe/providers/streamGuard');
    const guard = withIdleTimeout(() => new Promise<any>(() => {}), 'gemini', 30); // never resolves
    await assert.rejects(guard.read(), /stream timed out: idle for 30ms/);
  });

  test('withIdleTimeout resets per read and passes values through', async () => {
    const { withIdleTimeout } = await import('../src/moe/providers/streamGuard');
    let n = 0;
    const guard = withIdleTimeout(async () => {
      n++;
      await new Promise((r) => setTimeout(r, 5));
      return n;
    }, 'groq', 100);
    assert.equal(await guard.read(), 1);
    assert.equal(await guard.read(), 2);
    guard.cancel();
  });

  test('gemini stream: stalled iterator surfaces idle-timeout error', async () => {
    const adapter = new GeminiProviderAdapter(
      makeConfig({ providerId: 'gemini', defaultModel: 'gemini-3.6-flash', supportedModels: ['gemini-3.6-flash'] })
    );
    (adapter as any).client = {
      models: {
        generateContentStream: async () => ({
          [Symbol.asyncIterator]() {
            return { next: () => new Promise<any>(() => {}) }; // never yields
          },
        }),
      },
    };
    const chunks: string[] = [];
    await assert.rejects(
      adapter.stream(
        { prompt: 'hi', model: 'gemini-3.6-flash', plainText: true, timeoutMs: 25 } as any,
        (c) => chunks.push(c.textChunk)
      ),
      /stream timed out/
    );
  });

  test('openrouter stream: stalled reader surfaces idle-timeout error', async () => {
    const { OpenRouterProviderAdapter } = await import('../src/moe/providers/openRouterAdapter');
    const adapter = new OpenRouterProviderAdapter(
      makeConfig({ providerId: 'openrouter', apiKey: 'sk-or-test-key', defaultModel: 'anthropic/claude-sonnet-4.5', supportedModels: ['anthropic/claude-sonnet-4.5'] })
    );
    const realFetch = globalThis.fetch;
    globalThis.fetch = (async () =>
      new Response(
        new ReadableStream({ start() { /* never enqueues, never closes */ } }),
        { status: 200, headers: { 'Content-Type': 'text/event-stream' } }
      )) as any;
    try {
      await assert.rejects(
        adapter.stream({ prompt: 'hi', model: 'anthropic/claude-sonnet-4.5', plainText: true, timeoutMs: 25 } as any, () => {}),
        /stream timed out/
      );
    } finally {
      globalThis.fetch = realFetch;
    }
  });
});

// ---------------------------------------------------------------------------
// Provider pool: built-in registration + extendable OpenAI-compatible BYOK
// ---------------------------------------------------------------------------
describe('OpenAI-compatible + Cloudflare provider pool', () => {
  const BUILTIN_IDS = ['gemini', 'groq', 'openrouter', 'openai', 'cloudflare'];
  const FOLDED_IN = ['mistral', 'cohere', 'aionlabs', 'huggingface', 'vercel', 'sambanova'];

  // Earlier suites replace the singleton's adapter map; construct a fresh
  // pool so these assertions see the real default registrations.
  function freshPool(): ProviderPool {
    return new (ProviderPool as any)();
  }

  test('built-in providers are registered; former free-tier providers are gone', () => {
    const pool = freshPool();
    const statuses = pool.getProviderStatus();
    for (const id of BUILTIN_IDS) {
      const status = statuses.find((s) => s.providerId === id);
      assert.ok(status, `provider ${id} should be registered`);
      assert.ok(status.supportedModels.length > 0, `provider ${id} should declare supported models`);
      assert.ok(status.defaultModel.length > 0, `provider ${id} should declare a default model`);
    }
    const ids = statuses.map((s) => s.providerId);
    for (const id of FOLDED_IN) {
      assert.ok(!ids.includes(id), `former free-tier provider ${id} must not be hardcoded`);
    }
  });

  test('keyless built-in providers are excluded from candidates', () => {
    const pool = freshPool();
    const candidates = pool.selectProviderCandidates({}, {});
    const ids = candidates.map((c) => c.adapter.providerId);
    for (const id of ['gemini', 'groq', 'openrouter', 'openai', 'cloudflare']) {
      assert.ok(!ids.includes(id), `keyless ${id} must not be a failover candidate`);
    }
  });

  test('request-scoped custom OpenAI-compatible providers join the pool', () => {
    const pool = freshPool();
    const candidates = pool.selectProviderCandidates({}, {
      customOpenAIProviders: [
        {
          name: 'MyCloud',
          baseUrl: 'https://api.example.com/v1',
          defaultModel: 'my-model',
          apiKey: 'sk-custom-123',
          capabilities: { reasoning: 92, planning: 90, coding: 90, synthesis: 91 },
        },
      ],
    } as any);
    const ids = candidates.map((c) => c.adapter.providerId);
    assert.ok(ids.includes('mycloud'), 'custom provider with a supplied key should be a candidate');
    assert.ok(!ids.includes('cohere'), 'unconfigured former providers stay excluded');
  });

  test('a custom provider is tier-gated when it declares allowedTiers', () => {
    const pool = freshPool();
    for (const tier of ['free', 'pro'] as const) {
      const candidates = pool.selectProviderCandidates({ userTier: tier } as any, {
        customOpenAIProviders: [
          {
            name: 'ProOnlyCloud',
            baseUrl: 'https://api.example.com/v1',
            defaultModel: 'm',
            apiKey: 'sk-custom-123',
            allowedTiers: ['pro', 'enterprise'],
            capabilities: { reasoning: 95 },
          },
        ],
      } as any);
      const ids = candidates.map((c) => c.adapter.providerId);
      assert.equal(ids.includes('proonlycloud'), tier === 'pro', `pro tier gate for ${tier}`);
    }
  });

  test('request-scoped custom provider without a key stays excluded', () => {
    const pool = freshPool();
    const candidates = pool.selectProviderCandidates({}, {
      customOpenAIProviders: [
        { name: 'NoKey', baseUrl: 'https://api.example.com/v1', defaultModel: 'm' },
      ],
    } as any);
    const ids = candidates.map((c) => c.adapter.providerId);
    assert.ok(!ids.includes('nokey'), 'credential-less custom provider must not be a candidate');
  });

  test('cloudflare BYOK key requires an account id to be usable', () => {
    const pool = freshPool();
    const withoutAccount = pool.selectProviderCandidates({}, { cloudflareKey: 'cf-test-token-123' });
    assert.ok(
      !withoutAccount.some((c) => c.adapter.providerId === 'cloudflare'),
      'cloudflare key without account id must not enable the provider'
    );
    const withAccount = pool.selectProviderCandidates({}, {
      cloudflareKey: 'cf-test-token-123',
      cloudflareAccountId: 'cf-account-id-123',
    });
    assert.ok(
      withAccount.some((c) => c.adapter.providerId === 'cloudflare'),
      'cloudflare key + account id should enable the provider'
    );
  });

  test('generic adapter builds cloudflare base URL from request account id', async () => {
    const { GenericOpenAIProviderAdapter } = await import('../src/moe/providers/genericOpenAIAdapter');
    const adapter = new GenericOpenAIProviderAdapter(
      makeConfig({
        providerId: 'cloudflare',
        name: 'Cloudflare Workers AI',
        apiKey: '',
        baseUrl: 'https://api.cloudflare.com/client/v4/accounts//ai/v1',
        defaultModel: '@cf/meta/llama-3.1-8b-instruct',
        supportedModels: ['@cf/meta/llama-3.1-8b-instruct'],
      })
    );
    let capturedUrl = '';
    const realFetch = globalThis.fetch;
    globalThis.fetch = (async (url: any) => {
      capturedUrl = String(url);
      return new Response(JSON.stringify({
        choices: [{ message: { content: 'ok' } }],
        usage: { prompt_tokens: 1, completion_tokens: 1 },
      }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    }) as any;
    try {
      await adapter.generate({
        systemInstruction: 'sys',
        prompt: 'hi',
        plainText: true,
        apiKey: 'cf-request-token',
        requestApiKeys: { cloudflareKey: 'cf-request-token', cloudflareAccountId: 'req-acct-42' },
      } as any);
      assert.equal(
        capturedUrl,
        'https://api.cloudflare.com/client/v4/accounts/req-acct-42/ai/v1/chat/completions',
        'request account id should drive the cloudflare base URL'
      );
    } finally {
      globalThis.fetch = realFetch;
    }
  });
});

// ---------------------------------------------------------------------------
// Last-resort cooldown wait (executeWithFailover / Stream)
// ---------------------------------------------------------------------------
describe('Cooldown rescue fallback', () => {
  function coolingAdapter(providerId: string, opts: {
    cooldownMs: number;
    succeedAfterCooldown?: boolean;
    stream?: boolean;
  }): ProviderAdapter {
    let failed429 = false;
    const state = { isRateLimited: false, remainingRequests: 100, resetAtMs: 0, rateLimitEvents: 0, resetTimeMs: 0 };
    return {
      providerId,
      name: providerId,
      defaultModel: `${providerId}-default`,
      supportedModels: [`${providerId}-default`],
      async generate(): Promise<ProviderGenerateResult> {
        if (!failed429) {
          failed429 = true;
          state.isRateLimited = true;
          state.resetTimeMs = Date.now() + opts.cooldownMs;
          throw new Error(`${providerId} HTTP 429 rate limit exceeded`);
        }
        if (opts.succeedAfterCooldown) {
          return {
            rawText: 'rescued', providerId, modelId: `${providerId}-default`,
            promptTokens: 1, completionTokens: 1, latencyMs: 5, queueWaitMs: 0,
          };
        }
        throw new Error(`${providerId} still failing`);
      },
      async stream(options: any, onChunk: (c: any) => void): Promise<ProviderGenerateResult> {
        if (!failed429) {
          failed429 = true;
          state.isRateLimited = true;
          state.resetTimeMs = Date.now() + opts.cooldownMs;
          throw new Error(`${providerId} HTTP 429 rate limit exceeded`);
        }
        if (opts.succeedAfterCooldown) {
          onChunk({ textChunk: 'rescued', done: false });
          return {
            rawText: 'rescued', providerId, modelId: options.model,
            promptTokens: 1, completionTokens: 1, latencyMs: 5, queueWaitMs: 0,
          };
        }
        throw new Error(`${providerId} still failing`);
      },
      getCapabilities: () => ({ ...CAPS }),
      healthCheck: async () => true,
      getRateLimitState: () => ({ ...state }),
      getHealthState: () => 'HEALTHY',
      getConcurrency: () => ({ active: 0, max: 5, queued: 0 }),
      getLatencyEmaMs: () => 100,
      markRateLimited: () => {},
      markFailure: () => {},
      markSuccess: () => {},
      updateApiKey: () => {},
      hasApiKey: () => true,
    } as any as ProviderAdapter;
  }

  function rescuePool(adapters: ProviderAdapter[]): ProviderPool {
    const pool = ProviderPool.getInstance();
    (pool as any).adapters = new Map(adapters.map((a) => [a.providerId, a]));
    (pool as any).configs = new Map(
      adapters.map((a) => [a.providerId, makeConfig({
        providerId: a.providerId,
        defaultModel: a.defaultModel,
        supportedModels: a.supportedModels,
      })])
    );
    return pool;
  }

  test('generate: waits out a short 429 cooldown and retries instead of degrading', async () => {
    const pool = rescuePool([coolingAdapter('p-cool', { cooldownMs: 300, succeedAfterCooldown: true })]);
    const start = Date.now();
    const outcome = await pool.executeWithFailover({}, { prompt: 'hi', plainText: true } as any, 0);
    const elapsed = Date.now() - start;
    assert.equal(outcome.degraded, false);
    assert.equal(outcome.result.rawText, 'rescued');
    assert.ok(elapsed >= 300, `expected a cooldown wait, took only ${elapsed}ms`);
    assert.ok(elapsed < 5000, `wait should stay within budget, took ${elapsed}ms`);
    assert.ok(outcome.errorsEncountered.some((e) => e.includes('cooldown')));
  });

  test('generate: cooldown beyond budget degrades immediately without waiting', async () => {
    const pool = rescuePool([coolingAdapter('p-long', { cooldownMs: 60_000, succeedAfterCooldown: true })]);
    const start = Date.now();
    const outcome = await pool.executeWithFailover({}, { prompt: 'hi', plainText: true } as any, 0);
    const elapsed = Date.now() - start;
    assert.equal(outcome.degraded, true);
    assert.ok(elapsed < 2000, `must not wait out a 60s cooldown, took ${elapsed}ms`);
  });

  test('stream: pre-token 429 cascade waits for cooldown then streams tokens', async () => {
    const pool = rescuePool([coolingAdapter('p-scool', { cooldownMs: 300, succeedAfterCooldown: true, stream: true })]);
    const chunks: string[] = [];
    const start = Date.now();
    const outcome = await pool.executeWithFailoverStream(
      {}, { prompt: 'hi', plainText: true } as any, (c) => chunks.push(c.textChunk)
    );
    const elapsed = Date.now() - start;
    assert.equal(outcome.result.rawText, 'rescued');
    assert.ok(chunks.includes('rescued'));
    assert.ok(elapsed >= 300, `expected a cooldown wait, took only ${elapsed}ms`);
    assert.equal(outcome.failoversOccurred, 1);
  });
});

describe('Tier-1 classification for "how" measurement questions', () => {
  // Streaming only engages on TIER_1_DIRECT; "how old/long/many..." lookups
  // must stay on the fast path while procedural "how to / how does" prompts
  // keep their heavier routing.
  test('measurement questions route to TIER_1_DIRECT', () => {
    for (const q of [
      'how old is the vatican?',
      'how long is a business day?',
      'how many planets are in the solar system?',
      'how far is the moon from earth?',
    ]) {
      const decision = MoEGatingNetwork.evaluate({ query: q });
      assert.equal(decision.routingTier, 'TIER_1_DIRECT', `"${q}" should stay on the streaming fast path`);
    }
  });

  test('procedural "how" prompts do NOT route to TIER_1_DIRECT', () => {
    for (const q of [
      'how to center a div in css',
      'how does photosynthesis work',
      'how do I structure a monorepo',
    ]) {
      const decision = MoEGatingNetwork.evaluate({ query: q });
      assert.notEqual(decision.routingTier, 'TIER_1_DIRECT', `"${q}" should not take the fast path`);
    }
  });
});
