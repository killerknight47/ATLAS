import React, { useEffect, useState } from 'react';
import { Plus, Trash2, Clock, Webhook, FileText, MessageSquare, RefreshCw, AlertCircle } from 'lucide-react';
import { authenticatedFetch } from '../lib/firebase';

interface DmlJobRun {
  startedAt: number;
  endedAt?: number;
  sessionId?: string;
  status: 'RUNNING' | 'COMPLETED' | 'FAILED' | 'ABORTED';
  summary?: string;
  error?: string;
}

interface DmlScheduledJob {
  id: string;
  goal: string;
  context?: string;
  schedule?: string;
  nextRunAt?: number;
  output: { type: 'chat' | 'file' | 'webhook'; target?: string };
  enabled: boolean;
  createdAt: number;
  lastRunAt?: number;
  lastStatus?: DmlJobRun['status'];
  lastSummary?: string;
  runs: DmlJobRun[];
}

/** Default daily run time (24h, HH:MM) — the schedule is hardcoded to 09:00. */
const DEFAULT_RUN_TIME = '09:00';

/** Convert an HH:MM time-of-day into a daily cron expression (MM HH * * *). */
function timeOfDayToCron(time: string, hours?: number, minutes?: number) {
  const m = time ? time.match(/^(\d{1,2}):(\d{2})$/) : null;
  if (m) return `${m[2]} ${m[1]} * * *`;
  if (typeof hours === 'number' && typeof minutes === 'number') {
    return `${String(minutes).padStart(2, '0')} ${String(hours).padStart(2, '0')} * * *`;
  }
  return '0 9 * * *';
}

/** Reformat a daily cron (MM HH * * *) back into a friendly "Daily HH:MM" label. */
function cronToHuman(schedule: string): string {
  const parts = schedule.trim().split(/\s+/);
  if (parts.length !== 5) return schedule;
  const minute = parts[0];
  const hour = parts[1];
  if (/^\d{1,2}$/.test(minute) && /^\d{1,2}$/.test(hour)) {
    return `Daily ${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`;
  }
  return schedule;
}

const OUTPUT_ICONS = { chat: MessageSquare, file: FileText, webhook: Webhook } as const;

function formatTs(ts?: number): string {
  if (!ts) return '—';
  return new Date(ts).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
}

/**
 * Automations panel: create and manage DML scheduled jobs (cron) and see
 * webhook-triggered jobs. Jobs execute the goal through the DML engine
 * unattended — human-gated steps are auto-rejected in that mode.
 */
