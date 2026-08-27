# AGENTS.md — ATLAS Constellation Engine

## What this repo is
Hierarchical MoE orchestration engine ("ATLAS"): React 19 + Vite frontend, Express backend (`server.ts`, esbuild → `dist/server.cjs`). Exactly 14 experts registered in `EXPERT_REGISTRY`; routing is 3-tier (TIER_1_DIRECT fast path / TIER_2 / TIER_3_SWARM).

## Commands
- `npm run lint` → `tsc --noEmit` (the "linter" is just tsc)
- `npm run build` → Vite client + esbuild server bundle (needed before security tests)
- `npm run test:security` → boots real built server; **must run `npm run build` first** or all 19 tests fail
- MoE 36-test battery: `MoETestRunner.runAllTests()` in `src/moe/tests.ts` (in-process; the HTTP route needs `ENABLE_TEST_ROUTES=true` + auth)

## Conventions
- Auth on every `/api/*` except `/api/health` (`requireAuth`, Firebase ID token). Test/diagnostic routes gated by `ENABLE_TEST_ROUTES`.
- Rate limiters in `src/api/middleware/rateLimit.ts`: `aiExecutionLimiter` for expensive endpoints, `apiLimiter` for the rest. Prefer uid-based keys (IP fallback for anonymous).
- BYOK: request-level `apiKeys` in body, merged with env fallbacks. Provider selection = capability × health × latency × concurrency scoring in `ProviderPool`. ONE resolver maps keys for every route: `resolveRequestApiKeys` (server.ts) — used by /execute, /execute/stream, the latency battery, and the DML engine. Extend it when adding a provider; never per-route mapping.
- Cross-user isolation: uid-scoped ownership checks (foreign ids → 404).

## DML (Decision-Making Layer) — `src/dml/`
- Types, tool registry, initial tools (moe/file/comm), in-memory session store, minimal sequential engine, planner (LLM-assisted via ProviderPool with deterministic fallback), routes `/api/dml/*`.
- `runMoePipeline` (`src/moe/runPipeline.ts`) is the extracted execute-route pipeline — shared by `/api/moe/execute` and DML `moe_generate`. Don't duplicate the pipeline; extend this function.
- Pending chunks: executor resilience (cooldown waits, cross-provider step retry, tier degradation), observer/adaptor, shell/code/test tools, Firestore session persistence, gating-route telemetry, session-scoped rate limiter bucket.
- Pool patch surface for resilience: `pool.isAvailable/getCooldownRemainingMs/getRankedProviders/getAvailableProviders/getProviderStatus`, `executeWithFailover` returns `degraded: boolean`. ANY consumer of executeWithFailover must handle `degraded` (pipeline.ts, experts.ts do; evaluator filters outputs with `error` set) — the canned payload must never reach the user as an answer.

