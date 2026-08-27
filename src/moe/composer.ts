import {
  ExpertExecutionResult,
  RoutingDecision,
  ZenithScratchpad,
  MoEExecutionMetadata,
  DetailedTimingTelemetry,
  ExecutionTelemetryMetrics,
  ExecutionDiagnosticTrace,
  CapabilityType,
} from './types';
import { ConsensusResult, MoEEvaluator } from './evaluator';
import { SVGArtifact } from './visualization/types';
import { ExtractedEvidence, MultimodalAttachment } from './multimodal/types';

export interface ResponseComposerInput {
  query: string;
  context?: string;
  routing: RoutingDecision;
  expertOutputs: ExpertExecutionResult[];
  consensus: ConsensusResult;
  scratchpad?: ZenithScratchpad;
  multimodalEvidence?: ExtractedEvidence[];
  attachments?: MultimodalAttachment[];
  forgeArtifacts?: SVGArtifact[];
  telemetry?: {
    totalDurationMs: number;
    criticalPathLatencyMs: number;
    metrics: ExecutionTelemetryMetrics;
    timing?: DetailedTimingTelemetry;
  };
  diagnostics?: ExecutionDiagnosticTrace;
  executionId?: string;
}

export interface ComposedResponseOutput {
  response: string;
  artifacts: SVGArtifact[];
  execution: MoEExecutionMetadata;
}

export class FinalResponseComposer {
  /**
   * Cleans raw model output to remove JSON envelopes, raw markdown code fences wrapping entire responses, or leaked telemetry
   */
  public static cleanText(text: string): string {
    if (!text || typeof text !== 'string') return '';
    let cleaned = text.trim();

    const unwrap = (parsed: any): string => {
      if (parsed.content) return String(parsed.content).trim();
      if (parsed.verdict) return String(parsed.verdict).trim();
      if (parsed.answer) return String(parsed.answer).trim();
      if (parsed.response) return String(parsed.response).trim();
      // Schema-divergent JSON: flatten instead of surfacing the raw object.
      return MoEEvaluator.flattenJsonToMarkdown(parsed);
    };

    // If wrapped in json code block
    if (cleaned.startsWith('```json') && cleaned.endsWith('```')) {
      try {
        const inner = cleaned.replace(/^```json\s*/, '').replace(/```\s*$/, '').trim();
        const flattened = unwrap(JSON.parse(inner));
        if (flattened) return flattened;
      } catch {
        // Fall back
      }
    }

    // If raw JSON object string (any schema — not just envelopes with "content")
    if (cleaned.startsWith('{') && cleaned.endsWith('}')) {
      try {
        const flattened = unwrap(JSON.parse(cleaned));
        if (flattened) return flattened;
      } catch {
        // Fall back
      }
    }

    // Strip internal prompt artifacts if present
    cleaned = cleaned.replace(/\[NODE EXECUTION ENVELOPE:.*?\]/g, '').trim();
    cleaned = cleaned.replace(/^Expert Assignment:.*?\n/gm, '').trim();

    return cleaned;
  }

