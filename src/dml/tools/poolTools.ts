import { DmlTool } from '../types';
import { ProviderPool } from '../../moe/providers/pool';

/**
 * Read-only snapshot of the provider pool: ranked health, cooldowns,
 * concurrency, latency EMA. Planners can use it to schedule heavy steps
 * around saturated providers instead of walking into a 429.
 */
export const poolStatusTool: DmlTool = {
  name: 'pool_status',
  description:
    'Read the provider pool status: ranked providers, health state, rate-limit cooldowns (ms remaining), concurrency usage, and latency EMA. Use to pick capacity before scheduling heavy steps or to diagnose provider failures.',
  category: 'moe',
  requiresGate: false,
  isDestructive: false,
  timeoutMs: 10_000,
  argsSchema: { type: 'object', properties: {} },
  async execute(_args, ctx) {
    const pool = ctx.providerPool ?? ProviderPool.getInstance();
    const status = pool.getProviderStatus();
    return {
      providers: status.map((s) => ({
        id: s.providerId,
        health: s.healthState,
        hasKey: s.hasKey,
        latencyEmaMs: Math.round(s.latencyEmaMs),
        cooldownMs: pool.getCooldownRemainingMs(s.providerId),
        concurrency: s.concurrency,
        defaultModel: s.defaultModel,
      })),
    };
  },
};
