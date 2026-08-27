import { MoEGatingNetwork } from './gating';
import { ZenithPlanner } from './zenithPlanner';
import { MoEDAGScheduler } from './scheduler';
import { MoEEvaluator } from './evaluator';
import { FinalResponseComposer } from './composer';
import { DirectResponsePipeline } from './pipeline';
import { SVGArtifact } from './visualization/types';
import { ModelProviderConfig } from './types';

export interface LatencyTestReport {
  name: string;
  tier: string;
  totalWallClockMs: number;
  timeToFirstTokenMs: number;
  providerLatencyMs: number;
  atlasOverheadMs: number;
  zenithMs: number;
  scratchpadMs: number;
  dagMs: number;
  criticalPathLatencyMs: number;
  concurrencyPeak: number;
  evaluationMs: number;
  convergenceMs: number;
  forgeMs: number;
  personalityMs: number;
  totalTokens: number;
  responseDelivered: boolean;
  details?: string;
  stageTimings?: any;
}

/**
 * Executable THREE-tier complexity battery that routes through the REAL
 * Atlas pipeline. Results are raw measurements; environment misconfiguration
 * (e.g., absent BYOK keys) degrades timing but never fabricates it.
 */
export class LatencyTestBattery {
  public static async runAll(config: ModelProviderConfig): Promise<LatencyTestReport[]> {
    const results: LatencyTestReport[] = [];
    results.push(await this.runSimple(config));
    results.push(await this.runMedium(config));
    results.push(await this.runHard(config));
    return results;
  }

  public static async runSimple(config: ModelProviderConfig): Promise<LatencyTestReport> {
    const name = 'TEST A — SIMPLE';
    const query = 'What is the capital of China?';
    const start = Date.now();

    try {
      const decision = MoEGatingNetwork.evaluate({ query, context: '', attachmentsCount: 0, explicitSwarm: false });

      // Expect TIER_1. If gate misclassifies, record a FAIL result with diagnostics.
      if (decision.routingTier !== 'TIER_1_DIRECT') {
        return {
          name,
          tier: decision.routingTier,
          totalWallClockMs: Date.now() - start,
          timeToFirstTokenMs: 0,
          providerLatencyMs: 0,
          atlasOverheadMs: Date.now() - start,
          zenithMs: 0,
          scratchpadMs: 0,
          dagMs: 0,
          criticalPathLatencyMs: 0,
          concurrencyPeak: 0,
          evaluationMs: 0,
          convergenceMs: 0,
          forgeMs: 0,
          personalityMs: 0,
          totalTokens: 0,
          responseDelivered: false,
          details: `Gate did not classify simple query as TIER_1 (got ${decision.routingTier}). Intents: ${
            decision.detectedIntents.join(', ')
          }`,
        };
      }

      const direct = await DirectResponsePipeline.execute(query, '', decision, config);

      return {
        name,
        tier: 'TIER_1_DIRECT',
        totalWallClockMs: Date.now() - start,
        timeToFirstTokenMs: direct.providerLatencyMs,
        providerLatencyMs: direct.providerLatencyMs,
        atlasOverheadMs: direct.lifecycle.atlasOverheadMs,
        zenithMs: 0,
        scratchpadMs: 0,
        dagMs: 0,
        criticalPathLatencyMs: direct.providerLatencyMs,
        concurrencyPeak: 1,
        evaluationMs: 0,
        convergenceMs: 0,
        forgeMs: 0,
        personalityMs: 0,
        totalTokens: direct.promptTokens + direct.completionTokens,
        responseDelivered: Boolean(direct.response),
        stageTimings: direct.lifecycle,
        details: `Direct fast path executed. Provider: ${direct.providerId} (${direct.modelId}). Response: "${direct.response.slice(0, 120)}..."`,
      };
    } catch (err: any) {
      return {
        name,
        tier: 'ERROR',
        totalWallClockMs: Date.now() - start,
        timeToFirstTokenMs: 0,
        providerLatencyMs: 0,
        atlasOverheadMs: Date.now() - start,
        zenithMs: 0,
        scratchpadMs: 0,
        dagMs: 0,
        criticalPathLatencyMs: 0,
        concurrencyPeak: 0,
        evaluationMs: 0,
        convergenceMs: 0,
        forgeMs: 0,
        personalityMs: 0,
        totalTokens: 0,
        responseDelivered: false,
        details: `Error: ${err?.message || err}`,
      };
    }
  }

