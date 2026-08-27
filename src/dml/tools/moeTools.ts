import { DmlTool } from '../types';
import { runMoePipeline } from '../../moe/runPipeline';
import { ZenithPlanner } from '../../moe/zenithPlanner';
import { MoETelemetry } from '../../moe/telemetry';
import {
  recallChatMemory,
  observeChatMemory,
  mergeMemoryIntoContext,
} from '../../api/echoRoutes';

export const moeGenerateTool: DmlTool = {
  name: 'moe_generate',
  description:
    'Run a prompt through the full MoE Constellation Engine (gating, tiered routing, expert DAG, consensus). Use for analysis, writing, reasoning, and code generation content.',
  category: 'moe',
  requiresGate: false,
  isDestructive: false,
  timeoutMs: 120_000,
  argsSchema: {
    type: 'object',
    properties: {
      prompt: { type: 'string' },
      context: { type: 'string' },
      explicitSwarm: { type: 'boolean' },
    },
    required: ['prompt'],
  },
  async execute(args, ctx) {
    // Echo (memory agent): recall remembered context for this DML session
    // scope, clamped to the context token budget.
    const scope = `dml:${ctx.session.id}`;
    const memoryBlock = recallChatMemory(ctx.session.uid, scope);
    const effContext = mergeMemoryIntoContext(typeof args.context === 'string' ? args.context : '', memoryBlock);

    const result = await runMoePipeline({
      query: String(args.prompt),
      context: effContext,
      explicitSwarm: args.explicitSwarm === true,
      config: ctx.moeConfig,
      uid: ctx.session.uid,
    });

    // Echo (memory agent): persist the exchange for the session scope,
    // fire-and-forget so it never blocks the tool result.
    const observe = observeChatMemory({
      uid: ctx.session.uid,
      sessionId: scope,
      prompt: String(args.prompt),
      response: result.response,
      config: ctx.moeConfig,
    });
    if (observe) void observe.catch((err) => console.error('[ECHO] DML observe failed:', err?.message || err));

    return {
      response: result.response,
      routingTier: result.routing?.routingTier,
      executionId: result.executionId,
      tokensUsed: result.telemetry?.totalTokens ?? 0,
      providersUsed: result.telemetry?.providersEngaged ?? [],
      artifactsProduced: result.artifacts?.length ?? 0,
    };
  },
};

export const moePlanTool: DmlTool = {
  name: 'moe_plan',
  description:
    'Ask the Zenith planner to decompose an objective into an expert execution scratchpad. Use when a step needs structured multi-expert planning detail.',
  category: 'moe',
  requiresGate: false,
  isDestructive: false,
  timeoutMs: 60_000,
  argsSchema: {
    type: 'object',
    properties: {
      objective: { type: 'string' },
      context: { type: 'string' },
    },
    required: ['objective'],
  },
  async execute(args, ctx) {
    const scratchpad = await ZenithPlanner.generatePlan({
      objective: String(args.objective),
      context: typeof args.context === 'string' ? args.context : '',
      attachments: [],
      config: ctx.moeConfig,
    });
    return {
      nodeCount: scratchpad.executionNodes.length,
      selectedExperts: scratchpad.selectedExperts,
      nodes: scratchpad.executionNodes.map((n) => ({
        id: n.id,
        expertId: n.expertId,
        task: n.task,
        status: n.status,
      })),
      scratchpad,
    };
  },
};

export const telemetryReadTool: DmlTool = {
  name: 'telemetry_read',
  description: 'Read lifetime MoE engine counters (requests, tokens, provider usage)',
  category: 'moe',
  requiresGate: false,
  isDestructive: false,
  timeoutMs: 5_000,
  argsSchema: { type: 'object', properties: {}, required: [] },
  async execute() {
    return MoETelemetry.getStats();
  },
};
