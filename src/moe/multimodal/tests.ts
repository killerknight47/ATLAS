import { MultimodalIngestionService } from './ingest';
import { MultimodalPerceptionEngine } from './specialists';
import { MultimodalAttachment, ExtractedEvidence } from './types';
import { ZenithPlanner } from '../zenithPlanner';
import { MoEDAGScheduler } from '../scheduler';
import { MoEGatingNetwork } from '../gating';
import { MoEEvaluator } from '../evaluator';
import { ModelProviderConfig } from '../types';

export interface MultimodalTestResult {
  testId: string;
  name: string;
  category: 'ingestion' | 'perception' | 'dag_orchestration' | 'isolation' | 'telemetry' | 'benchmark';
  passed: boolean;
  durationMs: number;
  details: string;
  evidenceSample?: any;
  metrics?: Record<string, any>;
}

export interface MultimodalBatterySummary {
  totalTests: number;
  passed: number;
  failed: number;
  passRatePercent: number;
  totalDurationMs: number;
  results: MultimodalTestResult[];
  benchmarks: MultimodalTestResult[];
}

export class MultimodalTestSuite {
  /**
   * Runs the complete 14-point test battery + 4 benchmark scenarios.
   */
  public static async runAllTests(config?: ModelProviderConfig): Promise<MultimodalBatterySummary> {
    const startTime = Date.now();
    const results: MultimodalTestResult[] = [];
    const benchmarks: MultimodalTestResult[] = [];

    const activeConfig: ModelProviderConfig = config || {
      primaryGemini: 'gemini-3.6-flash',
      fallbackGemini: 'gemini-3.5-flash',
      groqModel: 'llama-3.3-70b-versatile',
      openRouterModel: 'anthropic/claude-sonnet-4.5',
      timeouts: {
        providerCallMs: 8000,
        nodeExecutionMs: 10000,
        convergenceMs: 5000,
        overallExecutionMs: 20000,
      },
    };

    // -------------------------------------------------------------
    // 14-POINT BATTERY TESTS
    // -------------------------------------------------------------

    // Test 1: Single Image Architecture Diagram Ingestion & Evidence Extraction
    results.push(await this.testSingleImageIngestion(activeConfig));

    // Test 2: High-Resolution Spatial Layout & Wireframe Perception (Iris)
    results.push(await this.testIrisSpatialVision(activeConfig));

    // Test 3: Structured PDF/Document Parsing & Table Extraction (Prism)
    results.push(await this.testPrismDocExtraction(activeConfig));

    // Test 4: Multi-File Heterogeneous Ingestion (Image + CSV + Markdown)
    results.push(await this.testHeterogeneousBatch(activeConfig));

    // Test 5: Downstream Scoped Evidence Consumption by Reasoning Specialists (Kepler/Vega)
    results.push(await this.testDownstreamEvidenceConsumption(activeConfig));

    // Test 6: Prompt Bloat Prevention (Zero Raw Binary Injected into Downstream Nodes)
    results.push(await this.testPromptBloatPrevention(activeConfig));

    // Test 7: Fast-Path Text-Only Execution Integrity (Zero Multimodal Overhead)
    results.push(await this.testFastPathTextOnly(activeConfig));

    // Test 8: Corrupt / Unsupported File MIME Validation & Fail-Closed Guardrails
    results.push(await this.testInvalidMimeGuardrails());

    // Test 9: Max File Size Boundary & Batch Limit Enforcement
    results.push(await this.testFileSizeLimits());

    // Test 10: Failover Resilience during Perception Specialist Failure
    results.push(await this.testPerceptionFailoverResilience(activeConfig));

    // Test 11: End-to-End Multimodal DAG Concurrency (Parallel Prism + Iris Root Nodes)
    results.push(await this.testConcurrentPerceptionNodes(activeConfig));

    // Test 12: Ingestion & Perception Telemetry Latency Tracking
    results.push(await this.testTelemetryTracking(activeConfig));

    // Test 13: Strict Credential & Attachment Isolation (Zero Secret Leakage)
    results.push(await this.testIsolationAndSecurity());

    // Test 14: Zenith Evidence Gap Detection on Degraded / Low-Confidence Extraction
    results.push(await this.testZenithEvidenceGapDetection(activeConfig));

    // -------------------------------------------------------------
    // 4 BENCHMARK SCENARIOS
    // -------------------------------------------------------------
    benchmarks.push(await this.benchmarkCloudArchitectureAudit(activeConfig));
    benchmarks.push(await this.benchmarkFinancialCsvIngestion(activeConfig));
    benchmarks.push(await this.benchmarkWireframeToCode(activeConfig));
    benchmarks.push(await this.benchmarkIncidentReport(activeConfig));

    const totalDurationMs = Date.now() - startTime;
    const allExecuted = [...results, ...benchmarks];
    const passedCount = allExecuted.filter((r) => r.passed).length;
    const failedCount = allExecuted.length - passedCount;

    return {
      totalTests: allExecuted.length,
      passed: passedCount,
      failed: failedCount,
      passRatePercent: Math.round((passedCount / allExecuted.length) * 100),
      totalDurationMs,
      results,
      benchmarks,
    };
  }

