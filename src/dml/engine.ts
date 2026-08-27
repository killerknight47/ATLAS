import crypto from 'crypto';
import {
  DmlEngine,
  DmlGateResponse,
  DmlGoal,
  DmlHumanGate,
  DmlProgressEvent,
  DmlReport,
  DmlSession,
  DmlStep,
  DmlStepResult,
  ToolContext,
} from './types';
import { DmlSessionStore, transition } from './session';
import { ToolRegistry } from './registry';
import { Planner } from './planner';
import { buildReport } from './reporter';
import { ProviderPool } from '../moe/providers/pool';
import { ModelProviderConfig } from '../moe/types';
import { EchoAgent, EchoStore } from '../agents';
import { DmlMemoryAccess } from './types';

const MAX_PROGRESS_EVENTS = 200;
const GATE_EXPIRY_MS = 30 * 60 * 1000; // 30 minutes

/**
 * Minimal DML engine (steps 1–4 of the build): sequential step execution with
 * human gates, token budget enforcement, and cooperative cancellation.
 * Resilience (cooldown waits, cross-provider step retry, tier degradation) and
 * the Observer/Adaptor loop land in the next chunk.
 */
const SESSION_MAX_RUN_MS = 30 * 60_000; // 30 min hard ceiling per session
const STEP_COOLDOWN_WAIT_CAP_MS = 20_000; // max wait for a provider cooldown before a step retry

export class Engine implements DmlEngine {
  private sessions: DmlSessionStore;
  private registry: ToolRegistry;
  private planner: Planner;
  private progressEvents = new Map<string, DmlProgressEvent[]>();
  private gates = new Map<string, DmlHumanGate>();
  private reports = new Map<string, DmlReport>();
  private running = new Set<string>();
  private getMoeConfig: (uid: string, goal: DmlGoal) => ModelProviderConfig;
  private gateSweepTimer: NodeJS.Timeout | null = null;
  private echoStore: EchoStore;
  private echoAgent: EchoAgent;

  constructor(deps: {
    store: DmlSessionStore;
    registry: ToolRegistry;
    getMoeConfig: (uid: string, goal: DmlGoal) => ModelProviderConfig;
    /** Optional shared Echo (memory agent) bank — defaults to a private one. */
    echo?: { store: EchoStore; agent: EchoAgent };
  }) {
    this.sessions = deps.store;
    this.registry = deps.registry;
    this.getMoeConfig = deps.getMoeConfig;
    this.planner = new Planner(deps.registry, deps.getMoeConfig);
    this.echoStore = deps.echo?.store ?? new EchoStore();
    this.echoAgent = deps.echo?.agent ?? new EchoAgent(this.echoStore);
  }

  /** Stable Echo scope for a session (automations share via goal.memoryScope). */
  private sessionMemoryScope(session: DmlSession): string {
    return session.goal.memoryScope || session.id;
  }

  /** Echo memory access handed to tools, scoped to this DML session. */
  private buildMemoryAccess(session: DmlSession): DmlMemoryAccess {
    const scope = this.sessionMemoryScope(session);
    const agent = this.echoAgent;
    const uid = session.uid;
    return {
      recall: (explicitScope) => agent.recallFor(uid, explicitScope || scope),
      observe: async ({ prompt, response, scope: explicitScope }) => {
        if (!prompt && !response) return;
        void agent
          .observe({
            uid,
            scope: explicitScope || scope,
            prompt,
            response,
            config: this.buildStepConfig(session),
            importance: 1,
          })
          .catch((err) => console.error('[ECHO] DML observe failed:', err?.message || err));
      },
    };
  }

  /**
   * Periodically expire human gates whose `expiresAt` has passed. Without this,
   * a session whose user never answers a gate sits in HUMAN_GATE forever
   * (and in-memory stores never reclaim it). Expired gates are auto-rejected
   * (the safe direction: gated steps are potentially destructive) and the
   * session is marked FAILED so it reaches a terminal state.
   */
  startGateExpirySweeper(intervalMs = 60_000): void {
    if (this.gateSweepTimer) return;
    this.gateSweepTimer = setInterval(() => {
      void this.sweepExpiredGates().catch((err) => console.error('[DML] gate sweeper error:', err));
    }, intervalMs);
    this.gateSweepTimer.unref?.();
  }

