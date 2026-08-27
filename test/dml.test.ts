/**
 * DML end-to-end tests — text-only goal activation (Phase 2) and
 * scheduled jobs + webhook triggers (Phase 3). Real engine/planner/scheduler
 * code paths; no live provider keys required.
 */
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { Engine as DmlEngineImpl } from '../src/dml/engine';
import { InMemorySessionStore } from '../src/dml/session';
import { createDefaultRegistry } from '../src/dml/tools';
import { DmlGoal, DEFAULT_DML_CONFIG, DmlSession } from '../src/dml/types';
import { ModelProviderConfig } from '../src/moe/types';

function makeEngine() {
  return new DmlEngineImpl({
    store: new InMemorySessionStore(),
    registry: createDefaultRegistry(),
    getMoeConfig: () =>
      ({
        primaryGemini: 'gemini-3.6-flash',
        fallbackGemini: 'gemini-3.5-flash',
        groqModel: 'openai/gpt-oss-120b',
        openRouterModel: 'anthropic/claude-sonnet-4.5',
        timeouts: { providerCallMs: 1000, nodeExecutionMs: 1000, convergenceMs: 1000, overallExecutionMs: 3000 },
        apiKeys: {},
      } as ModelProviderConfig),
  });
}

function makeGoal(text: string): DmlGoal {
  return {
    id: crypto.randomUUID(),
    text,
    uid: 'test-uid',
    config: { ...DEFAULT_DML_CONFIG },
    createdAt: Date.now(),
  };
}

async function waitForTerminal(engine: any, sessionId: string, timeoutMs = 15000): Promise<DmlSession> {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const session = await engine.getSession(sessionId);
    if (session && ['COMPLETED', 'FAILED', 'ABORTED', 'HUMAN_GATE'].includes(session.status)) return session;
    if (Date.now() > deadline) throw new Error(`session stuck in ${session?.status}`);
    await new Promise((r) => setTimeout(r, 100));
  }
}

describe('DML Phase 2: prompt-only goal activation', () => {
  test('text-only goal (no attachments) plans and executes through the real engine', async () => {
    const engine = makeEngine();
    const session = await engine.submitGoal(makeGoal('Summarize the repository architecture in one paragraph'));

    const final = await waitForTerminal(engine, session.id);

    // Planning must succeed from the prompt alone — deterministic fallback plan
    // (single moe_generate step) when no LLM keys are available.
    assert.ok(final.plan, 'plan must be produced from a text-only goal');
    assert.equal(final.plan.steps.length, 1, 'fallback plan is a single moe_generate step');
    assert.equal(final.plan.steps[0].tool, 'moe_generate');
    assert.ok(final.plan.reasoning.length > 0);

    // Execution completes; without provider keys the pipeline degrades
    // gracefully (response reports missing keys) rather than failing validation.
    assert.equal(final.status, 'COMPLETED');
    const stepResult = final.stepResults[0];
    assert.ok(stepResult, 'step result must exist');
    assert.equal(stepResult.status, 'COMPLETED');
    assert.match(String((stepResult.output as any)?.response ?? ''), /api key|provider/i);
  });

  test('goal with context string is threaded into the planner prompt', async () => {
    const engine = makeEngine();
    const goal = makeGoal('Refactor the auth middleware');
    const session = await engine.submitGoal({ ...goal, context: 'Project Goal: zero-downtime deploys' });
    const final = await waitForTerminal(engine, session.id);
    assert.ok(final.plan, 'plan must exist for goal+context');
    assert.equal(final.goal.context, 'Project Goal: zero-downtime deploys');
  });
});

// ---------------------------------------------------------------------------
// Phase 3: cron parser
// ---------------------------------------------------------------------------
import { parseCron, isValidCron, nextRunAt } from '../src/dml/cron';
import { DmlJobStore, MAX_JOBS_PER_UID } from '../src/dml/jobs';
import { DmlScheduler } from '../src/dml/scheduler';
import { DmlScheduledJob } from '../src/dml/types';
import { signWebhookPayload, verifyWebhookSignature } from '../src/api/webhooks/verify';

