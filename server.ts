import express from "express";
import path from "path";
import { createServer as createViteServer } from "vite";
import dotenv from "dotenv";
import { setGlobalDispatcher, Agent } from "undici";
import { EXPERT_REGISTRY, executeExpert } from "./src/moe/experts";
import { MoEGatingNetwork } from "./src/moe/gating";
import { MoEDAGScheduler } from "./src/moe/scheduler";
import { MoEEvaluator } from "./src/moe/evaluator";
import { MoETelemetry } from "./src/moe/telemetry";
import { ZenithPlanner } from "./src/moe/zenithPlanner";
import { ZenithScratchpadTool } from "./src/moe/scratchpad";
import { runMoePipeline, tryExecuteStream, MoePipelineInputError } from "./src/moe/runPipeline";
import crypto from "crypto";
import {
  Engine as DmlEngineImpl,
  InMemorySessionStore,
  createDefaultRegistry,
  DEFAULT_DML_CONFIG,
  DmlGoal,
  ToolName,
} from "./src/dml";
import { DmlJobStore, MAX_JOBS_PER_UID } from "./src/dml/jobs";
import { DmlScheduler } from "./src/dml/scheduler";
import { isValidCron } from "./src/dml/cron";
import { DmlScheduledJob } from "./src/dml/types";
import { verifyWebhookSignature } from "./src/api/webhooks/verify";
import { runMoEBenchmarks } from "./src/moe/benchmarks";
import { MoETestRunner } from "./src/moe/tests";
import { ForgeVisualizationTestSuite } from "./src/moe/visualization/tests";
import { MultimodalTestSuite } from "./src/moe/multimodal/tests";
import { LatencyTestBattery } from "./src/moe/latencyTests";
import { MultimodalIngestionService } from "./src/moe/multimodal/ingest";
import { ProviderPool } from "./src/moe/providers/pool";
import {
  ModelProviderConfig,
  MoEExecutionResult,
  ExpertId,
} from "./src/moe/types";
import { authenticate } from "./src/api/middleware/auth";
import { requestContext, rejectForeignUid } from "./src/api/middleware/requestContext";
import { aiExecutionLimiter, apiLimiter, ipSafetyLimiter, planningLimiter, swarmLimiter } from "./src/api/middleware/rateLimit";
import { registerEngineAiRoutes } from "./src/api/engineAi";
import {
  recallChatMemory,
  observeChatMemory,
  mergeMemoryIntoContext,
  registerEchoRoutes,
  echoStore,
  echoAgent,
} from "./src/api/echoRoutes";
import { apiError, errorHandler } from "./src/api/middleware/errors";
import { strictCors } from "./src/api/middleware/cors";
import {
  requireBody,
  validateExecutionPayload,
  validateKeysPayload,
  validateModelSwitchPayload,
} from "./src/api/middleware/validation";

dotenv.config();

// Provider calls use global fetch (undici). The default global agent drops
// sockets after 4s idle, so every chat turn beyond that pays a fresh TCP+TLS
// handshake (~150-400ms per provider origin). Keep connections warm for 30s.
setGlobalDispatcher(new Agent({ keepAliveTimeout: 30_000, keepAliveMaxTimeout: 120_000 }));

const app = express();
const PORT = Number(process.env.PORT) || 3000;

app.use(strictCors);
// Separate size limits: normal JSON stays tight; only the two endpoints that
// accept multimodal attachment payloads get the larger allowance.
app.use("/api/moe/execute", express.json({ limit: "10mb" }));
app.use("/api/moe/attachments/validate", express.json({ limit: "10mb" }));
app.use(express.json({ limit: "30kb" }));
app.use(express.urlencoded({ limit: "30kb", extended: true }));
app.use("/api", ipSafetyLimiter);

// Expensive test/benchmark batteries are only mounted when explicitly enabled.
const ENABLE_TEST_ROUTES = process.env.ENABLE_TEST_ROUTES === "true";

const requireAuth = [authenticate, requestContext];

// Test/benchmark batteries: disabled unless ENABLE_TEST_ROUTES=true, and even
// then they still require authentication.
const testRouteGuard: any[] = ENABLE_TEST_ROUTES
  ? [authenticate, requestContext, apiLimiter]
  : [
      (_req: any, res: any) => {
        res.status(404).json({ error: "Not found." });
      },
    ];

// Global defaults; per-user overrides live in userModelConfigs and are
// resolved per-request — the global object is never mutated at runtime.
export const ACTIVE_MOE_CONFIG: ModelProviderConfig = {
  primaryGemini: process.env.GEMINI_MODEL_ALIAS || "gemini-3.6-flash",
  fallbackGemini: process.env.GEMINI_FALLBACK_MODEL || "gemini-3.5-flash",
  groqModel: process.env.GROQ_MODEL_ALIAS || "openai/gpt-oss-120b",
  openRouterModel: process.env.OPENROUTER_MODEL_ALIAS || "anthropic/claude-sonnet-4.5",
  timeouts: {
    providerCallMs: Number(process.env.PROVIDER_CALL_TIMEOUT_MS) || 8000,
    nodeExecutionMs: Number(process.env.NODE_EXECUTION_TIMEOUT_MS) || 12000,
    convergenceMs: 8000,
    overallExecutionMs: 25000,
  },
};

const userModelConfigs = new Map<string, Partial<ModelProviderConfig>>();

// Provider-decommissioned model aliases migrate transparently so saved
// per-user overrides don't keep hitting dead models after a provider
// sunset (e.g. Groq's 2026-08-16 Llama shutdown).
const DECOMMISSIONED_MODEL_MAP: Record<string, string> = {
  'llama-3.3-70b-versatile': 'openai/gpt-oss-120b',
  'llama-3.1-8b-instant': 'openai/gpt-oss-20b',
};

