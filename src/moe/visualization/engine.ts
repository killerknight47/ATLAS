import {
  ForgeScopedInput,
  ForgeDecisionPlan,
  ForgeVisualArtifact,
  ForgeValidationResult,
  ForgeVisualizationOutput,
  ForgeTelemetryMetrics,
  VisualizationSpecification,
} from './types';
import { ForgePlanner } from './planner';
import { ForgeRenderer } from './renderer';
import { ForgeValidator } from './validator';

export class ForgeVisualizationEngine {
  /**
   * Main entry point for Forge's Hybrid Visualization Capability.
   * UPSTREAM VERIFIED DATA → STRUCTURED NIR → DETERMINISTIC SPEC → GROUNDED SVG ARTIFACT
   */
  public static async execute(input: ForgeScopedInput): Promise<ForgeVisualizationOutput> {
    const totalStart = Date.now();

    // 1. Planning Phase
    const planStart = Date.now();
    let plan: ForgeDecisionPlan;
    try {
      plan = ForgePlanner.planVisualization(input);
    } catch (err: any) {
      const planDuration = Date.now() - planStart;
      return this.buildFailureOutput(
        'Planning failed: ' + (err?.message || String(err)),
        planDuration,
        Date.now() - totalStart
      );
    }
    const forgePlanningMs = Date.now() - planStart;

    if (!plan.visualizationRecommended || !plan.specification) {
      return {
        expertId: 'forge',
        visualizationRecommended: false,
        sourceData: [],
        validation: {
          passed: true,
          fabricatedDataDetected: false,
          verifiedDataPointsCount: 0,
          rejectedDataPointsCount: 0,
          errors: [],
          warnings: [],
          evidenceAudit: {
            sourceDataMatches: true,
            labelsCorrespondToEntities: true,
            unitsPreserved: true,
            structuralNodesExist: true,
            structuralEdgesValid: true,
            zeroBaselinePreserved: true,
            misleadingAxesAvoided: true,
            provenanceTraceable: true,
          },
        },
        description: plan.reason,
        generationTimeMs: Date.now() - totalStart,
        telemetry: {
          forgePlanningMs,
          forgeCodeGenerationMs: 0,
          forgeRenderingMs: 0,
          forgeValidationMs: 0,
          forgeTotalMs: Date.now() - totalStart,
          artifactCount: 0,
          visualizationType: 'none',
          renderStatus: 'SKIPPED',
        },
        status: 'SKIPPED',
        reason: plan.reason,
        groundingAudit: {
          status: 'PASSED',
          groundedPointsCount: 0,
          totalDataPointsCount: 0,
          fabricationsDetected: 0,
        },
        plan: {
          selectedType: 'none',
          reason: plan.reason,
        },
      };
    }

    // 2. Code Generation & Specification Phase
    const codeGenStart = Date.now();
    const specsToRender: VisualizationSpecification[] = plan.multiPlans && plan.multiPlans.length > 0
      ? plan.multiPlans
      : [plan.specification];
    const forgeCodeGenerationMs = Date.now() - codeGenStart;

    // 3. Rendering Phase
    const renderStart = Date.now();
    const renderedArtifacts: ForgeVisualArtifact[] = [];
    try {
      for (const spec of specsToRender) {
        const art = ForgeRenderer.render(plan.extractedData!, spec);
        renderedArtifacts.push(art);
      }
    } catch (err: any) {
      return this.buildFailureOutput(
        'Rendering failed: ' + (err?.message || String(err)),
        forgePlanningMs,
        Date.now() - totalStart,
        plan.visualizationType
      );
    }
    const forgeRenderingMs = Date.now() - renderStart;

    // 4. Validation & Grounding Audit Phase
    const validationStart = Date.now();
    let combinedValidation: ForgeValidationResult = {
      passed: true,
      fabricatedDataDetected: false,
      verifiedDataPointsCount: 0,
      rejectedDataPointsCount: 0,
      errors: [],
      warnings: [],
      evidenceAudit: {
        sourceDataMatches: true,
        labelsCorrespondToEntities: true,
        unitsPreserved: true,
        structuralNodesExist: true,
        structuralEdgesValid: true,
        zeroBaselinePreserved: true,
        misleadingAxesAvoided: true,
        provenanceTraceable: true,
      },
    };

    for (let i = 0; i < renderedArtifacts.length; i++) {
      const art = renderedArtifacts[i];
      const spec = specsToRender[i];
      const val = ForgeValidator.validateArtifact(input.sourceOutputs, plan, art, spec);
      combinedValidation.verifiedDataPointsCount += val.verifiedDataPointsCount;
      combinedValidation.rejectedDataPointsCount += val.rejectedDataPointsCount;
      combinedValidation.errors.push(...val.errors);
      combinedValidation.warnings.push(...val.warnings);
      if (!val.passed || val.fabricatedDataDetected) {
        combinedValidation.passed = false;
        combinedValidation.fabricatedDataDetected = true;
      }
    }
    const forgeValidationMs = Date.now() - validationStart;

    // If validation failed or fabrication detected, fail closed safely
    if (!combinedValidation.passed || combinedValidation.fabricatedDataDetected) {
      const forgeTotalMs = Date.now() - totalStart;
      return {
        expertId: 'forge',
        visualizationRecommended: true,
        visualizationType: plan.visualizationType,
        title: plan.title,
        sourceData: [],
        validation: combinedValidation,
        description: `Visualization rejected due to evidence gap / ungrounded claims: ${combinedValidation.errors.join('; ')}`,
        generationTimeMs: forgeTotalMs,
        telemetry: {
          forgePlanningMs,
          forgeCodeGenerationMs,
          forgeRenderingMs,
          forgeValidationMs,
          forgeTotalMs,
          artifactCount: 0,
          visualizationType: plan.visualizationType || 'unknown',
          renderStatus: 'DATA_GAP_REJECTED',
        },
        status: 'DATA_GAP_REJECTED',
        reason: `Evidence/data gap detected: ${combinedValidation.errors.join('; ')}`,
        groundingAudit: {
          status: 'DATA_GAP_REJECTED',
          groundedPointsCount: combinedValidation.verifiedDataPointsCount,
          totalDataPointsCount: combinedValidation.verifiedDataPointsCount + combinedValidation.rejectedDataPointsCount,
          fabricationsDetected: combinedValidation.rejectedDataPointsCount,
        },
        plan: {
          selectedType: plan.visualizationType || 'unknown',
          reason: plan.reason,
        },
      };
    }

    const forgeTotalMs = Date.now() - totalStart;
    const primaryArtifact = renderedArtifacts[0];

    // Summarize source verified numbers
    const sourceData = input.sourceOutputs.map((s) => ({
      sourceExpert: s.expertId,
      verifiedEntities: plan.extractedData?.entities.map((e) => e.name) || [],
      verifiedNumbers: plan.extractedData?.metrics.map((m) => ({ key: m.metricName, val: m.value, unit: m.unit })) || [],
    }));

    return {
      expertId: 'forge',
      visualizationRecommended: true,
      visualizationType: plan.visualizationType,
      title: plan.title,
      artifact: primaryArtifact,
      artifacts: renderedArtifacts,
      svg: primaryArtifact?.renderedContent,
      sourceData,
      validation: combinedValidation,
      description: `Grounded ${plan.visualizationType} successfully generated across ${renderedArtifacts.length} artifact(s) with ${combinedValidation.verifiedDataPointsCount} verified data points.`,
      generationTimeMs: forgeTotalMs,
      telemetry: {
        forgePlanningMs,
        forgeCodeGenerationMs,
        forgeRenderingMs,
        forgeValidationMs,
        forgeTotalMs,
        artifactCount: renderedArtifacts.length,
        visualizationType: plan.visualizationType || 'unknown',
        renderStatus: 'SUCCESS',
      },
      status: 'SUCCESS',
      specification: plan.specification,
      groundingAudit: {
        status: 'PASSED',
        groundedPointsCount: combinedValidation.verifiedDataPointsCount,
        totalDataPointsCount: combinedValidation.verifiedDataPointsCount,
        fabricationsDetected: 0,
      },
      plan: {
        selectedType: plan.visualizationType || 'unknown',
        reason: plan.reason,
      },
      summary: `Generated ${plan.visualizationType} (${plan.category}) grounded strictly in verified upstream specialist telemetry.`,
    };
  }

