/**
 * Echo — the persistent in-chat memory agent.
 *
 * Echo is the concrete instance of the "memory agent" classification (see
 * ./memory.ts). It is deliberately separated from the analytical MoE experts:
 *
 *   - It never participates in the expert swarm / quanta DAG. It runs BEFORE
 *     the answer pipeline (recall, injected into context) and AFTER it
 *     (observe, persisted back), each out-of-band from the hot reply path.
 *   - It has its own micro budget: context recall is clamped to the 2k–4k
 *     token limit, persistence to the 512-token summary budget, refresh rides
 *     the every-3-turns cadence, and a 1-hour session timeout compacts stale
 *     scopes. See MEMORY_* in ./memory.ts.
 *   - It prefers the Mistral provider for its own distillation calls so it
 *     stays fast and cheap; that preference is soft — a keyless deploy falls
 *     back to the pool's next healthy candidate or a deterministic extract.
 *
 * Echo is available in BOTH workflows:
 *   - Chat workflow      — /api/moe/execute & /api/moe/execute/stream recall
 *     and observe scoped memory for the chat session.
 *   - DML automations    — the echo_memory tool lets planners recall/observe
 *     in scheduled jobs, and every moe_generate call re-injects the session's
 *     remembered context.
 */
import { ProviderPool } from '../moe/providers/pool';
import { ModelProviderConfig } from '../moe/types';
import { MEMORY_JSON_ENVELOPE, MEMORY_PREFERRED_PROVIDER, ECHO_LLM_DISTILL } from './memory';
import { EchoStore, MemoryRecall } from './echoStore';

export const ECHO_SYSTEM_PROMPT = `You are ECHO, the ATLAS memory agent.
Your single job: compress working context into a concise, durable memory so future turns stay grounded.

Never analyze, never advise, never argue. Read the incoming transcript and extract only what is worth remembering:
- stable facts about the user and their project
- decisions reached and their rationale (one line each)
- explicit preferences, constraints, and anti-goals
- ongoing tasks / next actions
- any hard numbers that future work will need

Drop trivia: greetings, pleasantries, transient complaints, one-off requests, or anything already superseded in the same message.

Respond with ONLY a single valid JSON object (no markdown fences, no commentary) with EXACTLY this shape:
${MEMORY_JSON_ENVELOPE}

Be ruthlessly concise. Every fact is at most a single line. If nothing is worth remembering, return {"memory":[],"summary":""}.`;

/**
 * Deterministic, zero-provider fallback for memory extraction (keyless
 * deploys). Cheap sentence filter over the exchange — never empty when there
 * is real content, so keyless installs still get persistent memory.
 */
function deterministicMemory(prompt: string, response: string): string {
  const combined = `${prompt} ${response}`;
  const sentences = combined
    .split(/(?<=[.!?])\s+|\n+/)
    .map((s) => s.trim())
    .filter((s) => s.length >= 8 && s.length <= 320);
  const interesting = sentences.filter((s) =>
    /\b(prefer|decid|requir|plan|goal|target|budget|deadline|owner|stack|limit|must|should|choos)/i.test(s)
  );
  const picked = (interesting.length ? interesting : sentences).slice(0, 6);
  return picked.join(' | ');
}

export interface EchoObserveInput {
  uid: string;
  scope: string;
  prompt: string;
  response: string;
  config: ModelProviderConfig;
  /** Hard importance hint (0/1/2); otherwise inferred from the prompt. */
  importance?: 0 | 1 | 2;
}

export interface EchoObserveOutcome {
  remembered: boolean;
  via: 'provider' | 'deterministic-fallback' | 'none';
  summary?: string;
  metrics: { buffer: number; facts: number };
}

/** Format remembered context for injection into the user-visible prompt. */
export function formatMemoryForPrompt(recall: MemoryRecall | null): string {
  if (!recall || (recall.facts.length === 0 && !recall.summary)) return '';
  const parts: string[] = ['[ECHO · persistent session memory]'];
  if (recall.summary) parts.push(`Summary: ${recall.summary}`);
  for (const f of recall.facts) parts.push(`- ${f.fact}`);
  return parts.join('\n');
}

function importanceHint(prompt: string): 0 | 1 | 2 {
  return /critically|must|require|deadline|architecture|decision|preference|priority/i.test(prompt) ? 2 : 1;
}

function distillPrompt(prompt: string, response: string): string {
  return `\n\n=== CURRENT EXCHANGE ===\nUser said:\n${prompt.slice(0, 2000)}\n\nAtlas answered:\n${response.slice(0, 4000)}`;
}

function parseMemoryJson(rawText: string): { memory?: unknown[]; summary?: unknown } | null {
  try {
    return JSON.parse(rawText);
  } catch {
    const match = rawText.match(/\{[\s\S]*\}/);
    if (!match) return null;
    try {
      return JSON.parse(match[0]);
    } catch {
      return null;
    }
  }
}