  public static async runMedium(config: ModelProviderConfig): Promise<LatencyTestReport> {
    const name = 'TEST B — MEDIUM';
    const query =
      'Compare the current state of humanoid robotics with conventional industrial robots. Discuss actuator technology, perception, control loops, energy consumption, manufacturing constraints, and the major engineering bottlenecks preventing widespread deployment. Use recent evidence where appropriate.';
    const start = Date.now();

    const decision = MoEGatingNetwork.evaluate({
      query,
      context: '',
      attachmentsCount: 0,
      explicitSwarm: false,
    });

    const scratchpadStart = Date.now();
    const scratchpad = await ZenithPlanner.generatePlan({ objective: query, context: '', config });
    const zenithMs = ZenithPlanner.lastPhaseTiming.providerPlanningMs;
    const scratchpadMs = ZenithPlanner.lastPhaseTiming.scratchpadMs;
    const dagConstructionMs = Date.now() - scratchpadStart - zenithMs - scratchpadMs;

    const schedulerResult = await MoEDAGScheduler.execute({
      executionId: `TEST-B-${Date.now()}`,
      globalUserPrompt: query,
      globalWorkspaceContext: '',
      scratchpad,
      config,
    });

    const evaluationStart = Date.now();
    const verifiedOutputs = MoEEvaluator.verifyExpertOutputs(schedulerResult.expertOutputs);
    const evaluationMs = Date.now() - evaluationStart;

    const convergenceStart = Date.now();
    const consensus = MoEEvaluator.synthesizeConsensus(query, verifiedOutputs);
    const convergenceMs = Date.now() - convergenceStart;

    const forgeArtifacts: SVGArtifact[] = [];
    for (const out of verifiedOutputs) {
      if (out.visualization?.artifact) forgeArtifacts.push(out.visualization.artifact);
    }

    const composed = FinalResponseComposer.compose({
      query,
      context: '',
      routing: decision,
      expertOutputs: verifiedOutputs,
      consensus,
      scratchpad,
      forgeArtifacts,
      telemetry: {
        totalDurationMs: Date.now() - start,
        criticalPathLatencyMs: schedulerResult.diagnostics.criticalPathLatencyMs,
        metrics: schedulerResult.metrics,
      },
    });

    return {
      name,
      tier: decision.routingTier,
      totalWallClockMs: Date.now() - start,
      timeToFirstTokenMs: schedulerResult.diagnostics.criticalPathLatencyMs,
      providerLatencyMs: schedulerResult.timing.providerLatencyMs,
      atlasOverheadMs: Math.max(0, Date.now() - start - schedulerResult.diagnostics.criticalPathLatencyMs),
      zenithMs,
      scratchpadMs,
      dagMs: schedulerResult.timing.executionMs,
      criticalPathLatencyMs: schedulerResult.diagnostics.criticalPathLatencyMs,
      concurrencyPeak: schedulerResult.diagnostics.concurrencyPeak,
      evaluationMs,
      convergenceMs,
      forgeMs: schedulerResult.timing.perceptionMs || 0,
      personalityMs: 0,
      totalTokens:
        schedulerResult.metrics.inputTokens + schedulerResult.metrics.outputTokens,
      responseDelivered: Boolean(composed.response),
      stageTimings: schedulerResult.timing.specialistTimestamps,
      details: `Zenith planned ${scratchpad.executionNodes.length} nodes. Critical path: ${schedulerResult.diagnostics.criticalPathLatencyMs}ms. Response delivered. Verdict first 80 chars: "${composed.response.slice(0, 80)}..."`,
    };
  }

