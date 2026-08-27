import { BrainCircuit } from 'lucide-react';

export type DmlMode = 'off' | 'auto' | 'on';

interface DmlModeToggleProps {
  mode: DmlMode;
  onChange: (mode: DmlMode) => void;
  disabled?: boolean;
}

const NEXT: Record<DmlMode, DmlMode> = { off: 'auto', auto: 'on', on: 'off' };

const LABEL: Record<DmlMode, string> = {
  off: 'DML',
  auto: 'DML · AUTO',
  on: 'DML · ON',
};

const TITLE: Record<DmlMode, string> = {
  off: 'DML off — messages go to the MoE swarm. Click for auto goal detection.',
  auto: 'DML auto — goal-like directives (add/fix/write/create/…) route to the Decision-Making Layer.',
  on: 'DML on — every message is executed as a DML goal. Click to disable.',
};

export function DmlModeToggle({ mode, onChange, disabled }: DmlModeToggleProps) {
  const active = mode !== 'off';
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={() => onChange(NEXT[mode])}
      title={TITLE[mode]}
      className={`flex items-center space-x-1.5 px-1.5 py-0.5 rounded-[var(--radius-control)] transition-colors cursor-pointer disabled:opacity-40 ${
        active
          ? 'bg-[var(--atlas-active)] text-[var(--atlas-text-primary)]'
          : 'hover:bg-[var(--atlas-hover)] text-[var(--atlas-text-muted)] hover:text-[var(--atlas-text-primary)]'
      }`}
    >
      <BrainCircuit className={`w-3 h-3 ${active ? 'text-white' : ''}`} />
      <span className={active ? 'font-semibold tracking-wider' : ''}>{LABEL[mode]}</span>
    </button>
  );
}
