/**
 * Echo API + shared memory-agent wiring.
 *
 * Owns the single Echo memory bank for the server. Both the chat workflow
 * (/api/moe/execute & /stream) and the DML layer (echo_memory tool + implicit
 * moe_generate context) call the coursegrained helpers below. Persistence is
 * in-memory, matched to every other server-backed store (DML sessions, model
 * configs, scheduled jobs) pending Firestore admin credentials.
 *
 * HTTP endpoints (auth-gated, uid-scoped):
 *   POST /api/moe/echo/recall  { sessionId }             -> memory text
 *   POST /api/moe/echo/observe { sessionId, prompt, response } -> outcome
 */
import { Express, Request, Response, NextFunction } from 'express';
import {
  EchoAgent,
  EchoStore,
  curateTranscript,
  gateRecall,
  mergeScopes,
  ScribeTranscriptLine,
} from '../agents';
import { ModelProviderConfig } from '../moe/types';

/** The server-wide Echo memory bank. Singleton per process. */
const store = new EchoStore();
const agent = new EchoAgent(store);

export { store as echoStore, agent as echoAgent };

/** Recall memory for a chat session, formatted + clamped. Returns '' when none. */
export function recallChatMemory(uid: string, sessionId?: string, contextTokenLimit?: number): string {
  if (!sessionId) return '';
  return agent.recallFor(uid, sessionId, { contextTokenLimit });
}

/** Remember an exchange for a chat session (fires off the hot reply path). */
export function observeChatMemory(input: {
  uid: string;
  sessionId?: string;
  prompt: string;
  response: string;
  config: ModelProviderConfig;
}): Promise<import('../agents').EchoObserveOutcome> | null {
  if (!input.sessionId || !input.response) return null;
  return agent.observe({
    uid: input.uid,
    scope: input.sessionId,
    prompt: input.prompt,
    response: input.response,
    config: input.config,
  });
}

/**
 * Append remembered context to the pipeline `context` blob. The memory block
 * is injected last so the engine's own context stays first in the prompt.
 */
export function mergeMemoryIntoContext(context: string, memoryBlock: string): string {
  if (!memoryBlock) return context;
  return [context, memoryBlock].filter(Boolean).join('\n\n');
}

interface EchoRouteDeps {
  requireAuth: AuthMiddleware[];
  apiLimiter: HttpMiddleware;
  requireBody: HttpMiddleware;
  /** Builds the effective MoE config for a uid (env + server-side keys). */
  getEffectiveModelConfig: (uid?: string) => ModelProviderConfig;
  /** Resolves request-scoped BYOK keys into the config (per the shared helper). */
  resolveRequestApiKeys: (apiKeys?: unknown) => ModelProviderConfig['apiKeys'];
}

type AuthMiddleware = (req: Request, res: Response, next: NextFunction) => void;
type HttpMiddleware = (req: Request, res: Response, next: NextFunction) => void;

export function registerEchoRoutes(app: Express, deps: EchoRouteDeps): void {
  const { requireAuth, apiLimiter, requireBody, getEffectiveModelConfig, resolveRequestApiKeys } = deps;

  app.post('/api/moe/echo/recall', requireAuth, apiLimiter, requireBody, async (req: Request, res: Response) => {
    try {
      const ctx = (req as any).atlasContext!;
      const sessionId = typeof (req.body as any)?.sessionId === 'string' ? (req.body as any).sessionId : '';
      res.json({ sessionId, memory: recallChatMemory(ctx.uid, sessionId) });
    } catch (err: any) {
      res.status(500).json({ error: err?.message || 'Failed to recall memory.' });
    }
  });

  app.post('/api/moe/echo/observe', requireAuth, apiLimiter, requireBody, async (req: Request, res: Response) => {
    try {
      const ctx = (req as any).atlasContext!;
      const { sessionId, prompt, response, apiKeys } = req.body || {};
      if (typeof sessionId !== 'string' || typeof prompt !== 'string' || typeof response !== 'string') {
        return res.status(400).json({ error: 'sessionId, prompt and response are all required.' });
      }
      const config: ModelProviderConfig = {
        ...getEffectiveModelConfig(ctx.uid),
        apiKeys: resolveRequestApiKeys(apiKeys),
      };
      const result = await agent.observe({ uid: ctx.uid, scope: sessionId, prompt, response, config });
      res.json(result);
    } catch (err: any) {
      res.status(500).json({ error: err?.message || 'Failed to observe memory.' });
    }
  });

  // Scribe (memory agent): fold a chat/DML transcript into a durable
  // narrative record (decisions + rationale). Deterministic, budget-bounded.
  app.post('/api/moe/echo/curate', requireAuth, apiLimiter, requireBody, async (req: Request, res: Response) => {
    try {
      const { scope = 'default', lines = [], decisions = [] } = req.body || {};
      if (!Array.isArray(lines)) {
        return res.status(400).json({ error: 'lines must be an array of { role, text }.' });
      }
      const transcript: ScribeTranscriptLine[] = lines
        .filter((l: any) => l && typeof l.role === 'string' && typeof l.text === 'string')
        .map((l: any) => ({ role: l.role, text: l.text }));
      const record = curateTranscript(String(scope), transcript, {
        decisions: Array.isArray(decisions) ? decisions : undefined,
      });
      res.json({ scope, record });
    } catch (err: any) {
      res.status(500).json({ error: err?.message || 'Failed to curate transcript.' });
    }
  });

  // Chronicler (memory agent): aggregate multiple scopes' facts into a
  // cross-session project archive + timeline, applying importance decay.
  app.post('/api/moe/echo/archive', requireAuth, apiLimiter, requireBody, async (req: Request, res: Response) => {
    try {
      const { scopes = [], gate = [], decayFloor, minKeep } = req.body || {};
      // Gate the supplied facts through Chronicler's decayed recall filter.
      const facts = ([] as any[])
        .concat(gate)
        .filter((f) => f && typeof f.importance === 'number' && typeof f.fact === 'string')
        .map((f) => ({ fact: f.fact, importance: f.importance as 0 | 1 | 2, lastSeen: Date.now() }));
      const archive = Array.isArray(scopes) && scopes.length
        ? mergeScopes(scopes)
        : { timeline: [], projectFacts: [], updatedAt: Date.now() };
      res.json({ archive, gated: gateRecall(facts as any, { decayFloor, minKeep }) });
    } catch (err: any) {
      res.status(500).json({ error: err?.message || 'Failed to build archive.' });
    }
  });
}