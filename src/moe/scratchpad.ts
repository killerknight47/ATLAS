import {
  ZenithScratchpad,
  ExecutionPlanNode,
  ExpertId,
  CapabilityType,
  ExpertExecutionResult,
} from './types';

export interface CreatePlanInput {
  objective: string;
  requiredCapabilities?: CapabilityType[];
  nodes: Array<{
    id?: string;
    expertId: ExpertId;
    task: string;
    dependsOn?: string[];
    capability?: CapabilityType;
  }>;
  convergence?: {
    required?: boolean;
    requirements?: string[];
    synthesizerExpert?: ExpertId;
  };
}

export interface AddExpertInput {
  id?: string;
  expertId: ExpertId;
  task: string;
  dependsOn?: string[];
  capability?: CapabilityType;
}

/**
 * Zenith Scratchpad Tool
 * Pure deterministic state manager for Zenith's executive planning.
 * Strictly separates planning intent (WHAT should happen) from execution mechanics (HOW and WHEN).
 * Does NOT execute providers.
 */
export class ZenithScratchpadTool {
  /**
   * 1. create_plan: Initializes a new deterministic machine-readable execution plan.
   */
  public static create_plan(input: CreatePlanInput): ZenithScratchpad {
    const dependencies: Record<string, string[]> = {};
    const executionNodes: ExecutionPlanNode[] = [];
    const selectedExpertsSet = new Set<ExpertId>();
    const requiredCapsSet = new Set<CapabilityType>(input.requiredCapabilities || []);

    input.nodes.forEach((node, index) => {
      const nodeId = node.id || `node-${node.expertId}-${index + 1}`;
      const deps = node.dependsOn || [];
      dependencies[nodeId] = [...deps];
      selectedExpertsSet.add(node.expertId);
      if (node.capability) {
        requiredCapsSet.add(node.capability);
      }

      executionNodes.push({
        id: nodeId,
        expertId: node.expertId,
        task: node.task,
        dependsOn: [...deps],
        assignedCapability: node.capability,
        status: deps.length === 0 ? 'READY' : 'WAITING',
      });
    });

    return {
      objective: input.objective,
      requiredCapabilities: Array.from(requiredCapsSet),
      selectedExperts: Array.from(selectedExpertsSet),
      executionNodes,
      dependencies,
      completedNodes: [],
      unresolvedQuestions: [],
      evidenceGaps: [],
      convergenceRequirements: {
        required: input.convergence?.required ?? true,
        requirements: input.convergence?.requirements || [
          'Synthesize all expert outputs into structured consensus',
          'Identify and resolve cross-specialist tensions',
        ],
        synthesizerExpert: input.convergence?.synthesizerExpert || 'convergence',
      },
      finalStatus: 'PLANNING',
    };
  }

  /**
   * 2. update_plan: Mutates or updates top-level fields of the scratchpad.
   */
  public static update_plan(
    scratchpad: ZenithScratchpad,
    updates: Partial<ZenithScratchpad>
  ): ZenithScratchpad {
    return {
      ...scratchpad,
      ...updates,
      executionNodes: updates.executionNodes || scratchpad.executionNodes,
      dependencies: updates.dependencies || scratchpad.dependencies,
      completedNodes: updates.completedNodes || scratchpad.completedNodes,
      unresolvedQuestions: updates.unresolvedQuestions || scratchpad.unresolvedQuestions,
      evidenceGaps: updates.evidenceGaps || scratchpad.evidenceGaps,
      convergenceRequirements: {
        ...scratchpad.convergenceRequirements,
        ...(updates.convergenceRequirements || {}),
      },
    };
  }

  /**
   * 3. mark_complete: Records completion of a specialist node with results and timing telemetry.
   */
  public static mark_complete(
    scratchpad: ZenithScratchpad,
    nodeId: string,
    result?: ExpertExecutionResult,
    timing?: {
      startTime?: string;
      endTime?: string;
      startTimestampMs?: number;
      endTimestampMs?: number;
      durationMs?: number;
      queueWaitMs?: number;
      dependencyWaitMs?: number;
      providerLatencyMs?: number;
      retryWaitMs?: number;
    }
  ): ZenithScratchpad {
    const updatedNodes = scratchpad.executionNodes.map((node) => {
      if (node.id === nodeId) {
        return {
          ...node,
          status: 'COMPLETED' as const,
          result: result || node.result,
          ...timing,
        };
      }
      return node;
    });

    const completedSet = new Set(scratchpad.completedNodes);
    completedSet.add(nodeId);

    // Unblock any downstream node whose dependencies are now all satisfied
    const unblockedNodes = updatedNodes.map((node) => {
      if (node.status === 'WAITING') {
        const allDepsSatisfied = node.dependsOn.every((depId) => completedSet.has(depId));
        if (allDepsSatisfied) {
          return {
            ...node,
            status: 'READY' as const,
          };
        }
      }
      return node;
    });

    const allFinished = unblockedNodes.every(
      (n) => n.status === 'COMPLETED' || n.status === 'FAILED' || n.status === 'SKIPPED'
    );

    return {
      ...scratchpad,
      executionNodes: unblockedNodes,
      completedNodes: Array.from(completedSet),
      finalStatus: allFinished ? 'EVALUATING' : 'EXECUTING',
    };
  }

