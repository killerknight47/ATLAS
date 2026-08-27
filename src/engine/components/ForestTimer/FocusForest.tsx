import React, { useState, useEffect, useRef } from 'react';
import { FocusSession, OperationUnit, Task } from '../../types';
import { soundEngine } from '../../lib/audioSynth';
import {
  Zap,
  Play,
  Pause,
  Clock,
  AlertTriangle,
  Volume2,
  X,
  Target,
  Shield,
  Radio,
  Crosshair,
  Award,
} from 'lucide-react';
import confetti from 'canvas-confetti';

interface FocusForestProps {
  sessions: FocusSession[];
  tasks: Task[];
  onCompleteSession: (session: Omit<FocusSession, 'id'>) => void;
  selectedTaskForTimer?: Task | null;
  onClearSelectedTaskForTimer?: () => void;
  onTimerTick?: (running: boolean, timeLeftStr: string) => void;
}

export const FocusForest: React.FC<FocusForestProps> = ({
  sessions,
  tasks,
  onCompleteSession,
  selectedTaskForTimer,
  onClearSelectedTaskForTimer,
  onTimerTick,
}) => {
  // Timer Settings
  const [durationMinutes, setDurationMinutes] = useState<number>(25);
  const [selectedUnit, setSelectedUnit] = useState<OperationUnit>('Delta Recon');
  const [associatedTaskId, setAssociatedTaskId] = useState<string>(
    selectedTaskForTimer ? selectedTaskForTimer.id : ''
  );

  useEffect(() => {
    if (selectedTaskForTimer) {
      setAssociatedTaskId(selectedTaskForTimer.id);
    }
  }, [selectedTaskForTimer]);

  // Timer Runtime State
  const [timeLeftSeconds, setTimeLeftSeconds] = useState<number>(25 * 60);
  const [isRunning, setIsRunning] = useState<boolean>(false);
  const [ambience, setAmbience] = useState<'off' | 'rain' | 'forest' | 'waves' | 'whitenoise'>('off');
  const [isAbandonModalOpen, setIsAbandonModalOpen] = useState<boolean>(false);

  const totalDurationSeconds = durationMinutes * 60;
  const progressPercent = Math.min(
    100,
    Math.max(0, Math.round(((totalDurationSeconds - timeLeftSeconds) / totalDurationSeconds) * 100))
  );

  const timerRef = useRef<any>(null);
  const targetEndTimeRef = useRef<number | null>(null);

  // Background-resilient Timer logic using Date.now() timestamp matching
  useEffect(() => {
    if (isRunning) {
      if (!targetEndTimeRef.current) {
        targetEndTimeRef.current = Date.now() + timeLeftSeconds * 1000;
      }

      const tick = () => {
        if (!targetEndTimeRef.current) return;
        const now = Date.now();
        const remaining = Math.max(0, Math.ceil((targetEndTimeRef.current - now) / 1000));
        setTimeLeftSeconds(remaining);

        if (remaining <= 0) {
          if (timerRef.current) clearInterval(timerRef.current);
          targetEndTimeRef.current = null;
          handleFinishTimerSuccess();
        }
      };

      tick();
      timerRef.current = setInterval(tick, 250);

      const handleVisibilityChange = () => {
        if (document.visibilityState === 'visible' && targetEndTimeRef.current) {
          tick();
        }
      };

      document.addEventListener('visibilitychange', handleVisibilityChange);

      return () => {
        if (timerRef.current) clearInterval(timerRef.current);
        document.removeEventListener('visibilitychange', handleVisibilityChange);
      };
    } else {
      targetEndTimeRef.current = null;
      if (timerRef.current) clearInterval(timerRef.current);
    }
  }, [isRunning]);

  const mins = Math.floor(timeLeftSeconds / 60);
  const secs = timeLeftSeconds % 60;
  const timeStr = `${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;

  useEffect(() => {
    if (onTimerTick) {
      onTimerTick(isRunning, timeStr);
    }
  }, [isRunning, timeStr]);

  const handleStartTimer = () => {
    targetEndTimeRef.current = Date.now() + timeLeftSeconds * 1000;
    setIsRunning(true);
    if (ambience !== 'off') {
      soundEngine.setAmbience(ambience);
    }
  };

  const handlePauseTimer = () => {
    targetEndTimeRef.current = null;
    setIsRunning(false);
    soundEngine.stopAmbience();
  };

  const handleFinishTimerSuccess = () => {
    setIsRunning(false);
    soundEngine.stopAmbience();
    soundEngine.playChime();

    confetti({
      particleCount: 80,
      spread: 70,
      origin: { y: 0.6 },
    });

    const linkedTask = tasks.find((t) => t.id === associatedTaskId);

    onCompleteSession({
      timestamp: new Date().toISOString(),
      durationMinutes,
      unit: selectedUnit,
      status: 'completed',
      taskTitle: linkedTask ? linkedTask.title : undefined,
      taskId: associatedTaskId || undefined,
      xpEarned: durationMinutes * 10,
    });

    setTimeLeftSeconds(durationMinutes * 60);
  };

  const handleAbandonTimer = () => {
    setIsRunning(false);
    soundEngine.stopAmbience();
    soundEngine.playGiveUpSound();

    const linkedTask = tasks.find((t) => t.id === associatedTaskId);

    onCompleteSession({
      timestamp: new Date().toISOString(),
      durationMinutes: Math.max(1, Math.floor((totalDurationSeconds - timeLeftSeconds) / 60)),
      unit: selectedUnit,
      status: 'abandoned',
      taskTitle: linkedTask ? linkedTask.title : undefined,
      taskId: associatedTaskId || undefined,
      xpEarned: 0,
    });

    setIsAbandonModalOpen(false);
    setTimeLeftSeconds(durationMinutes * 60);
  };

  const handleDurationChange = (newMins: number) => {
    if (isRunning) return;
    setDurationMinutes(newMins);
    setTimeLeftSeconds(newMins * 60);
  };

  const handleAmbienceChange = (mode: 'off' | 'rain' | 'forest' | 'waves' | 'whitenoise') => {
    setAmbience(mode);
    if (isRunning) {
      soundEngine.setAmbience(mode);
    }
  };

  return (
    <div className="space-y-6">
      {/* Top Banner */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-[var(--atlas-divider)] font-mono">
        <div>
          <h2 className="text-xl font-bold tracking-tight text-[var(--atlas-text-secondary)] flex items-center gap-2">
            <Zap className="w-5 h-5 text-[var(--atlas-text-secondary)]" />
            <span>OPERATIONAL SPRINT TIMER</span>
            <span className="text-[10px] font-bold text-[var(--atlas-text-secondary)] uppercase tracking-wider px-2 py-0.5 rounded bg-[var(--atlas-surface-2)] border border-[var(--atlas-divider)]">
              TACTICAL FOCUS
            </span>
          </h2>
          <p className="text-xs text-[var(--atlas-text-secondary)] mt-0.5">
            Lock into high-intensity focus blocks. Complete operational cycles to earn XP and advance rank.
          </p>
        </div>
      </div>

      {/* Main Grid: Timer Stage & Unit Selector */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 font-mono">
        {/* Left: Interactive Operation Stage */}
        <div className="lg:col-span-7 bg-[var(--atlas-surface-1)] border border-[var(--atlas-divider)] rounded-xl p-6 sm:p-8 space-y-6 flex flex-col items-center justify-between shadow-xl relative overflow-hidden">
          {/* Eyebrow Label */}
          <div className="w-full flex items-center justify-between z-10 border-b border-[var(--atlas-divider)] pb-3">
            <h3 className="text-xs font-bold text-[var(--atlas-text-secondary)] uppercase tracking-wider flex items-center gap-2">
              <Crosshair className="w-4 h-4 text-[var(--atlas-text-secondary)]" />
              <span>ACTIVE OPERATIONAL SPRINT</span>
            </h3>
            <span className="text-[10px] font-mono text-amber-400 font-bold uppercase tracking-wider bg-amber-500/10 px-2 py-0.5 rounded border border-amber-500/20">
              XP BOUNTY: +{durationMinutes * 10} XP
            </span>
          </div>

          {/* Linked Sector Task Selector */}
          <div className="w-full space-y-1 z-10">
            <div className="flex items-center justify-between">
              <label className="text-[10px] font-bold uppercase tracking-wider text-[var(--atlas-text-secondary)]">
                LINKED SECTOR OBJECTIVE:
              </label>
              {associatedTaskId && onClearSelectedTaskForTimer && (
                <button
                  onClick={onClearSelectedTaskForTimer}
                  className="text-[10px] font-bold text-[var(--atlas-text-muted)] hover:text-[var(--atlas-text-secondary)] uppercase tracking-wider"
                >
                  UNLINK
                </button>
              )}
            </div>
            <select
              value={associatedTaskId}
              onChange={(e) => setAssociatedTaskId(e.target.value)}
              disabled={isRunning}
              className="w-full bg-[var(--atlas-surface-2)] border border-[var(--atlas-divider)] text-[var(--atlas-text-primary)] text-xs font-bold rounded px-3 py-2 focus:outline-none focus:border-[var(--atlas-divider)] disabled:opacity-50"
            >
              <option value="">-- General Operational Focus (Unlinked) --</option>
              {tasks
                .filter((t) => !t.completed)
                .map((t) => (
                  <option key={t.id} value={t.id}>
                    [{t.priority}] {t.title} ({t.sector})
                  </option>
                ))}
            </select>
          </div>

          {/* Crosshair / Stage Graphic */}
          <div className="my-2 text-center space-y-3 z-10">
            <div className="relative w-32 h-32 mx-auto flex items-center justify-center">
              <Crosshair
                className={`w-28 h-28 text-[var(--atlas-text-secondary)] transition-all ${
                  isRunning ? 'animate-spin text-amber-400' : ''
                }`}
              />
              <div className="absolute font-bold text-xs text-[var(--atlas-text-primary)] uppercase tracking-wider font-mono">
                {progressPercent}%
              </div>
            </div>

            <div className="text-xs font-bold tracking-wider uppercase text-[var(--atlas-text-secondary)]">
              {isRunning
                ? `ENGAGED: ${selectedUnit} (${progressPercent}% EXECUTED)`
                : `UNIT READY: ${selectedUnit}`}
            </div>
          </div>

          {/* Digital Timer Display */}
          <div className="text-center space-y-1 z-10">
            <div className="text-7xl sm:text-8xl font-black tabular-nums tracking-tight text-[var(--atlas-text-primary)] font-mono">
              {timeStr}
            </div>
          </div>

          {/* Control Buttons */}
          <div className="flex items-center gap-4 z-10">
            {!isRunning ? (
              <button
                onClick={handleStartTimer}
                className="flex items-center gap-2 px-8 py-3 rounded-lg bg-[var(--atlas-text-primary)] hover:bg-white text-[var(--atlas-bg)] font-bold text-xs uppercase tracking-wider transition-all cursor-pointer active:scale-95 shadow-md"
              >
                <Play className="w-4 h-4 fill-[var(--atlas-bg)] text-[var(--atlas-bg)]" />
                <span>ENGAGE SPRINT</span>
              </button>
            ) : (
              <>
                <button
                  onClick={handlePauseTimer}
                  className="flex items-center gap-2 px-6 py-3 rounded-xl bg-amber-600 hover:bg-amber-500 text-white font-black text-xs uppercase tracking-widest shadow-lg transition-all cursor-pointer"
                >
                  <Pause className="w-4 h-4 fill-white" />
                  <span>PAUSE</span>
                </button>

                <button
                  onClick={() => setIsAbandonModalOpen(true)}
                  className="flex items-center gap-2 px-5 py-3 rounded-xl bg-[var(--atlas-surface-2)] hover:bg-[var(--atlas-surface-3)] text-red-400 hover:text-red-300 font-bold text-xs uppercase tracking-widest border border-[var(--atlas-divider)] transition-all cursor-pointer"
                >
                  <X className="w-4 h-4" />
                  <span>ABORT SPRINT</span>
                </button>
              </>
            )}
          </div>

          {/* Tactical Soundscape Mixer */}
          <div className="w-full pt-4 border-t border-[var(--atlas-divider)] flex flex-wrap items-center justify-between gap-3 text-xs z-10">
            <div className="flex items-center gap-2 text-[var(--atlas-text-secondary)] font-bold text-[10px] uppercase tracking-widest">
              <Radio className="w-4 h-4 text-[var(--atlas-text-secondary)]" />
              <span>TACTICAL COMMS / AUDIO:</span>
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              {(
                [
                  { id: 'off', label: 'SILENT' },
                  { id: 'rain', label: 'HEAVY RAIN' },
                  { id: 'forest', label: 'COMMS' },
                  { id: 'waves', label: 'CYBER HUM' },
                  { id: 'whitenoise', label: 'NOISE' },
                ] as const
              ).map((s) => (
                <button
                  key={s.id}
                  onClick={() => handleAmbienceChange(s.id)}
                  className={`px-3 py-1 rounded-lg text-[10px] font-black uppercase tracking-wider transition-all cursor-pointer ${
                    ambience === s.id
                      ? 'bg-[var(--atlas-text-primary)] text-[var(--atlas-bg)]'
                      : 'bg-[var(--atlas-surface-2)] text-[var(--atlas-text-secondary)] hover:text-[var(--atlas-text-primary)] border border-[var(--atlas-divider)]'
                  }`}
                >
                  {s.label}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Right: Duration & Operation Unit Selector */}
        <div className="lg:col-span-5 space-y-4">
          {/* Preset Duration Selector */}
          <div className="p-5 rounded-2xl bg-[var(--atlas-surface-1)] border border-[var(--atlas-divider)] space-y-3">
            <div className="text-[10px] font-black uppercase tracking-widest text-[var(--atlas-text-secondary)] flex items-center gap-1.5">
              <Clock className="w-4 h-4 text-[var(--atlas-text-secondary)]" />
              <span>DURATION BLOCK (MINUTES)</span>
            </div>
            <div className="grid grid-cols-4 gap-2">
              {[15, 25, 45, 60].map((m) => (
                <button
                  key={m}
                  onClick={() => handleDurationChange(m)}
                  disabled={isRunning}
                  className={`py-2.5 rounded-xl text-sm font-black tracking-tight transition-all cursor-pointer disabled:opacity-50 ${
                    durationMinutes === m
                      ? 'bg-[var(--atlas-text-primary)] text-[var(--atlas-bg)]-md'
                      : 'bg-[var(--atlas-surface-2)] text-[var(--atlas-text-secondary)] hover:bg-[var(--atlas-surface-3)] border border-[var(--atlas-divider)]'
                  }`}
                >
                  {m}M
                </button>
              ))}
            </div>
          </div>

          {/* Operation Unit Selector */}
          <div className="p-5 rounded-2xl bg-[var(--atlas-surface-1)] border border-[var(--atlas-divider)] space-y-3">
            <div className="text-[10px] font-black uppercase tracking-widest text-[var(--atlas-text-secondary)] flex items-center gap-1.5">
              <Shield className="w-4 h-4 text-[var(--atlas-text-secondary)]" />
              <span>DEPLOYMENT UNIT MODULE</span>
            </div>

            <div className="grid grid-cols-1 gap-2 max-h-72 overflow-y-auto pr-1">
              {(
                [
                  'Delta Recon',
                  'Iron Sentinel',
                  'Apex Strike',
                  'Stealth Protocol',
                  'Vanguard Assault',
                  'Cyber Recon',
                ] as OperationUnit[]
              ).map((unit) => {
                const isSelected = selectedUnit === unit;

                return (
                  <button
                    key={unit}
                    onClick={() => !isRunning && setSelectedUnit(unit)}
                    disabled={isRunning}
                    className={`p-3 rounded-xl border text-left transition-all cursor-pointer disabled:opacity-50 flex items-center justify-between ${
                      isSelected
                        ? 'bg-[var(--atlas-active)] border-[var(--atlas-divider)] text-[var(--atlas-text-primary)] font-bold'
                        : 'bg-[var(--atlas-surface-2)] border-[var(--atlas-divider)] text-[var(--atlas-text-secondary)] hover:border-[var(--atlas-divider)]'
                    }`}
                  >
                    <div className="flex items-center gap-2.5">
                      <Target className="w-4 h-4 text-[var(--atlas-text-secondary)] shrink-0" />
                      <div className="text-xs font-black tracking-tight uppercase">{unit}</div>
                    </div>
                    {isSelected && (
                      <span className="text-[9px] font-black uppercase tracking-widest px-2 py-0.5 rounded bg-[var(--atlas-surface-2)] text-[var(--atlas-text-secondary)] border border-[var(--atlas-divider)]">
                        ACTIVE
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      </div>

      {/* Operational Logs / History Gallery */}
      <div className="p-6 rounded-2xl bg-[var(--atlas-surface-1)] border border-[var(--atlas-divider)] space-y-4">
        <div className="flex items-center justify-between">
          <h3 className="font-black text-xs uppercase tracking-widest text-[var(--atlas-text-primary)] flex items-center gap-2">
            <Award className="w-4 h-4 text-amber-400" />
            <span>DELETED & FULFILLED OPERATIONAL SPRINTS ({sessions.filter((s) => s.status === 'completed').length} Sprints)</span>
          </h3>
        </div>

        {sessions.length === 0 ? (
          <div className="text-center py-8 text-[var(--atlas-text-muted)] text-xs font-bold uppercase tracking-widest">
            No active operational logs registered yet. Engage a focus sprint above!
          </div>
        ) : (
          <div className="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-6 lg:grid-cols-8 gap-3">
            {sessions.map((s) => (
              <div
                key={s.id}
                className={`p-3 rounded-2xl border text-center space-y-1.5 transition-all ${
                  s.status === 'completed'
                    ? 'bg-[var(--atlas-surface-2)] border-[var(--atlas-divider)] hover:border-[var(--atlas-text-muted)]'
                    : 'bg-[var(--atlas-surface-2)]/40 border-red-500/20 opacity-60'
                }`}
              >
                <Zap
                  className={`w-6 h-6 mx-auto ${
                    s.status === 'completed' ? 'text-[var(--atlas-text-secondary)]' : 'text-red-400'
                  }`}
                />
                <div className="text-[10px] font-black text-[var(--atlas-text-primary)] truncate uppercase">
                  {s.unit}
                </div>
                <div className="text-[10px] text-[var(--atlas-text-secondary)] font-mono font-bold">
                  {s.durationMinutes}m
                </div>
                <div className="text-[9px] text-[var(--atlas-text-muted)] font-mono">
                  {new Date(s.timestamp).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Abort Warning Modal */}
      {isAbandonModalOpen && (
        <div className="fixed inset-0 z-50 bg-[var(--atlas-surface-2)] backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-[var(--atlas-surface-1)] border border-[var(--atlas-divider)] rounded-2xl max-w-sm w-full p-6 text-center space-y-4">
            <AlertTriangle className="w-12 h-12 text-red-500 mx-auto" />
            <h3 className="font-black text-[var(--atlas-text-primary)] text-sm uppercase tracking-widest">
              Abort Operational Sprint?
            </h3>
            <p className="text-xs text-[var(--atlas-text-secondary)] font-medium">
              Aborting now will void combat XP for this session and record a failed mission log. Confirm abort?
            </p>
            <div className="flex items-center justify-center gap-3 pt-2">
              <button
                onClick={() => setIsAbandonModalOpen(false)}
                className="px-4 py-2 rounded-xl bg-[var(--atlas-surface-3)] hover:bg-[var(--atlas-surface-3)] text-[var(--atlas-text-primary)] text-xs font-bold uppercase tracking-wider cursor-pointer"
              >
                Resume Sprint
              </button>
              <button
                onClick={handleAbandonTimer}
                className="px-4 py-2 rounded-xl bg-red-600 hover:bg-red-500 text-white text-xs font-black uppercase tracking-widest cursor-pointer"
              >
                Abort Mission
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
