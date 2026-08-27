import {
  Task,
  Note,
  FocusSession,
  UserStats,
  Goal,
  Project,
  CalendarReminder,
} from '../types';

const now = Date.now();
const dayMs = 86400000;
const todayStr = new Date().toISOString().split('T')[0];

export const INITIAL_PROJECTS: Project[] = [
  {
    id: 'prj-1',
    name: 'Apollo System Upgrade',
    code: 'PRJ-APOLLO',
    description: 'Core infrastructure overhaul and AI model pipeline integration.',
    color: '#10b981', // Phosphor Emerald Green
    createdAt: new Date(now - dayMs * 10).toISOString(),
    deadline: new Date(now + dayMs * 14).toISOString().split('T')[0],
    status: 'active',
  },
  {
    id: 'prj-2',
    name: 'Cyber Operations & Security Audit',
    code: 'PRJ-CYBER',
    description: 'Threat vulnerability assessments and security protocol hardening.',
    color: '#06b6d4', // Phosphor Cyan
    createdAt: new Date(now - dayMs * 7).toISOString(),
    deadline: new Date(now + dayMs * 7).toISOString().split('T')[0],
    status: 'active',
  },
  {
    id: 'prj-3',
    name: 'Tactical Health & Fitness Routine',
    code: 'PRJ-FIT',
    description: 'Physical conditioning drills and daily metabolic discipline.',
    color: '#f59e0b', // Phosphor Amber
    createdAt: new Date(now - dayMs * 15).toISOString(),
    status: 'active',
  },
];

export const INITIAL_REMINDERS: CalendarReminder[] = [
  {
    id: 'rem-1',
    title: 'Quarterly OKR Strategy Sync',
    date: todayStr,
    time: '14:00',
    projectId: 'prj-1',
    completed: false,
    notes: 'Review Q3 targets with engineering leadership.',
  },
  {
    id: 'rem-2',
    title: 'Security Vulnerability Patch Deploy',
    date: new Date(now + dayMs).toISOString().split('T')[0],
    time: '10:00',
    projectId: 'prj-2',
    completed: false,
    notes: 'Deploy security fixes to production nodes.',
  },
  {
    id: 'rem-3',
    title: 'Weekly Fitness Drill Audit',
    date: new Date(now + dayMs * 3).toISOString().split('T')[0],
    time: '07:00',
    projectId: 'prj-3',
    completed: false,
  },
];

export const INITIAL_GOALS: Goal[] = [
  {
    id: 'goal-1',
    title: 'Daily Recon: Maintain 100 Focus Mins',
    description: 'Execute tactical deep work sessions across active sector operations.',
    type: 'daily',
    targetType: 'focus_minutes',
    targetValue: 100,
    currentValue: 75,
    xpReward: 200,
    completed: false,
    deadline: todayStr,
    sector: 'Sector Alpha (Work)',
  },
  {
    id: 'goal-2',
    title: 'Weekly Operation: Neutralize 10 Sector Tasks',
    description: 'Clear critical P1 & P2 sector objectives to advance combat readiness.',
    type: 'weekly',
    targetType: 'tasks',
    targetValue: 10,
    currentValue: 6,
    xpReward: 500,
    completed: false,
    sector: 'Sector Alpha (Work)',
  },
  {
    id: 'goal-3',
    title: 'Operation Vanguard: Accumulate 1,500 Combat XP',
    description: 'Engage in high-intensity tactical sprints to reach Lieutenant rank.',
    type: 'operation',
    targetType: 'points',
    targetValue: 1500,
    currentValue: 1250,
    xpReward: 800,
    completed: false,
    sector: 'Sector Echo (Cyber)',
  },
];