function getEffectiveModelConfig(uid?: string): ModelProviderConfig {
  const overrides = uid ? userModelConfigs.get(uid) : undefined;
  const merged = { ...ACTIVE_MOE_CONFIG, ...overrides };
  const migrated = DECOMMISSIONED_MODEL_MAP[merged.groqModel];
  if (migrated) merged.groqModel = migrated;
  return merged;
}

/**
 * Single BYOK key resolver for every route: request-scoped keys win, server
 * env keys are the fallback. The named providers + Cloudflare account id are
 * mapped here, and extendable OpenAI-compatible providers pass through via
 * customOpenAIProviders. Never do per-route key mapping.
 */
function resolveRequestApiKeys(apiKeys: any): ModelProviderConfig["apiKeys"] {
  const req = apiKeys || {};
  return {
    geminiKey: req.geminiKey || process.env.GEMINI_API_KEY,
    groqKey: req.groqKey || process.env.GROQ_API_KEY,
    openRouterKey: req.openRouterKey || process.env.OPENROUTER_API_KEY,
    openAIKey: req.openAIKey || process.env.OPENAI_API_KEY,
    cloudflareKey: req.cloudflareKey || process.env.CLOUDFLARE_API_KEY,
    cloudflareAccountId: req.cloudflareAccountId || process.env.CLOUDFLARE_ACCOUNT_ID,
    // Extendable: any number of OpenAI-compatible providers can be dropped in
    // per-request. Each must carry baseUrl + defaultModel (+ a key).
    ...(Array.isArray(req.customOpenAIProviders)
      ? { customOpenAIProviders: req.customOpenAIProviders }
      : {}),
  };
}

// ==========================================
// 1. CORE MIXTURE OF EXPERTS (MoE) API ROUTES
// ==========================================

/**
 * Main MoE Execution Pipeline:
 * 1. Zenith executive planning creates a machine-readable execution plan in the scratchpad
 * 2. Execution engine consumes Zenith's plan with event-driven dependency parallelism
 * 3. Scoped Expert Payloads minimize token bloat
 * 4. Zenith observes specialist outputs, checks for evidence gaps, and requests convergence
 * 5. Dialectic Consensus Synthesizer compiles unified verdict
 * 6. Telemetry & Execution Traces are logged with un-conflated metrics and timing breakdown
 */
app.post("/api/moe/execute", requireAuth, aiExecutionLimiter, requireBody, validateExecutionPayload, async (req, res) => {
  try {
    const ctx = req.atlasContext!;
    const { query, context = "", explicitSwarm = false, apiKeys, attachments = [], scratchpad: customScratchpad, sessionId } = req.body;

    const identityError = rejectForeignUid(req.body, ctx.uid);
    if (identityError) {
      return res.status(403).json({ error: identityError });
    }

    const config: ModelProviderConfig = {
      ...getEffectiveModelConfig(ctx.uid),
      apiKeys: resolveRequestApiKeys(apiKeys),
    };

    // Echo (memory agent): inject remembered context for the chat session
    // out-of-band from the pipeline, subject to the context token budget.
    const memoryBlock = recallChatMemory(ctx.uid, typeof sessionId === "string" ? sessionId : undefined);
    const effContext = mergeMemoryIntoContext(context, memoryBlock);

    const result = await runMoePipeline({
      query,
      context: effContext,
      explicitSwarm,
      attachments,
      customScratchpad,
      config,
      uid: ctx.uid,
    });

    // Echo (memory agent): persist the exchange for the session. Recovery of
    // the response happens fire-and-forget — never block the reply on it.
    if (typeof sessionId === "string") {
      const observe = observeChatMemory({
        uid: ctx.uid,
        sessionId,
        prompt: query,
        response: result.response,
        config,
      });
      if (observe) void observe.catch((err) => console.error("[ECHO] observe failed:", err?.message || err));
    }

    res.json(result);
  } catch (error: any) {
    if (error instanceof MoePipelineInputError) {
      return res.status(400).json({ error: error.message });
    }
    console.error("[MoE EXECUTION ERROR]:", error?.message || error);
    res.status(500).json({
      error: error.message || "Failed to execute MoE pipeline.",
      response: `I encountered an issue executing this directive: ${error.message || "Unknown error"}. Please check your connection and configuration.`,
    });
  }
});

/**
 * Streaming Execution API (SSE)
 *
 * Tier-1 (direct-path) queries stream provider tokens live. Tier-2/3 swarm
 * queries run the full pipeline on this same request (heartbeats keep the
 * connection warm), then the final composed — already cleaned — answer is
 * revealed word-by-word and the full result rides the terminal `done` event.
 * Expert outputs and correction loops are still never half-streamed.
 */