## Provider failover semantics
- ProviderPool only fails over across providers that hold a credential (env key or request BYOK key). Selection derives health from the resolved credential, not adapter server-key state — a request BYOK key enables a server-keyless provider. Never call selectProviderCandidates without passing requestApiKeys.
- `executeWithFailover` handles 3 error classes: auth (401/403, skip provider), dead model alias (same-provider fallbackModel once), 429 (same-provider fallbackModel once, then next candidate).
- Cooldown rescue: when the whole cascade dies on 429s, both `executeWithFailover` and `executeWithFailoverStream` wait out the soonest adapter cooldown if it expires within `MAX_COOLDOWN_WAIT_MS` and retry that provider (default model, then fallbackModel) before degrading/throwing. Adapters self-mark 429s with `resetTimeMs`, so `getCooldownRemainingMs` drives the pick. Streaming rescue is pre-token only; a mid-token failure still throws.
- Gemini thinkingConfig trap: some models reject `thinkingConfig` on `streamGenerateContent` (400); retrying without it re-enables thinking and thinking tokens count against `maxOutputTokens` — small caps can truncate the visible answer with a CLEAN finish (no error thrown). The adapter remembers rejections per model+endpoint (skip the 400 round-trip) and adds output headroom on the no-thinking path. Uncredentialed providers drop out of candidates so the default is harmless keyless.
- Quantizer dispatch: ALL EXPERT_REGISTRY defaultProviders may share a single provider — never rely on registry defaults for parallelism. The scheduler assigns each LLM quanta a providerHint via `selectQuantaProvider` (scheduler.ts): it scores providers for the capability with an in-flight load discount, so strongest provider wins but concurrent quantas spread across providers unless the strength gap is decisive. Ranking is re-queried per dispatch (mid-DAG 429 cooldowns honored); in-flight counts release in `finally`. The hint stays a soft preferred provider — pool health/capability scoring can still demote it. Expert prompts must include the literal JSON envelope schema — "conform to the requested schema" without the schema = divergent blobs. `flattenJsonToMarkdown` renders uniform object arrays as GFM tables (transposed when wide + name key); keep renderers conservative or blobs return.
- Heuristic-path Forge + ladder guard: task decomposition is split across LLM plan / deterministic heuristic fallback / scheduler scratchpad→quanta coercion (the "quantizer" name refers to provider dispatch, not decomposition). Heuristic plans must keep Forge reachable (systems-design branch: forge leaf dependsOn kepler+vega — Forge is deterministic, zero provider cost). The pipeline's degradation ladder must treat forge-only survival as empty: Forge outputs have no error flag and a lone "NO_VISUALIZATION" note must never be composed as the answer.
- Schema-divergent JSON: free-tier providers (no response_format) can return well-formed JSON that ignores the envelope. NEVER let raw JSON reach the user — the flattening/clean-text path is the escape hatch, applied wherever the pipeline extracts answer text. executeExpert's failover criteria MUST carry a failoverPolicy (candidate cap / attempt-timeout cap / rescue cap / deadline) — an unpoliced cascade burns the scheduler's ceiling on 429s.
- Tier-1 lock + stream header trap: Tier-1 cascade is allowlisted to a small fast set via `TIER1_ALLOWED_PROVIDERS` (pipeline.ts) and `ProviderSelectionCriteria.allowedProviderIds` (enforced in selectProviderCandidates). NEVER write to `res` before `tryExecuteStream` resolves in /api/moe/execute/stream — a pre-token Tier-1 failure must still be able to answer with a JSON error, and a committed SSE Content-Type makes that throw ERR_HTTP_HEADERS_SENT. The Tier-2/3 JSON fallback is GONE — the route now runs the full swarm pipeline on the same request behind SSE heartbeats, reveals the final COMPOSED answer, and ships the full MoEExecutionResult on the terminal `done` event. Only composed/cleaned text is chunked — expert outputs/correction loops are still never half-streamed. Frontend: react-markdown needs `remark-gfm` or GFM tables render as text blobs; table CSS lives in index.css under `.markdown-body`.
- FailoverPolicy: `ProviderSelectionCriteria.failoverPolicy` (deadlineMs/maxCandidates/cooldownWaitCapMs/attemptTimeoutCapMs/hedgeDelayMs) bounds every failover path. Tier-1 uses several candidates / short attempt cap / tight deadline + a hedge race between the top stream candidates before the rest of the cascade continues — never terminate on a racer failure. Zenith planner is time-boxed to fewer candidates/no rescue; the deterministic heuristic plan is its safety net. Latency scoring is exponential decay; `scoringProfile: 'fast'` for Tier-1, default 'balanced'. Pool scoring guards NaN on missing `config.priority`.
- Degradation ladder: `runPipeline` catches "all expert outputs are provider-outage placeholders" (evaluator filters them all) and answers via one direct provider call instead of an empty consensus. The canned payload must still never reach the user as an answer.
- DML resilience: engine uses the `WAITING_COOLDOWN` state — provider-related step failure waits out the soonest cooldown and retries the step ONCE across providers; attempts audited in session attempt logs; session wall-clock ceiling. `pool_status` read-only tool for planners. DML engine config maps keys via the shared `resolveRequestApiKeys`.
- Engine sync: `subscribeToUserData` passes server `updatedAt`; `src/engine/store.ts` suppresses cloud echoes (`cloudJsonByKey`) and reconciles first-contact timestamps. Never drop `updatedAt` in subscription callbacks — it breaks echo suppression and clobbers fresh writes.
- On-demand Engine context: the linked-project digest is injected ONLY on explicit request — the `⬡ Engine` composer chip, an `@engine`/`@tasks`/`@todo`/`@goals` mention or leading `/engine` trigger, or task-planning intent on linked chats. `resolveEngineContext`/`findLinkedEngineProject` in `src/engine/linking.ts`. Don't re-introduce always-on injection.
- Model aliases rot fast — verify against live catalogs before changing defaults.

## BYOK model & env vars
- OpenAI-compatible providers share a generic adapter (`src/moe/providers/genericOpenAIAdapter.ts`). All `costTier: 'free'`, credential-gated (keyless = excluded from candidates, zero impact on keyless deploys).
- The generic adapter differs from the core OpenAI-compatible adapter: it sends no `response_format` (JSON via system prompt), buffered SSE line reassembly, and no env fallback of its own (the pool config supplies the key).
- Adding an OpenAI-compatible provider = new config block in `pool.initializeDefaultProviders` + a request API-keys field + validation/redaction lists + a Settings-modal field entry.
- BYOK UX: Settings modal deep-links to the keys tab; ChatMessage shows a "Manage API Keys" action when an error matches credential/quota patterns.

## Doc layout
- SYSTEM_ARCHITECTURE.md is the single consolidated doc.
- Offline test suites: `npm test` = security + streaming + failover + dml + jsonflatten + planner. All run keyless via tsx --test.

## Engine suite (productivity UI)
- The productivity suite lives in `src/engine/` (tasks, nodes, projects, calendar, goals, notes, forest, dashboard, ranks), lazy-loaded via React.lazy.
- The suite's tactical assistant was integrated into the engine — task-breakdown and note-summarize call `/api/engine/*` (src/api/engineAi.ts) which run through runMoePipeline. One AI only: the constellation engine.
- Engine persistence: src/engine/store.ts wraps FirebaseDataService with `engine_`-prefixed keys (users/{uid}/data/engine_*) + localStorage `atlas_engine_*`. Never use bare keys — they would collide with host chat keys.
- Nav: Sidebar has Automations (DML jobs UI, src/components/AutomationsView.tsx) + Engine buttons; App.tsx switches view 'chat'|'automations'|'engine'.

## Design language
- Single design system: `--atlas-*` tonal tokens in src/index.css. Power-user density: borders are last resort, one filled-white primary action per surface (rest ghost), semantic status as small dots, JetBrains Mono only for telemetry. The engine suite uses the SAME tokens.
- Sidebar: no conversation search field; Projects = compact nav tree (icon-only +, no empty-state card).
- Gamification REMOVED from engine. Stats = functional counters only (streak/focus/task/session).
- ACE ↔ Engine: an Engine project can link 1:1 to a host chat project. `src/engine/linking.ts` builds a task/goal/reminder digest from the engine cache; App.tsx merges it into context for BOTH chat and DML payloads when the active chat's project is linked. Unlinked chats unaffected. Keep the digest compact.