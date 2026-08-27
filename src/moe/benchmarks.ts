import { MoEGatingNetwork } from './gating';
import { BenchmarkCase } from './types';

export type { BenchmarkCase };

export const MOE_BENCHMARK_SUITE: BenchmarkCase[] = [
  {
    id: 'BM-01',
    name: 'Direct Greeting / Operational Status',
    category: 'direct_chat',
    query: 'Hello ATLAS, what is the system status today?',
    expectedTier: 'TIER_1_DIRECT',
    requiredExperts: ['zenith'],
  },
  {
    id: 'BM-02',
    name: 'Distributed Lock Concurrency Audit',
    category: 'systems_design',
    query: 'Design a distributed lock algorithm using Redis with TTL fencing tokens to prevent split-brain under network partitions.',
    expectedTier: 'TIER_2_TACTICAL_PLANNING',
    requiredExperts: ['kepler', 'vega'],
  },
  {
    id: 'BM-03',
    name: 'TypeScript AST Transformation Engine',
    category: 'code_review',
    query: 'Write a TypeScript function to recursively traverse an AST and replace all synchronous file reads with asynchronous Promises.',
    expectedTier: 'TIER_2_TACTICAL_PLANNING',
    requiredExperts: ['forge'],
  },
  {
    id: 'BM-04',
    name: 'Algorithmic Complexity Formal Proof',
    category: 'deep_reasoning',
    query: 'Prove that the worst-case time complexity of QuickSelect is O(n^2) and explain the median-of-medians linear bound.',
    expectedTier: 'TIER_2_TACTICAL_PLANNING',
    requiredExperts: ['vega'],
  },
  {
    id: 'BM-05',
    name: 'Multi-Model Swarm Strategic Debate',
    category: 'strategic_swarm',
    query: 'Conduct a full swarm debate on migrating from a monolithic architecture to event-driven serverless microservices. Evaluate risk, upside, latency, and cost.',
    expectedTier: 'TIER_3_HIGH_STRATEGIC',
    requiredExperts: ['aphelion', 'perihelion', 'kepler', 'convergence'],
  },
];

export function runMoEBenchmarks() {
  const results = MOE_BENCHMARK_SUITE.map((testCase) => {
    const startTime = Date.now();
    const decision = MoEGatingNetwork.evaluate({ query: testCase.query, explicitSwarm: testCase.category === 'strategic_swarm' });
    const elapsedMs = Date.now() - startTime;

    const tierMatched = decision.routingTier === testCase.expectedTier;
    const missingExperts = testCase.requiredExperts.filter((exp) => !decision.selectedExperts.includes(exp as any));
    const expertsMatched = missingExperts.length === 0;

    const passed = tierMatched && expertsMatched;

    return {
      testId: testCase.id,
      name: testCase.name,
      category: testCase.category,
      passed,
      elapsedMs,
      expectedTier: testCase.expectedTier,
      actualTier: decision.routingTier,
      selectedExperts: decision.selectedExperts,
      complexityScore: decision.complexityScore,
      missingExperts,
      dagBatches: decision.executionPlan.length,
    };
  });

  const totalPassed = results.filter((r) => r.passed).length;

  return {
    suiteName: 'ATLAS MoE Gating & Routing Benchmark',
    timestamp: new Date().toISOString(),
    totalCases: results.length,
    passedCases: totalPassed,
    accuracyRate: Number(((totalPassed / results.length) * 100).toFixed(1)),
    results,
  };
}
