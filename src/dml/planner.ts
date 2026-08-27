import { DmlGoal, DmlPlan, DmlPlanner, DmlSession, DmlStep } from './types';
import { ToolRegistry } from './registry';
import { ProviderPool } from '../moe/providers/pool';
import { ModelProviderConfig } from '../moe/types';

/**
 * DML Planner. Tries an LLM-assisted decomposition through the ProviderPool
 * (plain-text JSON prompt listing the registered tools). Falls back to a
 * deterministic single-step plan (one moe_generate of the goal) whenever the
 * LLM output is unavailable, degraded, or fails validation.
 */
export class Planner implements DmlPlanner {
  constructor(
    private registry: ToolRegistry,
    private getMoeConfig: (uid: string, goal: DmlGoal) => ModelProviderConfig
  ) {}

  async plan(goal: DmlGoal, context?: string): Promise<DmlPlan> {
    const llmPlan = await this.tryLlmPlan(goal, context);
    if (llmPlan) return llmPlan;
    return this.fallbackPlan(goal);
  }

  async replan(session: DmlSession, feedback: string): Promise<DmlPlan> {
    const llmPlan = await this.tryLlmPlan(session.goal, `Previous plan failed. Feedback: ${feedback}`);
    if (llmPlan) return llmPlan;
    return this.fallbackPlan(session.goal);
  }

  private async tryLlmPlan(goal: DmlGoal, context?: string): Promise<DmlPlan | null> {
    const pool = ProviderPool.getInstance();
    const config = this.getMoeConfig(goal.uid, goal);

    const toolCatalog = this.registry
      .list()
      .map((t) => `- ${t.name} (${t.category}): ${t.description} | argsSchema: ${JSON.stringify(t.argsSchema)}`)
      .join('\n');

    const prompt = `You are the ATLAS DML planner. Decompose the user's goal into an ordered list of executable steps using ONLY the tools listed below.

TOOLS:
${toolCatalog}

RULES:
- Output ONLY a JSON object of the shape {"reasoning": string, "steps": [{"tool": string, "args": object, "reason": string}]}.
- Use at most ${goal.config.maxSteps} steps.
- Every step's args must satisfy that tool's argsSchema.
- Prefer moe_generate for analysis/writing/coding content; use file tools for workspace reads/writes.
- Do not invent tools.

GOAL:
"${goal.text}"
${goal.context ? `\nADDITIONAL CONTEXT:\n${goal.context}` : ''}
${context ? `\n${context}` : ''}`;

    try {
      const { result, degraded } = await pool.executeWithFailover(
        {
          requiredCapability: 'planning',
          minimumCapabilityScore: 60,
          // DML planning is not user-interactive; allow a deeper cascade so a
          // transient 429 on the top providers does not collapse planning
          // onto the single-step fallback, but keep it bounded.
          failoverPolicy: { maxCandidates: 4, deadlineMs: Date.now() + 20000 },
        },
        {
          systemInstruction: 'You are a deterministic planner. Output valid JSON only, no prose.',
          prompt,
          temperature: 0.2,
          maxTokens: 2048,
          plainText: true,
          requestApiKeys: config.apiKeys,
        },
        1
      );
      if (degraded) return null;

      const parsed = parsePlanJson(result.rawText);
      if (!parsed) return null;

      const steps = this.toValidSteps(parsed.steps, goal);
      if (steps.length === 0) return null;

      return {
        goalId: goal.id,
        steps,
        reasoning: typeof parsed.reasoning === 'string' ? parsed.reasoning : 'LLM-assisted decomposition',
        estimatedTokens: steps.length * 1500,
        createdAt: Date.now(),
      };
    } catch {
      return null;
    }
  }

  /** Drop unknown tools and steps whose args fail schema validation; cap at maxSteps. */
  private toValidSteps(rawSteps: unknown, goal: DmlGoal): DmlStep[] {
    if (!Array.isArray(rawSteps)) return [];
    const steps: DmlStep[] = [];
    for (const raw of rawSteps) {
      if (steps.length >= goal.config.maxSteps) break;
      if (typeof raw !== 'object' || raw === null) continue;
      const candidate = raw as Record<string, unknown>;
      const tool = typeof candidate.tool === 'string' ? candidate.tool : '';
      if (!this.registry.has(tool)) continue;
      const args = (typeof candidate.args === 'object' && candidate.args !== null ? candidate.args : {}) as Record<string, unknown>;
      if (!this.registry.validateArgs(tool as any, args).valid) continue;
      const registered = this.registry.get(tool as any);
      steps.push({
        id: steps.length + 1,
        tool: tool as DmlStep['tool'],
        args,
        reason: typeof candidate.reason === 'string' ? candidate.reason : '',
        requiresGate: !goal.config.autoApprove && (goal.config.humanGates.includes(tool as any) || registered.requiresGate),
      });
    }
    return steps;
  }

  /** Deterministic fallback: one moe_generate step carrying the goal. */
  private fallbackPlan(goal: DmlGoal): DmlPlan {
    return {
      goalId: goal.id,
      steps: [
        {
          id: 1,
          tool: 'moe_generate',
          args: { prompt: goal.text, context: goal.context ?? '' },
          reason: 'Direct MoE execution of the goal (deterministic planner fallback).',
          requiresGate: false,
        },
      ],
      reasoning: 'LLM planning unavailable or invalid; fell back to single-step MoE execution.',
      estimatedTokens: 2000,
      createdAt: Date.now(),
    };
  }
}

function parsePlanJson(rawText: string): { reasoning?: unknown; steps?: unknown } | null {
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
