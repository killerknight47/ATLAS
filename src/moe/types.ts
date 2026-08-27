import { ForgeVisualizationOutput, SVGArtifact } from './visualization/types';
export * from './multimodal/types';
import { MultimodalAttachment, ExtractedEvidence } from './multimodal/types';

export type ExpertId =
  | 'zenith'       // Supreme Orchestrator & Gating Classifier
  | 'vega'         // Deep Technical Reasoning & Empirical Proof
  | 'kepler'       // Systems Architecture & Engineering Trade-offs
  | 'orbit'        // Tactical Execution Planner & Milestone Decomposer
  | 'spectra'      // Multimodal & Code/Document Inspector
  | 'prism'        // Multimodal Perception & Grounded Evidence Specialist (Docs/PDFs/Tables)
  | 'iris'         // Visual Architecture & Spatial Perception Specialist (Diagrams/Wireframes/Flows)
  | 'telescope'    // Live Web Intelligence & External Verification
  | 'aphelion'     // Value Driver Expansionist & Growth Proponent
  | 'perihelion'   // Adversarial Risk Auditor & Failure Mode Analyst
  | 'luna'         // Semantic Knowledge & Context Graph
  | 'forge'        // Code Synthesis & Technical Implementation
  | 'gravity'      // Context Snatcher & Workspace State Ingestion
  | 'convergence'; // Dialectic Consensus Synthesizer & Output Stitcher

export type RoutingTier =
  | 'TIER_1_DIRECT'            // Single expert / low-intensity direct pass
  | 'TIER_2_TACTICAL_PLANNING'  // Focused panel of 2-4 tactical experts
  | 'TIER_3_HIGH_STRATEGIC';    // Full parallel/sequential Quanta DAG swarm

export type ModelProvider =
  | 'gemini'
  | 'groq'
  | 'openrouter'
  | 'openai' // canonical OpenAI-compatible adapter
  | 'cloudflare'
  | 'openai-compatible'; // user-added custom OpenAI-compatible provider

/**
 * User account tier. The model pool maps a model's relative strength (its
 * scored capabilities) according to the requester's available tier, so lower
 * tiers are steered toward capacity-appropriate models while higher tiers can
 * unlock stronger/heavier models for the same capability.
 */
export type UserTier = 'free' | 'pro' | 'enterprise';

/**
 * An extendable, user- or admin-added OpenAI-compatible provider. Any number
 * can be dropped into the pool (via Settings or server env) — ATLAS discovers
 * the base URL, key, model(s) and capability strengths and folds the provider
 * into ranked failover alongside the built-in adapters.
 */
export interface CustomOpenAIProvider {
  id?: string;
  name: string;
  /** Full base URL, e.g. https://api.example.com/v1 */
  baseUrl: string;
  apiKey?: string;
  defaultModel: string;
  fallbackModel?: string;
  supportedModels?: string[];
  /** Capability strengths 0-100; defaults to an OpenAI-ish baseline when absent. */
  capabilities?: Partial<Record<CapabilityType, number>>;
  /** Which user tiers may use this provider's default model. */
  allowedTiers?: UserTier[];
}

export type NodeState = 'WAITING' | 'READY' | 'RUNNING' | 'COMPLETED' | 'FAILED' | 'SKIPPED';

export type CapabilityType =
  | 'reasoning'
  | 'planning'
  | 'coding'
  | 'visualization'
  | 'critique'
  | 'synthesis'
  | 'retrieval'
  | 'multimodal';

export type CapabilityDemand = Partial<Record<CapabilityType, number>>;

export interface ExpertMetadata {
  id: ExpertId;
  name: string;
  codename: string;
  role: string;
  description: string;
  domain: string;
  defaultProvider: ModelProvider;
  defaultModel: string;
  fallbackModel: string;
  temperature: number;
  maxTokens: number;
  capabilities: Record<CapabilityType, number>; // 0-100
  systemPrompt: string;
}

export interface Quanta {
  quantaId: string;
  label: string;
  category: 'fact_finding' | 'technical_logic' | 'risk_audit' | 'action_trajectory' | 'feasibility_systems' | 'synthesis' | 'code_review';
  assignedExpert: ExpertId;
  executionMode: 'parallel' | 'sequential';
  dependencies: string[]; // parent quantaIds
  complexityContribution: number;
  promptSnippet?: string;
  requiredCapability?: CapabilityType;
  minimumCapabilityScore?: number;
  output?: string;
  confidence?: number;
}

export interface DAGExecutionBatch {
  batchNumber: number;
  quantas: string[]; // list of quantaIds
  executionMode: 'parallel' | 'sequential';
}

export interface RoutingDecision {
  routingTier: RoutingTier;
  confidence: number;
  complexityScore: number; // 1-10
  complexityBand: 'Direct' | 'Tactical' | 'Strategic DAG';
  detectedIntents: string[];
  capabilityDemands: CapabilityDemand;
  gatingWeights: Record<ExpertId, number>;
  selectedExperts: ExpertId[];
  coverageScore: number; // 0-100
  quantas: Quanta[];
  executionPlan: DAGExecutionBatch[];
  reasoning: string;
}

