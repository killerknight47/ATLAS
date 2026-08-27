import { CapabilityType } from '../types';

export type VisualizationFormat = 'svg' | 'png' | 'html' | 'json';

export type VisualizationCategory =
  | 'DATA_VISUALIZATION'
  | 'SYSTEM_VISUALIZATION'
  | 'DECISION_VISUALIZATION'
  | 'ANALYTICAL_VISUALIZATION';

export type SupportedVisualizationType =
  // DATA / ANALYTICAL
  | 'comparison_table'
  | 'summary_table'
  | 'ranked_table'
  | 'bar_chart'
  | 'grouped_bar_chart'
  | 'horizontal_bar_chart'
  | 'line_chart'
  | 'multi_series_line_chart'
  | 'scatter_plot'
  | 'timeline'
  | 'latency_distribution'
  | 'throughput_comparison'
  | 'latency_budget'
  | 'comparison_bar_chart'
  // SYSTEM / ARCHITECTURE
  | 'architecture_diagram'
  | 'dependency_graph'
  | 'dag_flow'
  | 'pipeline_flow'
  | 'regional_topology'
  | 'request_lifecycle'
  | 'failure_flow'
  | 'component_interaction_diagram'
  // DECISION SUPPORT
  | 'decision_matrix'
  | 'tradeoff_matrix'
  | 'pros_cons_matrix'
  | 'constraint_matrix'
  | 'option_comparison';

export interface SourceReference {
  expertId: string;
  expertName?: string;
  fieldOrKey: string;
  sourceTextSnippet: string;
  verifiedValue?: string | number;
}

export interface NormalizedEntity {
  id: string;
  name: string;
  category?: string;
  description?: string;
  sourceRef: SourceReference;
}

export interface NormalizedMetric {
  id: string;
  entityId: string;
  entityName: string;
  metricName: string;
  value: number;
  unit: string;
  seriesName?: string;
  category?: string;
  timestamp?: number | string;
  sourceRef: SourceReference;
}

export interface NormalizedRelationship {
  id: string;
  fromEntityId: string;
  toEntityId: string;
  fromLabel: string;
  toLabel: string;
  type: 'flow' | 'dependsOn' | 'calls' | 'replicatesTo' | 'failsOverTo' | 'manages' | 'transit';
  label?: string;
  latencyOrCost?: string;
  sourceRef: SourceReference;
}

export interface NormalizedTableColumn {
  key: string;
  header: string;
  dataType: 'string' | 'number' | 'badge' | 'status';
  align: 'left' | 'right' | 'center';
  unit?: string;
}

export interface NormalizedTableRow {
  id: string;
  entityName: string;
  cells: Record<string, string | number | boolean | null>;
  rank?: number;
  highlight?: boolean;
  sourceRefs: Record<string, SourceReference>;
}

export interface NormalizedTableData {
  title: string;
  columns: NormalizedTableColumn[];
  rows: NormalizedTableRow[];
  totalRows: number;
  sortedBy?: string;
  sortDirection?: 'asc' | 'desc';
}

export interface NormalizedMatrixOption {
  id: string;
  name: string;
  description?: string;
  scores: Record<string, number | string>;
  pros?: string[];
  cons?: string[];
  verdict?: string;
  sourceRefs: Record<string, SourceReference>;
}

export interface NormalizedMatrixData {
  title: string;
  criteria: Array<{ key: string; label: string; weight?: number; unit?: string; description?: string }>;
  options: NormalizedMatrixOption[];
  matrixType: 'decision' | 'tradeoff' | 'pros_cons' | 'constraint' | 'option_comparison';
}

export interface VisualizationData {
  entities: NormalizedEntity[];
  metrics: NormalizedMetric[];
  relationships: NormalizedRelationship[];
  categories: string[];
  units: Record<string, string>;
  timestamps?: Array<{ label: string; time: number | string; phase: string; sourceRef: SourceReference }>;
  tables?: NormalizedTableData[];
  matrices?: NormalizedMatrixData[];
  budgetItems?: Array<{ stage: string; value: number; unit: string; percentage?: number; sourceRef?: SourceReference }>;
  sourceReferences: SourceReference[];
  confidence: number;
}

export interface ForgeDataSourceInput {
  expertId: string;
  expertName?: string;
  headline?: string;
  data?: Record<string, any>;
  claims?: string[];
  calculations?: {
    expression: string;
    evaluatedResult: string;
    verified?: boolean;
  }[];
  architecture?: {
    nodes?: Array<{ id: string; label: string; type?: string; metadata?: Record<string, any> }>;
    edges?: Array<{ from: string; to: string; label?: string; direction?: 'forward' | 'bidirectional' | 'reverse' }>;
    components?: string[];
    flows?: string[];
  };
  matrix?: {
    criteria?: string[];
    options?: Array<{ name: string; scores?: Record<string, any>; pros?: string[]; cons?: string[] }>;
  };
  table?: {
    columns?: string[];
    rows?: Array<Record<string, any>>;
  };
  content?: string;
}

export interface ForgeVisualizationContract {
  format?: VisualizationFormat;
  maxArtifacts?: number;
  theme?: 'dark_minimal' | 'light_minimal';
  preserveExactNumbers?: boolean;
  multiArtifactAllowed?: boolean;
}