app.post("/api/moe/execute/stream", requireAuth, aiExecutionLimiter, requireBody, validateExecutionPayload, async (req, res) => {
  const { query, context = "", explicitSwarm = false, attachments = [], apiKeys, scratchpad: customScratchpad, sessionId } = req.body;
  const startTime = Date.now();
  const ctx = req.atlasContext!;

  const config: ModelProviderConfig = {
    ...getEffectiveModelConfig(ctx.uid),
    apiKeys: resolveRequestApiKeys(apiKeys),
  };

  // Echo (memory agent): inject remembered context for the chat session
  // out-of-band from the pipeline, covered by the context token budget.
  const memoryBlock = recallChatMemory(ctx.uid, typeof sessionId === "string" ? sessionId : undefined);
  const effContext = mergeMemoryIntoContext(context, memoryBlock);

  try {
    // Headers are staged but NOT flushed: tryExecuteStream returns null for
    // Tier-2/3 queries, and that fallback path must be able to switch the
    // Content-Type to JSON. Flushing here would commit the SSE headers and
    // make res.setHeader/json throw ERR_HTTP_HEADERS_SENT, killing the
    // client's fallback to /api/moe/execute. The first res.write (first
    // streamed token) commits the SSE headers implicitly.
    res.setHeader("Content-Type", "text/event-stream");
    res.setHeader("Cache-Control", "no-cache");
    res.setHeader("Connection", "keep-alive");
    // Disable proxy response buffering (Render/nginx) so tokens reach the
    // client as they arrive instead of in one flushed batch.
    res.setHeader("X-Accel-Buffering", "no");

    let wroteAny = false;
    const direct = await tryExecuteStream({
      query,
      context: effContext,
      explicitSwarm,
      attachments,
      config,
      onToken: (text) => {
        wroteAny = true;
        res.write(`data: ${JSON.stringify({ token: text })}\n\n`);
      },
    });

    if (!direct) {
      // Tier-2/3 swarm path: run the full pipeline on THIS request, then
      // reveal the composed answer progressively. Previously this returned
      // { streamed: false } and the client re-ran the entire pipeline on
      // /api/moe/execute — every non-Tier-1 query paid two requests and the
      // answer landed on screen in a single blob.
      if (wroteAny || res.headersSent) {
        res.write(`data: ${JSON.stringify({ error: "Streaming unavailable for this request; retry on the standard endpoint." })}\n\n`);
        return res.end();
      }

      const identityError = rejectForeignUid(req.body, ctx.uid);
      if (identityError) {
        res.setHeader("Content-Type", "application/json");
        return res.status(403).json({ error: identityError });
      }

      // Commit SSE headers immediately and announce the routing tier so the
      // client can badge the streaming bubble while the swarm works.
      const gatingTier = MoEGatingNetwork.evaluate({
        query,
        context,
        attachmentsCount: Array.isArray(attachments) ? attachments.length : 0,
        explicitSwarm,
      }).routingTier;
      res.write(`data: ${JSON.stringify({ tier: gatingTier })}\n\n`);

      // Heartbeat while the swarm works so proxies (Render/nginx) don't
      // idle-close the connection. Only the final COMPOSED answer is chunked —
      // expert outputs and correction loops are never half-streamed, and the
      // composed text is already cleaned by the composer/evaluator, so no raw
      // JSON can reach the client.
      res.write(`: ping\n\n`);
      const heartbeat = setInterval(() => {
        try {
          res.write(`: ping\n\n`);
        } catch {
          /* client disconnected */
        }
      }, 8000);

      try {
        const result = await runMoePipeline({
          query,
          context: effContext,
          explicitSwarm,
          attachments,
          customScratchpad,
          config,
          uid: ctx.uid,
        });
        clearInterval(heartbeat);

        // Echo (memory agent): persist the exchange for the session
        // fire-and-forget — never block the reply on it.
        if (typeof sessionId === "string") {
          const observe = observeChatMemory({
            uid: ctx.uid,
            sessionId,
            prompt: query,
            response: result.response,
            config,
          });
          if (observe) void observe.catch((err) => console.error("[ECHO] observe failed:", err?.message || err));
        }

        // Paced word-level reveal: total ≈ 1.2–4s depending on answer length.
        const words = (result.response || "").match(/\S+\s*/g) || [];
        const perChunkMs = Math.max(8, Math.min(24, Math.floor(3500 / Math.max(words.length, 1))));
        for (const word of words) {
          if (res.writableEnded || res.destroyed) break;
          res.write(`data: ${JSON.stringify({ token: word })}\n\n`);
          await new Promise((r) => setTimeout(r, perChunkMs));
        }

        res.write(`data: ${JSON.stringify({
          done: true,
          telemetry: {
            totalDurationMs: result.telemetry?.totalDurationMs ?? Date.now() - startTime,
            lifecycle: result.telemetry?.timing?.lifecycle,
          },
          result,
        })}\n\n`);
        return res.end();
      } catch (err: any) {
        clearInterval(heartbeat);
        // No answer tokens were written yet — the client surfaces this as the
        // standard error bubble.
        const message = err instanceof MoePipelineInputError
          ? err.message
          : err?.message || "Execution failed. Please retry — if it persists, check your API keys in Settings.";
        res.write(`data: ${JSON.stringify({ error: message })}\n\n`);
        return res.end();
      }
    }

    // Echo (memory agent): persist the Tier-1 exchange fire-and-forget.
    if (typeof sessionId === "string") {
      const observe = observeChatMemory({
        uid: ctx.uid,
        sessionId,
        prompt: query,
        response: direct.response,
        config,
      });
      if (observe) void observe.catch((err) => console.error("[ECHO] observe failed:", err?.message || err));
    }

    res.write(`data: ${JSON.stringify({
      done: true,
      telemetry: {
        totalDurationMs: Date.now() - startTime,
        providerLatencyMs: direct.providerLatencyMs,
        providerId: direct.providerId,
        modelId: direct.modelId,
        lifecycle: direct.lifecycle,
      },
    })}\n\n`);
    res.end();
  } catch (err: any) {
    console.error("[stream-execute] Tier-1 streaming failed:", err?.message || err);
    const message = err instanceof MoePipelineInputError
      ? err.message
      : "Streaming execution failed. Please retry — if it persists, check your API keys in Settings.";
    if (res.headersSent) {
      res.write(`data: ${JSON.stringify({ error: message })}\n\n`);
      res.end();
    } else {
      const status = err instanceof MoePipelineInputError ? 400 : 500;
      res.status(status).json({ error: message });
    }
  }
});

/**
 * Zenith Scratchpad Planning API
 */