  stopGateExpirySweeper(): void {
    if (this.gateSweepTimer) clearInterval(this.gateSweepTimer);
    this.gateSweepTimer = null;
  }

  private async sweepExpiredGates(now = Date.now()): Promise<void> {
    for (const [sessionId, gate] of [...this.gates.entries()]) {
      if (gate.expiresAt > now) continue;
      this.gates.delete(sessionId);
      const session = await this.sessions.get(sessionId);
      if (!session || session.status !== 'HUMAN_GATE') continue;
      const step = session.plan?.steps.find((s) => s.id === gate.stepId);
      if (step) {
        this.pushResult(session, {
          stepId: step.id,
          status: 'SKIPPED',
          durationMs: 0,
          tokensUsed: 0,
          startedAt: gate.createdAt,
          endedAt: now,
        });
      }
      await this.reportProgress(sessionId, `Human gate for ${gate.tool} expired after ${GATE_EXPIRY_MS / 60000} minutes without a response; session failed.`, 'error');
      transition(session, 'FAILED');
      await this.sessions.save(session);
      this.reports.set(sessionId, buildReport(session));
    }
  }

  async submitGoal(goal: DmlGoal): Promise<DmlSession> {
    const session: DmlSession = {
      id: crypto.randomUUID(),
      uid: goal.uid,
      status: 'QUEUED',
      goal,
      plan: null,
      currentStepIndex: 0,
      stepResults: [],
      attemptLogs: [],
      tokensUsed: 0,
      tokensBudget: goal.config.maxTokens,
      createdAt: Date.now(),
      updatedAt: Date.now(),
    };
    await this.sessions.save(session);
    void this.runSession(session.id).catch(async (err) => {
      await this.failSession(session.id, err);
    });
    return session;
  }

  async getSession(sessionId: string, uid?: string): Promise<DmlSession | null> {
    const session = await this.sessions.get(sessionId);
    if (!session) return null;
    if (uid && session.uid !== uid) return null; // foreign sessions are invisible
    return session;
  }

  async getProgressEvents(sessionId: string): Promise<DmlProgressEvent[]> {
    return this.progressEvents.get(sessionId) ?? [];
  }

  async getGate(sessionId: string): Promise<DmlHumanGate | null> {
    return this.gates.get(sessionId) ?? null;
  }

  async getReport(sessionId: string, uid?: string): Promise<DmlReport | null> {
    const session = await this.getSession(sessionId, uid);
    if (!session) return null;
    return this.reports.get(sessionId) ?? null;
  }

  async respondToGate(sessionId: string, response: DmlGateResponse, uid?: string): Promise<DmlSession> {
    const session = await this.getSession(sessionId, uid);
    if (!session) throw new Error('Session not found.');
    const gate = this.gates.get(sessionId);
    if (!gate || session.status !== 'HUMAN_GATE') {
      throw new Error('Session is not waiting on a human gate.');
    }
    this.gates.delete(sessionId);

    if (response.action === 'REJECT') {
      const step = session.plan?.steps.find((s) => s.id === gate.stepId);
      if (step) {
        this.pushResult(session, {
          stepId: step.id,
          status: 'SKIPPED',
          durationMs: 0,
          tokensUsed: 0,
          startedAt: gate.createdAt,
          endedAt: Date.now(),
        });
        session.currentStepIndex++;
        await this.sessions.save(session);
      }
    } else if (response.action === 'MODIFY') {
      const step = session.plan?.steps.find((s) => s.id === gate.stepId);
      if (!step) throw new Error('Gated step not found in plan.');
      const validation = this.registry.validateArgs(step.tool, response.modifiedArgs ?? {});
      if (!validation.valid) {
        throw new Error(`Modified args invalid: ${(validation.errors || []).join('; ')}`);
      }
      // Apply the modified args, then continue the loop from this step.
      (session.plan!.steps as DmlStep[])[session.currentStepIndex] = { ...step, args: response.modifiedArgs! };
      await this.sessions.save(session);
    }
    // APPROVE / MODIFY: mark the gated step as approved so the resumed loop
    // executes it instead of re-creating the gate.
    const gatedStep = session.plan?.steps.find((s) => s.id === gate.stepId);
    if (response.action !== 'REJECT' && gatedStep) {
      (session.plan!.steps as DmlStep[])[session.currentStepIndex] = {
        ...(session.plan!.steps[session.currentStepIndex] as DmlStep),
        requiresGate: false,
      };
    }

    transition(session, 'RUNNING');
    await this.sessions.save(session);
    void this.runSession(sessionId).catch(async (err) => {
      await this.failSession(sessionId, err);
    });
    return session;
  }

