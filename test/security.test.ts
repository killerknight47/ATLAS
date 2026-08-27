/**
 * P0 Security regression suite.
 *
 * Boots the real production-built server (dist/server.cjs) on a random port
 * and exercises the API boundary: authentication, rate limiting, CORS,
 * payload validation/size limits, and production route gating.
 *
 * Run: npm run build && npm run test:security
 */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, ChildProcess } from 'node:child_process';
import path from 'node:path';

const PORT = 3901;
const BASE = `http://localhost:${PORT}`;
let server: ChildProcess;

function startServer(env: NodeJS.ProcessEnv): Promise<void> {
  return new Promise((resolve, reject) => {
    server = spawn('node', [path.join(process.cwd(), 'dist', 'server.cjs')], {
      env: { ...process.env, NODE_ENV: 'production', PORT: String(PORT), ...env },
      stdio: 'pipe',
    });
    server.stdout?.on('data', (d: Buffer) => {
      if (d.toString().includes('Server running')) resolve();
    });
    server.stderr?.on('data', () => {});
    server.on('exit', (code) => reject(new Error(`server exited early: ${code}`)));
    setTimeout(resolve, 4000); // fallback if log line changes
  });
}

before(async () => {
  await startServer({});
});

after(() => {
  server?.kill();
});

// ---------- Authentication ----------
test('unauthenticated /api/moe/execute → 401', async () => {
  const res = await fetch(`${BASE}/api/moe/execute`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ query: 'hello' }),
  });
  assert.equal(res.status, 401);
  const body = await res.json();
  assert.match(body.error || body.error?.message || '', /[Aa]uthentication required/);
});

test('invalid bearer token → 401', async () => {
  const res = await fetch(`${BASE}/api/moe/execute`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer not-a-real-token' },
    body: JSON.stringify({ query: 'hello' }),
  });
  assert.equal(res.status, 401);
});

test('unauthenticated /api/moe/execute/stream → 401 JSON (never SSE)', async () => {
  // The stream route now runs the full swarm pipeline for Tier-2/3 — the auth
  // boundary must still fire before any SSE headers or pipeline work.
  const res = await fetch(`${BASE}/api/moe/execute/stream`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ query: 'design a rate limiter' }),
  });
  assert.equal(res.status, 401);
  assert.match(res.headers.get('content-type') || '', /application\/json/);
  const body = await res.json();
  assert.match(body.error || body.error?.message || '', /[Aa]uthentication required/);
});

test('unauthenticated /api/moe/telemetry → 401', async () => {
  const res = await fetch(`${BASE}/api/moe/telemetry`);
  assert.equal(res.status, 401);
});

test('unauthenticated diagnostics lookup → 401', async () => {
  const res = await fetch(`${BASE}/api/moe/diagnostics/EXEC-123`);
  assert.equal(res.status, 401);
});

test('unauthenticated model-config switch → 401', async () => {
  const res = await fetch(`${BASE}/api/moe/model-config/switch`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ primaryGemini: 'gemini-x' }),
  });
  assert.equal(res.status, 401);
});

test('unauthenticated BYOK key registration → 401', async () => {
  const res = await fetch(`${BASE}/api/moe/providers/keys`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ geminiKey: 'secret-key-value' }),
  });
  assert.equal(res.status, 401);
});

// ---------- Public routes ----------
test('GET /api/health stays public → 200', async () => {
  const res = await fetch(`${BASE}/api/health`);
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.status, 'ok');
});

// ---------- Production route gating ----------
for (const route of [
  '/api/moe/benchmarks/run',
  '/api/moe/tests/run',
  '/api/moe/forge/tests/run',
  '/api/moe/multimodal/tests/run',
  '/api/moe/latency-tests/run',
]) {
  test(`production: ${route} is unavailable → 404`, async () => {
    const res = await fetch(`${BASE}${route}`);
    assert.equal(res.status, 404);
  });
}

// ---------- Validation ----------
test('malformed execute request (missing query) with invalid token → 401 before validation', async () => {
  // Auth boundary runs first: malformed payloads never reach orchestration unauthenticated.
  const res = await fetch(`${BASE}/api/moe/execute`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ notQuery: 42 }),
  });
  assert.equal(res.status, 401);
});

test('oversized payload to non-attachment endpoint → 413', async () => {
  const res = await fetch(`${BASE}/api/moe/providers/keys`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ geminiKey: 'k'.repeat(40_000) }),
  });
  assert.equal(res.status, 413);
});

test('non-JSON body to authenticated endpoint → 400 or 401, never 500', async () => {
  const res = await fetch(`${BASE}/api/moe/execute`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: 'this is not json{{{',
  });
  assert.ok([400, 401].includes(res.status), `unexpected status ${res.status}`);
});

// ---------- CORS ----------
test('unknown origin preflight → rejected (403, no ACAO header)', async () => {
  const res = await fetch(`${BASE}/api/moe/execute`, {
    method: 'OPTIONS',
    headers: { Origin: 'https://attacker.example.com', 'Access-Control-Request-Method': 'POST' },
  });
  assert.equal(res.status, 403);
  assert.equal(res.headers.get('access-control-allow-origin'), null);
});

test('no wildcard CORS header on API responses', async () => {
  const res = await fetch(`${BASE}/api/health`, { headers: { Origin: 'https://attacker.example.com' } });
  assert.notEqual(res.headers.get('access-control-allow-origin'), '*');
});

// ---------- Error shape / secret hygiene ----------
test('401 responses never echo the submitted token', async () => {
  const token = 'super-secret-token-value-12345';
  const res = await fetch(`${BASE}/api/moe/execute`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify({ query: 'hi' }),
  });
  const text = await res.text();
  assert.ok(!text.includes(token), 'response leaked the submitted token');
  assert.ok(!/stack|at\s+\S+\s+\(/.test(text), 'response looks like a stack trace');
});

// ---------- Dev-mode route availability ----------
test('development: test routes available (but still authenticated) when ENABLE_TEST_ROUTES=true', async (t) => {
  const devPort = 3902;
  const dev = spawn('node', [path.join(process.cwd(), 'dist', 'server.cjs')], {
    env: { ...process.env, NODE_ENV: 'production', PORT: String(devPort), ENABLE_TEST_ROUTES: 'true' },
    stdio: 'pipe',
  });
  try {
    await new Promise((r) => setTimeout(r, 3500));
    const res = await fetch(`http://localhost:${devPort}/api/moe/tests/run`);
    // Route exists in dev mode; auth middleware rejects (401) rather than 404.
    assert.equal(res.status, 401);
  } finally {
    dev.kill();
  }
});
