/**
 * In-memory scheduled-job store, consistent with the existing server
 * persistence model (DML sessions and model configs are also in-memory).
 * Jobs are lost on restart — durable storage requires Firestore admin
 * credentials, which this deployment does not provision server-side.
 */
import crypto from 'crypto';
import { DmlScheduledJob, DmlJobOutput, DmlJobRun } from './types';
import { isValidCron, nextRunAt } from './cron';

export const MAX_JOBS_PER_UID = 20;
const MAX_RUNS_KEPT = 10;

export interface CreateJobInput {
  goal: string;
  context?: string;
  schedule?: string;
  output: DmlJobOutput;
  enabled: boolean;
}

export class DmlJobStore {
  private byUid = new Map<string, Map<string, DmlScheduledJob>>();

  create(uid: string, input: CreateJobInput, now = Date.now()): DmlScheduledJob {
    const userJobs = this.userJobs(uid);
    if (userJobs.size >= MAX_JOBS_PER_UID) {
      throw new Error(`Job limit reached (${MAX_JOBS_PER_UID} per user). Delete a job before creating another.`);
    }
    if (input.schedule && !isValidCron(input.schedule)) {
      throw new Error(`Invalid cron expression: ${input.schedule}`);
    }
    const job: DmlScheduledJob = {
      id: crypto.randomUUID(),
      uid,
      goal: input.goal,
      context: input.context,
      schedule: input.schedule,
      nextRunAt: input.schedule ? nextRunAt(input.schedule, now) ?? undefined : undefined,
      output: input.output,
      enabled: input.enabled,
      createdAt: now,
      runs: [],
    };
    userJobs.set(job.id, job);
    return job;
  }

  get(uid: string, jobId: string): DmlScheduledJob | null {
    return this.byUid.get(uid)?.get(jobId) ?? null;
  }

  list(uid: string): DmlScheduledJob[] {
    return [...this.userJobs(uid).values()].sort((a, b) => a.createdAt - b.createdAt);
  }

  delete(uid: string, jobId: string): boolean {
    return this.byUid.get(uid)?.delete(jobId) ?? false;
  }

  /** All enabled cron-scheduled jobs due at or before `now`, across all users. */
  dueJobs(now: number): DmlScheduledJob[] {
    const due: DmlScheduledJob[] = [];
    for (const userJobs of this.byUid.values()) {
      for (const job of userJobs.values()) {
        if (job.enabled && job.schedule && job.nextRunAt !== undefined && job.nextRunAt <= now) {
          due.push(job);
        }
      }
    }
    return due;
  }

  recordRunStart(job: DmlScheduledJob, now = Date.now()): DmlJobRun {
    const run: DmlJobRun = { startedAt: now, status: 'RUNNING' };
    job.runs.unshift(run);
    if (job.runs.length > MAX_RUNS_KEPT) job.runs.length = MAX_RUNS_KEPT;
    job.lastRunAt = now;
    job.lastStatus = 'RUNNING';
    return run;
  }

  recordRunEnd(job: DmlScheduledJob, run: DmlJobRun, end: Pick<DmlJobRun, 'status' | 'summary' | 'error' | 'sessionId'>, now = Date.now()): void {
    run.endedAt = now;
    run.status = end.status;
    run.summary = end.summary;
    run.error = end.error;
    run.sessionId = end.sessionId;
    job.lastStatus = end.status;
    job.lastSummary = end.summary;
    if (job.schedule) {
      job.nextRunAt = nextRunAt(job.schedule, now) ?? undefined;
    }
  }

  private userJobs(uid: string): Map<string, DmlScheduledJob> {
    let m = this.byUid.get(uid);
    if (!m) {
      m = new Map();
      this.byUid.set(uid, m);
    }
    return m;
  }
}
