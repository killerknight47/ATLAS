import { DmlTool } from '../types';

/**
 * echo_memory — exposes the Echo memory agent (see src/agents/) to DML
 * planners. Lets an automation actively recall what it has learned (across
 * runs of the same scheduled job) and commit a new observation. Everything
 * routes through the session's `memory` access so uid + scope isolation is
 * enforced by the engine, not by the tool.
 */
export const echoMemoryTool: DmlTool = {
  name: 'echo_memory',
  description:
    'Recall or commit Echo persistent memory for this automation. Remember durable facts, decisions, preferences, and next actions; recall them on later turns.',
  category: 'moe',
  requiresGate: false,
  isDestructive: false,
  timeoutMs: 15_000,
  argsSchema: {
    type: 'object',
    properties: {
      action: { type: 'string', enum: ['recall', 'observe'] },
      prompt: { type: 'string', description: 'For observe: the exchange/observation to remember.' },
      response: { type: 'string', description: 'For observe: the result/answer that pairs with prompt.' },
      scope: { type: 'string', description: 'Optional explicit memory scope. Defaults to the automation session.' },
    },
    required: ['action'],
  },
  async execute(args, ctx) {
    const memory = ctx.memory;
    if (!memory) {
      throw new Error('Echo memory is not available in this session.');
    }
    const action = String(args.action);
    const scope = typeof args.scope === 'string' && args.scope ? String(args.scope) : undefined;

    if (action === 'recall') {
      const block = memory.recall(scope);
      return { action, block, memory: block };
    }

    if (action === 'observe') {
      const prompt = String(args.prompt ?? '');
      const response = String(args.response ?? '');
      if (!prompt && !response) {
        throw new Error('observe requires a prompt and/or response to remember.');
      }
      await memory.observe({ prompt, response, scope });
      return { action, remembered: true };
    }

    throw new Error(`Unknown echo_memory action: ${action}`);
  },
};