app.post("/api/moe/zenith/plan", requireAuth, planningLimiter, requireBody, async (req, res) => {
  try {
    const ctx = req.atlasContext!;
    const identityError = rejectForeignUid(req.body, ctx.uid);
    if (identityError) {
      return res.status(403).json({ error: identityError });
    }
    const { objective, context = "", apiKeys } = req.body;
    if (typeof objective !== "string" || !objective.trim()) {
      return res.status(400).json({ error: "Objective is required for planning." });
    }

    const config: ModelProviderConfig = {
      ...getEffectiveModelConfig(ctx.uid),
      apiKeys: resolveRequestApiKeys(apiKeys),
    };

    const plan = await ZenithPlanner.generatePlan({ objective, context, config });
    res.json(plan);
  } catch (error: any) {
    res.status(500).json({ error: error.message || "Zenith plan generation failed." });
  }
});

/**
 * Zenith Scratchpad Tool Direct Mutation Operations
 */
app.post("/api/moe/scratchpad/action", requireAuth, apiLimiter, requireBody, (req, res) => {
  try {
    const { action, scratchpad, payload } = req.body;
    if (!action) {
      return res.status(400).json({ error: "Action is required." });
    }

    switch (action) {
      case "create_plan":
        return res.json(ZenithScratchpadTool.create_plan(payload));
      case "update_plan":
        return res.json(ZenithScratchpadTool.update_plan(scratchpad, payload));
      case "mark_complete":
        return res.json(ZenithScratchpadTool.mark_complete(scratchpad, payload.nodeId, payload.result, payload.timing));
      case "add_expert":
        return res.json(ZenithScratchpadTool.add_expert(scratchpad, payload));
      case "remove_expert":
        return res.json(ZenithScratchpadTool.remove_expert(scratchpad, payload.nodeId));
      case "add_dependency":
        return res.json(ZenithScratchpadTool.add_dependency(scratchpad, payload.nodeId, payload.dependsOnNodeId));
      case "record_gap":
        return res.json(ZenithScratchpadTool.record_gap(scratchpad, payload.gap, payload.question));
      case "request_convergence":
        return res.json(ZenithScratchpadTool.request_convergence(scratchpad, payload?.requirements));
      default:
        return res.status(400).json({ error: `Unknown scratchpad action: ${action}` });
    }
  } catch (error: any) {
    res.status(500).json({ error: error.message || "Scratchpad action failed." });
  }
});

/**
 * Fast Gating Evaluation Endpoint
 */
app.post("/api/moe/gating/evaluate", requireAuth, apiLimiter, requireBody, (req, res) => {
  try {
    const { query, context = "", explicitSwarm = false, attachmentsCount = 0 } = req.body;
    if (!query) {
      return res.status(400).json({ error: "Query string is required." });
    }

    const decision = MoEGatingNetwork.evaluate({ query, context, explicitSwarm, attachmentsCount });
    res.json(decision);
  } catch (error: any) {
    res.status(500).json({ error: error.message || "Gating evaluation failed." });
  }
});

/**
 * Expert Registry Catalog
 */
app.get("/api/moe/experts", requireAuth, apiLimiter, (req, res) => {
  res.json({
    totalExperts: Object.keys(EXPERT_REGISTRY).length,
    experts: Object.values(EXPERT_REGISTRY),
  });
});

/**
 * Run Automated MoE Routing Benchmarks
 */
app.get("/api/moe/benchmarks/run", ...testRouteGuard, (req, res) => {
  try {
    const benchmarkResults = runMoEBenchmarks();
    res.json(benchmarkResults);
  } catch (error: any) {
    res.status(500).json({ error: error.message || "Benchmark run failed." });
  }
});

/**
 * Run Targeted Test Battery for DAG Scheduler & Safeguards
 */
app.get("/api/moe/tests/run", ...testRouteGuard, async (req, res) => {
  try {
    const testResults = await MoETestRunner.runAllTests();
    res.json(testResults);
  } catch (error: any) {
    res.status(500).json({ error: error.message || "Test battery execution failed." });
  }
});

/**
 * Run Deterministic Visualization Specialist (Forge) Test Battery
 */
app.get("/api/moe/forge/tests/run", ...testRouteGuard, async (req, res) => {
  try {
    const testResults = await ForgeVisualizationTestSuite.runAllTests();
    res.json(testResults);
  } catch (error: any) {
    res.status(500).json({ error: error.message || "Forge test suite execution failed." });
  }
});

/**
 * Run Multimodal 14-Point Test Battery & 4 Benchmark Scenarios
 */
app.get("/api/moe/multimodal/tests/run", ...testRouteGuard, async (req, res) => {
  try {
    const testResults = await MultimodalTestSuite.runAllTests(getEffectiveModelConfig(req.atlasContext?.uid));
    res.json(testResults);
  } catch (error: any) {
    res.status(500).json({ error: error.message || "Multimodal test battery execution failed." });
  }
});

/**
 * Pre-validate and classify attachment batch
 */
app.post("/api/moe/attachments/validate", requireAuth, apiLimiter, requireBody, (req, res) => {
  try {
    const { attachments } = req.body;
    if (!attachments || !Array.isArray(attachments)) {
      return res.status(400).json({ error: "Attachments array is required." });
    }
    const result = MultimodalIngestionService.validateBatch(attachments);
    res.json(result);
  } catch (error: any) {
    res.status(500).json({ error: error.message || "Validation failed." });
  }
});

/**
 * MoE Telemetry & Token Economics
 */
app.get("/api/moe/telemetry", requireAuth, apiLimiter, (req, res) => {
  const telemetry = MoETelemetry.getStats();
  res.json(telemetry);
});

/**
 * Diagnostics lookup by executionId
 */
app.get("/api/moe/diagnostics/:executionId", requireAuth, apiLimiter, (req, res) => {
  // Owner-scoped lookup: foreign or unknown IDs are indistinguishable (404).
  const trace = MoETelemetry.getDiagnosticTrace(req.params.executionId, req.atlasContext!.uid);
  if (trace) {
    res.json(trace);
  } else {
    res.status(404).json({ error: "Diagnostic trace not found." });
  }
});

