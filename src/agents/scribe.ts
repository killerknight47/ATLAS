/**
 * Scribe — memory agent: session transcript curator.
 *
 * Classified in the memory-agent roster (src/agents/memory.ts) alongside Echo
 * and Chronicler. Scribe's ROLE is to fold the raw turn log of a chat session
 * or DML run into a durable *narrative* record: the decisions made, their
 * rationale, and the current state of the work. Echo stores atomic facts;
 * Scribe stores the story those facts imply.
 *
 * Like every memory agent it is cost-bound (summary token budget enforced
 * here at write time) and reach extends across both chat workflows and DML
 * automations. It is fully deterministic — no provider call on the hot path.
 */
import { MEMORY_SUMMARY_TOKEN_BUDGET } from './memory';

export interface ScribeTranscriptLine {
  /** Role header, e.g. 'user' | 'assistant' | 'dml'. */
  role: string;
  text: string;
}

export interface ScribeDecision {
  /** Short imperative/conclusion label, e.g. 'Use Mistral for Tier-1'. */
  decision: string;
  /** The reason behind the decision. */
  rationale: string;
  /** Free-form current-state snapshot at the time of writing. */
  state?: string;
}

export interface ScribeRecord {
  narrative: string;
  decisions: ScribeDecision[];
  state?: string;
  updatedAt: number;
}

function clampToSummaryBudget(text: string): string {
  const cap = MEMORY_SUMMARY_TOKEN_BUDGET * 4;
  let out = (text || '').trim();
  if (out.length > cap) {
    out = out.slice(0, Math.max(0, cap - 1)) + '…';
  }
  return out;
}

const DECISION_MARKERS = [
  /\b(decided|decision|agreed|chose|opted|standard is|going with|use|prefer)\b/i,
  /->\s*|=>\s*|≈\s*must\b|\bbecause\b|\bsince\b/i,
];

/** Extract a compact "decision + rationale" pair from a transcript line. */
function extractDecision(line: string): ScribeDecision | null {
  const trimmed = line.trim().replace(/^[-*•]\s*/, '');
  if (!trimmed) return null;
  const matched = DECISION_MARKERS.some((re) => re.test(trimmed));
  if (!matched) return null;
  // Split on the first connective to recover decision + rationale when present.
  const split = trimmed.split(/\s+(?:because|since|so|=>|->)\s+/i);
  const decision = clampToSummaryBudget(split[0]);
  const rationale = clampToSummaryBudget(split.slice(1).join(' '));
  if (!decision) return null;
  return { decision, rationale };
}

/**
 * Fold a transcript into a durable narrative record. Fully deterministic.
 * The narrative is a compressed recounting; decisions are pulled out as
 * structured entries. Both respect the summary token budget.
 */
export function curateTranscript(
  scopeKey: string,
  lines: ScribeTranscriptLine[],
  opts?: { decisions?: ScribeDecision[] }
): ScribeRecord {
  const decisions = [...(opts?.decisions ?? [])];

  const salient = lines
    .map((l) => {
      const d = extractDecision(l.text);
      if (d) {
        decisions.push(d);
        return null;
      }
      return l;
    })
    .filter((l): l is ScribeTranscriptLine => l !== null);

  const body = salient
    .slice(-24)
    .map((l) => {
      const tag = l.role === 'user' ? 'U' : l.role === 'dml' ? 'A(DML)' : 'A';
      return `${tag}: ${clampToSummaryBudget(l.text)}`;
    })
    .join('\n');

  const narrative = clampToSummaryBudget(body || 'No transcript to record.');
  return {
    narrative,
    decisions: decisions.slice(-12),
    updatedAt: Date.now(),
  };
}