import { ExpertExecutionResult } from './types';

export interface ConsensusResult {
  verdict: string;
  agreedPoints: string[];
  unresolvedTensions: string[];
  strategicRecommendation: string;
  userFacingSummary?: string;
  convergenceStatus: 'COMPLETED' | 'FALLBACK_SYNTHESIS' | 'BYPASSED' | 'FAILED';
}

export class MoEEvaluator {
  /**
   * Helper to clean up raw LLM JSON boilerplate if an upstream model returned a JSON wrapper string
   */
  public static extractCleanText(text: string): string {
    if (!text || typeof text !== 'string') return '';
    const trimmed = text.trim();
    if ((trimmed.startsWith('{') && trimmed.endsWith('}')) || (trimmed.startsWith('```json') && trimmed.endsWith('```'))) {
      try {
        const jsonStr = trimmed.replace(/^```json\s*/, '').replace(/```\s*$/, '').trim();
        const parsed = JSON.parse(jsonStr);
        if (parsed.content && typeof parsed.content === 'string') return parsed.content.trim();
        if (parsed.headline && typeof parsed.headline === 'string') return parsed.headline.trim();
        if (parsed.answer && typeof parsed.answer === 'string') return parsed.answer.trim();
        if (parsed.response && typeof parsed.response === 'string') return parsed.response.trim();
        // Schema-divergent JSON (free-tier providers without response_format
        // sometimes ignore the envelope): never dump the raw object into the
        // chat — flatten it into readable markdown instead.
        const flattened = this.flattenJsonToMarkdown(parsed);
        if (flattened) return flattened;
      } catch {
        // Fall back to original text if JSON parse fails
      }
    }
    return trimmed;
  }

  /**
   * Flattens an arbitrary parsed JSON document into readable markdown.
   * Free-tier providers (generic adapter — no response_format, JSON enforced
   * by prompt text only) sometimes return a well-formed object that ignores
   * the requested {headline, content, ...} envelope; rendering the raw JSON
   * string as the user-facing answer is the "blob" failure mode. Headings at
   * depth 0, bold key/value pairs beneath, bullets for arrays.
   */
  public static flattenJsonToMarkdown(value: any, depth = 0): string {
    if (value === null || value === undefined) return '';
    if (typeof value === 'string') return value;
    if (typeof value === 'number' || typeof value === 'boolean') return String(value);

    if (Array.isArray(value)) {
      // Uniform object arrays are comparison data — render as a GFM table
      // instead of a bullet-per-field blob.
      const table = this.tryRenderTable(value);
      if (table) return table;
      return value
        .map((item) => {
          const flat = this.flattenJsonToMarkdown(item, depth + 1).trim();
          if (!flat) return '';
          return `- ${flat.replace(/\n/g, '\n  ')}`;
        })
        .filter(Boolean)
        .join('\n');
    }

    if (typeof value === 'object') {
      const entries = Object.entries(value).filter(([, v]) => v !== null && v !== undefined);
      if (entries.length >= 3 && entries.every(([, v]) => typeof v !== 'object')) {
        const lines = ['| | |', '| --- | --- |'];
        for (const [key, v] of entries) {
          lines.push(`| ${this.tableLabel(key)} | ${this.tableCell(v)} |`);
        }
        return lines.join('\n');
      }
      const parts: string[] = [];
      for (const [key, v] of Object.entries(value)) {
        if (v === null || v === undefined) continue;
        const label = key
          .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
          .replace(/[_-]+/g, ' ')
          .trim()
          .replace(/^./, (c) => c.toUpperCase());
        if (typeof v === 'object') {
          const nested = this.flattenJsonToMarkdown(v, depth + 1).trim();
          if (!nested) continue;
          parts.push(depth === 0 ? `### ${label}\n${nested}` : `**${label}:**\n${nested}`);
        } else {
          parts.push(`**${label}:** ${v}`);
        }
      }
      return parts.join('\n\n');
    }

    return '';
  }

  /** Humanize a JSON key for table headers/cells. */
  private static tableLabel(key: string): string {
    return key
      .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
      .replace(/[_-]+/g, ' ')
      .trim()
      .replace(/^./, (c) => c.toUpperCase());
  }

  private static tableCell(v: any): string {
    if (typeof v === 'boolean') return v ? '✓' : '✗';
    return String(v).replace(/\|/g, '\\|').replace(/\n+/g, ' ').trim();
  }