/**
 * MoE Provider Pool & BYOK Management
 */
app.get("/api/moe/providers", requireAuth, apiLimiter, (req, res) => {
  try {
    const pool = ProviderPool.getInstance();
    const providers = pool.getProviderStatus();
    res.json({
      totalProviders: providers.length,
      providers,
    });
  } catch (error: any) {
    res.status(500).json({ error: error.message || "Failed to fetch providers." });
  }
});

app.post("/api/moe/providers/keys", requireAuth, apiLimiter, requireBody, validateKeysPayload, (req, res) => {
  try {
    // Keys are accepted per-request and carried in the request-scoped credential
    // path — they are never written into global adapter state, so one user's
    // credentials can never be reused by another user.
    res.json({
      success: true,
      message: "BYOK keys accepted. They are used per-request only and are never persisted server-side.",
    });
  } catch (error: any) {
    res.status(500).json({ error: error.message || "Failed to update provider keys." });
  }
});

app.post("/api/moe/providers/health", requireAuth, apiLimiter, async (req, res) => {
  try {
    const pool = ProviderPool.getInstance();
    const adapters = pool.getAllAdapters();
    const results = await Promise.all(
      adapters.map(async (adapter) => {
        const healthy = await adapter.healthCheck();
        return {
          providerId: adapter.providerId,
          name: adapter.name,
          healthy,
          healthState: adapter.getHealthState(),
          latencyEmaMs: adapter.getLatencyEmaMs(),
        };
      })
    );
    res.json({ results });
  } catch (error: any) {
    res.status(500).json({ error: error.message || "Provider health check failed." });
  }
});

/**
 * MoE Model Configuration
 */
app.get("/api/moe/model-config", requireAuth, apiLimiter, (req, res) => {
  const activeConfig = getEffectiveModelConfig(req.atlasContext!.uid);
  res.json({
    activeConfig,
    providers: [
      { name: "Google AI Studio (Gemini)", activeModel: activeConfig.primaryGemini, status: process.env.GEMINI_API_KEY ? "configured" : "unconfigured" },
      { name: "Groq AI Cloud", activeModel: activeConfig.groqModel, status: process.env.GROQ_API_KEY ? "configured" : "unconfigured" },
      { name: "OpenRouter AI", activeModel: activeConfig.openRouterModel, status: process.env.OPENROUTER_API_KEY ? "configured" : "unconfigured" },
    ],
  });
});

app.post("/api/moe/model-config/switch", requireAuth, apiLimiter, requireBody, validateModelSwitchPayload, (req, res) => {
  const uid = req.atlasContext!.uid;
  const { primaryGemini, fallbackGemini, groqModel, openRouterModel } = req.body;
  const current = userModelConfigs.get(uid) || {};
  if (primaryGemini) current.primaryGemini = primaryGemini;
  if (fallbackGemini) current.fallbackGemini = fallbackGemini;
  if (groqModel) current.groqModel = groqModel;
  if (openRouterModel) current.openRouterModel = openRouterModel;
  userModelConfigs.set(uid, current);

  res.json({
    success: true,
    message: "MoE model targets hot-swapped successfully (user-scoped).",
    updatedConfig: getEffectiveModelConfig(uid),
  });
});

// ==========================================
// 2. BACKWARD-COMPATIBLE ADAPTER ROUTES
// ==========================================

// Legacy swarm debate endpoint seamlessly delegated to MoE Event-Driven DAG
app.post("/api/ai/swarm-debate", requireAuth, swarmLimiter, requireBody, async (req, res) => {
  try {
    const { topic, context = "", apiKeys } = req.body;
    const config: ModelProviderConfig = {
      ...getEffectiveModelConfig(req.atlasContext!.uid),
      apiKeys,
    };

    const routingDecision = MoEGatingNetwork.evaluate({
      query: topic,
      context,
      explicitSwarm: true,
    });

    const executionId = `SWARM-${Date.now()}`;
    const schedulerResult = await MoEDAGScheduler.execute({
      executionId,
      globalUserPrompt: topic,
      globalWorkspaceContext: context,
      quantas: routingDecision.quantas,
      config,
    });

    const verified = MoEEvaluator.verifyExpertOutputs(schedulerResult.expertOutputs);
    const consensus = MoEEvaluator.synthesizeConsensus(topic, verified);

    res.json({
      topic,
      executionId,
      thinkingProcess: `MoE Gating classified tier: ${routingDecision.routingTier} (Score: ${routingDecision.complexityScore}/10). Executed ${verified.length} specialist experts via Event-Driven DAG.`,
      orchestratorTrace: [
        `[MoE GATING]: Routing tier: ${routingDecision.routingTier} (Coverage: ${routingDecision.coverageScore}%)`,
        `[MoE DAG]: Event-driven DAG resolved ${verified.length} Quantas (Critical Path: ${schedulerResult.diagnostics.criticalPathLatencyMs}ms)`,
        ...verified.map((v) => `[${v.expertName}]: Formulated ${v.argumentType} via ${v.providerUsed} (${v.modelUsed}) in ${v.latencyMs}ms`),
      ],
      executiveSummary: consensus.verdict,
      multiModelDiversity: true,
      activeEngines: Array.from(new Set(verified.map((v) => v.modelUsed))),
      quantas: routingDecision.quantas,
      complexityProfile: {
        totalQuantas: routingDecision.quantas.length,
        maxDependencyDepth: routingDecision.executionPlan.length,
        complexityScore: routingDecision.complexityScore,
        complexityBand: routingDecision.complexityBand,
        batchExecutionPlan: routingDecision.executionPlan,
        criticalPathLatencyMs: schedulerResult.diagnostics.criticalPathLatencyMs,
      },
      subAgents: verified.map((v) => ({
        id: `agent-${v.expertId}`,
        name: v.expertName,
        role: EXPERT_REGISTRY[v.expertId]?.role || 'Specialist',
        avatarColor: '#8B9DFF',
        modelEngine: v.modelUsed,
      })),
      turns: verified.map((v) => ({
        roundNumber: 1,
        agentId: `agent-${v.expertId}`,
        agentName: v.expertName,
        modelEngine: v.modelUsed,
        argumentType: v.argumentType,
        headline: v.headline,
        content: v.content,
        keyQuote: v.headline,
        confidenceScore: v.confidenceScore,
      })),
      consensus,
      diagnostics: schedulerResult.diagnostics,
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message || "Failed to execute swarm simulation." });
  }
});

