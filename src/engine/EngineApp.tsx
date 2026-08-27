import React, { useState, useEffect } from 'react';
import { User } from 'firebase/auth';
import {
  ListTodo,
  Network,
  FolderKanban,
  CalendarDays,
  Target,
  NotebookPen,
  TreePine,
  BarChart3,
} from 'lucide-react';
import {
  Task,
  TaskStatus,
  Priority,
  Note,
  FocusSession,
  UserStats,
  Goal,
  Project,
  CalendarReminder,
  NavigationTab,
} from './types';
import {
  INITIAL_TASKS,
  INITIAL_NOTES,
  INITIAL_FOCUS_SESSIONS,
  INITIAL_STATS,
  INITIAL_GOALS,
  INITIAL_PROJECTS,
  INITIAL_REMINDERS,
} from './data/initialData';
import { loadLocal, saveLocal, saveCloud, subscribeCloud } from './store';
import { TaskManager } from './components/TodoistTasks/TaskManager';
import { NoteWorkspace } from './components/NotionNotes/NoteWorkspace';
import { FocusForest } from './components/ForestTimer/FocusForest';
import { Dashboard } from './components/Analytics/Dashboard';
import { GoalManager } from './components/Goals/GoalManager';
import { ProjectManager } from './components/Projects/ProjectManager';
import { CalendarView } from './components/Calendar/CalendarView';
import { NodeFlowView } from './components/Nodes/NodeFlowView';

type EngineTab = Exclude<NavigationTab, 'ai-coach'>;

const ENGINE_TABS: { id: EngineTab; label: string; icon: React.ElementType }[] = [
  { id: 'tasks', label: 'Tasks', icon: ListTodo },
  { id: 'nodes', label: 'Nodes', icon: Network },
  { id: 'projects', label: 'Projects', icon: FolderKanban },
  { id: 'calendar', label: 'Calendar', icon: CalendarDays },
  { id: 'goals', label: 'Goals', icon: Target },
  { id: 'notes', label: 'Notes', icon: NotebookPen },
  { id: 'forest', label: 'Focus Forest', icon: TreePine },
  { id: 'dashboard', label: 'Dashboard', icon: BarChart3 },
];

/**
 * The Atlas Engine productivity suite, stitched into the constellation host
 * app. Auth and chrome come from the host; the engine owns its domain state
 * (tasks, notes, focus sessions, goals, stats, badges) and syncs it via the
 * host's FirebaseDataService under `engine_`-prefixed keys. All embedded AI
 * calls route to the constellation engine (`/api/engine/*`) — there is no
 * separate assistant.
 */