  async cancelSession(sessionId: string, uid?: string): Promise<DmlSession> {
    const session = await this.getSession(sessionId, uid);
    if (!session) throw new Error('Session not found.');
    if (session.status !== 'COMPLETED' && session.status !== 'FAILED' && session.status !== 'ABORTED') {
      transition(session, 'ABORTED');
      this.gates.delete(sessionId);
      await this.sessions.save(session);
      await this.reportProgress(sessionId, 'Session cancelled by user.', 'warn');
    }
    return session;
  }

  private async reportProgress(sessionId: string, message: string, type: DmlProgressEvent['type']): Promise<void> {
    const events = this.progressEvents.get(sessionId) ?? [];
    events.push({ at: Date.now(), message, type });
    if (events.length > MAX_PROGRESS_EVENTS) events.splice(0, events.length - MAX_PROGRESS_EVENTS);
    this.progressEvents.set(sessionId, events);
  }

  private pushResult(session: DmlSession, result: DmlStepResult): void {
    session.stepResults.push(result);
    session.tokensUsed += result.tokensUsed;
    session.updatedAt = Date.now();
  }

  private async failSession(sessionId: string, err: unknown): Promise<void> {
    const session = await this.sessions.get(sessionId);
    if (!session) return;
    if (session.status !== 'COMPLETED' && session.status !== 'FAILED' && session.status !== 'ABORTED') {
      try {
        transition(session, 'FAILED');
      } catch {
        session.status = 'FAILED';
      }
      await this.sessions.save(session);
    }
    await this.reportProgress(sessionId, `Session failed: ${err instanceof Error ? err.message : String(err)}`, 'error');
    if (!this.reports.has(sessionId)) {
      this.reports.set(sessionId, buildReport(session, session.status === 'ABORTED' ? 'ABORTED' : 'FAILED'));
    }
  }

  private async runSession(sessionId: string): Promise<void> {
    if (this.running.has(sessionId)) return; // one runner per session
    this.running.add(sessionId);
    try {
      const session = await this.sessions.get(sessionId);
      if (!session || session.status === 'ABORTED') return;

      // PLANNING
      if (!session.plan) {
        transition(session, 'PLANNING');
        await this.sessions.save(session);
        await this.reportProgress(sessionId, 'Decomposing goal into steps...', 'info');
        session.plan = await this.planner.plan(session.goal);
        await this.reportProgress(sessionId, `Plan ready: ${session.plan.steps.length} step(s). ${session.plan.reasoning}`, 'info');
      }

      if (session.status !== 'RUNNING') {
        transition(session, 'RUNNING');
      }
      await this.sessions.save(session);

      // RUNNING: sequential step execution
      // Wall-clock guard so a stuck/degrading provider cannot spin a session
      // forever. Long-running tiers get the room they need; the bound exists
      // so a failure is eventual, not infinite.
      const sessionDeadlineMs = Date.now() + SESSION_MAX_RUN_MS;

      while (session.currentStepIndex < session.plan.steps.length) {
        // Cancellation lands via cancelSession mutating this session object.
        if ((session.status as DmlSession['status']) === 'ABORTED') return;

        if (Date.now() > sessionDeadlineMs) {
          await this.reportProgress(sessionId, `Session time budget exhausted (${SESSION_MAX_RUN_MS / 60_000} min).`, 'error');
          transition(session, 'FAILED');
          await this.sessions.save(session);
          this.reports.set(sessionId, buildReport(session));
          return;
        }

        if (session.tokensUsed >= session.tokensBudget) {
          await this.reportProgress(sessionId, `Token budget exhausted (${session.tokensUsed}/${session.tokensBudget}).`, 'error');
          transition(session, 'FAILED');
          await this.sessions.save(session);
          this.reports.set(sessionId, buildReport(session));
          return;
        }

        const step = session.plan.steps[session.currentStepIndex];
        const tool = this.registry.get(step.tool);

        // Human gate
        if (step.requiresGate && !session.goal.config.autoApprove) {
          const gate: DmlHumanGate = {
            sessionId,
            stepId: step.id,
            tool: step.tool,
            args: step.args,
            reason: step.reason,
            preview: this.buildGatePreview(step),
            createdAt: Date.now(),
            expiresAt: Date.now() + GATE_EXPIRY_MS,
          };
          this.gates.set(sessionId, gate);
          transition(session, 'HUMAN_GATE');
          await this.sessions.save(session);
          await this.reportProgress(sessionId, `Waiting for approval: ${step.tool} (step ${step.id})`, 'info');
          return; // execution resumes via respondToGate
        }

        let result = await this.executeStep(session, step, tool.timeoutMs);
        if (result.status === 'FAILED') {
          const retried = await this.maybeRetryStep(session, step, tool.timeoutMs, result, sessionId);
          if (retried) {
            // Keep the failed attempt in history (audit), then the retry.
            this.pushResult(session, result);
            result = retried;
          }
        }
        this.pushResult(session, result);
        session.currentStepIndex++;
        await this.sessions.save(session);

        if (result.status === 'FAILED') {
          await this.reportProgress(sessionId, `Step ${step.id} (${step.tool}) failed: ${result.error?.message}`, 'error');
          transition(session, 'FAILED');
          await this.sessions.save(session);
          this.reports.set(sessionId, buildReport(session));
          return;
        }
      }

      // REPORTING → COMPLETED
      transition(session, 'REPORTING');
      await this.sessions.save(session);
      this.reports.set(sessionId, buildReport(session, 'COMPLETED'));
      transition(session, 'COMPLETED');
      await this.sessions.save(session);
      await this.reportProgress(sessionId, 'Session completed.', 'success');
    } finally {
      this.running.delete(sessionId);
    }
  }