  private static buildFailureOutput(
    errMsg: string,
    planningMs: number,
    totalMs: number,
    type?: string
  ): ForgeVisualizationOutput {
    return {
      expertId: 'forge',
      visualizationRecommended: false,
      sourceData: [],
      validation: {
        passed: false,
        fabricatedDataDetected: false,
        verifiedDataPointsCount: 0,
        rejectedDataPointsCount: 0,
        errors: [errMsg],
        warnings: [],
        evidenceAudit: {
          sourceDataMatches: false,
          labelsCorrespondToEntities: false,
          unitsPreserved: false,
          structuralNodesExist: false,
          structuralEdgesValid: false,
          zeroBaselinePreserved: false,
          misleadingAxesAvoided: false,
          provenanceTraceable: false,
        },
      },
      description: errMsg,
      generationTimeMs: totalMs,
      telemetry: {
        forgePlanningMs: planningMs,
        forgeCodeGenerationMs: 0,
        forgeRenderingMs: 0,
        forgeValidationMs: 0,
        forgeTotalMs: totalMs,
        artifactCount: 0,
        visualizationType: type || 'none',
        renderStatus: 'FAILED',
      },
      status: 'FAILED',
      reason: errMsg,
      groundingAudit: {
        status: 'FAILED',
        groundedPointsCount: 0,
        totalDataPointsCount: 0,
        fabricationsDetected: 0,
      },
      plan: {
        selectedType: type || 'none',
        reason: errMsg,
      },
    };
  }
}