export function EngineApp({
  currentUser,
  aceProjects = [],
}: {
  currentUser: User | null;
  aceProjects?: { id: string; name: string }[];
}) {
  const [tasks, setTasks] = useState<Task[]>(() => loadLocal('tasks', INITIAL_TASKS));
  const [projects, setProjects] = useState<Project[]>(() => loadLocal('projects', INITIAL_PROJECTS));
  const [reminders, setReminders] = useState<CalendarReminder[]>(() => loadLocal('reminders', INITIAL_REMINDERS));
  const [notes, setNotes] = useState<Note[]>(() => loadLocal('notes', INITIAL_NOTES));
  const [sessions, setSessions] = useState<FocusSession[]>(() => loadLocal('sessions', INITIAL_FOCUS_SESSIONS));
  const [goals, setGoals] = useState<Goal[]>(() => loadLocal('goals', INITIAL_GOALS));
  const [stats, setStats] = useState<UserStats>(() => loadLocal('stats', INITIAL_STATS));
  const [activeTab, setActiveTab] = useState<EngineTab>('tasks');
  const [selectedTaskForTimer, setSelectedTaskForTimer] = useState<Task | null>(null);

  const uid = currentUser?.uid ?? null;

  // Firestore realtime sync (signed-in users); host owns auth state.
  useEffect(() => {
    if (!uid) return;
    const unsubs = [
      subscribeCloud<Task[]>(uid, 'tasks', setTasks),
      subscribeCloud<Note[]>(uid, 'notes', setNotes),
      subscribeCloud<UserStats>(uid, 'stats', setStats),
      subscribeCloud<Goal[]>(uid, 'goals', setGoals),
      subscribeCloud<Project[]>(uid, 'projects', setProjects),
    ];
    return () => unsubs.forEach((u) => u());
  }, [uid]);

  useEffect(() => { saveLocal('tasks', tasks); saveCloud(uid, 'tasks', tasks); }, [tasks, uid]);
  useEffect(() => { saveLocal('projects', projects); saveCloud(uid, 'projects', projects); }, [projects, uid]);
  useEffect(() => { saveLocal('reminders', reminders); saveCloud(uid, 'reminders', reminders); }, [reminders, uid]);
  useEffect(() => { saveLocal('notes', notes); saveCloud(uid, 'notes', notes); }, [notes, uid]);
  useEffect(() => { saveLocal('sessions', sessions); saveCloud(uid, 'sessions', sessions); }, [sessions, uid]);
  useEffect(() => { saveLocal('goals', goals); saveCloud(uid, 'goals', goals); }, [goals, uid]);
  useEffect(() => { saveLocal('stats', stats); saveCloud(uid, 'stats', stats); }, [stats, uid]);

  // Focus/task bookkeeping — stats counters + goal auto-progress.
  const trackProgress = (
    type: 'task' | 'forest' | 'note' | 'goal',
    focusMinutes = 0
  ) => {
    setStats((prev) => ({
      ...prev,
      totalFocusMinutes: prev.totalFocusMinutes + focusMinutes,
      completedTasksCount: prev.completedTasksCount + (type === 'task' ? 1 : 0),
      operationsCompletedCount: prev.operationsCompletedCount + (type === 'forest' ? 1 : 0),
    }));
  };

  // Goal Handlers
  const handleAddGoal = (goalData: Omit<Goal, 'id' | 'currentValue' | 'completed'>) => {
    const newGoal: Goal = {
      ...goalData,
      id: `goal-${Date.now()}`,
      currentValue: 0,
      completed: false,
    };
    setGoals((prev) => [newGoal, ...prev]);
  };

  const handleToggleGoal = (goalId: string) => {
    setGoals((prev) =>
      prev.map((g) => {
        if (g.id === goalId) {
          const newCompleted = !g.completed;
          if (newCompleted) {
            trackProgress('goal');
          }
          return {
            ...g,
            completed: newCompleted,
            currentValue: newCompleted ? g.targetValue : g.currentValue,
            completedAt: newCompleted ? new Date().toISOString() : undefined,
          };
        }
        return g;
      })
    );
  };

  const handleDeleteGoal = (goalId: string) => {
    setGoals((prev) => prev.filter((g) => g.id !== goalId));
  };

  const handleUpdateGoalProgress = (goalId: string, delta: number) => {
    setGoals((prev) =>
      prev.map((g) => {
        if (g.id === goalId) {
          const newVal = Math.min(g.targetValue, g.currentValue + delta);
          const autoCompleted = newVal >= g.targetValue && !g.completed;
          if (autoCompleted) {
            trackProgress('goal');
          }
          return {
            ...g,
            currentValue: newVal,
            completed: g.completed || autoCompleted,
            completedAt: autoCompleted ? new Date().toISOString() : g.completedAt,
          };
        }
        return g;
      })
    );
  };

  // Task Handlers
  const handleAddTask = (taskData: Omit<Task, 'id' | 'createdAt' | 'completedSessions'>) => {
    const newTask: Task = {
      ...taskData,
      id: `task-${Date.now()}`,
      createdAt: new Date().toISOString(),
      completedSessions: 0,
    };
    setTasks((prev) => [newTask, ...prev]);
  };

  const handleUpdateTask = (updatedTask: Task) => {
    setTasks((prev) =>
      prev.map((t) => (t.id === updatedTask.id ? updatedTask : t))
    );
  };

  const handleUpdateTaskStatus = (taskId: string, targetStatus: TaskStatus) => {
    setTasks((prev) =>
      prev.map((t) => {
        if (t.id === taskId) {
          const isNowDone = targetStatus === 'done';
          const wasDone = t.status === 'done' || t.completed;

          if (isNowDone && !wasDone) {
            trackProgress('task');

            // Also increment goals for task completion
            setGoals((prevGoals) =>
              prevGoals.map((g) => {
                if (g.targetType === 'tasks' && !g.completed) {
                  const newVal = g.currentValue + 1;
                  const autoDone = newVal >= g.targetValue;
                  if (autoDone) trackProgress('goal');
                  return { ...g, currentValue: newVal, completed: autoDone };
                }
                return g;
              })
            );
          }

          return {
            ...t,
            status: targetStatus,
            completed: isNowDone,
            completedAt: isNowDone ? new Date().toISOString() : undefined,
          };
        }
        return t;
      })
    );
  };

  const handleToggleTask = (taskId: string) => {
    const task = tasks.find((t) => t.id === taskId);
    if (!task) return;
    const targetStatus: TaskStatus = task.completed ? 'todo' : 'done';
    handleUpdateTaskStatus(taskId, targetStatus);
  };

  const handleDeleteTask = (taskId: string) => {
    setTasks((prev) => prev.filter((t) => t.id !== taskId));
  };

  const handleToggleSubtask = (taskId: string, subtaskId: string) => {
    setTasks((prev) =>
      prev.map((t) => {
        if (t.id === taskId) {
          const updatedSub = t.subtasks.map((st) =>
            st.id === subtaskId ? { ...st, completed: !st.completed } : st
          );
          return { ...t, subtasks: updatedSub };
        }
        return t;
      })
    );
  };

  const handleAddSubtask = (taskId: string, title: string) => {
    setTasks((prev) =>
      prev.map((t) => {
        if (t.id === taskId) {
          const newSub = {
            id: `sub-${Date.now()}`,
            title,
            completed: false,
          };
          return { ...t, subtasks: [...t.subtasks, newSub] };
        }
        return t;
      })
    );
  };

  const handleStartFocusOnTask = (task: Task) => {
    setSelectedTaskForTimer(task);
    setActiveTab('forest');
  };

  const handleLinkAceProject = (projectId: string, aceProjectId: string | null) => {
    // Enforce a 1:1 link: clear the ACE project from any other engine project.
    setProjects((prev) =>
      prev.map((p) => {
        if (p.id === projectId) return { ...p, aceProjectId };
        if (aceProjectId && p.aceProjectId === aceProjectId) return { ...p, aceProjectId: null };
        return p;
      })
    );
  };

  // Note Handlers
  const handleSaveNote = (
    noteData: Omit<Note, 'id' | 'createdAt' | 'updatedAt'> & { id?: string }
  ) => {
    const nowIso = new Date().toISOString();
    if (noteData.id) {
      setNotes((prev) =>
        prev.map((n) =>
          n.id === noteData.id
            ? { ...n, ...noteData, updatedAt: nowIso }
            : n
        )
      );
    } else {
      const newNote: Note = {
        ...noteData,
        id: `note-${Date.now()}`,
        createdAt: nowIso,
        updatedAt: nowIso,
      };
      setNotes((prev) => [newNote, ...prev]);
      trackProgress('note');
    }
  };

  const handleDeleteNote = (noteId: string) => {
    setNotes((prev) => prev.filter((n) => n.id !== noteId));
  };

  // Focus Session Handlers
  const handleCompleteSession = (sessionData: Omit<FocusSession, 'id'>) => {
    const newSession: FocusSession = {
      ...sessionData,
      id: `fs-${Date.now()}`,
    };

    setSessions((prev) => [newSession, ...prev]);

    if (sessionData.status === 'completed') {
      trackProgress('forest', sessionData.durationMinutes);

      // Update focus minutes goals
      setGoals((prevGoals) =>
        prevGoals.map((g) => {
          if (g.targetType === 'focus_minutes' && !g.completed) {
            const newVal = g.currentValue + sessionData.durationMinutes;
            const autoDone = newVal >= g.targetValue;
            if (autoDone) trackProgress('goal');
            return { ...g, currentValue: newVal, completed: autoDone };
          }
          return g;
        })
      );
    }
  };

  // Project Handlers
  const handleAddProject = (projectData: Omit<Project, 'id' | 'createdAt' | 'status'>) => {
    const newPrj: Project = {
      ...projectData,
      id: `prj-${Date.now()}`,
      createdAt: new Date().toISOString(),
      status: 'active',
    };
    setProjects((prev) => [newPrj, ...prev]);
  };

  const handleDeleteProject = (id: string) => {
    setProjects((prev) => prev.filter((p) => p.id !== id));
  };

  // Reminder Handlers
  const handleAddReminder = (reminderData: Omit<CalendarReminder, 'id' | 'completed'>) => {
    const newRem: CalendarReminder = {
      ...reminderData,
      id: `rem-${Date.now()}`,
      completed: false,
    };
    setReminders((prev) => [newRem, ...prev]);
  };

  const handleToggleReminder = (id: string) => {
    setReminders((prev) =>
      prev.map((r) => (r.id === id ? { ...r, completed: !r.completed } : r))
    );
  };

  const handleDeleteReminder = (id: string) => {
    setReminders((prev) => prev.filter((r) => r.id !== id));
  };

  const pendingTasks = tasks.filter((t) => !t.completed);
  const activeGoals = goals.filter((g) => !g.completed);
  const activeProjects = projects.filter((p) => p.status === 'active');

  const tabCounts: Partial<Record<EngineTab, number>> = {
    tasks: pendingTasks.length,
    goals: activeGoals.length,
    projects: activeProjects.length,
  };

  return (
    <div className="flex-1 flex flex-col h-full min-h-0 overflow-hidden">
      {/* Engine tab bar — host chrome stays in charge; this is view-local nav */}
      <div className="flex items-center gap-1 px-3 py-2 border-b border-[var(--atlas-border)] overflow-x-auto shrink-0">
        {ENGINE_TABS.map(({ id, label, icon: Icon }) => {
          const isActive = activeTab === id;
          const count = tabCounts[id];
          return (
            <button
              key={id}
              onClick={() => setActiveTab(id)}
              className={`flex items-center space-x-1.5 px-2.5 py-1.5 rounded-[var(--radius-control)] text-[11px] font-mono whitespace-nowrap transition-colors cursor-pointer ${
                isActive
                  ? 'bg-[var(--atlas-surface-2)] text-[var(--atlas-text-primary)]'
                  : 'text-[var(--atlas-text-muted)] hover:text-[var(--atlas-text-secondary)] hover:bg-[var(--atlas-hover)]'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              <span>{label}</span>
              {typeof count === 'number' && count > 0 && (
                <span className="text-[9px] px-1 rounded bg-[var(--atlas-surface-1)] text-[var(--atlas-text-secondary)]">
                  {count}
                </span>
              )}
            </button>
          );
        })}
      </div>

      <main className="flex-1 overflow-y-auto p-4 lg:p-6">
        {activeTab === 'tasks' && (
          <TaskManager
            tasks={tasks}
            projects={projects}
            onAddTask={handleAddTask}
            onUpdateTask={handleUpdateTask}
            onToggleTask={handleToggleTask}
            onUpdateTaskStatus={handleUpdateTaskStatus}
            onDeleteTask={handleDeleteTask}
            onToggleSubtask={handleToggleSubtask}
            onAddSubtask={handleAddSubtask}
            onStartFocusOnTask={handleStartFocusOnTask}
          />
        )}

        {activeTab === 'nodes' && (
          <NodeFlowView
            tasks={tasks}
            projects={projects}
            onUpdateTask={handleUpdateTask}
            onAddTask={handleAddTask}
            onDeleteTask={handleDeleteTask}
            onStartFocusOnTask={handleStartFocusOnTask}
          />
        )}

        {activeTab === 'projects' && (
          <ProjectManager
            projects={projects}
            tasks={tasks}
            sessions={sessions}
            onAddProject={handleAddProject}
            onDeleteProject={handleDeleteProject}
            aceProjects={aceProjects}
            onLinkAceProject={handleLinkAceProject}
          />
        )}

        {activeTab === 'calendar' && (
          <CalendarView
            tasks={tasks}
            sessions={sessions}
            reminders={reminders}
            projects={projects}
            onAddReminder={handleAddReminder}
            onToggleReminder={handleToggleReminder}
            onDeleteReminder={handleDeleteReminder}
          />
        )}

        {activeTab === 'goals' && (
          <GoalManager
            goals={goals}
            onAddGoal={handleAddGoal}
            onToggleGoal={handleToggleGoal}
            onDeleteGoal={handleDeleteGoal}
            onUpdateGoalProgress={handleUpdateGoalProgress}
          />
        )}

        {activeTab === 'notes' && (
          <NoteWorkspace
            notes={notes}
            onSaveNote={handleSaveNote}
            onDeleteNote={handleDeleteNote}
          />
        )}

        {activeTab === 'forest' && (
          <FocusForest
            sessions={sessions}
            tasks={tasks}
            onCompleteSession={handleCompleteSession}
            selectedTaskForTimer={selectedTaskForTimer}
            onClearSelectedTaskForTimer={() => setSelectedTaskForTimer(null)}
            onTimerTick={() => {}}
          />
        )}

        {activeTab === 'dashboard' && (
          <Dashboard tasks={tasks} sessions={sessions} stats={stats} />
        )}

      </main>
    </div>
  );
}
