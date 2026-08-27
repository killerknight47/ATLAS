import {
  ForgeScopedInput,
  ForgeDecisionPlan,
  SupportedVisualizationType,
  VisualizationCategory,
  VisualizationSpecification,
  VisualizationData,
  NormalizedTableData,
  NormalizedMatrixData,
} from './types';
import { ForgeDataExtractor } from './extractor';

export class ForgePlanner {
  /**
   * Deterministically evaluates structured upstream evidence, classifies the visualization opportunity,
   * enforces suitability rules, and constructs the formal VisualizationSpecification.
   */
  public static planVisualization(input: ForgeScopedInput): ForgeDecisionPlan {
    const { objective, visualizationRequest = '', sourceOutputs = [], outputContract } = input;
    const combinedPrompt = `${objective} ${visualizationRequest}`.toLowerCase();

    // 1. Extract Normalized Intermediate Representation (NIR)
    const normalizedData = ForgeDataExtractor.extractNormalizedData(sourceOutputs);
    const dataSources = Array.from(new Set(sourceOutputs.map((s) => s.expertId || 'expert')));

    // 2. Evaluate Suitability & Check NO_VISUALIZATION Criteria
    const hasMetrics = normalizedData.metrics.length > 0;
    const hasRelationships = normalizedData.relationships.length > 0;
    const hasTables = (normalizedData.tables?.length || 0) > 0;
    const hasMatrices = (normalizedData.matrices?.length || 0) > 0;
    const hasBudget = (normalizedData.budgetItems?.length || 0) > 0;
    const hasTimestamps = (normalizedData.timestamps?.length || 0) > 0;
    const hasEntities = normalizedData.entities.length > 0;

    const isExplicitlyVisualPrompt =
      combinedPrompt.includes('chart') ||
      combinedPrompt.includes('diagram') ||
      combinedPrompt.includes('graph') ||
      combinedPrompt.includes('table') ||
      combinedPrompt.includes('matrix') ||
      combinedPrompt.includes('budget') ||
      combinedPrompt.includes('topology') ||
      combinedPrompt.includes('flow') ||
      combinedPrompt.includes('timeline') ||
      combinedPrompt.includes('breakdown') ||
      combinedPrompt.includes('compare') ||
      combinedPrompt.includes('vs');

    // Rule: Reject if there is no structured data or if it's purely a single non-comparable fact
    if (!hasMetrics && !hasRelationships && !hasTables && !hasMatrices && !hasBudget && !hasTimestamps) {
      return {
        visualizationRecommended: false,
        reason: 'NO_VISUALIZATION: Input contains purely conversational or textual explanations with zero structured metrics, topologies, tables, or relationships.',
        dataSources,
        requiredFields: [],
        extractedData: normalizedData,
      };
    }

    const distinctMetricValues = new Set(normalizedData.metrics.map((m) => m.value));
    const isSingleFactualQuery =
      !isExplicitlyVisualPrompt &&
      !hasRelationships &&
      !hasTables &&
      !hasMatrices &&
      !hasBudget &&
      !hasTimestamps &&
      (normalizedData.metrics.length <= 1 || distinctMetricValues.size <= 1);

    if (isSingleFactualQuery) {
      return {
        visualizationRecommended: false,
        reason: 'NO_VISUALIZATION: Single uncomparable data point or constant does not materially improve user comprehension via graphical visualization.',
        dataSources,
        requiredFields: [],
        extractedData: normalizedData,
      };
    }

    // 3. Multi-Artifact Evaluation
    const plannedSpecs: VisualizationSpecification[] = [];

    // Check Table opportunity
    if (hasTables || (combinedPrompt.includes('table') && (hasMetrics || hasMatrices))) {
      const tableSpec = this.buildTableSpecification(normalizedData, combinedPrompt, 'comparison_table');
      if (tableSpec) plannedSpecs.push(tableSpec);
    }

    // Check Decision / Trade-off Matrix opportunity
    if (
      hasMatrices ||
      combinedPrompt.includes('matrix') ||
      combinedPrompt.includes('tradeoff') ||
      combinedPrompt.includes('decision') ||
      combinedPrompt.includes('pros and cons') ||
      combinedPrompt.includes('constraint')
    ) {
      const matrixType = this.classifyMatrixType(combinedPrompt);
      const matrixSpec = this.buildMatrixSpecification(normalizedData, combinedPrompt, matrixType);
      if (matrixSpec) plannedSpecs.push(matrixSpec);
    }

    // Check Latency Budget / Distribution opportunity
    if (
      hasBudget ||
      combinedPrompt.includes('budget') ||
      combinedPrompt.includes('latency distribution') ||
      combinedPrompt.includes('p99') ||
      (normalizedData.metrics.length >= 3 &&
        normalizedData.metrics.every((m) => m.unit === 'ms' || m.unit === 'us' || m.unit === 's') &&
        (combinedPrompt.includes('pipeline') || combinedPrompt.includes('stage') || combinedPrompt.includes('breakdown')))
    ) {
      const isDistribution = combinedPrompt.includes('distribution') || combinedPrompt.includes('percentile') || combinedPrompt.includes('p99');
      const budgetSpec = this.buildLatencyBudgetSpecification(normalizedData, combinedPrompt, isDistribution ? 'latency_distribution' : 'latency_budget');
      if (budgetSpec) plannedSpecs.push(budgetSpec);
    }

    // Check Timeline opportunity
    if (hasTimestamps || combinedPrompt.includes('timeline') || combinedPrompt.includes('milestone') || combinedPrompt.includes('roadmap')) {
      const timelineSpec = this.buildTimelineSpecification(normalizedData, combinedPrompt);
      if (timelineSpec) plannedSpecs.push(timelineSpec);
    }

    // Check System Architecture / DAG / Topology opportunity
    if (
      hasRelationships ||
      combinedPrompt.includes('dag') ||
      combinedPrompt.includes('architecture') ||
      combinedPrompt.includes('topology') ||
      combinedPrompt.includes('flow') ||
      combinedPrompt.includes('lifecycle') ||
      combinedPrompt.includes('failure') ||
      combinedPrompt.includes('dependency')
    ) {
      const archType = this.classifyArchitectureType(combinedPrompt, normalizedData);
      const archSpec = this.buildArchitectureSpecification(normalizedData, combinedPrompt, archType);
      if (archSpec) plannedSpecs.push(archSpec);
    }

    // Check Chart opportunity (Bar, Grouped, Line, Scatter, Throughput)
    if (hasMetrics && (plannedSpecs.length === 0 || isExplicitlyVisualPrompt || combinedPrompt.includes('chart') || combinedPrompt.includes('throughput') || combinedPrompt.includes('scatter') || combinedPrompt.includes('line'))) {
      const chartType = this.classifyChartType(combinedPrompt, normalizedData);
      const chartSpec = this.buildChartSpecification(normalizedData, combinedPrompt, chartType);
      if (chartSpec) plannedSpecs.push(chartSpec);
    }

    // If still no spec built but we have tables or metrics, build default table or comparison
    if (plannedSpecs.length === 0) {
      if (normalizedData.tables && normalizedData.tables.length > 0) {
        const tableSpec = this.buildTableSpecification(normalizedData, combinedPrompt, 'summary_table');
        if (tableSpec) plannedSpecs.push(tableSpec);
      } else if (normalizedData.metrics.length >= 2) {
        const chartSpec = this.buildChartSpecification(normalizedData, combinedPrompt, 'comparison_bar_chart');
        if (chartSpec) plannedSpecs.push(chartSpec);
      }
    }

    if (plannedSpecs.length === 0) {
      return {
        visualizationRecommended: false,
        reason: 'NO_VISUALIZATION: Unable to construct grounded visual specification matching suitability rules.',
        dataSources,
        requiredFields: [],
        extractedData: normalizedData,
      };
    }

    // Filter by maxArtifacts if specified
    const maxArtifacts = outputContract?.maxArtifacts || 3;
    const finalSpecs = plannedSpecs.slice(0, maxArtifacts);
    const primarySpec = finalSpecs[0];

    // Build legacy extractedDataset for backward compatibility
    const legacyDataset = this.buildLegacyDataset(primarySpec, normalizedData);

    return {
      visualizationRecommended: true,
      reason: `Deterministic classification selected ${primarySpec.type} (${primarySpec.category}) with ${primarySpec.sourceReferences.length} grounded source references.`,
      visualizationType: primarySpec.type,
      category: primarySpec.category,
      title: primarySpec.title,
      dataSources,
      requiredFields: this.getRequiredFieldsForType(primarySpec.type),
      specification: primarySpec,
      multiPlans: finalSpecs.length > 1 ? finalSpecs : undefined,
      extractedData: normalizedData,
      extractedDataset: legacyDataset,
    };
  }