  public static async runHard(config: ModelProviderConfig): Promise<LatencyTestReport> {
    const name = 'TEST C — HARD';
    const query =
      'Design a globally distributed financial transaction platform capable of sustaining 2,000,000 transactions per second across six geographic regions while maintaining strict per-account ordering, sub-20ms regional acknowledgment p99, active-active regional operation, automatic failover, protection against split-brain, idempotent transaction processing, auditability, and controlled degradation during a 5× traffic surge. Compare at least three architectural approaches, identify which requirements are physically or mathematically incompatible, derive the major bandwidth/storage/latency budgets, design the failure and recovery model, and provide a final architecture with explicit trade-offs.';
    const start = Date.now();

    const decision = MoEGatingNetwork.evaluate({
      query,
      context: '',
      attachmentsCount: 0,
      explicitSwarm: false,
    });

    const scratchpadStart = Date.now();
    const scratchpad = await ZenithPlanner.generatePlan({ objective: query, context: '', config });
    const zenithMs = ZenithPlanner.lastPhaseTiming.providerPlanningMs;
    const scratchpadMs = ZenithPlanner.lastPhaseTiming.scratchpadMs;
    const dagConstructionMs = Date.now() - scratchpadStart - zenithMs - scratchpadMs;

    const schedulerResult = await MoEDAGScheduler.execute({
      executionId: `TEST-C-${Date.now()}`,
      globalUserPrompt: query,
      globalWorkspaceContext: '',
      scratchpad,
      config,
    });

    const evaluationStart = Date.now();
    const verifiedOutputs = MoEEvaluator.verifyExpertOutputs(schedulerResult.expertOutputs);
    const evaluationMs = Date.now() - evaluationStart;

    const convergenceStart = Date.now();
    const consensus = MoEEvaluator.synthesizeConsensus(query, verifiedOutputs);
    const convergenceMs = Date.now() - convergenceStart;

    const forgeArtifacts: SVGArtifact[] = [];
    for (const out of verifiedOutputs) {
      if (out.visualization?.artifact) forgeArtifacts.push(out.visualization.artifact);
    }

    const composed = FinalResponseComposer.compose({
      query,
      context: '',
      routing: decision,
      expertOutputs: verifiedOutputs,
      consensus,
      scratchpad,
      forgeArtifacts,
      telemetry: {
        totalDurationMs: Date.now() - start,
        criticalPathLatencyMs: schedulerResult.diagnostics.criticalPathLatencyMs,
        metrics: schedulerResult.metrics,
      },
    });

    return {
      name,
      tier: decision.routingTier,
      totalWallClockMs: Date.now() - start,
      timeToFirstTokenMs: schedulerResult.diagnostics.criticalPathLatencyMs,
      providerLatencyMs: schedulerResult.timing.providerLatencyMs,
      atlasOverheadMs: Math.max(0, Date.now() - start - schedulerResult.diagnostics.criticalPathLatencyMs),
      zenithMs,
      scratchpadMs,
      dagMs: schedulerResult.timing.executionMs,
      criticalPathLatencyMs: schedulerResult.diagnostics.criticalPathLatencyMs,
      concurrencyPeak: schedulerResult.diagnostics.concurrencyPeak,
      evaluationMs,
      convergenceMs,
      forgeMs: schedulerResult.timing.perceptionMs || 0,
      personalityMs: 0,
      totalTokens:
        schedulerResult.metrics.inputTokens + schedulerResult.metrics.outputTokens,
      responseDelivered: Boolean(composed.response),
      stageTimings: schedulerResult.timing.specialistTimestamps,
      details: `Full strategic swarm executed. Nodes: ${schedulerResult.diagnostics.nodeStates ? Object.keys(schedulerResult.diagnostics.nodeStates).length : 0}. Response delivered: "${composed.response.slice(0, 120)}..."`,
    };
  }
}
