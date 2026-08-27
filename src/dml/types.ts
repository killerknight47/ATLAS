/**
 * ATLAS Decision-Making Layer (DML) — core types.
 * Transcribed from the DML Base Specification v1.0 (2026-08-22).
 *
 * Terminology note: `modelTier` here refers to model-size preference
 * (flash/pro), NOT the MoE routing tier (TIER_1/2/3), which stays
 * gate-determined by the engine.
 */

import type { ProviderPool } from '../moe/providers/pool';
import type { RequestApiKeys } from '../moe/providers/types';
import type { ModelProviderConfig } from '../moe/types';

// ─── Goal & Config ──────────────────────────────────────────────────────────

/** A Goal is the user's natural-language request submitted to the DML. Immutable once submitted. */
export interface DmlGoal {
  readonly id: string;
  readonly text: string;
  readonly context?: string;
  readonly uid: string;
  readonly config: DmlConfig;
  readonly createdAt: number; // epoch ms
  /**
   * Stable Echo (memory agent) scope for this goal. Defaults to the session
   * id; scheduled automations set this to `automation-<jobId>` so memory
   * persists across runs of the same job.
   */
  readonly memoryScope?: string;
}

export interface DmlConfig {
  /** If true, skip all human gates (trusted mode) */
  autoApprove: boolean;
  /** Which tools require human approval before execution */
  humanGates: ToolName[];
  /** Maximum number of steps in a plan (safety limit) */
  maxSteps: number;
  /** Maximum tokens per session (safety limit) */
  maxTokens: number;
  /** Preferred model size for MoE calls (alias tier, not MoE routing tier) */
  modelPreference: 'flash' | 'pro' | 'auto';
  /** BYOK keys for this session (request-scoped, never persisted) */
  requestApiKeys?: RequestApiKeys;
}

export const DEFAULT_DML_CONFIG: DmlConfig = {
  autoApprove: false,
  humanGates: ['file_write', 'file_edit', 'shell_exec'],
  maxSteps: 50,
  maxTokens: 50000,
  modelPreference: 'auto',
};

// ─── Plan & Step ────────────────────────────────────────────────────────────

export interface DmlPlan {
  readonly goalId: string;
  readonly steps: DmlStep[];
  readonly reasoning: string;
  readonly estimatedTokens: number;
  readonly createdAt: number;
}

export interface DmlStep {
  /** Unique step identifier (1-indexed within plan) */
  readonly id: number;
  readonly tool: ToolName;
  readonly args: Record<string, unknown>;
  readonly reason: string;
  readonly expectedOutput?: string;
  readonly requiresGate: boolean;
}

// ─── Session ────────────────────────────────────────────────────────────────

export interface DmlSession {
  readonly id: string;
  readonly uid: string;
  status: DmlSessionStatus;
  readonly goal: DmlGoal;
  plan: DmlPlan | null;
  /** Index of the current step being executed (0-indexed) */
  currentStepIndex: number;
  stepResults: DmlStepResult[];
  attemptLogs: DmlAttemptLog[];
  tokensUsed: number;
  readonly tokensBudget: number;
  cooldownState?: DmlCooldownState;
  readonly createdAt: number;
  updatedAt: number;
  completedAt?: number;
}

export type DmlSessionStatus =
  | 'QUEUED'
  | 'PARSING'
  | 'PLANNING'
  | 'RUNNING'
  | 'WAITING_COOLDOWN'
  | 'HUMAN_GATE'
  | 'REPORTING'
  | 'COMPLETED'
  | 'FAILED'
  | 'ABORTED';

export interface DmlCooldownState {
  waitingSince: number;
  providers: string[];
  estimatedResumeAt?: number;
  elapsedMs: number;
}

// ─── Step Result ────────────────────────────────────────────────────────────

export interface DmlStepResult {
  readonly stepId: number;
  status: 'PENDING' | 'RUNNING' | 'COMPLETED' | 'FAILED' | 'SKIPPED';
  output?: unknown;
  error?: DmlStepError;
  providerUsed?: string;
  durationMs: number;
  tokensUsed: number;
  startedAt: number;
  endedAt: number;
}

