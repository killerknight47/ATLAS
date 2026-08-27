import React, { useState, useEffect } from 'react';
import { X, Folder, Target, Terminal, Tag, Trash2, Check } from 'lucide-react';
import { ProjectItem } from '../types/chatSessions';

interface ProjectModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSave: (project: Omit<ProjectItem, 'id' | 'createdAt' | 'updatedAt'>, existingId?: string) => void;
  onDelete?: (projectId: string) => void;
  initialProject?: ProjectItem | null;
}

const COLOR_OPTIONS: Array<{ id: ProjectItem['colorTag']; label: string; bgClass: string; borderClass: string; dotClass: string }> = [
  { id: 'white', label: 'Monochrome', bgClass: 'bg-white/10', borderClass: 'border-white/30', dotClass: 'bg-white' },
  { id: 'blue', label: 'Blue', bgClass: 'bg-blue-500/10', borderClass: 'border-blue-500/30', dotClass: 'bg-blue-400' },
  { id: 'emerald', label: 'Emerald', bgClass: 'bg-emerald-500/10', borderClass: 'border-emerald-500/30', dotClass: 'bg-emerald-400' },
  { id: 'amber', label: 'Amber', bgClass: 'bg-amber-500/10', borderClass: 'border-amber-500/30', dotClass: 'bg-amber-400' },
  { id: 'purple', label: 'Purple', bgClass: 'bg-purple-500/10', borderClass: 'border-purple-500/30', dotClass: 'bg-purple-400' },
  { id: 'rose', label: 'Rose', bgClass: 'bg-rose-500/10', borderClass: 'border-rose-500/30', dotClass: 'bg-rose-400' },
];