export function AutomationsView() {
  const [jobs, setJobs] = useState<DmlScheduledJob[]>([]);
  const [maxJobs, setMaxJobs] = useState(20);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [showForm, setShowForm] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const [goal, setGoal] = useState('');
  const [runTime, setRunTime] = useState(DEFAULT_RUN_TIME);
  const [outputType, setOutputType] = useState<'chat' | 'file' | 'webhook'>('chat');
  const [outputTarget, setOutputTarget] = useState('');

  const loadJobs = async () => {
    try {
      const res = await authenticatedFetch('/api/dml/jobs');
      if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || `HTTP ${res.status}`);
      const data = await res.json();
      setJobs(data.jobs || []);
      setMaxJobs(data.maxJobsPerUser ?? 20);
      setError(null);
    } catch (err: any) {
      setError(err.message || 'Failed to load automations.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadJobs();
    const interval = setInterval(loadJobs, 30_000);
    return () => clearInterval(interval);
  }, []);

  const handleCreate = async () => {
    const schedule = timeOfDayToCron(runTime);
    if (!goal.trim()) return;
    setSubmitting(true);
    try {
      const res = await authenticatedFetch('/api/dml/jobs', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          goal: goal.trim(),
          schedule,
          output: {
            type: outputType,
            target: outputType === 'chat' ? undefined : outputTarget.trim() || undefined,
          },
          enabled: true,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
      setGoal('');
      setRunTime(DEFAULT_RUN_TIME);
      setOutputTarget('');
      setShowForm(false);
      await loadJobs();
    } catch (err: any) {
      setError(err.message || 'Failed to create automation.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleDelete = async (id: string) => {
    try {
      const res = await authenticatedFetch(`/api/dml/jobs/${id}`, { method: 'DELETE' });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      setJobs((prev) => prev.filter((j) => j.id !== id));
    } catch (err: any) {
      setError(err.message || 'Failed to delete automation.');
    }
  };

  return (
    <div className="flex-1 overflow-y-auto px-4 md:px-6 py-6 max-w-3xl w-full mx-auto">
      <div className="flex items-center justify-between mb-4">
        <div>
          <h2 className="text-sm font-mono font-bold tracking-wider uppercase text-[var(--atlas-text-primary)]">
            Automations
          </h2>
          <p className="text-[11px] font-mono text-[var(--atlas-text-muted)] mt-0.5">
            Scheduled DML goals. Each run executes through the constellation engine; gated steps are auto-rejected when unattended.
          </p>
        </div>
        <div className="flex items-center space-x-2">
          <button
            onClick={loadJobs}
            title="Refresh"
            className="p-1.5 rounded-[var(--radius-control)] text-[var(--atlas-text-muted)] hover:text-[var(--atlas-text-primary)] hover:bg-[var(--atlas-hover)] transition-colors cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" />
          </button>
          <button
            onClick={() => setShowForm((v) => !v)}
            className="flex items-center space-x-1 px-2.5 py-1.5 rounded-[var(--radius-control)] bg-[var(--atlas-surface-2)] text-[var(--atlas-text-primary)] text-[11px] font-mono hover:bg-[var(--atlas-hover)] transition-colors cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>New Automation</span>
          </button>
        </div>
      </div>

      {error && (
        <div className="mb-3 flex items-center space-x-2 px-3 py-2 rounded-[var(--radius-control)] bg-red-950/40 border border-red-900/50 text-red-300 text-[11px] font-mono">
          <AlertCircle className="w-3.5 h-3.5 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {showForm && (
        <div className="mb-4 p-3 rounded-[var(--radius-surface)] bg-[var(--atlas-surface-1)] border border-[var(--atlas-border)] space-y-2.5">
          <textarea
            value={goal}
            onChange={(e) => setGoal(e.target.value)}
            placeholder="Goal for the DML to execute, e.g. &quot;Summarize yesterday's completed tasks into a daily report&quot;"
            rows={3}
            className="w-full px-2.5 py-2 rounded-[var(--radius-control)] bg-[var(--atlas-surface-2)] text-[var(--atlas-text-primary)] text-xs font-mono placeholder:text-[var(--atlas-text-muted)] outline-none resize-y"
          />
          <div className="flex flex-wrap items-center gap-2">
            <label className="flex items-center space-x-1.5 text-[10px] font-mono text-[var(--atlas-text-muted)]">
              <Clock className="w-3 h-3" />
              <span>Daily at</span>
            </label>
            <input
              type="time"
              value={runTime}
              onChange={(e) => setRunTime(e.target.value || DEFAULT_RUN_TIME)}
              className="px-2 py-1.5 rounded-[var(--radius-control)] bg-[var(--atlas-surface-2)] text-[var(--atlas-text-primary)] text-[11px] font-mono outline-none"
            />
            <select
              value={outputType}
              onChange={(e) => setOutputType(e.target.value as any)}
              className="px-2 py-1.5 rounded-[var(--radius-control)] bg-[var(--atlas-surface-2)] text-[var(--atlas-text-secondary)] text-[11px] font-mono outline-none cursor-pointer"
            >
              <option value="chat">Output: chat</option>
              <option value="file">Output: file</option>
              <option value="webhook">Output: webhook</option>
            </select>
            {outputType !== 'chat' && (
              <input
                value={outputTarget}
                onChange={(e) => setOutputTarget(e.target.value)}
                placeholder={outputType === 'file' ? 'reports/daily.md' : 'https://…'}
                className="flex-1 min-w-[160px] px-2 py-1.5 rounded-[var(--radius-control)] bg-[var(--atlas-surface-2)] text-[var(--atlas-text-primary)] text-[11px] font-mono placeholder:text-[var(--atlas-text-muted)] outline-none"
              />
            )}
            <button
              onClick={handleCreate}
              disabled={submitting || !goal.trim()}
              className="px-3 py-1.5 rounded-[var(--radius-control)] bg-[var(--atlas-text-primary)] text-[var(--atlas-bg)] text-[11px] font-mono font-semibold disabled:opacity-40 cursor-pointer"
            >
              {submitting ? 'Creating…' : 'Create'}
            </button>
          </div>
        </div>
      )}

      {loading ? (
        <p className="text-[11px] font-mono text-[var(--atlas-text-muted)]">Loading automations…</p>
      ) : jobs.length === 0 ? (
        <div className="text-center py-16 space-y-2">
          <Clock className="w-6 h-6 mx-auto text-[var(--atlas-text-muted)]" />
          <p className="text-xs font-mono text-[var(--atlas-text-muted)]">
            No automations yet. Create one to have Atlas run goals on a schedule.
          </p>
        </div>
      ) : (
        <div className="space-y-2">
          <p className="text-[10px] font-mono text-[var(--atlas-text-muted)] uppercase tracking-wider">
            {jobs.length} / {maxJobs} automations
          </p>
          {jobs.map((job) => {
            const OutputIcon = OUTPUT_ICONS[job.output.type] || MessageSquare;
            return (
              <div
                key={job.id}
                className="p-3 rounded-[var(--radius-surface)] bg-[var(--atlas-surface-1)] border border-[var(--atlas-border)]"
              >
                <div className="flex items-start justify-between gap-2">
                  <p className="text-xs font-mono text-[var(--atlas-text-primary)] leading-relaxed flex-1">
                    {job.goal}
                  </p>
                  <button
                    onClick={() => handleDelete(job.id)}
                    title="Delete automation"
                    className="p-1 rounded-[var(--radius-control)] text-[var(--atlas-text-muted)] hover:text-red-400 hover:bg-[var(--atlas-hover)] transition-colors cursor-pointer shrink-0"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
                <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-[10px] font-mono text-[var(--atlas-text-muted)]">
                  {job.schedule ? (
                    <span className="flex items-center space-x-1">
                      <Clock className="w-3 h-3" />
                      <span>{cronToHuman(job.schedule)}</span>
                    </span>
                  ) : (
                    <span className="flex items-center space-x-1">
                      <Webhook className="w-3 h-3" />
                      <span>webhook-triggered</span>
                    </span>
                  )}
                  <span className="flex items-center space-x-1">
                    <OutputIcon className="w-3 h-3" />
                    <span>{job.output.type}{job.output.target ? `: ${job.output.target}` : ''}</span>
                  </span>
                  <span>next: {formatTs(job.nextRunAt)}</span>
                  {job.lastStatus && (
                    <span className={job.lastStatus === 'COMPLETED' ? 'text-emerald-400' : job.lastStatus === 'FAILED' ? 'text-red-400' : ''}>
                      last: {job.lastStatus.toLowerCase()} {formatTs(job.lastRunAt)}
                    </span>
                  )}
                </div>
                {job.lastSummary && (
                  <p className="mt-1.5 text-[10px] font-mono text-[var(--atlas-text-secondary)] line-clamp-2">
                    {job.lastSummary}
                  </p>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