export interface DmlStepError {
  code: 'TOOL_ERROR' | 'TIMEOUT' | 'RATE_LIMIT' | 'VALIDATION' | 'MAX_RETRIES' | 'UNKNOWN';
  message: string;
  originalError?: unknown;
  retryable: boolean;
}

// ─── Attempt Log (Resilience) ───────────────────────────────────────────────

export interface DmlAttemptLog {
  /** Which retry attempt this was (0 = first) */
  readonly attempt: number;
  readonly stepId: number;
  readonly providerId: string;
  /** Model-size tier used (1 = flash-class, 2 = default, 3 = pro-class) */
  readonly modelTier: number;
  readonly startedAt: number;
  readonly endedAt: number;
  error?: {
    code: 'TIMEOUT' | 'RATE_LIMIT' | 'PROVIDER_ERROR' | 'NETWORK' | 'UNKNOWN';
    status?: number;
    message: string;
  };
  cooldownWaitedMs?: number;
}

// ─── Tool System ────────────────────────────────────────────────────────────

export type JSONSchema = Record<string, unknown>;

/** A Tool is a typed function — the ONLY way the DML affects the world. */
export interface DmlTool<TArgs = Record<string, unknown>, TOutput = unknown> {
  readonly name: ToolName;
  readonly description: string;
  readonly category: ToolCategory;
  /** JSON Schema for argument validation */
  readonly argsSchema: JSONSchema;
  /** Whether this tool requires human approval by default */
  readonly requiresGate: boolean;
  /** Whether this tool is destructive (modifies state) */
  readonly isDestructive: boolean;
  readonly timeoutMs: number;
  execute(args: TArgs, ctx: ToolContext): Promise<TOutput>;
}

export type ToolCategory =
  | 'filesystem'
  | 'shell'
  | 'code'
  | 'moe'
  | 'communication';

export type ToolName =
  | 'file_read'
  | 'file_write'
  | 'file_edit'
  | 'file_search'
  | 'dir_list'
  | 'shell_exec'
  | 'shell_read'
  | 'code_search'
  | 'code_analyze'
  | 'test_run'
  | 'moe_generate'
  | 'moe_plan'
  | 'echo_memory'
  | 'telemetry_read'
  | 'pool_status'
  | 'report_status'
  | 'request_human_input'
  | 'send_prompt';

/**
 * Memory access handed to DML tools by the engine — Echo (memory agent),
 * scoped to a stable DML scope (goal-derived so scheduled automations share
 * memory across runs).
 */
export interface DmlMemoryAccess {
  /** Recall remembered context for this DML scope, formatted + clamped. */
  recall(scope?: string): string;
  /** Remember an exchange for this DML scope (fire-and-forget friendly). */
  observe(input: { prompt: string; response: string; scope?: string }): Promise<void>;
}

export interface ToolContext {
  readonly session: DmlSession;
  readonly step: DmlStep;
  readonly providerPool: ProviderPool;
  /** Effective MoE engine config for this session (user overrides + session BYOK keys) */
  readonly moeConfig: ModelProviderConfig;
  /** Echo memory agent access, scoped to this DML session/automation. */
  readonly memory?: DmlMemoryAccess;
  /** Report progress for the frontend to surface on next poll */
  readonly report: (message: string, type: 'info' | 'warn' | 'error' | 'success') => Promise<void>;
}

export interface DmlToolRegistry {
  register(tool: DmlTool): void;
  get(name: ToolName): DmlTool;
  list(): DmlTool[];
  listByCategory(category: ToolCategory): DmlTool[];
  validateArgs(name: ToolName, args: unknown): { valid: boolean; errors?: string[] };
}

// ─── Human Gate ─────────────────────────────────────────────────────────────

