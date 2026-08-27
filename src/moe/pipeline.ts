import {
  RoutingDecision,
  ModelProviderConfig,
  LifecycleStageTelemetry,
} from './types';
import { AtlasPersonality } from './personality';
import { FinalResponseComposer } from './composer';
import { ProviderPool } from './providers/pool';

export interface DirectPathResult {
  response: string;
  providerId: string;
  modelId: string;
  promptTokens: number;
  completionTokens: number;
  providerLatencyMs: number;
  queueWaitMs: number;
  classificationMs: number;
  lifecycle: LifecycleStageTelemetry;
}

/**
 * Tier-1 failover shaping: low-intensity queries target a 1-3s wall clock, so
 * the cascade is shallow (3 candidates max), each attempt is clamped to 3.5s,
 * the whole call has a 6s deadline, and the cooldown-rescue wait is capped at
 * 1.5s (a longer wait would blow the budget for a greeting).
 */
// Tier-1 (basic inference) prefers the fast OpenAI-compatible direct path,
// with Gemini as the immediate fallback. Uncredentialed providers drop out of
// the candidate set naturally, so this default is harmless on keyless deploys.
const TIER1_PREFERRED_PROVIDER = 'openai';

// Tier-1 (basic inference) runs on the fast, low-overhead pair only:
// OpenAI-compatible + Gemini. Slower or heavier providers never enter the
// Tier-1 cascade; they remain available to Tier-2/3 swarm work.
const TIER1_ALLOWED_PROVIDERS = ['openai', 'gemini'];

const TIER1_FAILOVER_POLICY = {
  maxCandidates: 3,
  attemptTimeoutCapMs: 3500,
  cooldownWaitCapMs: 1500,
  // Hedge the streaming path: if the leader has not produced a first token
  // within 900ms, the #2 candidate starts in parallel (pre-token, so the
  // client never sees duplicated output).
  hedgeDelayMs: 900,
  deadlineMs: 0, // stamped per-call in execute/executeStream
};

/**
 * Tier-1 Direct Fast Path.
 * Executes a single plain-text provider call with the Atlas persona injected as
 * generation context. Bypasses Zenith planning, scratchpad, DAG scheduling,
 * evaluator verification, consensus convergence, and Forge visualization.
 */
