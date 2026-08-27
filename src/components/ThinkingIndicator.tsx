import React, { useState, useEffect } from 'react';
import { Clock } from 'lucide-react';
import { AtlasStar } from './AtlasStar';

interface ThinkingIndicatorProps {
  startTime: number;
}

export function ThinkingIndicator({ startTime }: ThinkingIndicatorProps) {
  const [elapsedMs, setElapsedMs] = useState(0);

  useEffect(() => {
    const interval = setInterval(() => {
      setElapsedMs(Date.now() - startTime);
    }, 50);
    return () => clearInterval(interval);
  }, [startTime]);

  const elapsedSec = (elapsedMs / 1000).toFixed(1);

  // Status message based on elapsed duration
  let stageText = 'Zenith routing & DAG graph construction';
  if (elapsedMs > 2500) {
    stageText = 'Synthesizing verified consensus';
  } else if (elapsedMs > 1500) {
    stageText = 'Evaluating specialist outputs & claims';
  } else if (elapsedMs > 750) {
    stageText = 'Executing specialist swarm across provider pool';
  }

  return (
    <div className="flex justify-start mb-7 w-full animate-in fade-in duration-150">
      <div className="max-w-md w-full space-y-2.5">
        <div className="flex items-center justify-between">
          <div className="flex items-center space-x-2.5">
            {/* Iridescent ATLAS star — non-repeating hue cycle + luminance breathing */}
            <AtlasStar size={22} animated />
            <span className="text-[10px] font-mono tracking-widest uppercase text-[var(--atlas-text-secondary)] font-medium">
              Thinking
            </span>
          </div>

          <div className="flex items-center space-x-1.5 text-[10px] font-mono text-[var(--atlas-text-muted)]">
            <Clock className="w-3 h-3" />
            <span>{elapsedSec}s</span>
          </div>
        </div>

        {/* Minimal status row — machine metadata in restrained monospace */}
        <div className="flex items-center justify-between text-[11px] text-[var(--atlas-text-muted)] font-mono">
          <span className="truncate">{stageText}</span>
          <div className="flex space-x-1 pl-2 shrink-0">
            <span className="w-1 h-1 rounded-full bg-[var(--atlas-text-muted)] animate-pulse"></span>
            <span className="w-1 h-1 rounded-full bg-[var(--atlas-text-muted)] animate-pulse delay-100"></span>
            <span className="w-1 h-1 rounded-full bg-[var(--atlas-text-muted)] animate-pulse delay-200"></span>
          </div>
        </div>

        {/* Crisp Monochromatic Progress Line */}
        <div className="w-full bg-[var(--atlas-surface-2)] h-0.5 rounded-full overflow-hidden">
          <div className="bg-white/70 h-full rounded-full animate-pulse w-2/3"></div>
        </div>
      </div>
    </div>
  );
}
