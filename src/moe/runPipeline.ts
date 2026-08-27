import { MoEGatingNetwork } from './gating';
import { MoEDAGScheduler } from './scheduler';
import { MoEEvaluator } from './evaluator';
import { MoETelemetry } from './telemetry';
import { ZenithPlanner } from './zenithPlanner';
import { FinalResponseComposer } from './composer';
import { DirectResponsePipeline, DirectPathResult } from './pipeline';
import { MultimodalIngestionService } from './multimodal/ingest';
import { SVGArtifact } from './visualization/types';
import { ModelProviderConfig, MoEExecutionResult } from './types';

/** Raised when caller input (e.g. attachments) fails validation. Maps to HTTP 400. */
export class MoePipelineInputError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'MoePipelineInputError';
  }
}

/**
 * Deterministic Tier-1 gate for the streaming endpoint: runs the same
 * attachment validation + gating network as runMoePipeline, then streams via
 * DirectResponsePipeline ONLY when the query lands on the direct fast path.
 * Returns null for Tier-2/3 — the /execute/stream route then runs the full
 * pipeline on the same request and reveals only the final composed answer
 * word-by-word, so swarm/correction loops are never half-streamed.
 */
export async function tryExecuteStream(params: {
  query: string;
  context?: string;
  explicitSwarm?: boolean;
  attachments?: any[];
  config: ModelProviderConfig;
  onToken: (text: string) => void;
}): Promise<DirectPathResult | null> {
  const { query, context = '', explicitSwarm = false, attachments = [], config, onToken } = params;

  let sanitizedAttachments: any[] = [];
  if (attachments && attachments.length > 0) {
    const validationResult = MultimodalIngestionService.validateBatch(attachments);
    if (!validationResult.valid) {
      throw new MoePipelineInputError(validationResult.errors?.join(', ') || 'Invalid file attachments provided.');
    }
    sanitizedAttachments = validationResult.sanitizedAttachments;
  }

  const routingDecision = MoEGatingNetwork.evaluate({
    query,
    context,
    attachmentsCount: sanitizedAttachments.length,
    explicitSwarm,
  });

  if (routingDecision.routingTier !== 'TIER_1_DIRECT' || sanitizedAttachments.length > 0) {
    return null;
  }

  return DirectResponsePipeline.executeStream(query, context, routingDecision, config, onToken);
}

export interface RunMoePipelineParams {
  query: string;
  context?: string;
  explicitSwarm?: boolean;
  attachments?: any[];
  customScratchpad?: any;
  config: ModelProviderConfig;
  /** Owner uid recorded on diagnostics for access control. */
  uid?: string;
}

/**
 * Full MoE orchestration pipeline (Tier-1 fast path + Tier-2/3 heavy path),
 * extracted from the /api/moe/execute route so both the HTTP endpoint and the
 * DML's moe_generate tool share one implementation.
 */
