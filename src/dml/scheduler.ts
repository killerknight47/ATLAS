/**
 * DML job scheduler. A lightweight 60-second tick scans the job store for due
 * cron jobs and executes them through the DML engine (per DML UPDATE.docx
 * Phase 3 — deliberately NOT node-cron). Triggering and execution are
 * separated: the tick only dispatches; the engine runs the session.
 *
 * Unattended-execution policy: scheduled jobs run with autoApprove=false.
 * If a job's session reaches a human gate, the scheduler auto-REJECTS it —
 * destructive tools (file_write, shell_exec, …) must never fire unattended.
 */
import fs from 'fs/promises';
import path from 'path';
import { Engine } from './engine';
import { DmlJobStore } from './jobs';
import { DmlScheduledJob, DmlJobRun, DmlGoal, DEFAULT_DML_CONFIG, DmlSession } from './types';
import { resolveSafe } from './tools/fileTools';

const TICK_MS = 60_000;
const JOB_RUN_TIMEOUT_MS = 10 * 60_000;
const POLL_MS = 500;

export interface DmlSchedulerDeps {
  engine: Engine;
  store: DmlJobStore;
  now?: () => number;
  jobRunTimeoutMs?: number;
  pollMs?: number;
}

export class DmlScheduler {
  private engine: Engine;
  private store: DmlJobStore;
  private now: () => number;
  private jobRunTimeoutMs: number;
  private pollMs: number;
  private timer: NodeJS.Timeout | null = null;
  private inFlight = new Set<string>();

  constructor(deps: DmlSchedulerDeps) {
    this.engine = deps.engine;
    this.store = deps.store;
    this.now = deps.now ?? (() => Date.now());
    this.jobRunTimeoutMs = deps.jobRunTimeoutMs ?? JOB_RUN_TIMEOUT_MS;
    this.pollMs = deps.pollMs ?? POLL_MS;
  }

  start(tickMs = TICK_MS): void {
    if (this.timer) return;
    this.timer = setInterval(() => {
      void this.tick().catch((err) => console.error('[DML scheduler] tick error:', err));
    }, tickMs);
    this.timer.unref();
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  async tick(): Promise<void> {
    const due = this.store.dueJobs(this.now());
    for (const job of due) {
      // Dispatch concurrently; per-job reentrancy is guarded in executeJob.
      void this.executeJob(job).catch((err) => console.error(`[DML scheduler] job ${job.id} error:`, err));
    }
  }

  /** Ad-hoc trigger (webhook). Returns immediately with the session id. */
  async triggerJob(uid: string, jobId: string): Promise<{ sessionId: string }> {
    const job = this.store.get(uid, jobId);
    if (!job) throw new Error('Job not found.');
    if (!job.enabled) throw new Error('Job is disabled.');
    return this.executeJob(job);
  }

  private async executeJob(job: DmlScheduledJob): Promise<{ sessionId: string }> {
    if (this.inFlight.has(job.id)) {
      throw new Error('Job already running.');
    }
    this.inFlight.add(job.id);
    const run = this.store.recordRunStart(job, this.now());
    try {
      const goal: DmlGoal = {
        id: crypto.randomUUID(),
        text: job.goal,
        context: job.context,
        uid: job.uid,
        config: { ...DEFAULT_DML_CONFIG },
        createdAt: this.now(),
        // Echo (memory agent): stable scope so this automation's memory
        // persists across every run of the same job.
        memoryScope: `automation-${job.id}`,
      };
      const session = await this.engine.submitGoal(goal);
      run.sessionId = session.id;
      const final = await this.waitTerminal(job, session.id);
      const report = final.status === 'COMPLETED' ? await this.engine.getReport(session.id, job.uid) : null;
      const summary = report?.summary ?? `Session ${final.status.toLowerCase()}.`;
      this.store.recordRunEnd(job, run, {
        status: final.status as DmlJobRun['status'],
        summary,
        sessionId: session.id,
      }, this.now());
      await this.deliverOutput(job, summary, session.id);
      return { sessionId: session.id };
    } catch (err: any) {
      this.store.recordRunEnd(job, run, {
        status: 'FAILED',
        error: err?.message || String(err),
        sessionId: run.sessionId,
      }, this.now());
      throw err;
    } finally {
      this.inFlight.delete(job.id);
    }
  }

  private async waitTerminal(job: DmlScheduledJob, sessionId: string): Promise<DmlSession> {
    // Timeout measures real elapsed time; this.now() is for scheduling only.
    const deadline = Date.now() + this.jobRunTimeoutMs;
    for (;;) {
      const session = await this.engine.getSession(sessionId, job.uid);
      if (!session) throw new Error('Session disappeared during job run.');
      if (session.status === 'HUMAN_GATE') {
        // Unattended policy: gated (destructive) steps are skipped, not run.
        await this.engine.respondToGate(sessionId, {
          action: 'REJECT',
          comment: 'Scheduled job: unattended human gate auto-rejected.',
        }, job.uid);
      } else if (['COMPLETED', 'FAILED', 'ABORTED'].includes(session.status)) {
        return session;
      }
      if (Date.now() > deadline) {
        await this.engine.cancelSession(sessionId, job.uid).catch(() => {});
        throw new Error(`Job run exceeded ${this.jobRunTimeoutMs}ms; session cancelled.`);
      }
      await new Promise((r) => setTimeout(r, this.pollMs));
    }
  }

  private async deliverOutput(job: DmlScheduledJob, summary: string, sessionId: string): Promise<void> {
    if (job.output.type === 'file' && job.output.target) {
      const target = resolveSafe(job.output.target);
      await fs.mkdir(path.dirname(target), { recursive: true });
      const body = `# DML Job Output\n\nJob: ${job.id}\nSession: ${sessionId}\nGoal: ${job.goal}\nFinished: ${new Date(this.now()).toISOString()}\n\n${summary}\n`;
      await fs.writeFile(target, body, 'utf-8');
    } else if (job.output.type === 'webhook' && job.output.target) {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 10_000);
      try {
        await fetch(job.output.target, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ jobId: job.id, sessionId, status: job.lastStatus, summary, finishedAt: this.now() }),
          signal: controller.signal,
        });
      } finally {
        clearTimeout(timeout);
      }
    }
    // 'chat' output: the run record (summary + sessionId) is already on the
    // job and surfaced via GET /api/dml/jobs.
  }
}