  // ==========================================
  // Classification Helpers
  // ==========================================

  private static classifyMatrixType(prompt: string): SupportedVisualizationType {
    if (prompt.includes('tradeoff') || prompt.includes('trade-off')) return 'tradeoff_matrix';
    if (prompt.includes('pros') && prompt.includes('cons')) return 'pros_cons_matrix';
    if (prompt.includes('constraint') || prompt.includes('slo') || prompt.includes('sla')) return 'constraint_matrix';
    if (prompt.includes('option') || prompt.includes('alternative')) return 'option_comparison';
    return 'decision_matrix';
  }

  private static classifyArchitectureType(prompt: string, data: VisualizationData): SupportedVisualizationType {
    if (prompt.includes('dag') || prompt.includes('dependency graph') || prompt.includes('specialist execution')) return 'dag_flow';
    if (prompt.includes('regional') || prompt.includes('multi-region') || prompt.includes('cross-region') || prompt.includes('geo')) return 'regional_topology';
    if (prompt.includes('lifecycle') || prompt.includes('request flow') || prompt.includes('roundtrip')) return 'request_lifecycle';
    if (prompt.includes('failover') || prompt.includes('failure') || prompt.includes('circuit breaker') || prompt.includes('dr')) return 'failure_flow';
    if (prompt.includes('pipeline') || prompt.includes('stream') || prompt.includes('ingestion')) return 'pipeline_flow';
    if (prompt.includes('interaction') || prompt.includes('protocol') || prompt.includes('rpc')) return 'component_interaction_diagram';
    return 'architecture_diagram';
  }