export async function runMoePipeline(params: RunMoePipelineParams): Promise<MoEExecutionResult> {
  const {
    query,
    context = '',
    explicitSwarm = false,
    attachments = [],
    customScratchpad,
    config,
    uid,
  } = params;

  const requestStartTime = Date.now();
  const executionId = `EXEC-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`;

  // Step 0: Multimodal Attachment Ingestion & Validation
  const ingestionStartTime = Date.now();
  let sanitizedAttachments: any[] = [];
  if (attachments && attachments.length > 0) {
    const validationResult = MultimodalIngestionService.validateBatch(attachments);
    if (!validationResult.valid) {
      throw new MoePipelineInputError(validationResult.errors?.join(', ') || 'Invalid file attachments provided.');
    }
    sanitizedAttachments = validationResult.sanitizedAttachments;
  }
  const ingestionDurationMs = Date.now() - ingestionStartTime;

  // Step 1: Capability Routing & Zenith Scratchpad Plan Creation
  const routingStartTime = Date.now();
  const routingDecision = MoEGatingNetwork.evaluate({
    query,
    context,
    attachmentsCount: sanitizedAttachments.length,
    explicitSwarm,
  });
  const classificationDurationMs = Date.now() - routingStartTime;

  // ============ TIER_1 FAST PATH ============
  // Simple requests bypass Zenith planning / DAG / evaluator / convergence / Forge entirely.
  if (routingDecision.routingTier === 'TIER_1_DIRECT' && sanitizedAttachments.length === 0 && !customScratchpad) {
    const direct = await DirectResponsePipeline.execute(query, context, routingDecision, config);
    const totalDurationMs = Date.now() - requestStartTime;

    const lifecycle = {
      ...direct.lifecycle,
      classificationMs: direct.classificationMs || classificationDurationMs,
      ingestionMs: ingestionDurationMs,
      totalWallClockMs: totalDurationMs,
      atlasOverheadMs: Math.max(0, totalDurationMs - direct.providerLatencyMs - direct.queueWaitMs),
    };

    const composedResponse = FinalResponseComposer.cleanText(direct.response) || direct.response;

    return {
      response: composedResponse,
      artifacts: [],
      query,
      executionId,
      scratchpad: undefined,
      routing: routingDecision,
      expertOutputs: [],
      answerAttribution:
        direct.providerId && direct.providerId !== 'none'
          ? [{ providerId: direct.providerId, modelId: direct.modelId }]
          : [],
      consensus: {
        verdict: composedResponse,
        agreedPoints: [],
        unresolvedTensions: [],
        strategicRecommendation: '',
        convergenceStatus: 'BYPASSED' as const,
      },
      diagnostics: {
        executionId,
        startTime: new Date(requestStartTime).toISOString(),
        endTime: new Date().toISOString(),
        totalDurationMs,
        criticalPathLatencyMs: direct.providerLatencyMs,
        criticalPath: [],
        events: [],
        nodeStates: {},
        concurrencyPeak: 1,
        retryCount: 0,
        failoverCount: 0,
      },
      telemetry: {
        totalDurationMs,
        criticalPathLatencyMs: direct.providerLatencyMs,
        totalTokens: direct.promptTokens + direct.completionTokens,
        promptTokens: direct.promptTokens,
        completionTokens: direct.completionTokens,
        providersEngaged: direct.providerId ? [direct.providerId] : [],
        failoverOccurred: false,
        failoverLogs: [],
        metrics: {
          userRequests: 1,
          logicalExecutions: 1,
          dagNodesTotal: 0,
          dagNodesCompleted: 0,
          dagNodesFailed: 0,
          dagNodesSkipped: 0,
          expertInvocations: 1,
          providerRequests: 1,
          retries: 0,
          queueDepth: 0,
          activeNodes: 0,
          completedNodes: 1,
          failedNodes: 0,
          executionLatencyMs: totalDurationMs,
          criticalPathLatencyMs: direct.providerLatencyMs,
          inputTokens: direct.promptTokens,
          outputTokens: direct.completionTokens,
          convergenceState: 'BYPASSED' as const,
        },
        timing: {
          queueWaitMs: direct.queueWaitMs,
          routingMs: classificationDurationMs,
          executionMs: direct.providerLatencyMs,
          dependencyWaitMs: 0,
          providerLatencyMs: direct.providerLatencyMs,
          retryWaitMs: 0,
          convergenceMs: 0,
          totalWallClockMs: totalDurationMs,
          ingestionMs: ingestionDurationMs,
          perceptionMs: 0,
          specialistTimestamps: [],
          lifecycle,
        },
      },
      attachments: sanitizedAttachments,
    } as unknown as MoEExecutionResult;
  }

  const scratchpad = customScratchpad
    ? customScratchpad
    : await ZenithPlanner.generatePlan({
        objective: query,
        context,
        attachments: sanitizedAttachments,
        config,
      });

  const routingDurationMs = Date.now() - routingStartTime; // includes classification + zenith planning + scratchpad construction (historical lump)
  const zenithPhase = ZenithPlanner.lastPhaseTiming;

  // Step 2: Execution Engine Consumes Zenith's Plan with Scoped Perception Nodes
  const schedulerResult = await MoEDAGScheduler.execute({
    executionId,
    globalUserPrompt: query,
    globalWorkspaceContext: context,
    scratchpad,
    attachments: sanitizedAttachments,
    config,
    routingDurationMs,
    ingestionDurationMs,
  });

  // Step 3: Zenith Observes Completed Specialist Results & Evaluates
  const observedScratchpad = ZenithPlanner.observeAndEvaluate(
    schedulerResult.scratchpad || scratchpad,
    schedulerResult.expertOutputs,
    config
  );

  // Step 4: Deterministic Grounding & Verification
  const convergenceStartTime = Date.now();
  const verifiedOutputs = MoEEvaluator.verifyExpertOutputs(schedulerResult.expertOutputs);

  // Graceful degradation ladder: when the whole DAG produced nothing usable
  // (every specialist output was a provider-outage placeholder and got
  // filtered by the evaluator), drop a rung — one direct provider call with
  // the raw query — instead of composing an empty consensus. The direct path
  // already reports an honest outage message when it degrades too.
  // Forge outputs are auxiliary (deterministic rendering notes, not analysis)
  // — when every LLM specialist failed and only Forge survived, composing
  // would surface the renderer's "NO_VISUALIZATION: ..." status as the entire
  // answer. Forge-only therefore counts as "nothing usable".
  const analysisOutputs = verifiedOutputs.filter((o) => o.expertId !== 'forge');
  if (analysisOutputs.length === 0 && schedulerResult.expertOutputs.length > 0) {
    const direct = await DirectResponsePipeline.execute(query, context, routingDecision, config);
    const totalDurationMs = Date.now() - requestStartTime;
    return {
      response: direct.response,
      artifacts: [],
      query,
      executionId,
      scratchpad: undefined,
      routing: routingDecision,
      expertOutputs: schedulerResult.expertOutputs,
      answerAttribution:
        direct.providerId && direct.providerId !== 'none'
          ? [{ providerId: direct.providerId, modelId: direct.modelId }]
          : [],
      consensus: {
        verdict: direct.response,
        agreedPoints: [],
        unresolvedTensions: [],
        strategicRecommendation: '',
        convergenceStatus: 'BYPASSED' as const,
      },
      diagnostics: {
        ...schedulerResult.diagnostics,
        ownerUid: uid,
        endTime: new Date().toISOString(),
        totalDurationMs,
        degradationLevel: 'direct-fallback',
      },
      telemetry: {
        totalDurationMs,
        criticalPathLatencyMs: schedulerResult.diagnostics.criticalPathLatencyMs,
        totalTokens: direct.promptTokens + direct.completionTokens,
        promptTokens: direct.promptTokens,
        completionTokens: direct.completionTokens,
        providersEngaged: direct.providerId ? [direct.providerId] : [],
        failoverOccurred: true,
        failoverLogs: [],
        metrics: schedulerResult.metrics,
        timing: {
          ...schedulerResult.timing,
          ingestionMs: ingestionDurationMs,
          totalWallClockMs: totalDurationMs,
        },
      },
      attachments: sanitizedAttachments,
    } as unknown as MoEExecutionResult;
  }

  // Step 5: Dialectic Consensus Synthesis
  const consensus = MoEEvaluator.synthesizeConsensus(query, verifiedOutputs);
  const convergenceDurationMs = Date.now() - convergenceStartTime;

  const totalDurationMs = Date.now() - requestStartTime;
  const providersEngaged = Array.from(new Set(verifiedOutputs.map((v) => v.providerUsed)));
  const answerAttribution = Array.from(
    new Map(
      verifiedOutputs
        .filter((o) => !o.error && o.providerUsed && o.providerUsed !== 'none')
        .map((o) => [`${o.providerUsed}:${o.modelUsed}`, { providerId: o.providerUsed, modelId: o.modelUsed }])
    ).values()
  );

  // Full lifecycle instrumentation for the Tier-2/3 heavy path.
  const lifecycle = {
    classificationMs: classificationDurationMs,
    zenithMs: zenithPhase.providerPlanningMs,
    scratchpadMs: zenithPhase.scratchpadMs,
    routingMs: classificationDurationMs,
    dagConstructionMs: 0,
    queueWaitMs: schedulerResult.timing.queueWaitMs,
    dependencyWaitMs: schedulerResult.timing.dependencyWaitMs,
    providerLatencyMs: schedulerResult.timing.providerLatencyMs,
    evaluationMs: 0,
    convergenceMs: convergenceDurationMs,
    forgeMs: schedulerResult.timing.perceptionMs || 0,
    personalityMs: 0,
    serializationMs: 0,
    transportMs: 0,
    ingestionMs: ingestionDurationMs,
    perceptionMs: schedulerResult.timing.perceptionMs || 0,
    totalWallClockMs: totalDurationMs,
    timeToFirstTokenMs: 0,
    timeToCompleteMs: schedulerResult.timing.executionMs,
    atlasOverheadMs: Math.max(0, totalDurationMs - schedulerResult.diagnostics.criticalPathLatencyMs),
    fastPath: false,
  };

  const detailedTiming = {
    ...schedulerResult.timing,
    ingestionMs: ingestionDurationMs,
    convergenceMs: convergenceDurationMs,
    totalWallClockMs: totalDurationMs,
    lifecycle,
  };

  const finalScratchpad = {
    ...observedScratchpad,
    finalStatus: 'COMPLETED' as const,
  };

  // Extract any visual artifacts produced by Forge
  const forgeArtifacts: SVGArtifact[] = [];
  for (const out of verifiedOutputs) {
    if (out.visualization?.artifact) {
      forgeArtifacts.push(out.visualization.artifact);
    }
  }

  // Step 6: Final Response Composer
  const composed = FinalResponseComposer.compose({
    query,
    context,
    routing: routingDecision,
    expertOutputs: verifiedOutputs,
    consensus,
    scratchpad: finalScratchpad,
    multimodalEvidence: schedulerResult.multimodalEvidence,
    attachments: sanitizedAttachments,
    forgeArtifacts,
    telemetry: {
      totalDurationMs,
      criticalPathLatencyMs: schedulerResult.diagnostics.criticalPathLatencyMs,
      metrics: schedulerResult.metrics,
      timing: detailedTiming,
    },
    diagnostics: schedulerResult.diagnostics,
    executionId,
  });

  // Record execution telemetry with ownership for diagnostic access control
  schedulerResult.diagnostics.ownerUid = uid;
  MoETelemetry.recordExecution(schedulerResult.metrics, schedulerResult.diagnostics);

  return {
    response: composed.response,
    artifacts: composed.artifacts,
    execution: composed.execution,
    query,
    executionId,
    scratchpad: finalScratchpad,
    routing: routingDecision,
    expertOutputs: verifiedOutputs,
    answerAttribution,
    consensus,
    attachments: sanitizedAttachments,
    multimodalEvidence: schedulerResult.multimodalEvidence,
    telemetry: {
      totalDurationMs,
      criticalPathLatencyMs: schedulerResult.diagnostics.criticalPathLatencyMs,
      totalTokens: schedulerResult.metrics.inputTokens + schedulerResult.metrics.outputTokens,
      promptTokens: schedulerResult.metrics.inputTokens,
      completionTokens: schedulerResult.metrics.outputTokens,
      providersEngaged,
      failoverOccurred: schedulerResult.diagnostics.failoverCount > 0,
      failoverLogs: [],
      metrics: schedulerResult.metrics,
      timing: detailedTiming,
    },
    diagnostics: schedulerResult.diagnostics,
  };
}
