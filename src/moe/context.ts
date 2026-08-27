import {
  ExpertId,
  Quanta,
  ExpertPayload,
  ScopedDependencyOutput,
  ExpertExecutionResult,
  CapabilityType,
} from './types';
import { EXPERT_REGISTRY } from './experts';

export class MoEContextScoper {
  /**
   * Constructs an explicit, scoped payload for an expert to prevent prompt bloat.
   * Only Zenith (Orchestrator) and Convergence receive global context.
   */
  public static buildExpertPayload(params: {
    executionId: string;
    quanta: Quanta;
    globalUserPrompt: string;
    globalWorkspaceContext?: string;
    completedDependencyResults: Map<string, ExpertExecutionResult>;
  }): ExpertPayload {
    const { executionId, quanta, globalUserPrompt, globalWorkspaceContext, completedDependencyResults } = params;
    const expert = EXPERT_REGISTRY[quanta.assignedExpert] || EXPERT_REGISTRY.zenith;

    // 1. Extract scoped dependency outputs (ONLY from declared parent quantas)
    const scopedDeps: ScopedDependencyOutput[] = [];
    for (const depId of quanta.dependencies) {
      const parentResult = completedDependencyResults.get(depId);
      if (parentResult) {
        scopedDeps.push({
          quantaId: depId,
          expertId: parentResult.expertId,
          expertName: parentResult.expertName,
          headline: parentResult.headline || `${parentResult.expertName} finding`,
          summary: parentResult.thoughtProcess
            ? parentResult.thoughtProcess.slice(0, 300)
            : parentResult.content.slice(0, 300),
          verifiedFacts: parentResult.verifiedFacts || [],
          calculations: parentResult.calculations || [],
          contentSnippet: parentResult.content.slice(0, 600),
        });
      }
    }

    // 2. Identify required capability
    const capability: CapabilityType = quanta.requiredCapability || (
      quanta.category === 'technical_logic' ? 'reasoning' :
      quanta.category === 'feasibility_systems' ? 'coding' :
      quanta.category === 'action_trajectory' ? 'planning' :
      quanta.category === 'risk_audit' ? 'critique' :
      quanta.category === 'fact_finding' ? 'retrieval' :
      quanta.category === 'code_review' ? 'coding' :
      'synthesis'
    );

    // 3. Extract relevant context snippet rather than the entire global context
    const isOrchestratorOrConvergence = quanta.assignedExpert === 'zenith' || quanta.assignedExpert === 'convergence';
    let relevantContext = '';

    if (isOrchestratorOrConvergence) {
      relevantContext = globalWorkspaceContext ? globalWorkspaceContext.slice(0, 2000) : '';
    } else if (globalWorkspaceContext && globalWorkspaceContext.length > 0) {
      // Find keywords matching the expert's domain
      const keywords = expert.domain.split(/[\s,]+/);
      const lines = globalWorkspaceContext.split('\n');
      const matchingLines = lines.filter((line) =>
        keywords.some((kw) => kw.length > 3 && line.toLowerCase().includes(kw.toLowerCase()))
      );
      relevantContext = matchingLines.length > 0
        ? matchingLines.slice(0, 10).join('\n')
        : globalWorkspaceContext.slice(0, 500);
    }

    // 4. Formulate assigned subtask
    const assignedSubtask = quanta.promptSnippet || globalUserPrompt;

    return {
      executionId,
      quantaId: quanta.quantaId,
      assignedSubtask,
      relevantContext,
      dependencyOutputs: scopedDeps,
      requiredCapability: capability,
      outputContract: {
        expectedSchema: 'JSON: { headline, argumentType, thoughtProcess, content, confidenceScore, verifiedFacts, calculations }',
        maxTokens: expert.maxTokens || 2048,
        temperature: expert.temperature,
      },
      globalContext: isOrchestratorOrConvergence ? globalUserPrompt : undefined,
    };
  }

  /**
   * Formats the payload into a prompt string for LLM execution
   */
  public static formatPayloadForPrompt(payload: ExpertPayload, expertId: ExpertId): string {
    const expert = EXPERT_REGISTRY[expertId] || EXPERT_REGISTRY.zenith;
    const parts: string[] = [];

    parts.push(`[NODE EXECUTION ENVELOPE: ${payload.executionId} | QUANTA: ${payload.quantaId}]`);
    parts.push(`Assigned Specialist: ${expert.name} (${expert.codename})`);
    parts.push(`Required Capability Domain: ${payload.requiredCapability.toUpperCase()} (Target: ${expert.role})`);
    parts.push(`\n=== ASSIGNED SUBTASK ===\n${payload.assignedSubtask}`);

    if (payload.relevantContext) {
      parts.push(`\n=== SCOPED CONTEXT ===\n${payload.relevantContext}`);
    }

    if (payload.dependencyOutputs.length > 0) {
      parts.push(`\n=== UPSTREAM DEPENDENCY OUTPUTS (${payload.dependencyOutputs.length}) ===`);
      for (const dep of payload.dependencyOutputs) {
        parts.push(
          `-- [From: ${dep.expertName} (Quanta: ${dep.quantaId})] --\n` +
          `Headline: ${dep.headline}\n` +
          `Summary: ${dep.summary}\n` +
          (dep.verifiedFacts.length > 0 ? `Verified Facts: ${dep.verifiedFacts.join('; ')}\n` : '') +
          (dep.calculations.length > 0 ? `Calculations: ${dep.calculations.map(c => `${c.expression} = ${c.evaluatedResult}`).join(', ')}\n` : '') +
          `Key Findings: ${dep.contentSnippet}\n`
        );
      }
    }

    if (payload.globalContext) {
      parts.push(`\n=== GLOBAL PROMPT OVERVIEW ===\n${payload.globalContext}`);
    }

    return parts.join('\n');
  }
}