// Legacy single agent chat endpoint
app.post("/api/ai/agent-chat", requireAuth, aiExecutionLimiter, requireBody, async (req, res) => {
  try {
    const { agentId, userPrompt, apiKeys } = req.body;
    const expertId = (agentId?.replace('agent-', '') || 'zenith') as ExpertId;
    const config: ModelProviderConfig = { ...getEffectiveModelConfig(req.atlasContext!.uid), apiKeys };

    const result = await executeExpert(expertId in EXPERT_REGISTRY ? expertId : 'zenith', userPrompt, '', config);
    res.json({
      thoughtProcess: result.thoughtProcess || `Evaluated by ${result.expertName}`,
      reply: result.content,
      sources: [],
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message || "Failed to execute agent chat." });
  }
});

app.get("/api/ai/token-usage", requireAuth, apiLimiter, (req, res) => {
  res.json(MoETelemetry.getStats());
});

/**
 * Three-tier latency complexity battery (TEST A: SIMPLE, TEST B: MEDIUM, TEST C: HARD).
 * Routes through the REAL Atlas pipeline; measures classification → zenith → scratchpad → dag → provider
 * → evaluation → convergence → forge → final response with explicit stage breakdown.
 */
app.get("/api/moe/latency-tests/run", ...testRouteGuard, async (req, res) => {
  try {
    const config: ModelProviderConfig = {
      ...getEffectiveModelConfig(req.atlasContext?.uid),
      apiKeys: resolveRequestApiKeys(undefined),
    };
    const results = await LatencyTestBattery.runAll(config);
    res.json({
      suiteName: 'ATLAS Three-Tier Latency Complexity Battery',
      timestamp: new Date().toISOString(),
      results,
    });
  } catch (error: any) {
    res.status(500).json({ error: error.message || 'Latency battery execution failed.' });
  }
});

app.get("/api/health", (req, res) => {
  res.json({
    status: "ok",
    system: "ATLAS Mixture of Experts (MoE) Core Engine",
    scheduler: "Event-Driven Dynamic DAG",
    timestamp: new Date().toISOString(),
  });
});

// ==========================================
// 2. DECISION-MAKING LAYER (DML) API ROUTES
// ==========================================

const dmlEngine = new DmlEngineImpl({
  store: new InMemorySessionStore(),
  registry: createDefaultRegistry(),
  getMoeConfig: (uid, goal) => ({
    ...getEffectiveModelConfig(uid),
    apiKeys: resolveRequestApiKeys(goal.config.requestApiKeys),
  }),
  // Share the server-wide Echo memory bank so chat and DML automations read
  // and write the same memory (scoped per session/automation).
  echo: { store: echoStore, agent: echoAgent },
});

const dmlJobStore = new DmlJobStore();
const dmlScheduler = new DmlScheduler({ engine: dmlEngine, store: dmlJobStore });

const DML_TOOL_NAMES: ToolName[] = [
  'file_read', 'file_write', 'file_edit', 'file_search', 'dir_list',
  'shell_exec', 'shell_read', 'code_search', 'code_analyze', 'test_run',
  'moe_generate', 'moe_plan', 'telemetry_read',
  'report_status', 'request_human_input', 'send_prompt',
];

app.post("/api/dml/goal", requireAuth, aiExecutionLimiter, requireBody, async (req, res) => {
  try {
    const ctx = req.atlasContext!;
    const { goal, context, autoApprove, humanGates, maxSteps, maxTokens, modelPreference, apiKeys } = req.body;

    const identityError = rejectForeignUid(req.body, ctx.uid);
    if (identityError) {
      return res.status(403).json({ error: identityError });
    }

    if (typeof goal !== "string" || goal.trim().length === 0 || goal.length > 8000) {
      return res.status(400).json({ error: "goal must be a non-empty string of at most 8000 characters." });
    }
    if (context !== undefined && (typeof context !== "string" || context.length > 8000)) {
      return res.status(400).json({ error: "context must be a string of at most 8000 characters." });
    }
    if (humanGates !== undefined && (!Array.isArray(humanGates) || !humanGates.every((t: unknown) => DML_TOOL_NAMES.includes(t as ToolName)))) {
      return res.status(400).json({ error: "humanGates must be an array of known tool names." });
    }
    if (maxSteps !== undefined && (!Number.isInteger(maxSteps) || maxSteps < 1 || maxSteps > 100)) {
      return res.status(400).json({ error: "maxSteps must be an integer between 1 and 100." });
    }
    if (maxTokens !== undefined && (!Number.isInteger(maxTokens) || maxTokens < 1000 || maxTokens > 500000)) {
      return res.status(400).json({ error: "maxTokens must be an integer between 1000 and 500000." });
    }
    if (modelPreference !== undefined && !["flash", "pro", "auto"].includes(modelPreference)) {
      return res.status(400).json({ error: "modelPreference must be one of: flash, pro, auto." });
    }

    const dmlGoal: DmlGoal = {
      id: crypto.randomUUID(),
      text: goal.trim(),
      context,
      uid: ctx.uid,
      config: {
        autoApprove: autoApprove === true,
        humanGates: humanGates ?? DEFAULT_DML_CONFIG.humanGates,
        maxSteps: maxSteps ?? DEFAULT_DML_CONFIG.maxSteps,
        maxTokens: maxTokens ?? DEFAULT_DML_CONFIG.maxTokens,
        modelPreference: modelPreference ?? DEFAULT_DML_CONFIG.modelPreference,
        requestApiKeys: apiKeys,
      },
      createdAt: Date.now(),
    };

    const session = await dmlEngine.submitGoal(dmlGoal);
    res.status(202).json({
      sessionId: session.id,
      status: session.status,
    });
  } catch (error: any) {
    res.status(500).json({ error: error.message || "Failed to submit DML goal." });
  }
});