  /**
   * Composes a polished, natural-language user-facing response along with separated execution metadata
   */
  public static compose(input: ResponseComposerInput): ComposedResponseOutput {
    const {
      query,
      context,
      routing,
      expertOutputs = [],
      consensus,
      scratchpad,
      multimodalEvidence = [],
      attachments = [],
      forgeArtifacts = [],
      telemetry,
      diagnostics,
      executionId = `EXEC-${Date.now()}`,
    } = input;

    const tier = routing?.routingTier || 'TIER_2_TACTICAL_PLANNING';
    const cleanQuery = query.trim();

    // 1. Separate Telemetry / Execution Metadata
    const executionMetadata: MoEExecutionMetadata = {
      executionId,
      tier,
      complexityBand: routing?.complexityBand || 'Tactical',
      latency: {
        totalDurationMs: telemetry?.totalDurationMs || 0,
        criticalPathLatencyMs: telemetry?.criticalPathLatencyMs || 0,
        timing: telemetry?.timing,
      },
      specialists: expertOutputs.map((exp) => ({
        expertId: exp.expertId,
        expertName: exp.expertName,
        model: exp.modelUsed,
        provider: exp.providerUsed,
        headline: exp.headline,
        confidenceScore: exp.confidenceScore,
        latencyMs: exp.latencyMs,
        tokens: (exp.tokensUsed?.prompt || 0) + (exp.tokensUsed?.completion || 0),
      })),
      dag: scratchpad
        ? {
            totalNodes: scratchpad.executionNodes.length,
            completedNodes: scratchpad.completedNodes.length,
            nodes: scratchpad.executionNodes,
          }
        : undefined,
      telemetry: telemetry?.metrics || {
        userRequests: 1,
        logicalExecutions: 1,
        dagNodesTotal: expertOutputs.length,
        dagNodesCompleted: expertOutputs.length,
        dagNodesFailed: 0,
        dagNodesSkipped: 0,
        expertInvocations: expertOutputs.length,
        providerRequests: expertOutputs.length,
        retries: 0,
        queueDepth: 0,
        activeNodes: 0,
        completedNodes: expertOutputs.length,
        failedNodes: 0,
        executionLatencyMs: telemetry?.totalDurationMs || 0,
        criticalPathLatencyMs: telemetry?.criticalPathLatencyMs || 0,
        inputTokens: telemetry?.metrics?.inputTokens || 0,
        outputTokens: telemetry?.metrics?.outputTokens || 0,
        convergenceState: consensus?.convergenceStatus === 'COMPLETED' ? 'COMPLETED' : 'BYPASSED',
      },
      trace: diagnostics,
    };

    // 2. Compose Natural-Language User-Facing Response
    let naturalLanguageResponse = '';

    // Handle Edge Case: No Specialist Outputs Available
    if (!expertOutputs || expertOutputs.length === 0) {
      naturalLanguageResponse =
        consensus?.verdict ||
        "I couldn't complete the analysis because the required specialist execution timed out or returned no output. Please verify your upstream API credentials in Settings and try again.";
      return {
        response: naturalLanguageResponse,
        artifacts: forgeArtifacts,
        execution: executionMetadata,
      };
    }

    // Path A: Tier 1 Direct Fast Path
    if (tier === 'TIER_1_DIRECT') {
      naturalLanguageResponse = this.composeTier1Response(cleanQuery, expertOutputs, consensus);
    }
    // Path B: Tier 2 Tactical / Engineering Execution
    else if (tier === 'TIER_2_TACTICAL_PLANNING') {
      naturalLanguageResponse = this.composeTier2Response(cleanQuery, expertOutputs, consensus, multimodalEvidence, forgeArtifacts);
    }
    // Path C: Tier 3 High Strategic Swarm / Multi-Agent Dialectic
    else {
      naturalLanguageResponse = this.composeTier3Response(cleanQuery, expertOutputs, consensus, multimodalEvidence, forgeArtifacts);
    }

    return {
      response: naturalLanguageResponse.trim(),
      artifacts: forgeArtifacts,
      execution: executionMetadata,
    };
  }

  /**
   * Tier 1 Direct Path: Concise, direct, authoritative answer without bloated headers
   */
  private static composeTier1Response(
    query: string,
    outputs: ExpertExecutionResult[],
    consensus: ConsensusResult
  ): string {
    const primary = outputs[0];
    if (!primary) {
      return consensus?.verdict || 'Request processed successfully.';
    }

    let text = this.cleanText(primary.content);

    // If text is minimal or missing, fallback to headline or consensus verdict
    if (!text || text.length < 5) {
      text = primary.headline || consensus?.verdict || 'Request processed.';
    }

    // Check for any deterministic verified calculations to present cleanly
    if (primary.calculations && primary.calculations.length > 0) {
      const calcs = primary.calculations
        .filter((c) => c.verified)
        .map((c) => `**Calculation:** \`${c.expression}\` = **${c.evaluatedResult}**`);
      if (calcs.length > 0 && !text.includes(primary.calculations[0].expression)) {
        text += `\n\n${calcs.join('\n')}`;
      }
    }

    return text;
  }

  /**
   * Tier 2 Tactical Execution: High-depth technical answer with structured sections, code, and verified facts
   */
  private static composeTier2Response(
    query: string,
    outputs: ExpertExecutionResult[],
    consensus: ConsensusResult,
    multimodalEvidence: ExtractedEvidence[] = [],
    forgeArtifacts: SVGArtifact[] = []
  ): string {
    // If consensus synthesized a cohesive narrative
    const consensusVerdict = this.cleanText(consensus?.verdict);
    const nonZenithOutputs = outputs.filter((o) => o.expertId !== 'zenith' && o.expertId !== 'forge');
    const primaryTechnical = nonZenithOutputs.find(
      (o) => o.expertId === 'kepler' || o.expertId === 'vega' || o.expertId === 'spectra' || o.expertId === 'orbit'
    );

    let parts: string[] = [];

    // If we have a comprehensive verdict from consensus or single dominant technical expert
    if (consensusVerdict && !consensusVerdict.includes('###') && consensusVerdict.length > 80) {
      parts.push(consensusVerdict);
    } else if (primaryTechnical && primaryTechnical.content && primaryTechnical.content.length > 50) {
      parts.push(this.cleanText(primaryTechnical.content));
    } else if (outputs.length === 1) {
      parts.push(this.cleanText(outputs[0].content || outputs[0].headline));
    } else {
      // Assemble structured sections from contributing specialists
      for (const exp of outputs) {
        if (exp.expertId === 'zenith' && outputs.length > 1) continue;
        if (exp.expertId === 'forge') continue; // Handled via artifacts
        const cleanContent = this.cleanText(exp.content);
        if (cleanContent) {
          parts.push(`### ${exp.expertName}\n${cleanContent}`);
        }
      }
    }

    let composed = parts.join('\n\n');

    // Attach Multimodal Findings if relevant
    if (multimodalEvidence && multimodalEvidence.length > 0) {
      const evidenceSnippets = multimodalEvidence
        .map((ev) => {
          let summary = `- **${ev.specialistId.toUpperCase()} Perception** (${ev.attachmentName || ev.sourceRef}): ${ev.headline || 'Evidence analyzed.'}`;
          if (ev.structuredDataPoints && ev.structuredDataPoints.length > 0) {
            const sample = ev.structuredDataPoints.slice(0, 3).map((p) => `${p.key}: ${p.value}`).join(', ');
            summary += ` [Data: ${sample}]`;
          }
          return summary;
        })
        .join('\n');

      if (evidenceSnippets && !composed.includes('Multimodal Evidence')) {
        composed += `\n\n**Grounded Document & Artifact Findings:**\n${evidenceSnippets}`;
      }
    }

    // Mention Forge visualization if generated
    if (forgeArtifacts && forgeArtifacts.length > 0) {
      const artTitles = forgeArtifacts.map((a) => a.title).filter(Boolean).join(', ');
      if (artTitles && !composed.toLowerCase().includes('diagram') && !composed.toLowerCase().includes('architecture')) {
        composed += `\n\n*The system architecture and component interactions are illustrated in the generated visual artifact below.*`;
      }
    }

    return composed;
  }

