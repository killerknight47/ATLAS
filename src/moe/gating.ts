import {
  ExpertId,
  RoutingTier,
  RoutingDecision,
  Quanta,
  DAGExecutionBatch,
  CapabilityDemand,
  CapabilityType,
} from './types';
import { EXPERT_REGISTRY } from './experts';

export interface GatingInput {
  query: string;
  context?: string;
  attachmentsCount?: number;
  explicitSwarm?: boolean;
}

export class MoEGatingNetwork {
  /**
   * Evaluates incoming prompt against expert capability vectors,
   * performs sparse minimum-set capability routing, calculates routing tier,
   * and builds the Quanta DAG.
   */
  public static evaluate(input: GatingInput): RoutingDecision {
    const text = (input.query + ' ' + (input.context || '')).toLowerCase();
    const queryLength = input.query.trim().length;

    // 1. Feature Detection & Intent Extraction
    const isGreetingOrTrivial =
      /^(hi|hello|hey|greetings|good\s+(morning|afternoon|evening)|thanks|thank\s+you|ping|test|who\s+are\s+you|help)[\.!\?\s]/i.test(input.query.trim()) ||
      /^(hi|hello|hey|ping|test)[\.!\?]*$/i.test(input.query.trim()) ||
      /system\s+status|operational\s+status|what\s+is\s+the\s+system\s+status/i.test(text);

    const isCodeOrEngineering = /code|react|typescript|javascript|python|sql|database|postgres|redis|\bapi\b|endpoint|backend|frontend|server|docker|graphql|bug|refactor|\berror\b|exception|ast|traverse/i.test(text);
    const isReasoningOrProof = /why|how\s+does|prove|proof|verify|audit|logic|analyze|root\s+cause|investigate|mathematical|formal\s+proof|causal|quickselect|time\s+complexity|median-of-medians|algorithm/i.test(text);
    const isPlanningOrExecution = /\bplan\b|schedule|roadmap|breakdown|subtask|milestone|gantt|timeline|deadline|backlog|prioritize|sprint/i.test(text);
    const isSystemsOrArchitecture = /architecture|systems?\s+design|throughput|latency|microservice|distributed|concurrency|scalability|trade-?off|distributed\s+lock|fencing\s+token|split-brain/i.test(text);
    const isRiskOrAdversarial = /\brisk\b|security|vulnerability|failure\s+mode|fmea|attack|threat|edge\s+case|stress\s+test/i.test(text);
    const isMarketOrWebSearch = /\bmarket\b|\btrend\b|industry|citation|benchmark|latest\s+news|competitor|external\s+source/i.test(text);
    const isMultimodal = (input.attachmentsCount && input.attachmentsCount > 0) || /diagram|pdf|screenshot|image|chart|schema\s+file/i.test(text);
    const isStrategicOrDialectic = Boolean(input.explicitSwarm) || /swarm|debate|dialectic|consensus|multi-model|comprehensive\s+audit|strategic\s+thesis|migrating\s+from/i.test(text);

    // Lightweight deterministic fast-path detection: simple requests must never reach Zenith.
    // Classifies as simple ONLY when no complexity signals exist — defaults to heavier tiers otherwise.
    const hasComplexitySignals =
      isCodeOrEngineering ||
      isReasoningOrProof ||
      isPlanningOrExecution ||
      isSystemsOrArchitecture ||
      isRiskOrAdversarial ||
      isMarketOrWebSearch ||
      isMultimodal ||
      isStrategicOrDialectic;

    const trimmedQuery = input.query.trim();
    // "how" splits two ways: measurement questions (how old/long/many) are
    // simple factual lookups; procedural/explanatory forms (how to, how does)
    // need reasoning and stay out of the fast path.
    const isFactualInterrogative =
      /^(what|who|when|where|which|whose|whom)\b/i.test(trimmedQuery) ||
      /^how\s+(old|long|many|much|far|tall|deep|wide|often|soon|large|big|fast|heavy|high|short|late|early)\b/i.test(trimmedQuery) ||
      /^(define|what\s+is\s+the\s+(meaning|definition)\s+of|meaning\s+of)\b/i.test(trimmedQuery);

    const isSimpleCalculation =
      /^\s*(what\s+is\s+|calculate\s+|compute\s+|evaluate\s+|solve\s+)?\d[\d\s+\-*/().%]*=?$/.test(trimmedQuery.toLowerCase()) &&
      /[+\-*/]/.test(trimmedQuery);

    const isSimpleDirectRequest =
      queryLength > 0 &&
      queryLength <= 160 &&
      !hasComplexitySignals &&
      (isGreetingOrTrivial || isFactualInterrogative || isSimpleCalculation);

    const detectedIntents: string[] = [];
    if (isGreetingOrTrivial) detectedIntents.push('conversational_direct');
    if (isCodeOrEngineering) detectedIntents.push('code_engineering');
    if (isReasoningOrProof) detectedIntents.push('logical_reasoning');
    if (isPlanningOrExecution) detectedIntents.push('planning_milestones');
    if (isSystemsOrArchitecture) detectedIntents.push('systems_architecture');
    if (isRiskOrAdversarial) detectedIntents.push('adversarial_risk');
    if (isMarketOrWebSearch) detectedIntents.push('web_intelligence');
    if (isMultimodal) detectedIntents.push('multimodal_inspection');
    if (isStrategicOrDialectic) detectedIntents.push('strategic_dialectic');

    // 2. Extract Required Capability Demands
    const capabilityDemands: CapabilityDemand = {};
    if (isSimpleDirectRequest) {
      capabilityDemands.synthesis = 60;
    } else {
      capabilityDemands.synthesis = 75;
      if (isReasoningOrProof) capabilityDemands.reasoning = 85;
      if (isCodeOrEngineering) capabilityDemands.coding = 85;
      if (isSystemsOrArchitecture) {
        capabilityDemands.coding = Math.max(capabilityDemands.coding || 0, 80);
        capabilityDemands.reasoning = Math.max(capabilityDemands.reasoning || 0, 80);
      }
      if (isPlanningOrExecution) capabilityDemands.planning = 85;
      if (isRiskOrAdversarial) capabilityDemands.critique = 85;
      if (isMarketOrWebSearch) capabilityDemands.retrieval = 85;
      if (isMultimodal) capabilityDemands.multimodal = 85;
      if (isStrategicOrDialectic) {
        capabilityDemands.critique = Math.max(capabilityDemands.critique || 0, 85);
        capabilityDemands.reasoning = Math.max(capabilityDemands.reasoning || 0, 85);
        capabilityDemands.synthesis = 95;
      }
    }

    // 3. Determine Routing Tier & Complexity Score
    let routingTier: RoutingTier = 'TIER_2_TACTICAL_PLANNING';
    let complexityScore = 5;
    let complexityBand: 'Direct' | 'Tactical' | 'Strategic DAG' = 'Tactical';

    if (isSimpleDirectRequest) {
      routingTier = 'TIER_1_DIRECT';
      complexityScore = 1;
      complexityBand = 'Direct';
      if (!detectedIntents.includes('conversational_direct')) detectedIntents.push('direct_answer');
    } else if (isStrategicOrDialectic || queryLength > 350 || (detectedIntents.length >= 4)) {
      routingTier = 'TIER_3_HIGH_STRATEGIC';
      complexityScore = Math.min(10, 7 + Math.floor(detectedIntents.length / 2));
      complexityBand = 'Strategic DAG';
    } else {
      routingTier = 'TIER_2_TACTICAL_PLANNING';
      complexityScore = Math.min(6, 3 + Math.floor(detectedIntents.length / 1.5));
      complexityBand = 'Tactical';
    }

    // 4. Capability-Based Sparse Selection (Greedy Minimum Set Cover)
    const allExpertIds = Object.keys(EXPERT_REGISTRY) as ExpertId[];
    const demandKeys = Object.keys(capabilityDemands) as CapabilityType[];
    const coveredCapabilities: Record<CapabilityType, number> = {
      reasoning: 0,
      planning: 0,
      coding: 0,
      visualization: 0,
      critique: 0,
      synthesis: 0,
      retrieval: 0,
      multimodal: 0,
    };

    const selectedExperts: ExpertId[] = [];
    const expertScores: Record<ExpertId, number> = {} as any;

    // Calculate baseline fitness scores for all experts
    for (const expId of allExpertIds) {
      const exp = EXPERT_REGISTRY[expId];
      let fit = 0;
      for (const cap of demandKeys) {
        const requiredVal = capabilityDemands[cap] || 0;
        const expertVal = exp.capabilities[cap] || 0;
        if (expertVal >= requiredVal) {
          fit += expertVal;
        } else {
          fit += expertVal * 0.5;
        }
      }
      expertScores[expId] = fit;
    }

    // Selection loop: Select smallest set capable of covering the task
    if (routingTier === 'TIER_1_DIRECT') {
      selectedExperts.push('zenith');
    } else {
      // Must include zenith as default coordinator
      selectedExperts.push('zenith');
      for (const cap of demandKeys) {
        coveredCapabilities[cap] = Math.max(coveredCapabilities[cap], EXPERT_REGISTRY.zenith.capabilities[cap]);
      }

      // Check specific intent-to-expert affinities for high precision
      const priorityQueue: ExpertId[] = [];
      if (isReasoningOrProof && !selectedExperts.includes('vega')) priorityQueue.push('vega');
      if (isSystemsOrArchitecture && !selectedExperts.includes('kepler')) priorityQueue.push('kepler');
      if (isCodeOrEngineering && !selectedExperts.includes('forge')) priorityQueue.push('forge');
      if (isPlanningOrExecution && !selectedExperts.includes('orbit')) priorityQueue.push('orbit');
      if (isRiskOrAdversarial && !selectedExperts.includes('perihelion')) priorityQueue.push('perihelion');
      if (isStrategicOrDialectic) {
        if (!selectedExperts.includes('aphelion')) priorityQueue.push('aphelion');
        if (!selectedExperts.includes('perihelion')) priorityQueue.push('perihelion');
        if (!selectedExperts.includes('convergence')) priorityQueue.push('convergence');
      }
      if (isMarketOrWebSearch && !selectedExperts.includes('telescope')) priorityQueue.push('telescope');
      if (isMultimodal) {
        if (!selectedExperts.includes('prism')) priorityQueue.push('prism');
        if (!selectedExperts.includes('iris')) priorityQueue.push('iris');
        if (!selectedExperts.includes('spectra')) priorityQueue.push('spectra');
      }

      for (const expert of priorityQueue) {
        if (!selectedExperts.includes(expert)) {
          selectedExperts.push(expert);
          for (const cap of demandKeys) {
            coveredCapabilities[cap] = Math.max(coveredCapabilities[cap], EXPERT_REGISTRY[expert].capabilities[cap]);
          }
        }
      }

      // Greedily fill any remaining un-covered capability demands
      let iterations = 0;
      while (iterations < 6) {
        iterations++;
        const uncovered = demandKeys.filter(
          (cap) => coveredCapabilities[cap] < (capabilityDemands[cap] || 0)
        );
        if (uncovered.length === 0) break; // All demands covered!

        // Find expert providing highest marginal gain on uncovered capabilities
        let bestExp: ExpertId | null = null;
        let bestGain = 0;

        for (const expId of allExpertIds) {
          if (selectedExperts.includes(expId)) continue;
          const exp = EXPERT_REGISTRY[expId];
          let gain = 0;
          for (const cap of uncovered) {
            const expVal = exp.capabilities[cap] || 0;
            if (expVal > coveredCapabilities[cap]) {
              gain += expVal - coveredCapabilities[cap];
            }
          }
          if (gain > bestGain) {
            bestGain = gain;
            bestExp = expId;
          }
        }

        if (bestExp && bestGain > 15) {
          selectedExperts.push(bestExp);
          for (const cap of demandKeys) {
            coveredCapabilities[cap] = Math.max(coveredCapabilities[cap], EXPERT_REGISTRY[bestExp].capabilities[cap]);
          }
        } else {
          break;
        }
      }

      // Expand expert set if coverage is insufficient
      const totalDemand = demandKeys.reduce((acc, cap) => acc + (capabilityDemands[cap] || 0), 0);
      const totalCovered = demandKeys.reduce((acc, cap) => acc + Math.min(capabilityDemands[cap] || 0, coveredCapabilities[cap]), 0);
      const coverageRatio = totalDemand > 0 ? totalCovered / totalDemand : 1;

      if (coverageRatio < 0.8 && selectedExperts.length < 5) {
        // Find remaining highest general reasoning/synthesis expert
        const remaining = allExpertIds
          .filter((id) => !selectedExperts.includes(id))
          .sort((a, b) => expertScores[b] - expertScores[a]);
        if (remaining.length > 0) {
          selectedExperts.push(remaining[0]);
        }
      }
    }

    // 5. Calculate Normalized Gating Weights
    const gatingWeights: Record<ExpertId, number> = {} as any;
    for (const expId of allExpertIds) {
      gatingWeights[expId] = selectedExperts.includes(expId)
        ? Number((1 / selectedExperts.length).toFixed(3))
        : 0.01;
    }
    const weightSum = Object.values(gatingWeights).reduce((a, b) => a + b, 0);
    for (const expId of allExpertIds) {
      gatingWeights[expId] = Number((gatingWeights[expId] / weightSum).toFixed(3));
    }

    // Calculate Coverage Score (0-100)
    let totalScore = 0;
    for (const cap of demandKeys) {
      const needed = capabilityDemands[cap] || 0;
      const actual = coveredCapabilities[cap] || 0;
      totalScore += needed > 0 ? Math.min(100, (actual / needed) * 100) : 100;
    }
    const coverageScore = demandKeys.length > 0 ? Math.round(totalScore / demandKeys.length) : 100;

    // 6. Construct Atomic Quanta DAG with Explicit Dependencies
    const quantas: Quanta[] = [];
    const executionPlan: DAGExecutionBatch[] = [];

    if (routingTier === 'TIER_1_DIRECT') {
      quantas.push({
        quantaId: 'Q1-DIRECT-SYNTHESIS',
        label: 'Direct Problem Resolution',
        category: 'synthesis',
        assignedExpert: 'zenith',
        executionMode: 'sequential',
        dependencies: [],
        complexityContribution: 1,
        promptSnippet: input.query,
        requiredCapability: 'synthesis',
        minimumCapabilityScore: 60,
      });

      executionPlan.push({
        batchNumber: 1,
        quantas: ['Q1-DIRECT-SYNTHESIS'],
        executionMode: 'sequential',
      });
    } else if (routingTier === 'TIER_2_TACTICAL_PLANNING') {
      const parentQuantas: string[] = [];

      if (selectedExperts.includes('vega')) {
        const qId = 'Q1-REASONING-AUDIT';
        quantas.push({
          quantaId: qId,
          label: 'Technical Logic & Empirical Verification',
          category: 'technical_logic',
          assignedExpert: 'vega',
          executionMode: 'parallel',
          dependencies: [],
          complexityContribution: 2,
          promptSnippet: `Analyze root logical principles, constraints, and mathematical invariants for: "${input.query}"`,
          requiredCapability: 'reasoning',
          minimumCapabilityScore: 80,
        });
        parentQuantas.push(qId);
      }

      if (selectedExperts.includes('kepler') || selectedExperts.includes('forge')) {
        const assigned = selectedExperts.includes('forge') ? 'forge' : 'kepler';
        const qId = 'Q2-SYSTEMS-TRADE-OFFS';
        quantas.push({
          quantaId: qId,
          label: 'Architectural & Systems Feasibility Check',
          category: 'feasibility_systems',
          assignedExpert: assigned,
          executionMode: 'parallel',
          dependencies: [],
          complexityContribution: 2,
          promptSnippet: `Evaluate architectural implementation, concurrency, and performance trade-offs for: "${input.query}"`,
          requiredCapability: 'coding',
          minimumCapabilityScore: 80,
        });
        parentQuantas.push(qId);
      }

      if (selectedExperts.includes('orbit')) {
        const qId = 'Q3-ACTION-TRAJECTORY';
        quantas.push({
          quantaId: qId,
          label: 'Tactical Milestones & Action Plan',
          category: 'action_trajectory',
          assignedExpert: 'orbit',
          executionMode: 'parallel',
          dependencies: [],
          complexityContribution: 2,
          promptSnippet: `Decompose into milestone steps, task dependencies, and timeline trajectory for: "${input.query}"`,
          requiredCapability: 'planning',
          minimumCapabilityScore: 80,
        });
        parentQuantas.push(qId);
      }

      if (selectedExperts.includes('perihelion')) {
        const qId = 'Q4-RISK-AUDIT';
        quantas.push({
          quantaId: qId,
          label: 'Adversarial Risk Audit',
          category: 'risk_audit',
          assignedExpert: 'perihelion',
          executionMode: 'parallel',
          dependencies: [],
          complexityContribution: 2,
          promptSnippet: `Identify failure modes, security risks, and edge cases for: "${input.query}"`,
          requiredCapability: 'critique',
          minimumCapabilityScore: 80,
        });
        parentQuantas.push(qId);
      }

      // Final Zenith synthesis quanta dependent on upstream specialist results
      const synthId = 'Q-SYNTHESIS';
      quantas.push({
        quantaId: synthId,
        label: 'Zenith Strategic Synthesis',
        category: 'synthesis',
        assignedExpert: 'zenith',
        executionMode: 'sequential',
        dependencies: parentQuantas,
        complexityContribution: 2,
        promptSnippet: `Synthesize expert findings into a definitive, unified solution for: "${input.query}"`,
        requiredCapability: 'synthesis',
        minimumCapabilityScore: 85,
      });

      executionPlan.push({
        batchNumber: 1,
        quantas: parentQuantas,
        executionMode: 'parallel',
      });
      executionPlan.push({
        batchNumber: 2,
        quantas: [synthId],
        executionMode: 'sequential',
      });
    } else {
      // TIER 3: Multi-Vector Quanta Swarm
      const rootQuantas: string[] = [];

      const q1 = 'Q1-APHELION-THESIS';
      quantas.push({
        quantaId: q1,
        label: 'Affirmative Value Thesis & Upside Multipliers',
        category: 'fact_finding',
        assignedExpert: 'aphelion',
        executionMode: 'parallel',
        dependencies: [],
        complexityContribution: 2,
        promptSnippet: `Construct growth upside thesis and value multipliers for: "${input.query}"`,
        requiredCapability: 'reasoning',
      });
      rootQuantas.push(q1);

      const q2 = 'Q2-PERIHELION-AUDIT';
      quantas.push({
        quantaId: q2,
        label: 'Adversarial Risk Audit & Vulnerability Stress-Test',
        category: 'risk_audit',
        assignedExpert: 'perihelion',
        executionMode: 'parallel',
        dependencies: [],
        complexityContribution: 2,
        promptSnippet: `Audit edge-case failure modes and tail risks for: "${input.query}"`,
        requiredCapability: 'critique',
      });
      rootQuantas.push(q2);

      const q3 = 'Q3-VEGA-LOGIC';
      quantas.push({
        quantaId: q3,
        label: 'Deep Reasoning & Formal Verification',
        category: 'technical_logic',
        assignedExpert: 'vega',
        executionMode: 'parallel',
        dependencies: [],
        complexityContribution: 2,
        promptSnippet: `Perform empirical proof and algorithmic logic verification for: "${input.query}"`,
        requiredCapability: 'reasoning',
      });
      rootQuantas.push(q3);

      // Downstream node: Kepler depends ONLY on Aphelion + Perihelion
      const q4 = 'Q4-KEPLER-FEASIBILITY';
      quantas.push({
        quantaId: q4,
        label: 'Systems Engineering & Implementation Costs',
        category: 'feasibility_systems',
        assignedExpert: 'kepler',
        executionMode: 'parallel',
        dependencies: [q1, q2],
        complexityContribution: 2,
        promptSnippet: `Evaluate systems architecture trade-offs given thesis and risk audit.`,
        requiredCapability: 'coding',
      });

      // Downstream node: Orbit depends ONLY on Vega
      const q5 = 'Q5-ORBIT-ROADMAP';
      quantas.push({
        quantaId: q5,
        label: 'Gantt Trajectory & Execution Tree',
        category: 'action_trajectory',
        assignedExpert: 'orbit',
        executionMode: 'parallel',
        dependencies: [q3],
        complexityContribution: 2,
        promptSnippet: `Map milestone dependencies and concrete task tree based on technical reasoning.`,
        requiredCapability: 'planning',
      });

      // Convergence depends on intermediate results
      const q6 = 'Q6-CONVERGENCE-NOVA';
      quantas.push({
        quantaId: q6,
        label: 'Dialectic Consensus & Executive Directive',
        category: 'synthesis',
        assignedExpert: 'convergence',
        executionMode: 'sequential',
        dependencies: [q1, q2, q3, q4, q5],
        complexityContribution: 3,
        promptSnippet: `Synthesize final consensus verdict, resolving all tensions between thesis and critique.`,
        requiredCapability: 'synthesis',
      });

      executionPlan.push({ batchNumber: 1, quantas: rootQuantas, executionMode: 'parallel' });
      executionPlan.push({ batchNumber: 2, quantas: [q4, q5], executionMode: 'parallel' });
      executionPlan.push({ batchNumber: 3, quantas: [q6], executionMode: 'sequential' });
    }

    const reasoning = `Routed to ${routingTier} (Score: ${complexityScore}/10, Capability Coverage: ${coverageScore}%) activating ${selectedExperts.length} expert nodes [${selectedExperts.map(e => EXPERT_REGISTRY[e]?.name || e).join(', ')}] across ${quantas.length} DAG quantas.`;

    return {
      routingTier,
      confidence: Number((coverageScore / 100).toFixed(2)),
      complexityScore,
      complexityBand,
      detectedIntents,
      capabilityDemands,
      gatingWeights,
      selectedExperts,
      coverageScore,
      quantas,
      executionPlan,
      reasoning,
    };
  }
}