describe('DML Phase 3: cron parser', () => {
  test('validates expression shapes and field bounds', () => {
    assert.ok(isValidCron('* * * * *'));
    assert.ok(isValidCron('0 9 * * 1-5'));
    assert.ok(isValidCron('*/15 * * * *'));
    assert.ok(isValidCron('0 0 1 1 0'));
    assert.ok(isValidCron('30 4 * * 7')); // 7 = Sunday
    assert.ok(!isValidCron('* * * *'));
    assert.ok(!isValidCron('* * * * * *'));
    assert.ok(!isValidCron('61 * * * *'));
    assert.ok(!isValidCron('* 25 * * *'));
    assert.ok(!isValidCron('* * 0 * *'));
    assert.ok(!isValidCron('* * * 13 *'));
    assert.ok(!isValidCron('* * * * 8'));
    assert.ok(!isValidCron('a * * * *'));
    assert.ok(!isValidCron('5-1 * * * *'));
    assert.ok(!isValidCron('*/0 * * * *'));
  });

  test('nextRunAt finds the next matching minute', () => {
    const base = new Date(2026, 7, 22, 13, 30, 45).getTime(); // 2026-08-22 13:30:45 local
    const next = nextRunAt('* * * * *', base);
    assert.equal(next, new Date(2026, 7, 22, 13, 31, 0).getTime());

    const at930 = nextRunAt('30 9 * * *', base);
    assert.equal(at930, new Date(2026, 7, 23, 9, 30, 0).getTime());

    const stepped = nextRunAt('*/20 * * * *', base);
    assert.equal(stepped, new Date(2026, 7, 22, 13, 40, 0).getTime());
  });

  test('dom/dow both restricted => either matches (Vixie semantics)', () => {
    // 2026-08-24 is a Monday; 2026-09-01 is a Tuesday (1st of month).
    const monday = new Date(2026, 7, 24, 0, 0, 0).getTime();
    const nextMonday = new Date(2026, 7, 31, 0, 0, 0).getTime();
    const first = new Date(2026, 8, 1, 0, 0, 0).getTime();
    const expr = '0 0 1 * 1';
    assert.equal(nextRunAt(expr, new Date(2026, 7, 22, 0, 0, 0).getTime()), monday);
    assert.equal(nextRunAt(expr, monday), nextMonday, 'next Monday comes before the 1st of September');
    assert.equal(nextRunAt(expr, nextMonday), first);
  });
});

// ---------------------------------------------------------------------------
// Phase 3: job store
// ---------------------------------------------------------------------------
describe('DML Phase 3: job store', () => {
  test('CRUD + per-user isolation + cron validation', () => {
    const store = new DmlJobStore();
    const job = store.create('u1', { goal: 'g', schedule: '0 9 * * *', output: { type: 'chat' }, enabled: true });
    assert.ok(job.nextRunAt > 0);
    assert.equal(store.list('u1').length, 1);
    assert.equal(store.get('u1', job.id)?.goal, 'g');
    assert.equal(store.get('u2', job.id), null, 'foreign uid must not see the job');
    assert.equal(store.list('u2').length, 0);
    assert.ok(store.delete('u1', job.id));
    assert.equal(store.list('u1').length, 0);
    assert.throws(() => store.create('u1', { goal: 'g', schedule: 'bad cron', output: { type: 'chat' }, enabled: true }), /Invalid cron/);
  });

  test('enforces per-user job cap', () => {
    const store = new DmlJobStore();
    for (let i = 0; i < MAX_JOBS_PER_UID; i++) {
      store.create('u1', { goal: `g${i}`, output: { type: 'chat' }, enabled: true });
    }
    assert.throws(() => store.create('u1', { goal: 'one too many', output: { type: 'chat' }, enabled: true }), /Job limit/);
    // other users unaffected
    store.create('u2', { goal: 'fine', output: { type: 'chat' }, enabled: true });
  });

  test('dueJobs selects enabled jobs whose nextRunAt has passed', () => {
    const store = new DmlJobStore();
    const now = new Date(2026, 7, 22, 13, 30, 0).getTime();
    const due = store.create('u1', { goal: 'due', schedule: '* * * * *', output: { type: 'chat' }, enabled: true }, now);
    const notDue = store.create('u1', { goal: 'later', schedule: '0 9 * * *', output: { type: 'chat' }, enabled: true }, now);
    const disabled = store.create('u1', { goal: 'off', schedule: '* * * * *', output: { type: 'chat' }, enabled: false }, now);
    const dueNow = store.dueJobs(due.nextRunAt!);
    assert.equal(dueNow.length, 1);
    assert.equal(dueNow[0].id, due.id);
  });
});

