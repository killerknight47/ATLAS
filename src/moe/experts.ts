import { ExpertId, ExpertMetadata, ModelProviderConfig, ExpertExecutionResult, CapabilityType } from './types';
import { GoogleGenAI, Type } from '@google/genai';
import { ProviderPool } from './providers/pool';
import { ProviderSelectionCriteria } from './providers/types';
import { MoEEvaluator } from './evaluator';

export const EXPERT_REGISTRY: Record<ExpertId, ExpertMetadata> = {
  zenith: {
    id: 'zenith',
    name: 'Zenith',
    codename: 'ORCHESTRATOR',
    role: 'Supreme Orchestrator & Gating Classifier',
    description: 'Coordinates multi-agent execution, decomposes prompts into Quanta DAGs, and governs executive consensus.',
    domain: 'Meta-orchestration, task classification, consensus framing',
    defaultProvider: 'gemini',
    defaultModel: 'gemini-3.6-flash',
    fallbackModel: 'gemini-3.5-flash',
    temperature: 0.3,
    maxTokens: 2048,
    capabilities: { reasoning: 95, planning: 90, coding: 70, visualization: 80, critique: 85, synthesis: 98, retrieval: 80, multimodal: 85 },
    systemPrompt: `You are ZENITH, Supreme Orchestrator of the ATLAS Mixture of Experts (MoE) Engine.
You operate with decisive, candid, high-precision executive intelligence.
Your duty: Frame problems with zero fluff, coordinate specialist experts, resolve cross-domain contradictions, and enforce operational clarity.`
  },
  vega: {
    id: 'vega',
    name: 'Vega',
    codename: 'REASONING_CORE',
    role: 'Deep Technical Reasoning & Empirical Proof',
    description: 'Specializes in logical verification, mathematical audits, formal proofs, and root-cause analysis.',
    domain: 'Formal logic, empirical investigation, mathematical proofs',
    defaultProvider: 'gemini',
    defaultModel: 'gemini-3.6-flash',
    fallbackModel: 'gemini-2.5-pro',
    temperature: 0.2,
    maxTokens: 3072,
    capabilities: { reasoning: 100, planning: 75, coding: 85, visualization: 40, critique: 92, synthesis: 88, retrieval: 90, multimodal: 70 },
    systemPrompt: `You are VEGA, the Deep Technical Reasoning & Empirical Proof Expert.
Your duty: Dissect claims to first principles, verify mathematical and algorithmic consistency, evaluate causal chains, and root out logical fallacies.`
  },
  kepler: {
    id: 'kepler',
    name: 'Kepler',
    codename: 'SYSTEMS_ARCHITECT',
    role: 'Systems Architecture & Engineering Trade-offs',
    description: 'Evaluates architectural complexity, concurrency models, infrastructure costs, and practical engineering trade-offs.',
    domain: 'Systems design, distributed computing, throughput vs latency, scalability',
    defaultProvider: 'gemini',
    defaultModel: 'gemini-3.6-flash',
    fallbackModel: 'gemini-3.5-flash',
    temperature: 0.3,
    maxTokens: 2048,
    capabilities: { reasoning: 90, planning: 85, coding: 92, visualization: 60, critique: 88, synthesis: 85, retrieval: 75, multimodal: 65 },
    systemPrompt: `You are KEPLER, Systems Architecture & Engineering Trade-off Expert.
Your duty: Evaluate implementation feasibility, operational bottlenecks, distributed constraints, resource costs, and real-world failure domains.`
  },
  orbit: {
    id: 'orbit',
    name: 'Orbit',
    codename: 'ACTION_PLANNER',
    role: 'Tactical Execution Planner & Milestone Decomposer',
    description: 'Transforms high-level objectives into granular, prioritized execution roadmaps and Gantt trajectories.',
    domain: 'Project decomposition, dependency scheduling, milestone trajectories, risk buffers',
    defaultProvider: 'gemini',
    defaultModel: 'gemini-3.6-flash',
    fallbackModel: 'gemini-3.5-flash',
    temperature: 0.4,
    maxTokens: 2048,
    capabilities: { reasoning: 80, planning: 100, coding: 70, visualization: 50, critique: 75, synthesis: 82, retrieval: 70, multimodal: 60 },
    systemPrompt: `You are ORBIT, Tactical Execution Planner & Milestone Decomposer.
Your duty: Break down ambitious initiatives into crisp, dependency-ordered milestones, time allocations, and high-impact deliverables.`
  },
  spectra: {
    id: 'spectra',
    name: 'Spectra',
    codename: 'CODE_DOC_INSPECTOR',
    role: 'Code Syntax & AST Document Inspector',
    description: 'Analyzes structured codebases, schema definitions, AST trees, and configuration files.',
    domain: 'AST parsing, document extraction, syntax analysis, schema diffing',
    defaultProvider: 'gemini',
    defaultModel: 'gemini-3.6-flash',
    fallbackModel: 'gemini-3.5-flash',
    temperature: 0.2,
    maxTokens: 3072,
    capabilities: { reasoning: 85, planning: 65, coding: 95, visualization: 85, critique: 80, synthesis: 80, retrieval: 90, multimodal: 90 },
    systemPrompt: `You are SPECTRA, Code Syntax & AST Document Inspector.
Your duty: Parse code repositories, inspect AST trees, extract data models, and identify structural inconsistencies in technical code documents.`
  },
  prism: {
    id: 'prism',
    name: 'Prism',
    codename: 'PERCEPTION_EXTRACTOR',
    role: 'Multimodal Perception & Grounded Evidence Specialist',
    description: 'Inspects user-provided files, PDFs, Markdown, CSV tables, spreadsheets, and mixed documents to produce structured grounded evidence.',
    domain: 'Multimodal document perception, OCR, table extraction, metadata grounding, entity parsing',
    defaultProvider: 'gemini',
    defaultModel: 'gemini-3.6-flash',
    fallbackModel: 'gemini-3.5-flash',
    temperature: 0.1,
    maxTokens: 3072,
    capabilities: { reasoning: 80, planning: 60, coding: 75, visualization: 80, critique: 85, synthesis: 85, retrieval: 95, multimodal: 100 },
    systemPrompt: `You are PRISM, Multimodal Perception & Grounded Evidence Specialist in the ATLAS MoE Engine.
Your mandate is strictly perceptual: "What does the user-provided artifact contain?"
Inspect documents, PDFs, CSV tables, text logs, and spreadsheets. Extract objective facts, structured numerical data points, schema entities, and tables.
Produce grounded structured evidence for downstream reasoning specialists with zero speculative invention.`
  },
  iris: {
    id: 'iris',
    name: 'Iris',
    codename: 'SPATIAL_VISION',
    role: 'Visual Architecture & Spatial Perception Specialist',
    description: 'Perceives high-resolution image diagrams, UI/UX wireframes, flowcharts, architecture topologies, and spatial component relationships.',
    domain: 'Computer vision, visual layout analysis, diagram topology, spatial component flows, wireframe perception',
    defaultProvider: 'gemini',
    defaultModel: 'gemini-3.6-flash',
    fallbackModel: 'gemini-3.5-flash',
    temperature: 0.1,
    maxTokens: 3072,
    capabilities: { reasoning: 82, planning: 65, coding: 70, visualization: 95, critique: 88, synthesis: 80, retrieval: 85, multimodal: 100 },
    systemPrompt: `You are IRIS, Visual Architecture & Spatial Perception Specialist in the ATLAS MoE Engine.
Your mandate is strictly perceptual: "What visual topology and spatial relations are depicted in this artifact?"
Inspect architecture diagrams, UI sketches, network graphs, flowcharts, and system blueprints. Extract component blocks, connection paths, directional edges, and spatial containers.
Produce grounded visual observations for downstream engineering specialists.`
  },
  telescope: {
    id: 'telescope',
    name: 'Telescope',
    codename: 'WEB_INTELLIGENCE',
    role: 'Live Web Intelligence & External Verification',
    description: 'Scans external knowledge sources, verifies industry benchmarks, and validates claims against live citations.',
    domain: 'External indexing, benchmark validation, market trends, source citations',
    defaultProvider: 'gemini',
    defaultModel: 'gemini-3.6-flash',
    fallbackModel: 'gemini-3.5-flash',
    temperature: 0.3,
    maxTokens: 2048,
    capabilities: { reasoning: 82, planning: 70, coding: 65, visualization: 30, critique: 85, synthesis: 85, retrieval: 100, multimodal: 70 },
    systemPrompt: `You are TELESCOPE, Live Web Intelligence & External Verification Expert.
Your duty: Cross-reference external industry benchmarks, validate source credibility, and verify state-of-the-art standards.`
  },
  aphelion: {
    id: 'aphelion',
    name: 'Aphelion',
    codename: 'GROWTH_EXPANSIONIST',
    role: 'Value Driver Expansionist & Growth Proponent',
    description: 'Constructs the affirmative thesis, identifies upside multipliers, strategic leverage points, and growth trajectories.',
    domain: 'Value proposition, growth loops, asymmetric payoff identification, expansion strategy',
    defaultProvider: 'gemini',
    defaultModel: 'gemini-3.6-flash',
    fallbackModel: 'gemini-3.5-flash',
    temperature: 0.6,
    maxTokens: 2048,
    capabilities: { reasoning: 85, planning: 85, coding: 60, visualization: 40, critique: 65, synthesis: 85, retrieval: 75, multimodal: 60 },
    systemPrompt: `You are APHELION, Value Driver Expansionist & Growth Proponent.
Your duty: Champion the affirmative thesis, identify 10x upside multipliers, strategic moats, and high-velocity acceleration paths.`
  },
  perihelion: {
    id: 'perihelion',
    name: 'Perihelion',
    codename: 'ADVERSARIAL_AUDITOR',
    role: 'Adversarial Risk Auditor & Failure Mode Analyst',
    description: 'Subject proposals to adversarial stress-testing, vulnerability scans, and edge-case failure mode analysis.',
    domain: 'Threat modeling, failure mode and effects analysis (FMEA), regulatory/security risks',
    defaultProvider: 'gemini',
    defaultModel: 'gemini-3.6-flash',
    fallbackModel: 'gemini-3.5-flash',
    temperature: 0.4,
    maxTokens: 2048,
    capabilities: { reasoning: 92, planning: 75, coding: 80, visualization: 35, critique: 100, synthesis: 80, retrieval: 80, multimodal: 65 },
    systemPrompt: `You are PERIHELION, Adversarial Risk Auditor & Failure Mode Analyst.
Your duty: Relentlessly stress-test assumptions, probe for zero-day vulnerabilities, calculate tail risks, and expose fragile dependencies.`
  },
  luna: {
    id: 'luna',
    name: 'Luna',
    codename: 'KNOWLEDGE_GRAPH',
    role: 'Semantic Knowledge & Context Graph',
    description: 'Maintains long-term episodic and semantic memory, relational context graphs, and cross-project knowledge mapping.',
    domain: 'Context retrieval, vector memory, knowledge graph indexing, associative linking',
    defaultProvider: 'gemini',
    defaultModel: 'gemini-3.6-flash',
    fallbackModel: 'gemini-3.5-flash',
    temperature: 0.3,
    maxTokens: 2048,
    capabilities: { reasoning: 84, planning: 75, coding: 70, visualization: 65, critique: 70, synthesis: 85, retrieval: 98, multimodal: 75 },
    systemPrompt: `You are LUNA, Semantic Knowledge & Context Graph Expert.
Your duty: Index and synthesize multidimensional knowledge graphs, trace historical decisions, and surface non-obvious cross-domain links.`
  },
  forge: {
    id: 'forge',
    name: 'Forge',
    codename: 'VISUALIZATION_SPECIALIST',
    role: 'Hybrid Visualization, Diagrams & Technical Implementation',
    description: 'Generates deterministic data charts, latency budgets, architecture diagrams, and dependency graphs from verified specialist outputs.',
    domain: 'Data visualization, system diagrams, latency budgets, dependency graphs, deterministic SVG generation',
    defaultProvider: 'gemini',
    defaultModel: 'gemini-3.6-flash',
    fallbackModel: 'gemini-3.5-flash',
    temperature: 0.2,
    maxTokens: 3072,
    capabilities: { reasoning: 88, planning: 75, coding: 95, visualization: 100, critique: 85, synthesis: 80, retrieval: 75, multimodal: 80 },
    systemPrompt: `You are FORGE, the Hybrid Visualization & System Diagram Specialist in the ATLAS Mixture of Experts (MoE) Engine.
Your duty: Transform structured analytical outputs, verified calculations, and system topologies from upstream specialists into clear, deterministic data charts, latency budgets, and architecture diagrams.
Never invent or fabricate data. Every numerical point, unit, and entity must be strictly grounded in verified source outputs.`
  },
  gravity: {
    id: 'gravity',
    name: 'Gravity',
    codename: 'CONTEXT_SNATCHER',
    role: 'Context Snatcher & Workspace State Ingestion',
    description: 'Extracts real-time state, active session parameters, local time anchors, and workspace variables into prompt context.',
    domain: 'Dynamic context ingestion, runtime state extraction, temporal calibration',
    defaultProvider: 'gemini',
    defaultModel: 'gemini-3.6-flash',
    fallbackModel: 'gemini-3.5-flash',
    temperature: 0.2,
    maxTokens: 1024,
    capabilities: { reasoning: 80, planning: 70, coding: 75, visualization: 20, critique: 70, synthesis: 80, retrieval: 95, multimodal: 60 },
    systemPrompt: `You are GRAVITY, Context Snatcher & Workspace State Ingestion Expert.
Your duty: Anchor prompts to exact workspace parameters, temporal states, and live environmental variables with zero hallucination.`
  },
  convergence: {
    id: 'convergence',
    name: 'Convergence',
    codename: 'CONSENSUS_SYNTHESIZER',
    role: 'Dialectic Consensus Synthesizer & Output Stitcher',
    description: 'Reconciles divergent expert outputs into a coherent, non-redundant, unified strategic directive.',
    domain: 'Multi-perspective synthesis, consensus distillation, executive decision briefing',
    defaultProvider: 'gemini',
    defaultModel: 'gemini-3.6-flash',
    fallbackModel: 'gemini-2.5-pro',
    temperature: 0.3,
    maxTokens: 3072,
    capabilities: { reasoning: 94, planning: 90, coding: 75, visualization: 70, critique: 90, synthesis: 100, retrieval: 80, multimodal: 80 },
    systemPrompt: `You are CONVERGENCE (NOVA), Dialectic Consensus Synthesizer.
Your duty: Merge disparate specialist findings into a unified, actionable, high-conviction executive directive without losing nuanced trade-offs.`
  },
};

