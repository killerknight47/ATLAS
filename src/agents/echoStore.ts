/**
 * Echo store — the memory agent's persistent, in-memory memory bank.
 *
 * Mirrors the deployment's existing persistence model: DML sessions, model
 * configs and scheduled jobs are all in-memory (the firebase-admin instance
 * only verifies ID tokens; server-side Firestore writes need service-account
 * credentials). The store's shape IS the persistence contract, so a Firestore
 * adapter can replace the Map store without touching any consumer.
 *
 * Keys are `<uid>:<scope>` so cross-user isolation holds (uid-scoped ownership
 * checks, foreign ids → empty). `scope` is the parent chat session id for chat
 * workflow memory, or `automation-<jobId>` for DML scheduled job memory.
 */
import {
  MEMORY_REFRESH_EVERY_N_TURNS,
  MEMORY_SESSION_TIMEOUT_MS,
  MEMORY_SUMMARY_TOKEN_BUDGET,
} from './memory';

export interface MemoryFact {
  topic: string;
  fact: string;
  /** 0 = low / 1 = normal / 2 = high importance */
  importance: 0 | 1 | 2;
  turns: number;
  lastSeen: number; // epoch ms
}

export interface MemoryEntry {
  facts: MemoryFact[];
  summary: string;
  updatedAt: number;
  /** Observations awaiting the next refresh flush. */
  buffer: BufferItem[];
  /** Total turns observed (drives the every-N-turns refresh cadence). */
  turnCount: number;
  /** Turns since the last refresh flush. */
  turnsSinceFlush: number;
  lastFlushedAt: number;
}

export interface BufferItem {
  ts: number;
  content: string; // clamped to summary budget before buffering
  importance: 0 | 1 | 2;
}

export interface MemoryRecall {
  facts: MemoryFact[];
  summary: string;
  updatedAt: number;
}

export interface EchoObserveParams {
  uid: string;
  scope: string;
  content: string;
  importance?: 0 | 1 | 2;
  /** Force a flush now (rarely needed — the 3-turn cadence owns it). */
  force?: boolean;
  /** Timestamp of the turn. */
  turnTs?: number;
}

const MAX_FACTS_KEPT = 60;

function fallbackSummary(facts: MemoryFact[]): string {
  const tops = [...facts]
    .sort((a, b) => b.importance - a.importance || b.lastSeen - a.lastSeen)
    .slice(0, 6)
    .map((f) => f.fact);
  return clampToSummaryBudget(tops.join(' | '));
}

function clampToSummaryBudget(text: string): string {
  const cap = MEMORY_SUMMARY_TOKEN_BUDGET * 4;
  let out = (text || '').trim();
  if (out.length > cap) {
    out = out.slice(0, Math.max(0, cap - 1)) + '…';
  }
  return out;
}

/** The memory agent's single persistent store. */
export class EchoStore {
  private memories = new Map<string, MemoryEntry>();

  private key(uid: string, scope: string): string {
    return `${uid}:${scope}`;
  }

  /**
   * Retrieve ranked memory for a scope. High-importance, recent facts surface
   * first so provider context stays tight (2k–4k token budget upstream).
   */
  public recall(uid: string, scope: string, limit = 20): MemoryRecall | null {
    const entry = this.memories.get(this.key(uid, scope));
    if (!entry) return null;
    const ranked = [...entry.facts]
      .sort((a, b) => b.importance - a.importance || b.lastSeen - a.lastSeen)
      .slice(0, limit);
    return { facts: ranked, summary: entry.summary, updatedAt: entry.updatedAt };
  }

  /**
   * Buffer an observation. Refresh is amortized: new observations accumulate
   * in a small buffer and are only persisted (flushed) every
   * MEMORY_REFRESH_EVERY_N_TURNS (3) turns — freshness vs. latency. Keeps the
   * cost of remembering off the hot reply path.
   */
  public observe(params: EchoObserveParams): void {
    const key = this.key(params.uid, params.scope);
    const now = params.turnTs ?? Date.now();
    let entry = this.memories.get(key);
    if (!entry) {
      entry = {
        facts: [],
        summary: '',
        updatedAt: now,
        buffer: [],
        turnCount: 0,
        turnsSinceFlush: 0,
        lastFlushedAt: now,
      };
      this.memories.set(key, entry);
    }

    const content = clampToSummaryBudget(params.content);
    if (!content) return;

    entry.turnCount += 1;
    entry.turnsSinceFlush += 1;
    entry.updatedAt = now;
    entry.buffer.push({
      ts: now,
      content,
      importance: params.importance ?? 1,
    });
    entry.buffer = entry.buffer.slice(-8);

    // Every-N-turns refresh (default 3). A caller forcing a flush also flushes.
    const due = entry.turnsSinceFlush >= MEMORY_REFRESH_EVERY_N_TURNS;
    const bufferFull = entry.buffer.length >= 8;
    if (due || params.force === true || bufferFull) {
      this.flushInternal(entry, now);
    }
  }

  /** Persist any buffered observations into facts (explicit refresh). */
  public flush(uid: string, scope: string, now = Date.now()): void {
    const key = this.key(uid, scope);
    const entry = this.memories.get(key);
    if (entry) this.flushInternal(entry, now);
  }

  /** Merge buffered observations into facts; dedupe; enforce summary budget. */
  private flushInternal(entry: MemoryEntry, now: number): void {
    for (const item of entry.buffer) {
      const dup = entry.facts.find(
        (f) => f.fact === item.content && f.importance === item.importance
      );
      if (dup) {
        dup.lastSeen = now;
        dup.turns += 1;
      } else {
        entry.facts.push({
          topic: '',
          fact: item.content,
          importance: item.importance,
          turns: 1,
          lastSeen: now,
        });
      }
    }
    entry.buffer = [];
    entry.lastFlushedAt = now;
    entry.turnsSinceFlush = 0;
    entry.updatedAt = now;
    if (!entry.summary) {
      entry.summary = fallbackSummary(entry.facts);
    }
    if (entry.facts.length > MAX_FACTS_KEPT) {
      entry.facts = entry.facts
        .sort((a, b) => b.importance - a.importance || b.lastSeen - a.lastSeen)
        .slice(0, MAX_FACTS_KEPT);
    }
  }

  /**
   * Abandoned-session guard: once a scope idles past the 1-hour session
   * timeout, drop verbose facts (keep only high-importance traces + summary)
   * so memory cannot bloat from ghost sessions. Returns true when compacted.
   */
  public compactIfStale(uid: string, scope: string, now = Date.now()): boolean {
    const key = this.key(uid, scope);
    const entry = this.memories.get(key);
    if (!entry) return false;
    const idleMs = now - Math.max(entry.lastFlushedAt, entry.updatedAt);
    if (idleMs <= MEMORY_SESSION_TIMEOUT_MS) return false;
    entry.facts = entry.facts.filter((f) => f.importance === 2).slice(0, 8);
    entry.buffer = [];
    entry.turnCount = 0;
    entry.turnsSinceFlush = 0;
    entry.updatedAt = now;
    return true;
  }

  /** Drop an entire scope's memory (e.g., when the chat / job is deleted). */
  public forget(uid: string, scope: string): void {
    this.memories.delete(this.key(uid, scope));
  }

  /** Lifetime diagnostics (used by the telemetry tool). */
  public stats(): { scopes: number; facts: number; buffer: number } {
    let facts = 0;
    let buffer = 0;
    for (const e of this.memories.values()) {
      facts += e.facts.length;
      buffer += e.buffer.length;
    }
    return { scopes: this.memories.size, facts, buffer };
  }
}