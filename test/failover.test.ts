/**
 * Failover policy regression suite.
 *
 * Covers the deadline/budget-aware failover shaping (FailoverPolicy) and a
 * provider-coverage guard: every registered provider — including the seven
 * free-tier secondaries — must stay eligible on the exact capability
 * thresholds used by the DML planner, Zenith planner, Tier-1 fast path, and
 * specialist experts. If a future refactor hardcodes a provider subset or
 * drops a capability score, this file fails.
 *
 * Run: npx tsx --test test/failover.test.ts
 */
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';

import { ProviderPool } from '../src/moe/providers/pool';
import { selectQuantaProvider } from '../src/moe/scheduler';
import type {
  BYOKProviderConfig,
  ProviderAdapter,
  ProviderGenerateResult,
  RequestApiKeys,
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

const GEN_OPTS = {
  systemInstruction: 'sys',
  prompt: 'hello',
  temperature: 0.3,
  maxTokens: 64,
  plainText: true,
};

// ---------------------------------------------------------------------------
// Provider coverage guard: all registered providers eligible via request-scoped
// BYOK on every capability threshold the routing layer actually uses.
// ---------------------------------------------------------------------------
describe('provider coverage (registered providers reachable via BYOK)', () => {
  const ALL_KEYS: RequestApiKeys = {
    geminiKey: 'k-gemini',
    groqKey: 'k-groq',
    openRouterKey: 'k-openrouter',
    openAIKey: 'k-openai',
    cloudflareKey: 'k-cloudflare',
    cloudflareAccountId: 'acct-123456',
    customOpenAIProviders: [
      {
        name: 'MyCloud',
        baseUrl: 'https://api.example.com/v1',
        defaultModel: 'my-model',
        apiKey: 'k-mycloud',
        capabilities: { reasoning: 99, planning: 98, coding: 98, synthesis: 97, critique: 98 },
      },
    ],
  };
  const EXPECTED = [
    'gemini', 'groq', 'openrouter', 'openai', 'cloudflare', 'mycloud',
  ];

  // The exact call sites: dml/planner.ts (planning@60), zenithPlanner.ts
  // (planning@80), pipeline.ts Tier-1 (synthesis@50), experts.ts (per-expert
  // primary capability @60 — reasoning/coding cover the top of that range).
  const THRESHOLDS: Array<{ name: string; capability: any; min: number }> = [
    { name: 'DML planner (planning@60)', capability: 'planning', min: 60 },
    { name: 'Zenith planner (planning@80)', capability: 'planning', min: 80 },
    { name: 'Tier-1 fast path (synthesis@50)', capability: 'synthesis', min: 50 },
    { name: 'experts reasoning@60', capability: 'reasoning', min: 60 },
    { name: 'experts coding@60', capability: 'coding', min: 60 },
  ];

  for (const t of THRESHOLDS) {
    test(t.name, () => {
      const pool = ProviderPool.getInstance();
      const candidates = pool.selectProviderCandidates(
        { requiredCapability: t.capability, minimumCapabilityScore: t.min, userTier: 'enterprise' },
        ALL_KEYS
      );
      const ids = candidates.map((c) => c.adapter.providerId);
      for (const id of EXPECTED) {
        assert.ok(ids.includes(id), `${id} missing from candidates for ${t.name} (got: ${ids.join(', ')})`);
      }
    });
  }

  test('Cloudflare BYOK key without account id is still excluded', () => {
    const pool = ProviderPool.getInstance();
    const { cloudflareAccountId, ...noAcct } = ALL_KEYS;
    const candidates = pool.selectProviderCandidates(
      { requiredCapability: 'synthesis', minimumCapabilityScore: 50, userTier: 'enterprise' },
      noAcct
    );
    // Only excluded when the server also lacks CLOUDFLARE_ACCOUNT_ID.
    if (!process.env.CLOUDFLARE_ACCOUNT_ID) {
      assert.ok(!candidates.some((c) => c.adapter.providerId === 'cloudflare'));
    }
  });
});

// ---------------------------------------------------------------------------
// FailoverPolicy shaping
// ---------------------------------------------------------------------------
describe('FailoverPolicy shaping', () => {
  interface FakeBehavior {
    error?: string;
    sleepMs?: number;
    rateLimited?: boolean;
    cooldownMs?: number;
    succeedAfterAttempts?: number;
  }

  function makeFakeAdapter(providerId: string, behavior: FakeBehavior, counters: Map<string, number>, seenTimeouts?: number[]): ProviderAdapter {
    return {
      providerId,
      name: providerId,
      defaultModel: `${providerId}-m1`,
      supportedModels: [`${providerId}-m1`],
      async generate(options: any): Promise<ProviderGenerateResult> {
        counters.set(providerId, (counters.get(providerId) || 0) + 1);
        if (seenTimeouts && options.timeoutMs !== undefined) seenTimeouts.push(options.timeoutMs);
        if (behavior.sleepMs) await new Promise((r) => setTimeout(r, behavior.sleepMs));
        const attempt = counters.get(providerId) || 0;
        if (behavior.succeedAfterAttempts && attempt >= behavior.succeedAfterAttempts) {
          return {
            rawText: 'ok',
            providerId,
            modelId: options.model || `${providerId}-m1`,
            promptTokens: 1,
            completionTokens: 1,
            latencyMs: 1,
          };
        }
        throw new Error(behavior.error || '500 boom');
      },
      async stream(): Promise<ProviderGenerateResult> {
        throw new Error('not used in failover tests');
      },
      getCapabilities: () => ({ ...CAPS }),
      healthCheck: async () => true,
      getRateLimitState: () => behavior.rateLimited
        ? { isRateLimited: true, remainingRequests: 0, resetTimeMs: Date.now() + (behavior.cooldownMs ?? 5000), rateLimitEvents: 1 }
        : { isRateLimited: false, remainingRequests: 100, rateLimitEvents: 0 },
      getHealthState: () => 'HEALTHY',
      getConcurrency: () => ({ active: 0, max: 5, queued: 0 }),
      getLatencyEmaMs: () => 100,
      markRateLimited: () => { behavior.rateLimited = true; },
      markFailure: () => {},
      markSuccess: () => {},
      updateApiKey: () => {},
      hasApiKey: () => true,
    } as unknown as ProviderAdapter;
  }

  function poolWith(adapters: ProviderAdapter[]): ProviderPool {
    const pool = ProviderPool.getInstance();
    (pool as any).adapters = new Map(adapters.map((a) => [a.providerId, a]));
    (pool as any).configs = new Map(
      adapters.map((a) => [a.providerId, makeConfig({ providerId: a.providerId, defaultModel: a.defaultModel, supportedModels: a.supportedModels })])
    );
    return pool;
  }

  test('maxCandidates caps the cascade', async () => {
    const counters = new Map<string, number>();
    const pool = poolWith([
      makeFakeAdapter('p1', { error: '500 boom' }, counters),
      makeFakeAdapter('p2', { error: '500 boom' }, counters),
      makeFakeAdapter('p3', { error: '500 boom' }, counters),
    ]);
    const res = await pool.executeWithFailover(
      { requiredCapability: 'synthesis', failoverPolicy: { maxCandidates: 2 } },
      { ...GEN_OPTS },
      0
    );
    assert.equal(res.degraded, true);
    assert.equal(counters.get('p1'), 1);
    assert.equal(counters.get('p2'), 1);
    assert.equal(counters.get('p3') || 0, 0, 'third candidate must not be attempted');
  });

  test('deadline stops the cascade after budget is spent', async () => {
    const counters = new Map<string, number>();
    const pool = poolWith([
      makeFakeAdapter('p1', { error: '500 boom', sleepMs: 400 }, counters),
      makeFakeAdapter('p2', { error: '500 boom' }, counters),
    ]);
    const res = await pool.executeWithFailover(
      { requiredCapability: 'synthesis', failoverPolicy: { deadlineMs: Date.now() + 300 } },
      { ...GEN_OPTS },
      0
    );
    assert.equal(res.degraded, true);
    assert.equal(counters.get('p1'), 1);
    assert.equal(counters.get('p2') || 0, 0, 'no attempt may start past the deadline');
  });

  test('attemptTimeoutCapMs clamps the per-attempt timeout passed to adapters', async () => {
    const counters = new Map<string, number>();
    const seen: number[] = [];
    const pool = poolWith([makeFakeAdapter('p1', { succeedAfterAttempts: 1 }, counters, seen)]);
    await pool.executeWithFailover(
      { requiredCapability: 'synthesis', failoverPolicy: { attemptTimeoutCapMs: 3500 } },
      { ...GEN_OPTS, timeoutMs: 10000 },
      0
    );
    assert.deepEqual(seen, [3500]);
  });

  test('cooldownWaitCapMs: 0 disables the cooldown rescue (no wait, no retry)', async () => {
    const counters = new Map<string, number>();
    const pool = poolWith([
      makeFakeAdapter('p1', { error: '429 rate limit', rateLimited: true, cooldownMs: 300 }, counters),
    ]);
    const start = Date.now();
    const res = await pool.executeWithFailover(
      { requiredCapability: 'synthesis', failoverPolicy: { cooldownWaitCapMs: 0 } },
      { ...GEN_OPTS },
      0
    );
    const elapsed = Date.now() - start;
    assert.equal(res.degraded, true);
    assert.equal(counters.get('p1'), 1, 'rescue retry must not fire when cap is 0');
    assert.ok(elapsed < 400, `no cooldown wait expected (took ${elapsed}ms)`);
  });

  test('cooldown rescue still fires within a generous cap', async () => {
    const counters = new Map<string, number>();
    const behavior: FakeBehavior = { error: '429 rate limit', rateLimited: true, cooldownMs: 150, succeedAfterAttempts: 2 };
    const pool = poolWith([makeFakeAdapter('p1', behavior, counters)]);
    const res = await pool.executeWithFailover(
      { requiredCapability: 'synthesis', failoverPolicy: { cooldownWaitCapMs: 4000 } },
      { ...GEN_OPTS },
      0
    );
    assert.equal(res.degraded, false, 'rescue retry should succeed after cooldown');
    assert.equal(res.result.rawText, 'ok');
    assert.ok((counters.get('p1') || 0) >= 2, 'rescue must re-attempt the cooled provider');
  });
});

// ---------------------------------------------------------------------------
// Tier-1 provider preference (fast OpenAI-compatible default)
// ---------------------------------------------------------------------------
describe('Tier-1 provider preference', () => {
  function makeRankStub(id: string): ProviderAdapter {
    return {
      providerId: id,
      name: id,
      defaultModel: `${id}-m1`,
      supportedModels: [`${id}-m1`],
      generate: async () => { throw new Error('unused'); },
      stream: async () => { throw new Error('unused'); },
      getCapabilities: () => ({ ...CAPS }),
      healthCheck: async () => true,
      getRateLimitState: () => ({ isRateLimited: false, remainingRequests: 100, rateLimitEvents: 0 }),
      getHealthState: () => 'HEALTHY',
      getConcurrency: () => ({ active: 0, max: 5, queued: 0 }),
      getLatencyEmaMs: () => 100,
      markRateLimited: () => {},
      markFailure: () => {},
      markSuccess: () => {},
      updateApiKey: () => {},
      hasApiKey: () => true,
    } as unknown as ProviderAdapter;
  }

  function orderPool(ids: string[]): ProviderPool {
    const adapters = ids.map(makeRankStub);
    const pool = ProviderPool.getInstance();
    (pool as any).adapters = new Map(adapters.map((a) => [a.providerId, a]));
    (pool as any).configs = new Map(
      adapters.map((a) => [a.providerId, makeConfig({ providerId: a.providerId, defaultModel: a.defaultModel, supportedModels: a.supportedModels })])
    );
    return pool;
  }

  test('preferred provider ranks first for Tier-1 when credentialed and no preference hint', () => {
    const pool = orderPool(['gemini', 'groq', 'openai']);
    const candidates = pool.selectProviderCandidates(
      { requiredCapability: 'synthesis', minimumCapabilityScore: 50, scoringProfile: 'fast', preferredProviderId: 'openai' },
      undefined
    );
    assert.equal(candidates[0]?.adapter.providerId, 'openai');
  });

  test('an explicit preference hint still outranks the default preference', () => {
    const pool = orderPool(['gemini', 'groq', 'openai']);
    const candidates = pool.selectProviderCandidates(
      { requiredCapability: 'synthesis', minimumCapabilityScore: 50, scoringProfile: 'fast', preferredProviderId: 'groq' },
      undefined
    );
    assert.equal(candidates[0]?.adapter.providerId, 'groq');
  });
});

// ---------------------------------------------------------------------------
// Quantizer dispatch: strength-ranked, load-discounted provider assignment
// ---------------------------------------------------------------------------
describe('quantizer dispatch (selectQuantaProvider)', () => {
  function makeStrengthStub(id: string, caps: Partial<typeof CAPS>): ProviderAdapter {
    return {
      providerId: id,
      name: id,
      defaultModel: `${id}-m1`,
      supportedModels: [`${id}-m1`],
      generate: async () => { throw new Error('unused'); },
      stream: async () => { throw new Error('unused'); },
      getCapabilities: () => ({ ...CAPS, ...caps }),
      healthCheck: async () => true,
      getRateLimitState: () => ({ isRateLimited: false, remainingRequests: 100, rateLimitEvents: 0 }),
      getHealthState: () => 'HEALTHY',
      getConcurrency: () => ({ active: 0, max: 5, queued: 0 }),
      getLatencyEmaMs: () => 100,
      markRateLimited: () => {},
      markFailure: () => {},
      markSuccess: () => {},
      updateApiKey: () => {},
      hasApiKey: () => true,
    } as unknown as ProviderAdapter;
  }

  function strengthPool(entries: Array<[string, Partial<typeof CAPS>]>): ProviderPool {
    const pool = ProviderPool.getInstance();
    const adapters = entries.map(([id, caps]) => makeStrengthStub(id, caps));
    (pool as any).adapters = new Map(adapters.map((a) => [a.providerId, a]));
    (pool as any).configs = new Map(
      adapters.map((a) => [a.providerId, makeConfig({ providerId: a.providerId, capabilities: a.getCapabilities() as any })])
    );
    return pool;
  }

  test('rankProvidersFor orders by capability strength, no preference bonus', () => {
    const pool = strengthPool([
      ['weak-critique', { critique: 82, reasoning: 95 }],
      ['strong-critique', { critique: 98, reasoning: 82 }],
    ]);
    const forCritique = pool.rankProvidersFor('critique');
    assert.equal(forCritique[0]?.providerId, 'strong-critique');
    const forReasoning = pool.rankProvidersFor('reasoning');
    assert.equal(forReasoning[0]?.providerId, 'weak-critique');
  });

  test('dispatch picks the strongest provider for the capability when idle', () => {
    const pool = strengthPool([
      ['a', { critique: 98 }],
      ['b', { critique: 74 }],
    ]);
    const pick = selectQuantaProvider(pool, 'critique', undefined, new Map());
    assert.equal(pick, 'a');
  });

  test('a second concurrent quanta is spread to a different provider', () => {
    const pool = strengthPool([
      ['a', { critique: 98 }],
      ['b', { critique: 84 }],
    ]);
    const inFlight = new Map([['a', 1]]);
    const pick = selectQuantaProvider(pool, 'critique', undefined, inFlight);
    assert.equal(pick, 'b', 'load penalty must overcome a moderate strength gap');
  });

  test('a decisive strength gap keeps the strongest provider despite load', () => {
    const pool = strengthPool([
      ['a', { critique: 100, synthesis: 100, reasoning: 100 }],
      ['b', { critique: 60, synthesis: 60, reasoning: 60 }],
    ]);
    const inFlight = new Map([['a', 1]]);
    // Enterprise tier: full (1.0) strength, so the absolute capability gap is
    // preserved rather than compressed by the free-tier availability discount.
    const pick = selectQuantaProvider(pool, 'critique', undefined, inFlight, 10, 'enterprise');
    assert.equal(pick, 'a', 'a decisive capability gap beats a light load penalty');
  });

  test('uncredentialed pool yields null so callers fall back to registry defaults', () => {
    const pool = strengthPool([]);
    (pool as any).adapters = new Map();
    (pool as any).configs = new Map();
    const pick = selectQuantaProvider(pool, 'reasoning', { openAIKey: 'k' } as any, new Map());
    assert.equal(pick, null);
  });
});

// ---------------------------------------------------------------------------
// Hedged streaming race (Tier-1)
// ---------------------------------------------------------------------------
describe('hedged streaming dispatch', () => {
  function makeStreamAdapter(
    providerId: string,
    firstTokenDelayMs: number,
    tokens: string[],
    counters: Map<string, number>
  ): ProviderAdapter {
    return {
      providerId,
      name: providerId,
      defaultModel: `${providerId}-m1`,
      supportedModels: [`${providerId}-m1`],
      async generate(): Promise<ProviderGenerateResult> {
        throw new Error('not used in hedge tests');
      },
      async stream(options: any, onChunk: (c: any) => void): Promise<ProviderGenerateResult> {
        counters.set(providerId, (counters.get(providerId) || 0) + 1);
        if (firstTokenDelayMs > 0) await new Promise((r) => setTimeout(r, firstTokenDelayMs));
        let raw = '';
        for (const t of tokens) {
          raw += t;
          onChunk({ textChunk: t, done: false });
        }
        return {
          rawText: raw,
          providerId,
          modelId: options.model || `${providerId}-m1`,
          promptTokens: 1,
          completionTokens: raw.length,
          latencyMs: firstTokenDelayMs,
        };
      },
      getCapabilities: () => ({ ...CAPS }),
      healthCheck: async () => true,
      getRateLimitState: () => ({ isRateLimited: false, remainingRequests: 100, rateLimitEvents: 0 }),
      getHealthState: () => 'HEALTHY',
      getConcurrency: () => ({ active: 0, max: 5, queued: 0 }),
      getLatencyEmaMs: () => 100,
      markRateLimited: () => {},
      markFailure: () => {},
      markSuccess: () => {},
      updateApiKey: () => {},
      hasApiKey: () => true,
    } as unknown as ProviderAdapter;
  }

  function poolWith(adapters: ProviderAdapter[]): ProviderPool {
    const pool = ProviderPool.getInstance();
    (pool as any).adapters = new Map(adapters.map((a) => [a.providerId, a]));
    (pool as any).configs = new Map(
      adapters.map((a) => [a.providerId, makeConfig({ providerId: a.providerId, defaultModel: a.defaultModel, supportedModels: a.supportedModels })])
    );
    return pool;
  }

  test('slow leader is overtaken by the trailer; leader chunks never reach the client', async () => {
    const counters = new Map<string, number>();
    const pool = poolWith([
      makeStreamAdapter('aaa-slow', 400, ['LEADER-SHOULD-NOT-SHOW'], counters),
      makeStreamAdapter('bbb-fast', 20, ['hedge', ' won'], counters),
    ]);
    const chunks: string[] = [];
    // Slower leader ranked first via latency EMA would be unusual; force order
    // by giving the pool only these two candidates in this ranked order.
    const res = await pool.executeWithFailoverStream(
      { requiredCapability: 'synthesis', failoverPolicy: { hedgeDelayMs: 60 } },
      { ...GEN_OPTS },
      (c) => { if (!c.done) chunks.push(c.textChunk); }
    );
    assert.equal(res.result.providerId, 'bbb-fast');
    assert.equal(chunks.join(''), 'hedge won');
    assert.ok((counters.get('aaa-slow') || 0) >= 1, 'leader still started');
    assert.ok((counters.get('bbb-fast') || 0) >= 1, 'trailer started after hedge delay');
  });

  test('fast leader commits before the hedge delay; trailer never starts', async () => {
    const counters = new Map<string, number>();
    const pool = poolWith([
      makeStreamAdapter('aaa-fast', 10, ['leader', ' wins'], counters),
      makeStreamAdapter('bbb-never', 0, ['NO'], counters),
    ]);
    const chunks: string[] = [];
    const res = await pool.executeWithFailoverStream(
      { requiredCapability: 'synthesis', failoverPolicy: { hedgeDelayMs: 200 } },
      { ...GEN_OPTS },
      (c) => { if (!c.done) chunks.push(c.textChunk); }
    );
    assert.equal(res.result.providerId, 'aaa-fast');
    assert.equal(chunks.join(''), 'leader wins');
    assert.equal(counters.get('bbb-never') || 0, 0, 'trailer must not start once the leader committed');
  });

  test('both racers failing pre-token falls through to the remaining cascade', async () => {
    const counters = new Map<string, number>();
    const racers = [
      makeStreamAdapter('aaa-fail', 10, [], counters),
      makeStreamAdapter('bbb-fail', 10, [], counters),
    ];
    // Make both racers fail pre-token by replacing their stream with a rejection.
    for (const r of racers) {
      const id = r.providerId;
      r.stream = async () => {
        counters.set(id, (counters.get(id) || 0) + 1);
        throw new Error('502 upstream');
      };
    }
    const survivor = makeStreamAdapter('ccc-survivor', 5, ['cascade ', 'saved ', 'it'], counters);
    const pool = poolWith([...racers, survivor]);
    const chunks: string[] = [];
    const res = await pool.executeWithFailoverStream(
      { requiredCapability: 'synthesis', failoverPolicy: { hedgeDelayMs: 30 } },
      { ...GEN_OPTS },
      (c) => { if (!c.done) chunks.push(c.textChunk); }
    );
    assert.equal(res.result.providerId, 'ccc-survivor');
    assert.equal(chunks.join(''), 'cascade saved it');
  });
});
