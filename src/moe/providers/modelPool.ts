import { CapabilityType, UserTier } from '../types';
import { BYOKProviderConfig, ProviderCostTier } from './types';

/**
 * Model pool + tier mapping.
 *
 * The engine discovers models from the registered providers and each model
 * advertises a base capability strength (0-100 per capability). A model's
 * *effective* strength is then adjusted by the requester's tier:
 *
 *   - Higher tiers unlock the model's full strength (and higher-value models).
 *   - Lower tiers apply an availability discount that steers selection toward
 *     capacity-appropriate (cheaper / more available) models.
 *
 * This keeps ranking honest while respecting per-account access: a free-tier
 * user won't be routed onto an expensive enterprise-strength model, and a
 * pro/enterprise user gets the full pool.
 */

export const USER_TIERS: UserTier[] = ['free', 'pro', 'enterprise'];
export const DEFAULT_USER_TIER: UserTier = 'free';

/** Per-tier multiplier applied to a model's capability strengths. */
export const TIER_STRENGTH_MULTIPLIER: Record<UserTier, number> = {
  free: 0.75,
  pro: 1.0,
  enterprise: 1.0,
};

/** A model's effective strengths after tier mapping. */
export interface TieredModelStrength {
  modelId: string;
  providerId: string;
  capabilityScores: Record<CapabilityType, number>;
  costTier: ProviderCostTier;
  /** True when this tier may access the model. */
  accessible: boolean;
}

const DEFAULT_CAPABILITY_BASELINE: Record<CapabilityType, number> = {
  reasoning: 60,
  planning: 58,
  coding: 58,
  visualization: 50,
  critique: 55,
  synthesis: 58,
  retrieval: 60,
  multimodal: 40,
};

/** Return a provider's capability record, filling gaps with the baseline. */
export function resolveCapabilities(
  caps?: Partial<Record<CapabilityType, number>>
): Record<CapabilityType, number> {
  return { ...DEFAULT_CAPABILITY_BASELINE, ...(caps ?? {}) };
}

/**
 * Resolve the effective capability scores for a provider/model under a given
 * user tier. Lower tiers get an availability discount that steers them toward
 * cheaper models; higher tiers see the model's full strength.
 */
export function tieredScores(
  caps: Record<CapabilityType, number>,
  tier: UserTier = DEFAULT_USER_TIER
): Record<CapabilityType, number> {
  const multiplier = TIER_STRENGTH_MULTIPLIER[tier] ?? 1;
  const out = {} as Record<CapabilityType, number>;
  (Object.keys(caps) as CapabilityType[]).forEach((cap) => {
    out[cap] = Math.round(caps[cap] * multiplier);
  });
  return out;
}

/**
 * Build tiered strength entries for a provider's config (default + fallback
 * models). `allowedTiers` on the config, when present, gates accessibility.
 */
export function buildTieredEntries(
  providerId: string,
  config: BYOKProviderConfig,
  tier: UserTier = DEFAULT_USER_TIER
): TieredModelStrength[] {
  const caps = resolveCapabilities(config.capabilities);
  const resolved = tieredScores(caps, tier);
  const allowedTiers = (config as any).allowedTiers as UserTier[] | undefined;
  const accessible = allowedTiers ? allowedTiers.includes(tier) : true;

  const entries: TieredModelStrength[] = [];
  const push = (modelId: string) =>
    entries.push({
      modelId,
      providerId,
      capabilityScores: { ...resolved },
      costTier: config.costTier ?? 'free',
      accessible,
    });

  push(config.defaultModel);
  if (config.fallbackModel && config.fallbackModel !== config.defaultModel) {
    push(config.fallbackModel);
  }
  return entries;
}