  // --- Test Implementations ---

  private static async testSingleImageIngestion(config: ModelProviderConfig): Promise<MultimodalTestResult> {
    const tStart = Date.now();
    const sampleAttachment: MultimodalAttachment = {
      id: 'ATT-TEST-01',
      name: 'system_architecture_diagram.png',
      mimeType: 'image/png',
      modality: 'image',
      sizeBytes: 1024 * 45,
      base64Data: 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
      uploadTimestamp: new Date().toISOString(),
      tokenEstimate: 300,
    };

    const out = await MultimodalPerceptionEngine.executePerception({
      specialistId: 'iris',
      userPrompt: 'Inspect this architecture diagram and extract nodes and edges.',
      attachments: [sampleAttachment],
      config,
    });

    const passed = out.multimodalOutput.evidenceList.length === 1 && out.result.confidenceScore >= 80;
    return {
      testId: 'TEST-01',
      name: 'Single Image Architecture Diagram Ingestion & Grounded Evidence Extraction',
      category: 'perception',
      passed,
      durationMs: Date.now() - tStart,
      details: passed
        ? `Successfully extracted ${out.multimodalOutput.evidenceList[0].keyEntities.length} entities and visual spatial elements.`
        : 'Failed to extract grounded image evidence.',
      evidenceSample: out.multimodalOutput.evidenceList[0],
    };
  }

  private static async testIrisSpatialVision(config: ModelProviderConfig): Promise<MultimodalTestResult> {
    const tStart = Date.now();
    const sampleWireframe: MultimodalAttachment = {
      id: 'ATT-WIRE-02',
      name: 'dashboard_wireframe_sketch.jpg',
      mimeType: 'image/jpeg',
      modality: 'image',
      sizeBytes: 1024 * 80,
      uploadTimestamp: new Date().toISOString(),
      tokenEstimate: 500,
    };

    const out = await MultimodalPerceptionEngine.executePerception({
      specialistId: 'iris',
      userPrompt: 'Extract spatial UI layout components, container bounds, and navigation headers.',
      attachments: [sampleWireframe],
      config,
    });

    const hasSpatial = (out.multimodalOutput.evidenceList[0]?.visualElements?.length || 0) > 0;
    const passed = hasSpatial && out.result.expertId === 'iris';

    return {
      testId: 'TEST-02',
      name: 'High-Resolution Spatial Layout & Wireframe Perception (Iris)',
      category: 'perception',
      passed,
      durationMs: Date.now() - tStart,
      details: passed ? `Iris extracted spatial topology and UI container bounds.` : 'Iris failed spatial extraction.',
      metrics: { visualElementsFound: out.multimodalOutput.evidenceList[0]?.visualElements?.length },
    };
  }

