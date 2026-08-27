# ATLAS Constellation Engine

A **cloud-connected productivity constellation** — tasks, projects, goals, calendar, notes, focus, and a knowledge graph — orchestrated by an embedded **hierarchical Mixture-of-Experts (MoE) engine** that decomposes work into specialist subtasks and routes each across the **compatible providers you connect**. You own the keys and the routing; ATLAS composes the result.

> **The defining property:** the amount of orchestration machinery invoked scales with query complexity. A simple fact gets a single fast-path provider call; a complex strategic audit deploys a multi-node, multi-layer DAG with convergence.

---

## Highlights

- **Three-tier routing** — `TIER_1_DIRECT` fast path / `TIER_2_TACTICAL` / `TIER_3_STRATEGIC`, gated deterministically in ~1ms.
- **14-specialist expert registry** — planner, analysts, perception, intelligence, adversarial debate, and a deterministic visual generator, composed on demand.
- **Resilient BYOK ProviderPool** — health-aware ranked candidates, per-provider concurrency, 429 cooldown with rescue, model-alias self-healing, and a bounded failover cascade.
- **Streaming SSE** on the fast path, with the full swarm pipeline plus final composed answer streamed for slow paths.
- **Decision-Making Layer (DML)** — natural-language goals become gated, tool-executing plans: chat, scheduled (cron), or webhook-triggered, with human-gate enforcement.
- **Productivity suite** — Tasks, Projects, Goals, Calendar, Notes, Focus/Forest, and a Node knowledge graph; data syncs through Firestore with a local cache.

## Tech

React 19 · TypeScript · Vite · Tailwind · Express · esbuild · Firebase (Auth + Firestore) · OpenAI-compatible multi-provider pool.

## Getting started

1. **Install** — `npm install`
2. **Configure** — copy `firebase-applet-config.example.json` to `firebase-applet-config.json` and fill your Firebase project values (or set `VITE_FIREBASE_*` env vars). Copy `.env.example` to `.env` and add your provider keys (BYOK).
3. **Dev** — `npm run dev`
4. **Build** — `npm run build`
5. **Production** — `npm start` (serves `dist/server.cjs`)
6. **Tests** — `npm test` (offline suite), `npm run test:security` (needs a prior `npm run build`)

> 🔒 Authentication is required on `/api/*` (Firebase ID tokens) except `/api/health`. Review `firestore.rules` for the default-deny, per-UID security boundary before deploying to your own project.

## How the engine decides

The **gate** classifies each request into a tier. Fast path answers directly; tactical/strategic tiers build a **DAG of quanta** — specialist subtasks — the scheduler executes in dependency order, the evaluator verifies outputs, and the composer stitches a final, attribution-tracked answer. Failover, cooldown, and provider ranking are handled centrally by the `ProviderPool`.

```
 request ──► gate ──► TIER_1 (direct)                 ──► stream ──► answer
              │
              └──► TIER_2/3 ──► ZenithPlanner ──► DAG scheduler ──► specialists
                                                      │
                                                      └──► evaluator ──► composer ──► stream
```

## License

This project is licensed under the **GNU Affero General Public License v3.0** — see [`LICENSE`](LICENSE). This means if you run a modified version as a network/hosted service, you must release its source under the same license.