// ---------------------------------------------------------------------------
// Phase 3: scheduler execution (real engine, keyless-degraded providers)
// ---------------------------------------------------------------------------
describe('DML Phase 3: scheduler', () => {
  test('tick executes a due job end-to-end and records the run', async () => {
    const engine = makeEngine();
    const store = new DmlJobStore();
    const base = new Date(2026, 7, 22, 13, 30, 0).getTime();
    const job = store.create('test-uid', {
      goal: 'Summarize the repository layout',
      schedule: '* * * * *',
      output: { type: 'chat' },
      enabled: true,
    }, base);
    assert.ok(job.nextRunAt);

    let fakeNow = job.nextRunAt!.valueOf();
    const scheduler = new DmlScheduler({ engine, store, now: () => fakeNow, pollMs: 50, jobRunTimeoutMs: 60_000 });
    await scheduler.tick();
    assert.equal(job.lastStatus, 'RUNNING', 'job must be dispatched by the tick');

    const deadline = Date.now() + 60_000;
    while (job.lastStatus === 'RUNNING') {
      if (Date.now() > deadline) assert.fail('job run did not finish in time');
      await new Promise((r) => setTimeout(r, 100));
    }
    assert.equal(job.lastStatus, 'COMPLETED', 'keyless pipeline degrades gracefully to COMPLETED');
    assert.equal(job.runs.length, 1);
    assert.ok(job.runs[0].sessionId, 'run must reference the DML session');
    assert.ok(job.runs[0].endedAt! >= job.runs[0].startedAt);
    assert.ok(job.lastSummary && job.lastSummary.length > 0);
    assert.ok(job.nextRunAt! > fakeNow, 'next run must be scheduled after this run');

    // Not due anymore: a second tick at the same instant must not re-run it.
    await scheduler.tick();
    assert.equal(job.runs.length, 1);
  });

  test('ad-hoc triggerJob runs a webhook-style job without a schedule', async () => {
    const engine = makeEngine();
    const store = new DmlJobStore();
    const job = store.create('test-uid', { goal: 'List top-level directories', output: { type: 'chat' }, enabled: true });
    assert.equal(job.nextRunAt, undefined);
    const scheduler = new DmlScheduler({ engine, store, pollMs: 50, jobRunTimeoutMs: 60_000 });
    const { sessionId } = await scheduler.triggerJob('test-uid', job.id);
    assert.ok(sessionId);
    assert.equal(job.lastStatus, 'COMPLETED');
    assert.equal(job.runs.length, 1);

    await assert.rejects(scheduler.triggerJob('test-uid', 'no-such-job'), /Job not found/);
    await assert.rejects(scheduler.triggerJob('other-uid', job.id), /Job not found/);
  });

  test('file output writes the report inside the workspace sandbox', async () => {
    const engine = makeEngine();
    const store = new DmlJobStore();
    const rel = `dml-job-test-out/${crypto.randomUUID()}/report.md`;
    const job = store.create('test-uid', {
      goal: 'Write a haiku about deterministic builds',
      output: { type: 'file', target: rel },
      enabled: true,
    });
    const scheduler = new DmlScheduler({ engine, store, pollMs: 50, jobRunTimeoutMs: 60_000 });
    await scheduler.triggerJob('test-uid', job.id);
    const { readFile, rm } = await import('node:fs/promises');
    try {
      const content = await readFile(rel, 'utf-8');
      assert.match(content, /DML Job Output/);
      assert.match(content, /deterministic builds/);
    } finally {
      await rm('dml-job-test-out', { recursive: true, force: true });
    }
  });

  test('path-escaping file output target is rejected by the sandbox', async () => {
    const engine = makeEngine();
    const store = new DmlJobStore();
    const job = store.create('test-uid', {
      goal: 'benign',
      output: { type: 'file', target: '../../../../tmp/dml-escape.md' },
      enabled: true,
    });
    const scheduler = new DmlScheduler({ engine, store, pollMs: 50, jobRunTimeoutMs: 60_000 });
    await assert.rejects(scheduler.triggerJob('test-uid', job.id), /escapes DML workspace root/);
    assert.equal(job.lastStatus, 'FAILED');
  });
});