export interface ScopedDependencyOutput {
  quantaId: string;
  expertId: ExpertId;
  expertName: string;
  headline: string;
  summary: string;
  verifiedFacts: string[];
  calculations: {
    expression: string;
    evaluatedResult: string;
    verified: boolean;
  }[];
  contentSnippet: string;
}

export interface ExpertPayload {
  executionId: string;
  quantaId: string;
  assignedSubtask: string;
  relevantContext: string;
  dependencyOutputs: ScopedDependencyOutput[];
  requiredCapability: CapabilityType;
  outputContract: {
    expectedSchema: string;
    maxTokens: number;
    temperature: number;
  };
  globalContext?: string; // Only passed to orchestrator/convergence
}

export interface ExpertExecutionResult {
  expertId: ExpertId;
  expertName: string;
  quantaId?: string;
  modelUsed: string;
  providerUsed: string;
  latencyMs: number;
  tokensUsed: {
    prompt: number;
    completion: number;
    total: number;
  };
  headline: string;
  argumentType: 'thesis' | 'critique' | 'reasoning' | 'planning' | 'tradeoff' | 'synthesis';
  thoughtProcess: string;
  content: string;
  confidenceScore: number;
  verifiedFacts?: string[];
  calculations?: {
    expression: string;
    evaluatedResult: string;
    verified: boolean;
  }[];
  visualization?: ForgeVisualizationOutput;
  providerQueueWaitMs?: number;
  providerRetryCount?: number;
  providerFailoverCount?: number;
  error?: string;
}

export interface TraceEvent {
  timestampMs: number;
  quantaId?: string;
  expertId?: string;
  eventType:
    | 'DAG_INITIALIZED'
    | 'NODE_WAITING'
    | 'NODE_READY'
    | 'NODE_RUNNING'
    | 'NODE_COMPLETED'
    | 'NODE_FAILED'
    | 'NODE_SKIPPED'
    | 'PROVIDER_ATTEMPT'
    | 'PROVIDER_SUCCESS'
    | 'PROVIDER_FAILOVER'
    | 'RETRY_TRIGGERED'
    | 'CONVERGENCE_STARTED'
    | 'CONVERGENCE_COMPLETED'
    | 'CONVERGENCE_FAILED'
    | 'EXECUTION_TIMEOUT'
    | 'DAG_COMPLETED';
  details: string;
  metadata?: Record<string, any>;
}

export interface CriticalPathNode {
  quantaId: string;
  expertId: ExpertId;
  startTimeMs: number;
  finishTimeMs: number;
  durationMs: number;
}

export interface ExecutionDiagnosticTrace {
  executionId: string;
  /** Authenticated owner of this execution — set by the API boundary, never by the client. */
  ownerUid?: string;
  startTime: string;
  endTime: string;
  totalDurationMs: number;
  criticalPathLatencyMs: number;
  criticalPath: CriticalPathNode[];
  events: TraceEvent[];
  nodeStates: Record<string, NodeState>;
  concurrencyPeak: number;
  retryCount: number;
  failoverCount: number;
}

export interface ExecutionTelemetryMetrics {
  userRequests: number;
  logicalExecutions: number;
  dagNodesTotal: number;
  dagNodesCompleted: number;
  dagNodesFailed: number;
  dagNodesSkipped: number;
  expertInvocations: number;
  providerRequests: number;
  retries: number;
  queueDepth: number;
  activeNodes: number;
  completedNodes: number;
  failedNodes: number;
  executionLatencyMs: number;
  criticalPathLatencyMs: number;
  inputTokens: number;
  outputTokens: number;
  convergenceState: 'PENDING' | 'SYNTHESIZING' | 'COMPLETED' | 'FAILED' | 'BYPASSED';
  attachmentsProcessed?: number;
  multimodalEvidenceCount?: number;
}

