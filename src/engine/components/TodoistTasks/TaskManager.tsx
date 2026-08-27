import React, { useState } from 'react';
import { Task, Priority, SectorTag, TaskStatus, Project } from '../../types';
import { authenticatedFetch } from '../../../lib/firebase';
import {
  Plus,
  CheckCircle2,
  Circle,
  Flag,
  Calendar,
  Clock,
  Sparkles,
  ChevronDown,
  ChevronRight,
  Trash2,
  ListTodo,
  RotateCcw,
  Check,
  Zap,
  ArrowRight,
  Play,
  Layers,
  Filter,
  FolderKanban,
  GripVertical,
  Mail,
  AlertTriangle,
  Send,
  Edit3,
  X,
} from 'lucide-react';
import confetti from 'canvas-confetti';

interface TaskManagerProps {
  tasks: Task[];
  projects?: Project[];
  onAddTask: (task: Omit<Task, 'id' | 'createdAt' | 'completedSessions'>) => void;
  onUpdateTask?: (task: Task) => void;
  onToggleTask: (taskId: string) => void;
  onUpdateTaskStatus?: (taskId: string, newStatus: TaskStatus) => void;
  onDeleteTask: (taskId: string) => void;
  onToggleSubtask: (taskId: string, subtaskId: string) => void;
  onAddSubtask: (taskId: string, title: string) => void;
  onStartFocusOnTask: (task: Task) => void;
}