// ---------------------------------------------------------------------------
// Phase 3: webhook HMAC verification
// ---------------------------------------------------------------------------
describe('DML Phase 3: webhook signature verification', () => {
  const secret = 'test-secret';
  const uid = 'user-1';
  const goal = 'Summarize open issues';

  test('valid signature passes', () => {
    const ts = Date.now();
    const sig = signWebhookPayload(secret, ts, uid, goal);
    assert.ok(verifyWebhookSignature(secret, String(ts), sig, uid, goal).ok);
    assert.ok(verifyWebhookSignature(secret, String(ts), `sha256=${sig}`, uid, goal).ok, 'sha256= prefix tolerated');
  });

  test('wrong secret / tampered fields fail', () => {
    const ts = Date.now();
    const sig = signWebhookPayload(secret, ts, uid, goal);
    assert.ok(!verifyWebhookSignature('other-secret', String(ts), sig, uid, goal).ok);
    assert.ok(!verifyWebhookSignature(secret, String(ts), sig, 'other-user', goal).ok, 'uid is signed');
    assert.ok(!verifyWebhookSignature(secret, String(ts), sig, uid, 'tampered goal').ok, 'goal is signed');
    assert.ok(!verifyWebhookSignature(secret, String(ts), 'deadbeef', uid, goal).ok);
  });

  test('timestamp window rejects replays and missing headers', () => {
    const old = Date.now() - 10 * 60_000;
    const sig = signWebhookPayload(secret, old, uid, goal);
    const result = verifyWebhookSignature(secret, String(old), sig, uid, goal);
    assert.ok(!result.ok);
    assert.match(result.reason!, /window/);
    assert.ok(!verifyWebhookSignature(secret, undefined, sig, uid, goal).ok);
    assert.ok(!verifyWebhookSignature(secret, String(Date.now()), undefined, uid, goal).ok);
    assert.ok(!verifyWebhookSignature(secret, 'not-a-number', sig, uid, goal).ok);
  });
});

// ---------------------------------------------------------------------------
// Hardening: human-gate expiry sweeper
// ---------------------------------------------------------------------------
describe('DML hardening: human-gate expiry sweeper', () => {
  test('an unanswered gate is expired and the session is failed', async () => {
    const engine = makeEngine();
    // Force the planner into a gated plan by registering a gated tool and
    // pointing the deterministic fallback at it is not possible; instead we
    // craft the gate state directly through a gated step.
    const goal = {
      id: crypto.randomUUID(),
      text: 'Write a file to the workspace',
      uid: 'test-uid',
      config: { ...DEFAULT_DML_CONFIG, autoApprove: false },
      createdAt: Date.now(),
    };
    const session = await engine.submitGoal(goal as any);

    // Wait for either completion or a human gate (planner may produce a
    // gated file_write step).
    const deadline = Date.now() + 30_000;
    let final: any = null;
    while (Date.now() < deadline) {
      const s = await engine.getSession(session.id);
      if (s && ['HUMAN_GATE', 'COMPLETED', 'FAILED'].includes(s.status)) { final = s; break; }
      await new Promise((r) => setTimeout(r, 100));
    }
    // If the deterministic plan never gated (keyless env), simulate the gate
    // state to exercise the sweeper path directly.
    if (!final || final.status !== 'HUMAN_GATE') {
      // Inject a fake gate that is already expired and force HUMAN_GATE state
      // via a private-access shim.
      const eng: any = engine;
      const sess: any = await engine.getSession(session.id);
      if (sess) {
        eng.gates.set(session.id, {
          sessionId: session.id,
          stepId: 's1',
          tool: 'file_write',
          args: {},
          reason: 'test',
          preview: 'test',
          createdAt: Date.now() - 31 * 60_000,
          expiresAt: Date.now() - 60_000, // already expired
        });
        sess.status = 'HUMAN_GATE';
      }
      await (engine as any).sweepExpiredGates();
      const after = await engine.getSession(session.id);
      assert.equal(after?.status, 'FAILED', 'expired gate must fail the session');
    } else {
      // Real gate: backdate it, then sweep.
      const eng: any = engine;
      const gate = eng.gates.get(session.id);
      assert.ok(gate, 'gate must exist in HUMAN_GATE state');
      gate.expiresAt = Date.now() - 1; // expire it
      await (engine as any).sweepExpiredGates();
      const after = await engine.getSession(session.id);
      assert.equal(after?.status, 'FAILED');
      assert.ok(after?.stepResults.some((r: any) => r.status === 'SKIPPED'), 'gated step must be skipped on expiry');
    }
  });
});

// Phase 4: resilience — cross-provider step retry, cooldown wait
import { ToolRegistry } from '../src/dml/registry';
import { ProviderPool } from '../src/moe/providers/pool';
import type { DmlPlan, DmlStep, DmlTool } from '../src/dml/types';

function makeFlakyTool(firstError: string, counters: Map<string, number>, name = 'flaky_tool'): DmlTool {
  return {
    name: name as any,
    description: 'test tool',
    category: 'file',
    requiresGate: false,
    isDestructive: false,
    timeoutMs: 5000,
    argsSchema: { type: 'object', properties: {} },
    async execute(args: any) {
      const n = (counters.get(name) || 0) + 1;
      counters.set(name, n);
      if (n === 1 && firstError) throw new Error(firstError);
      return { ok: true, attempt: n, tokensUsed: 0 };
    },
  } as any;
}