export function ProjectModal({
  isOpen,
  onClose,
  onSave,
  onDelete,
  initialProject,
}: ProjectModalProps) {
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [goal, setGoal] = useState('');
  const [customInstructions, setCustomInstructions] = useState('');
  const [colorTag, setColorTag] = useState<ProjectItem['colorTag']>('white');
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);

  useEffect(() => {
    if (initialProject) {
      setName(initialProject.name || '');
      setDescription(initialProject.description || '');
      setGoal(initialProject.goal || '');
      setCustomInstructions(initialProject.customInstructions || '');
      setColorTag(initialProject.colorTag || 'white');
    } else {
      setName('');
      setDescription('');
      setGoal('');
      setCustomInstructions('');
      setColorTag('white');
    }
    setShowDeleteConfirm(false);
  }, [initialProject, isOpen]);

  if (!isOpen) return null;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;

    onSave(
      {
        name: name.trim(),
        description: description.trim() || undefined,
        goal: goal.trim() || undefined,
        customInstructions: customInstructions.trim() || undefined,
        colorTag: colorTag || 'white',
      },
      initialProject?.id
    );
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/85 backdrop-blur-sm animate-in fade-in duration-150">
      <div
        className="bg-[#080808] border border-neutral-800 rounded-xl w-full max-w-md shadow-2xl overflow-hidden flex flex-col max-h-[90vh]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-5 py-3.5 border-b border-neutral-800 flex items-center justify-between bg-black">
          <div className="flex items-center space-x-2.5">
            <Folder className="w-4 h-4 text-white" />
            <div>
              <h2 className="text-xs font-mono uppercase tracking-wider text-white font-semibold">
                {initialProject ? 'Edit Project Workspace' : 'Create New Project'}
              </h2>
              <p className="text-[11px] text-neutral-400 font-mono">
                Group chats with shared goals & directives
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1 text-neutral-400 hover:text-white rounded hover:bg-neutral-900 transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Form Body */}
        <form onSubmit={handleSubmit} className="px-5 py-4 overflow-y-auto space-y-4 flex-1 text-xs font-mono">
          {/* Project Name */}
          <div className="space-y-1.5">
            <label className="block text-[11px] text-neutral-300 font-semibold uppercase tracking-wider">
              Project Name <span className="text-neutral-500">*</span>
            </label>
            <input
              type="text"
              required
              autoFocus
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Distributed Database Engine, AI Architecture..."
              className="w-full bg-[#050505] border border-neutral-800 rounded-lg px-3 py-2 text-xs text-white placeholder-neutral-600 focus:outline-none focus:border-white font-mono transition-colors"
            />
          </div>

          {/* Goal & Shared Values */}
          <div className="space-y-1.5">
            <div className="flex items-center space-x-1.5 text-[11px] text-neutral-300 font-semibold uppercase tracking-wider">
              <Target className="w-3.5 h-3.5 text-neutral-400" />
              <label>Goal & Shared Values</label>
            </div>
            <textarea
              rows={2}
              value={goal}
              onChange={(e) => setGoal(e.target.value)}
              placeholder="e.g. Target sub-20ms p99 latency, prioritize fault tolerance and high consistency..."
              className="w-full bg-[#050505] border border-neutral-800 rounded-lg px-3 py-2 text-xs text-white placeholder-neutral-600 focus:outline-none focus:border-white font-mono resize-none transition-colors"
            />
            <p className="text-[10px] text-neutral-500">
              Aligns all conversations grouped in this project toward common objectives.
            </p>
          </div>

          {/* Default Instructions / Context */}
          <div className="space-y-1.5">
            <div className="flex items-center space-x-1.5 text-[11px] text-neutral-300 font-semibold uppercase tracking-wider">
              <Terminal className="w-3.5 h-3.5 text-neutral-400" />
              <label>Default Project Constraints / Instructions</label>
            </div>
            <textarea
              rows={2}
              value={customInstructions}
              onChange={(e) => setCustomInstructions(e.target.value)}
              placeholder="e.g. Always structure solutions in TypeScript with mathematical proofs and zero dependencies..."
              className="w-full bg-[#050505] border border-neutral-800 rounded-lg px-3 py-2 text-xs text-white placeholder-neutral-600 focus:outline-none focus:border-white font-mono resize-none transition-colors"
            />
            <p className="text-[10px] text-neutral-500">
              Automatically pre-fills or influences queries created in this project workspace.
            </p>
          </div>

          {/* Color Tag / Identifier */}
          <div className="space-y-2 pt-1">
            <div className="flex items-center space-x-1.5 text-[11px] text-neutral-300 font-semibold uppercase tracking-wider">
              <Tag className="w-3.5 h-3.5 text-neutral-400" />
              <label>Color Accent</label>
            </div>
            <div className="flex flex-wrap gap-2">
              {COLOR_OPTIONS.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => setColorTag(c.id)}
                  className={`flex items-center space-x-1.5 px-2.5 py-1 rounded-md border text-[11px] transition-all cursor-pointer ${
                    colorTag === c.id
                      ? `${c.bgClass} ${c.borderClass} text-white font-semibold`
                      : 'bg-black border-neutral-800 text-neutral-400 hover:text-neutral-200'
                  }`}
                >
                  <span className={`w-2 h-2 rounded-full ${c.dotClass}`}></span>
                  <span>{c.label}</span>
                  {colorTag === c.id && <Check className="w-3 h-3 ml-1" />}
                </button>
              ))}
            </div>
          </div>

          {/* Delete Project Section if editing */}
          {initialProject && onDelete && (
            <div className="pt-3 border-t border-neutral-800">
              {!showDeleteConfirm ? (
                <button
                  type="button"
                  onClick={() => setShowDeleteConfirm(true)}
                  className="flex items-center space-x-1.5 text-red-400 hover:text-red-300 text-[11px] transition-colors cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Delete Project</span>
                </button>
              ) : (
                <div className="p-2.5 rounded bg-red-950/30 border border-red-900/60 space-y-2">
                  <p className="text-[11px] text-red-200">
                    Are you sure? Chats inside will be moved to general chats.
                  </p>
                  <div className="flex items-center space-x-2">
                    <button
                      type="button"
                      onClick={() => {
                        onDelete(initialProject.id);
                        onClose();
                      }}
                      className="px-2.5 py-1 rounded bg-red-600 hover:bg-red-500 text-white font-semibold text-[10px] uppercase tracking-wider cursor-pointer"
                    >
                      Confirm Delete
                    </button>
                    <button
                      type="button"
                      onClick={() => setShowDeleteConfirm(false)}
                      className="px-2.5 py-1 rounded border border-neutral-700 text-neutral-300 hover:text-white text-[10px] cursor-pointer"
                    >
                      Cancel
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Footer Actions */}
          <div className="pt-4 border-t border-neutral-800 flex items-center justify-end space-x-2">
            <button
              type="button"
              onClick={onClose}
              className="px-3 py-1.5 rounded border border-neutral-700 text-neutral-300 hover:text-white hover:border-neutral-500 text-xs transition-colors cursor-pointer font-mono"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={!name.trim()}
              className="px-4 py-1.5 rounded bg-white text-black font-semibold text-xs uppercase tracking-wider hover:bg-neutral-200 transition-colors cursor-pointer disabled:opacity-40 font-mono"
            >
              {initialProject ? 'Save Changes' : 'Create Project'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
