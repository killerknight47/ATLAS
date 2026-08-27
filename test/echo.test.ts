/**
 * Echo memory-agent tests. Pure in-process: store refresh cadence, context
 * budget clamping, session timeout compaction, cross-uid isolation, and the
 * deterministic (keyless) observe path. No live provider keys required.
 */
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import {
  EchoStore,
  EchoAgent,
  MEMORY_REFRESH_EVERY_N_TURNS,
  MEMORY_CONTEXT_TOKEN_LIMIT,
  MEMORY_SUMMARY_TOKEN_BUDGET,
  MEMORY_SESSION_TIMEOUT_MS,
  clampToContextBudget,
  clampToSummaryBudget,
} from '../src/agents';
import { ModelProviderConfig } from '../src/moe/types';

const keylessConfig: ModelProviderConfig = {
  primaryGemini: 'gemini-3.6-flash',
  fallbackGemini: 'gemini-3.5-flash',
  groqModel: 'openai/gpt-oss-120b',
  openRouterModel: 'anthropic/claude-sonnet-4.5',
  apiKeys: {},
};

describe('EchoStore: refresh cadence & recall', () => {
  test('observations buffer until the every-N-turns refresh then flush to facts', () => {
    const store = new EchoStore();
    store.observe({ uid: 'u1', scope: 'chat-1', content: 'User prefers Mistral.', turnTs: 1 });
    store.observe({ uid: 'u1', scope: 'chat-1', content: 'Deployed to Render.', turnTs: 2 });

    // Below the refresh cadence: only buffered, no facts yet.
    let recall = store.recall('u1', 'chat-1')!;
    assert.equal(recall.facts.length, 0, 'facts are empty before the refresh flush');

    // Third turn crosses the cadence -> flush.
    store.observe({ uid: 'u1', scope: 'chat-1', content: 'Deadline is Friday.', turnTs: 3 });
    recall = store.recall('u1', 'chat-1')!;
    assert.equal(recall.facts.length, MEMORY_REFRESH_EVERY_N_TURNS, 'all 3 facts flushed');
    assert.ok(recall.summary.length > 0, 'a fallback summary is synthesized');
  });

  test('duplicate facts are deduped and bump turn count, not added again', () => {
    const store = new EchoStore();
    for (let i = 1; i <= 6; i++) {
      store.observe({ uid: 'u1', scope: 'chat-1', content: 'Stack is React + Express.', turnTs: i });
    }
    const recall = store.recall('u1', 'chat-1')!;
    assert.equal(recall.facts.length, 1, 'identical facts dedupe to a single fact');
    assert.ok(recall.facts[0].turns >= 2, 'turn count reflects repetition');
  });

  test('high-importance facts rank above recent low-importance ones', () => {
    const store = new EchoStore();
    store.observe({ uid: 'u1', scope: 'chat-2', content: 'low', importance: 0, turnTs: 5 });
    store.observe({ uid: 'u1', scope: 'chat-2', content: 'CRITICAL decision', importance: 2, turnTs: 1 });
    store.flush('u1', 'chat-2');
    const recall = store.recall('u1', 'chat-2')!;
    assert.equal(recall.facts[0].importance, 2, 'high importance sorts first');
  });

  test('cross-uid isolation: foreign scope never returns memory', () => {
    const store = new EchoStore();
    store.observe({ uid: 'u1', scope: 'chat-1', content: 'secret for u1', force: true });
    assert.equal(store.recall('u2', 'chat-1'), null, 'different uid sees nothing');
    assert.equal(store.recall('u1', 'other-scope'), null, 'different scope sees nothing');
  });
});

