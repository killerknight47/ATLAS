import { CheckCircle2, XCircle, Loader2, ShieldAlert, ListChecks, FileText } from 'lucide-react';

export interface DmlProgressEventView {
  at: number;
  message: string;
  type: 'info' | 'warn' | 'error' | 'success';
}

export interface DmlStepView {
  id: number;
  tool: string;
  reason: string;
  status: string;
  durationMs?: number;
}

export interface DmlReportView {
  summary: string;
  filesChanged?: { path: string; type: string }[];
  nextSteps?: string[];
}

export interface DmlMessageState {
  sessionId: string;
  status: string;
  currentStep: number;
  totalSteps: number;
  planReasoning?: string;
  steps: DmlStepView[];
  tokensUsed: number;
  tokensBudget: number;
  humanGate?: { stepId: number; tool: string; reason: string; preview?: string };
  progress: DmlProgressEventView[];
  report?: DmlReportView;
  error?: string;
  /** Internal routing fields so gate actions can locate this message. */
  chatId?: string;
  messageId?: string;
}

interface DmlSessionViewerProps {
  state: DmlMessageState;
  acting?: boolean;
  onGateAction?: (sessionId: string, action: 'APPROVE' | 'REJECT') => void;
}

const STATUS_LABEL: Record<string, string> = {
  QUEUED: 'Queued',
  PARSING: 'Parsing goal',
  PLANNING: 'Planning',
  RUNNING: 'Executing',
  WAITING_COOLDOWN: 'Provider cooldown',
  HUMAN_GATE: 'Awaiting approval',
  REPORTING: 'Compiling report',
  COMPLETED: 'Completed',
  FAILED: 'Failed',
  ABORTED: 'Aborted',
};

function StepStatusIcon({ status }: { status: string }) {
  if (status === 'COMPLETED') return <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />;
  if (status === 'FAILED') return <XCircle className="w-3.5 h-3.5 text-red-400 shrink-0" />;
  if (status === 'RUNNING') return <Loader2 className="w-3.5 h-3.5 text-[var(--atlas-text-secondary)] animate-spin shrink-0" />;
  return <span className="w-3.5 h-3.5 rounded-full ring-1 ring-[var(--atlas-divider)] inline-block shrink-0" />;
}