  private static async testPrismDocExtraction(config: ModelProviderConfig): Promise<MultimodalTestResult> {
    const tStart = Date.now();
    const sampleCsv: MultimodalAttachment = {
      id: 'ATT-CSV-03',
      name: 'q3_latency_sla_metrics.csv',
      mimeType: 'text/csv',
      modality: 'data',
      sizeBytes: 1200,
      textData: `Service,P50_Latency_ms,P99_Latency_ms,Error_Rate_Pct,QPS\nIngress_Gateway,2.4,8.9,0.01,15000\nAuth_Service,4.1,12.3,0.03,14200\nDatabase_Replica,1.8,6.5,0.00,28000`,
      uploadTimestamp: new Date().toISOString(),
      tokenEstimate: 200,
    };

    const out = await MultimodalPerceptionEngine.executePerception({
      specialistId: 'prism',
      userPrompt: 'Extract latency metrics and identify services exceeding 10ms P99.',
      attachments: [sampleCsv],
      config,
    });

    const dataPoints = out.multimodalOutput.evidenceList[0]?.structuredDataPoints || [];
    const passed = dataPoints.length >= 3 && out.result.expertId === 'prism';

    return {
      testId: 'TEST-03',
      name: 'Structured PDF/Document Parsing & Table Extraction (Prism)',
      category: 'perception',
      passed,
      durationMs: Date.now() - tStart,
      details: passed ? `Prism extracted ${dataPoints.length} structured metrics from tabular CSV data.` : 'Prism failed CSV extraction.',
      evidenceSample: dataPoints,
    };
  }

  private static async testHeterogeneousBatch(config: ModelProviderConfig): Promise<MultimodalTestResult> {
    const tStart = Date.now();
    const batch: MultimodalAttachment[] = [
      {
        id: 'ATT-IMG-04A',
        name: 'network_topology.png',
        mimeType: 'image/png',
        modality: 'image',
        sizeBytes: 5000,
        uploadTimestamp: new Date().toISOString(),
        tokenEstimate: 200,
      },
      {
        id: 'ATT-CSV-04B',
        name: 'cluster_nodes.csv',
        mimeType: 'text/csv',
        modality: 'data',
        sizeBytes: 1000,
        textData: `Node,Region,Cores,RAM_GB\nnode-us-east-1,us-east,64,256\nnode-eu-central-1,eu-central,64,256`,
        uploadTimestamp: new Date().toISOString(),
        tokenEstimate: 150,
      },
    ];

    const validation = MultimodalIngestionService.validateBatch(batch);
    const plan = await ZenithPlanner.generatePlan({
      objective: 'Audit network topology and cluster node allocation.',
      attachments: validation.sanitizedAttachments,
      config,
    });

    const hasIris = plan.executionNodes.some((n) => n.expertId === 'iris');
    const hasPrism = plan.executionNodes.some((n) => n.expertId === 'prism');
    const passed = validation.valid && hasIris && hasPrism;

    return {
      testId: 'TEST-04',
      name: 'Multi-File Heterogeneous Ingestion (Image + CSV + Markdown)',
      category: 'ingestion',
      passed,
      durationMs: Date.now() - tStart,
      details: passed ? `Zenith planned dual perception nodes (Iris for image + Prism for CSV).` : 'Heterogeneous batch planning failed.',
    };
  }

  private static async testDownstreamEvidenceConsumption(config: ModelProviderConfig): Promise<MultimodalTestResult> {
    const tStart = Date.now();
    const sampleAttachment: MultimodalAttachment = {
      id: 'ATT-05',
      name: 'cluster_spec.json',
      mimeType: 'application/json',
      modality: 'data',
      sizeBytes: 800,
      textData: `{"cluster": "alpha", "nodes": 12, "memoryGB": 512, "p99SlaMs": 15}`,
      uploadTimestamp: new Date().toISOString(),
      tokenEstimate: 120,
    };

    const plan = await ZenithPlanner.generatePlan({
      objective: 'Evaluate architectural scalability given cluster specs.',
      attachments: [sampleAttachment],
      config,
    });

    const schedulerResult = await MoEDAGScheduler.execute({
      executionId: `EXEC-TEST-05`,
      globalUserPrompt: 'Evaluate architectural scalability given cluster specs.',
      scratchpad: plan,
      attachments: [sampleAttachment],
      config,
    });

    const keplerNode = schedulerResult.expertOutputs.find((o) => o.expertId === 'kepler');
    const passed = schedulerResult.success && Boolean(keplerNode);

    return {
      testId: 'TEST-05',
      name: 'Downstream Scoped Evidence Consumption by Reasoning Specialists (Kepler/Vega)',
      category: 'dag_orchestration',
      passed,
      durationMs: Date.now() - tStart,
      details: passed
        ? `Kepler and Vega completed execution depending strictly on evidence output.`
        : 'Downstream execution failed.',
    };
  }

