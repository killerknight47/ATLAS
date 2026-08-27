# ATLAS Constellation Engine — System Architecture & Implementation Guide

> Single consolidated reference for the whole system. This file absorbs the
> retired `ARCHITECTURE.md`, `P0_HARDENING_REPORT.md`, `PRODUCTION_EVALUATION.md`,
> and `UPDATES_SNAPSHOT.md`. Requirement/source documents (`*.docx`) remain as
> separate source files; this document describes what is actually built.

## 1. Overview

**ATLAS Constellation Engine** is a full-stack hierarchical Mixture of Experts (MoE) application. The runtime is:

- a **React 19 SPA** (Vite + Tailwind + Framer Motion) delivered as a SPA,
- an **Express 4** Node.js server exposing a **35-route MoE/DML/Engine API** for orchestration,
- **Firebase Auth + Firestore** for optional persistence and cross-device sync,
- a **BYOK Multi-Provider Pool** (Gemini · Groq · OpenRouter · OpenAI-compatible, plus any number of compatible OpenAI-style providers you bring) with health-aware candidate ranking, rate-limit cooldown, failover, and per-provider concurrency limits,
- a **Decision-Making Layer (DML)** that turns natural-language goals into gated, tool-executing plans — chat-triggered, scheduled, or webhook-triggered.

The *defining* behavioral property: **the amount of orchestration machinery invoked scales with query complexity.** Simple facts greet themselves straight to a direct provider call; complex audits deploy a 6-node, 3-layer parallel+sequential DAG with convergence.

---

## 2. Technology stack

| Layer | Technologies |
| --- | --- |
| Frontend | React 19 · TypeScript 5.8 · Vite 6 · Tailwind CSS 4 · Lucide · Framer Motion 12 · Recharts 3.10 · React Markdown |
| Backend | Node.js v22+ · Express 4.21 · tsx (dev) · esbuild (prod bundle) · `@google/genai` SDK |
| Auth/Data (optional) | Firebase Web SDK 12.16 (Auth + Firestore) · firebase-admin (token verification only) · Dual-layer localStorage cache |
| Providers | BYOK Multi-Provider Pool — Gemini · Groq · OpenRouter · OpenAI-compatible (plus any compatible OpenAI-style providers you connected) |

---

## 3. High-level architecture

```
┌──────────────────────────────────────────────────────────────┐
│                      CLIENT (React SPA)                     │
│  App.tsx + Sidebar + ChatMessage + ThinkingIndicator +      │
│  Multimodal viewer + SettingsModal + ProjectModal +         │
│  DmlModeToggle + DmlSessionViewer etc.                      │
└──────────────────────────────┬───────────────────────────────┘
                               │ REST + SSE (30 KB JSON, port 3000)
┌──────────────────────────────▼───────────────────────────────┐
│                  APPLICATION SERVER (server.ts)              │
│                                                              │
│  [MoEGatingNetwork]          (deterministic classifier ≤1ms) │
│       ↓ tier                                                  │
│  ┌ TIER_1_DIRECT ──► [DirectResponsePipeline]                 │
│  │  single plain-text provider call                           │
│  │  + AtlasPersonality (system context, never 2nd stage)      │
│  │  streamed token-by-token over /api/moe/execute/stream      │
│  └─returns clean text + isolated lifecycle metadata           │
│                                                              │
│  ┌ TIER_2/TIER_3 ──► [ZenithPlanner]                          │
│  │  (LLM/JSON plan or deterministic heuristics)               │
│  │  phase timing: providerPlanningMs / scratchpadMs           │
│  │  ──► [MoEDAGScheduler]                                     │
│  │      event-driven, Kahn's cycle check, bounded retries     │
│  │  ──► [MoEEvaluator]                                        │
│  │      verifyExpertOutputs + synthesizeConsensus (det.)      │
│  │  ──► [FinalResponseComposer]                               │
│  │      natural text + isolated execution metadata            │
│  └                                                           │
│  [DML] goal → plan → gated tool execution → report           │
│   chat (/api/dml/*) · scheduler (cron tick) · webhook (HMAC) │
│                                                              │
│  ProviderPool (singleton):                                   │
│   health+latency EMA ranking, failover, cooldown, streaming  │
└──────────────┬────────────────────────────────────────────────┘
               │ adapters: Gemini / Groq / OpenRouter / OpenAI
┌──────────────▼────────────────────────────────────────────────┐
│           PROVIDERS  (BYOK or server keys)                    │
└──────────────────────────────────────────────────────────────┘
```

---

## 3.5 Design language (visual system)

ATLAS uses a **power-user density** visual language: *dense information architecture, sparse visual ornamentation.* Hierarchy comes from spacing, typography, alignment, and tiny luminance steps — **not** from colored cards, thick borders, or neon containers.

**Tonal tokens** (`src/index.css`, the single source of truth): near-black surfaces (`--atlas-bg` `#09090b` → `--atlas-surface-1/2/3`), text at 0.94 / 0.68 / 0.40 opacity, `--atlas-divider` (3.5% white) for the rare structural line, `--atlas-hover`/`--atlas-active` (4.5%/6.5% white) for state, restrained radii (`--radius-control` 7 / `--radius-surface` 10 / `--radius-composer` 12).

Rules the whole app follows:
- **Borders are a last resort.** Separation order: whitespace → type hierarchy → tonal difference → opacity → faint divider → border. Response content sits directly on the canvas (no card-in-card).
- **One primary action per surface** (filled white button: New Chat, + New Task); everything else is ghost/text. Color ≠ interaction hierarchy.
- **Semantic color only as small indicators** (~6–8px dots): green = completed/done, amber = ongoing/in-progress, red = backlog/attention. No saturated rectangles around them; the base interface stays overwhelmingly neutral.
- **Typography carries hierarchy**: normal casing for content, uppercase only for small metadata labels, JetBrains Mono reserved for telemetry (latency/tier/provider) so machine data reads as machine data.
- **Sidebar is a navigation tree, not a dashboard**: compact rows, indent + disclosure chevrons, tonal active state; no search field, no empty-state cards, no per-item borders.
- **The Engine suite uses the same tokens** as the shell — one design system, no second (neon/cyberpunk) vocabulary.

---

## 4. Routing tiers (accurate semantics)

| Tier | Trigger (deterministic) | Resulting execution |
| --- | --- |
| **TIER_1_DIRECT** | ≤160 chars, no complexity signals, and greeting / factual interrogative / simple calculation | `DirectResponsePipeline.execute` / `.executeStream`: one provider call, plain-text, AtlasPersonality system+context. Zero Zenith/DAG/evaluator/convergence/Forge. |
| **TIER_2_TACTICAL_PLANNING** | Any of: reasoning, engineering, planning, systems, risk, market, multimodal matches | Zenith plan → small DAG (1–4 experts) → evaluator → convergence → composer |
| **TIER_3_HIGH_STRATEGIC** | Explicit swarm, dialectic intent, >350 chars, or ≥4 intents | Zenith plan → 6-node 3-layer DAG (root aphelion/perihelion/vega, layer kepler/orbit, then convergence) |

Measured gate example ("What is the capital of China?"):

| Phase | Time |
| --- | --- |
| Gate classification | ~1ms |
| **Before** (old full stack) | Total 9,826ms, `routingMs` 4,653ms (Zenith LLM plan) |
| **After** (Tier-1 fast path) | **≈3ms** with fallback; ≈provider_latency + ~1–3ms once BYOK keys are provided |