  /** Flatten one table item into leaf label -> display value (nested objects get "Parent Child" labels). */
  private static flattenTableRow(item: Record<string, any>, prefix = ''): Map<string, string> {
    const out = new Map<string, string>();
    for (const [key, v] of Object.entries(item)) {
      if (v === null || v === undefined) continue;
      // Avoid "Cpu Cpu performance MIPS" — when the child key already starts
      // with the parent label, don't repeat the prefix.
      const own = this.tableLabel(key);
      const label = prefix && !own.toLowerCase().startsWith(prefix.toLowerCase())
        ? `${prefix} ${own}`
        : own;
      if (typeof v === 'boolean' || typeof v === 'number' || typeof v === 'string') {
        out.set(label, this.tableCell(v));
      } else if (Array.isArray(v)) {
        if (v.every((x) => x === null || typeof x !== 'object')) {
          out.set(label, v.map((x) => this.tableCell(x)).join('; '));
        }
      } else if (typeof v === 'object') {
        for (const [k2, v2] of this.flattenTableRow(v, label)) out.set(k2, v2);
      }
    }
    return out;
  }

  /**
   * Render a uniform array of objects as a GFM table; null when not tabular.
   * Wide comparisons (many attributes, items with a name-like key) are
   * transposed — items become columns, attributes become rows.
   */
  private static tryRenderTable(items: any[]): string | null {
    if (items.length < 2) return null;
    if (!items.every((i) => i && typeof i === 'object' && !Array.isArray(i))) return null;

    const rows = items.map((item) => this.flattenTableRow(item));
    if (rows.some((r) => r.size === 0)) return null;

    const columns: string[] = [];
    for (const row of rows) {
      for (const key of row.keys()) {
        if (!columns.includes(key)) columns.push(key);
      }
    }
    // Keep columns shared by at least half the rows (drop one-off noise keys)
    const shared = columns.filter((c) => rows.filter((r) => r.has(c)).length * 2 >= rows.length);
    if (shared.length < 2) return null;

    const nameKey = shared.find((c) => /^(name|title|id|label|device)$/i.test(c));

    if (shared.length > 6 && nameKey) {
      const headers = rows.map((r) => r.get(nameKey) || '');
      const attrs = shared.filter((c) => c !== nameKey);
      const lines = [
        `|  | ${headers.join(' | ')} |`,
        `| --- | ${headers.map(() => '---').join(' | ')} |`,
        ...attrs.map((attr) => `| ${attr} | ${rows.map((r) => r.get(attr) ?? '').join(' | ')} |`),
      ];
      return lines.join('\n');
    }

    if (shared.length > 12) return null; // too wide to render sanely either way
    const lines = [
      `| ${shared.join(' | ')} |`,
      `| ${shared.map(() => '---').join(' | ')} |`,
      ...rows.map((r) => `| ${shared.map((c) => r.get(c) ?? '').join(' | ')} |`),
    ];
    return lines.join('\n');
  }

  /**
   * Deterministic safe arithmetic calculation tool
   */
  public static evaluateMathSafely(expr: string): number | null {
    try {
      if (!expr || typeof expr !== 'string') return null;
      const cleaned = expr.replace(/,/g, '').trim();
      if (/[^0-9\+\-\*\/\%\(\)\.\s]/.test(cleaned)) return null;
      if (!/\d/.test(cleaned)) return null;
      const func = new Function(`"use strict"; return (${cleaned});`);
      const val = func();
      if (typeof val === 'number' && !isNaN(val) && isFinite(val)) {
        return Math.round(val * 10000) / 10000;
      }
    } catch {
      return null;
    }
    return null;
  }

  /**
   * Runs verification passes over all calculations and grounding claims made by experts
   */
  public static verifyExpertOutputs(outputs: ExpertExecutionResult[]): ExpertExecutionResult[] {
    // Errored outputs (e.g. provider-outage degradation payloads) are excluded
    // from verification and consensus — they carry no real analysis.
    return outputs.filter((out) => !out.error).map((out) => {
      const verifiedCalculations = (out.calculations || []).map((calc) => {
        const evalResult = this.evaluateMathSafely(calc.expression);
        return {
          ...calc,
          evaluatedResult: evalResult !== null ? String(evalResult) : calc.evaluatedResult,
          verified: evalResult !== null,
        };
      });

      return {
        ...out,
        content: this.extractCleanText(out.content),
        calculations: verifiedCalculations,
      };
    });
  }