export class DirectResponsePipeline {
  public static async execute(
    query: string,
    context: string,
    routing: RoutingDecision,
    config: ModelProviderConfig
  ): Promise<DirectPathResult> {
    const requestStart = Date.now();
    const personalityStart = Date.now();
    const personalityMs = () => Date.now() - personalityStart;
    const classificationMs = 0;
    const providerStart = Date.now();

    const pool = ProviderPool.getInstance();

    // Cheap provider selection: minimal ranking overhead for trivial requests,
    // but retains health/failover awareness from the shared pool. Request-scoped
    // BYOK keys must be passed here — otherwise keyless adapters look UNAVAILABLE
    // and the empty-candidate message can never trigger.
    const candidates = pool.selectProviderCandidates({
      requiredCapability: 'synthesis',
      minimumCapabilityScore: 50,
      preferredProviderId: TIER1_PREFERRED_PROVIDER,
      allowedProviderIds: TIER1_ALLOWED_PROVIDERS,
      scoringProfile: 'fast',
      failoverPolicy: { ...TIER1_FAILOVER_POLICY, deadlineMs: Date.now() + 6000 },
    }, config.apiKeys);
    const firstCandidate = candidates[0];

    if (!firstCandidate) {
      // Degradation fallback: respond without touching heavy orchestration.
      const msg = 'No provider candidates available. Please configure your API keys in Settings.';
      return {
        response: msg,
        providerId: 'none',
        modelId: 'none',
        promptTokens: 0,
        completionTokens: 0,
        providerLatencyMs: 0,
        queueWaitMs: 0,
        classificationMs,
        lifecycle: {
          classificationMs,
          zenithMs: 0,
          scratchpadMs: 0,
          routingMs: 0,
          dagConstructionMs: 0,
          queueWaitMs: 0,
          dependencyWaitMs: 0,
          providerLatencyMs: 0,
          evaluationMs: 0,
          convergenceMs: 0,
          forgeMs: 0,
          personalityMs: personalityMs(),
          serializationMs: 0,
          transportMs: 0,
          ingestionMs: 0,
          perceptionMs: 0,
          totalWallClockMs: Date.now() - requestStart,
          timeToFirstTokenMs: 0,
          timeToCompleteMs: 0,
          atlasOverheadMs: Math.max(0, Date.now() - requestStart),
          fastPath: true,
        },
      };
    }

    // Single attempt with a short timeout; failover to the next candidate on failure.
    let result: Awaited<ReturnType<typeof pool.executeWithFailover>>['result'];
    let degraded = false;
    let failureReasons: string[] = [];
    let providerLatencyMs = 0;

    try {
      const { result: res, degraded: isDegraded, errorsEncountered } = await pool.executeWithFailover(
        {
          requiredCapability: 'synthesis',
          minimumCapabilityScore: 50,
          preferredProviderId: TIER1_PREFERRED_PROVIDER,
          allowedProviderIds: TIER1_ALLOWED_PROVIDERS,
          scoringProfile: 'fast',
          failoverPolicy: { ...TIER1_FAILOVER_POLICY, deadlineMs: Date.now() + 6000 },
        },
        {
          systemInstruction: AtlasPersonality.getTier1SystemInstruction(context),
          prompt: query,
          temperature: 0.3,
          maxTokens: 1024, // Tier-1: 256 truncated real answers mid-stream with a clean
          // finish (a short markdown table alone is ~300+ tokens). 1024 bounds
          // cost without cutting visible output; short answers never reach it.
          plainText: true,
          timeoutMs: config.timeouts?.providerCallMs || 10000,
          requestApiKeys: config.apiKeys,
        },
        0 // zero retries: single-shot cheap call
      );

      providerLatencyMs = Date.now() - providerStart;
      result = res;
      degraded = isDegraded;
      failureReasons = errorsEncountered;
    } catch (err: any) {
      // Fail gracefully with a direct, human-readable answer.
      const msg = `I ran into an issue executing your request. Trigger: ${err?.message || 'provider outage'}. Please check your API credentials and retry.`;
      return {
        response: msg,
        providerId: candidates[0]?.adapter.providerId || 'none',
        modelId: candidates[0]?.model || 'none',
        promptTokens: 0,
        completionTokens: 0,
        providerLatencyMs,
        queueWaitMs: 0,
        classificationMs,
        lifecycle: {
          classificationMs,
          zenithMs: 0,
          scratchpadMs: 0,
          routingMs: 0,
          dagConstructionMs: 0,
          queueWaitMs: 0,
          dependencyWaitMs: 0,
          providerLatencyMs,
          evaluationMs: 0,
          convergenceMs: 0,
          forgeMs: 0,
          personalityMs: personalityMs(),
          serializationMs: 0,
          transportMs: 0,
          ingestionMs: 0,
          perceptionMs: 0,
          totalWallClockMs: Date.now() - requestStart,
          timeToFirstTokenMs: providerLatencyMs,
          timeToCompleteMs: providerLatencyMs,
          atlasOverheadMs: Math.max(0, Date.now() - requestStart - providerLatencyMs),
          fastPath: true,
        },
      };
    }

    const rawText = result.rawText || '';

    // Honest degradation: every provider candidate failed. Never launder the
    // pool's canned payload into a user-facing answer — report the outage and
    // the real failure reasons so the user can fix keys/aliases or retry.
    if (degraded) {
      const reasons = failureReasons.slice(0, 2).join('; ') || 'no reachable provider';
      return {
        response: `I'm unable to generate a response right now — all LLM providers failed for this request. Failures: ${reasons}. Please verify your API keys and model aliases in Settings, then retry.`,
        providerId: result.providerId,
        modelId: result.modelId,
        promptTokens: result.promptTokens,
        completionTokens: result.completionTokens,
        providerLatencyMs,
        queueWaitMs: result.queueWaitMs || 0,
        classificationMs,
        lifecycle: {
          classificationMs,
          zenithMs: 0,
          scratchpadMs: 0,
          routingMs: 0,
          dagConstructionMs: 0,
          queueWaitMs: result.queueWaitMs || 0,
          dependencyWaitMs: 0,
          providerLatencyMs,
          evaluationMs: 0,
          convergenceMs: 0,
          forgeMs: 0,
          personalityMs: personalityMs(),
          serializationMs: 0,
          transportMs: 0,
          ingestionMs: 0,
          perceptionMs: 0,
          totalWallClockMs: Date.now() - requestStart,
          timeToFirstTokenMs: providerLatencyMs,
          timeToCompleteMs: providerLatencyMs,
          atlasOverheadMs: Math.max(0, Date.now() - requestStart - providerLatencyMs),
          fastPath: true,
        },
      };
    }

    const clean = FinalResponseComposer.cleanText(rawText);
    const answer = clean.length > 0 ? clean : rawText;

    const queueWaitMs = result.queueWaitMs || 0;
    const totalWallClockMs = Date.now() - requestStart;
    const atlasOverheadMs = Math.max(0, totalWallClockMs - providerLatencyMs - queueWaitMs);

    return {
      response: answer,
      providerId: result.providerId,
      modelId: result.modelId,
      promptTokens: result.promptTokens,
      completionTokens: result.completionTokens,
      providerLatencyMs,
      queueWaitMs,
      classificationMs,
      lifecycle: {
        classificationMs,
        zenithMs: 0,
        scratchpadMs: 0,
        routingMs: 0,
        dagConstructionMs: 0,
        queueWaitMs,
        dependencyWaitMs: 0,
        providerLatencyMs,
        evaluationMs: 0,
        convergenceMs: 0,
        forgeMs: 0,
        personalityMs: personalityMs(),
        serializationMs: 0,
        transportMs: 0,
        ingestionMs: 0,
        perceptionMs: 0,
        totalWallClockMs,
        timeToFirstTokenMs: providerLatencyMs,
        timeToCompleteMs: providerLatencyMs,
        atlasOverheadMs,
        fastPath: true,
      },
    };
  }