> **Note:** numbers above recorded with zero BYOK keys in this environment, which makes `ProviderPool.executeWithFailover` exhaust candidates instantly and return a safe degradation payload. All orchestration stages on Tier 2/3 measured truthfully; provider-critical-path is the placeholder.

---

## 5. Specialist registry (14 experts, `src/moe/experts.ts`)

| Expert | Role | Tier affinity |
| --- | --- | --- |
| `zenith` | Supreme orchestrator & synthesizer | All tiers |
| `vega` | Deep technical reasoning & empirical proof | T2, T3 |
| `kepler` | Systems architecture & engineering trade-offs | T2, T3 |
| `orbit` | Tactical execution planner & milestone decomposer | T2, T3 |
| `spectra` | Multimodal & code/document inspector | T2 |
| `prism` | Multimodal perception & grounded evidence | T2 |
| `iris` | Visual architecture & spatial perception | T2 |
| `telescope` | Live web intelligence & external verification | T2 |
| `aphelion` | Value driver expansionist & growth proponent | T3 |
| `perihelion` | Adversarial risk auditor & failure mode analyst | T3 |
| `luna` | Semantic knowledge & context graph | Auxiliary |
| `forge` | Code synthesis & visualization generator | Auxiliary |
| `gravity` | Context snatcher & workspace state ingestion | Auxiliary |
| `convergence` | Dialectic consensus synthesizer & output stitcher | T3 convergence |

Each expert entry declares (`capabilities: Record)`, temperature, tokens, provider defaults). The gate picks a **sparse minimum-cover** on demand.

### 5a. Role-based classes (organizational map — documentation only)

The 14 experts group into 6 role classes. This classification is a mental model for navigating the system; it has no effect on runtime behavior (the engine stays model-agnostic and gate-driven).

| Class | Experts | What they do |
| --- | --- | --- |
| **Orchestrators** (control plane) | `zenith`, `convergence` | Plan & gate work; stitch divergent outputs into one directive |
| **Analysts** (reasoning core) | `vega`, `kepler`, `orbit` | Proof & root-cause, systems trade-offs, execution planning — the T2/T3 workhorses |
| **Perception** (multimodal input) | `spectra`, `prism`, `iris` | Code/AST inspection, document evidence extraction, visual/spatial perception |
| **Intelligence** (retrieval & context) | `telescope`, `luna`, `gravity` | Live web verification, knowledge graph, workspace state ingestion |
| **Dialectic** (adversarial strategy) | `aphelion`, `perihelion` | Growth thesis vs. adversarial risk audit — the T3 debate pair |
| **Generators** (output artifacts) | `forge` | Deterministic SVG diagrams, tables, latency budgets |
| **Decision Makers** 🆕 | *pending design* | New expert class — awaiting the owner's finalized design. (Not to be confused with the DML / Decision-Making Layer in §8, which is built and live.) |

---

## 6. BYOK ProviderPool and adapters

- `ProviderPool` singleton (`src/moe/providers/pool.ts`), thread-safe per-process.
- Candidates ranked by `(capabilityScore, healthState, latencyEMA, concurrency, preferredProvider bonus)`.
- Candidate selection only includes providers holding a credential (server env key or request-scoped BYOK key). Health is derived from the resolved credential — a BYOK request key rescues a server-keyless provider that would otherwise read as UNAVAILABLE. The keyless include-everything fallback fires only when the request carries no keys at all. — **failover only spans providers you have actually keyed**. With only `GEMINI_API_KEY` set, a Gemini failure is a total outage; add `GROQ_API_KEY`/`OPENROUTER_API_KEY` for real cross-provider failover.
- **One key resolver for every route**: `resolveRequestApiKeys` (`server.ts`) maps every BYOK key (plus any provider-specific account id) with env fallbacks. `/api/moe/execute`, `/api/moe/execute/stream`, `/api/moe/zenith/plan`, the latency battery, and the DML engine all consume it — a provider added anywhere is usable everywhere.
- **Quantizer dispatch** (2026-08-26): parallel DAG nodes are assigned to providers by *strength*, not rotation. `ProviderPool.rankProvidersFor(capability, keys)` ranks credentialed providers for a single capability with no preference bonus; `selectQuantaProvider` (`scheduler.ts`) picks `argmax(score − 15 × inFlight)` so a second concurrent quanta prefers a *different* provider (separate rate-limit buckets → true parallelism) unless the strength gap is decisive. The hint is passed as `preferredProviderId` (+35 soft preference — health/capability scoring inside `executeWithFailover` can still demote it). In-flight counts are tracked per dispatched node and released in `finally`. There is no user-facing provider pin anywhere — the quantizer + failover cascade own all provider selection.
- Failover: bounded retry (configurable ≤2), exponential backoff with jitter, on 429 the provider is placed in `RATE_LIMITED` cooldown for a computed delay; after reset → `RECOVERING`. Retired/invalid model aliases trigger a **same-provider fallbackModel retry once** before failing over; a 429 also tries the provider fallback model once (separate free-tier quota) before moving on; auth failures (401/403) skip the provider immediately (no retries, no model fallback).
- Default model aliases are configured per provider and verified against live catalogs before changing — providers decommission aliases over time, so the pool carries a self-healing remap rather than trusting stale saved names.
- **Self-healing stale aliases:** `server.ts` carries a `DECOMMISSIONED_MODEL_MAP`; a per-user saved model override naming a decommissioned model is transparently remapped to its replacement at config-resolution time.
- Structured **degradation payload** returned if all candidates fail; the composer turns it into a clean human-readable final response rather than a pipeline error.
- Supports both **JSON-schema** envelopes (specialists) and **plain-text** (Tier-1 fast path) via `plainText: true`.

### 6a. Streaming

- `ProviderAdapter.stream()` on every adapter; `ProviderPool.executeWithFailoverStream` adds the full failover orchestration to streaming: pre-token failures (incl. the 404 decommissioned-model → fallbackModel retry) fail over to the next candidate; once the first token has been emitted the stream is committed and a mid-stream failure surfaces as an error (never a silent cross-provider retry that would duplicate tokens).
- `/api/moe/execute/stream` is the SSE entry point. Tier-1 fast-path responses stream token-by-token; Tier-2/3 swarm responses are detected and returned whole over the standard endpoint (never half-streamed).
- OpenRouter SSE framing is reassembled through a line buffer — `data:` lines fragmented across TCP chunks are parsed losslessly (this was a silent-drop bug).
- Gemini streaming sends `thinkingConfig: { thinkingBudget: 0 }` for fast-path latency; a `400 INVALID_ARGUMENT` response retries once without `thinkingConfig` (some model/endpoint combinations reject it). Non-400 errors never retry.
- **Stream idle-timeout guard** (`providers/streamGuard.ts`): every adapter's `stream()` races each read against a resettable idle timer (60s default, overridable via `options.timeoutMs`) so a stalled-but-open stream fails instead of hanging the SSE connection. Pre-token idle timeouts fail over through the pool; post-token ones surface as an error.

### 6b. Compatible OpenAI-style providers

Beyond the four core adapters (Gemini · Groq · OpenRouter · OpenAI), the pool accepts any number of OpenAI-compatible providers behind a shared generic adapter (`providers/genericOpenAIAdapter.ts`). Each participates in failover **only when a credential exists** (server env key or request-scoped BYOK key) — keyless providers are excluded from candidate selection, so adding them never disturbs a keyless deployment.