export interface ForgeScopedInput {
  executionId: string;
  objective: string;
  visualizationRequest?: string;
  sourceOutputs: ForgeDataSourceInput[];
  outputContract?: ForgeVisualizationContract;
}

export interface VisualizationSpecification {
  type: SupportedVisualizationType;
  title: string;
  subtitle?: string;
  category: VisualizationCategory;
  dimensions: {
    width: number;
    height: number;
    margin?: { top: number; right: number; bottom: number; left: number };
  };
  axes?: {
    x?: {
      label: string;
      unit?: string;
      scale?: 'linear' | 'categorical' | 'time';
      domain?: [number, number];
      categories?: string[];
    };
    y?: {
      label: string;
      unit?: string;
      scale?: 'linear' | 'log';
      domain?: [number, number];
      zeroBaselineRequired?: boolean;
    };
  };
  series?: Array<{
    name: string;
    color?: string;
    points: Array<{ x: number | string; y: number; label?: string; unit?: string; metadata?: Record<string, any> }>;
  }>;
  categories?: string[];
  units?: string[];
  tableData?: NormalizedTableData;
  matrixData?: NormalizedMatrixData;
  nodes?: Array<{ id: string; label: string; category?: string; status?: string }>;
  edges?: Array<{ from: string; to: string; label?: string; direction?: string; type?: string }>;
  budgetItems?: Array<{ stage: string; value: number; unit: string; percentage?: number }>;
  annotations?: Array<{ text: string; position: { x: number; y: number }; color?: string }>;
  sourceReferences: SourceReference[];
  accessibility: {
    ariaLabel: string;
    ariaDescription: string;
    summaryTableAlternative?: string;
  };
  customParams?: Record<string, any>;
}

export interface ForgeDecisionPlan {
  visualizationRecommended: boolean;
  reason: string;
  visualizationType?: SupportedVisualizationType;
  category?: VisualizationCategory;
  title?: string;
  dataSources: string[];
  requiredFields: string[];
  specification?: VisualizationSpecification;
  multiPlans?: VisualizationSpecification[];
  extractedData?: VisualizationData;
  extractedDataset?: {
    series?: Array<{ name: string; values: Array<{ label: string; value: number; unit?: string }> }>;
    nodes?: Array<{ id: string; label: string; category?: string }>;
    edges?: Array<{ from: string; to: string; label?: string; direction?: string }>;
    matrix?: {
      headers: string[];
      rows: Array<{ criteria: string; scores: Record<string, string | number>; recommendation?: string }>;
    };
    budgetItems?: Array<{ stage: string; value: number; unit: string; percentage?: number }>;
  };
}

export interface SVGArtifact {
  type: 'svg';
  path: string;
  mimeType: 'image/svg+xml';
  renderedContent: string;
  width: number;
  height: number;
  title: string;
  accessibleDescription: string;
  visualElementsCount: number;
  sourceReferences: SourceReference[];
  metadata?: Record<string, any>;
}

export type ForgeVisualArtifact = SVGArtifact;

export interface ForgeValidationResult {
  passed: boolean;
  fabricatedDataDetected: boolean;
  verifiedDataPointsCount: number;
  rejectedDataPointsCount: number;
  errors: string[];
  warnings: string[];
  evidenceAudit: {
    sourceDataMatches: boolean;
    labelsCorrespondToEntities: boolean;
    unitsPreserved: boolean;
    structuralNodesExist: boolean;
    structuralEdgesValid: boolean;
    zeroBaselinePreserved?: boolean;
    misleadingAxesAvoided?: boolean;
    provenanceTraceable?: boolean;
  };
}

export interface ForgeTelemetryMetrics {
  forgePlanningMs: number;
  forgeCodeGenerationMs: number;
  forgeRenderingMs: number;
  forgeValidationMs: number;
  forgeTotalMs: number;
  artifactCount: number;
  visualizationType: string;
  renderStatus: 'SUCCESS' | 'SKIPPED' | 'FAILED' | 'DATA_GAP_REJECTED';
}

export interface ForgeVisualizationOutput {
  expertId: 'forge';
  visualizationRecommended: boolean;
  visualizationType?: SupportedVisualizationType;
  title?: string;
  artifact?: ForgeVisualArtifact;
  artifacts?: ForgeVisualArtifact[];
  sourceData: Array<{ sourceExpert: string; verifiedEntities: string[]; verifiedNumbers: Array<{ key: string; val: number; unit?: string }> }>;
  validation: ForgeValidationResult;
  description: string;
  generationTimeMs: number;
  telemetry: ForgeTelemetryMetrics;
  status?: 'SUCCESS' | 'SKIPPED' | 'FAILED' | 'DATA_GAP_REJECTED';
  reason?: string;
  specification?: VisualizationSpecification;
  svg?: string;
  groundingAudit?: {
    status: 'PASSED' | 'FAILED' | 'DATA_GAP_REJECTED';
    groundedPointsCount: number;
    totalDataPointsCount: number;
    fabricationsDetected: number;
  };
  plan?: {
    selectedType: string;
    reason: string;
  };
  summary?: string;
}