function engineWithTool(tool: DmlTool) {
  const registry = createDefaultRegistry();
  registry.register(tool);
  return new DmlEngineImpl({
    store: new InMemorySessionStore(),
    registry,
    getMoeConfig: () =>
      ({
        primaryGemini: 'gemini-3.6-flash',
        fallbackGemini: 'gemini-3.5-flash',
        groqModel: 'openai/gpt-oss-120b',
        openRouterModel: 'anthropic/claude-sonnet-4.5',
        timeouts: { providerCallMs: 1000, nodeExecutionMs: 1000, convergenceMs: 1000, overallExecutionMs: 3000 },
        apiKeys: {},
      } as ModelProviderConfig),
  });
}

function makeSessionWithStep(goal: DmlGoal, step: DmlStep): DmlSession {
  const plan: DmlPlan = {
    goalId: goal.id,
    steps: [step],
    reasoning: 'test plan',
    estimatedTokens: 0,
    createdAt: Date.now(),
  };
  return {
    id: crypto.randomUUID(),
    uid: goal.uid,
    status: 'RUNNING',
    goal,
    plan,
    currentStepIndex: 0,
    stepResults: [],
    attemptLogs: [],
    tokensUsed: 0,
    tokensBudget: 50000,
    createdAt: Date.now(),
    updatedAt: Date.now(),
  };
}

async function runSession(engine: any, session: DmlSession): Promise<DmlSession> {
  await (engine as any).sessions.save(session);
  await (engine as any).runSession(session.id);
  return ((await engine.getSession(session.id)) ?? session) as DmlSession;
}

describe('DML resilience: cross-provider step retry', () => {
  test('provider-related failure retries once and recovers the session', async () => {
    const counters = new Map<string, number>();
    const tool = makeFlakyTool('429 rate limit exceeded', counters);
    const engine = engineWithTool(tool);
    const goal = makeGoal('test goal');
    const session = makeSessionWithStep(goal, { id: 1, tool: 'flaky_tool' as any, args: {}, reason: 'r', requiresGate: false });
    const final = await runSession(engine, session);
    const s = await engine.getSession(final.id);
    assert.equal(s?.status, 'COMPLETED');
    assert.equal(counters.get('flaky_tool'), 2, 'first failure must be retried once');
    assert.equal(s?.attemptLogs.length, 2, 'both attempts audited');
    assert.equal(s?.attemptLogs[0].attempt, 0);
    assert.equal(s?.attemptLogs[1].attempt, 1);
  });

  test('non-provider failure fails the session without retry', async () => {
    const counters = new Map<string, number>();
    const tool = makeFlakyTool('invalid path argument', counters);
    const engine = engineWithTool(tool);
    const goal = makeGoal('test goal');
    const session = makeSessionWithStep(goal, { id: 1, tool: 'flaky_tool' as any, args: {}, reason: 'r', requiresGate: false });
    const final = await runSession(engine, session);
    const s = await engine.getSession(final.id);
    assert.equal(s?.status, 'FAILED');
    assert.equal(counters.get('flaky_tool'), 1, 'deterministic errors must not be retried');
  });

  test('pool_status tool is registered and reports provider state', async () => {
    const engine = engineWithTool(makeFlakyTool('', new Map()));
    const registry = (engine as any).registry as ToolRegistry;
    const tool = registry.get('pool_status');
    assert.ok(tool, 'pool_status must be registered');
    const out = await tool.execute({}, {
      session: { uid: 'u' } as any,
      step: {} as any,
      providerPool: ProviderPool.getInstance(),
      moeConfig: {} as any,
      report: async () => {},
    });
    assert.ok(Array.isArray((out as any).providers));
    assert.ok((out as any).providers.length >= 5, 'built-in providers reported');
  });

  test('buildStepConfig passes the session MoE config through (no pinning — the quantizer spreads providers)', () => {
    const moeConfig = { apiKeys: { openAIKey: 'k' } } as any;
    const engine = new DmlEngineImpl({
      store: new InMemorySessionStore(),
      registry: createDefaultRegistry(),
      getMoeConfig: () => moeConfig,
    });
    const goal = makeGoal('t');
    const session = makeSessionWithStep(goal, { id: 1, tool: 'pool_status' as any, args: {}, reason: 'r', requiresGate: false });

    const cfg = (engine as any).buildStepConfig(session);
    assert.equal(cfg, moeConfig, 'step config must be the unmodified session config');
    assert.equal(cfg.apiKeys?.activeProvider, undefined, 'no provider pinning anywhere in the engine');
  });
});