  private static classifyChartType(prompt: string, data: VisualizationData): SupportedVisualizationType {
    const isThroughputMetric = data.metrics.some((m) => ['ops/s', 'tps', 'events/sec', 'rps', 'mbps', 'gbps'].includes(m.unit.toLowerCase()));
    const isLatencyMetric = data.metrics.some((m) => ['ms', 'µs', 'us', 's'].includes(m.unit.toLowerCase()));

    if (isThroughputMetric || (prompt.includes('throughput') && !isLatencyMetric) || prompt.includes('events/sec') || prompt.includes('tps') || prompt.includes('ops/s')) {
      return 'throughput_comparison';
    }
    if (prompt.includes('scatter') || (prompt.includes('vs') && data.metrics.length >= 4 && data.categories.length >= 2)) return 'scatter_plot';
    if (prompt.includes('trend') || prompt.includes('over time') || prompt.includes('line chart') || prompt.includes('progression')) {
      const distinctSeries = new Set(data.metrics.map((m) => m.seriesName).filter(Boolean));
      return distinctSeries.size > 1 ? 'multi_series_line_chart' : 'line_chart';
    }
    if (prompt.includes('horizontal') || data.metrics.length > 6) return 'horizontal_bar_chart';
    if (prompt.includes('grouped') || prompt.includes('multi-metric')) return 'grouped_bar_chart';
    if (prompt.includes('ranked') || prompt.includes('leaderboard')) return 'ranked_table';
    return 'comparison_bar_chart';
  }

  // ==========================================
  // Specification Builders
  // ==========================================