export interface ExecutionPlanNode {
  id: string;
  expertId: ExpertId;
  task: string;
  dependsOn: string[];
  assignedCapability?: CapabilityType;
  status: NodeState;
  result?: ExpertExecutionResult;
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

export interface ZenithConvergenceRequirements {
  required: boolean;
  requirements: string[];
  synthesizerExpert?: ExpertId;
}

export interface ZenithScratchpad {
  objective: string;
  requiredCapabilities: CapabilityType[];
  selectedExperts: ExpertId[];
  executionNodes: ExecutionPlanNode[];
  dependencies: Record<string, string[]>;
  completedNodes: string[];
  unresolvedQuestions: string[];
  evidenceGaps: string[];
  convergenceRequirements: ZenithConvergenceRequirements;
  finalStatus: 'PLANNING' | 'EXECUTING' | 'EVALUATING' | 'CONVERGENCE_READY' | 'COMPLETED' | 'FAILED';
  requiredModalities?: string[];
  attachmentIds?: string[];
}

export interface SpecialistTimestampRecord {
  nodeId: string;
  expertId: ExpertId;
  expertName: string;
  startTime: string;
  endTime: string;
  startTimestampMs: number;
  endTimestampMs: number;
  durationMs: number;
  queueWaitMs: number;
  dependencyWaitMs: number;
  providerLatencyMs: number;
  retryWaitMs: number;
}

export interface DetailedTimingTelemetry {
  queueWaitMs: number;
  routingMs: number;
  executionMs: number;
  dependencyWaitMs: number;
  providerLatencyMs: number;
  retryWaitMs: number;
  convergenceMs: number;
  totalWallClockMs: number;
  ingestionMs?: number;
  perceptionMs?: number;
  specialistTimestamps: SpecialistTimestampRecord[];
  lifecycle?: LifecycleStageTelemetry;
}

/** Full request-lifecycle stage breakdown used to identify Atlas orchestration overhead. Diagnostic only; never rendered to users. */
export interface LifecycleStageTelemetry {
  classificationMs: number;
  zenithMs: number;
  scratchpadMs: number;
  routingMs: number;
  dagConstructionMs: number;
  queueWaitMs: number;
  dependencyWaitMs: number;
  providerLatencyMs: number;
  evaluationMs: number;
  convergenceMs: number;
  forgeMs: number;
  personalityMs: number;
  serializationMs: number;
  transportMs: number;
  ingestionMs: number;
  perceptionMs: number;
  totalWallClockMs: number;
  timeToFirstTokenMs: number;
  timeToCompleteMs: number;
  /** The optimization target: totalWallClock minus provider critical-path latency. */
  atlasOverheadMs: number;
  fastPath: boolean;
}

export interface MoEExecutionMetadata {
  executionId: string;
  tier: RoutingTier;
  complexityBand: string;
  latency: {
    totalDurationMs: number;
    criticalPathLatencyMs: number;
    timing?: DetailedTimingTelemetry;
  };
  specialists: Array<{
    expertId: ExpertId;
    expertName: string;
    model: string;
    provider: string;
    headline: string;
    confidenceScore: number;
    latencyMs: number;
    tokens: number;
  }>;
  dag?: {
    totalNodes: number;
    completedNodes: number;
    nodes: ExecutionPlanNode[];
  };
  telemetry: ExecutionTelemetryMetrics;
  trace?: ExecutionDiagnosticTrace;
}

export interface MoEExecutionResult {
  response: string;
  artifacts?: SVGArtifact[];
  execution?: MoEExecutionMetadata;
  query: string;
  executionId: string;
  scratchpad?: ZenithScratchpad;
  routing: RoutingDecision;
  expertOutputs: ExpertExecutionResult[];
  consensus: {
    verdict: string;
    agreedPoints: string[];
    unresolvedTensions: string[];
    strategicRecommendation: string;
    userFacingSummary?: string;
    convergenceStatus: 'COMPLETED' | 'FALLBACK_SYNTHESIS' | 'BYPASSED' | 'FAILED';
  };
  telemetry: {
    totalDurationMs: number;
    criticalPathLatencyMs: number;
    totalTokens: number;
    promptTokens: number;
    completionTokens: number;
    providersEngaged: string[];
    failoverOccurred: boolean;
    failoverLogs: string[];
    metrics: ExecutionTelemetryMetrics;
    timing?: DetailedTimingTelemetry;
  };
  diagnostics: ExecutionDiagnosticTrace;
  attachments?: MultimodalAttachment[];
  multimodalEvidence?: ExtractedEvidence[];
  /** Provider/model pairs that produced the user-facing answer — rendered as
   *  attribution tags under each response. Tier-1 = one pair; swarm = the
   *  unique pairs across verified specialist outputs. */
  answerAttribution?: { providerId: string; modelId: string }[];
}

export interface ModelProviderConfig {
  primaryGemini: string;
  fallbackGemini: string;
  groqModel: string;
  openRouterModel: string;
  openAIModel?: string;
  timeouts?: {
    providerCallMs?: number;
    nodeExecutionMs?: number;
    convergenceMs?: number;
    overallExecutionMs?: number;
  };
  apiKeys?: {
    geminiKey?: string;
    groqKey?: string;
    openRouterKey?: string;
    openAIKey?: string;
    cloudflareKey?: string;
    cloudflareAccountId?: string;
    /** Extendable OpenAI-compatible providers (arbitrary key, base URL, model). */
    customOpenAIProviders?: CustomOpenAIProvider[];
  };
}

export interface BenchmarkCase {
  id: string;
  name: string;
  category: 'direct_chat' | 'code_review' | 'systems_design' | 'deep_reasoning' | 'strategic_swarm';
  query: string;
  expectedTier: 'TIER_1_DIRECT' | 'TIER_2_TACTICAL_PLANNING' | 'TIER_3_HIGH_STRATEGIC';
  requiredExperts: string[];
}