export interface DmlHumanGate {
  readonly sessionId: string;
  readonly stepId: number;
  readonly tool: ToolName;
  readonly args: Record<string, unknown>;
  readonly reason: string;
  /** Preview of what will happen (e.g., diff for file edits) */
  readonly preview?: string;
  readonly createdAt: number;
  /** Auto-reject deadline */
  readonly expiresAt?: number;
}

export interface DmlGateResponse {
  action: 'APPROVE' | 'REJECT' | 'MODIFY';
  modifiedArgs?: Record<string, unknown>;
  comment?: string;
}

// ─── Report ─────────────────────────────────────────────────────────────────

export interface DmlReport {
  readonly sessionId: string;
  readonly status: 'COMPLETED' | 'FAILED' | 'ABORTED';
  readonly summary: string;
  readonly filesChanged: DmlFileChange[];
  readonly testResults?: { passed: number; failed: number; coverage?: number };
  readonly buildStatus?: 'clean' | 'failed' | 'not_run';
  readonly diffSummary?: string;
  readonly nextSteps: string[];
  readonly executionLog: DmlStepResult[];
  readonly tokenUsage: { used: number; budget: number; breakdown: Record<string, number> };
  /** provider id -> invocation count */
  readonly providerUsage: Record<string, number>;
  readonly generatedAt: number;
}

export interface DmlFileChange {
  readonly path: string;
  readonly type: 'created' | 'modified' | 'deleted';
  readonly linesAdded: number;
  readonly linesRemoved: number;
  readonly checksumBefore?: string;
  readonly checksumAfter?: string;
}

// ─── Engine / Planner / Observer interfaces ─────────────────────────────────

export interface DmlEngine {
  submitGoal(goal: DmlGoal): Promise<DmlSession>;
  getSession(sessionId: string): Promise<DmlSession | null>;
  respondToGate(sessionId: string, response: DmlGateResponse): Promise<DmlSession>;
  cancelSession(sessionId: string): Promise<DmlSession>;
  getReport(sessionId: string): Promise<DmlReport | null>;
  /** Periodically expire unanswered human gates (fail-safe: session FAILED). */
  startGateExpirySweeper(intervalMs?: number): void;
  stopGateExpirySweeper(): void;
}

export interface DmlPlanner {
  plan(goal: DmlGoal, context?: string): Promise<DmlPlan>;
  replan(session: DmlSession, feedback: string): Promise<DmlPlan>;
}

export interface DmlObserver {
  observe(step: DmlStep, result: DmlStepResult): Promise<DmlObservation>;
}

export interface DmlObservation {
  conclusion: 'SUCCESS' | 'RETRY' | 'ADAPT' | 'HUMAN_GATE' | 'ABORT';
  reasoning: string;
  suggestedModifications?: Partial<DmlStep>[];
  /** Whether to degrade model-size tier on retry (flash/pro alias, not MoE routing tier) */
  degradeTier?: boolean;
}

// ─── Progress events (surfaced to frontend via session polling) ─────────────

export interface DmlProgressEvent {
  readonly at: number;
  readonly message: string;
  readonly type: 'info' | 'warn' | 'error' | 'success';
}

// ─── Scheduled Jobs & Webhook Triggers (Phase 3) ────────────────────────────

export interface DmlJobOutput {
  type: 'chat' | 'file' | 'webhook';
  /** file: workspace-relative path. webhook: https URL. chat: unused. */
  target?: string;
}

export interface DmlJobRun {
  readonly startedAt: number;
  endedAt?: number;
  sessionId?: string;
  status: 'RUNNING' | 'COMPLETED' | 'FAILED' | 'ABORTED';
  summary?: string;
  error?: string;
}

export interface DmlScheduledJob {
  readonly id: string;
  readonly uid: string;
  goal: string;
  context?: string;
  /** 5-field cron expression. Required unless the job is webhook-triggered only. */
  schedule?: string;
  nextRunAt?: number;
  output: DmlJobOutput;
  enabled: boolean;
  readonly createdAt: number;
  lastRunAt?: number;
  lastStatus?: DmlJobRun['status'];
  lastSummary?: string;
  /** Most recent runs, newest first (capped). */
  runs: DmlJobRun[];
}
