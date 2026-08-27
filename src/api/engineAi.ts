import { Express, Request, Response, NextFunction } from "express";
import { runMoePipeline } from "../moe/runPipeline";
import { ModelProviderConfig } from "../moe/types";

/**
 * Atlas Engine (productivity suite) AI endpoints.
 *
 * The productivity tool's original embedded assistant ("Tactical Copilot",
 * direct Gemini calls from its own server) has been removed. All engine AI
 * features now route through the ATLAS constellation MoE pipeline — there is
 * exactly one AI in the system. Responses are instructed to be raw JSON and
 * parsed tolerantly (code fences / surrounding prose stripped).
 */

interface EngineRouteDeps {
  requireAuth: ((req: Request, res: Response, next: NextFunction) => void)[];
  aiExecutionLimiter: (req: Request, res: Response, next: NextFunction) => void;
  requireBody: (req: Request, res: Response, next: NextFunction) => void;
  getEffectiveModelConfig: (uid?: string) => ModelProviderConfig;
}

function extractJson<T = any>(text: string): T {
  let cleaned = text.trim();
  const fence = cleaned.match(/```(?:json)?\s*([\s\S]*?)```/);
  if (fence) cleaned = fence[1].trim();
  const start = cleaned.indexOf("{");
  const end = cleaned.lastIndexOf("}");
  if (start === -1 || end === -1 || end <= start) {
    throw new Error("Atlas did not return valid JSON.");
  }
  return JSON.parse(cleaned.slice(start, end + 1)) as T;
}

async function runEngineQuery(
  uid: string,
  config: ModelProviderConfig,
  prompt: string
): Promise<string> {
  const result = await runMoePipeline({
    query: prompt,
    context: "",
    config,
    uid,
  });
  return result.response || "";
}

export function registerEngineAiRoutes(app: Express, deps: EngineRouteDeps): void {
  const { requireAuth, aiExecutionLimiter, requireBody, getEffectiveModelConfig } = deps;

  // Task decomposer: break a task into 3-5 actionable subtasks.
  app.post("/api/engine/breakdown-task", requireAuth, aiExecutionLimiter, requireBody, async (req, res) => {
    try {
      const ctx = req.atlasContext!;
      const { taskTitle, taskDescription, project } = req.body;
      if (typeof taskTitle !== "string" || taskTitle.trim().length === 0 || taskTitle.length > 500) {
        return res.status(400).json({ error: "taskTitle must be a non-empty string of at most 500 characters." });
      }
      if (taskDescription !== undefined && (typeof taskDescription !== "string" || taskDescription.length > 4000)) {
        return res.status(400).json({ error: "taskDescription must be a string of at most 4000 characters." });
      }

      const prompt = `You are Atlas, the productivity intelligence inside the ATLAS constellation engine.
Break down the following task into 3-5 manageable, highly actionable subtasks.
Title: "${taskTitle}"
Description: "${typeof taskDescription === "string" ? taskDescription : "None"}"
Project: "${typeof project === "string" ? project : "General"}"

Assign priorities (P1: High, P2: Medium, P3: Low, P4: Optional) and estimated pomodoro focus blocks (25 min each) for each subtask.

Respond with ONLY a raw JSON object (no markdown, no code fences, no commentary) matching exactly:
{"subtasks":[{"title":"...","priority":"P1|P2|P3|P4","estimatedPomodoros":2,"reasoning":"brief execution tip"}]}`;

      const text = await runEngineQuery(ctx.uid, getEffectiveModelConfig(ctx.uid), prompt);
      res.json(extractJson(text));
    } catch (err: any) {
      console.error("[ENGINE] breakdown-task error:", err?.message || err);
      res.status(500).json({ error: err.message || "Failed to break down task." });
    }
  });

  // Note summarizer: summary, key takeaways, extracted tasks, mood.
  app.post("/api/engine/summarize-note", requireAuth, aiExecutionLimiter, requireBody, async (req, res) => {
    try {
      const ctx = req.atlasContext!;
      const { title, content } = req.body;
      if (typeof content !== "string" || content.trim().length === 0 || content.length > 20000) {
        return res.status(400).json({ error: "content must be a non-empty string of at most 20000 characters." });
      }

      const prompt = `You are Atlas, the productivity intelligence inside the ATLAS constellation engine.
Analyze this workspace note/journal entry titled "${typeof title === "string" ? title : "Untitled Note"}":
"""
${content}
"""

Extract key summary points, identify actionable to-dos, and detect mood/energy level.

Respond with ONLY a raw JSON object (no markdown, no code fences, no commentary) matching exactly:
{"summary":"...","keyTakeaways":["..."],"extractedTasks":[{"title":"...","priority":"P1|P2|P3|P4"}],"detectedMood":"Focused|Stressed|Inspired|Overwhelmed|Calm"}`;

      const text = await runEngineQuery(ctx.uid, getEffectiveModelConfig(ctx.uid), prompt);
      res.json(extractJson(text));
    } catch (err: any) {
      console.error("[ENGINE] summarize-note error:", err?.message || err);
      res.status(500).json({ error: err.message || "Failed to summarize note." });
    }
  });
}
