/**
 * Scribe + Chronicler memory-agent tests. Pure in-process: transcript
 * curation (decisions + narrative), cross-scope archiving, and importance
 * decay / recall gating. No live provider keys required.
 */
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import {
  curateTranscript,
  mergeScopes,
  gateRecall,
  decayedImportance,
  MEMORY_AGENT_ROLES,
  EchoStore,
} from '../src/agents';

describe('Scribe: transcript curation', () => {
  test('extracts structured decisions and folds a narrative', () => {
    const record = curateTranscript('chat-9', [
      { role: 'user', text: 'Pick the Tier-1 provider for streaming.' },
      { role: 'assistant', text: 'We decided to use Mistral because it is cheapest and stable.' },
      { role: 'user', text: 'When is the deploy?' },
      { role: 'assistant', text: 'Friday.' },
    ]);
    assert.ok(record.narrative.length > 0, 'narrative exists');
    assert.ok(
      record.decisions.some((d) => /Mistral/i.test(d.decision)),
      'decision about Mistral extracted'
    );
    assert.ok(
      record.decisions.some((d) => /cheapest|stable/i.test(d.rationale || '')),
      'rationale captured'
    );
  });

  test('keeps narrative within the summary budget', () => {
    const longLine = { role: 'assistant', text: 'x'.repeat(4000) };
    const record = curateTranscript('chat-10', Array(10).fill(longLine));
    assert.ok(record.narrative.length <= 512 * 4, 'narrative clamped to summary budget');
  });
});

describe('Chronicler: archive + recall gating', () => {
  test('merges scopes into a project archive with importance-weighted facts', () => {
    const now = Date.now();
    const archive = mergeScopes(
      [
        {
          scope: 's1',
          at: now - 1000,
          facts: [{ topic: '', fact: 'Use Mistral for Tier-1', importance: 2, turns: 3, lastSeen: now - 1000 }],
        },
        {
          scope: 's2',
          at: now - 500,
          facts: [{ topic: '', fact: 'Deploy target is Friday', importance: 2, turns: 2, lastSeen: now - 500 }],
        },
      ],
      now
    );
    assert.equal(archive.projectFacts.length, 2, 'both cross-scope facts present');
    assert.equal(archive.timeline.length, 2, 'timeline has both scopes');
    assert.ok(archive.projectFacts.every((f) => f.importance === 2), 'fresh high-importance facts keep weight');
  });

  test('importance decays with age and gates recall', () => {
    const now = Date.now();
    const old = { topic: '', fact: 'old note', importance: 2 as const, turns: 1, lastSeen: now - 48 * 3600 * 1000 };
    // 2 halvings (6h half-life) -> importance 0.5, below the 0.6 floor.
    assert.ok(decayedImportance(old, now) < 0.6, 'old fact decays below floor');
    const fresh = { topic: '', fact: 'fresh note', importance: 2 as const, turns: 1, lastSeen: now };
    const gated = gateRecall([old, fresh], { decayFloor: 0.6 }, now);
    assert.ok(gated.some((f) => f.fact === 'fresh note'), 'fresh fact gated in');
  });

  test('minKeep preserves a minimum of facts even when all decay', () => {
    const now = Date.now();
    const stale = { topic: '', fact: 'stale', importance: 1 as const, turns: 1, lastSeen: now - 72 * 3600 * 1000 };
    const res = gateRecall([stale], { decayFloor: 0.9, minKeep: 1 }, now);
    assert.equal(res.length, 1, 'minKeep keeps at least one fact');
  });
});

describe('Memory agent roster', () => {
  test('all three roles are classified as implemented', () => {
    const ids = MEMORY_AGENT_ROLES.map((r) => r.id);
    assert.deepEqual(ids, ['echo', 'scribe', 'chronicler']);
    assert.ok(MEMORY_AGENT_ROLES.every((r) => r.implemented), 'all implemented');
  });

  test('EchoStore still serves the shared memory bank', () => {
    const store = new EchoStore();
    store.observe({ uid: 'u1', scope: 'chat-1', content: 'Prefer Mistral.', force: true });
    const recall = store.recall('u1', 'chat-1');
    assert.ok(recall && recall.facts.length === 1, 'one fact recalled');
  });
});