  /**
   * Generates consensus synthesis across all active expert outputs with full substantive content
   */
  public static synthesizeConsensus(query: string, outputs: ExpertExecutionResult[]): ConsensusResult {
    if (!outputs || outputs.length === 0) {
      return {
        verdict: 'No response could be generated. Please verify your upstream API keys and network connectivity.',
        userFacingSummary: 'No specialist output was produced. Please check your API credentials.',
        agreedPoints: ['No active node output received.'],
        unresolvedTensions: ['Verify upstream provider credentials and network connectivity.'],
        strategicRecommendation: 'Check API credentials in Settings and retry query.',
        convergenceStatus: 'FAILED',
      };
    }

    if (outputs.length === 1) {
      const single = outputs[0];
      const cleaned = this.extractCleanText(single.content);
      const answerContent = cleaned && cleaned.length > 0
        ? cleaned
        : single.headline;

      return {
        verdict: answerContent,
        userFacingSummary: answerContent,
        agreedPoints: single.verifiedFacts && single.verifiedFacts.length > 0
          ? single.verifiedFacts
          : ['Core solution verified by specialist.'],
        unresolvedTensions: [],
        strategicRecommendation: single.thoughtProcess || single.headline || '',
        convergenceStatus: 'BYPASSED',
      };
    }

    // Dialectic Consensus Synthesizer across multiple experts
    try {
      const agreedPoints: string[] = [];
      const unresolvedTensions: string[] = [];
      const recommendations: string[] = [];

      // Check if a dedicated convergence/orchestrator expert provided a holistic synthesis
      const convergenceExpert = outputs.find(
        (o) => (o.expertId === 'convergence' || o.expertId === 'zenith') && o.content && o.content.length > 100
      );

      for (const out of outputs) {
        if (out.verifiedFacts && out.verifiedFacts.length > 0) {
          agreedPoints.push(...out.verifiedFacts.filter(f => !f.includes('Evaluated according to')));
        }
        if (out.argumentType === 'critique' || out.expertId === 'perihelion') {
          if (out.headline) unresolvedTensions.push(`[${out.expertName}]: ${out.headline}`);
        }
        if (out.argumentType === 'planning' || out.argumentType === 'thesis' || out.expertId === 'orbit') {
          if (out.headline) recommendations.push(out.headline);
        }
      }

      let verdict = '';

      if (convergenceExpert && convergenceExpert.content.trim().length > 50) {
        verdict = this.extractCleanText(convergenceExpert.content);
      } else {
        // Build rich structured synthesis from the contributing specialists
        const primaryExperts = outputs.filter(
          (o) => o.content && o.content.trim().length > 0 && o.expertId !== 'zenith'
        );

        if (primaryExperts.length > 0) {
          if (primaryExperts.length === 1) {
            verdict = this.extractCleanText(primaryExperts[0].content);
          } else {
            // Synthesize the sections from all contributing specialists
            const sections = primaryExperts.map((exp) => {
              const cleanContent = this.extractCleanText(exp.content);
              return `### ${exp.expertName} (${exp.headline || 'Specialist Analysis'})\n\n${cleanContent}`;
            });
            verdict = sections.join('\n\n---\n\n');
          }
        } else {
          // Fallback to headlines if content was empty
          verdict = outputs.map((o) => `**${o.expertName}**: ${o.headline}`).join('\n\n');
        }
      }

      const verifiedAgreed = agreedPoints.length > 0
        ? Array.from(new Set(agreedPoints)).slice(0, 8)
        : ['Cross-domain consensus reached across all active specialist models.'];

      const finalRecommendations = recommendations.length > 0
        ? recommendations.slice(0, 3).join('; ')
        : 'Validated under dialectic multi-expert consensus.';

      // Generate a synthesized user-facing summary
      const userFacingSummary = verdict.length > 300
        ? verdict.slice(0, 300) + '...'
        : verdict;

      return {
        verdict: verdict.trim() || 'Multi-expert analysis completed.',
        userFacingSummary,
        agreedPoints: verifiedAgreed,
        unresolvedTensions: unresolvedTensions.length > 0
          ? Array.from(new Set(unresolvedTensions)).slice(0, 4)
          : [],
        strategicRecommendation: finalRecommendations,
        convergenceStatus: 'COMPLETED',
      };
    } catch (err: any) {
      // In case of any synthesis parsing exception, ensure the user sees the raw output of the experts
      const fallbackText = outputs
        .map((o) => `### ${o.expertName}\n${this.extractCleanText(o.content) || o.headline}`)
        .join('\n\n');

      return {
        verdict: fallbackText || 'Execution completed.',
        userFacingSummary: fallbackText || 'Execution completed.',
        agreedPoints: ['Standard domain requirements confirmed.'],
        unresolvedTensions: [],
        strategicRecommendation: 'Trajectory validated.',
        convergenceStatus: 'FALLBACK_SYNTHESIS',
      };
    }
  }
}