  private async executeStep(session: DmlSession, step: DmlStep, timeoutMs: number): Promise<DmlStepResult> {
    const startedAt = Date.now();
    const tool = this.registry.get(step.tool);

    const ctx: ToolContext = {
      session,
      step,
      providerPool: ProviderPool.getInstance(),
      moeConfig: this.buildStepConfig(session),
      memory: this.buildMemoryAccess(session),
      report: (message, type) => this.reportProgress(session.id, message, type),
    };

    let timeoutHandle: NodeJS.Timeout | undefined;
    try {
      const output = await Promise.race([
        tool.execute(step.args, ctx),
        new Promise<never>((_, reject) => {
          timeoutHandle = setTimeout(() => reject(new Error(`Step timed out after ${timeoutMs}ms`)), timeoutMs);
        }),
      ]);
      clearTimeout(timeoutHandle);
      const endedAt = Date.now();
      const tokensUsed = typeof (output as any)?.tokensUsed === 'number' ? (output as any).tokensUsed : 0;
      const providerUsed = Array.isArray((output as any)?.providersUsed)
        ? (output as any).providersUsed[0]
        : undefined;
      await this.reportProgress(session.id, `Step ${step.id} (${step.tool}) completed in ${endedAt - startedAt}ms.`, 'info');
      return {
        stepId: step.id,
        status: 'COMPLETED',
        output,
        providerUsed,
        durationMs: endedAt - startedAt,
        tokensUsed,
        startedAt,
        endedAt,
      };
    } catch (err: any) {
      clearTimeout(timeoutHandle);
      const endedAt = Date.now();
      const isTimeout = typeof err?.message === 'string' && err.message.includes('timed out');
      return {
        stepId: step.id,
        status: 'FAILED',
        error: {
          code: isTimeout ? 'TIMEOUT' : 'TOOL_ERROR',
          message: err?.message || String(err),
          retryable: isTimeout,
        },
        durationMs: endedAt - startedAt,
        tokensUsed: 0,
        startedAt,
        endedAt,
      };
    }
  }

