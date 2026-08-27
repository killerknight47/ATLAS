import React, { useState } from 'react';
import { Goal, GoalType, GoalTargetType, SectorTag } from '../../types';
import {
  Target,
  Plus,
  CheckCircle2,
  Clock,
  Award,
  Zap,
  Calendar,
  Layers,
  Sparkles,
  Trash2,
  ShieldCheck,
} from 'lucide-react';

interface GoalManagerProps {
  goals: Goal[];
  onAddGoal: (goal: Omit<Goal, 'id' | 'currentValue' | 'completed'>) => void;
  onToggleGoal: (goalId: string) => void;
  onDeleteGoal: (goalId: string) => void;
  onUpdateGoalProgress: (goalId: string, delta: number) => void;
}

export const GoalManager: React.FC<GoalManagerProps> = ({
  goals,
  onAddGoal,
  onToggleGoal,
  onDeleteGoal,
  onUpdateGoalProgress,
}) => {
  const [filterType, setFilterType] = useState<GoalType | 'all'>('all');
  const [isAddModalOpen, setIsAddModalOpen] = useState(false);

  // New goal form
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [type, setType] = useState<GoalType>('daily');
  const [targetType, setTargetType] = useState<GoalTargetType>('focus_minutes');
  const [targetValue, setTargetValue] = useState<number>(60);
  const [xpReward, setXpReward] = useState<number>(200);
  const [sector, setSector] = useState<SectorTag>('Sector Alpha (Work)');

  const handleCreateGoal = (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;

    onAddGoal({
      title: title.trim(),
      description: description.trim(),
      type,
      targetType,
      targetValue: Number(targetValue) || 1,
      xpReward: Number(xpReward) || 100,
      sector,
      deadline:
        type === 'daily'
          ? new Date().toISOString().split('T')[0]
          : type === 'weekly'
          ? new Date(Date.now() + 7 * 86400000).toISOString().split('T')[0]
          : new Date(Date.now() + 30 * 86400000).toISOString().split('T')[0],
    });

    setTitle('');
    setDescription('');
    setIsAddModalOpen(false);
  };

  const filteredGoals = goals.filter((g) =>
    filterType === 'all' ? true : g.type === filterType
  );

  const completedCount = goals.filter((g) => g.completed).length;

  return (
    <div className="space-y-6">
      {/* Top Banner */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-[var(--atlas-divider)] font-mono">
        <div>
          <h2 className="text-xl font-bold tracking-tight text-[var(--atlas-text-secondary)] flex items-center gap-2">
            <Target className="w-5 h-5 text-[var(--atlas-text-secondary)]" />
            <span>COMMAND DIRECTIVES & GOALS</span>
            <span className="text-[10px] font-bold text-[var(--atlas-text-secondary)] uppercase tracking-wider px-2 py-0.5 rounded bg-[var(--atlas-surface-2)] border border-[var(--atlas-divider)]">
              OBJECTIVES
            </span>
          </h2>
          <p className="text-xs text-[var(--atlas-text-secondary)] mt-0.5">
            Set daily, weekly, or sector operation goals. Fulfill directives to complete objectives.
          </p>
        </div>

        <button
          onClick={() => setIsAddModalOpen(true)}
          className="flex items-center gap-2 px-4 py-2 rounded-lg bg-[var(--atlas-text-primary)] hover:bg-white text-[var(--atlas-bg)] font-bold text-xs uppercase tracking-wider transition-all cursor-pointer shadow-md"
        >
          <Plus className="w-4 h-4 text-[var(--atlas-bg)]" />
          <span>New Directive</span>
        </button>
      </div>

      {/* Filter Tabs & Quick Stats */}
      <div className="grid grid-cols-1 md:grid-cols-12 gap-4 items-center">
        <div className="md:col-span-8 flex items-center gap-1.5 bg-[var(--atlas-surface-1)] p-1.5 rounded-2xl border border-[var(--atlas-divider)] overflow-x-auto no-scrollbar">
          {(
            [
              { id: 'all', label: 'ALL DIRECTIVES' },
              { id: 'daily', label: 'DAILY RECON' },
              { id: 'weekly', label: 'WEEKLY SPRINT' },
              { id: 'operation', label: 'SECTOR OPERATIONS' },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              onClick={() => setFilterType(tab.id)}
              className={`px-4 py-2 rounded-xl text-[10px] font-black uppercase tracking-wider whitespace-nowrap transition-all cursor-pointer ${
                filterType === tab.id
                  ? 'bg-[var(--atlas-text-primary)] text-[var(--atlas-bg)] shadow-md'
                  : 'text-[var(--atlas-text-secondary)] hover:text-[var(--atlas-text-primary)] hover:bg-[var(--atlas-surface-3)]'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="md:col-span-4 flex items-center justify-between p-3 bg-[var(--atlas-surface-1)] border border-[var(--atlas-divider)] rounded-2xl text-xs font-bold text-[var(--atlas-text-secondary)]">
          <div className="flex items-center gap-2 text-[var(--atlas-text-secondary)]">
            <ShieldCheck className="w-4 h-4" />
            <span className="text-[10px] uppercase tracking-wider font-black">
              FULFILLED DIRECTIVES:
            </span>
          </div>
          <span className="font-mono text-[var(--atlas-text-primary)] font-black text-sm">
            {completedCount} / {goals.length}
          </span>
        </div>
      </div>

      {/* Goals Cards List */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
        {filteredGoals.map((goal) => {
          const progressPercent = Math.min(
            100,
            Math.round((goal.currentValue / goal.targetValue) * 100)
          );

          return (
            <div
              key={goal.id}
              className={`p-5 rounded-2xl border transition-all flex flex-col justify-between space-y-4 relative overflow-hidden ${
                goal.completed
                  ? 'bg-[var(--atlas-surface-1)] border-[var(--atlas-divider)] opacity-80'
                  : 'bg-[var(--atlas-surface-1)] border-[var(--atlas-divider)] hover:border-[var(--atlas-divider)] shadow-xl'
              }`}
            >
              {/* Type Badge Header */}
              <div className="flex items-center justify-between">
                <span
                  className={`text-[9px] font-black uppercase tracking-widest px-2.5 py-0.5 rounded-full border ${
                    goal.type === 'daily'
                      ? 'bg-amber-500/10 text-amber-400 border-amber-500/20'
                      : goal.type === 'weekly'
                      ? 'bg-[var(--atlas-surface-2)] text-[var(--atlas-text-secondary)] border-[var(--atlas-divider)]'
                      : 'bg-[var(--atlas-surface-2)] text-[var(--atlas-text-secondary)] border-[var(--atlas-divider)]'
                  }`}
                >
                  {goal.type === 'daily'
                    ? 'DAILY RECON'
                    : goal.type === 'weekly'
                    ? 'WEEKLY SPRINT'
                    : 'SECTOR OPERATION'}
                </span>

                <div className="flex items-center gap-1.5 text-[10px] font-mono font-bold text-amber-400 bg-amber-500/10 px-2 py-0.5 rounded-lg border border-amber-500/20">
                  <Zap className="w-3 h-3 fill-amber-400" />
                  <span>+{goal.xpReward} XP</span>
                </div>
              </div>

              {/* Title & Description */}
              <div className="space-y-1">
                <h3
                  className={`font-black text-sm text-[var(--atlas-text-primary)] tracking-tight ${
                    goal.completed ? 'line-through text-[var(--atlas-text-secondary)]' : ''
                  }`}
                >
                  {goal.title}
                </h3>
                {goal.description && (
                  <p className="text-xs text-[var(--atlas-text-secondary)] font-medium leading-relaxed">
                    {goal.description}
                  </p>
                )}
                {goal.sector && (
                  <div className="text-[10px] font-bold text-[var(--atlas-text-secondary)] uppercase tracking-widest mt-1">
                    {goal.sector}
                  </div>
                )}
              </div>

              {/* Progress Bar & Value */}
              <div className="space-y-2 pt-2 border-t border-[var(--atlas-divider)]">
                <div className="flex items-center justify-between text-[10px] font-mono font-bold uppercase tracking-wider text-[var(--atlas-text-secondary)]">
                  <span>
                    TARGET:{' '}
                    {goal.targetType === 'focus_minutes'
                      ? 'FOCUS MINS'
                      : goal.targetType === 'tasks'
                      ? 'TASKS CLEARED'
                      : 'POINTS'}
                  </span>
                  <span className="text-[var(--atlas-text-primary)]">
                    {goal.currentValue} / {goal.targetValue}
                  </span>
                </div>

                <div className="w-full h-2.5 rounded-full bg-[var(--atlas-surface-2)] border border-[var(--atlas-divider)] overflow-hidden">
                  <div
                    className={`h-full transition-all duration-500 ${
                      goal.completed
                        ? 'bg-emerald-500'
                        : 'bg-[var(--atlas-text-muted)]'
                    }`}
                    style={{ width: `${progressPercent}%` }}
                  />
                </div>
              </div>

              {/* Action Buttons */}
              <div className="flex items-center justify-between pt-2">
                <div className="flex items-center gap-1">
                  {!goal.completed && (
                    <>
                      <button
                        onClick={() =>
                          onUpdateGoalProgress(
                            goal.id,
                            goal.targetType === 'focus_minutes' ? 25 : 1
                          )
                        }
                        className="px-2.5 py-1 rounded-lg bg-[var(--atlas-surface-3)] hover:bg-[var(--atlas-surface-3)] text-[var(--atlas-text-secondary)] text-[10px] font-black uppercase tracking-wider cursor-pointer border border-[var(--atlas-divider)]"
                      >
                        + Progress
                      </button>
                    </>
                  )}
                  <button
                    onClick={() => onDeleteGoal(goal.id)}
                    className="p-1.5 text-[var(--atlas-text-muted)] hover:text-red-400 hover:bg-[var(--atlas-surface-3)] rounded-lg transition-all cursor-pointer"
                    title="Delete Directive"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>

                <button
                  onClick={() => onToggleGoal(goal.id)}
                  className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-[10px] font-black uppercase tracking-wider transition-all cursor-pointer ${
                    goal.completed
                      ? 'bg-[var(--atlas-surface-2)] text-[var(--atlas-text-secondary)] border border-[var(--atlas-divider)]'
                      : 'bg-[var(--atlas-surface-3)] hover:bg-[var(--atlas-hover)] text-[var(--atlas-text-primary)]'
                  }`}
                >
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  <span>{goal.completed ? 'FULFILLED' : 'COMPLETE'}</span>
                </button>
              </div>
            </div>
          );
        })}

        {filteredGoals.length === 0 && (
          <div className="col-span-full p-8 rounded-2xl bg-[var(--atlas-surface-1)] border border-[var(--atlas-divider)] text-center space-y-3">
            <Target className="w-8 h-8 text-[var(--atlas-text-muted)] mx-auto" />
            <p className="text-xs font-bold text-[var(--atlas-text-secondary)] uppercase tracking-widest">
              No tactical directives found for this filter.
            </p>
            <button
              onClick={() => setIsAddModalOpen(true)}
              className="px-4 py-2 bg-[var(--atlas-text-primary)] hover:bg-white text-[var(--atlas-bg)] text-xs font-bold uppercase tracking-widest rounded-xl transition-all"
            >
              Create New Directive
            </button>
          </div>
        )}
      </div>

      {/* New Directive Modal */}
      {isAddModalOpen && (
        <div className="fixed inset-0 bg-[var(--atlas-surface-2)] backdrop-blur-sm z-50 flex items-center justify-center p-4">
          <div className="bg-[var(--atlas-surface-1)] border border-[var(--atlas-divider)] rounded-2xl w-full max-w-lg p-6 space-y-5 shadow-2xl">
            <div className="flex items-center justify-between border-b border-[var(--atlas-divider)] pb-3">
              <h3 className="text-sm font-black uppercase tracking-widest text-[var(--atlas-text-primary)] flex items-center gap-2">
                <Target className="w-4 h-4 text-amber-400" />
                <span>NEW COMMAND DIRECTIVE</span>
              </h3>
              <button
                onClick={() => setIsAddModalOpen(false)}
                className="text-[var(--atlas-text-secondary)] hover:text-white text-xs font-bold"
              >
                ✕
              </button>
            </div>

            <form onSubmit={handleCreateGoal} className="space-y-4">
              <div className="space-y-1">
                <label className="text-[10px] font-black uppercase tracking-widest text-[var(--atlas-text-secondary)]">
                  DIRECTIVE TITLE *
                </label>
                <input
                  type="text"
                  required
                  placeholder="e.g., Daily Recon: Clear 3 Sector Tasks"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  className="w-full bg-[var(--atlas-surface-2)] border border-[var(--atlas-divider)] rounded-xl px-3.5 py-2.5 text-xs font-bold text-[var(--atlas-text-primary)] focus:outline-none focus:border-[var(--atlas-text-muted)]"
                />
              </div>

              <div className="space-y-1">
                <label className="text-[10px] font-black uppercase tracking-widest text-[var(--atlas-text-secondary)]">
                  OPERATIONAL DESCRIPTION
                </label>
                <textarea
                  rows={2}
                  placeholder="Brief tactical objective details..."
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  className="w-full bg-[var(--atlas-surface-2)] border border-[var(--atlas-divider)] rounded-xl px-3.5 py-2.5 text-xs text-[var(--atlas-text-primary)] focus:outline-none focus:border-[var(--atlas-text-muted)]"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label className="text-[10px] font-black uppercase tracking-widest text-[var(--atlas-text-secondary)]">
                    DIRECTIVE TYPE
                  </label>
                  <select
                    value={type}
                    onChange={(e) => setType(e.target.value as GoalType)}
                    className="w-full bg-[var(--atlas-surface-2)] border border-[var(--atlas-divider)] rounded-xl px-3.5 py-2.5 text-xs font-bold text-[var(--atlas-text-primary)] focus:outline-none focus:border-[var(--atlas-text-muted)]"
                  >
                    <option value="daily">Daily Recon</option>
                    <option value="weekly">Weekly Sprint</option>
                    <option value="operation">Sector Operation</option>
                  </select>
                </div>

                <div className="space-y-1">
                  <label className="text-[10px] font-black uppercase tracking-widest text-[var(--atlas-text-secondary)]">
                    TARGET METRIC
                  </label>
                  <select
                    value={targetType}
                    onChange={(e) => setTargetType(e.target.value as GoalTargetType)}
                    className="w-full bg-[var(--atlas-surface-2)] border border-[var(--atlas-divider)] rounded-xl px-3.5 py-2.5 text-xs font-bold text-[var(--atlas-text-primary)] focus:outline-none focus:border-[var(--atlas-text-muted)]"
                  >
                    <option value="focus_minutes">Focus Minutes</option>
                    <option value="tasks">Tasks Completed</option>
                    <option value="points">Points</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label className="text-[10px] font-black uppercase tracking-widest text-[var(--atlas-text-secondary)]">
                    TARGET VALUE
                  </label>
                  <input
                    type="number"
                    min={1}
                    value={targetValue}
                    onChange={(e) => setTargetValue(Number(e.target.value))}
                    className="w-full bg-[var(--atlas-surface-2)] border border-[var(--atlas-divider)] rounded-xl px-3.5 py-2.5 text-xs font-mono font-bold text-[var(--atlas-text-primary)] focus:outline-none focus:border-[var(--atlas-text-muted)]"
                  />
                </div>

                <div className="space-y-1">
                  <label className="text-[10px] font-black uppercase tracking-widest text-[var(--atlas-text-secondary)]">
                    POINT BOUNTY
                  </label>
                  <input
                    type="number"
                    min={50}
                    step={50}
                    value={xpReward}
                    onChange={(e) => setXpReward(Number(e.target.value))}
                    className="w-full bg-[var(--atlas-surface-2)] border border-[var(--atlas-divider)] rounded-xl px-3.5 py-2.5 text-xs font-mono font-bold text-amber-400 focus:outline-none focus:border-[var(--atlas-text-muted)]"
                  />
                </div>
              </div>

              <div className="space-y-1">
                <label className="text-[10px] font-black uppercase tracking-widest text-[var(--atlas-text-secondary)]">
                  ASSIGNED SECTOR
                </label>
                <select
                  value={sector}
                  onChange={(e) => setSector(e.target.value as SectorTag)}
                  className="w-full bg-[var(--atlas-surface-2)] border border-[var(--atlas-divider)] rounded-xl px-3.5 py-2.5 text-xs font-bold text-[var(--atlas-text-primary)] focus:outline-none focus:border-[var(--atlas-text-muted)]"
                >
                  <option value="Sector Alpha (Work)">Sector Alpha (Work)</option>
                  <option value="Sector Bravo (Personal)">Sector Bravo (Personal)</option>
                  <option value="Sector Charlie (Health)">Sector Charlie (Health)</option>
                  <option value="Sector Delta (Intel)">Sector Delta (Intel)</option>
                  <option value="Sector Echo (Cyber)">Sector Echo (Cyber)</option>
                </select>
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
                  Issue Directive
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