export const INITIAL_TASKS: Task[] = [
  {
    id: 'task-1',
    title: 'Quarterly Sector Strategy & Threat Briefing',
    description: 'Break down key OKRs and construct execution roadmap for upcoming deployment.',
    priority: 'P1',
    sector: 'Sector Alpha (Work)',
    status: 'ongoing',
    dueDate: todayStr,
    createdAt: new Date(now - dayMs * 2).toISOString(),
    estimatedSessions: 4,
    completedSessions: 2,
    recurring: 'none',
    projectId: 'prj-1',
    subtasks: [
      { id: 'sub-1', title: 'Audit conversion metrics', completed: true },
      { id: 'sub-2', title: 'Outline growth levers in intel log', completed: true },
      { id: 'sub-3', title: 'Draft resource allocation sheet', completed: false },
    ],
  },
  {
    id: 'task-2',
    title: 'Tactical Conditioning & 0600 Drill Circuit',
    description: 'Maintain high physical discipline with zero phone access until completion.',
    priority: 'P2',
    sector: 'Sector Charlie (Health)',
    status: 'done',
    completedAt: new Date(now - 3600000 * 4).toISOString(),
    createdAt: new Date(now - dayMs).toISOString(),
    dueDate: todayStr,
    estimatedSessions: 1,
    completedSessions: 1,
    recurring: 'daily',
    projectId: 'prj-3',
    subtasks: [],
  },
  {
    id: 'task-3',
    title: 'Extract Intelligence from Chapter 4 of Deep Work',
    description: 'Annotate key takeaways regarding batching low-cognitive administrative friction.',
    priority: 'P3',
    sector: 'Sector Delta (Intel)',
    status: 'todo',
    dueDate: new Date(now + dayMs).toISOString().split('T')[0],
    createdAt: new Date(now - dayMs * 3).toISOString(),
    estimatedSessions: 2,
    completedSessions: 0,
    recurring: 'weekly',
    projectId: 'prj-1',
    subtasks: [],
  },
  {
    id: 'task-4',
    title: 'Refactor ATLAS AI Prompt Pipeline',
    description: 'Optimize response schema parsing & reduce latency for real-time tactical advice.',
    priority: 'P1',
    sector: 'Sector Echo (Cyber)',
    status: 'done',
    completedAt: new Date(now - 3600000 * 2).toISOString(),
    createdAt: new Date(now - dayMs * 4).toISOString(),
    dueDate: todayStr,
    estimatedSessions: 3,
    completedSessions: 3,
    recurring: 'none',
    projectId: 'prj-2',
    subtasks: [
      { id: 'sub-4-1', title: 'Set up strict JSON Schema via Gemini config', completed: true },
      { id: 'sub-4-2', title: 'Add fallback parsing handling', completed: true },
    ],
  },
  {
    id: 'task-5',
    title: 'Weekly Sector Budget & Logistics Balancing',
    description: 'Log recurring operational expenses and verify emergency reserve balance.',
    priority: 'P4',
    sector: 'Sector Bravo (Personal)',
    status: 'todo',
    dueDate: new Date(now + dayMs * 3).toISOString().split('T')[0],
    createdAt: new Date(now - dayMs * 5).toISOString(),
    estimatedSessions: 1,
    completedSessions: 0,
    subtasks: [],
  },
];

export const INITIAL_NOTES: Note[] = [
  {
    id: 'note-1',
    title: '⚡ Daily SITREP & Tactical Log',
    content: `# DAILY SITUATION REPORT (SITREP)

## 0800 Morning Directives
- Execute **Sector Alpha Strategy** prior to opening low-priority comms.
- Protect 2 consecutive 50-minute operation blocks from 0930 to 1130 hours.

## Key Victories Today
- Completed 0600 physical conditioning drill with 100% compliance.
- Refactored ATLAS AI response pipeline with zero system regressions.

## Friction & Distraction Audit
- Encountered minor comms impulse at 1015 hours. Suppressed via deep breathing protocol.`,
    tags: ['SITREP', 'Tactical', 'Discipline'],
    createdAt: new Date(now - 3600000 * 6).toISOString(),
    updatedAt: new Date(now - 3600000 * 3).toISOString(),
    isJournal: true,
  },
  {
    id: 'note-2',
    title: '📌 Unyielding Command Rules',
    content: `# The 4 Iron Rules of Tactical Execution

1. **Timeboxing over Static Lists**: Every high-priority objective (P1/P2) MUST be assigned a dedicated Operation Focus block.
2. **Batch Low-Cognitive Noise**: Group email responses, slack comms, and administrative chores into a single 30-minute block at 1630 hours.
3. **Perimeter Control**: Comms device locked in silent mode outside the immediate command area during deep sessions.
4. **Daily Tactical AI Audit**: Review ATLAS AI command recommendations every evening to eliminate stealth energy drains.`,
    tags: ['Command', 'Doctrine', 'Tactics'],
    createdAt: new Date(now - dayMs * 2).toISOString(),
    updatedAt: new Date(now - dayMs * 2).toISOString(),
    isJournal: false,
  },
];

export const INITIAL_FOCUS_SESSIONS: FocusSession[] = [
  {
    id: 'fs-1',
    timestamp: new Date(now - 3600000 * 2).toISOString(),
    durationMinutes: 25,
    unit: 'Delta Recon',
    status: 'completed',
    taskTitle: 'Refactor ATLAS AI Prompt Pipeline',
    xpEarned: 125,
  },
  {
    id: 'fs-2',
    timestamp: new Date(now - 3600000 * 4).toISOString(),
    durationMinutes: 50,
    unit: 'Iron Sentinel',
    status: 'completed',
    taskTitle: 'Quarterly Sector Strategy',
    xpEarned: 250,
  },
  {
    id: 'fs-3',
    timestamp: new Date(now - dayMs).toISOString(),
    durationMinutes: 25,
    unit: 'Apex Strike',
    status: 'completed',
    taskTitle: 'Extract Intelligence from Chapter 4',
    xpEarned: 125,
  },
  {
    id: 'fs-4',
    timestamp: new Date(now - dayMs * 1.2).toISOString(),
    durationMinutes: 30,
    unit: 'Stealth Protocol',
    status: 'completed',
    taskTitle: 'Tactical Conditioning Circuit',
    xpEarned: 150,
  },
];

export const INITIAL_STATS: UserStats = {
  streakDays: 1,
  lastActiveDate: todayStr,
  totalFocusMinutes: 0,
  completedTasksCount: 0,
  operationsCompletedCount: 0,
};