app.get("/api/dml/session/:id", requireAuth, apiLimiter, async (req, res) => {
  try {
    const ctx = req.atlasContext!;
    const session = await dmlEngine.getSession(req.params.id, ctx.uid);
    if (!session) {
      return res.status(404).json({ error: "Session not found." });
    }

    const gate = await dmlEngine.getGate(session.id);
    const events = await dmlEngine.getProgressEvents(session.id);

    res.json({
      sessionId: session.id,
      status: session.status,
      currentStep: session.currentStepIndex,
      totalSteps: session.plan?.steps.length ?? 0,
      planReasoning: session.plan?.reasoning,
      steps: (session.plan?.steps ?? []).map((step) => {
        const result = session.stepResults.find((r) => r.stepId === step.id);
        return {
          id: step.id,
          tool: step.tool,
          reason: step.reason,
          status: result?.status ?? (session.currentStepIndex === step.id - 1 && session.status === 'RUNNING' ? 'RUNNING' : 'PENDING'),
          durationMs: result?.durationMs,
        };
      }),
      tokensUsed: session.tokensUsed,
      tokensBudget: session.tokensBudget,
      humanGate: gate
        ? { stepId: gate.stepId, tool: gate.tool, reason: gate.reason, preview: gate.preview, createdAt: gate.createdAt }
        : undefined,
      cooldown: session.cooldownState
        ? {
            elapsedMs: session.cooldownState.elapsedMs,
            providers: session.cooldownState.providers,
            estimatedResumeAt: session.cooldownState.estimatedResumeAt,
          }
        : undefined,
      progress: events.slice(-20),
      createdAt: session.createdAt,
      updatedAt: session.updatedAt,
    });
  } catch (error: any) {
    res.status(500).json({ error: error.message || "Failed to fetch DML session." });
  }
});

app.post("/api/dml/session/:id/act", requireAuth, apiLimiter, requireBody, async (req, res) => {
  try {
    const ctx = req.atlasContext!;
    const { action, modifiedArgs, comment } = req.body;
    if (!["APPROVE", "REJECT", "MODIFY"].includes(action)) {
      return res.status(400).json({ error: "action must be one of: APPROVE, REJECT, MODIFY." });
    }
    if (action === "MODIFY" && (typeof modifiedArgs !== "object" || modifiedArgs === null)) {
      return res.status(400).json({ error: "MODIFY requires modifiedArgs object." });
    }
    const session = await dmlEngine.respondToGate(req.params.id, { action, modifiedArgs, comment }, ctx.uid);
    res.json({ sessionId: session.id, status: session.status, message: `Gate ${action.toLowerCase()} processed.` });
  } catch (error: any) {
    const notFound = typeof error?.message === "string" && error.message.includes("not found");
    res.status(notFound ? 404 : 400).json({ error: error.message || "Failed to process gate action." });
  }
});

app.post("/api/dml/session/:id/cancel", requireAuth, apiLimiter, async (req, res) => {
  try {
    const ctx = req.atlasContext!;
    const session = await dmlEngine.cancelSession(req.params.id, ctx.uid);
    res.json({ sessionId: session.id, status: session.status });
  } catch (error: any) {
    const notFound = typeof error?.message === "string" && error.message.includes("not found");
    res.status(notFound ? 404 : 500).json({ error: error.message || "Failed to cancel DML session." });
  }
});

app.get("/api/dml/session/:id/report", requireAuth, apiLimiter, async (req, res) => {
  try {
    const ctx = req.atlasContext!;
    const session = await dmlEngine.getSession(req.params.id, ctx.uid);
    if (!session) {
      return res.status(404).json({ error: "Session not found." });
    }
    const report = await dmlEngine.getReport(req.params.id, ctx.uid);
    if (!report) {
      return res.status(409).json({ error: "Report not available yet — session still running." });
    }
    res.json(report);
  } catch (error: any) {
    res.status(500).json({ error: error.message || "Failed to fetch DML report." });
  }
});

app.get("/api/dml/registry", requireAuth, apiLimiter, (_req, res) => {
  res.json({
    tools: createDefaultRegistry().list().map((t) => ({
      name: t.name,
      description: t.description,
      category: t.category,
      requiresGate: t.requiresGate,
      isDestructive: t.isDestructive,
      timeoutMs: t.timeoutMs,
    })),
  });
});