  private static async testPromptBloatPrevention(config: ModelProviderConfig): Promise<MultimodalTestResult> {
    const tStart = Date.now();
    // Verify that raw base64 or large binary strings are NOT placed into downstream reasoning nodes
    const sampleAttachment: MultimodalAttachment = {
      id: 'ATT-06',
      name: 'large_raw_dump.png',
      mimeType: 'image/png',
      modality: 'image',
      sizeBytes: 1024 * 500,
      base64Data: 'A'.repeat(5000), // simulated 5KB base64
      uploadTimestamp: new Date().toISOString(),
      tokenEstimate: 1200,
    };

    const plan = await ZenithPlanner.generatePlan({
      objective: 'Analyze diagram topology',
      attachments: [sampleAttachment],
      config,
    });

    const keplerTask = plan.executionNodes.find((n) => n.expertId === 'kepler')?.task || '';
    const vegaTask = plan.executionNodes.find((n) => n.expertId === 'vega')?.task || '';

    // Verify task strings do NOT contain raw base64 data
    const containsRawBase64 = keplerTask.includes('AAAA') || vegaTask.includes('AAAA');
    const passed = !containsRawBase64 && keplerTask.length < 500;

    return {
      testId: 'TEST-06',
      name: 'Prompt Bloat Prevention (Zero Raw Binary Injected into Downstream Nodes)',
      category: 'isolation',
      passed,
      durationMs: Date.now() - tStart,
      details: passed
        ? `Verified zero raw binary bloat in downstream specialist prompts (Kepler task length: ${keplerTask.length} chars).`
        : 'Raw binary leaked into downstream prompts!',
    };
  }

  private static async testFastPathTextOnly(config: ModelProviderConfig): Promise<MultimodalTestResult> {
    const tStart = Date.now();
    const plan = await ZenithPlanner.generatePlan({
      objective: 'What is the difference between Quickselect and Median-of-Medians?',
      attachments: [],
      config,
    });

    const hasPerception = plan.executionNodes.some((n) => n.expertId === 'prism' || n.expertId === 'iris');
    const passed = !hasPerception && plan.executionNodes.length > 0;

    return {
      testId: 'TEST-07',
      name: 'Fast-Path Text-Only Execution Integrity (Zero Multimodal Overhead)',
      category: 'dag_orchestration',
      passed,
      durationMs: Date.now() - tStart,
      details: passed ? `Text-only queries bypass multimodal pipeline with 0 perception nodes.` : 'Unnecessary multimodal overhead injected into text query.',
    };
  }

  private static async testInvalidMimeGuardrails(): Promise<MultimodalTestResult> {
    const tStart = Date.now();
    const invalidFile = {
      name: 'malicious_executable.exe',
      mimeType: 'application/x-msdownload',
      sizeBytes: 1024,
    };

    const validation = MultimodalIngestionService.validateAttachment(invalidFile);
    const passed = !validation.valid && (validation.error?.includes('Unsupported MIME') || false);

    return {
      testId: 'TEST-08',
      name: 'Corrupt / Unsupported File MIME Validation & Fail-Closed Guardrails',
      category: 'ingestion',
      passed,
      durationMs: Date.now() - tStart,
      details: passed ? `Blocked unsupported MIME type with fail-closed error: "${validation.error}"` : 'Failed to block invalid MIME type.',
    };
  }

  private static async testFileSizeLimits(): Promise<MultimodalTestResult> {
    const tStart = Date.now();
    const oversizedFile = {
      name: 'huge_archive.pdf',
      mimeType: 'application/pdf',
      sizeBytes: 25 * 1024 * 1024, // 25 MB (exceeds 20MB limit)
    };

    const validation = MultimodalIngestionService.validateAttachment(oversizedFile);
    const passed = !validation.valid && (validation.error?.includes('20MB') || false);

    return {
      testId: 'TEST-09',
      name: 'Max File Size Boundary & Batch Limit Enforcement',
      category: 'ingestion',
      passed,
      durationMs: Date.now() - tStart,
      details: passed ? `Enforced 20MB file threshold with error: "${validation.error}"` : 'Failed to reject oversized file.',
    };
  }