export function DmlSessionViewer({ state, acting, onGateAction }: DmlSessionViewerProps) {
  const terminal = ['COMPLETED', 'FAILED', 'ABORTED'].includes(state.status);
  const recentProgress = state.progress.slice(-6);

  return (
    <div className="max-w-2xl space-y-3">
      <div className="flex items-center gap-2 text-[10px] font-mono uppercase tracking-widest text-[var(--atlas-text-muted)]">
        <ListChecks className="w-3 h-3" />
        <span>DML · {STATUS_LABEL[state.status] || state.status}</span>
        {state.totalSteps > 0 && (
          <>
            <span>·</span>
            <span>
              step {Math.min(state.currentStep + 1, state.totalSteps)}/{state.totalSteps}
            </span>
          </>
        )}
        <span>·</span>
        <span>
          {state.tokensUsed}/{state.tokensBudget} tok
        </span>
      </div>

      {state.planReasoning && (
        <p className="text-xs text-[var(--atlas-text-secondary)] font-sans leading-relaxed border-l-2 border-[var(--atlas-divider)] pl-3">
          {state.planReasoning}
        </p>
      )}

      {state.steps.length > 0 && (
        <ol className="space-y-1.5">
          {state.steps.map((step) => (
            <li key={step.id} className="flex items-start gap-2 text-xs font-mono">
              <StepStatusIcon status={step.status} />
              <span className="text-[var(--atlas-text-muted)] shrink-0">[{step.tool}]</span>
              <span className="text-[var(--atlas-text-primary)] leading-relaxed">{step.reason}</span>
              {step.durationMs !== undefined && (
                <span className="text-[var(--atlas-text-muted)] shrink-0 ml-auto pl-2">{step.durationMs}ms</span>
              )}
            </li>
          ))}
        </ol>
      )}

      {state.humanGate && state.status === 'HUMAN_GATE' && (
        <div className="rounded-[var(--radius-control)] ring-1 ring-amber-500/40 bg-amber-500/5 p-3 space-y-2">
          <div className="flex items-center gap-2 text-[10px] font-mono uppercase tracking-widest text-amber-300">
            <ShieldAlert className="w-3.5 h-3.5" />
            <span>Approval required · {state.humanGate.tool}</span>
          </div>
          <p className="text-xs text-[var(--atlas-text-primary)] font-sans leading-relaxed">{state.humanGate.reason}</p>
          {state.humanGate.preview && (
            <pre className="text-[11px] font-mono text-[var(--atlas-text-secondary)] bg-[var(--atlas-surface-2)] rounded-[var(--radius-control)] p-2 overflow-x-auto max-h-48">
              {state.humanGate.preview}
            </pre>
          )}
          <div className="flex items-center gap-2 pt-1">
            <button
              type="button"
              disabled={acting}
              onClick={() => onGateAction?.(state.sessionId, 'APPROVE')}
              className="px-3 py-1 text-xs font-mono rounded-[var(--radius-control)] bg-white text-black hover:bg-neutral-200 disabled:opacity-40 transition-colors cursor-pointer"
            >
              Approve
            </button>
            <button
              type="button"
              disabled={acting}
              onClick={() => onGateAction?.(state.sessionId, 'REJECT')}
              className="px-3 py-1 text-xs font-mono rounded-[var(--radius-control)] ring-1 ring-[var(--atlas-divider)] text-[var(--atlas-text-secondary)] hover:bg-[var(--atlas-hover)] disabled:opacity-40 transition-colors cursor-pointer"
            >
              Reject
            </button>
          </div>
        </div>
      )}

      {!terminal && recentProgress.length > 0 && (
        <div className="space-y-0.5">
          {recentProgress.map((evt, i) => (
            <p
              key={`${evt.at}-${i}`}
              className={`text-[11px] font-mono leading-relaxed ${
                evt.type === 'error'
                  ? 'text-red-400'
                  : evt.type === 'warn'
                  ? 'text-amber-300'
                  : evt.type === 'success'
                  ? 'text-emerald-400'
                  : 'text-[var(--atlas-text-muted)]'
              }`}
            >
              {evt.message}
            </p>
          ))}
        </div>
      )}

      {state.report && (
        <div className="rounded-[var(--radius-control)] ring-1 ring-[var(--atlas-divider)] bg-[var(--atlas-surface-1)] p-3 space-y-2">
          <div className="flex items-center gap-2 text-[10px] font-mono uppercase tracking-widest text-[var(--atlas-text-muted)]">
            <FileText className="w-3 h-3" />
            <span>Session report</span>
          </div>
          <p className="text-xs text-[var(--atlas-text-primary)] font-sans leading-relaxed whitespace-pre-wrap">
            {state.report.summary}
          </p>
          {state.report.filesChanged && state.report.filesChanged.length > 0 && (
            <ul className="space-y-0.5">
              {state.report.filesChanged.map((f) => (
                <li key={f.path} className="text-[11px] font-mono text-[var(--atlas-text-secondary)]">
                  {f.type === 'created' ? '+' : f.type === 'deleted' ? '-' : '~'} {f.path}
                </li>
              ))}
            </ul>
          )}
          {state.report.nextSteps && state.report.nextSteps.length > 0 && (
            <ul className="space-y-0.5">
              {state.report.nextSteps.map((s, i) => (
                <li key={i} className="text-[11px] font-mono text-[var(--atlas-text-muted)]">
                  → {s}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {state.error && (
        <p className="text-xs font-mono text-red-400 leading-relaxed">{state.error}</p>
      )}
    </div>
  );
}
