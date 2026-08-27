import { DmlFileChange, DmlReport, DmlSession } from './types';

/** Build the final session report from executed step results. */
export function buildReport(session: DmlSession, finalStatus?: DmlReport['status']): DmlReport {
  const completed = session.stepResults.filter((r) => r.status === 'COMPLETED');
  const failed = session.stepResults.filter((r) => r.status === 'FAILED');
  const skipped = session.stepResults.filter((r) => r.status === 'SKIPPED');

  const filesChanged: DmlFileChange[] = session.stepResults
    .filter((r) => r.status === 'COMPLETED' && r.output && typeof r.output === 'object' && 'type' in (r.output as any) && 'path' in (r.output as any))
    .map((r) => {
      const out = r.output as any;
      return {
        path: String(out.path),
        type: out.type as DmlFileChange['type'],
        linesAdded: Number(out.linesAdded) || 0,
        linesRemoved: Number(out.linesRemoved) || 0,
        checksumBefore: out.checksumBefore,
        checksumAfter: out.checksumAfter,
      };
    });

  const providerUsage: Record<string, number> = {};
  for (const r of session.stepResults) {
    if (r.providerUsed) {
      providerUsage[r.providerUsed] = (providerUsage[r.providerUsed] || 0) + 1;
    }
  }

  const tokenBreakdown: Record<string, number> = {};
  for (const r of session.stepResults) {
    if (r.tokensUsed > 0) {
      tokenBreakdown[`step_${r.stepId}`] = r.tokensUsed;
    }
  }

  const status =
    finalStatus ??
    (session.status === 'COMPLETED' ? 'COMPLETED' : session.status === 'ABORTED' ? 'ABORTED' : 'FAILED');

  const moeOutputs = session.stepResults
    .filter((r) => r.status === 'COMPLETED' && r.output && typeof (r.output as any)?.response === 'string')
    .map((r) => (r.output as any).response as string);

  const summary =
    status === 'COMPLETED'
      ? `Goal completed: ${completed.length} step(s) succeeded, ${skipped.length} skipped, ${session.tokensUsed} tokens used.` +
        (moeOutputs.length > 0 ? `\n\nFinal output:\n${moeOutputs[moeOutputs.length - 1]}` : '')
      : `Goal ${status.toLowerCase()}: ${completed.length} step(s) succeeded, ${failed.length} failed, ${skipped.length} skipped.` +
        (failed.length > 0 && failed[0].error ? `\nLast error: ${failed[failed.length - 1].error!.message}` : '');

  return {
    sessionId: session.id,
    status,
    summary,
    filesChanged,
    buildStatus: 'not_run',
    nextSteps: status === 'COMPLETED' ? [] : ['Review the failed step and resubmit or adjust the goal.'],
    executionLog: session.stepResults,
    tokenUsage: { used: session.tokensUsed, budget: session.tokensBudget, breakdown: tokenBreakdown },
    providerUsage,
    generatedAt: Date.now(),
  };
}