app.post("/api/dml/jobs", requireAuth, aiExecutionLimiter, requireBody, (req, res) => {
  try {
    const ctx = req.atlasContext!;
    const { goal, context, schedule, output, enabled } = req.body;

    const identityError = rejectForeignUid(req.body, ctx.uid);
    if (identityError) {
      return res.status(403).json({ error: identityError });
    }
    if (typeof goal !== "string" || goal.trim().length === 0 || goal.length > 4000) {
      return res.status(400).json({ error: "goal must be a non-empty string of at most 4000 characters." });
    }
    if (context !== undefined && (typeof context !== "string" || context.length > 4000)) {
      return res.status(400).json({ error: "context must be a string of at most 4000 characters." });
    }
    if (schedule !== undefined && schedule !== null && (typeof schedule !== "string" || !isValidCron(schedule))) {
      return res.status(400).json({ error: "schedule must be a valid 5-field cron expression (minute hour day-of-month month day-of-week)." });
    }
    if (typeof output !== "object" || output === null || !["chat", "file", "webhook"].includes(output.type)) {
      return res.status(400).json({ error: "output.type must be one of: chat, file, webhook." });
    }
    if ((output.type === "file" || output.type === "webhook") && (typeof output.target !== "string" || output.target.length === 0 || output.target.length > 2000)) {
      return res.status(400).json({ error: `output.target is required for ${output.type} output.` });
    }
    if (output.type === "webhook") {
      let url: URL;
      try {
        url = new URL(output.target);
      } catch {
        return res.status(400).json({ error: "output.target must be a valid URL for webhook output." });
      }
      if (url.protocol !== "https:" && url.protocol !== "http:") {
        return res.status(400).json({ error: "output.target must be an http(s) URL for webhook output." });
      }
    }

    const job = dmlJobStore.create(ctx.uid, {
      goal: goal.trim(),
      context,
      schedule: schedule ?? undefined,
      output: { type: output.type, target: output.target },
      enabled: enabled !== false,
    });
    res.status(201).json({ job });
  } catch (error: any) {
    const isLimit = typeof error?.message === "string" && error.message.includes("Job limit");
    res.status(isLimit ? 429 : 500).json({ error: error.message || "Failed to create DML job." });
  }
});

app.get("/api/dml/jobs", requireAuth, apiLimiter, (req, res) => {
  const jobs = dmlJobStore.list(req.atlasContext!.uid);
  res.json({ jobs, maxJobsPerUser: MAX_JOBS_PER_UID });
});

app.delete("/api/dml/jobs/:id", requireAuth, apiLimiter, (req, res) => {
  if (!dmlJobStore.delete(req.atlasContext!.uid, req.params.id)) {
    return res.status(404).json({ error: "Job not found." });
  }
  res.json({ success: true });
});

// Atlas Engine (productivity suite) AI endpoints — the engine's original
// embedded assistant was removed; all engine AI routes through the
// constellation MoE pipeline.
registerEngineAiRoutes(app, { requireAuth, aiExecutionLimiter, requireBody, getEffectiveModelConfig });
registerEchoRoutes(app, { requireAuth, apiLimiter, requireBody, getEffectiveModelConfig, resolveRequestApiKeys });

// External-trigger webhook (DML UPDATE.docx Phase 3). Authentication is a
// shared-secret HMAC over `${timestamp}.${uid}.${goal}` rather than a bearer
// token; disabled unless DML_WEBHOOK_SECRET is configured.
app.post("/api/webhooks/trigger", aiExecutionLimiter, requireBody, async (req, res) => {
  try {
    const secret = process.env.DML_WEBHOOK_SECRET;
    if (!secret) {
      return res.status(503).json({ error: "Webhook triggers are disabled (DML_WEBHOOK_SECRET not configured)." });
    }
    const { uid, goal, jobId } = req.body;
    if (typeof uid !== "string" || uid.length === 0 || uid.length > 256) {
      return res.status(400).json({ error: "uid must be a non-empty string." });
    }
    if (jobId !== undefined && (typeof jobId !== "string" || jobId.length > 64)) {
      return res.status(400).json({ error: "jobId must be a string." });
    }
    let effectiveGoal = goal;
    if (typeof jobId === "string") {
      const job = dmlJobStore.get(uid, jobId);
      if (!job) {
        return res.status(404).json({ error: "Job not found." });
      }
      effectiveGoal = job.goal;
    }
    if (typeof effectiveGoal !== "string" || effectiveGoal.trim().length === 0 || effectiveGoal.length > 4000) {
      return res.status(400).json({ error: "goal must be a non-empty string of at most 4000 characters." });
    }

    const verification = verifyWebhookSignature(
      secret,
      req.header("X-DML-Timestamp"),
      req.header("X-DML-Signature"),
      uid,
      effectiveGoal
    );
    if (!verification.ok) {
      return res.status(401).json({ error: `Webhook signature verification failed: ${verification.reason}` });
    }

    if (typeof jobId === "string") {
      const result = await dmlScheduler.triggerJob(uid, jobId);
      return res.status(202).json({ sessionId: result.sessionId });
    }

    const dmlGoal: DmlGoal = {
      id: crypto.randomUUID(),
      text: effectiveGoal.trim(),
      uid,
      config: { ...DEFAULT_DML_CONFIG },
      createdAt: Date.now(),
    };
    const session = await dmlEngine.submitGoal(dmlGoal);
    res.status(202).json({ sessionId: session.id });
  } catch (error: any) {
    res.status(500).json({ error: error.message || "Failed to process webhook trigger." });
  }
});

// ==========================================
// 3. VITE & STATIC SERVING
// ==========================================
async function startServer() {
  dmlScheduler.start();
  dmlEngine.startGateExpirySweeper();

  // Structured API errors (413/500) — registered before static/SPA fallback.
  app.use("/api", errorHandler);

  if (process.env.NODE_ENV !== "production") {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), "dist");
    // index.html and the favicon must revalidate on every load — heuristic
    // browser caching once pinned a stale index.html across deploys, which
    // kept serving the retired favicon. Hashed Vite assets keep default caching.
    const noStore = (res: express.Response) =>
      res.setHeader("Cache-Control", "no-cache, must-revalidate");
    app.use(
      express.static(distPath, {
        setHeaders: (res, filePath) => {
          if (filePath.endsWith("index.html") || filePath.endsWith("favicon.svg")) noStore(res);
        },
      })
    );
    app.get("*", (req, res) => {
      noStore(res);
      res.sendFile(path.join(distPath, "index.html"));
    });
  }

  app.listen(PORT, "0.0.0.0", () => {
    console.log(`[ATLAS MoE Engine] Server running on http://0.0.0.0:${PORT}`);
  });
}

startServer();