  private static buildTableSpecification(
    data: VisualizationData,
    prompt: string,
    tableType: SupportedVisualizationType
  ): VisualizationSpecification | null {
    if (data.tables && data.tables.length > 0) {
      const tbl = data.tables[0];
      return {
        type: tableType,
        title: tbl.title || 'Architectural Evaluation & Comparative Metrics',
        category: 'DECISION_VISUALIZATION',
        dimensions: { width: 780, height: Math.max(260, 140 + tbl.rows.length * 36) },
        tableData: tbl,
        sourceReferences: data.sourceReferences,
        accessibility: {
          ariaLabel: `${tbl.title} comparison table`,
          ariaDescription: `Table containing ${tbl.rows.length} rows and ${tbl.columns.length} columns with strictly grounded architectural metrics.`,
        },
      };
    }

    // Synthesize table from metrics and entities if multiple entities exist
    if (data.entities.length >= 2 && data.metrics.length >= 2) {
      const columns: NormalizedTableData['columns'] = [
        { key: 'entity', header: 'ARCHITECTURE / ENTITY', dataType: 'string', align: 'left' },
        { key: 'metric', header: 'PRIMARY METRIC', dataType: 'number', align: 'right' },
        { key: 'status', header: 'VERIFICATION STATUS', dataType: 'badge', align: 'center' },
      ];

      const rows: NormalizedTableData['rows'] = data.entities.map((e, idx) => {
        const metric = data.metrics.find((m) => m.entityId === e.id) || data.metrics[idx] || { value: 0, unit: '', metricName: '' };
        return {
          id: `tbl_row_${e.id}`,
          entityName: e.name,
          cells: {
            entity: e.name,
            metric: `${metric.value} ${metric.unit || ''}`.trim(),
            status: 'VERIFIED',
          },
          sourceRefs: {
            entity: e.sourceRef,
            metric: (metric as any).sourceRef || e.sourceRef,
          },
        };
      });

      const tableData: NormalizedTableData = {
        title: 'System & Architecture Benchmark Summary',
        columns,
        rows,
        totalRows: rows.length,
      };

      return {
        type: tableType,
        title: tableData.title,
        category: 'DECISION_VISUALIZATION',
        dimensions: { width: 780, height: Math.max(260, 140 + rows.length * 36) },
        tableData,
        sourceReferences: data.sourceReferences,
        accessibility: {
          ariaLabel: 'System benchmark summary table',
          ariaDescription: `Summary table comparing ${rows.length} architecture options with verified metrics.`,
        },
      };
    }

    return null;
  }

  private static buildMatrixSpecification(
    data: VisualizationData,
    prompt: string,
    matrixType: SupportedVisualizationType
  ): VisualizationSpecification | null {
    if (data.matrices && data.matrices.length > 0) {
      const mtx = data.matrices[0];
      return {
        type: matrixType,
        title: mtx.title || 'Architectural Decision & Trade-off Matrix',
        category: 'DECISION_VISUALIZATION',
        dimensions: { width: 780, height: Math.max(300, 160 + mtx.options.length * 48) },
        matrixData: mtx,
        sourceReferences: data.sourceReferences,
        accessibility: {
          ariaLabel: `${mtx.title} matrix`,
          ariaDescription: `Decision matrix evaluating ${mtx.options.length} options across ${mtx.criteria.length} architectural criteria.`,
        },
      };
    }

    // Synthesize matrix from comparative metrics if available
    if (data.metrics.length >= 2) {
      const criteria = [
        { key: 'latency', label: 'Latency', unit: 'ms' },
        { key: 'throughput', label: 'Throughput', unit: 'ops/s' },
        { key: 'complexity', label: 'Complexity', unit: 'score' },
      ];

      const options = data.entities.map((ent, idx) => {
        const entMetrics = data.metrics.filter((m) => m.entityId === ent.id);
        const lat = entMetrics.find((m) => m.unit === 'ms' || m.metricName.toLowerCase().includes('latency'))?.value ?? (data.metrics[idx]?.value || '—');
        const tp = entMetrics.find((m) => m.unit === 'ops/s' || m.metricName.toLowerCase().includes('throughput'))?.value ?? '—';
        return {
          id: `opt_${ent.id}`,
          name: ent.name,
          scores: {
            latency: typeof lat === 'number' ? `${lat} ms` : String(lat),
            throughput: typeof tp === 'number' ? `${tp} ops/s` : String(tp),
            complexity: 'Verified',
          },
          sourceRefs: {
            latency: ent.sourceRef,
            throughput: ent.sourceRef,
          },
        };
      });

      const matrixData: NormalizedMatrixData = {
        title: 'Architectural Trade-off & Decision Matrix',
        criteria,
        options,
        matrixType: 'tradeoff',
      };

      return {
        type: matrixType,
        title: matrixData.title,
        category: 'DECISION_VISUALIZATION',
        dimensions: { width: 780, height: Math.max(300, 160 + options.length * 48) },
        matrixData,
        sourceReferences: data.sourceReferences,
        accessibility: {
          ariaLabel: 'Trade-off matrix',
          ariaDescription: `Trade-off matrix for ${options.length} architectural candidates.`,
        },
      };
    }

    return null;
  }