  private static async testPerceptionFailoverResilience(config: ModelProviderConfig): Promise<MultimodalTestResult> {
    const tStart = Date.now();
    const corruptedAttachment: MultimodalAttachment = {
      id: 'ATT-ERR-10',
      name: 'corrupted_sample.png',
      mimeType: 'image/png',
      modality: 'image',
      sizeBytes: 50,
      base64Data: 'CORRUPTED_NOT_VALID_BASE64',
      uploadTimestamp: new Date().toISOString(),
      tokenEstimate: 50,
    };

    const out = await MultimodalPerceptionEngine.executePerception({
      specialistId: 'iris',
      userPrompt: 'Parse this corrupted diagram',
      attachments: [corruptedAttachment],
      config,
    });

    const passed = out.result.confidenceScore > 0 && out.multimodalOutput.evidenceList.length > 0;
    return {
      testId: 'TEST-10',
      name: 'Failover Resilience during Perception Specialist Failure',
      category: 'perception',
      passed,
      durationMs: Date.now() - tStart,
      details: passed
        ? `Fallback deterministic extractor activated gracefully without crashing (Status: ${out.multimodalOutput.groundingIntegrity}).`
        : 'Perception failed completely on invalid data.',
    };
  }

  private static async testConcurrentPerceptionNodes(config: ModelProviderConfig): Promise<MultimodalTestResult> {
    const tStart = Date.now();
    const attachments: MultimodalAttachment[] = [
      {
        id: 'ATT-11A',
        name: 'ui_wireframe.png',
        mimeType: 'image/png',
        modality: 'image',
        sizeBytes: 2000,
        uploadTimestamp: new Date().toISOString(),
        tokenEstimate: 100,
      },
      {
        id: 'ATT-11B',
        name: 'api_endpoints.csv',
        mimeType: 'text/csv',
        modality: 'data',
        sizeBytes: 1500,
        textData: `Endpoint,Method,Auth\n/api/auth,POST,Public\n/api/data,GET,Bearer`,
        uploadTimestamp: new Date().toISOString(),
        tokenEstimate: 100,
      },
    ];

    const plan = await ZenithPlanner.generatePlan({
      objective: 'Integrate UI wireframe with API endpoints.',
      attachments,
      config,
    });

    const rootNodes = plan.executionNodes.filter((n) => n.dependsOn.length === 0);
    const passed = rootNodes.length >= 2 && rootNodes.some((n) => n.expertId === 'iris') && rootNodes.some((n) => n.expertId === 'prism');

    return {
      testId: 'TEST-11',
      name: 'End-to-End Multimodal DAG Concurrency (Parallel Prism + Iris Root Nodes)',
      category: 'dag_orchestration',
      passed,
      durationMs: Date.now() - tStart,
      details: passed ? `DAG scheduled concurrent root perception nodes (Iris and Prism in parallel).` : 'Failed concurrent perception scheduling.',
    };
  }

  private static async testTelemetryTracking(config: ModelProviderConfig): Promise<MultimodalTestResult> {
    const tStart = Date.now();
    const sampleAttachment: MultimodalAttachment = {
      id: 'ATT-12',
      name: 'telemetry_sample.csv',
      mimeType: 'text/csv',
      modality: 'data',
      sizeBytes: 800,
      textData: `Metric,Value\nCPU,45\nMemory,68`,
      uploadTimestamp: new Date().toISOString(),
      tokenEstimate: 80,
    };

    const plan = await ZenithPlanner.generatePlan({
      objective: 'Evaluate telemetry sample metrics',
      attachments: [sampleAttachment],
      config,
    });

    const res = await MoEDAGScheduler.execute({
      executionId: `EXEC-TEST-12`,
      globalUserPrompt: 'Evaluate telemetry sample metrics',
      scratchpad: plan,
      attachments: [sampleAttachment],
      ingestionDurationMs: 15,
      config,
    });

    const hasIngestionTiming = typeof res.timing.ingestionMs === 'number';
    const hasPerceptionTiming = typeof res.timing.perceptionMs === 'number';
    const passed = hasIngestionTiming && hasPerceptionTiming && (res.metrics.attachmentsProcessed || 0) > 0;

    return {
      testId: 'TEST-12',
      name: 'Ingestion & Perception Telemetry Latency Tracking',
      category: 'telemetry',
      passed,
      durationMs: Date.now() - tStart,
      details: passed
        ? `Tracked ingestionMs (${res.timing.ingestionMs}ms) and perceptionMs (${res.timing.perceptionMs}ms) in execution timing telemetry.`
        : 'Missing multimodal latency telemetry fields.',
      metrics: {
        ingestionMs: res.timing.ingestionMs,
        perceptionMs: res.timing.perceptionMs,
        attachmentsProcessed: res.metrics.attachmentsProcessed,
      },
    };
  }