  /**
   * Tier-1 streaming fast path. Pipes provider tokens to onToken as they
   * arrive (user watches the answer form), then resolves with the same
   * telemetry shape as execute(). Failover only happens before the first
   * token — a mid-stream failure surfaces as an error, never a duplicated
   * restart, so users never see a confused correction loop.
   */
  public static async executeStream(
    query: string,
    context: string,
    routing: RoutingDecision,
    config: ModelProviderConfig,
    onToken: (text: string) => void
  ): Promise<DirectPathResult> {
    const requestStart = Date.now();
    const personalityStart = Date.now();
    const personalityMs = () => Date.now() - personalityStart;
    const classificationMs = 0;
    const providerStart = Date.now();
    let timeToFirstTokenMs = 0;

    const pool = ProviderPool.getInstance();

    const { result, failoversOccurred } = await pool.executeWithFailoverStream(
      {
        requiredCapability: 'synthesis',
        minimumCapabilityScore: 50,
        preferredProviderId: TIER1_PREFERRED_PROVIDER,
        allowedProviderIds: TIER1_ALLOWED_PROVIDERS,
        scoringProfile: 'fast',
        failoverPolicy: { ...TIER1_FAILOVER_POLICY, deadlineMs: Date.now() + 6000 },
      },
      {
        systemInstruction: AtlasPersonality.getTier1SystemInstruction(context),
        prompt: query,
        temperature: 0.3,
        maxTokens: 1024, // Tier-1: 256 truncated real answers mid-stream with a clean
        // finish (a short markdown table alone is ~300+ tokens). 1024 bounds
        // cost without cutting visible output; short answers never reach it.
        plainText: true,
        timeoutMs: config.timeouts?.providerCallMs || 10000,
        requestApiKeys: config.apiKeys,
      },
      (chunk) => {
        if (chunk.textChunk) {
          if (timeToFirstTokenMs === 0) timeToFirstTokenMs = Date.now() - providerStart;
          onToken(chunk.textChunk);
        }
      }
    );

    const providerLatencyMs = Date.now() - providerStart;
    const rawText = result.rawText || '';
    const clean = FinalResponseComposer.cleanText(rawText);
    const answer = clean.length > 0 ? clean : rawText;

    const queueWaitMs = result.queueWaitMs || 0;
    const totalWallClockMs = Date.now() - requestStart;
    const atlasOverheadMs = Math.max(0, totalWallClockMs - providerLatencyMs - queueWaitMs);

    return {
      response: answer,
      providerId: result.providerId,
      modelId: result.modelId,
      promptTokens: result.promptTokens,
      completionTokens: result.completionTokens,
      providerLatencyMs,
      queueWaitMs,
      classificationMs,
      lifecycle: {
        classificationMs,
        zenithMs: 0,
        scratchpadMs: 0,
        routingMs: 0,
        dagConstructionMs: 0,
        queueWaitMs,
        dependencyWaitMs: 0,
        providerLatencyMs,
        evaluationMs: 0,
        convergenceMs: 0,
        forgeMs: 0,
        personalityMs: personalityMs(),
        serializationMs: 0,
        transportMs: 0,
        ingestionMs: 0,
        perceptionMs: 0,
        totalWallClockMs,
        timeToFirstTokenMs: timeToFirstTokenMs || providerLatencyMs,
        timeToCompleteMs: providerLatencyMs,
        atlasOverheadMs,
        fastPath: true,
        streamed: true,
        failoversOccurred,
      } as LifecycleStageTelemetry & { streamed?: boolean; failoversOccurred?: number },
    };
  }
}
