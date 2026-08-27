import React, { useState } from 'react';
import { Task, FocusSession, UserStats } from '../../types';
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  ResponsiveContainer,
  PieChart,
  Pie,
  Cell,
  AreaChart,
  Area,
} from 'recharts';
import { BarChart3, Clock, CheckCircle2, Trees, Flame, Calendar, Lock, ShieldCheck, Sparkles } from 'lucide-react';

interface DashboardProps {
  tasks: Task[];
  sessions: FocusSession[];
  stats: UserStats;
}

export const Dashboard: React.FC<DashboardProps> = ({
  tasks,
  sessions,
  stats,
}) => {
  const [intervalMode, setIntervalMode] = useState<'daily' | 'weekly'>('daily');

  // Compute real metrics from user data
  const completedTasksCount = tasks.filter((t) => t.completed).length;
  const totalTasksCount = tasks.length;
  const completionRate =
    totalTasksCount > 0 ? Math.round((completedTasksCount / totalTasksCount) * 100) : 0;

  const totalFocusMins = sessions
    .filter((s) => s.status === 'completed')
    .reduce((acc, s) => acc + s.durationMinutes, 0);

  // Calculate unique active days logged by the user
  const activeDatesSet = new Set<string>();
  sessions.forEach((s) => {
    if (s.timestamp) activeDatesSet.add(s.timestamp.split('T')[0]);
  });
  tasks.forEach((t) => {
    if (t.createdAt) activeDatesSet.add(t.createdAt.split('T')[0]);
  });

  // Calculate days active threshold (max 7)
  const activeDaysCount = Math.max(1, Math.min(7, Math.max(activeDatesSet.size, stats.streakDays || 1)));
  const hasOneWeekData = activeDaysCount >= 7;

  // Real Weekly Focus minutes range calculation
  const getMinsForWeekRange = (daysAgoStart: number, daysAgoEnd: number) => {
    const now = new Date();
    const start = new Date();
    start.setDate(now.getDate() - daysAgoEnd);
    const end = new Date();
    end.setDate(now.getDate() - daysAgoStart);

    return sessions
      .filter((s) => {
        if (s.status !== 'completed' || !s.timestamp) return false;
        const d = new Date(s.timestamp);
        return d >= start && d <= end;
      })
      .reduce((acc, s) => acc + s.durationMinutes, 0);
  };

  // Real Focus time trend data generator
  const getFocusTrendData = () => {
    if (intervalMode === 'daily') {
      // Last 7 Days real data
      const days = [];
      for (let i = 6; i >= 0; i--) {
        const d = new Date();
        d.setDate(d.getDate() - i);
        const dateStr = d.toISOString().split('T')[0];
        const dayLabel = d.toLocaleDateString(undefined, { weekday: 'short' });

        const mins = sessions
          .filter(
            (s) =>
              s.status === 'completed' &&
              s.timestamp &&
              s.timestamp.split('T')[0] === dateStr
          )
          .reduce((acc, s) => acc + s.durationMinutes, 0);

        days.push({ name: dayLabel, minutes: mins });
      }
      return days;
    } else {
      // Last 4 Weeks aggregated strictly from real sessions
      return [
        { name: '3 Wks Ago', minutes: getMinsForWeekRange(21, 28) },
        { name: '2 Wks Ago', minutes: getMinsForWeekRange(14, 21) },
        { name: 'Last Week', minutes: getMinsForWeekRange(7, 14) },
        { name: 'This Week', minutes: getMinsForWeekRange(0, 7) },
      ];
    }
  };

  // Priority breakdown of completed tasks
  const priorityData = [
    { name: 'P1 Urgent', value: tasks.filter((t) => t.priority === 'P1' && t.completed).length, color: '#ef4444' },
    { name: 'P2 High', value: tasks.filter((t) => t.priority === 'P2' && t.completed).length, color: '#f59e0b' },
    { name: 'P3 Medium', value: tasks.filter((t) => t.priority === 'P3' && t.completed).length, color: '#60a5fa' },
    { name: 'P4 Low', value: tasks.filter((t) => t.priority === 'P4' && t.completed).length, color: '#94a3b8' },
  ].filter((p) => p.value > 0);

  return (
    <div className="space-y-6 font-mono">
      {/* Top Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-[var(--atlas-divider)]">
        <div>
          <h2 className="text-xl font-bold tracking-tight text-[var(--atlas-text-secondary)] flex items-center gap-2">
            <BarChart3 className="w-5 h-5 text-[var(--atlas-text-secondary)]" />
            <span>INTERVAL PERFORMANCE ANALYTICS</span>
          </h2>
          <p className="text-xs text-[var(--atlas-text-secondary)] mt-0.5">
            Real user data tracking across focus sprints, task completion velocity, and discipline metrics.
          </p>
        </div>

        {/* Interval Mode Selector */}
        <div className="flex items-center gap-1.5 bg-[var(--atlas-surface-1)] p-1 rounded-lg border border-[var(--atlas-divider)]">
          <button
            onClick={() => setIntervalMode('daily')}
            className={`px-3 py-1 rounded text-[10px] font-bold uppercase tracking-wider transition-all cursor-pointer ${
              intervalMode === 'daily'
                ? 'bg-[var(--atlas-text-primary)] text-[var(--atlas-bg)]'
                : 'text-[var(--atlas-text-secondary)] hover:text-[var(--atlas-text-primary)]'
            }`}
          >
            DAILY
          </button>
          <button
            onClick={() => setIntervalMode('weekly')}
            className={`px-3 py-1 rounded text-[10px] font-bold uppercase tracking-wider transition-all cursor-pointer ${
              intervalMode === 'weekly'
                ? 'bg-[var(--atlas-text-primary)] text-[var(--atlas-bg)]'
                : 'text-[var(--atlas-text-secondary)] hover:text-[var(--atlas-text-primary)]'
            }`}
          >
            WEEKLY
          </button>
        </div>
      </div>

      {/* Summary KPI Cards - Real Data Only */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="p-5 rounded-2xl bg-[var(--atlas-surface-1)] border border-[var(--atlas-divider)] space-y-2">
          <div className="flex items-center justify-between text-[var(--atlas-text-secondary)] text-[10px] font-black uppercase tracking-widest">
            <span>LOGGED FOCUS TIME</span>
            <Clock className="w-4 h-4 text-[var(--atlas-text-secondary)]" />
          </div>
          <div className="text-3xl font-black text-[var(--atlas-text-primary)] tracking-tight font-mono">
            {Math.floor(totalFocusMins / 60)}h {totalFocusMins % 60}m
          </div>
          <div className="text-[10px] text-[var(--atlas-text-secondary)] font-bold uppercase tracking-wider">
            {sessions.filter((s) => s.status === 'completed').length} SPRINT SESSIONS
          </div>
        </div>

        <div className="p-5 rounded-2xl bg-[var(--atlas-surface-1)] border border-[var(--atlas-divider)] space-y-2">
          <div className="flex items-center justify-between text-[var(--atlas-text-secondary)] text-[10px] font-black uppercase tracking-widest">
            <span>TASK VELOCITY</span>
            <CheckCircle2 className="w-4 h-4 text-[var(--atlas-text-secondary)]" />
          </div>
          <div className="text-3xl font-black text-[var(--atlas-text-primary)] tracking-tight font-mono">
            {completionRate}%
          </div>
          <div className="text-[10px] text-[var(--atlas-text-secondary)] font-bold uppercase tracking-wider">
            {completedTasksCount} OF {totalTasksCount} TASKS DONE
          </div>
        </div>

        <div className="p-5 rounded-2xl bg-[var(--atlas-surface-1)] border border-[var(--atlas-divider)] space-y-2">
          <div className="flex items-center justify-between text-[var(--atlas-text-secondary)] text-[10px] font-black uppercase tracking-widest">
            <span>COMPLETED SPRINTS</span>
            <Trees className="w-4 h-4 text-amber-400" />
          </div>
          <div className="text-3xl font-black text-[var(--atlas-text-primary)] tracking-tight font-mono">
            {sessions.filter((s) => s.status === 'completed').length}
          </div>
          <div className="text-[10px] text-amber-400 font-bold uppercase tracking-wider">
            REAL USER SESSIONS
          </div>
        </div>

        <div className="p-5 rounded-2xl bg-[var(--atlas-surface-1)] border border-[var(--atlas-divider)] space-y-2">
          <div className="flex items-center justify-between text-[var(--atlas-text-secondary)] text-[10px] font-black uppercase tracking-widest">
            <span>ACTIVE DAYS STREAK</span>
            <Flame className="w-4 h-4 text-amber-500 fill-amber-500/20" />
          </div>
          <div className="text-3xl font-black text-amber-400 tracking-tight font-mono">
            {stats.streakDays} DAYS
          </div>
          <div className="text-[10px] text-[var(--atlas-text-secondary)] font-bold uppercase tracking-wider">
            DAY {activeDaysCount} / 7 THRESHOLD
          </div>
        </div>
      </div>

      {/* 1-Week Threshold Gate Notice if < 7 days of real user data */}
      {!hasOneWeekData ? (
        <div className="bg-[var(--atlas-surface-1)] border border-amber-500/30 rounded-2xl p-6 space-y-4 shadow-xl text-center md:text-left flex flex-col md:flex-row items-center justify-between gap-6">
          <div className="space-y-2 max-w-xl">
            <div className="flex items-center justify-center md:justify-start gap-2 text-amber-400 font-bold text-xs uppercase tracking-widest">
              <Lock className="w-4 h-4 text-amber-400" />
              <span>Operational Data Gathering in Progress (Day {activeDaysCount} of 7)</span>
            </div>
            <h3 className="text-lg font-bold text-[var(--atlas-text-primary)]">
              Analytics Unlock After 1 Week of Real Usage Data
            </h3>
            <p className="text-xs text-[var(--atlas-text-secondary)] leading-relaxed">
              Dummy data and artificial mock graphs have been removed per operational directive. Complete focus sprints and log tasks over a 7-day period to generate your performance velocity graphs.
            </p>

            {/* Progress bar */}
            <div className="pt-2 space-y-1.5">
              <div className="flex justify-between text-[10px] font-bold text-[var(--atlas-text-secondary)]">
                <span>PROGRESS TO FULL ANALYTICS UNLOCK</span>
                <span>{Math.round((activeDaysCount / 7) * 100)}%</span>
              </div>
              <div className="w-full h-2 rounded-full bg-[var(--atlas-surface-3)] overflow-hidden border border-[var(--atlas-divider)]">
                <div
                  className="h-full bg-[var(--atlas-text-muted)] transition-all duration-500"
                  style={{ width: `${(activeDaysCount / 7) * 100}%` }}
                />
              </div>
            </div>
          </div>

          <div className="bg-[var(--atlas-surface-2)] p-4 rounded-xl border border-[var(--atlas-divider)] space-y-2 min-w-[220px]">
            <div className="text-[10px] font-bold text-[var(--atlas-text-secondary)] uppercase tracking-wider">
              CURRENT REAL DATA LOGGED
            </div>
            <div className="text-xs text-[var(--atlas-text-secondary)] font-bold">
              • {sessions.length} Focus Sessions
            </div>
            <div className="text-xs text-[var(--atlas-text-secondary)] font-bold">
              • {completedTasksCount} Tasks Completed
            </div>
            <div className="text-xs text-[var(--atlas-text-secondary)] font-bold">
              • {activeDaysCount} Active Days Registered
            </div>
          </div>
        </div>
      ) : null}

      {/* Charts Grid - Active or Partial Real Data Visualizer */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Main Chart: Focus Minutes Trend */}
        <div className="lg:col-span-8 p-6 rounded-2xl bg-[var(--atlas-surface-1)] border border-[var(--atlas-divider)] space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="font-black text-xs uppercase tracking-widest text-[var(--atlas-text-secondary)] flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-[var(--atlas-text-secondary)]" />
              <span>REAL FOCUS MINUTES TREND ({intervalMode === 'daily' ? 'PAST 7 DAYS' : 'WEEKLY BLOCKS'})</span>
            </h3>
          </div>

          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={getFocusTrendData()}>
                <defs>
                  <linearGradient id="focusGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#6366f1" stopOpacity={0.4} />
                    <stop offset="95%" stopColor="#6366f1" stopOpacity={0} />
                  </linearGradient>
                </defs>
                <XAxis dataKey="name" stroke="#64748b" fontSize={10} fontWeight="bold" />
                <YAxis stroke="#64748b" fontSize={10} fontWeight="bold" />
                <Tooltip
                  contentStyle={{
                    backgroundColor: '#0f172a',
                    borderColor: '#334155',
                    borderRadius: '0.75rem',
                    fontSize: '12px',
                    color: '#f8fafc',
                    fontWeight: 'bold',
                  }}
                />
                <Area
                  type="monotone"
                  dataKey="minutes"
                  stroke="#6366f1"
                  strokeWidth={3}
                  fillOpacity={1}
                  fill="url(#focusGrad)"
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </div>

        {/* Priority Donut Chart */}
        <div className="lg:col-span-4 p-6 rounded-2xl bg-[var(--atlas-surface-1)] border border-[var(--atlas-divider)] space-y-4 flex flex-col justify-between">
          <h3 className="font-bold text-sm text-[var(--atlas-text-primary)]">Completed Tasks Priority</h3>

          {priorityData.length === 0 ? (
            <div className="text-center py-12 text-[var(--atlas-text-muted)] text-xs">
              Complete tasks to visualize priority distribution!
            </div>
          ) : (
            <div className="h-52 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={priorityData}
                    cx="50%"
                    cy="50%"
                    innerRadius={45}
                    outerRadius={75}
                    paddingAngle={4}
                    dataKey="value"
                  >
                    {priorityData.map((entry, index) => (
                      <Cell key={`cell-${index}`} fill={entry.color} />
                    ))}
                  </Pie>
                  <Tooltip
                    contentStyle={{
                      backgroundColor: '#0f172a',
                      borderColor: '#334155',
                      borderRadius: '0.75rem',
                      fontSize: '12px',
                    }}
                  />
                </PieChart>
              </ResponsiveContainer>
            </div>
          )}

          <div className="grid grid-cols-2 gap-2 text-[11px] pt-2 border-t border-[var(--atlas-divider)]">
            {priorityData.map((pd, idx) => (
              <div key={idx} className="flex items-center gap-1.5">
                <span
                  className="w-2.5 h-2.5 rounded-full"
                  style={{ backgroundColor: pd.color }}
                />
                <span className="text-[var(--atlas-text-secondary)] font-semibold">{pd.name}:</span>
                <span className="text-[var(--atlas-text-secondary)] font-mono">{pd.value}</span>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
};