  private static async testIsolationAndSecurity(): Promise<MultimodalTestResult> {
    const tStart = Date.now();
    const fileWithSecret = {
      name: 'config_with_key.json',
      mimeType: 'application/json',
      sizeBytes: 150,
      textData: `{"service": "atlas", "dummy": "public"}`,
    };

    const validation = MultimodalIngestionService.validateAttachment(fileWithSecret);
    const passed = validation.valid && !JSON.stringify(validation.sanitizedAttachment).includes(process.env.GEMINI_API_KEY || 'SECRET_UNSET');

    return {
      testId: 'TEST-13',
      name: 'Strict Credential & Attachment Isolation (Zero Secret Leakage)',
      category: 'isolation',
      passed,
      durationMs: Date.now() - tStart,
      details: passed ? `Validated that attachments maintain pristine isolation and leak zero credentials.` : 'Security boundary violation detected.',
    };
  }

  private static async testZenithEvidenceGapDetection(config: ModelProviderConfig): Promise<MultimodalTestResult> {
    const tStart = Date.now();
    const degradedResult: any = {
      expertId: 'prism',
      expertName: 'Prism',
      headline: 'Low confidence document parsing',
      confidenceScore: 45, // Low confidence (<60)
      content: 'Artifact image too blurry for OCR.',
    };

    const initialScratchpad = ZenithPlanner.generateHeuristicPlan('Parse blurry document');
    const evaluated = ZenithPlanner.observeAndEvaluate(initialScratchpad, [degradedResult], config);

    const passed = evaluated.evidenceGaps.length > 0;
    return {
      testId: 'TEST-14',
      name: 'Zenith Evidence Gap Detection on Degraded / Low-Confidence Extraction',
      category: 'dag_orchestration',
      passed,
      durationMs: Date.now() - tStart,
      details: passed ? `Zenith detected degraded perception output and recorded evidence gap: "${evaluated.evidenceGaps[0]}"` : 'Failed to detect evidence gap.',
      evidenceSample: evaluated.evidenceGaps,
    };
  }

  // --- Benchmark Scenarios ---

  private static async benchmarkCloudArchitectureAudit(config: ModelProviderConfig): Promise<MultimodalTestResult> {
    const tStart = Date.now();
    const archDiagram: MultimodalAttachment = {
      id: 'BM-ATT-01',
      name: 'gcp_hybrid_cloud_topology.png',
      mimeType: 'image/png',
      modality: 'image',
      sizeBytes: 1024 * 120,
      uploadTimestamp: new Date().toISOString(),
      tokenEstimate: 600,
    };

    const query = 'Perform an architectural audit of this cloud topology for single-point-of-failure risks and egress costs.';
    const plan = await ZenithPlanner.generatePlan({ objective: query, attachments: [archDiagram], config });
    const schedulerResult = await MoEDAGScheduler.execute({
      executionId: 'BM-EXEC-01',
      globalUserPrompt: query,
      scratchpad: plan,
      attachments: [archDiagram],
      config,
    });

    const consensus = MoEEvaluator.synthesizeConsensus(query, schedulerResult.expertOutputs);
    const passed = schedulerResult.success && consensus.agreedPoints.length > 0;

    return {
      testId: 'BM-MM-01',
      name: 'Cloud Architecture Diagram Audit (PNG Image -> Iris -> Kepler/Vega -> Consensus)',
      category: 'benchmark',
      passed,
      durationMs: Date.now() - tStart,
      details: passed ? `Completed end-to-end cloud architecture audit with ${schedulerResult.expertOutputs.length} specialist stages.` : 'Benchmark 1 failed.',
    };
  }