  /**
   * Tier 3 High Strategic Swarm: Executive multi-perspective synthesis with trade-offs, risks, and roadmap
   */
  private static composeTier3Response(
    query: string,
    outputs: ExpertExecutionResult[],
    consensus: ConsensusResult,
    multimodalEvidence: ExtractedEvidence[] = [],
    forgeArtifacts: SVGArtifact[] = []
  ): string {
    const verdict = this.cleanText(consensus?.verdict);
    const agreedPoints = consensus?.agreedPoints || [];
    const unresolvedTensions = consensus?.unresolvedTensions || [];
    const strategicRecommendation = consensus?.strategicRecommendation;

    // Check for specific specialist contributions
    const perihelion = outputs.find((o) => o.expertId === 'perihelion');
    const aphelion = outputs.find((o) => o.expertId === 'aphelion');
    const kepler = outputs.find((o) => o.expertId === 'kepler');
    const vega = outputs.find((o) => o.expertId === 'vega');
    const orbit = outputs.find((o) => o.expertId === 'orbit');

    let sections: string[] = [];

    // 1. Executive Strategic Verdict
    if (verdict) {
      sections.push(verdict);
    } else {
      sections.push(`### Executive Strategy & Architecture Assessment\n\nAnalysis conducted across Atlas specialist swarm for objective: "${query}".`);
    }

    // 2. If verdict did not incorporate key trade-offs or risks, seamlessly augment
    if (perihelion && perihelion.content && !verdict.includes(perihelion.expertName) && !verdict.includes('Risk & Failure Mode Analysis')) {
      const cleanRisk = this.cleanText(perihelion.content);
      if (cleanRisk.length > 40) {
        sections.push(`### Risk & Failure Mode Analysis (${perihelion.headline})\n\n${cleanRisk}`);
      }
    }

    if (aphelion && aphelion.content && !verdict.includes(aphelion.expertName) && !verdict.includes('Value Expansion')) {
      const cleanValue = this.cleanText(aphelion.content);
      if (cleanValue.length > 40) {
        sections.push(`### Strategic Value & Trade-off Expansion (${aphelion.headline})\n\n${cleanValue}`);
      }
    }

    if (orbit && orbit.content && !verdict.includes(orbit.expertName) && !verdict.includes('Tactical Roadmap')) {
      const cleanPlan = this.cleanText(orbit.content);
      if (cleanPlan.length > 40) {
        sections.push(`### Execution Roadmap & Milestone Breakdown\n\n${cleanPlan}`);
      }
    }

    let composed = sections.join('\n\n');

    // 3. Strategic Consensus Highlights (Agreed Pillars & Resolved Tensions)
    const verifiedFindings = agreedPoints.filter(
      (p) => !p.includes('Cross-domain consensus') && !p.includes('Standard domain') && p.length > 10
    );

    if (verifiedFindings.length > 0 && !composed.includes('Verified Consensus Pillars')) {
      const bulletList = verifiedFindings.slice(0, 5).map((f) => `- ${f}`).join('\n');
      composed += `\n\n### Verified Consensus Pillars\n${bulletList}`;
    }

    if (unresolvedTensions.length > 0 && !composed.includes('Critical Friction Points')) {
      const tensionList = unresolvedTensions.slice(0, 4).map((t) => `- ${t}`).join('\n');
      composed += `\n\n### Critical Friction Points & Trade-offs\n${tensionList}`;
    }

    if (strategicRecommendation && !composed.includes(strategicRecommendation) && strategicRecommendation.length > 15) {
      composed += `\n\n**Strategic Recommendation:** ${strategicRecommendation}`;
    }

    // 4. Forge Visualization Note
    if (forgeArtifacts && forgeArtifacts.length > 0) {
      composed += `\n\n*Comprehensive visual system architecture and comparison charts are rendered below.*`;
    }

    return composed;
  }
}