Notes:
- An account-embedded provider (one whose endpoint URL incorporates an account identifier) needs both the token and the account id; the generic adapter rebuilds its base URL from the request-scoped account id. A token without the account id is treated as no credential.
- The generic adapter never sends `response_format` (not universally supported across every endpoint); JSON output is enforced via the system prompt. It buffers fragmented SSE `data:` lines to avoid silent drops.
- All such providers are credential-gated `costTier: 'free'`; only free-tier-eligible models are configured as defaults.
- Adding one = new config block in `pool.initializeDefaultProviders` + a request API-keys field + validation/redaction lists + a Settings-modal entry.


---

## 7. Security architecture (P0 hardening, shipped 2026-08-21)

Server-side hardening boundary around the engine; no engine behavior changed by it. Middleware lives in `src/api/middleware/` (`auth.ts`, `requestContext.ts`, `rateLimit.ts`, `cors.ts`, `validation.ts`, `errors.ts`).

1. **Authentication.** Firebase ID-token verification via Firebase Admin SDK (`verifyIdToken`). Initialized with only the project ID — verification is cryptographic (Google public certs + project audience), no service-account key needed. All API routes except `/api/health` require auth; `/api/webhooks/trigger` uses its own HMAC scheme instead (§8c). Raw tokens are never logged.
2. **Authorization / ownership.** `requestContext` attaches `{ uid, email, emailVerified, requestId }` derived only from the verified token; `rejectForeignUid` 403s any body whose `uid`/`userId` contradicts the token. Diagnostics are stamped `ownerUid`; foreign diagnostic/session/job IDs get a privacy-preserving 404.
3. **BYOK isolation.** Keys flow request-scoped: body `apiKeys` → `ProviderGenerateOptions.requestApiKeys` → per-candidate `resolveRequestKey` → adapter receives `apiKey` for that call only (per-request client for Gemini, per-request `Authorization` header for fetch-based adapters). The old global `applyUserKeys` mutation is deleted. `/providers/keys` stores nothing server-side; `/providers` exposes only safe metadata.
4. **Rate limiting.** `express-rate-limit`, keyed by verified UID (IP fallback): IP safety 300/min · swarm 5/min · zenith plan 10/min · execute + DML goal/jobs/webhook 20/min · general API 120/min · `/api/health` unrestricted.
5. **CORS.** No wildcard; allowlist from `ATLAS_ALLOWED_ORIGINS` (comma-separated); unknown-origin preflight → 403.
6. **Body limits.** 30 KB normal JSON; 10 MB only on `/api/moe/execute` and `/api/moe/attachments/validate`; clean structured 413.
7. **Validation.** Runtime payload validation on all state-changing/execution routes (query/context sizes, attachment array, apiKeys shape, model alias regex, DML goal/job field checks). Malformed JSON → 400.
8. **Secret / logging protection.** `sanitizeForLogging` redacts key/token/authorization fields recursively; structured errors `{ error: { code, message }, requestId }` — no stack traces, bodies, or tokens in responses/logs.
9. **Model-config isolation.** `ACTIVE_MOE_CONFIG` is read-only defaults; per-user overrides live in `Map<uid, Partial<ModelProviderConfig>>` via `getEffectiveModelConfig(uid)`.
10. **Production vs development routes.** The 5 benchmark/test batteries are gated by `ENABLE_TEST_ROUTES`: production → 404; dev/CI → still require auth.

---

## 8. Decision-Making Layer (DML, `src/dml/`)

The DML is the long-running goal orchestrator on top of the MoE engine. A user submits a natural-language **goal**; the DML decomposes it into a **plan** of tool **steps**, executes them sequentially with human gates, and emits a final **report**. State machine: `QUEUED → PLANNING → RUNNING → (HUMAN_GATE | WAITING_COOLDOWN) → REPORTING → COMPLETED | FAILED | ABORTED` (validated transitions in `session.ts`).

