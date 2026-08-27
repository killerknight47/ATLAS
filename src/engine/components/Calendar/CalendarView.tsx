import React, { useState } from 'react';
import { Task, FocusSession, CalendarReminder, Project } from '../../types';
import {
  Calendar as CalendarIcon,
  ChevronLeft,
  ChevronRight,
  Plus,
  CheckCircle2,
  Clock,
  Zap,
  Bell,
  Trash2,
  X,
  FolderKanban,
  AlertTriangle,
  Flame,
} from 'lucide-react';

interface CalendarViewProps {
  tasks: Task[];
  sessions: FocusSession[];
  reminders: CalendarReminder[];
  projects: Project[];
  onAddReminder: (reminder: Omit<CalendarReminder, 'id' | 'completed'>) => void;
  onToggleReminder: (id: string) => void;
  onDeleteReminder: (id: string) => void;
}

export const CalendarView: React.FC<CalendarViewProps> = ({
  tasks,
  sessions,
  reminders,
  projects,
  onAddReminder,
  onToggleReminder,
  onDeleteReminder,
}) => {
  const [currentDate, setCurrentDate] = useState<Date>(new Date());
  const [selectedDateStr, setSelectedDateStr] = useState<string>(
    new Date().toISOString().split('T')[0]
  );
  const [isAddModalOpen, setIsAddModalOpen] = useState<boolean>(false);

  // New Reminder Form State
  const [remTitle, setRemTitle] = useState('');
  const [remDate, setRemDate] = useState(selectedDateStr);
  const [remTime, setRemTime] = useState('09:00');
  const [remProject, setRemProject] = useState('');
  const [remNotes, setRemNotes] = useState('');

  // Month navigation
  const year = currentDate.getFullYear();
  const month = currentDate.getMonth();

  const handlePrevMonth = () => {
    setCurrentDate(new Date(year, month - 1, 1));
  };

  const handleNextMonth = () => {
    setCurrentDate(new Date(year, month + 1, 1));
  };

  const handleToday = () => {
    const now = new Date();
    setCurrentDate(now);
    setSelectedDateStr(now.toISOString().split('T')[0]);
  };

  // Generate calendar days
  const firstDayOfMonth = new Date(year, month, 1);
  const lastDayOfMonth = new Date(year, month + 1, 0);
  const daysInMonth = lastDayOfMonth.getDate();
  const startingDayOfWeek = firstDayOfMonth.getDay(); // 0 = Sun

  const daysArray: (string | null)[] = [];
  for (let i = 0; i < startingDayOfWeek; i++) {
    daysArray.push(null);
  }
  for (let d = 1; d <= daysInMonth; d++) {
    const monthStr = (month + 1).toString().padStart(2, '0');
    const dayStr = d.toString().padStart(2, '0');
    daysArray.push(`${year}-${monthStr}-${dayStr}`);
  }

  // Get items for selected date
  const selectedDateTasks = tasks.filter(
    (t) => t.dueDate === selectedDateStr || (t.completedAt && t.completedAt.startsWith(selectedDateStr))
  );

  const selectedDateSessions = sessions.filter((s) =>
    s.timestamp.startsWith(selectedDateStr)
  );

  const selectedDateReminders = reminders.filter(
    (r) => r.date === selectedDateStr
  );

  const monthNames = [
    'JANUARY', 'FEBRUARY', 'MARCH', 'APRIL', 'MAY', 'JUNE',
    'JULY', 'AUGUST', 'SEPTEMBER', 'OCTOBER', 'NOVEMBER', 'DECEMBER'
  ];

  const todayStr = new Date().toISOString().split('T')[0];

  // Duolingo Backlog Calculation: Determine if a day dateStr had/has overdue uncompleted tasks (Backlog)
  const getBacklogTasksForDate = (dateStr: string) => {
    return tasks.filter((t) => {
      if (t.completed || t.status === 'done') {
        // If task was completed, check if it was completed AFTER dateStr while being due on or before dateStr
        if (t.dueDate && t.dueDate <= dateStr) {
          const completedDate = t.completedAt ? t.completedAt.split('T')[0] : todayStr;
          return completedDate > dateStr;
        }
        return false;
      } else {
        // If task is uncompleted:
        // It is/was in backlog on dateStr if it was due on or before dateStr AND dateStr <= todayStr
        return Boolean(t.dueDate && t.dueDate <= dateStr && dateStr <= todayStr);
      }
    });
  };

  const selectedDateBacklogs = getBacklogTasksForDate(selectedDateStr);

  const handleCreateReminder = (e: React.FormEvent) => {
    e.preventDefault();
    if (!remTitle.trim()) return;
    onAddReminder({
      title: remTitle.trim(),
      date: remDate || selectedDateStr,
      time: remTime || undefined,
      projectId: remProject || undefined,
      notes: remNotes.trim() || undefined,
    });
    setRemTitle('');
    setRemNotes('');
    setIsAddModalOpen(false);
  };

  // Calculate month streak & backlog statistics
  const currentMonthDays = daysArray.filter((d): d is string => d !== null && d <= todayStr);
  const totalBacklogDaysInMonth = currentMonthDays.filter(
    (d) => getBacklogTasksForDate(d).length > 0
  ).length;
  const totalActiveDaysInMonth = currentMonthDays.filter(
    (d) =>
      sessions.some((s) => s.timestamp.startsWith(d)) ||
      tasks.some((t) => t.completedAt && t.completedAt.startsWith(d))
  ).length;

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-[var(--atlas-divider)]">
        <div>
          <h2 className="text-xl font-mono font-bold tracking-tight text-[var(--atlas-text-secondary)] flex items-center gap-2">
            <CalendarIcon className="w-5 h-5 text-[var(--atlas-text-secondary)]" />
            <span>OPERATIONAL CALENDAR & REMINDERS</span>
          </h2>
          <p className="text-xs text-[var(--atlas-text-secondary)] font-mono mt-0.5">
            Track completed work, upcoming sector deadlines, and backlog alerts across days.
          </p>
        </div>

        <button
          onClick={() => {
            setRemDate(selectedDateStr);
            setIsAddModalOpen(true);
          }}
          className="flex items-center gap-2 px-4 py-2 rounded-lg bg-[var(--atlas-text-primary)] hover:bg-white text-[var(--atlas-bg)] font-mono font-bold text-xs uppercase tracking-wider transition-all cursor-pointer shadow-md"
        >
          <Plus className="w-4 h-4" />
          <span>SET REMINDER</span>
        </button>
      </div>

      {/* Duolingo-Style Streak & Backlog Status Banner */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 font-mono">
        <div className="p-3.5 rounded-xl bg-[var(--atlas-surface-1)] border border-[var(--atlas-divider)] flex items-center justify-between">
          <div className="space-y-0.5">
            <div className="text-[10px] font-bold text-[var(--atlas-text-secondary)] uppercase tracking-widest">
              ACTIVE STREAK DAYS
            </div>
            <div className="text-lg font-black text-[var(--atlas-text-secondary)] flex items-center gap-1.5">
              <Flame className="w-4 h-4 text-[var(--atlas-text-secondary)] fill-emerald-400/20" />
              <span>{totalActiveDaysInMonth} Days Logged</span>
            </div>
          </div>
          <div className="w-2.5 h-2.5 rounded-full bg-emerald-500 animate-pulse" />
        </div>

        <div className="p-3.5 rounded-xl bg-[var(--atlas-surface-1)] border border-[var(--atlas-divider)] flex items-center justify-between">
          <div className="space-y-0.5">
            <div className="text-[10px] font-bold text-[var(--atlas-text-secondary)] uppercase tracking-widest">
              BACKLOG DAYS (RED MARKED)
            </div>
            <div className="text-lg font-black text-rose-400 flex items-center gap-1.5">
              <AlertTriangle className="w-4 h-4 text-rose-400" />
              <span>{totalBacklogDaysInMonth} Days with Backlogs</span>
            </div>
          </div>
          <div className={`w-2.5 h-2.5 rounded-full ${totalBacklogDaysInMonth > 0 ? 'bg-rose-500 animate-ping' : 'bg-[var(--atlas-surface-3)]'}`} />
        </div>

        <div className="p-3.5 rounded-xl bg-[var(--atlas-surface-1)] border border-[var(--atlas-divider)] flex items-center justify-between">
          <div className="space-y-0.5">
            <div className="text-[10px] font-bold text-[var(--atlas-text-secondary)] uppercase tracking-widest">
              CALENDAR LEGEND
            </div>
            <div className="flex items-center gap-3 text-[10px] pt-1">
              <span className="flex items-center gap-1 text-[var(--atlas-text-secondary)] font-bold">
                <span className="w-2 h-2 rounded-full bg-emerald-500 inline-block" /> Active
              </span>
              <span className="flex items-center gap-1 text-rose-400 font-bold">
                <span className="w-2 h-2 rounded-full bg-rose-500 inline-block" /> Backlog
              </span>
              <span className="flex items-center gap-1 text-[var(--atlas-text-secondary)] font-bold">
                <span className="w-2 h-2 rounded-full bg-[var(--atlas-text-muted)] inline-block" /> Reminders
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* Main Grid: Calendar Month & Selected Day Intelligence */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Left: Month View Grid */}
        <div className="lg:col-span-7 bg-[var(--atlas-surface-1)] border border-[var(--atlas-divider)] rounded-xl p-5 space-y-4">
          {/* Calendar Controls */}
          <div className="flex items-center justify-between pb-2 border-b border-[var(--atlas-divider)]">
            <div className="flex items-center gap-2">
              <button
                onClick={handlePrevMonth}
                className="p-1.5 rounded bg-[var(--atlas-surface-2)] text-[var(--atlas-text-secondary)] hover:text-[var(--atlas-text-secondary)] border border-[var(--atlas-divider)] transition-all cursor-pointer"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <span className="text-sm font-mono font-bold text-[var(--atlas-text-primary)] tracking-wider">
                {monthNames[month]} {year}
              </span>
              <button
                onClick={handleNextMonth}
                className="p-1.5 rounded bg-[var(--atlas-surface-2)] text-[var(--atlas-text-secondary)] hover:text-[var(--atlas-text-secondary)] border border-[var(--atlas-divider)] transition-all cursor-pointer"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>

            <button
              onClick={handleToday}
              className="text-[10px] font-mono font-bold px-2.5 py-1 rounded bg-[var(--atlas-surface-2)] text-[var(--atlas-text-secondary)] border border-[var(--atlas-divider)] hover:bg-[var(--atlas-surface-1)] uppercase tracking-widest cursor-pointer"
            >
              TODAY
            </button>
          </div>

          {/* Weekday Labels */}
          <div className="grid grid-cols-7 text-center font-mono text-[10px] text-[var(--atlas-text-muted)] uppercase font-bold tracking-wider">
            <span>SUN</span>
            <span>MON</span>
            <span>TUE</span>
            <span>WED</span>
            <span>THU</span>
            <span>FRI</span>
            <span>SAT</span>
          </div>

          {/* Calendar Days */}
          <div className="grid grid-cols-7 gap-1">
            {daysArray.map((dateStr, idx) => {
              if (!dateStr) {
                return <div key={`empty-${idx}`} className="h-14 sm:h-16 rounded bg-[var(--atlas-surface-2)]/30 border border-[var(--atlas-divider)]" />;
              }

              const isSelected = dateStr === selectedDateStr;
              const isToday = dateStr === todayStr;
              const dayNumber = parseInt(dateStr.split('-')[2], 10);

              // Work done & backlogs on this date
              const dayTasks = tasks.filter(
                (t) => (t.completedAt && t.completedAt.startsWith(dateStr)) || t.dueDate === dateStr
              );
              const daySessions = sessions.filter((s) => s.timestamp.startsWith(dateStr));
              const dayReminders = reminders.filter((r) => r.date === dateStr);
              const dayBacklogs = getBacklogTasksForDate(dateStr);

              const hasDoneWork = dayTasks.some((t) => t.completed) || daySessions.length > 0;
              const hasUpcomingDue = dayTasks.some((t) => !t.completed && t.dueDate === dateStr);
              const hasReminders = dayReminders.length > 0;
              const hasBacklog = dayBacklogs.length > 0;

              // Cell Background & Border Themes (Duolingo Style)
              let cellStyle = 'bg-[var(--atlas-surface-2)]/70 border-[var(--atlas-divider)] hover:border-[var(--atlas-divider)]';

              if (hasBacklog) {
                cellStyle = isSelected
                  ? 'bg-rose-900/90 border-rose-400 ring-2 ring-rose-500/80 shadow-lg text-rose-100'
                  : 'bg-rose-950/75 border-rose-600/80 hover:border-rose-500 text-rose-200';
              } else if (isSelected) {
                cellStyle = 'bg-[var(--atlas-surface-2)]/80 border-[var(--atlas-divider)] ring-1 ring-[var(--atlas-divider)]';
              } else if (isToday) {
                cellStyle = 'bg-[var(--atlas-surface-2)] border-[var(--atlas-divider)] text-[var(--atlas-text-secondary)]';
              } else if (hasDoneWork) {
                cellStyle = 'bg-[var(--atlas-surface-1)] border-[var(--atlas-divider)]/60 hover:border-[var(--atlas-text-muted)]';
              }

              return (
                <button
                  key={dateStr}
                  onClick={() => setSelectedDateStr(dateStr)}
                  className={`h-14 sm:h-16 p-1.5 rounded border text-left flex flex-col justify-between transition-all cursor-pointer relative ${cellStyle}`}
                >
                  <div className="flex items-center justify-between">
                    <span
                      className={`text-xs font-mono font-bold ${
                        hasBacklog
                          ? 'text-rose-300 font-black'
                          : isToday
                          ? 'text-[var(--atlas-text-secondary)] underline font-black'
                          : isSelected
                          ? 'text-emerald-200'
                          : 'text-[var(--atlas-text-secondary)]'
                      }`}
                    >
                      {dayNumber}
                    </span>

                    {/* Indicator dots & Backlog Warning Badge */}
                    <div className="flex items-center gap-0.5">
                      {hasBacklog && (
                        <div
                          className="w-2 h-2 rounded-full bg-rose-500 animate-pulse"
                          title={`${dayBacklogs.length} Overdue Task(s) in Backlog!`}
                        />
                      )}
                      {hasDoneWork && !hasBacklog && (
                        <div className="w-1.5 h-1.5 rounded-full bg-emerald-400" title="Work Completed" />
                      )}
                      {hasUpcomingDue && !hasBacklog && (
                        <div className="w-1.5 h-1.5 rounded-full bg-amber-400" title="Tasks Due" />
                      )}
                      {hasReminders && (
                        <div className="w-1.5 h-1.5 rounded-full bg-[var(--atlas-text-muted)]" title="Reminders" />
                      )}
                    </div>
                  </div>

                  {/* Summary counts */}
                  <div className="text-[9px] font-mono text-[var(--atlas-text-muted)] truncate space-y-0.5">
                    {hasBacklog ? (
                      <div className="text-rose-400 font-bold truncate flex items-center gap-0.5">
                        <AlertTriangle className="w-2.5 h-2.5 inline shrink-0 text-rose-400" />
                        <span>{dayBacklogs.length} Backlog</span>
                      </div>
                    ) : daySessions.length > 0 ? (
                      <div className="text-[var(--atlas-text-secondary)]/90 truncate flex items-center gap-0.5">
                        <Zap className="w-2.5 h-2.5 inline shrink-0" />
                        <span>{daySessions.reduce((acc, s) => acc + s.durationMinutes, 0)}m</span>
                      </div>
                    ) : dayReminders.length > 0 ? (
                      <div className="text-[var(--atlas-text-secondary)]/90 truncate">
                        {dayReminders.length} rem
                      </div>
                    ) : null}
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {/* Right: Selected Date Detail & Reminders List */}
        <div className="lg:col-span-5 space-y-4">
          <div className="p-5 rounded-xl bg-[var(--atlas-surface-1)] border border-[var(--atlas-divider)] space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-[var(--atlas-divider)]">
              <div>
                <span className="text-[10px] font-mono font-bold text-[var(--atlas-text-secondary)] uppercase tracking-widest">
                  DAY LOG & SCHEDULE
                </span>
                <h3 className="text-base font-mono font-bold text-[var(--atlas-text-primary)] flex items-center gap-2">
                  <span>{selectedDateStr}</span>
                  {selectedDateBacklogs.length > 0 && (
                    <span className="text-[10px] bg-rose-950 text-rose-400 px-2 py-0.5 rounded border border-rose-800 font-bold uppercase flex items-center gap-1">
                      <AlertTriangle className="w-3 h-3 text-rose-400" />
                      <span>BACKLOG DETECTED</span>
                    </span>
                  )}
                </h3>
              </div>

              <button
                onClick={() => {
                  setRemDate(selectedDateStr);
                  setIsAddModalOpen(true);
                }}
                className="text-[10px] font-mono font-bold text-[var(--atlas-text-secondary)] hover:text-[var(--atlas-text-secondary)] border border-[var(--atlas-divider)] bg-[var(--atlas-surface-2)] px-2.5 py-1 rounded uppercase tracking-wider"
              >
                + ADD REMINDER
              </button>
            </div>

            {/* Backlog Alert Box for Selected Date */}
            {selectedDateBacklogs.length > 0 && (
              <div className="p-3.5 rounded-lg bg-rose-950/60 border border-rose-800/80 text-xs font-mono space-y-2">
                <div className="flex items-center gap-2 text-rose-300 font-bold uppercase text-[11px]">
                  <AlertTriangle className="w-4 h-4 text-rose-400 animate-pulse" />
                  <span>OVERDUE BACKLOG OBJECTIVES ({selectedDateBacklogs.length})</span>
                </div>
                <div className="space-y-1.5 pt-1">
                  {selectedDateBacklogs.map((bt) => (
                    <div
                      key={bt.id}
                      className="p-2 rounded bg-[var(--atlas-surface-1)] border border-rose-900/60 flex items-center justify-between gap-2"
                    >
                      <div className="truncate">
                        <div className="text-[var(--atlas-text-primary)] font-bold text-xs truncate">{bt.title}</div>
                        <div className="text-[10px] text-rose-400/90">
                          Due: {bt.dueDate} • [{bt.priority}] {bt.sector}
                        </div>
                      </div>
                      <span className="text-[9px] bg-rose-900 text-rose-200 px-2 py-0.5 rounded font-black uppercase shrink-0">
                        PENDING
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Reminders section for selected date */}
            <div className="space-y-2">
              <span className="text-[10px] font-mono font-bold text-[var(--atlas-text-secondary)] uppercase tracking-widest flex items-center gap-1.5">
                <Bell className="w-3.5 h-3.5 text-[var(--atlas-text-secondary)]" />
                <span>REMINDERS ({selectedDateReminders.length})</span>
              </span>

              {selectedDateReminders.length === 0 ? (
                <p className="text-xs font-mono text-[var(--atlas-text-muted)] py-2">
                  No reminders scheduled for this date.
                </p>
              ) : (
                <div className="space-y-2">
                  {selectedDateReminders.map((r) => {
                    const prj = projects.find((p) => p.id === r.projectId);
                    return (
                      <div
                        key={r.id}
                        className="p-3 rounded-lg bg-[var(--atlas-surface-2)] border border-[var(--atlas-divider)] flex items-start justify-between gap-3 text-xs font-mono"
                      >
                        <div className="flex items-start gap-2.5">
                          <button
                            onClick={() => onToggleReminder(r.id)}
                            className={`mt-0.5 text-[var(--atlas-text-muted)] hover:text-[var(--atlas-text-secondary)] cursor-pointer ${
                              r.completed ? 'text-[var(--atlas-text-secondary)]' : ''
                            }`}
                          >
                            <CheckCircle2 className="w-4 h-4" />
                          </button>
                          <div>
                            <div className={`font-bold ${r.completed ? 'line-through text-[var(--atlas-text-muted)]' : 'text-[var(--atlas-text-primary)]'}`}>
                              {r.title}
                            </div>
                            {r.time && (
                              <div className="text-[10px] text-[var(--atlas-text-secondary)] flex items-center gap-1 mt-0.5">
                                <Clock className="w-3 h-3" />
                                <span>{r.time}</span>
                              </div>
                            )}
                            {prj && (
                              <span
                                className="inline-block text-[9px] px-1.5 py-0.2 rounded border uppercase mt-1"
                                style={{ borderColor: `${prj.color}40`, color: prj.color }}
                              >
                                {prj.code}
                              </span>
                            )}
                          </div>
                        </div>

                        <button
                          onClick={() => onDeleteReminder(r.id)}
                          className="text-[var(--atlas-text-muted)] hover:text-red-400 transition-colors p-1 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Work Done & Focus Sessions */}
            <div className="space-y-2 pt-2 border-t border-[var(--atlas-divider)]">
              <span className="text-[10px] font-mono font-bold text-[var(--atlas-text-secondary)] uppercase tracking-widest flex items-center gap-1.5">
                <Zap className="w-3.5 h-3.5 text-[var(--atlas-text-secondary)]" />
                <span>WORK DONE / SPRINT LOGS ({selectedDateSessions.length})</span>
              </span>

              {selectedDateSessions.length === 0 ? (
                <p className="text-xs font-mono text-[var(--atlas-text-muted)] py-2">
                  No focus operations logged on this date.
                </p>
              ) : (
                <div className="space-y-2">
                  {selectedDateSessions.map((s) => (
                    <div
                      key={s.id}
                      className="p-2.5 rounded-lg bg-[var(--atlas-surface-2)] border border-[var(--atlas-divider)] text-xs font-mono flex items-center justify-between"
                    >
                      <div>
                        <span className="text-[var(--atlas-text-secondary)] font-bold">{s.unit}</span>
                        {s.taskTitle && (
                          <div className="text-[10px] text-[var(--atlas-text-secondary)] truncate max-w-xs">
                            {s.taskTitle}
                          </div>
                        )}
                      </div>
                      <span className="text-[10px] font-bold text-[var(--atlas-text-secondary)] bg-[var(--atlas-surface-1)] px-2 py-0.5 rounded border border-[var(--atlas-divider)]">
                        {s.durationMinutes} MIN
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Scheduled Tasks for date */}
            <div className="space-y-2 pt-2 border-t border-[var(--atlas-divider)]">
              <span className="text-[10px] font-mono font-bold text-[var(--atlas-text-secondary)] uppercase tracking-widest flex items-center gap-1.5">
                <FolderKanban className="w-3.5 h-3.5 text-amber-400" />
                <span>TASKS DUE / COMPLETED ({selectedDateTasks.length})</span>
              </span>

              {selectedDateTasks.length === 0 ? (
                <p className="text-xs font-mono text-[var(--atlas-text-muted)] py-2">
                  No tasks scheduled or completed on this date.
                </p>
              ) : (
                <div className="space-y-2">
                  {selectedDateTasks.map((t) => (
                    <div
                      key={t.id}
                      className="p-2.5 rounded-lg bg-[var(--atlas-surface-2)] border border-[var(--atlas-divider)] text-xs font-mono flex items-center justify-between gap-2"
                    >
                      <div className="truncate">
                        <span className={`font-bold ${t.completed ? 'line-through text-[var(--atlas-text-muted)]' : 'text-[var(--atlas-text-primary)]'}`}>
                          {t.title}
                        </span>
                        <div className="text-[10px] text-[var(--atlas-text-muted)]">
                          Priority {t.priority} • {t.sector}
                        </div>
                      </div>
                      <span
                        className={`text-[9px] font-bold px-2 py-0.5 rounded uppercase border shrink-0 ${
                          t.completed
                            ? 'bg-[var(--atlas-surface-2)] text-[var(--atlas-text-secondary)] border-[var(--atlas-divider)]'
                            : 'bg-amber-950 text-amber-400 border-amber-900'
                        }`}
                      >
                        {t.completed ? 'COMPLETED' : 'DUE TODAY'}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Set Reminder Modal */}
      {isAddModalOpen && (
        <div className="fixed inset-0 z-50 bg-[var(--atlas-surface-2)] backdrop-blur-sm flex items-center justify-center p-4">
          <form
            onSubmit={handleCreateReminder}
            className="bg-[var(--atlas-surface-1)] border border-[var(--atlas-divider)] rounded-xl max-w-md w-full p-6 space-y-4 font-mono"
          >
            <div className="flex items-center justify-between pb-3 border-b border-[var(--atlas-divider)]">
              <h3 className="text-sm font-bold text-[var(--atlas-text-secondary)] uppercase tracking-wider flex items-center gap-2">
                <Bell className="w-4 h-4 text-[var(--atlas-text-secondary)]" />
                <span>SCHEDULE REMINDER</span>
              </h3>
              <button
                type="button"
                onClick={() => setIsAddModalOpen(false)}
                className="text-[var(--atlas-text-muted)] hover:text-[var(--atlas-text-secondary)]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-3">
              <div>
                <label className="text-[10px] text-[var(--atlas-text-secondary)] uppercase font-bold">
                  REMINDER TITLE:
                </label>
                <input
                  type="text"
                  required
                  value={remTitle}
                  onChange={(e) => setRemTitle(e.target.value)}
                  placeholder="e.g. Deploy Security Vulnerability Patch"
                  className="w-full bg-[var(--atlas-surface-2)] border border-[var(--atlas-divider)] rounded px-3 py-2 text-xs text-[var(--atlas-text-primary)] focus:outline-none focus:border-[var(--atlas-divider)]"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-[10px] text-[var(--atlas-text-secondary)] uppercase font-bold">
                    DATE:
                  </label>
                  <input
                    type="date"
                    required
                    value={remDate}
                    onChange={(e) => setRemDate(e.target.value)}
                    className="w-full bg-[var(--atlas-surface-2)] border border-[var(--atlas-divider)] rounded px-3 py-2 text-xs text-[var(--atlas-text-primary)] focus:outline-none focus:border-[var(--atlas-divider)]"
                  />
                </div>

                <div>
                  <label className="text-[10px] text-[var(--atlas-text-secondary)] uppercase font-bold">
                    TIME:
                  </label>
                  <input
                    type="time"
                    value={remTime}
                    onChange={(e) => setRemTime(e.target.value)}
                    className="w-full bg-[var(--atlas-surface-2)] border border-[var(--atlas-divider)] rounded px-3 py-2 text-xs text-[var(--atlas-text-primary)] focus:outline-none focus:border-[var(--atlas-divider)]"
                  />
                </div>
              </div>

              <div>
                <label className="text-[10px] text-[var(--atlas-text-secondary)] uppercase font-bold">
                  ASSIGN TO PROJECT (OPTIONAL):
                </label>
                <select
                  value={remProject}
                  onChange={(e) => setRemProject(e.target.value)}
                  className="w-full bg-[var(--atlas-surface-2)] border border-[var(--atlas-divider)] rounded px-3 py-2 text-xs text-[var(--atlas-text-primary)] focus:outline-none focus:border-[var(--atlas-divider)]"
                >
                  <option value="">-- No Project --</option>
                  {projects.map((p) => (
                    <option key={p.id} value={p.id}>
                      [{p.code}] {p.name}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="text-[10px] text-[var(--atlas-text-secondary)] uppercase font-bold">
                  NOTES:
                </label>
                <textarea
                  rows={2}
                  value={remNotes}
                  onChange={(e) => setRemNotes(e.target.value)}
                  placeholder="Additional context or links..."
                  className="w-full bg-[var(--atlas-surface-2)] border border-[var(--atlas-divider)] rounded px-3 py-2 text-xs text-[var(--atlas-text-primary)] focus:outline-none focus:border-[var(--atlas-divider)]"
                />
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t border-[var(--atlas-divider)]">
              <button
                type="button"
                onClick={() => setIsAddModalOpen(false)}
                className="px-4 py-2 rounded bg-[var(--atlas-surface-3)] hover:bg-[var(--atlas-surface-3)] text-[var(--atlas-text-secondary)] text-xs uppercase font-bold"
              >
                CANCEL
              </button>
              <button
                type="submit"
                className="px-4 py-2 rounded bg-[var(--atlas-text-primary)] hover:bg-white text-[var(--atlas-bg)] text-xs uppercase font-bold"
              >
                SAVE REMINDER
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