  /**
   * One bounded retry for a failed step when the failure smells like provider
   * trouble (rate limits, timeouts, socket resets, auth on one key). When a
   * provider announced a cooldown within the wait cap, the session pauses in
   * WAITING_COOLDOWN until it expires; otherwise the retry fires immediately
   * and the pool fails over across alternate providers. Exactly one retry per
   * step — a deterministically bad step must still fail the session.
   */
  private async maybeRetryStep(
    session: DmlSession,
    step: DmlStep,
    timeoutMs: number,
    first: DmlStepResult,
    sessionId: string
  ): Promise<DmlStepResult | null> {
    const msg = first.error?.message || '';
    const providerRelated = /429|rate limit|RESOURCE_EXHAUSTED|timed out|timeout|fetch failed|ECONNRESET|socket hang up|502|503|overloaded|401|403|UNAUTHENTICATED/i.test(msg);
    if (!providerRelated) return null;
    // One retry per step (the first failure has not been pushed yet, so any
    // existing result for this step means we already retried).
    if (session.stepResults.some((r) => r.stepId === step.id)) return null;

    // Audit: the failed first attempt.
    session.attemptLogs.push({
      attempt: 0,
      stepId: step.id,
      providerId: first.providerUsed || 'unknown',
      modelTier: 2,
      startedAt: first.startedAt,
      endedAt: first.endedAt,
      error: { code: 'PROVIDER_ERROR', message: msg.slice(0, 200) },
    });

    const pool = ProviderPool.getInstance();
    const cfg = this.getMoeConfig(session.uid, session.goal);
    const cooling = pool.getRankedProviders(cfg.apiKeys)
      .map((id) => ({ id, waitMs: pool.getCooldownRemainingMs(id) }))
      .filter((c) => c.waitMs > 0)
      .sort((a, b) => a.waitMs - b.waitMs);

    let waitedMs = 0;
    if (cooling.length > 0 && cooling[0].waitMs <= STEP_COOLDOWN_WAIT_CAP_MS) {
      const waitMs = cooling[0].waitMs;
      transition(session, 'WAITING_COOLDOWN');
      session.cooldownState = {
        waitingSince: Date.now(),
        providers: cooling.map((c) => c.id),
        estimatedResumeAt: Date.now() + waitMs,
        elapsedMs: 0,
      };
      await this.sessions.save(session);
      await this.reportProgress(
        sessionId,
        `Provider cooldown on step ${step.id}; waiting ${waitMs}ms for ${cooling[0].id}, then retrying across providers.`,
        'info'
      );
      await new Promise((r) => setTimeout(r, waitMs + 250));
      waitedMs = waitMs + 250;
      session.cooldownState = undefined;
      transition(session, 'RUNNING');
      await this.sessions.save(session);
    } else {
      await this.reportProgress(sessionId, `Retrying step ${step.id} (${step.tool}) across alternate providers.`, 'info');
    }

    const retry = await this.executeStep(session, step, timeoutMs);
    // Audit: the retry attempt (cooldown wait attributed here).
    session.attemptLogs.push({
      attempt: 1,
      stepId: step.id,
      providerId: retry.providerUsed || 'unknown',
      modelTier: 2,
      startedAt: retry.startedAt,
      endedAt: retry.endedAt,
      cooldownWaitedMs: waitedMs > 0 ? waitedMs : undefined,
      ...(retry.status === 'FAILED'
        ? { error: { code: 'PROVIDER_ERROR' as const, message: (retry.error?.message || '').slice(0, 200) } }
        : {}),
    });
    if (retry.status === 'COMPLETED') {
      await this.reportProgress(sessionId, `Step ${step.id} recovered on retry (${retry.durationMs}ms).`, 'success');
    }
    return retry;
  }

  /**
   * Per-step MoE config. Provider diversity inside each step's pipeline is
   * handled by the scheduler's quantizer dispatch (strength-ranked, load-
   * discounted hints); cooled-down providers drop out of candidate selection
   * on their own, so no session-level pinning/rotation is needed here.
   */
  private buildStepConfig(session: DmlSession): ModelProviderConfig {
    return this.getMoeConfig(session.uid, session.goal);
  }

    private buildGatePreview(step: DmlStep): string | undefined {
    if (step.tool === 'file_write') {
      return `Write ${String(step.args.path)} (${String(step.args.content ?? '').split('\n').length} lines)`;
    }
    if (step.tool === 'file_edit') {
      return `Edit ${String(step.args.path)}: replace "${String(step.args.oldString ?? '').slice(0, 80)}" → "${String(step.args.newString ?? '').slice(0, 80)}"`;
    }
    if (step.tool === 'request_human_input') {
      return String(step.args.question ?? '');
    }
    return undefined;
  }
}