  private static buildLatencyBudgetSpecification(
    data: VisualizationData,
    prompt: string,
    type: SupportedVisualizationType
  ): VisualizationSpecification | null {
    const items = data.budgetItems || [];
    if (items.length === 0 && data.metrics.length >= 2) {
      // Fallback from latency metrics
      const latencyMetrics = data.metrics.filter((m) => m.unit === 'ms' || m.unit === 'us' || m.unit === 's' || m.metricName.toLowerCase().includes('latency') || m.metricName.toLowerCase().includes('ingress') || m.metricName.toLowerCase().includes('storage'));
      if (latencyMetrics.length >= 2) {
        for (const m of latencyMetrics) {
          items.push({
            stage: m.entityName || m.metricName,
            value: m.value,
            unit: m.unit || 'ms',
            sourceRef: m.sourceRef,
          });
        }
      }
    }

    if (items.length === 0) return null;

    const total = items.reduce((sum, item) => sum + item.value, 0) || 1;
    const budgetItems = items.map((item) => ({
      stage: item.stage,
      value: item.value,
      unit: item.unit,
      percentage: Number(((item.value / total) * 100).toFixed(1)),
    }));

    return {
      type,
      title: type === 'latency_distribution' ? 'Latency Percentile Distribution' : 'Pipeline Latency Budget Breakdown',
      category: 'ANALYTICAL_VISUALIZATION',
      dimensions: { width: 780, height: 280 + budgetItems.length * 28 },
      budgetItems,
      sourceReferences: data.sourceReferences,
      accessibility: {
        ariaLabel: 'Pipeline latency budget breakdown',
        ariaDescription: `Stacked latency budget breakdown allocating ${total.toFixed(2)} ms across ${budgetItems.length} sequential execution stages.`,
      },
    };
  }

  private static buildTimelineSpecification(
    data: VisualizationData,
    prompt: string
  ): VisualizationSpecification | null {
    const timestamps = data.timestamps || [];
    if (timestamps.length === 0) return null;

    return {
      type: 'timeline',
      title: 'Implementation Milestones & Execution Timeline',
      category: 'DATA_VISUALIZATION',
      dimensions: { width: 780, height: Math.max(260, 140 + timestamps.length * 42) },
      categories: timestamps.map((t) => `${t.phase}: ${t.label}`),
      sourceReferences: data.sourceReferences,
      accessibility: {
        ariaLabel: 'Execution timeline',
        ariaDescription: `Timeline with ${timestamps.length} chronological milestones.`,
      },
      customParams: { timestamps },
    };
  }

  private static buildArchitectureSpecification(
    data: VisualizationData,
    prompt: string,
    type: SupportedVisualizationType
  ): VisualizationSpecification | null {
    const nodes = data.entities.map((e) => ({
      id: e.id,
      label: e.name,
      category: e.category || 'service',
    }));

    const edges = data.relationships.map((r) => ({
      from: r.fromLabel,
      to: r.toLabel,
      label: r.label || 'connected',
      direction: 'forward',
      type: r.type,
    }));

    if (nodes.length < 2 && edges.length === 0) return null;

    const titles: Record<string, string> = {
      dag_flow: 'Specialist Quanta DAG Execution Graph',
      regional_topology: 'Multi-Region High Availability Deployment Topology',
      request_lifecycle: 'End-to-End Request Lifecycle & Transport Flow',
      failure_flow: 'Adversarial Failure Recovery & Circuit Breaker Flow',
      pipeline_flow: 'High-Throughput Ingestion Pipeline Flow',
      component_interaction_diagram: 'Microservice Component Interaction Diagram',
      architecture_diagram: 'Distributed Systems Component Topology',
    };

    return {
      type,
      title: titles[type] || 'Distributed System Topology',
      category: 'SYSTEM_VISUALIZATION',
      dimensions: { width: 780, height: Math.max(340, 200 + nodes.length * 28) },
      nodes,
      edges,
      sourceReferences: data.sourceReferences,
      accessibility: {
        ariaLabel: `${titles[type] || 'System topology'} diagram`,
        ariaDescription: `System architecture diagram illustrating ${nodes.length} components and ${edges.length} data transit flows.`,
      },
    };
  }

