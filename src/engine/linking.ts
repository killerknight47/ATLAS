import { loadLocal } from './store';
import { Project, Task, Goal, CalendarReminder } from './types';
import { INITIAL_PROJECTS, INITIAL_TASKS, INITIAL_GOALS, INITIAL_REMINDERS } from './data/initialData';

/**
 * Bridge between the Atlas Engine (productivity suite) and ACE chats.
 *
 * An Engine project can be linked to a host (ACE) chat project via
 * `Project.aceProjectId`. When a chat belongs to a linked ACE project, the
 * linked Engine project's live data (tasks, goals, reminders) is injected
 * into the request context so the constellation engine can plan, analyze,
 * and answer against the user's actual task state.
 *
 * Reads the same localStorage cache the Engine writes (`atlas_engine_*`),
 * so it works signed-out and stays current within the browser session.
 */

const MAX_CONTEXT_CHARS = 3500;
const MAX_TASKS = 30;

export function findLinkedEngineProject(aceProjectId: string | null | undefined): Project | null {
  if (!aceProjectId) return null;
  const projects = loadLocal<Project[]>('projects', INITIAL_PROJECTS);
  return projects.find((p) => p.aceProjectId === aceProjectId) ?? null;
}

function taskLine(t: Task): string {
  const status = t.status ?? (t.completed ? 'done' : 'todo');
  const parts = [`[${status}]`, t.priority, t.title];
  if (t.dueDate) parts.push(`due ${t.dueDate}`);
  if (t.subtasks.length > 0) {
    parts.push(`subtasks ${t.subtasks.filter((s) => s.completed).length}/${t.subtasks.length}`);
  }
  if (t.estimatedSessions) parts.push(`~${t.estimatedSessions} focus sessions`);
  return `- ${parts.join(' · ')}`;
}

/**
 * Compact markdown digest of the Engine project linked to an ACE project.
 * Returns '' when there is no link or no data worth sending.
 */
export function buildEngineContextBlock(aceProjectId: string | null | undefined): string {
  const project = findLinkedEngineProject(aceProjectId);
  if (!project) return '';

  const tasks = loadLocal<Task[]>('tasks', INITIAL_TASKS).filter((t) => t.projectId === project.id);
  const goals = loadLocal<Goal[]>('goals', INITIAL_GOALS);
  const reminders = loadLocal<CalendarReminder[]>('reminders', INITIAL_REMINDERS).filter(
    (r) => r.projectId === project.id && !r.completed
  );

  if (tasks.length === 0 && goals.length === 0 && reminders.length === 0) return '';

  const lines: string[] = [
    `[ATLAS ENGINE — linked project "${project.name}" (${project.code}) live data. Use this for planning, analysis, and status questions about the user's work.]`,
  ];
  if (project.description) lines.push(`Project description: ${project.description}`);
  if (project.deadline) lines.push(`Project deadline: ${project.deadline}`);

  const open = tasks.filter((t) => !t.completed);
  const done = tasks.filter((t) => t.completed);
  lines.push(`Tasks: ${open.length} open, ${done.length} completed.`);
  for (const t of open.slice(0, MAX_TASKS)) lines.push(taskLine(t));
  if (open.length > MAX_TASKS) lines.push(`- …and ${open.length - MAX_TASKS} more open tasks`);

  for (const g of goals.filter((g) => !g.completed).slice(0, 10)) {
    lines.push(`- [goal] ${g.title} · ${g.currentValue}/${g.targetValue} ${g.targetType}`);
  }
  for (const r of reminders.slice(0, 10)) {
    lines.push(`- [reminder] ${r.title} · ${r.date}${r.time ? ' ' + r.time : ''}`);
  }

  let block = lines.join('\n');
  if (block.length > MAX_CONTEXT_CHARS) block = block.slice(0, MAX_CONTEXT_CHARS) + '\n- …(truncated)';
  return block;
}

/** Why a digest was attached to a given request. */
export type EngineContextReason = 'manual' | 'explicit' | 'intent';

/**
 * Explicit user triggers at the start of a message: `@engine`, `@tasks`,
 * `@todo`, `@goals`, `/engine`, `/tasks` (optionally followed by : - or
 * whitespace). The trigger is stripped from the text sent to the engine.
 */
const EXPLICIT_TRIGGER = /^\s*(?:@(?:engine|tasks?|todo|goals?)|\/(?:engine|tasks?))\b[:\s-]*/i;

/**
 * Intent signals: the request plausibly needs live task/goal state to plan
 * or answer — e.g. "plan my day", "what should I work on", "status of my
 * tasks", "prioritize my backlog". Mirrors the DML goal-verb philosophy:
 * deterministic, cheap, no LLM call.
 */
const INTENT_PATTERN =
  /\b(my|the|this)\s+(tasks?|to-?dos?|goals?|schedule|reminders?|deadlines?|backlog|workload|progress|agenda|subtasks?)\b/i;

const INTENT_PLANNING =
  /\b(plan|prioriti[sz]e|organize|schedule|reschedule|review|summari[sz]e|audit|status|standup|catch\s*up|report|break\s*down|focus)\b[\s\S]{0,60}?\b(tasks?|goals?|projects?|schedule|deadlines?|progress|workload|day|week|today|tomorrow|sprint|backlog)\b/i;

const INTENT_DIRECT =
  /\b(what should i (work|focus) on|how am i (doing|tracking)|what'?s (due|on my plate|overdue|next)|anything (due|overdue)|show me my)\b/i;

/**
 * Strip a leading explicit engine trigger from the query.
 * Returns the cleaned query and whether a trigger was present.
 */
export function stripEngineTrigger(query: string): { query: string; explicit: boolean } {
  const m = query.match(EXPLICIT_TRIGGER);
  if (!m) return { query, explicit: false };
  const stripped = query.slice(m[0].length).trim();
  return { query: stripped || query.trim(), explicit: true };
}

/**
 * Decide whether the linked Engine project's live data should be injected
 * for this request, and build the digest when so. Injection happens only
 * when:
 *  - `force` (composer "Engine data" chip pinned on), or
 *  - the message carried an explicit trigger (`@engine`, `/tasks`, …), or
 *  - the message reads as task/plan/status intent (a plan likely needs it).
 * Returns `{ block: '', reason: null }` when no injection should happen.
 */
export function resolveEngineContext(
  aceProjectId: string | null | undefined,
  query: string,
  opts?: { force?: boolean }
): { block: string; reason: EngineContextReason | null } {
  if (!aceProjectId) return { block: '', reason: null };
  if (opts?.force) {
    const block = buildEngineContextBlock(aceProjectId);
    return block ? { block, reason: 'manual' } : { block: '', reason: null };
  }
  const { explicit } = stripEngineTrigger(query);
  const intent =
    INTENT_PATTERN.test(query) || INTENT_PLANNING.test(query) || INTENT_DIRECT.test(query);
  if (!explicit && !intent) return { block: '', reason: null };
  const block = buildEngineContextBlock(aceProjectId);
  if (!block) return { block: '', reason: null };
  return { block, reason: explicit ? 'explicit' : 'intent' };
}