export const TaskManager: React.FC<TaskManagerProps> = ({
  tasks,
  projects = [],
  onAddTask,
  onUpdateTask,
  onToggleTask,
  onUpdateTaskStatus,
  onDeleteTask,
  onToggleSubtask,
  onAddSubtask,
  onStartFocusOnTask,
}) => {
  const [selectedSector, setSelectedSector] = useState<string>('all');
  const [selectedPriority, setSelectedPriority] = useState<string>('all');
  const [selectedProjectId, setSelectedProjectId] = useState<string>('all');
  const [timeFilter, setTimeFilter] = useState<'all' | 'today' | 'backlog' | 'future'>('all');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [viewMode, setViewMode] = useState<'board' | 'list'>('board');

  // Modals
  const [isAddModalOpen, setIsAddModalOpen] = useState<boolean>(false);
  const [editingTask, setEditingTask] = useState<Task | null>(null);
  const [isAiDecomposeOpen, setIsAiDecomposeOpen] = useState<boolean>(false);
  const [expandedTaskIds, setExpandedTaskIds] = useState<Record<string, boolean>>({});

  const handleOpenNewTaskModal = () => {
    if (selectedProjectId !== 'all') {
      setNewProjectId(selectedProjectId);
    }
    setIsAddModalOpen(true);
  };

  // Form State
  const [newTitle, setNewTitle] = useState('');
  const [newDesc, setNewDesc] = useState('');
  const [newPriority, setNewPriority] = useState<Priority>('P2');
  const [newSector, setNewSector] = useState<SectorTag>('Sector Alpha (Work)');
  const [newProjectId, setNewProjectId] = useState<string>('');
  const [newStatus, setNewStatus] = useState<TaskStatus>('todo');
  const [newDueDate, setNewDueDate] = useState<string>(new Date().toISOString().split('T')[0]);
  const [newEstSessions, setNewEstSessions] = useState<number>(2);

  // AI Decomposer
  const [aiGoalTitle, setAiGoalTitle] = useState('');
  const [aiGoalSector, setAiGoalSector] = useState<SectorTag>('Sector Alpha (Work)');
  const [isDecomposing, setIsDecomposing] = useState(false);
  const [decomposedResult, setDecomposedResult] = useState<any[] | null>(null);

  // Subtask inputs
  const [newSubtaskInputs, setNewSubtaskInputs] = useState<Record<string, string>>({});

  // Drag & Drop State
  const [draggedTaskId, setDraggedTaskId] = useState<string | null>(null);
  const [dragOverColumn, setDragOverColumn] = useState<TaskStatus | null>(null);

  const handleDropOnColumn = (targetStatus: TaskStatus) => {
    if (!draggedTaskId) return;
    const task = tasks.find((t) => t.id === draggedTaskId);
    if (task) {
      handleTaskStatusChange(task, targetStatus);
    }
    setDraggedTaskId(null);
    setDragOverColumn(null);
  };

  const todayStr = new Date().toISOString().split('T')[0];

  // Scheduled date tracking & Backlog counts
  const backlogTasksCount = tasks.filter(
    (t) => t.dueDate && t.dueDate < todayStr && !t.completed && t.status !== 'done'
  ).length;

  const todayTasksCount = tasks.filter((t) => t.dueDate === todayStr).length;
  const futureTasksCount = tasks.filter((t) => t.dueDate && t.dueDate > todayStr).length;

  const undoneTasksToday = tasks.filter(
    (t) => (t.dueDate <= todayStr) && (!t.completed && t.status !== 'done')
  );

  // Auto Mail Undone Tasks Dispatcher
  const handleAutoMailUndoneTasks = () => {
    if (undoneTasksToday.length === 0) {
      alert('All operational objectives for today and backlog are completed! No undone tasks to report.');
      return;
    }

    let recipient = localStorage.getItem('user_notification_email') || '';

    if (!recipient) {
      const prompted = window.prompt(
        'Enter your email address to receive undone tasks briefing:',
        ''
      );
      if (!prompted) return;
      recipient = prompted.trim();
      localStorage.setItem('user_notification_email', recipient);
    }

    const subject = `[ATLAS HQ] Daily Undone Tasks Briefing - ${todayStr}`;
    const body = `ATLAS.HQ UNDONE TASKS REPORT (${todayStr})
Overdue & Active Pending Objectives: ${undoneTasksToday.length}

--- UNDONE TASKS LIST ---
${undoneTasksToday
  .map(
    (t, idx) =>
      `${idx + 1}. [${t.priority}] ${t.title} (${t.sector}) - Due: ${t.dueDate || 'Today'}`
  )
  .join('\n')}

---
Sent automatically from ATLAS HQ Tactical Command Board`;

    const mailtoUrl = `mailto:${encodeURIComponent(recipient)}?subject=${encodeURIComponent(
      subject
    )}&body=${encodeURIComponent(body)}`;
    window.location.href = mailtoUrl;
  };

  // Filtering
  const filteredTasks = tasks.filter((task) => {
    if (searchQuery.trim() && !task.title.toLowerCase().includes(searchQuery.toLowerCase())) {
      return false;
    }
    if (selectedSector !== 'all' && task.sector !== selectedSector) {
      return false;
    }
    if (selectedPriority !== 'all' && task.priority !== selectedPriority) {
      return false;
    }
    if (selectedProjectId !== 'all' && task.projectId !== selectedProjectId) {
      return false;
    }

    // Time & Backlog Filters
    if (timeFilter === 'today') {
      if (task.dueDate !== todayStr) return false;
    } else if (timeFilter === 'backlog') {
      if (!(task.dueDate && task.dueDate < todayStr && !task.completed && task.status !== 'done')) return false;
    } else if (timeFilter === 'future') {
      if (!task.dueDate || task.dueDate <= todayStr) return false;
    }

    return true;
  });

  const todoTasks = filteredTasks.filter((t) => (t.status || (t.completed ? 'done' : 'todo')) === 'todo');
  const ongoingTasks = filteredTasks.filter((t) => (t.status || 'todo') === 'ongoing');
  const doneTasks = filteredTasks.filter((t) => (t.status || (t.completed ? 'done' : 'todo')) === 'done');

  const handleTaskStatusChange = (task: Task, targetStatus: TaskStatus) => {
    if (targetStatus === 'done' && task.status !== 'done') {
      // Enforce Prerequisite Lock Sync
      if (task.prerequisiteIds && task.prerequisiteIds.length > 0) {
        const uncompletedPres = task.prerequisiteIds
          .map((id) => tasks.find((t) => t.id === id))
          .filter((t): t is Task => Boolean(t && !t.completed && t.status !== 'done'));

        if (uncompletedPres.length > 0) {
          alert(
            `PREREQUISITE DEPENDENCY LOCK:\nObjective "${task.title}" cannot be completed!\n\nYou must first complete its prerequisite task(s):\n• ${uncompletedPres
              .map((p) => p.title)
              .join('\n• ')}`
          );
          return;
        }
      }

      confetti({
        particleCount: 50,
        spread: 60,
        origin: { y: 0.8 },
      });
    }

    if (onUpdateTaskStatus) {
      onUpdateTaskStatus(task.id, targetStatus);
    } else {
      // Fallback toggle
      if (targetStatus === 'done' && !task.completed) {
        onToggleTask(task.id);
      } else if (targetStatus !== 'done' && task.completed) {
        onToggleTask(task.id);
      }
    }
  };

  const handleCreateTask = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTitle.trim()) return;

    onAddTask({
      title: newTitle.trim(),
      description: newDesc.trim() || undefined,
      priority: newPriority,
      sector: newSector,
      status: newStatus,
      projectId: newProjectId || undefined,
      dueDate: newDueDate || undefined,
      completed: newStatus === 'done',
      estimatedSessions: newEstSessions,
      subtasks: [],
    });

    setNewTitle('');
    setNewDesc('');
    setNewProjectId('');
    setIsAddModalOpen(false);
  };

  const handleRunAiDecompose = async () => {
    if (!aiGoalTitle.trim()) return;
    setIsDecomposing(true);
    setDecomposedResult(null);

    try {
      const res = await authenticatedFetch('/api/engine/breakdown-task', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          taskTitle: aiGoalTitle,
          project: aiGoalSector,
        }),
      });

      const data = await res.json();
      if (data.subtasks) {
        setDecomposedResult(data.subtasks);
      }
    } catch (err) {
      console.error('AI Decompose Failed:', err);
    } finally {
      setIsDecomposing(false);
    }
  };

  const handleConfirmAiSubtasks = () => {
    if (!decomposedResult || !aiGoalTitle.trim()) return;

    onAddTask({
      title: aiGoalTitle.trim(),
      description: `AI Tactical Breakdown (${decomposedResult.length} sub-steps)`,
      priority: 'P1',
      sector: aiGoalSector,
      status: 'todo',
      dueDate: todayStr,
      completed: false,
      estimatedSessions: decomposedResult.length,
      subtasks: decomposedResult.map((st, i) => ({
        id: `sub-ai-${Date.now()}-${i}`,
        title: st.title || st,
        completed: false,
      })),
    });

    setAiGoalTitle('');
    setDecomposedResult(null);
    setIsAiDecomposeOpen(false);
  };

  const priorityBadge = (p: Priority) => {
    switch (p) {
      case 'P1':
        return 'bg-red-500/10 text-red-400 border-red-500/30';
      case 'P2':
        return 'bg-amber-500/10 text-amber-400 border-amber-500/30';
      case 'P3':
        return 'bg-[var(--atlas-surface-2)] text-[var(--atlas-text-secondary)] border-[var(--atlas-divider)]';
      case 'P4':
        return 'bg-[var(--atlas-surface-2)] text-[var(--atlas-text-secondary)] border-[var(--atlas-divider)]';
    }
  };

  const renderTaskCard = (task: Task) => {
    const isExpanded = expandedTaskIds[task.id];
    const subtaskInputVal = newSubtaskInputs[task.id] || '';
    const currentStatus: TaskStatus = task.status || (task.completed ? 'done' : 'todo');
    const isBeingDragged = draggedTaskId === task.id;

    // Prerequisite Check
    const uncompletedPres = (task.prerequisiteIds || [])
      .map((id) => tasks.find((t) => t.id === id))
      .filter((t): t is Task => Boolean(t && !t.completed && t.status !== 'done'));
    const isBlocked = uncompletedPres.length > 0 && currentStatus !== 'done';

    return (
      <div
        key={task.id}
        draggable={true}
        onDragStart={(e) => {
          e.dataTransfer.setData('text/plain', task.id);
          e.dataTransfer.effectAllowed = 'move';
          setDraggedTaskId(task.id);
        }}
        onDragEnd={() => {
          setDraggedTaskId(null);
          setDragOverColumn(null);
        }}
        className={`p-4 rounded-2xl border transition-all space-y-3 bg-[var(--atlas-surface-1)] border-[var(--atlas-divider)] hover:border-[var(--atlas-divider)] shadow-xl cursor-grab active:cursor-grabbing select-none ${
          isBeingDragged ? 'opacity-30 border-dashed border-[var(--atlas-divider)] scale-95' : ''
        } ${currentStatus === 'done' ? 'opacity-75 bg-[var(--atlas-surface-2)]' : ''}`}
      >
        {/* Top Header: Sector & Priority & Scheduled Status */}
        <div className="flex flex-wrap items-center justify-between gap-1.5">
          <div className="flex items-center gap-1.5">
            <GripVertical className="w-3.5 h-3.5 text-[var(--atlas-text-muted)] hover:text-[var(--atlas-text-secondary)] cursor-grab" />
            <span className="text-[9px] font-black uppercase tracking-widest text-[var(--atlas-text-secondary)] bg-[var(--atlas-surface-2)] px-2 py-0.5 rounded border border-[var(--atlas-divider)]">
              {task.sector}
            </span>
            {task.dueDate && task.dueDate < todayStr && currentStatus !== 'done' && (
              <span className="text-[9px] font-black uppercase tracking-widest text-rose-300 bg-rose-950 px-2 py-0.5 rounded border border-rose-800/80 flex items-center gap-1">
                <AlertTriangle className="w-2.5 h-2.5 text-rose-400" />
                <span>BACKLOG</span>
              </span>
            )}
            {task.dueDate === todayStr && (
              <span className="text-[9px] font-black uppercase tracking-widest text-[var(--atlas-text-secondary)] bg-[var(--atlas-surface-2)] px-2 py-0.5 rounded border border-[var(--atlas-divider)] flex items-center gap-1">
                <Zap className="w-2.5 h-2.5 text-[var(--atlas-text-secondary)]" />
                <span>TODAY</span>
              </span>
            )}
            {task.dueDate && task.dueDate > todayStr && (
              <span className="text-[9px] font-black uppercase tracking-widest text-[var(--atlas-text-secondary)] bg-[var(--atlas-surface-2)] px-2 py-0.5 rounded border border-[var(--atlas-divider)] flex items-center gap-1">
                <Calendar className="w-2.5 h-2.5 text-[var(--atlas-text-secondary)]" />
                <span>{task.dueDate}</span>
              </span>
            )}
          </div>

          <span
            className={`text-[9px] font-black uppercase tracking-widest px-2 py-0.5 rounded-md border ${priorityBadge(
              task.priority
            )}`}
          >
            {task.priority}
          </span>
        </div>

        {/* Task Title & Desc */}
        <div>
          <h4
            className={`font-black text-sm text-[var(--atlas-text-primary)] leading-snug tracking-tight ${
              currentStatus === 'done' ? 'line-through text-[var(--atlas-text-secondary)]' : ''
            }`}
          >
            {task.title}
          </h4>
          {task.description && (
            <p className="text-xs text-[var(--atlas-text-secondary)] font-medium mt-1 leading-relaxed line-clamp-2">
              {task.description}
            </p>
          )}

          {/* Prerequisite Lock Warning Banner */}
          {isBlocked && (
            <div className="p-2 rounded-lg bg-rose-950/80 border border-rose-800/80 text-[10px] font-mono text-rose-300 flex items-start gap-1.5 mt-2">
              <AlertTriangle className="w-3.5 h-3.5 text-rose-400 shrink-0 mt-0.5" />
              <div>
                <div className="font-bold uppercase text-rose-400 flex items-center gap-1">
                  <span>PREREQUISITES PENDING</span>
                </div>
                <div className="text-[10px] font-semibold text-rose-200 mt-0.5">
                  Blocked by: {uncompletedPres.map((p) => p.title).join(', ')}
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Subtasks Summary & Expand */}
        {task.subtasks && task.subtasks.length > 0 && (
          <div className="pt-2 border-t border-[var(--atlas-divider)]">
            <button
              onClick={() =>
                setExpandedTaskIds((prev) => ({ ...prev, [task.id]: !prev[task.id] }))
              }
              className="flex items-center gap-1.5 text-[10px] font-bold text-[var(--atlas-text-secondary)] hover:text-[var(--atlas-text-primary)] cursor-pointer"
            >
              {isExpanded ? (
                <ChevronDown className="w-3.5 h-3.5 text-[var(--atlas-text-secondary)]" />
              ) : (
                <ChevronRight className="w-3.5 h-3.5 text-[var(--atlas-text-secondary)]" />
              )}
              <span>
                SUBTASKS ({task.subtasks.filter((st) => st.completed).length}/{task.subtasks.length})
              </span>
            </button>

            {isExpanded && (
              <div className="mt-2 space-y-1.5 pl-2 border-l-2 border-[var(--atlas-divider)]">
                {task.subtasks.map((st) => (
                  <div key={st.id} className="flex items-center gap-2 text-xs">
                    <button
                      onClick={() => onToggleSubtask(task.id, st.id)}
                      className="text-[var(--atlas-text-secondary)] hover:text-[var(--atlas-text-secondary)] cursor-pointer"
                    >
                      {st.completed ? (
                        <CheckCircle2 className="w-3.5 h-3.5 text-[var(--atlas-text-secondary)]" />
                      ) : (
                        <Circle className="w-3.5 h-3.5 text-[var(--atlas-text-muted)]" />
                      )}
                    </button>
                    <span
                      className={`text-xs ${
                        st.completed ? 'line-through text-[var(--atlas-text-muted)]' : 'text-[var(--atlas-text-secondary)]'
                      }`}
                    >
                      {st.title}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Action Controls & Status Switcher */}
        <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[var(--atlas-divider)]">
          <div className="flex items-center gap-1">
            {/* Quick Focus Sprint Button */}
            {currentStatus !== 'done' && (
              <button
                onClick={() => onStartFocusOnTask(task)}
                className="p-1.5 rounded-lg bg-[var(--atlas-surface-2)] hover:bg-[var(--atlas-hover)] text-[var(--atlas-text-secondary)] text-[10px] font-black uppercase tracking-wider flex items-center gap-1 cursor-pointer border border-[var(--atlas-divider)]"
                title="Start Tactical Focus Sprint"
              >
                <Play className="w-3 h-3 text-[var(--atlas-text-secondary)] fill-[var(--atlas-text-secondary)]" />
                <span>Sprint</span>
              </button>
            )}

            {onUpdateTask && (
              <button
                onClick={() => setEditingTask(task)}
                className="p-1.5 text-[var(--atlas-text-muted)] hover:text-[var(--atlas-text-secondary)] hover:bg-[var(--atlas-surface-3)] rounded-lg transition-all cursor-pointer"
                title="Edit Task Objective"
              >
                <Edit3 className="w-3.5 h-3.5" />
              </button>
            )}

            <button
              onClick={() => onDeleteTask(task.id)}
              className="p-1.5 text-[var(--atlas-text-muted)] hover:text-red-400 hover:bg-[var(--atlas-surface-3)] rounded-lg transition-all cursor-pointer"
              title="Delete Task"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          </div>

          {/* Status Switcher Buttons: TO DO -> ONGOING -> DONE */}
          <div className="flex items-center bg-[var(--atlas-surface-2)] p-0.5 rounded-lg border border-[var(--atlas-divider)]">
            <button
              onClick={() => handleTaskStatusChange(task, 'todo')}
              className={`px-2 py-1 rounded text-[9px] font-black uppercase tracking-wider cursor-pointer ${
                currentStatus === 'todo'
                  ? 'bg-[var(--atlas-surface-3)] text-[var(--atlas-text-primary)]'
                  : 'text-[var(--atlas-text-muted)] hover:text-[var(--atlas-text-secondary)]'
              }`}
            >
              To Do
            </button>
            <button
              onClick={() => handleTaskStatusChange(task, 'ongoing')}
              className={`px-2 py-1 rounded text-[9px] font-black uppercase tracking-wider cursor-pointer ${
                currentStatus === 'ongoing'
                  ? 'bg-[var(--atlas-surface-2)] text-amber-400 border border-[var(--atlas-divider)]'
                  : 'text-[var(--atlas-text-muted)] hover:text-[var(--atlas-text-secondary)]'
              }`}
            >
              Ongoing
            </button>
            <button
              onClick={() => handleTaskStatusChange(task, 'done')}
              className={`px-2 py-1 rounded text-[9px] font-black uppercase tracking-wider cursor-pointer ${
                currentStatus === 'done'
                  ? 'bg-emerald-500/15 text-emerald-400 font-black border border-[var(--atlas-divider)]'
                  : 'text-[var(--atlas-text-muted)] hover:text-[var(--atlas-text-secondary)]'
              }`}
            >
              Done
            </button>
          </div>
        </div>
      </div>
    );
  };

  return (
    <div className="space-y-6">
      {/* Top Banner */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-[var(--atlas-divider)] font-mono">
        <div>
          <h2 className="text-xl font-bold tracking-tight text-[var(--atlas-text-secondary)] flex items-center gap-2">
            <ListTodo className="w-5 h-5 text-[var(--atlas-text-secondary)]" />
            <span>SECTOR TASK COMMAND BOARD</span>
            <span className="text-[10px] font-bold text-[var(--atlas-text-secondary)] uppercase tracking-wider px-2 py-0.5 rounded bg-[var(--atlas-surface-2)] border border-[var(--atlas-divider)]">
              TACTICAL PIPELINE
            </span>
          </h2>
          <p className="text-xs text-[var(--atlas-text-secondary)] mt-0.5">
            Manage sector tasks, transition objectives between stages, and run Atlas task decompositions.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* Auto Mail Undone Tasks Button */}
          <button
            onClick={handleAutoMailUndoneTasks}
            className="flex items-center gap-1.5 px-3 py-2 rounded-lg bg-[var(--atlas-surface-2)] hover:bg-[var(--atlas-hover)] border border-[var(--atlas-divider)] text-[var(--atlas-text-secondary)] text-xs font-bold uppercase tracking-wider transition-all cursor-pointer shadow-sm"
            title="Auto mail undone tasks for today & backlog"
          >
            <Mail className="w-4 h-4 text-[var(--atlas-text-secondary)]" />
            <span className="hidden sm:inline">Mail Undone Tasks</span>
            {undoneTasksToday.length > 0 && (
              <span className="px-1.5 py-0.2 text-[10px] bg-rose-500 text-white font-black rounded-full">
                {undoneTasksToday.length}
              </span>
            )}
          </button>

          <button
            onClick={() => setIsAiDecomposeOpen(true)}
            className="flex items-center gap-2 px-3 py-2 rounded-lg bg-[var(--atlas-surface-1)] hover:bg-[var(--atlas-surface-3)] border border-[var(--atlas-divider)] text-[var(--atlas-text-secondary)] text-xs font-bold uppercase tracking-wider transition-all cursor-pointer"
          >
            <Sparkles className="w-4 h-4 text-[var(--atlas-text-secondary)] animate-pulse" />
            <span>Atlas Decomposer</span>
          </button>

          <button
            onClick={handleOpenNewTaskModal}
            className="flex items-center gap-2 px-4 py-2 rounded-lg bg-[var(--atlas-text-primary)] hover:bg-white text-[var(--atlas-bg)] font-bold text-xs uppercase tracking-wider transition-all cursor-pointer shadow-md"
          >
            <Plus className="w-4 h-4 text-[var(--atlas-bg)]" />
            <span>New Task</span>
          </button>
        </div>
      </div>

      {/* Backlog Alert & Quick Time Filter Toolbar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-[var(--atlas-surface-1)] p-3 rounded-xl border border-[var(--atlas-divider)] font-mono">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-[10px] font-bold uppercase tracking-widest text-[var(--atlas-text-secondary)] mr-1">
            VIEW FILTER:
          </span>

          <button
            onClick={() => setTimeFilter('all')}
            className={`px-3 py-1.5 rounded text-xs font-bold uppercase transition-all cursor-pointer ${
              timeFilter === 'all'
                ? 'bg-[var(--atlas-surface-3)] text-[var(--atlas-text-secondary)] border border-[var(--atlas-divider)]'
                : 'text-[var(--atlas-text-secondary)] hover:text-[var(--atlas-text-primary)]'
            }`}
          >
            All Pipeline ({tasks.length})
          </button>

          <button
            onClick={() => setTimeFilter('today')}
            className={`px-3 py-1.5 rounded text-xs font-bold uppercase transition-all cursor-pointer flex items-center gap-1.5 ${
              timeFilter === 'today'
                ? 'bg-[var(--atlas-surface-2)] text-[var(--atlas-text-secondary)] border border-[var(--atlas-divider)]/50'
                : 'text-[var(--atlas-text-secondary)] hover:text-[var(--atlas-text-primary)]'
            }`}
          >
            <Zap className="w-3.5 h-3.5 text-[var(--atlas-text-secondary)]" />
            <span>Active Today ({todayTasksCount})</span>
          </button>

          <button
            onClick={() => setTimeFilter('backlog')}
            className={`px-3 py-1.5 rounded text-xs font-bold uppercase transition-all cursor-pointer flex items-center gap-1.5 ${
              timeFilter === 'backlog'
                ? 'bg-rose-950 text-rose-300 border border-rose-500/60 ring-1 ring-rose-500/30'
                : 'text-[var(--atlas-text-secondary)] hover:text-rose-400'
            }`}
          >
            <AlertTriangle className="w-3.5 h-3.5 text-rose-400" />
            <span>Backlog ({backlogTasksCount})</span>
          </button>

          <button
            onClick={() => setTimeFilter('future')}
            className={`px-3 py-1.5 rounded text-xs font-bold uppercase transition-all cursor-pointer flex items-center gap-1.5 ${
              timeFilter === 'future'
                ? 'bg-[var(--atlas-surface-3)] text-[var(--atlas-text-primary)] border border-[var(--atlas-divider)]'
                : 'text-[var(--atlas-text-secondary)] hover:text-[var(--atlas-text-primary)]'
            }`}
          >
            <Calendar className="w-3.5 h-3.5 text-[var(--atlas-text-secondary)]" />
            <span>Scheduled Future ({futureTasksCount})</span>
          </button>
        </div>

        {backlogTasksCount > 0 && (
          <div className="flex items-center gap-2 text-xs text-rose-400 bg-rose-950/40 px-3 py-1.5 rounded border border-rose-900/60">
            <AlertTriangle className="w-4 h-4 text-rose-400 animate-pulse" />
            <span>{backlogTasksCount} overdue tasks in Backlog!</span>
          </div>
        )}
      </div>

      {/* Filter & Sector Controls */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 bg-[var(--atlas-surface-1)] p-3 rounded-xl border border-[var(--atlas-divider)] font-mono">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-[10px] font-bold uppercase tracking-wider text-[var(--atlas-text-secondary)] flex items-center gap-1">
            <Filter className="w-3.5 h-3.5 text-[var(--atlas-text-secondary)]" />
            FILTER:
          </span>

          {/* Project Filter */}
          <select
            value={selectedProjectId}
            onChange={(e) => setSelectedProjectId(e.target.value)}
            className="bg-[var(--atlas-surface-2)] border border-[var(--atlas-divider)] text-[var(--atlas-text-primary)] text-xs font-bold rounded px-2.5 py-1.5 focus:outline-none focus:border-[var(--atlas-divider)]"
          >
            <option value="all">All Projects</option>
            {projects.map((p) => (
              <option key={p.id} value={p.id}>
                {p.code}: {p.name}
              </option>
            ))}
          </select>

          <select
            value={selectedSector}
            onChange={(e) => setSelectedSector(e.target.value)}
            className="bg-[var(--atlas-surface-2)] border border-[var(--atlas-divider)] text-[var(--atlas-text-primary)] text-xs font-bold rounded px-2.5 py-1.5 focus:outline-none focus:border-[var(--atlas-divider)]"
          >
            <option value="all">All Sectors</option>
            <option value="Sector Alpha (Work)">Sector Alpha (Work)</option>
            <option value="Sector Bravo (Personal)">Sector Bravo (Personal)</option>
            <option value="Sector Charlie (Health)">Sector Charlie (Health)</option>
            <option value="Sector Delta (Intel)">Sector Delta (Intel)</option>
            <option value="Sector Echo (Cyber)">Sector Echo (Cyber)</option>
          </select>

          <select
            value={selectedPriority}
            onChange={(e) => setSelectedPriority(e.target.value)}
            className="bg-[var(--atlas-surface-2)] border border-[var(--atlas-divider)] text-[var(--atlas-text-primary)] text-xs font-bold rounded px-2.5 py-1.5 focus:outline-none focus:border-[var(--atlas-divider)]"
          >
            <option value="all">All Priorities</option>
            <option value="P1">P1 Urgent</option>
            <option value="P2">P2 High</option>
            <option value="P3">P3 Medium</option>
            <option value="P4">P4 Low</option>
          </select>
        </div>

        <input
          type="text"
          placeholder="Search objectives..."
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          className="bg-[var(--atlas-surface-2)] border border-[var(--atlas-divider)] text-[var(--atlas-text-primary)] text-xs font-bold rounded px-3 py-1.5 w-full md:w-56 focus:outline-none focus:border-[var(--atlas-divider)]"
        />
      </div>

      {/* 3-Column Simple Workflow: TO DO | ONGOING | DONE */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-6 font-mono">
        {/* TO DO Column */}
        <div
          onDragOver={(e) => {
            e.preventDefault();
            e.dataTransfer.dropEffect = 'move';
            if (dragOverColumn !== 'todo') setDragOverColumn('todo');
          }}
          onDragLeave={(e) => {
            e.preventDefault();
            if (dragOverColumn === 'todo') setDragOverColumn(null);
          }}
          onDrop={(e) => {
            e.preventDefault();
            handleDropOnColumn('todo');
          }}
          className={`space-y-4 bg-[var(--atlas-surface-1)] p-4 rounded-2xl border transition-all flex flex-col justify-between min-h-[400px] ${
            dragOverColumn === 'todo'
              ? 'border-[var(--atlas-divider)] bg-[var(--atlas-surface-1)] ring-2 ring-[var(--atlas-divider)]'
              : 'border-[var(--atlas-divider)]'
          }`}
        >
          <div className="space-y-3">
            <div className="flex items-center justify-between pb-3 border-b border-[var(--atlas-divider)]">
              <div className="flex items-center gap-2">
                <span className="w-2.5 h-2.5 rounded-full bg-[var(--atlas-text-muted)]" />
                <h3 className="font-black text-xs uppercase tracking-widest text-[var(--atlas-text-primary)]">
                  TO DO
                </h3>
              </div>
              <span className="text-[10px] font-mono font-bold px-2 py-0.5 rounded-full bg-[var(--atlas-surface-1)] text-[var(--atlas-text-secondary)] border border-[var(--atlas-divider)]">
                {todoTasks.length}
              </span>
            </div>

            <div className="space-y-3">
              {todoTasks.map(renderTaskCard)}

              {todoTasks.length === 0 && (
                <div className="p-6 text-center text-[var(--atlas-text-muted)] text-xs font-bold uppercase tracking-widest border border-dashed border-[var(--atlas-divider)] rounded-xl">
                  Drop tasks here or click + New Task
                </div>
              )}
            </div>
          </div>
        </div>

        {/* ONGOING Column */}
        <div
          onDragOver={(e) => {
            e.preventDefault();
            e.dataTransfer.dropEffect = 'move';
            if (dragOverColumn !== 'ongoing') setDragOverColumn('ongoing');
          }}
          onDragLeave={(e) => {
            e.preventDefault();
            if (dragOverColumn === 'ongoing') setDragOverColumn(null);
          }}
          onDrop={(e) => {
            e.preventDefault();
            handleDropOnColumn('ongoing');
          }}
          className={`space-y-4 bg-[var(--atlas-surface-1)] p-4 rounded-2xl border transition-all flex flex-col justify-between min-h-[400px] ${
            dragOverColumn === 'ongoing'
              ? 'border-amber-400 bg-amber-950/20 ring-2 ring-amber-400/50'
              : 'border-amber-500/20'
          }`}
        >
          <div className="space-y-3">
            <div className="flex items-center justify-between pb-3 border-b border-[var(--atlas-divider)]">
              <div className="flex items-center gap-2">
                <span className="w-2.5 h-2.5 rounded-full bg-amber-400 animate-pulse" />
                <h3 className="font-black text-xs uppercase tracking-widest text-amber-400">
                  ONGOING
                </h3>
              </div>
              <span className="text-[10px] font-mono font-bold px-2 py-0.5 rounded-full bg-amber-500/10 text-amber-400 border border-amber-500/20">
                {ongoingTasks.length}
              </span>
            </div>

            <div className="space-y-3">
              {ongoingTasks.map(renderTaskCard)}

              {ongoingTasks.length === 0 && (
                <div className="p-6 text-center text-[var(--atlas-text-muted)] text-xs font-bold uppercase tracking-widest border border-dashed border-[var(--atlas-divider)] rounded-xl">
                  Drop active tasks here
                </div>
              )}
            </div>
          </div>
        </div>

        {/* DONE Column */}
        <div
          onDragOver={(e) => {
            e.preventDefault();
            e.dataTransfer.dropEffect = 'move';
            if (dragOverColumn !== 'done') setDragOverColumn('done');
          }}
          onDragLeave={(e) => {
            e.preventDefault();
            if (dragOverColumn === 'done') setDragOverColumn(null);
          }}
          onDrop={(e) => {
            e.preventDefault();
            handleDropOnColumn('done');
          }}
          className={`space-y-4 bg-[var(--atlas-surface-1)] p-4 rounded-2xl border transition-all flex flex-col justify-between min-h-[400px] ${
            dragOverColumn === 'done'
              ? 'border-[var(--atlas-divider)] bg-[var(--atlas-surface-1)] ring-2 ring-[var(--atlas-divider)]'
              : 'border-[var(--atlas-divider)]'
          }`}
        >
          <div className="space-y-3">
            <div className="flex items-center justify-between pb-3 border-b border-[var(--atlas-divider)]">
              <div className="flex items-center gap-2">
                <span className="w-2.5 h-2.5 rounded-full bg-emerald-400" />
                <h3 className="font-black text-xs uppercase tracking-widest text-[var(--atlas-text-secondary)]">
                  DONE
                </h3>
              </div>
              <span className="text-[10px] font-mono font-bold px-2 py-0.5 rounded-full bg-[var(--atlas-surface-2)] text-[var(--atlas-text-secondary)] border border-[var(--atlas-divider)]">
                {doneTasks.length}
              </span>
            </div>

            <div className="space-y-3">
              {doneTasks.map(renderTaskCard)}

              {doneTasks.length === 0 && (
                <div className="p-6 text-center text-[var(--atlas-text-muted)] text-xs font-bold uppercase tracking-widest border border-dashed border-[var(--atlas-divider)] rounded-xl">
                  Drop completed tasks here
                </div>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* New Task Modal */}
      {isAddModalOpen && (
        <div className="fixed inset-0 bg-[var(--atlas-surface-2)] backdrop-blur-sm z-50 flex items-center justify-center p-4">
          <div className="bg-[var(--atlas-surface-1)] border border-[var(--atlas-divider)] rounded-2xl w-full max-w-lg p-6 space-y-5 shadow-2xl">
            <div className="flex items-center justify-between border-b border-[var(--atlas-divider)] pb-3">
              <h3 className="text-sm font-black uppercase tracking-widest text-[var(--atlas-text-primary)] flex items-center gap-2">
                <Plus className="w-4 h-4 text-[var(--atlas-text-secondary)]" />
                <span>NEW SECTOR TASK</span>
              </h3>
              <button
                onClick={() => setIsAddModalOpen(false)}
                className="text-[var(--atlas-text-secondary)] hover:text-white text-xs font-bold"
              >
                ✕
              </button>
            </div>

            <form onSubmit={handleCreateTask} className="space-y-4">
              <div className="space-y-1">
                <label className="text-[10px] font-black uppercase tracking-widest text-[var(--atlas-text-secondary)]">
                  TASK TITLE *
                </label>
                <input
                  type="text"
                  required
                  placeholder="e.g., Audit Sector Security Parameters"
                  value={newTitle}
                  onChange={(e) => setNewTitle(e.target.value)}
                  className="w-full bg-[var(--atlas-surface-2)] border border-[var(--atlas-divider)] rounded-xl px-3.5 py-2.5 text-xs font-bold text-[var(--atlas-text-primary)] focus:outline-none focus:border-[var(--atlas-text-muted)]"
                />
              </div>

              <div className="space-y-1">
                <label className="text-[10px] font-black uppercase tracking-widest text-[var(--atlas-text-secondary)]">
                  TACTICAL DESCRIPTION
                </label>
                <textarea
                  rows={2}
                  placeholder="Additional context or notes..."
                  value={newDesc}
                  onChange={(e) => setNewDesc(e.target.value)}
                  className="w-full bg-[var(--atlas-surface-2)] border border-[var(--atlas-divider)] rounded-xl px-3.5 py-2.5 text-xs text-[var(--atlas-text-primary)] focus:outline-none focus:border-[var(--atlas-text-muted)]"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label className="text-[10px] font-black uppercase tracking-widest text-[var(--atlas-text-secondary)]">
                    PROJECT
                  </label>
                  <select
                    value={newProjectId}
                    onChange={(e) => setNewProjectId(e.target.value)}
                    className="w-full bg-[var(--atlas-surface-2)] border border-[var(--atlas-divider)] rounded-xl px-3.5 py-2.5 text-xs font-bold text-[var(--atlas-text-primary)] focus:outline-none focus:border-[var(--atlas-text-muted)]"
                  >
                    <option value="">(No Project)</option>
                    {projects.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.code}: {p.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="space-y-1">
                  <label className="text-[10px] font-black uppercase tracking-widest text-[var(--atlas-text-secondary)]">
                    SECTOR
                  </label>
                  <select
                    value={newSector}
                    onChange={(e) => setNewSector(e.target.value as SectorTag)}
                    className="w-full bg-[var(--atlas-surface-2)] border border-[var(--atlas-divider)] rounded-xl px-3.5 py-2.5 text-xs font-bold text-[var(--atlas-text-primary)] focus:outline-none focus:border-[var(--atlas-text-muted)]"
                  >
                    <option value="Sector Alpha (Work)">Sector Alpha (Work)</option>
                    <option value="Sector Bravo (Personal)">Sector Bravo (Personal)</option>
                    <option value="Sector Charlie (Health)">Sector Charlie (Health)</option>
                    <option value="Sector Delta (Intel)">Sector Delta (Intel)</option>
                    <option value="Sector Echo (Cyber)">Sector Echo (Cyber)</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label className="text-[10px] font-black uppercase tracking-widest text-[var(--atlas-text-secondary)]">
                    PRIORITY LEVEL
                  </label>
                  <select
                    value={newPriority}
                    onChange={(e) => setNewPriority(e.target.value as Priority)}
                    className="w-full bg-[var(--atlas-surface-2)] border border-[var(--atlas-divider)] rounded-xl px-3.5 py-2.5 text-xs font-bold text-[var(--atlas-text-primary)] focus:outline-none focus:border-[var(--atlas-text-muted)]"
                  >
                    <option value="P1">P1 Urgent</option>
                    <option value="P2">P2 High</option>
                    <option value="P3">P3 Medium</option>
                    <option value="P4">P4 Low</option>
                  </select>
                </div>

                <div className="space-y-1">
                  <label className="text-[10px] font-black uppercase tracking-widest text-[var(--atlas-text-secondary)]">
                    DUE DATE
                  </label>
                  <input
                    type="date"
                    value={newDueDate}
                    onChange={(e) => setNewDueDate(e.target.value)}
                    className="w-full bg-[var(--atlas-surface-2)] border border-[var(--atlas-divider)] rounded-xl px-3.5 py-2.5 text-xs font-mono font-bold text-[var(--atlas-text-primary)] focus:outline-none focus:border-[var(--atlas-text-muted)]"
                  />
                </div>
              </div>

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-[var(--atlas-divider)]">
                <button
                  type="button"
                  onClick={() => setIsAddModalOpen(false)}
                  className="px-4 py-2 rounded-xl bg-[var(--atlas-surface-3)] hover:bg-[var(--atlas-surface-3)] text-[var(--atlas-text-secondary)] text-xs font-bold uppercase tracking-wider cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 rounded-xl bg-[var(--atlas-text-primary)] hover:bg-white text-[var(--atlas-bg)] text-xs font-bold uppercase tracking-widest cursor-pointer"
                >
                  Deploy Task
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* AI Task Decomposer Modal */}
      {isAiDecomposeOpen && (
        <div className="fixed inset-0 bg-[var(--atlas-surface-2)] backdrop-blur-sm z-50 flex items-center justify-center p-4">
          <div className="bg-[var(--atlas-surface-1)] border border-[var(--atlas-divider)] rounded-2xl w-full max-w-lg p-6 space-y-5 shadow-2xl">
            <div className="flex items-center justify-between border-b border-[var(--atlas-divider)] pb-3">
              <h3 className="text-sm font-black uppercase tracking-widest text-[var(--atlas-text-secondary)] flex items-center gap-2">
                <Sparkles className="w-4 h-4 text-[var(--atlas-text-secondary)]" />
                <span>TACTICAL AI DECOMPOSER</span>
              </h3>
              <button
                onClick={() => setIsAiDecomposeOpen(false)}
                className="text-[var(--atlas-text-secondary)] hover:text-white text-xs font-bold"
              >
                ✕
              </button>
            </div>

            <div className="space-y-4">
              <div className="space-y-1">
                <label className="text-[10px] font-black uppercase tracking-widest text-[var(--atlas-text-secondary)]">
                  HIGH-LEVEL SECTOR GOAL
                </label>
                <input
                  type="text"
                  placeholder="e.g., Prepare Q3 Sector Financial Audit"
                  value={aiGoalTitle}
                  onChange={(e) => setAiGoalTitle(e.target.value)}
                  className="w-full bg-[var(--atlas-surface-2)] border border-[var(--atlas-divider)] rounded-xl px-3.5 py-2.5 text-xs font-bold text-[var(--atlas-text-primary)] focus:outline-none focus:border-[var(--atlas-text-muted)]"
                />
              </div>

              <div className="space-y-1">
                <label className="text-[10px] font-black uppercase tracking-widest text-[var(--atlas-text-secondary)]">
                  ASSIGNED SECTOR
                </label>
                <select
                  value={aiGoalSector}
                  onChange={(e) => setAiGoalSector(e.target.value as SectorTag)}
                  className="w-full bg-[var(--atlas-surface-2)] border border-[var(--atlas-divider)] rounded-xl px-3.5 py-2.5 text-xs font-bold text-[var(--atlas-text-primary)] focus:outline-none focus:border-[var(--atlas-text-muted)]"
                >
                  <option value="Sector Alpha (Work)">Sector Alpha (Work)</option>
                  <option value="Sector Bravo (Personal)">Sector Bravo (Personal)</option>
                  <option value="Sector Charlie (Health)">Sector Charlie (Health)</option>
                  <option value="Sector Delta (Intel)">Sector Delta (Intel)</option>
                  <option value="Sector Echo (Cyber)">Sector Echo (Cyber)</option>
                </select>
              </div>

              <button
                onClick={handleRunAiDecompose}
                disabled={isDecomposing || !aiGoalTitle.trim()}
                className="w-full py-3 rounded-xl bg-[var(--atlas-text-primary)] hover:bg-white text-[var(--atlas-bg)] text-xs font-bold uppercase tracking-widest transition-all cursor-pointer disabled:opacity-50 flex items-center justify-center gap-2"
              >
                {isDecomposing ? (
                  <RotateCcw className="w-4 h-4 animate-spin" />
                ) : (
                  <Zap className="w-4 h-4" />
                )}
                <span>{isDecomposing ? 'Decomposing Goal...' : 'Decompose into Tactical Steps'}</span>
              </button>

              {decomposedResult && (
                <div className="space-y-3 pt-3 border-t border-[var(--atlas-divider)]">
                  <div className="text-[10px] font-black uppercase tracking-widest text-[var(--atlas-text-secondary)]">
                    GENERATED SUBTASKS ({decomposedResult.length}):
                  </div>
                  <div className="space-y-1.5 max-h-48 overflow-y-auto">
                    {decomposedResult.map((st, i) => (
                      <div key={i} className="p-2.5 rounded-xl bg-[var(--atlas-surface-2)] border border-[var(--atlas-divider)] text-xs font-bold text-[var(--atlas-text-primary)] flex items-center gap-2">
                        <Check className="w-3.5 h-3.5 text-[var(--atlas-text-secondary)] shrink-0" />
                        <span>{st.title || st}</span>
                      </div>
                    ))}
                  </div>

                  <button
                    onClick={handleConfirmAiSubtasks}
                    className="w-full py-2.5 rounded-xl bg-[var(--atlas-text-primary)] hover:bg-white text-[var(--atlas-bg)] text-xs font-black uppercase tracking-widest transition-all cursor-pointer"
                  >
                    Confirm & Deploy Task
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Edit Task Modal */}
      {editingTask && (
        <div className="fixed inset-0 z-50 bg-[var(--atlas-surface-2)] backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-lg bg-[var(--atlas-surface-1)] border border-[var(--atlas-divider)] rounded-xl p-5 shadow-2xl font-mono space-y-4">
            <div className="flex items-center justify-between border-b border-[var(--atlas-divider)] pb-3">
              <h3 className="text-sm font-bold text-[var(--atlas-text-primary)] uppercase tracking-wider flex items-center gap-2">
                <Edit3 className="w-4 h-4 text-[var(--atlas-text-secondary)]" />
                <span>EDIT TASK OBJECTIVE</span>
              </h3>
              <button
                onClick={() => setEditingTask(null)}
                className="p-1 text-[var(--atlas-text-secondary)] hover:text-[var(--atlas-text-primary)] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (editingTask && onUpdateTask) {
                  onUpdateTask(editingTask);
                  setEditingTask(null);
                }
              }}
              className="space-y-3 text-xs"
            >
              <div>
                <label className="block text-[10px] font-bold text-[var(--atlas-text-secondary)] uppercase mb-1">
                  OBJECTIVE TITLE
                </label>
                <input
                  type="text"
                  value={editingTask.title}
                  onChange={(e) => setEditingTask({ ...editingTask, title: e.target.value })}
                  className="w-full bg-[var(--atlas-surface-2)] border border-[var(--atlas-divider)] rounded p-2 text-[var(--atlas-text-primary)] focus:outline-none focus:border-[var(--atlas-divider)]"
                  required
                />
              </div>

              <div>
                <label className="block text-[10px] font-bold text-[var(--atlas-text-secondary)] uppercase mb-1">
                  DESCRIPTION / INTEL
                </label>
                <textarea
                  value={editingTask.description || ''}
                  onChange={(e) =>
                    setEditingTask({ ...editingTask, description: e.target.value || undefined })
                  }
                  rows={2}
                  className="w-full bg-[var(--atlas-surface-2)] border border-[var(--atlas-divider)] rounded p-2 text-[var(--atlas-text-primary)] focus:outline-none focus:border-[var(--atlas-divider)]"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[10px] font-bold text-[var(--atlas-text-secondary)] uppercase mb-1">
                    PROJECT
                  </label>
                  <select
                    value={editingTask.projectId || ''}
                    onChange={(e) =>
                      setEditingTask({ ...editingTask, projectId: e.target.value || undefined })
                    }
                    className="w-full bg-[var(--atlas-surface-2)] border border-[var(--atlas-divider)] rounded p-2 text-[var(--atlas-text-primary)] focus:outline-none"
                  >
                    <option value="">(No Project)</option>
                    {projects.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.code}: {p.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-[10px] font-bold text-[var(--atlas-text-secondary)] uppercase mb-1">
                    PRIORITY LEVEL
                  </label>
                  <select
                    value={editingTask.priority}
                    onChange={(e) =>
                      setEditingTask({ ...editingTask, priority: e.target.value as Priority })
                    }
                    className="w-full bg-[var(--atlas-surface-2)] border border-[var(--atlas-divider)] rounded p-2 text-[var(--atlas-text-primary)] focus:outline-none"
                  >
                    <option value="P1">P1 - Urgent</option>
                    <option value="P2">P2 - High</option>
                    <option value="P3">P3 - Medium</option>
                    <option value="P4">P4 - Low</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[10px] font-bold text-[var(--atlas-text-secondary)] uppercase mb-1">
                    SECTOR
                  </label>
                  <select
                    value={editingTask.sector}
                    onChange={(e) =>
                      setEditingTask({ ...editingTask, sector: e.target.value as SectorTag })
                    }
                    className="w-full bg-[var(--atlas-surface-2)] border border-[var(--atlas-divider)] rounded p-2 text-[var(--atlas-text-primary)] focus:outline-none"
                  >
                    <option value="Sector Alpha (Work)">Sector Alpha (Work)</option>
                    <option value="Sector Bravo (Personal)">Sector Bravo (Personal)</option>
                    <option value="Sector Charlie (Health)">Sector Charlie (Health)</option>
                    <option value="Sector Delta (Intel)">Sector Delta (Intel)</option>
                    <option value="Sector Echo (Cyber)">Sector Echo (Cyber)</option>
                  </select>
                </div>

                <div>
                  <label className="block text-[10px] font-bold text-[var(--atlas-text-secondary)] uppercase mb-1">
                    DUE DATE
                  </label>
                  <input
                    type="date"
                    value={editingTask.dueDate || ''}
                    onChange={(e) =>
                      setEditingTask({ ...editingTask, dueDate: e.target.value || undefined })
                    }
                    className="w-full bg-[var(--atlas-surface-2)] border border-[var(--atlas-divider)] rounded p-2 text-[var(--atlas-text-primary)] focus:outline-none"
                  />
                </div>
              </div>

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-[var(--atlas-divider)]">
                <button
                  type="button"
                  onClick={() => setEditingTask(null)}
                  className="px-3 py-1.5 rounded bg-[var(--atlas-surface-3)] text-[var(--atlas-text-secondary)] font-bold hover:bg-[var(--atlas-surface-3)] cursor-pointer"
                >
                  CANCEL
                </button>
                <button
                  type="submit"
                  className="px-4 py-1.5 rounded bg-[var(--atlas-text-primary)] hover:bg-white text-[var(--atlas-bg)] font-black uppercase cursor-pointer"
                >
                  SAVE CHANGES
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