  private static buildChartSpecification(
    data: VisualizationData,
    prompt: string,
    type: SupportedVisualizationType
  ): VisualizationSpecification | null {
    if (data.metrics.length === 0) return null;

    const maxVal = Math.max(...data.metrics.map((m) => m.value), 1);
    const minVal = Math.min(...data.metrics.map((m) => m.value), 0);
    const unit = data.metrics[0]?.unit || '';

    const points = data.metrics.map((m, idx) => ({
      x: m.entityName,
      y: m.value,
      label: m.entityName,
      unit: m.unit || unit,
    }));

    const series = [
      {
        name: 'Verified Metrics',
        points,
      },
    ];

    const isThroughput = type === 'throughput_comparison';
    const isScatter = type === 'scatter_plot';
    const isLine = type === 'line_chart' || type === 'multi_series_line_chart';

    const title = isThroughput
      ? 'Throughput & Ingestion Rate Comparison'
      : isScatter
      ? 'Performance vs Latency Scatter Correlation'
      : isLine
      ? 'Temporal Performance Progression & Trends'
      : 'Comparative Performance Benchmark';

    return {
      type,
      title,
      category: 'DATA_VISUALIZATION',
      dimensions: { width: 780, height: Math.max(300, 160 + points.length * 44) },
      axes: {
        x: {
          label: 'System Candidate / Entity',
          scale: 'categorical',
          categories: points.map((p) => String(p.x)),
        },
        y: {
          label: `Measurement (${unit || 'value'})`,
          unit,
          scale: 'linear',
          domain: [0, Math.ceil(maxVal * 1.15)],
          zeroBaselineRequired: true,
        },
      },
      series,
      categories: points.map((p) => String(p.x)),
      units: [unit],
      sourceReferences: data.sourceReferences,
      accessibility: {
        ariaLabel: `${title} chart`,
        ariaDescription: `Bar and numerical comparison chart displaying ${points.length} verified metrics with a zero-baseline axis.`,
      },
    };
  }

  // ==========================================
  // Legacy Adapter Helper
  // ==========================================

  private static buildLegacyDataset(
    spec: VisualizationSpecification,
    data: VisualizationData
  ): ForgeDecisionPlan['extractedDataset'] {
    const dataset: ForgeDecisionPlan['extractedDataset'] = {};

    if (spec.series) {
      dataset.series = spec.series.map((s) => ({
        name: s.name,
        values: s.points.map((p) => ({
          label: String(p.label || p.x),
          value: p.y,
          unit: p.unit,
        })),
      }));
    }

    if (spec.nodes) {
      dataset.nodes = spec.nodes;
    }

    if (spec.edges) {
      dataset.edges = spec.edges;
    }

    if (spec.budgetItems) {
      dataset.budgetItems = spec.budgetItems;
    }

    if (spec.tableData) {
      const cols = spec.tableData.columns.map((c) => c.header);
      const rows = spec.tableData.rows.map((r) => {
        const scores: Record<string, string | number> = {};
        for (const [k, v] of Object.entries(r.cells)) {
          scores[k] = v === null ? '—' : String(v);
        }
        return {
          criteria: r.entityName,
          scores,
          recommendation: r.highlight ? 'Recommended' : undefined,
        };
      });
      dataset.matrix = {
        headers: cols,
        rows,
      };
    }

    if (spec.matrixData) {
      const cols = ['Option', ...spec.matrixData.criteria.map((c) => c.label)];
      const rows = spec.matrixData.options.map((opt) => ({
        criteria: opt.name,
        scores: opt.scores,
        recommendation: opt.verdict,
      }));
      dataset.matrix = {
        headers: cols,
        rows,
      };
    }

    return dataset;
  }

  private static getRequiredFieldsForType(type: SupportedVisualizationType): string[] {
    switch (type) {
      case 'latency_budget':
      case 'latency_distribution':
        return ['stage', 'value', 'unit'];
      case 'comparison_table':
      case 'summary_table':
      case 'ranked_table':
        return ['columns', 'rows', 'entities'];
      case 'decision_matrix':
      case 'tradeoff_matrix':
      case 'pros_cons_matrix':
      case 'constraint_matrix':
      case 'option_comparison':
        return ['criteria', 'options', 'scores'];
      case 'architecture_diagram':
      case 'dag_flow':
      case 'pipeline_flow':
      case 'regional_topology':
      case 'request_lifecycle':
      case 'failure_flow':
      case 'component_interaction_diagram':
      case 'dependency_graph':
        return ['nodes', 'edges', 'flows'];
      case 'line_chart':
      case 'multi_series_line_chart':
      case 'timeline':
        return ['timestamps', 'series', 'values'];
      case 'scatter_plot':
        return ['x', 'y', 'labels'];
      case 'bar_chart':
      case 'grouped_bar_chart':
      case 'horizontal_bar_chart':
      case 'throughput_comparison':
      case 'comparison_bar_chart':
      default:
        return ['entity', 'value', 'unit'];
    }
  }
}
