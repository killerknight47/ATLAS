import { DmlTool } from '../types';

export const reportStatusTool: DmlTool = {
  name: 'report_status',
  description: 'Report a progress message that the frontend surfaces on the next session poll',
  category: 'communication',
  requiresGate: false,
  isDestructive: false,
  timeoutMs: 5_000,
  argsSchema: {
    type: 'object',
    properties: {
      message: { type: 'string' },
      type: { type: 'string' },
    },
    required: ['message'],
  },
  async execute(args, ctx) {
    const type = (['info', 'warn', 'error', 'success'] as const).includes(args.type as any)
      ? (args.type as 'info' | 'warn' | 'error' | 'success')
      : 'info';
    await ctx.report(String(args.message), type);
    return { delivered: true };
  },
};

export const requestHumanInputTool: DmlTool = {
  name: 'request_human_input',
  description:
    'Pause the session and ask the user a question. The question is surfaced via the session human gate; execution resumes on approval.',
  category: 'communication',
  requiresGate: true, // inherent
  isDestructive: false,
  timeoutMs: 5_000,
  argsSchema: {
    type: 'object',
    properties: { question: { type: 'string' } },
    required: ['question'],
  },
  async execute(args) {
    // The pause itself is handled by the executor's gate machinery; approval of
    // the gate constitutes the human's answer for this minimal implementation.
    return { question: String(args.question), acknowledged: true };
  },
};

export const sendPromptTool: DmlTool = {
  name: 'send_prompt',
  description: 'Emit a message to the user-visible progress feed',
  category: 'communication',
  requiresGate: false,
  isDestructive: false,
  timeoutMs: 5_000,
  argsSchema: {
    type: 'object',
    properties: { message: { type: 'string' } },
    required: ['message'],
  },
  async execute(args, ctx) {
    await ctx.report(String(args.message), 'info');
    return { delivered: true };
  },
};
