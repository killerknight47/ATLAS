/**
 * Memory Agents — a first-class agent *class* distinct from the analytic MoE
 * specialists rendered in the expert constellation chart.
 *
 * This is a classification system, not a code-implemented class. A "memory
 * agent" is distinguished by three hard properties:
 *
 *   1. ROLE  — its job is to persist + recall context, not to produce fresh
 *              analysis of the current query.
 *   2. COST  — bound by a separate, purposefully tiny budget (schema below) so
 *      it stays fast and cheap. Memory never rides the expensive expert DAG.
 *   3. REACH — it runs across BOTH chat workflows AND scheduled DML automations.
 *
 * The class nominates three roles (see MEMORY_AGENT_ROLES), all implemented:
 * Echo (atomic in-chat memory), Scribe (transcript curation into a durable
 * narrative) and Chronicler (cross-session archive + recall gating). They
 * share one store and the same hard limits.
 *
 * These hard limits are the memory agent's contract with latency. They are
 * constants here so routing, trouble-shooting and the Echo adapter all read
 * from one source of truth.
 */

/**
 * The three memory-agent roles. This is a *classification* registry (product
 * taxonomy + design intent), not a runtime dispatch table — the engine stays
 * role-agnostic and only knows the implemented agents registered by the server.
 */
export interface MemoryAgentRoleDef {
  /** Stable id used in docs, scopes and future routing. */
  id: string;
  /** What the role persists/recalls. */
  name: string;
  /** One-line contract with the class's ROLE property. */
  description: string;
  /** Whether a code-implemented agent exists for this role yet. */
  implemented: boolean;
}

/**
 * The nominal memory-agent roster. All three roles (Echo / Scribe / Chronicler)
 * are implemented; see ./echo.ts, ./scribe.ts and ./chronicler.ts.
 */
export const MEMORY_AGENT_ROLES: MemoryAgentRoleDef[] = [
  {
    id: 'echo',
    name: 'Echo',
    description:
      'Persistent in-chat memory that rides every turn: recall context before the pipeline, persist the exchange after.',
    implemented: true,
  },
  {
    id: 'scribe',
    name: 'Scribe',
    description:
      "Session transcript curator: converts the raw turn log of a chat or DML run into a durable narrative record (decisions + rationale), stored under the same scope key.",
    implemented: true,
  },
  {
    id: 'chronicler',
    name: 'Chronicler',
    description:
      "Cross-session historian: folds repeated scopes into a long-term project memory and surface timeline, gating what Echo recalls via importance decay and session boundaries.",
    implemented: true,
  },
];

/** The single implemented memory agent (see ./echo.ts). */
export const IMPLEMENTED_MEMORY_AGENT = 'echo';

/**
 * Context token limit (2,048 – 4,096) — keeps provider latency predictable.
 * The memory agent is handed at most this many tokens of recalled history.
 */
export const MEMORY_CONTEXT_TOKEN_LIMIT = 4096;

/** Summary token budget — forces the memory agent's persistence to be concise. */
export const MEMORY_SUMMARY_TOKEN_BUDGET = 512;

/**
 * Session timeout — prevents memory bloat from abandoned sessions. A session
 * that stays idle for this long stops accumulating new memory (its store is
 * compacted on the next refresh instead of growing without bound).
 */
export const MEMORY_SESSION_TIMEOUT_MS = 60 * 60 * 1000; // 1 hour

/**
 * Memory refresh rate — how often the memory agent persists what it has seen.
 * Freshness vs. latency: a memory write runs roughly once every three turns.
 */
export const MEMORY_REFRESH_EVERY_N_TURNS = 3;

/**
 * Whether the memory agent may spend a provider (LLM) call at all. Defaults to
 * FALSE — recall/observe run fully deterministic (zero extra latency on the
 * already-bloated reply path), which is the whole point of the memory class's
 * tiny budget. Set ECHO_LLM_DISTILL=1 to opt back into a cheap provider
 * distillation pass on the observe cadence.
 */
export const ECHO_LLM_DISTILL = (process.env.ECHO_LLM_DISTILL ?? '0') === '1';

/**
 * Cheap, fast provider for the memory agent — this is where the "Mistral"
 * hint lives. It is a *preference* (`preferredProviderId`), not a hard
 * allowlist, so a keyless deploy degrades gracefully to the pool's next best
 * healthy provider without ever being a hard dependency.
 */
export const MEMORY_PREFERRED_PROVIDER = 'mistral';

function tokenEstimate(text: string): number {
  const trimmed = (text || '').trim();
  if (!trimmed) return 0;
  return Math.ceil(trimmed.length / 4);
}

function clampToCap(text: string, cap: number): string {
  let out = text || '';
  if (out.length > cap) {
    // Keep the total (including the truncation marker) within the cap so the
    // budget is never overshot by the very ellipsis that signals truncation.
    out = out.slice(0, Math.max(0, cap - 1)) + '…';
  }
  return out;
}

/** Clamp the recalled memory blob to the context token budget. */
export function clampToContextBudget(text: string): string {
  return clampToCap(text, MEMORY_CONTEXT_TOKEN_LIMIT * 4);
}

/** Clamp a memory payload to the summary token budget for persistence. */
export function clampToSummaryBudget(text: string): string {
  return clampToCap((text || '').trim(), MEMORY_SUMMARY_TOKEN_BUDGET * 4);
}

/** Shared envelope the memory prompts must conform to (kept in one place). */
export const MEMORY_JSON_ENVELOPE = `{
  "memory": [
    { "topic": string, "fact": string, "meta": { "turns": number, "lastSeen": number, "importance": 0|1|2 } }
  ],
  "summary": string,   // optional; <= ${MEMORY_SUMMARY_TOKEN_BUDGET} tokens when present
  "nextAction": string  // optional
}`;

/** Estimated tokens for a blob of remembered context (used by refresh cadence). */
export function tokensInText(text: string): number {
  return tokenEstimate(text);
}