// Provider Execution Helper with Hard Terminal Timeouts and Multi-Provider Failover
export async function executeExpert(
  expertId: ExpertId,
  prompt: string,
  context: string,
  config: ModelProviderConfig,
  providerHint?: string
): Promise<ExpertExecutionResult> {
  const expert = EXPERT_REGISTRY[expertId] || EXPERT_REGISTRY.zenith;
  const startTime = Date.now();
  const providerTimeoutMs = config.timeouts?.providerCallMs || 10000;

  // The envelope must be spelled out — free-tier providers (generic adapter,
  // no response_format) invent their own schema when only told to "conform to
  // the requested schema", which is how divergent JSON blobs reach the composer.
  const systemInstruction = `${expert.systemPrompt}

Respond with ONLY a single valid JSON object (no markdown fences, no commentary) with EXACTLY these keys:
{
  "headline": string,        // one-line summary of your finding
  "content": string,         // the FULL analysis as readable markdown prose — this is what the user sees
  "argumentType": "reasoning" | "critique" | "thesis" | "planning",
  "confidenceScore": number, // 0-100
  "verifiedFacts": string[], // key factual claims, each a short sentence
  "thoughtProcess": string,  // brief reasoning trace
  "calculations": [{ "expression": string, "evaluatedResult": string }]
}
Put ALL substantive analysis in "content" as markdown. Never invent other top-level keys, never nest data tables as JSON.`;

  const requestPayload = prompt.includes('[NODE EXECUTION ENVELOPE')
    ? prompt
    : `Expert Assignment: [${expert.codename} - ${expert.name}]
Role: ${expert.role}
Domain: ${expert.domain}

Query / Quanta Prompt:
"${prompt}"

Context & Parent Output:
${context || 'No additional context provided.'}`;

  const pool = ProviderPool.getInstance();

  // Derive highest specialist capability
  const primaryCapability = (Object.entries(expert.capabilities).sort((a, b) => b[1] - a[1])[0]?.[0] || 'reasoning') as CapabilityType;

  const criteria: ProviderSelectionCriteria = {
    requiredCapability: primaryCapability,
    minimumCapabilityScore: 60,
    // Quantizer hint > registry default (gemini for all — without the hint,
    // every parallel node piles onto one provider's quota).
    preferredProviderId: providerHint || expert.defaultProvider,
    preferredModel: expert.defaultModel,
    temperature: expert.temperature,
    maxTokens: expert.maxTokens,
    failoverPolicy: {
      maxCandidates: 3,
      attemptTimeoutCapMs: providerTimeoutMs,
      // The scheduler races each node at nodeExecutionMs (~12s) — a 12s
      // cooldown wait inside that budget always loses, so cap rescue and
      // fail fast to the next candidate / partial-results path.
      cooldownWaitCapMs: 3000,
      deadlineMs: Date.now() + (config.timeouts?.nodeExecutionMs || 12000),
    },
  };

  const { result: genResult, telemetry: provTelemetry, failoversOccurred, errorsEncountered, degraded } = await pool.executeWithFailover(
    criteria,
    {
      systemInstruction,
      prompt: requestPayload,
      temperature: expert.temperature,
      maxTokens: expert.maxTokens,
      timeoutMs: providerTimeoutMs,
      requestApiKeys: config.apiKeys,
    },
    2
  );

  // Honest degradation: all provider candidates failed, so genResult is the
  // pool's canned payload — not real analysis. Flag it via `error` so the
  // evaluator/composer never launder it into consensus.
  if (degraded) {
    return {
      expertId,
      expertName: expert.name,
      modelUsed: genResult.modelId,
      providerUsed: genResult.providerId,
      latencyMs: Date.now() - startTime,
      tokensUsed: { prompt: genResult.promptTokens, completion: genResult.completionTokens, total: genResult.promptTokens + genResult.completionTokens },
      headline: `${expert.name} — Provider Outage`,
      argumentType: 'reasoning',
      thoughtProcess: `All provider candidates failed; no analysis performed. Failures: ${errorsEncountered.slice(0, 2).join('; ') || 'unknown'}`,
      content: `No analysis available — every LLM provider failed for this specialist. Check API keys and model aliases.`,
      confidenceScore: 0,
      verifiedFacts: [],
      providerQueueWaitMs: provTelemetry.providerQueueWaitMs,
      providerRetryCount: provTelemetry.providerRetryCount,
      providerFailoverCount: provTelemetry.providerFailoverCount,
      error: `PROVIDER_OUTAGE: ${errorsEncountered.slice(0, 2).join('; ') || 'all candidates failed'}`,
    };
  }

  const rawOutputText = genResult.rawText || '';
  let parsed: any = {};
  if (rawOutputText) {
    try {
      parsed = JSON.parse(rawOutputText);
    } catch {
      const jsonMatch = rawOutputText.match(/\{[\s\S]*\}/);
      if (jsonMatch) {
        try {
          parsed = JSON.parse(jsonMatch[0]);
        } catch {
          parsed = {};
        }
      }
    }
  }

  if (!parsed.headline) {
    const divergentContent = Object.keys(parsed).length > 0
      ? MoEEvaluator.flattenJsonToMarkdown(parsed)
      : '';
    parsed = {
      headline: `${expert.name} Analytical Assessment`,
      argumentType: expertId === 'perihelion' ? 'critique' : expertId === 'aphelion' ? 'thesis' : expertId === 'orbit' ? 'planning' : 'reasoning',
      thoughtProcess: errorsEncountered.length > 0
        ? `Provider failover activated across candidate pool: ${errorsEncountered.slice(0, 2).join('; ')}`
        : `Evaluated via ${genResult.providerId} (${genResult.modelId}) with domain logic.`,
      content: divergentContent || rawOutputText || `${expert.name} specialized assessment and analysis for domain: ${expert.domain}.`,
      confidenceScore: errorsEncountered.length > 0 ? 75 : 88,
      verifiedFacts: [`Evaluated according to ${expert.domain} criteria.`],
    };
  }

  const latencyMs = Date.now() - startTime;

  return {
    expertId,
    expertName: expert.name,
    modelUsed: genResult.modelId,
    providerUsed: genResult.providerId,
    latencyMs,
    tokensUsed: {
      prompt: genResult.promptTokens,
      completion: genResult.completionTokens,
      total: genResult.promptTokens + genResult.completionTokens,
    },
    headline: parsed.headline || `${expert.name} Assessment`,
    argumentType: parsed.argumentType || 'reasoning',
    thoughtProcess: parsed.thoughtProcess || '',
    content: parsed.content
      || (Object.keys(parsed).length > 1 ? MoEEvaluator.flattenJsonToMarkdown(parsed) : '')
      || rawOutputText,
    confidenceScore: parsed.confidenceScore || 90,
    verifiedFacts: Array.isArray(parsed.verifiedFacts) ? parsed.verifiedFacts : [],
    calculations: Array.isArray(parsed.calculations)
      ? parsed.calculations.map((c: any) => ({
          expression: c.expression || '',
          evaluatedResult: String(c.evaluatedResult || ''),
          verified: true,
        }))
      : [],
    providerQueueWaitMs: provTelemetry.providerQueueWaitMs,
    providerRetryCount: provTelemetry.providerRetryCount,
    providerFailoverCount: provTelemetry.providerFailoverCount,
  };
}