| File | Responsibility |
| --- | --- |
| `types.ts` | Full DML type system: goals/config, plans/steps/results, sessions, human gates, reports, resilience/attempt types, tool contracts, scheduled-job types, `DEFAULT_DML_CONFIG`. |
| `registry.ts` | `ToolRegistry` — registration, lookup, JSON-schema-lite arg validation, category filtering. |
| `tools/fileTools.ts` | `file_read/write/edit/search` + `dir_list`. Sandboxed to `DML_WORKSPACE_ROOT` (path-escape rejected via exported `resolveSafe`); write/edit are gated + destructive. |
| `tools/moeTools.ts` | `moe_generate` (full MoE pipeline via `runMoePipeline`), `moe_plan` (Zenith decomposition), `telemetry_read`. |
| `tools/commTools.ts` | `report_status`, `request_human_input`, `send_prompt` — surfaced via the session progress feed / human gate. |
| `session.ts` | `DmlSessionStore` interface + `InMemorySessionStore` + state-transition validator. Firestore persistence adapter planned (blocked on service-account credentials — admin SDK currently only verifies tokens). |
| `planner.ts` | LLM-assisted decomposition through ProviderPool (plain-text JSON prompt over the registered tool catalog); unknown tools and schema-invalid args are dropped; deterministic single-step `moe_generate` fallback when the LLM plan is unavailable/degraded/invalid. Text-only goals are fully supported (no attachment requirement anywhere). |
| `engine.ts` | Sequential executor: human gates (approve/reject/modify; approved steps are marked so resumed loops don't re-gate), per-step timeouts (race timer cleared on settle — a leaked 120s timer per step was found and fixed), token-budget hard stop, cooperative cancellation, one runner per session. |
| `reporter.ts` | Final `DmlReport`: summary (last MoE output embedded), file changes with checksums, per-step execution log, token/provider usage. |
| `cron.ts` | Minimal 5-field cron parser/matcher (lists, ranges, steps; Vixie dom/dow OR semantics; 7 = Sunday). |
| `jobs.ts` | `DmlJobStore` — in-memory per-user scheduled-job store (max 20 jobs/user, last 10 runs/job kept). Restart loses jobs, consistent with the server's in-memory persistence model. |
| `scheduler.ts` | `DmlScheduler` — 60s tick dispatches due cron jobs through the engine; per-job reentrancy guard; run timeout (10 min default) cancels the session. |

Shared core: `src/moe/runPipeline.ts` is the full MoE pipeline extracted from the old `/api/moe/execute` body (Tier-1 fast path + heavy path). The HTTP route and DML `moe_generate` both call it — extend that function, never duplicate the pipeline.

Provider resilience surface (used by the DML): `ProviderPool.isAvailable / getCooldownRemainingMs / getRankedProviders / getAvailableProviders / getProviderStatus`, and `executeWithFailover` returns `degraded: boolean` so callers can distinguish real provider responses from degradation payloads.

### 8a. Prompt-only activation (Phase 2) — chat UI integration

A DML goal can be submitted from the composer with **no attachments**:

- **`/dml <goal>` prefix** — always routes to the DML (prefix stripped before submission).
- **DML mode toggle** (`DmlModeToggle.tsx`, next to the Swarm toggle): `off → auto → on`. `on` sends every message as a DML goal; `auto` routes only goal-verb directives (`add|fix|write|create|implement|analyze|summarize|generate|refactor|update|build|draft|audit …`); `off` (default) leaves routing to the MoE gate.
- **`DmlSessionViewer.tsx`** renders the session in the chat stream: plan steps with live status, token budget, progress tail, the **human-gate card** (preview + Approve/Reject — the response resumes polling), and the final report (summary, files changed, next steps).
- `App.tsx` submits via `POST /api/dml/goal` then polls `GET /api/dml/session/:id` (2s cadence, 20min cap); gate actions POST to `/act` and resume polling; the terminal state is persisted with the chat message. Attachments, when present, are passed as context metadata (Mode B).

### 8b. Scheduled jobs (Phase 3)

`POST /api/dml/jobs` creates a job: `{ goal, context?, schedule? (5-field cron), output: { type: chat|file|webhook, target? }, enabled? }`. The scheduler's 60s tick finds due jobs (`DmlJobStore.dueJobs`) and runs them through the engine.

- **Unattended-execution policy:** jobs run with `autoApprove: false`; if a job session reaches a human gate the scheduler auto-**REJECTS** it (gated = potentially destructive steps never fire unattended) and the plan continues with that step skipped.
- Output delivery: `chat` keeps the run record on the job (surfaced via `GET /api/dml/jobs`); `file` writes a Markdown report under `DML_WORKSPACE_ROOT` (sandboxed); `webhook` POSTs `{ jobId, sessionId, status, summary }` to the target URL (10s timeout).
- Runs are recorded (`DmlJobRun`: startedAt/endedAt/sessionId/status/summary/error); `nextRunAt` advances after each run.

### 8c. Webhook triggers (Phase 3)

`POST /api/webhooks/trigger` lets external systems (cron-job.org, CI, GitHub Actions) fire DML work without a Firebase token. Authentication is a shared-secret **HMAC-SHA256 over `timestamp.uid.goal`** in `X-DML-Timestamp` / `X-DML-Signature` headers (`src/api/webhooks/verify.ts`), with a ±5-minute timestamp window bounding replay. The endpoint returns **503 unless `DML_WEBHOOK_SECRET` is configured**. Body: `{ uid, jobId }` to trigger an existing job, or `{ uid, goal }` to submit an ad-hoc goal (signed over that goal). Rate-limited like other execution routes.

Unanswered human gates are swept by a 60s engine sweeper: an expired gate auto-rejects its (potentially destructive) step and fails the session, so a session can never sit in HUMAN_GATE forever. Pending DML chunks: observer/adaptor loop (retry/adapt intelligence), shell/code/test tools, Firestore persistence for sessions + jobs, `modelPreference` wiring, session-scoped rate-limit bucket.

---

### 8.4 DML Automations (scheduled + webhook-triggered jobs)

Automations let the DML run goals **unattended**. Two trigger kinds: **cron** (recurring) and **webhook** (external event). Every automation is a `DmlScheduledJob` owned by a uid and executed through the same engine as interactive DML.

**Lifecycle**
1. **Create** (`POST /api/dml/jobs`): validates goal (non-empty, ≤4000 chars), schedule (5-field cron via `cron.ts`, or `null` for webhook-only), output (`chat` | `file` | `webhook`; `file`/`webhook` require a target), capped at **20 jobs per uid**. Webhook output targets are URL-validated.
2. **Schedule** (`scheduler.ts`): a 60s tick scans enabled cron jobs where `nextRunAt <= now`, computes the following `nextRunAt` from the cron expression, and enqueues a run.
3. **Execute** (`engine.ts`): each run opens a DML session for the job's goal and runs the plan. Because there is no human present, **human-gated steps are auto-rejected in unattended mode**, so a job can never stall waiting for approval — it either completes gate-free or fails the gated step. Job runs are subject to the same per-user execution rate limiting as interactive DML.
4. **Record**: each run appends a `DmlJobRun` (`startedAt`, `endedAt`, `status: RUNNING|COMPLETED|FAILED|ABORTED`, `summary`/`error`) to the job's run history (capped, newest first) and updates `lastRunAt`/`lastStatus`/`lastSummary`.

**External triggers** (`POST /api/webhooks/trigger`): unauthenticated-by-design but **HMAC-signed** — `X-DML-Signature` over `${timestamp}.${uid}.${goal}` using `DML_WEBHOOK_SECRET` (route returns 503 when unset). Can fire a stored job by `jobId` or an ad-hoc goal. Execution-rate-limited.

**Reliability**: a **human-gate expiry sweeper** (`GATE_EXPIRY_MS` = 30 min, `gateSweepTimer` on the `Engine`) auto-rejects any gate that outlives its window and fails the owning session, so neither scheduled nor interactive sessions can leak a pending gate forever.

**Storage**: jobs live in an in-memory store (`jobs.ts`) — a Render restart clears them. Firestore persistence for jobs/run-history is the planned upgrade (needs admin service-account creds server-side; current admin SDK only verifies tokens).

**UX**: the **Automations** nav view (`src/components/AutomationsView.tsx`) lists jobs with next-run, last status, and last summary; create via cron presets (hourly / daily / weekdays / weekly / custom) with output type + target; delete per job. Polls `/api/dml/jobs` every 30s.

---

## 9. API endpoints

| Method | Route | Description |
| --- | --- | --- |
| POST | `/api/moe/execute` | Main pipeline. Tier-1 branch fast path; otherwise full Zenith/DAG stack. |
| POST | `/api/moe/execute/stream` | SSE streaming. Tier-1 streams tokens; Tier-2/3 respond `{streamed:false}` so the client re-requests whole via `/execute`. |
| POST | `/api/moe/zenith/plan` | Direct ZENITH plan (heavy-path) request. |
| POST | `/api/moe/scratchpad/action` | Deterministic scratchpad mutations (add/remove/complete/expert updates). |
| POST | `/api/moe/gating/evaluate` | Raw routing decision only. |
| POST | `/api/moe/attachments/validate` | Multimodal attachment pre-check. |
| GET | `/api/moe/experts` | Expert registry snapshot. |
| GET | `/api/moe/telemetry` | Lifetime counters. |
| GET | `/api/moe/diagnostics/:id` | Execution diagnostic trace (owner-scoped 404). |
| GET | `/api/moe/providers` | Provider status (hasKey, health, concurrency, latency EMA). |
| POST | `/api/moe/providers/keys` | Registers BYOK keys. |
| POST | `/api/moe/providers/health` | Health check per adapter. |
| GET | `/api/moe/benchmarks/run` | Gating routing accuracy benchmark. |
| GET | `/api/moe/tests/run` | 36-test regression battery. |
| GET | `/api/moe/forge/tests/run` | Forge visualization tests. |
| GET | `/api/moe/multimodal/tests/run` | Multimodal perception tests. |
| GET | `/api/moe/latency-tests/run` | THREE-tier explicit latency battery (TEST A/B/C). |
| GET | `/api/moe/model-config` | Model/provider config snapshot. |
| POST | `/api/moe/model-config/switch` | Mutates active model aliases (per-user, self-healing stale aliases). |
| GET | `/api/ai/agent-chat` | Legacy single-pass endpoint. |
| POST | `/api/ai/swarm-debate` | Legacy alias → routes through full MoE pipeline. |
| GET | `/api/ai/token-usage` | Token counters. |
| POST | `/api/dml/goal` | Submit a DML goal; returns 202 + sessionId; planning starts asynchronously. |
| GET | `/api/dml/session/:id` | Session status snapshot: plan steps, per-step status, tokens, human gate, progress tail. |
| POST | `/api/dml/session/:id/act` | Respond to a human gate (`APPROVE` / `REJECT` / `MODIFY` with `modifiedArgs`). |
| POST | `/api/dml/session/:id/cancel` | Abort a non-terminal session. |
| GET | `/api/dml/session/:id/report` | Final session report (409 while still running). |
| GET | `/api/dml/registry` | Registered DML tool catalog. |
| POST | `/api/dml/jobs` | Create a scheduled job (cron and/or webhook-triggered). |
| GET | `/api/dml/jobs` | List own jobs incl. run history and nextRunAt. |
| DELETE | `/api/dml/jobs/:id` | Delete own job. |
| POST | `/api/webhooks/trigger` | HMAC-authenticated external trigger (job or ad-hoc goal); 503 without `DML_WEBHOOK_SECRET`. |
| POST | `/api/engine/breakdown-task` | Atlas Engine: decompose a task into 3-5 subtasks (JSON) via the MoE pipeline. |
| POST | `/api/engine/summarize-note` | Atlas Engine: summarize a note, extract tasks + mood (JSON) via the MoE pipeline. |
| GET | `/api/health` | Liveness probe. |

All `/api/dml/*` routes require auth; `/api/dml/goal` and `/api/dml/jobs` use the AI-execution rate limiter; sessions and jobs are uid-scoped (foreign ids → 404). The webhook route is unauthenticated-by-design but HMAC-signed and execution-rate-limited.

---

## 10. Build, test, deploy

| Command | Result |
| --- | --- |
| `npm run dev` | Vite dev server + Express (single port 3000) |
| `npm run build` | Vite static frontend → `dist/`, esbuild server → `dist/server.cjs` |
| `npm start` | Production: `node dist/server.cjs` |
| `npm run lint` | `tsc --noEmit` passes |
| `npm test` | All offline suites: `test:security` (19, boots `dist/server.cjs`) + `test:streaming` (14, SSE/failover regressions) + `test:dml` (15, DML engine/cron/jobs/scheduler/webhook) |

`.env.example` exposes BYOK slots (GEMINI/GROQ/OPENROUTER/OPENAI) plus Firebase optional vars. Never commit `.env`.

Deployment facts: Render blueprint (`render.yaml`, auto-deploy on push). Firebase (Google + Anonymous auth, Firestore with default-deny per-UID rules) is configured via a local `firebase-applet-config.json` — the public template is `firebase-applet-config.example.json` (`VITE_FIREBASE_*` env vars override it).

---

## 11. Production readiness & ops notes

Verdict (post-hardening): **BETA-READY** for personal use, demos, and a small trusted beta. The four pre-launch gaps found on 2026-08-21 (unauthenticated endpoints, no rate limiting, BYOK keys transiting the server, public test endpoints) are all closed — see §7. BYOK keys still transit the server in request bodies by design; disclose this if marketing key privacy.

Known limitations / ops notes:

- **In-memory persistence server-side:** diagnostics, telemetry, DML sessions, model-config overrides, and scheduled jobs are process-memory only — a restart wipes them. Moving them to Firestore needs admin-SDK credentials the deployment does not currently provision.
- **Cold starts on free tier:** 30–60s wake after 15 min idle (Render). Document for beta users or use an always-on instance.
- **Bundle weight:** main chunk 1.12 MB (~296 KB gzip) after code-splitting the suite views — `EngineApp` (555 KB, recharts/canvas-confetti) and `AutomationsView` (8 KB) are lazy chunks that only load when opened. The heavy MoE internals remain in the main chunk; further splitting is the known remedy.
- **Multimodal battery** uses mock payloads; deep provider vision paths need live keys to exercise.
- **Firestore BYOK storage** is rules-protected but not encrypted at rest — acceptable for MVP.
- **Anonymous-auth users** have no stable cross-session identity; their BYOK keys are localStorage-only.
- **No CI yet** — add a GitHub Actions workflow running `npm run lint && npm run build && npm test` per push.
- `node-cron` is a dead dependency (listed, never imported) — the DML scheduler deliberately does not use it; remove the dependency.

Offline test assets: `test/security.test.ts`, `test/streaming.test.ts`, `test/dml.test.ts` run without provider keys (network boundary stubbed, real code paths). Runtime batteries (`/api/moe/*/run`, dev-only) exercise the live pipeline; the latency battery needs live provider keys for full passes and degrades gracefully without them.

---

## 12. Engineering changelog (matching commits, newest last)

1. **Tier-1 fast path** (`pipeline.ts`): direct provider call + persona context, no heavy stack.
2. **Deterministic gate expansion** in `gating.ts` (simple factual/definition/calculation + substring-word-boundary fixes).
3. **Lifecycle telemetry** in `types.ts` (`LifecycleStageTelemetry`) and injected through `server.ts` heavy path.
4. **ZenithPlanner phase split** (`lastPhaseTiming`): provider planning vs scratchpad construction.
5. **Latency battery** in `moe/latencyTests.ts` + route — three explicit complexity tests route through REAL pipeline.
6. **Docs** merged into this file (module reference + API endpoints absorbed from the retired `ARCHITECTURE.md`). Note: this was a *documentation* merge only — the expert registry has always been and remains 14 experts; no experts were ever consolidated or removed.
7. **DML base layer** (`src/dml/`, steps 1–4): session engine + state machine, tool registry with schema validation, initial tool set (moe/file/comm), LLM-assisted planner with deterministic fallback, six `/api/dml/*` routes, final reporting. `runPipeline.ts` extraction shared the execute pipeline between the HTTP route and DML tools. ProviderPool gained its public introspection API + `degraded` flag.
8. **P0 production hardening** (2026-08-21): the §7 security boundary — auth, ownership, request-scoped BYOK, rate limits, CORS, body limits, validation, structured errors, per-user model config, test-route gating, `authenticatedFetch` on the client. Fixed honestly during verification: 429-test fixture (was passing via leaked global keys); scheduler retry off-by-one (counted initial failure as a retry). Also shipped that day: Render deploy, Firebase project migration, rebrand, API-key onboarding popup.
9. **Streaming + provider fixes**: defaults migrated to the providers' current aliases everywhere plus a `DECOMMISSIONED_MODEL_MAP` self-heal for stale saved aliases; stream 400 → retry without the rejected config; buffered SSE reassembly to avoid fragmented `data:` drops; Tier-1 SSE endpoint `/api/moe/execute/stream` + frontend streaming bubble; `executeWithFailoverStream` in the pool. Regression suite added in `test/streaming.test.ts`.
10. **DML Phase 2**: prompt-only activation — `/dml` prefix, tri-state DML mode toggle with goal-verb auto-detection, `DmlSessionViewer` (steps/progress/gates/report), session polling in `App.tsx`. Fixed a DML engine per-step timer leak (Promise.race timeout never cleared; 120s per `moe_generate` step).
11. **DML Phase 3**: scheduled jobs + webhook triggers — cron parser, in-memory job store (20/user cap), 60s-tick scheduler (unattended human gates auto-rejected), `/api/dml/jobs` CRUD, HMAC-signed `/api/webhooks/trigger`. 15 tests in `test/dml.test.ts`.
12. **Docs consolidation** (this change): `P0_HARDENING_REPORT.md`, `PRODUCTION_EVALUATION.md`, and `UPDATES_SNAPSHOT.md` absorbed here and retired; `*.docx` requirement sources kept.
13. **Reliability hardening**: stream idle-timeout guard on all four adapters (`providers/streamGuard.ts`, 60s default) so stalled streams fail instead of hanging SSE; DML human-gate expiry sweeper (expired gates auto-reject and fail the session).
14. **Atlas Engine stitch** (this change): the productivity suite (tasks, node graph, projects, calendar, goals, notes, focus forest, dashboard, ranks) ported into `src/engine/` behind a lazy-loaded **Engine** nav view; **Automations** nav view for DML cron/webhook jobs. The suite's embedded assistant ("Tactical Copilot", direct Gemini in its own server) was removed — its task-decomposer and note-summarizer now call `/api/engine/*`, which route through the constellation MoE pipeline. Engine data syncs via `FirebaseDataService` under `engine_`-prefixed keys (no collision with chat keys). Host chrome/UX (sidebar, header, theme vars) takes precedence; the suite renders inside it.
15. **Power-user density refinement + gamification removal** (this change): Engine suite unified onto the shell's tonal design system — all slate/indigo/emerald/cyan/purple neon chrome replaced with `--atlas-*` tokens; primary actions are filled-white, everything else ghost; status colors reduced to small semantic dots. Gamification bloat removed (`GamificationPanel`, XP/level/military-rank system, achievement badges, demo seed content); stats reduced to functional counters (streak, focus minutes, task/session counts). Sidebar: conversation search removed, Projects collapsed to a compact nav tree (icon-only `+`, no empty-state card, count only when non-zero). All requirement `.docx`/`.pdf` sources consolidated into this file (§12.5) and retired.
16. **ACE ↔ Engine project linking** (this change): an Engine project can be linked 1:1 to a host ACE chat project (`Project.aceProjectId`, set via a selector in the Engine's Projects view). `src/engine/linking.ts` builds a compact digest of the linked project's live data (open/completed tasks with priority/status/due/subtasks, active goals, pending reminders; ~3.5KB cap) from the Engine's local cache. `App.tsx` merges that digest into the request context for **both** the MoE chat path and DML goal submissions whenever the active chat belongs to a linked ACE project — so planning, analysis, and status queries see the user's real task state. Chats in unlinked projects are untouched. (Superseded by entry 19: injection is now on-demand, not always-on.)
17. **Compatible OpenAI-style provider expansion**: the pool gained a shared generic adapter for any OpenAI-compatible provider; every provider is credential-gated so keyless deployments are unaffected.
18. **Cooldown-rescue failover + BYOK UX** (this change): when the failover cascade exhausts all candidates on rate limits, both `executeWithFailover` and `executeWithFailoverStream` now wait out the soonest provider cooldown (bounded by `MAX_COOLDOWN_WAIT_MS` = 12s, driven by adapter-reported `resetTimeMs`) and retry that provider — default model, then fallbackModel — before degrading/throwing; streaming rescue remains pre-token-only. BYOK UX: Settings modal opens on a deep-linkable keys tab (`initialTab`), each provider card shows a configured status dot and a "Get key" console link, the welcome popup lists all 11 providers and its CTA jumps straight to the keys tab, and credential/quota error bubbles in chat carry a "Manage API Keys" action. 3 cooldown-rescue tests added (26 streaming tests total).

19. **Fallback & latency optimization + on-demand Engine context** (this change):
    - **`FailoverPolicy`** on `ProviderSelectionCriteria` (`deadlineMs`, `maxCandidates`, `cooldownWaitCapMs`, `attemptTimeoutCapMs`, `hedgeDelayMs`): the pool enforces per-attempt timeout clamping, candidate caps, deadline cutoffs, and capped cooldown rescue in both `executeWithFailover` and `executeWithFailoverStream`.
    - **Tier-1 latency target (1–3s)**: 3 candidates max, 3.5s attempt cap, 6s wall-clock deadline, 1.5s rescue cap, and a 900ms hedge race between the top-2 stream candidates (first token commits; the loser's chunks are dropped pre-token, so the client never sees duplicated output). Both-racer failure falls through to the rest of the cascade.
    - **Tier-2 target (5–8s)**: Zenith planner time-boxed to 2.5s / 2 candidates / no cooldown rescue (the deterministic heuristic plan is the safety net); plan `maxTokens` 1024→512.
    - **Degradation ladder** in `runPipeline.ts`: when every specialist output is a provider-outage placeholder (the evaluator filters them all), one direct provider call answers the raw query instead of composing an empty consensus.
    - **Scoring**: latency term is now exponential decay (`100·e^(-ema/4000)`) — the old linear form saturated to 0 past 2s and made all slow providers indistinguishable; `scoringProfile: 'fast'` (latency-weighted) is used by Tier-1; NaN guard for missing `config.priority`.
    - **Keep-alive**: server sets a global undici dispatcher with 30s keep-alive (the default agent drops sockets after 4s idle → fresh TCP+TLS per chat turn).
    - **DML resilience** (long-running tiers): the `WAITING_COOLDOWN` session state (type existed, engine never used it) is wired — a provider-related step failure pauses for the soonest provider cooldown (≤20s cap) and retries the step once across providers; both attempts are audited in `session.attemptLogs` (`cooldownWaitedMs` attributed to the retry); 30-minute session wall-clock ceiling; `buildStepConfig` rotates `activeProvider` only when the pinned provider is unavailable (an available pin is always respected); new read-only `pool_status` tool exposes ranked health/cooldowns/concurrency to planners.
    - **Route coverage fix**: the DML engine now resolves every BYOK key via the shared resolver, and the provider union is widened accordingly.
    - **Engine↔ACE sync fix**: `FirebaseDataService.subscribeToUserData` now passes the server's `updatedAt`, and `src/engine/store.ts` adds echo suppression (`cloudJsonByKey`) plus first-contact timestamp reconciliation — ending the subscribe→setState→save→snapshot clobber loop that overwrote freshly-set `aceProjectId` links.
    - **On-demand Engine context injection** (supersedes entry 16's always-on digest): the linked-project digest is injected only when requested — the `⬡ Engine` composer chip, `@engine`/`@tasks`/`@todo`/`@goals` or leading `/engine`·`/tasks` triggers (stripped before send), or task-planning intent on linked chats. `resolveEngineContext` / `stripEngineTrigger` in `src/engine/linking.ts`.
    - **Tests**: `test/failover.test.ts` (14 — policy shaping, hedge race, and a BYOK coverage guard asserting all 11 providers stay eligible at the exact capability thresholds each route uses); DML resilience tests in `test/dml.test.ts` (20 total).
20. **Tier-1 truncation fix + fast-path routing**: production bug. Root cause chain: a model rejected a config option on the streaming endpoint and then counted hidden thinking tokens against the visible token cap, so the short Tier-1 answer was cut mid-sentence with a CLEAN finish (no error). Fixes: (a) the adapter remembers thinkingConfig rejections per model+endpoint in-process, skipping the wasted 400 round-trip; (b) the no-thinking path carries explicit output headroom; (c) streams warn when the finish reason is MAX_TOKENS so silent truncation is never invisible again; (d) Tier-1 routing prefers the fastest credentialed provider.
21. **Tier-1 stream reliability + GFM UX fix** (this change): production bug — streamed answers cut off mid-table ("It lets us" and stop), then later calls went unanswered. Root causes and fixes:
    - **Premature SSE header commit** (`server.ts` `/api/moe/execute/stream`): `res.flushHeaders()` ran BEFORE `tryExecuteStream` resolved, so a non-Tier-1 query hit the `{streamed:false}` fallback with headers already sent → `res.setHeader('Content-Type','application/json')` threw `ERR_HTTP_HEADERS_SENT` ("Cannot set headers after they are sent"), the catch wrote an SSE error event instead of the JSON fallback, and the client never retried `/api/moe/execute` — the "no answer" failures. Headers are now staged but flushed lazily by the first token write; the null-routing fallback only switches Content-Type when nothing was written.
    - **Tier-1 output cap raised 256→1024** (both `execute` and `executeStream`): 256 tokens truncated any substantive answer mid-stream with a clean finish — a short markdown table alone is ~300+ tokens.
    - **Tier-1 provider lock**: the Tier-1 cascade is hard-allowlisted to a fast provider set via `TIER1_ALLOWED_PROVIDERS` and an `allowedProviderIds` allowlist enforced in `selectProviderCandidates`. Slower/heavier providers stay available to Tier-2/3.
    - **GFM tables rendered as text blobs** (UX compatibility): `react-markdown` ran without `remark-gfm`, so pipe tables never parsed into `<table>` — they rendered as raw text paragraphs. `remark-gfm` is now a dependency, wired into both Markdown sites in `ChatMessage.tsx` (streaming bubble + final answer), with tonal table styling in `index.css`.
    - **Partial streams are kept**: a mid-stream error previously discarded the already-streamed text into a bare error bubble (the catch rebuilt from `sessionWithUserMsg`, dropping the streaming placeholder). The accumulated text is now finalized with a `[Stream interrupted: …]` marker.
    - Forge visualization chain verified end-to-end: Forge `SVGArtifact`s flow `runPipeline → composer.artifacts → ChatMessage → VisualArtifactViewer` (SVG canvas with zoom/fullscreen/download) — no UX gap for graphs/diagrams.
22. **Schema-divergent JSON flattening + expert failover budgeting** (this change): production bug — an SBC-vs-MCU comparison returned a raw JSON blob (`{"overview":...,"architecturalDifferences":...}`) after 27.5s. Root causes and fixes:
    - **The blob**: a free-tier specialist (generic adapter — no `response_format`, JSON enforced by prompt text only) returned a well-formed object that ignored the `{headline, content, ...}` envelope. `experts.ts` fell back to `content: rawOutputText` and both cleaners only recognized 4 known keys, so the raw object string reached the chat. New `MoEEvaluator.flattenJsonToMarkdown` converts arbitrary JSON into readable markdown (top-level sections become `###` headings, scalars `**Key:** value`, arrays bullets); applied in `extractCleanText`, `FinalResponseComposer.cleanText` (raw-object branch no longer gated on `"content"`), and both `experts.ts` parse fallbacks. Raw JSON can no longer reach the UX from any path.
    - **The 27.5s**: `executeExpert` called `executeWithFailover` with NO `failoverPolicy` — no deadline, no attempt cap, up to 12s cooldown rescue per node call — so 429-ing free-tier providers burned the scheduler's 12s node races and 25s overall ceiling before composing from the one output that had arrived. Expert criteria now carry a policy: 3 candidates max, attempts capped at `providerCallMs`, cooldown rescue capped at 3s, deadline = `nodeExecutionMs` (12s) — doomed nodes fail fast into the partial-results / direct-fallback degradation ladder.
    - **Tests**: `test/jsonFlatten.test.ts` (9 — flattening, evaluator/composer unwrapping, fence stripping, pass-through safety).
23. **Heuristic-path Forge reachability + forge-only ladder guard** (this change): user report — a full swarm run returned thinner output than the DAG should produce, and no visualization. Root causes and fixes:
    - **No "quantizer" module exists**: prompt→task decomposition is split across `ZenithPlanner.generatePlan` (LLM, 2.5s box / 2 candidates), `ZenithPlanner.generateHeuristicPlan` (deterministic keyword fallback — the dominant path under free-tier 429s), gating's static Quanta templates (`MoEGatingNetwork` — unreachable via `runPipeline`; `baseRoutingDecision` takes an early return and its quantas are dropped), and the scheduler's scratchpad→quanta coercion. The heuristic systems-design plan (which "compare/throughput/latency" queries hit) scheduled kepler+vega+perihelion only — no forge node ever. Forge nodes enter the DAG ONLY via the LLM plan, so in the common degraded path Forge — the only visualization producer — was unreachable.
    - **Fix**: systems-design heuristic plan now appends a Forge leaf (`dependsOn: [node-kepler, node-vega]`, capability `visualization`). Forge is deterministic (no provider call) so it is safe on the degraded path; it arrives after the analysis nodes finish, inside the same scheduler session, and its artifact travels the existing `runPipeline → composer.artifacts → res.json → App → ChatMessage → VisualArtifactViewer` chain (verified end-to-end: `res.json(result)` serializes artifacts, `ChatMessage` renders `res.artifacts` via `VisualArtifactViewer` with zoom/fullscreen/download).
    - **Ladder guard**: the degradation ladder triggered only when `verifiedOutputs.length === 0`, but Forge outputs carry no `error` flag — a lone Forge `NO_VISUALIZATION: ...` status note was being composed as the entire answer when every LLM specialist failed. Forge-only survival now counts as "nothing usable" and drops to the direct-fallback rung.
    - **Tests**: `test/planner.test.ts` (7 — heuristic Forge scheduling + DAG executability guards across all heuristic branches); DML Phase-2 test caught the forge-only leak pre-release.
24. **Provider-level parallelism + table-aware flattening + explicit expert envelope** (this change): user report — swarm answer still a blob (flattened key:value lines) and still 27s. Root causes and fixes:
    - **Single-provider pile-up**: all 14 `EXPERT_REGISTRY` entries had `defaultProvider: 'gemini'`, and `preferredProviderId` carries a +35 scoring bonus — every parallel DAG node aimed at ONE provider's free-tier quota while other BYOK keys sat idle (the 429 storm behind the 25s ceiling + stragglers ≈ 27s). The scheduler now round-robins a `providerHint` per dispatched LLM node across `pool.getAvailableProviders()` (`executeExpert` signature gained the hint; user pin > hint > registry default). Capability/health scoring can still demote a hinted provider, and non-gemini adapters ignore the gemini `preferredModel` (unsupported-model check) and use their own defaults.
    - **The expert prompt never contained the schema it demanded**: `systemInstruction` said "output valid JSON conforming strictly to the requested schema" but no schema was ever included — free-tier models invented their own (the source of every divergent-JSON blob). The envelope is now spelled out verbatim in the prompt (`headline`/`content` markdown/`argumentType`/`confidenceScore`/`verifiedFacts`/`thoughtProcess`/`calculations`) with an explicit "never invent other top-level keys" instruction.
    - **Table-aware flattening**: `flattenJsonToMarkdown` now renders uniform object arrays as GFM tables — wide comparisons with a name-like key are transposed (items become columns, attributes become rows; the SBC-vs-MCU spec dump becomes a real comparison table), narrow arrays render row-per-item, all-scalar objects with 3+ entries become 2-col tables, booleans render as ✓/✗, cell pipes are escaped, and nested label prefixes are deduped ("Cpu performance MIPS", not "Cpu Cpu performance MIPS"). Non-uniform arrays still fall back to bullets.
    - **Tests**: 5 table-flattening cases added to `test/jsonFlatten.test.ts` (14 total).
25. **Quantizer dispatch + universal BYOK key mapping + provider-pin removal** (this change): three coordinated fixes.
    - **Quantizer dispatch**: the scheduler's blind round-robin `providerHint` is replaced by strength-aware assignment — `ProviderPool.rankProvidersFor(capability)` (candidate scoring without the preference bonus) + `selectQuantaProvider` (`score − 15 × inFlight` load discount, exported for tests). Parallel quantas now land on the provider *strongest at their capability*, and concurrent quantas spread across providers (separate rate-limit buckets) unless a strength gap is decisive. In-flight counts are per-dispatch and released in `finally`; ranking is re-queried per dispatch so mid-DAG 429 cooldowns are honored.
    - **User provider pin removed**: the Tier-1 allowlist and every strength decision are now owned by the quantizer and the failover cascade, not a user-set pin.
    - **Universal BYOK mapping**: a single `resolveRequestApiKeys` resolver now maps every BYOK key and is consumed by every route including the DML engine and the latency battery.
    - **Tests**: 5 quantizer tests in `test/failover.test.ts` (strength ordering, idle pick, load-spread, decisive-gap override, null fallback); DML pin-rotation test replaced by a no-pinning contract test; pin-schema assertion removed from the Firebase battery. `npm test` = 108 offline tests.
26. **All-tier SSE streaming + gem-cut star + metadata left-align** (this change): user report — answers landed on screen in one blob (no token-to-token streaming), the favicon was still the retired mark, the iridescent-star logo didn't match the reference, and the model/provider tags were right-aligned.
    - **Tier-2/3 SSE streaming**: `/api/moe/execute/stream` no longer answers non-Tier-1 queries with `{ streamed: false }` (which forced the client to re-run the entire pipeline on `/api/moe/execute` — two requests per swarm query, answer rendered in a single blob). The route now runs the full swarm pipeline on the SAME request, heartbeats (`: ping`, 8s) keep the connection warm through proxies, then the final COMPOSED — already composer/evaluator-cleaned — answer is revealed word-by-word (adaptive pacing, ≈1.2–4s total) and the full `MoEExecutionResult` (artifacts, attribution, telemetry) rides the terminal `done` event. Expert outputs and correction loops are still never half-streamed; the canned placeholder still never reaches the client. The route gained the `rejectForeignUid` ownership check (parity with `/execute`) and accepts `scratchpad` passthrough. Client (`App.tsx`): `done` payloads carry `result` → used directly (streamed text kept as `response`, preserving stream-interruption notes); the `{streamed:false}` → `/execute` fallback is retained for legacy servers.
    - **Gem-cut star mark**: `AtlasStar` + `public/favicon.svg` redrawn to match the reference — each blade split along its axis into two gem facets (8 total): violet/light-blue crown, magenta/gold east, orange/amber base, blue/indigo west, bright core, soft chromatic halo. Size/animation API unchanged. Favicon cache-bust bumped to `?v=3`, and `index.html`/`favicon.svg` are now served with `Cache-Control: no-cache, must-revalidate` — heuristic browser caching had pinned a stale `index.html` across deploys, which is why the old favicon persisted.
    - **Attribution tags left-aligned** (`ChatMessage.tsx`): provider · model · latency · copy row moved from right to left under the answer.
    - **Routing-tier visibility tag**: a `T1 · Direct` / `T2 · Tactical` / `T3 · Strategic` chip leads the metadata row on finalized answers (swarm: `execution.tier`; Tier-1 streams: `lifecycle.fastPath`), and the live streaming bubble is badged too — the swarm SSE path announces `{ tier }` immediately after gating (before the pipeline runs), while first-token-without-tier-event implies `T1 · Direct` on the client.
    - **Tests**: stream-route auth-boundary regression in `test/security.test.ts` (unauthenticated `/api/moe/execute/stream` → 401 JSON, never SSE). `npm test` = 111 offline tests.

27. **Memory-agent class (Echo / Scribe / Chronicler) wired into chat + DML** (this change): a new first-class agent class, *memory agents*, distinct from the analytic MoE specialists. Classification + roster live in `src/agents/memory.ts` (three roles, all implemented) with a single shared hard-limits contract: context token limit 2048–4096, 512 summary-token budget, 1-hour session timeout, every-N-turns (3) refresh cadence, fast/cheap (Mistral-class) provider only if a provider call is ever needed — the default path is deterministic.
    - **Echo** (`src/agents/echo.ts` + `echoStore.ts`): rides every chat turn — recall remembered context before the pipeline, persist the exchange after. Wired into `/api/moe/execute` and `/api/moe/execute/stream` in `server.ts` (recall → `effContext`, fire-and-forget `observe`), session-scoped by `sessionId` (now threaded from `App.tsx` into `execPayload`). Deterministic recall/observe routes in `src/api/echoRoutes.ts` (note `requireAuth` + `apiLimiter` like every `/api/*`).
    - **DML automations**: `moe_generate` tool recalls Ethernet-scoped memory into context and observes the result afterward; new `echo_memory` tool (`src/dml/tools/echoMemoryTool.ts`) lets a planner `recall`/`observe` explicitly via the engine's `DmlMemoryAccess` (`memory` on `ToolContext`). The engine (`src/dml/engine.ts`) builds the access via `buildMemoryAccess`, shares the server-wide Echo bank (`echo: { store, agent }` dep), and scheduled jobs get a stable `memoryScope: automation-<jobId>` (`scheduler.ts`) so memory persists across runs of the same automation.
    - **Scribe** (`src/agents/scribe.ts`): deterministic transcript curator — folds a session/DML run into a durable narrative record (decisions + rationale), budget-clamped.
    - **Chronicler** (`src/agents/chronicler.ts`): cross-session historian — merges scopes into a project archive + timeline with 6h importance-decay half-life and a recall gate.
    - Routes `/api/moe/echo/curate` (Scribe) and `/api/moe/echo/archive` (Chronicler) expose the two secondary agents. Tests: `test/echo.test.ts` + `test/memoryAgents.test.ts` wired as `npm run test:memory` (18 tests). `npm test` = 131 offline tests.

28. **Automation cron simplified to a time-of-day picker** (this change): `src/components/AutomationsView.tsx` replaced the raw cron-expression preset/custom editor with a single "run daily at" time input (default `09:00`), converted to a daily cron via `timeOfDayToCron()` and displayed back human-readable through `cronToHuman()` ("Daily 09:00").

---

## 12.5 Requirement sources (consolidated)

The design/spec documents that drove this build were consolidated here so this file is the single reference. The originals are retired.

| Source doc | Content | Where it landed |
| --- | --- | --- |
| `DML UPDATE.docx` | DML Phases 2–3 — prompt-only activation, mode toggle, session viewer, scheduled jobs, HMAC webhooks, code-splitting, hardening. | §8 DML, §8.4 Automations, §12 changelog 10–14 |
| `ATLAS UX Visual Refinement.docx` | De-boxing / tonal-layering / spatial-hierarchy visual system. | §3.5 Design language |
| `Untitled document (1).docx` | Power-user density refinement — compact Projects nav, no sidebar search, unified Engine palette, semantic-dot status colors. | §3.5 Design language, §12 changelog 15 |
| `Untitled document.docx` | DML base specification v1.0 — core types, contracts, data models. | §8 DML |
| `Untitled document.pdf` | DML long-running execution & provider resilience — plugs into ProviderPool (EMA health, failover, cooldown, BYOK), session-level step retry/backoff, graceful degradation. | §6 ProviderPool, §8 DML |

---

## 13. Constraints (never done by this engine under any circumstances)

- No removal of Zenith planner, scratchpad, DAG scheduler, ProviderPool, Forge, evaluator, or convergence.
- No fabricated timestamps or fake concurrency; latency measurements are wall-clock reads.
- No raw specialist trace in the user response.
- No second inference stage for personality; persona is a single prompt injection.
- No destructive DML tool execution without a human at the gate (unattended/scheduled runs auto-reject gates).
