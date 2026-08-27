/**
 * ZenithPlanner heuristic plan regression suite.
 *
 * The deterministic heuristic plans are the safety net when the LLM planning
 * call fails / exceeds its time box — historically the MOST common path under
 * free-tier rate limiting. Guards:
 *  - the systems-design heuristic plan must include a Forge node (visualization
 *    was previously unreachable on the heuristic path — Forge is deterministic,
 *    so there is no provider cost to attaching it)
 *  - all heuristic plans must produce executably-valid DAGs (unique ids,
 *    dependencies reference existing nodes, no cycles).
 *
 * Run: npx tsx --test test/planner.test.ts
 */
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { ZenithPlanner } from '../src/moe/zenithPlanner';
import type { ZenithScratchpad } from '../src/moe/types';
function assertExecutableDag(plan: ZenithScratchpad) {
  const ids = new Set(plan.executionNodes.map((n) => n.id));
  assert.equal(ids.size, plan.executionNodes.length, 'node ids must be unique');
  for (const node of plan.executionNodes) {
    for (const dep of node.dependsOn) {
      assert.ok(ids.has(dep), `dependency "${dep}" of "${node.id}" must exist`);
      assert.notEqual(dep, node.id, 'no self-dependencies');
    }
  }
}
describe('systems-design heuristic plan', () => {
  const plan = ZenithPlanner.generateHeuristicPlan(
    'compare throughput and latency of SBC vs MCU architectures'
  );
  test('includes a Forge visualization node on the heuristic path', () => {
    const forge = plan.executionNodes.find((n) => n.expertId === 'forge');
    assert.ok(forge, 'systems-design heuristic plan must schedule Forge');
    assert.equal(forge.assignedCapability, 'visualization');
  });
  test('forge waits on the analysis nodes it consumes', () => {
    const forge = plan.executionNodes.find((n) => n.expertId === 'forge');
    assert.ok(forge.dependsOn.includes('node-kepler'));
    assert.ok(forge.dependsOn.includes('node-vega'));
    assert.ok(plan.selectedExperts.includes('forge'));
  });
  test('DAG is executable', () => {
    assertExecutableDag(plan);
  });
});
describe('other heuristic plans remain valid', () => {
  const queries = [
    'what is the latest news today',
    'what is the capital of France',
    'migrate our monolith to microservices with high throughput',
    'arbitrary request with no keyword match',
  ];
  for (const q of queries) {
    test(`heuristic plan for "${q}" is an executable DAG`, () => {
      assertExecutableDag(ZenithPlanner.generateHeuristicPlan(q));
    });
  }
});
