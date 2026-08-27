/**
 * Schema-divergent JSON regression suite.
 *
 * Free-tier providers (generic adapter — no response_format, JSON enforced
 * by prompt text only) sometimes return a well-formed JSON document that
 * ignores the requested {headline, content, ...} envelope. The pipeline must
 * NEVER surface the raw JSON string as the user-facing answer — it flattens
 * into readable markdown via MoEEvaluator.flattenJsonToMarkdown, applied in
 * extractCleanText (evaluator), cleanText (composer), and the experts.ts
 * parse fallback.
 *
 * Run: npx tsx --test test/jsonFlatten.test.ts
 */
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';

import { MoEEvaluator } from '../src/moe/evaluator';
import { FinalResponseComposer } from '../src/moe/composer';

// Mirrors the production incident: a specialist answered an SBC-vs-MCU
// comparison with a divergent schema and the raw object reached the chat.
const DIVERGENT_JSON = JSON.stringify({
  overview: 'SBCs and MCUs occupy opposite ends of the embedded spectrum.',
  architecturalDifferences: {
    CPU: { SBC: 'Multi-core ARM Cortex-A @ 1-2 GHz', MCU: 'Cortex-M @ 32-200 MHz' },
    Memory: { SBC: 'DDR4 1-8 GB', MCU: 'SRAM 8-512 KB' },
  },
  useCaseRecommendations: {
    AIEdge: { Preferred: 'SBC', Rationale: 'GPU, Linux libraries, high memory.' },
    RealTimeControl: { Preferred: 'MCU', Rationale: 'Deterministic ISR latency.' },
  },
});

describe('flattenJsonToMarkdown', () => {
  test('flattens nested objects into headings and key/value lines', () => {
    const md = MoEEvaluator.flattenJsonToMarkdown(JSON.parse(DIVERGENT_JSON));
    assert.ok(md.includes('**Overview:** SBCs and MCUs'), 'top-level scalar becomes a bold key/value');
    assert.ok(md.includes('### Architectural Differences'), 'camelCase key is titled');
    assert.ok(md.includes('**SBC:** Multi-core ARM Cortex-A @ 1-2 GHz'));
    assert.ok(md.includes('**MCU:** SRAM 8-512 KB'));
    assert.ok(!md.includes('{'), 'no raw JSON braces survive');
    assert.ok(!md.includes('"overview"'), 'no raw JSON keys survive');
  });

  test('renders arrays as bullet lists', () => {
    const md = MoEEvaluator.flattenJsonToMarkdown({ items: ['one', 'two'] });
    assert.ok(md.includes('- one'));
    assert.ok(md.includes('- two'));
  });

  test('returns empty string for null/undefined/empty object', () => {
    assert.equal(MoEEvaluator.flattenJsonToMarkdown(null), '');
    assert.equal(MoEEvaluator.flattenJsonToMarkdown(undefined), '');
    assert.equal(MoEEvaluator.flattenJsonToMarkdown({}), '');
  });
});

describe('table-aware flattening', () => {
  const devices = [
    { Name: 'Raspberry Pi 5', Cpu: { Cores: 4, Arch: 'ARM Cortex-A76', 'Cpu performance MIPS': 4800 }, 'Power W': 7.5, 'Cost USD': 75, 'Real time capability': false, 'Boot time s': 2.5, Ram: 4096, Gpu: 'VideoCore VII', Eth: 1 },
    { Name: 'NVIDIA Jetson Nano', Cpu: { Cores: 4, Arch: 'ARM Cortex-A57', 'Cpu performance MIPS': 2850 }, 'Power W': 10, 'Cost USD': 99, 'Real time capability': false, 'Boot time s': 3, Ram: 4096, Gpu: 'Maxwell', Eth: 1 },
  ];

  test('wide uniform arrays with a name key transpose to comparison tables', () => {
    const md = MoEEvaluator.flattenJsonToMarkdown(devices);
    assert.ok(md.includes('|  | Raspberry Pi 5 | NVIDIA Jetson Nano |'), 'items become columns');
    assert.ok(md.includes('| Cpu Cores | 4 | 4 |'), 'attributes become rows');
    assert.ok(md.includes('| Real time capability | ✗ | ✗ |'), 'booleans render as glyphs');
    assert.ok(md.includes('| Cpu performance MIPS | 4800 | 2850 |'), 'no duplicated parent prefix');
  });

  test('narrow uniform arrays render as row-per-item tables', () => {
    const md = MoEEvaluator.flattenJsonToMarkdown([
      { Device: 'STM32H743', 'Cost USD': 12, 'MIPS/W': 11666 },
      { Device: 'ESP32', 'Cost USD': 5, 'MIPS/W': 2400 },
    ]);
    assert.ok(md.includes('| Device | Cost USD | MIPS/W |'));
    assert.ok(md.includes('| STM32H743 | 12 | 11666 |'));
  });

  test('non-uniform arrays stay as bullets', () => {
    const md = MoEEvaluator.flattenJsonToMarkdown([{ a: 1 }, { completelyDifferent: true, extra: 'x' }, 'plain string']);
    assert.ok(!md.includes('| --- |'), 'no table for irregular items');
  });

  test('all-scalar objects with 3+ entries render as 2-col tables', () => {
    const md = MoEEvaluator.flattenJsonToMarkdown({
      'Performance per watt': 'cpu / power',
      'Cost per MIPS': 'cost / mips',
      'Memory density': 'ram / cost',
    });
    assert.ok(md.includes('| Performance per watt | cpu / power |'));
  });

  test('cell pipes are escaped so tables do not break', () => {
    const md = MoEEvaluator.flattenJsonToMarkdown([
      { Name: 'a|b', Value: 1 },
      { Name: 'c', Value: 2 },
    ]);
    assert.ok(md.includes('a\\|b'), 'pipe escaped');
  });
});

describe('extractCleanText with divergent JSON', () => {
  test('flattens instead of returning the raw object string', () => {
    const cleaned = MoEEvaluator.extractCleanText(DIVERGENT_JSON);
    assert.ok(!cleaned.startsWith('{'), 'raw JSON must not pass through');
    assert.ok(cleaned.includes('**Overview:**'));
  });

  test('still prefers the content key for conforming envelopes', () => {
    const envelope = JSON.stringify({ headline: 'H', content: 'The real answer.' });
    assert.equal(MoEEvaluator.extractCleanText(envelope), 'The real answer.');
  });

  test('passes plain markdown through untouched', () => {
    const md = '### Answer\n\nSome **bold** text with { inline braces }.';
    assert.equal(MoEEvaluator.extractCleanText(md), md);
  });
});

describe('FinalResponseComposer.cleanText with divergent JSON', () => {
  test('flattens raw JSON without requiring a "content" key', () => {
    const cleaned = FinalResponseComposer.cleanText(DIVERGENT_JSON);
    assert.ok(!cleaned.startsWith('{'), 'raw JSON must not pass through');
    assert.ok(cleaned.includes('### Architectural Differences'));
  });

  test('flattens fenced json blocks', () => {
    const fenced = '```json\n' + DIVERGENT_JSON + '\n```';
    const cleaned = FinalResponseComposer.cleanText(fenced);
    assert.ok(!cleaned.includes('```'), 'fence must be stripped');
    assert.ok(cleaned.includes('**Overview:**'));
  });

  test('unwraps standard envelopes exactly as before', () => {
    const envelope = JSON.stringify({ verdict: 'Consensus verdict text.' });
    assert.equal(FinalResponseComposer.cleanText(envelope), 'Consensus verdict text.');
  });
});
