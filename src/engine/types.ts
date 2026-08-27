export type Priority = 'P1' | 'P2' | 'P3' | 'P4';

export type SectorTag =
  | 'Sector Alpha (Work)'
  | 'Sector Bravo (Personal)'
  | 'Sector Charlie (Health)'
  | 'Sector Delta (Intel)'
  | 'Sector Echo (Cyber)';

export type TaskStatus = 'todo' | 'ongoing' | 'done';

export interface SubTask {
  id: string;
  title: string;
  completed: boolean;
}

export interface Project {
  id: string;
  name: string;
  code: string;
  description?: string;
  color: string;
  createdAt: string;
  deadline?: string;
  status: 'active' | 'completed' | 'archived';
  /** Link to a host ACE chat project — enables task-data context injection in that project's chats. */
  aceProjectId?: string | null;
}

export interface CalendarReminder {
  id: string;
  title: string;
  date: string; // YYYY-MM-DD
  time?: string; // HH:MM
  projectId?: string;
  completed: boolean;
  notes?: string;
}

export interface Task {
  id: string;
  title: string;
  description?: string;
  priority: Priority;
  sector: SectorTag;
  status: TaskStatus;
  completed?: boolean;
  dueDate?: string; // YYYY-MM-DD
  completedAt?: string;
  createdAt: string;
  estimatedSessions: number;
  completedSessions: number;
  subtasks: SubTask[];
  recurring?: 'none' | 'daily' | 'weekly';
  linkedNoteId?: string;
  projectId?: string;
  nodePosition?: { x: number; y: number };
  prerequisiteIds?: string[];
}

export type GoalType = 'daily' | 'weekly' | 'operation';
export type GoalTargetType = 'points' | 'tasks' | 'focus_minutes';

export interface Goal {
  id: string;
  title: string;
  description?: string;
  type: GoalType;
  targetType: GoalTargetType;
  targetValue: number;
  currentValue: number;
  xpReward: number;
  completed: boolean;
  completedAt?: string;
  deadline?: string;
  sector?: SectorTag;
}

export type OperationUnit =
  | 'Delta Recon'
  | 'Iron Sentinel'
  | 'Apex Strike'
  | 'Stealth Protocol'
  | 'Vanguard Assault'
  | 'Cyber Recon';

export interface FocusSession {
  id: string;
  timestamp: string; // ISO string
  durationMinutes: number;
  unit: OperationUnit;
  status: 'completed' | 'abandoned';
  taskTitle?: string;
  taskId?: string;
  xpEarned: number;
}

export interface Note {
  id: string;
  title: string;
  content: string;
  tags: string[];
  createdAt: string;
  updatedAt: string;
  isJournal?: boolean;
  linkedTaskId?: string;
  aiSummary?: {
    summary: string;
    keyTakeaways: string[];
    detectedMood: string;
  };
}

export interface UserStats {
  streakDays: number;
  lastActiveDate: string; // YYYY-MM-DD
  totalFocusMinutes: number;
  completedTasksCount: number;
  operationsCompletedCount: number;
}

export interface AiActionStep {
  timeBlock: string;
  recommendation: string;
  rationale: string;
}

export interface AiCoachReport {
  disciplineScore: number;
  headline: string;
  summary: string;
  strengths: string[];
  bottlenecks: string[];
  actionPlan: AiActionStep[];
  coachingAdvice: string;
  suggestedGoal: string;
  generatedAt: string;
}

export type NavigationTab =
  | 'tasks'
  | 'nodes'
  | 'projects'
  | 'calendar'
  | 'goals'
  | 'notes'
  | 'forest'
  | 'dashboard'
  | 'ai-coach'
  | 'achievements';