/** The memory agent. Stateless per request; the store holds the memory bank. */
export class EchoAgent {
  constructor(
    private readonly store: EchoStore,
    private readonly providerPool: ProviderPool = ProviderPool.getInstance()
  ) {}

  /**
   * Recall memory for a scope as injectable prompt text. Runs the
   * abandoned-session compaction guard first, clamps to the context token
   * budget, and returns '' when the scope has no memory yet.
   */
  public recallFor(
    uid: string,
    scope: string,
    overrides?: { contextTokenLimit?: number; limit?: number }
  ): string {
    this.store.compactIfStale(uid, scope);
    const recall = this.store.recall(uid, scope, overrides?.limit);
    if (!recall) return '';
    let formatted = formatMemoryForPrompt(recall);
    const capTokens = overrides?.contextTokenLimit ?? 4096;
    const capChars = capTokens * 4;
    if (formatted.length > capChars) {
      formatted = formatted.slice(0, Math.max(0, capChars - 1)) + '…';
    }
    return formatted;
  }

  /**
   * Remember a completed exchange. By DEFAULT this is fully deterministic and
   * zero-LLM: a cheap sentence filter extracts the memorable facts and flushes
   * immediately — recall/observe add ~0 latency to the reply path.
   *
   * When ECHO_LLM_DISTILL=1 the exchange is instead distilled with one cheap
   * provider call (Mistral-first), buffered on the store's 3-turn refresh
   * cadence; only if that provider path degrades do we fall back to the
   * deterministic extract. Regardless of wiring, the canned payload never
   * reaches the user.
   */
  public async observe(input: EchoObserveInput): Promise<EchoObserveOutcome> {
    const before = this.store.stats();
    let via: EchoObserveOutcome['via'] = 'none';
    let distilled: string | null = null;

    if (ECHO_LLM_DISTILL) {
      distilled = await this.distill(input);
      if (distilled) {
        via = 'provider';
        // The provider distillation is latency-sensitive, so it rides the
        // every-N-turns refresh cadence to stay amortized.
        this.store.observe({
          uid: input.uid,
          scope: input.scope,
          content: distilled,
          importance: input.importance ?? importanceHint(input.prompt),
          turnTs: Date.now(),
        });
      }
    }

    if (!distilled) {
      // Default (LLM-free) path, plus the graceful keyless fallback when the
      // provider path degrades. Deterministic extraction costs nothing, so it
      // flushes immediately — a 1–2 turn conversation already surfaces memory.
      const content = deterministicMemory(input.prompt, input.response);
      if (content) {
        this.store.observe({
          uid: input.uid,
          scope: input.scope,
          content,
          importance: input.importance ?? importanceHint(input.prompt),
          force: true,
          turnTs: Date.now(),
        });
        via = via === 'provider' ? 'provider' : 'deterministic-fallback';
      }
    }

    const after = this.store.stats();
    const remembered = after.facts > before.facts || after.buffer > before.buffer;
    return {
      remembered,
      via,
      summary: distilled ?? undefined,
      metrics: { buffer: after.buffer, facts: after.facts },
    };
  }

  /** One bounded distillation call; distilled memory text, or null when it degrades. */
  private async distill(input: EchoObserveInput): Promise<string | null> {
    const pool = this.providerPool;
    try {
      const { result, degraded } = await pool.executeWithFailover(
        {
          preferredProviderId: MEMORY_PREFERRED_PROVIDER,
          requiredCapability: 'retrieval',
          minimumCapabilityScore: 55,
          maxTokens: 512,
          failoverPolicy: {
            maxCandidates: 2,
            attemptTimeoutCapMs: 2500,
            cooldownWaitCapMs: 0,
            deadlineMs: Date.now() + 6000,
          },
        },
        {
          systemInstruction: ECHO_SYSTEM_PROMPT,
          prompt: distillPrompt(input.prompt, input.response),
          temperature: 0.1,
          maxTokens: 512,
          requestApiKeys: input.config.apiKeys,
        },
        1
      );
      if (degraded) return null;
      const parsed = parseMemoryJson(result.rawText);
      if (!parsed) return null;
      const facts = (parsed.memory || [])
        .map((m: any) => (typeof m?.fact === 'string' ? m.fact : ''))
        .filter((f: string) => f.length > 0)
        .slice(0, 12);
      return facts.join(' | ') || (typeof parsed.summary === 'string' && parsed.summary ? parsed.summary : null);
    } catch {
      return null;
    }
  }
}

/** Top-level convenience: derive the store the Echo agent shared by routes. */
export function createEchoAgent(): { agent: EchoAgent; store: EchoStore } {
  const store = new EchoStore();
  return { agent: new EchoAgent(store), store };
}