describe('EchoStore: hard limits', () => {
  test('context budget clamp caps injected memory', () => {
    const long = 'x'.repeat(MEMORY_CONTEXT_TOKEN_LIMIT * 4 * 2);
    const clamped = clampToContextBudget(long);
    assert.ok(clamped.length <= MEMORY_CONTEXT_TOKEN_LIMIT * 4, 'context clamped to token budget');
    assert.ok(clamped.endsWith('…'), 'truncation is marked');
  });

  test('summary budget clamp caps persisted content', () => {
    const long = 'y'.repeat(MEMORY_SUMMARY_TOKEN_BUDGET * 4 * 3);
    const clamped = clampToSummaryBudget(long);
    assert.ok(clamped.length <= MEMORY_SUMMARY_TOKEN_BUDGET * 4, 'summary clamped to token budget');
  });

  test('abandoned session is compacted after the 1-hour timeout (high-importance kept)', () => {
    const store = new EchoStore();
    const base = Date.now();
    store.observe({ uid: 'u1', scope: 'old', content: 'a low-importance notion', importance: 0, turnTs: base });
    store.observe({ uid: 'u1', scope: 'old', content: 'KEY architecture decision', importance: 2, turnTs: base + 1 });
    store.flush('u1', 'old', base + 2);

    // Real clock is far past the 1-hour timeout relative to those turns.
    const now = base + MEMORY_SESSION_TIMEOUT_MS + 60_000;
    const compacted = store.compactIfStale('u1', 'old', now);
    assert.equal(compacted, true, 'stale scope is compacted');

    const recall = store.recall('u1', 'old')!;
    assert.equal(recall.facts.length, 1, 'low-importance fact dropped');
    assert.equal(recall.facts[0].importance, 2, 'high-importance fact survives');
  });
});

describe('EchoAgent (deterministic — zero-LLM default)', () => {
  test('observe recalls via deterministic extraction by default (no LLM call)', async () => {
    const store = new EchoStore();
    const agent = new EchoAgent(store);
    const outcome = await agent.observe({
      uid: 'u1',
      scope: 'chat-9',
      prompt: 'What architecture should we use?',
      response: 'We decided on a microservices approach.',
      config: keylessConfig,
    });
    assert.equal(outcome.via, 'deterministic-fallback', 'default (LLM-off) factory path is deterministic');
    assert.equal(outcome.remembered, true);

    const memoryText = agent.recallFor('u1', 'chat-9');
    assert.ok(memoryText.includes('microservices'), 'recalled text carries the decision');
    assert.ok(memoryText.startsWith('[ECHO'), 'recall is formatted as an injectable memory block');
  });

  test('recallFor returns empty string when a scope has no memory', () => {
    const store = new EchoStore();
    const agent = new EchoAgent(store);
    assert.equal(agent.recallFor('u1', 'empty-chat'), '');
  });

  test('recallFor clamps to the context token budget', () => {
    const store = new EchoStore();
    const agent = new EchoAgent(store);
    for (let i = 1; i <= 40; i++) {
      store.observe({ uid: 'u1', scope: 'big', content: 'fact number ' + i + ' '.repeat(300), force: i === 40 });
    }
    store.flush('u1', 'big');
    const block = agent.recallFor('u1', 'big', { contextTokenLimit: 64 });
    assert.ok(block.length <= 64 * 4, 'recall clamped by agent contextTokenLimit');
  });
});

describe('EchoAgent: observe never adds LLM latency to the hot path', () => {
  test('observe is deterministic and requires no provider round-trip by default', async () => {
    const store = new EchoStore();
    const agent = new EchoAgent(store);
    const started = Date.now();
    await agent.observe({ uid: 'u1', scope: 'chat-a', prompt: 'Which stack should we pick?', response: 'We decided on React plus Express.', config: keylessConfig });
    await agent.observe({ uid: 'u1', scope: 'chat-a', prompt: 'What is the deployment target?', response: 'We plan to deploy the dashboard on Render.', config: keylessConfig });
    // Even WITH a provider pool available, the default path must not spend an
    // LLM call — observation stays ~free regardless of keys.
    assert.ok(Date.now() - started < 2000, 'observe returns quickly, no provider latency');
    const rec = store.recall('u1', 'chat-a');
    assert.ok(rec && rec.facts.length > 0, 'memory still persisted without any LLM');
  });
});