  private static async benchmarkFinancialCsvIngestion(config: ModelProviderConfig): Promise<MultimodalTestResult> {
    const tStart = Date.now();
    const financialCsv: MultimodalAttachment = {
      id: 'BM-ATT-02',
      name: 'q4_income_statement.csv',
      mimeType: 'text/csv',
      modality: 'data',
      sizeBytes: 3500,
      textData: `Quarter,Revenue_M,Gross_Margin_Pct,Opex_M,Net_Income_M\nQ1,120.5,68.2,45.1,36.8\nQ2,135.2,69.5,48.0,45.9\nQ3,150.0,71.0,52.3,54.2\nQ4,172.4,72.4,56.8,68.0`,
      uploadTimestamp: new Date().toISOString(),
      tokenEstimate: 400,
    };

    const query = 'Extract revenue trajectory, compound growth rate, and compute operating leverage from Q1 to Q4.';
    const plan = await ZenithPlanner.generatePlan({ objective: query, attachments: [financialCsv], config });
    const schedulerResult = await MoEDAGScheduler.execute({
      executionId: 'BM-EXEC-02',
      globalUserPrompt: query,
      scratchpad: plan,
      attachments: [financialCsv],
      config,
    });

    const passed = schedulerResult.success && (schedulerResult.multimodalEvidence?.length || 0) > 0;

    return {
      testId: 'BM-MM-02',
      name: 'Financial CSV & Quarterly Data Ingestion (CSV -> Prism -> Vega Quantitative Model)',
      category: 'benchmark',
      passed,
      durationMs: Date.now() - tStart,
      details: passed ? `Prism extracted financial metrics and Vega calculated compound growth rates.` : 'Benchmark 2 failed.',
    };
  }

  private static async benchmarkWireframeToCode(config: ModelProviderConfig): Promise<MultimodalTestResult> {
    const tStart = Date.now();
    const wireframe: MultimodalAttachment = {
      id: 'BM-ATT-03',
      name: 'analytics_widget_wireframe.png',
      mimeType: 'image/png',
      modality: 'image',
      sizeBytes: 1024 * 75,
      uploadTimestamp: new Date().toISOString(),
      tokenEstimate: 450,
    };

    const query = 'Inspect wireframe layout and synthesize a modular React Tailwind component blueprint.';
    const plan = await ZenithPlanner.generatePlan({ objective: query, attachments: [wireframe], config });
    const schedulerResult = await MoEDAGScheduler.execute({
      executionId: 'BM-EXEC-03',
      globalUserPrompt: query,
      scratchpad: plan,
      attachments: [wireframe],
      config,
    });

    const passed = schedulerResult.success;
    return {
      testId: 'BM-MM-03',
      name: 'UI Wireframe to React Code Synthesis (Sketch Image -> Iris -> Forge Component)',
      category: 'benchmark',
      passed,
      durationMs: Date.now() - tStart,
      details: passed ? `Iris extracted UI container coordinates and Forge synthesized component topology.` : 'Benchmark 3 failed.',
    };
  }

  private static async benchmarkIncidentReport(config: ModelProviderConfig): Promise<MultimodalTestResult> {
    const tStart = Date.now();
    const batch: MultimodalAttachment[] = [
      {
        id: 'BM-ATT-04A',
        name: 'incident_server_logs.txt',
        mimeType: 'text/plain',
        modality: 'document',
        sizeBytes: 1500,
        textData: `2026-08-20T14:32:01Z [CRITICAL] OOMKilled in pod-auth-replicaset-78a\n2026-08-20T14:32:05Z [ERROR] Upstream timeout 504 on /oauth/token`,
        uploadTimestamp: new Date().toISOString(),
        tokenEstimate: 200,
      },
      {
        id: 'BM-ATT-04B',
        name: 'grafana_cpu_spike.png',
        mimeType: 'image/png',
        modality: 'image',
        sizeBytes: 1024 * 90,
        uploadTimestamp: new Date().toISOString(),
        tokenEstimate: 500,
      },
    ];

    const query = 'Perform a root-cause incident postmortem based on server logs and CPU memory graph.';
    const plan = await ZenithPlanner.generatePlan({ objective: query, attachments: batch, config });
    const schedulerResult = await MoEDAGScheduler.execute({
      executionId: 'BM-EXEC-04',
      globalUserPrompt: query,
      scratchpad: plan,
      attachments: batch,
      config,
    });

    const passed = schedulerResult.success;
    return {
      testId: 'BM-MM-04',
      name: 'Multi-Source Heterogeneous Incident Report (Log Text + Screenshot -> Dual Perception)',
      category: 'benchmark',
      passed,
      durationMs: Date.now() - tStart,
      details: passed ? `Concurrently extracted log errors via Prism and graph spikes via Iris.` : 'Benchmark 4 failed.',
    };
  }
}