  /**
   * 4. add_expert: Adds a new expert node dynamically to the plan.
   */
  public static add_expert(
    scratchpad: ZenithScratchpad,
    input: AddExpertInput
  ): ZenithScratchpad {
    const nodeId = input.id || `node-${input.expertId}-${scratchpad.executionNodes.length + 1}`;
    const deps = input.dependsOn || [];
    const isReady = deps.every((depId) => scratchpad.completedNodes.includes(depId));

    const newNode: ExecutionPlanNode = {
      id: nodeId,
      expertId: input.expertId,
      task: input.task,
      dependsOn: [...deps],
      assignedCapability: input.capability,
      status: isReady ? 'READY' : 'WAITING',
    };

    const selectedExperts = Array.from(new Set([...scratchpad.selectedExperts, input.expertId]));
    const requiredCaps = input.capability
      ? Array.from(new Set([...scratchpad.requiredCapabilities, input.capability]))
      : scratchpad.requiredCapabilities;

    return {
      ...scratchpad,
      selectedExperts,
      requiredCapabilities: requiredCaps,
      executionNodes: [...scratchpad.executionNodes, newNode],
      dependencies: {
        ...scratchpad.dependencies,
        [nodeId]: [...deps],
      },
    };
  }

  /**
   * 5. remove_expert: Removes an unstarted node from the plan.
   */
  public static remove_expert(
    scratchpad: ZenithScratchpad,
    nodeId: string
  ): ZenithScratchpad {
    const updatedNodes = scratchpad.executionNodes.filter((n) => n.id !== nodeId);
    const updatedDeps = { ...scratchpad.dependencies };
    delete updatedDeps[nodeId];

    // Clean up references in other nodes' dependsOn
    const cleanedNodes = updatedNodes.map((n) => ({
      ...n,
      dependsOn: n.dependsOn.filter((depId) => depId !== nodeId),
    }));

    return {
      ...scratchpad,
      executionNodes: cleanedNodes,
      dependencies: updatedDeps,
      selectedExperts: Array.from(new Set(cleanedNodes.map((n) => n.expertId))),
    };
  }

  /**
   * 6. add_dependency: Adds a dependency constraint between two nodes.
   */
  public static add_dependency(
    scratchpad: ZenithScratchpad,
    nodeId: string,
    dependsOnNodeId: string
  ): ZenithScratchpad {
    const updatedNodes = scratchpad.executionNodes.map((node) => {
      if (node.id === nodeId) {
        const deps = Array.from(new Set([...node.dependsOn, dependsOnNodeId]));
        const isReady = deps.every((d) => scratchpad.completedNodes.includes(d));
        return {
          ...node,
          dependsOn: deps,
          status: node.status === 'READY' && !isReady ? ('WAITING' as const) : node.status,
        };
      }
      return node;
    });

    const updatedDeps = {
      ...scratchpad.dependencies,
      [nodeId]: Array.from(new Set([...(scratchpad.dependencies[nodeId] || []), dependsOnNodeId])),
    };

    return {
      ...scratchpad,
      executionNodes: updatedNodes,
      dependencies: updatedDeps,
    };
  }

  /**
   * 7. record_gap: Records an evidence gap or unresolved question found during observation.
   */
  public static record_gap(
    scratchpad: ZenithScratchpad,
    gap: string,
    question?: string
  ): ZenithScratchpad {
    const evidenceGaps = Array.from(new Set([...scratchpad.evidenceGaps, gap]));
    const unresolvedQuestions = question
      ? Array.from(new Set([...scratchpad.unresolvedQuestions, question]))
      : scratchpad.unresolvedQuestions;

    return {
      ...scratchpad,
      evidenceGaps,
      unresolvedQuestions,
    };
  }

  /**
   * 8. request_convergence: Transitions plan to CONVERGENCE_READY with updated convergence goals.
   */
  public static request_convergence(
    scratchpad: ZenithScratchpad,
    requirements?: string[]
  ): ZenithScratchpad {
    return {
      ...scratchpad,
      finalStatus: 'CONVERGENCE_READY',
      convergenceRequirements: {
        ...scratchpad.convergenceRequirements,
        required: true,
        requirements: requirements && requirements.length > 0
          ? requirements
          : scratchpad.convergenceRequirements.requirements,
      },
    };
  }
}
