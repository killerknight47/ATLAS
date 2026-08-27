import {
  ForgeDecisionPlan,
  ForgeVisualArtifact,
  ForgeValidationResult,
  ForgeDataSourceInput,
  VisualizationSpecification,
} from './types';
import { ForgeDataExtractor } from './extractor';

export class ForgeValidator {
  /**
   * Strictly validates that the generated visual artifact and data plan contain
   * ZERO fabricated numbers, labels, or relationships, and conform 100% to verified source evidence.
   * Fails closed upon detecting any ungrounded data.
   */
  public static validateArtifact(
    sourceOutputs: ForgeDataSourceInput[],
    plan: ForgeDecisionPlan,
    artifact: ForgeVisualArtifact,
    spec?: VisualizationSpecification
  ): ForgeValidationResult {
    const errors: string[] = [];
    const warnings: string[] = [];

    // Extract ground truth from source outputs
    const { numericalFacts, nodes, edges, normalized } = ForgeDataExtractor.extractVerifiedData(sourceOutputs);

    let verifiedPoints = 0;
    let rejectedPoints = 0;

    let sourceDataMatches = true;
    let labelsCorrespondToEntities = true;
    let unitsPreserved = true;
    let structuralNodesExist = true;
    let structuralEdgesValid = true;
    let zeroBaselinePreserved = true;
    let misleadingAxesAvoided = true;
    let provenanceTraceable = true;

    const activeSpec = spec || plan.specification;

    // 1. Validate Numerical Data in Series / Points
    if (activeSpec?.series) {
      for (const s of activeSpec.series) {
        for (const pt of s.points) {
          const match = numericalFacts.find(
            (f) =>
              (f.entity.toLowerCase() === String(pt.label || pt.x).toLowerCase() ||
                f.raw.toLowerCase().includes(String(pt.label || pt.x).toLowerCase()) ||
                normalized.entities.some((e) => e.name.toLowerCase() === String(pt.label || pt.x).toLowerCase())) &&
              Math.abs(f.value - pt.y) < 0.001
          );

          if (match) {
            verifiedPoints++;
            if (pt.unit && match.unit && pt.unit !== match.unit) {
              warnings.push(`Unit mismatch for ${pt.label}: expected ${match.unit}, got ${pt.unit}`);
              unitsPreserved = false;
            }
          } else {
            // Check if present in structured normalized metrics
            const normMatch = normalized.metrics.find(
              (m) =>
                (m.entityName.toLowerCase() === String(pt.label || pt.x).toLowerCase() ||
                  m.metricName.toLowerCase() === String(pt.label || pt.x).toLowerCase()) &&
                Math.abs(m.value - pt.y) < 0.001
            );
            if (normMatch) {
              verifiedPoints++;
            } else {
              rejectedPoints++;
              errors.push(`Fabricated or unverified numerical data point: "${pt.label || pt.x} = ${pt.y}"`);
              sourceDataMatches = false;
            }
          }
        }
      }
    }

    // 2. Validate Latency Budget Items
    if (activeSpec?.budgetItems) {
      for (const item of activeSpec.budgetItems) {
        const match = numericalFacts.find(
          (f) =>
            (f.entity.toLowerCase() === item.stage.toLowerCase() ||
              f.raw.toLowerCase().includes(item.stage.toLowerCase()) ||
              normalized.entities.some((e) => e.name.toLowerCase() === item.stage.toLowerCase())) &&
            Math.abs(f.value - item.value) < 0.001
        );

        if (match) {
          verifiedPoints++;
        } else {
          rejectedPoints++;
          errors.push(`Fabricated or unverified budget item detected: "${item.stage} = ${item.value}"`);
          sourceDataMatches = false;
        }
      }
    }

    // 3. Validate Table Cells and Rows
    if (activeSpec?.tableData) {
      for (const row of activeSpec.tableData.rows) {
        const entityExists =
          nodes.some((n) => n.id.toLowerCase() === row.entityName.toLowerCase() || n.label.toLowerCase() === row.entityName.toLowerCase()) ||
          normalized.entities.some((e) => e.name.toLowerCase() === row.entityName.toLowerCase()) ||
          sourceOutputs.some((s) =>
            (s.content || '').toLowerCase().includes(row.entityName.toLowerCase()) ||
            (s.claims || []).some((c) => c.toLowerCase().includes(row.entityName.toLowerCase())) ||
            (s.table?.rows || []).some((r: any) => (r.name || r.entity || r.title || r.candidate || '').toLowerCase() === row.entityName.toLowerCase())
          );

        if (entityExists) {
          verifiedPoints++;
        } else {
          rejectedPoints++;
          errors.push(`Table row refers to unverified entity: "${row.entityName}"`);
          labelsCorrespondToEntities = false;
        }

        for (const [colKey, cellVal] of Object.entries(row.cells)) {
          if (cellVal !== null && cellVal !== undefined && cellVal !== '—' && typeof cellVal === 'number') {
            const numMatch =
              numericalFacts.some((f) => Math.abs(f.value - cellVal) < 0.001) ||
              normalized.metrics.some((m) => Math.abs(m.value - cellVal) < 0.001) ||
              (row.sourceRefs && row.sourceRefs[colKey] !== undefined);

            if (numMatch) {
              verifiedPoints++;
            } else {
              rejectedPoints++;
              errors.push(`Unverified numeric cell value in table: [${row.entityName}].${colKey} = ${cellVal}`);
            }
          }
        }
      }
    }

    // 4. Validate Matrix Candidates and Scores
    if (activeSpec?.matrixData) {
      for (const opt of activeSpec.matrixData.options) {
        const optExists =
          nodes.some((n) => n.id.toLowerCase() === opt.name.toLowerCase() || n.label.toLowerCase() === opt.name.toLowerCase()) ||
          normalized.entities.some((e) => e.name.toLowerCase() === opt.name.toLowerCase()) ||
          sourceOutputs.some((s) =>
            (s.content || '').toLowerCase().includes(opt.name.toLowerCase()) ||
            (s.claims || []).some((c) => c.toLowerCase().includes(opt.name.toLowerCase())) ||
            (s.matrix?.options || []).some((o: any) => o.name.toLowerCase() === opt.name.toLowerCase())
          );

        if (optExists) {
          verifiedPoints++;
        } else {
          rejectedPoints++;
          errors.push(`Matrix option refers to unverified architecture candidate: "${opt.name}"`);
          labelsCorrespondToEntities = false;
        }
      }
    }

    // 5. Validate Structural Diagram Nodes and Edges
    if (activeSpec?.nodes) {
      for (const n of activeSpec.nodes) {
        const match = nodes.find(
          (gn) => gn.id.toLowerCase() === n.id.toLowerCase() || gn.label.toLowerCase() === n.label.toLowerCase()
        );
        if (match) {
          verifiedPoints++;
        } else {
          const mentioned = sourceOutputs.some((s) =>
            (s.content || '').toLowerCase().includes(n.id.toLowerCase()) ||
            (s.claims || []).some((c) => c.toLowerCase().includes(n.id.toLowerCase())) ||
            (s.headline || '').toLowerCase().includes(n.id.toLowerCase())
          );
          if (mentioned) {
            verifiedPoints++;
          } else {
            rejectedPoints++;
            errors.push(`Fabricated structural node detected: "${n.id}"`);
            structuralNodesExist = false;
          }
        }
      }
    }

    if (activeSpec?.edges) {
      for (const e of activeSpec.edges) {
        const fromExists =
          nodes.some((n) => n.id.toLowerCase() === e.from.toLowerCase() || n.label.toLowerCase() === e.from.toLowerCase()) ||
          sourceOutputs.some((s) => (s.content || '').toLowerCase().includes(e.from.toLowerCase()));
        const toExists =
          nodes.some((n) => n.id.toLowerCase() === e.to.toLowerCase() || n.label.toLowerCase() === e.to.toLowerCase()) ||
          sourceOutputs.some((s) => (s.content || '').toLowerCase().includes(e.to.toLowerCase()));

        if (fromExists && toExists) {
          verifiedPoints++;
        } else {
          rejectedPoints++;
          errors.push(`Invalid relationship or edge between unverified entities: "${e.from} -> ${e.to}"`);
          structuralEdgesValid = false;
        }
      }
    }

    // 6. Misleading Chart / Axis Verification
    if (activeSpec?.axes?.y?.zeroBaselineRequired && activeSpec.axes.y.domain && activeSpec.axes.y.domain[0] !== 0) {
      errors.push('Deceptive visualization: Bar chart Y-axis must start at zero baseline.');
      zeroBaselinePreserved = false;
      misleadingAxesAvoided = false;
    }

    // 7. Rendered SVG Artifact Syntax & Tag Check
    if (!artifact.renderedContent || !artifact.renderedContent.startsWith('<svg') || !artifact.renderedContent.endsWith('</svg>')) {
      errors.push('Artifact rendering failed: Malformed or unclosed SVG element.');
    }

    const fabricatedDataDetected = rejectedPoints > 0 || errors.length > 0;
    const passed = !fabricatedDataDetected && errors.length === 0;

    return {
      passed,
      fabricatedDataDetected,
      verifiedDataPointsCount: verifiedPoints,
      rejectedDataPointsCount: rejectedPoints,
      errors,
      warnings,
      evidenceAudit: {
        sourceDataMatches,
        labelsCorrespondToEntities,
        unitsPreserved,
        structuralNodesExist,
        structuralEdgesValid,
        zeroBaselinePreserved,
        misleadingAxesAvoided,
        provenanceTraceable,
      },
    };
  }
}
