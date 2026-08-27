import React, { useState } from 'react';
import { Project, Task, FocusSession } from '../../types';
import {
  FolderKanban,
  Plus,
  CheckCircle2,
  Clock,
  Zap,
  Tag,
  Trash2,
  X,
  Target,
  ChevronRight,
  Filter,
} from 'lucide-react';

interface ProjectManagerProps {
  projects: Project[];
  tasks: Task[];
  sessions: FocusSession[];
  onAddProject: (project: Omit<Project, 'id' | 'createdAt' | 'status'>) => void;
  onDeleteProject: (id: string) => void;
  onSelectProjectFilter?: (projectId: string | null) => void;
  /** Host ACE chat projects this Engine project can be linked to. */
  aceProjects?: { id: string; name: string }[];
  onLinkAceProject?: (projectId: string, aceProjectId: string | null) => void;
}

export const ProjectManager: React.FC<ProjectManagerProps> = ({
  projects,
  tasks,
  sessions,
  onAddProject,
  onDeleteProject,
  aceProjects,
  onLinkAceProject,
}) => {
  const [selectedProjectId, setSelectedProjectId] = useState<string | null>(
    projects.length > 0 ? projects[0].id : null
  );

  const [isCreateModalOpen, setIsCreateModalOpen] = useState(false);

  // New Project Form State
  const [name, setName] = useState('');
  const [code, setCode] = useState('');
  const [description, setDescription] = useState('');
  const [color, setColor] = useState('#10b981');
  const [deadline, setDeadline] = useState('');

  const colorOptions = [
    { label: 'Phosphor Green', value: '#10b981' },
    { label: 'Cyber Cyan', value: '#06b6d4' },
    { label: 'Tactical Amber', value: '#f59e0b' },
    { label: 'Radar Emerald', value: '#22c55e' },
    { label: 'Signal Violet', value: '#a855f7' },
    { label: 'Crimson Red', value: '#ef4444' },
  ];

  const handleCreateProject = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;

    const generatedCode = code.trim().toUpperCase() || `PRJ-${name.slice(0, 3).toUpperCase()}`;

    onAddProject({
      name: name.trim(),
      code: generatedCode,
      description: description.trim() || undefined,
      color,
      deadline: deadline || undefined,
    });

    setName('');
    setCode('');
    setDescription('');
    setDeadline('');
    setIsCreateModalOpen(false);
  };

  const selectedProject = projects.find((p) => p.id === selectedProjectId);

  // Tasks for selected project
  const projectTasks = tasks.filter((t) => t.projectId === selectedProjectId);
  const completedTasksCount = projectTasks.filter((t) => t.completed).length;
  const taskProgressPercent = projectTasks.length
    ? Math.round((completedTasksCount / projectTasks.length) * 100)
    : 0;

  return (
    <div className="space-y-6 font-mono">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-[var(--atlas-divider)]">
        <div>
          <h2 className="text-xl font-bold tracking-tight text-[var(--atlas-text-secondary)] flex items-center gap-2">
            <FolderKanban className="w-5 h-5 text-[var(--atlas-text-secondary)]" />
            <span>PROJECT MANAGEMENT SYSTEM</span>
            <span className="text-[10px] text-[var(--atlas-text-secondary)] border border-[var(--atlas-divider)] bg-[var(--atlas-surface-2)] px-2 py-0.5 rounded">
              {projects.length} ACTIVE PROJECTS
            </span>
          </h2>
          <p className="text-xs text-[var(--atlas-text-secondary)] mt-0.5">
            Organize tasks, focus sessions, and deadlines across multiple independent projects.
          </p>
        </div>

        <button
          onClick={() => setIsCreateModalOpen(true)}
          className="flex items-center gap-2 px-4 py-2 rounded-lg bg-[var(--atlas-text-primary)] hover:bg-white text-[var(--atlas-bg)] font-bold text-xs uppercase tracking-wider transition-all cursor-pointer shadow-md"
        >
          <Plus className="w-4 h-4" />
          <span>NEW PROJECT</span>
        </button>
      </div>

      {/* Projects Overview Cards */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        {projects.map((p) => {
          const pTasks = tasks.filter((t) => t.projectId === p.id);
          const pDone = pTasks.filter((t) => t.completed).length;
          const pct = pTasks.length ? Math.round((pDone / pTasks.length) * 100) : 0;
          const isSelected = p.id === selectedProjectId;

          return (
            <div
              key={p.id}
              onClick={() => setSelectedProjectId(p.id)}
              className={`p-4 rounded-xl border transition-all cursor-pointer space-y-3 relative ${
                isSelected
                  ? 'bg-[var(--atlas-surface-1)] border-[var(--atlas-divider)] ring-1 ring-[var(--atlas-divider)] shadow-lg'
                  : 'bg-[var(--atlas-surface-2)] border-[var(--atlas-divider)] hover:border-[var(--atlas-divider)]'
              }`}
            >
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-center gap-2 truncate">
                  <div
                    className="w-3 h-3 rounded-full shrink-0"
                    style={{ backgroundColor: p.color }}
                  />
                  <div className="font-bold text-sm text-[var(--atlas-text-primary)] truncate">
                    {p.name}
                  </div>
                </div>

                <span
                  className="text-[9px] font-bold px-1.5 py-0.5 rounded border uppercase shrink-0"
                  style={{ borderColor: `${p.color}40`, color: p.color }}
                >
                  {p.code}
                </span>
              </div>

              {p.description && (
                <p className="text-xs text-[var(--atlas-text-secondary)] line-clamp-2">
                  {p.description}
                </p>
              )}

              {/* Progress */}
              <div className="space-y-1 pt-1">
                <div className="flex justify-between text-[10px] text-[var(--atlas-text-secondary)]">
                  <span>COMPLETION</span>
                  <span>{pDone} / {pTasks.length} ({pct}%)</span>
                </div>
                <div className="w-full h-1.5 rounded-full bg-[var(--atlas-surface-3)] overflow-hidden">
                  <div
                    className="h-full rounded-full transition-all duration-300"
                    style={{
                      width: `${pct}%`,
                      backgroundColor: p.color,
                    }}
                  />
                </div>
              </div>

              {p.deadline && (
                <div className="text-[10px] text-[var(--atlas-text-muted)] flex items-center gap-1 pt-1 border-t border-[var(--atlas-divider)]">
                  <Clock className="w-3 h-3 text-amber-400" />
                  <span>DEADLINE: {p.deadline}</span>
                </div>
              )}
            </div>
          );
        })}
      </div>

      {/* Selected Project Detail Breakdown */}
      {selectedProject ? (
        <div className="p-6 rounded-xl bg-[var(--atlas-surface-1)] border border-[var(--atlas-divider)] space-y-6">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-[var(--atlas-divider)]">
            <div className="flex items-center gap-3">
              <div
                className="w-4 h-4 rounded-full"
                style={{ backgroundColor: selectedProject.color }}
              />
              <div>
                <h3 className="text-lg font-bold text-[var(--atlas-text-primary)] flex items-center gap-2">
                  <span>{selectedProject.name}</span>
                  <span
                    className="text-[10px] px-2 py-0.5 rounded border uppercase"
                    style={{ borderColor: `${selectedProject.color}40`, color: selectedProject.color }}
                  >
                    {selectedProject.code}
                  </span>
                </h3>
                {selectedProject.description && (
                  <p className="text-xs text-[var(--atlas-text-secondary)] mt-0.5">
                    {selectedProject.description}
                  </p>
                )}
              </div>
            </div>

            <div className="flex items-center gap-2">
            {aceProjects && onLinkAceProject && (
              <select
                value={selectedProject.aceProjectId ?? ''}
                onChange={(e) => onLinkAceProject(selectedProject.id, e.target.value || null)}
                title="Link to an ACE chat project — chats in that project can use this project's task data"
                className="px-2 py-1.5 rounded bg-[var(--atlas-surface-2)] border border-[var(--atlas-divider)] text-[var(--atlas-text-secondary)] text-[11px] font-mono outline-none cursor-pointer"
              >
                <option value="">Not linked to ACE project</option>
                {aceProjects.map((ap) => (
                  <option key={ap.id} value={ap.id}>ACE: {ap.name}</option>
                ))}
              </select>
            )}
            <button
              onClick={() => {
                if (confirm(`Delete project "${selectedProject.name}"?`)) {
                  onDeleteProject(selectedProject.id);
                  setSelectedProjectId(projects.find((p) => p.id !== selectedProject.id)?.id || null);
                }
              }}
              className="text-[var(--atlas-text-muted)] hover:text-red-400 text-xs flex items-center gap-1 border border-[var(--atlas-divider)] px-3 py-1.5 rounded bg-[var(--atlas-surface-2)] cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>DELETE PROJECT</span>
            </button>
            </div>
          </div>

          {/* Project Tasks */}
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <h4 className="text-xs font-bold text-[var(--atlas-text-secondary)] uppercase tracking-wider flex items-center gap-2">
                <Target className="w-4 h-4 text-[var(--atlas-text-secondary)]" />
                <span>PROJECT TASKS ({projectTasks.length})</span>
              </h4>
              <span className="text-xs text-[var(--atlas-text-secondary)]">
                {completedTasksCount} of {projectTasks.length} Completed
              </span>
            </div>

            {projectTasks.length === 0 ? (
              <div className="text-center py-8 text-[var(--atlas-text-muted)] text-xs border border-dashed border-[var(--atlas-divider)] rounded-lg">
                No tasks assigned to this project yet. Assign tasks in the Task Manager tab.
              </div>
            ) : (
              <div className="space-y-2">
                {projectTasks.map((t) => (
                  <div
                    key={t.id}
                    className="p-3 rounded-lg bg-[var(--atlas-surface-2)] border border-[var(--atlas-divider)] flex items-center justify-between gap-3 text-xs"
                  >
                    <div className="flex items-center gap-3">
                      <CheckCircle2
                        className={`w-4 h-4 ${
                          t.completed ? 'text-[var(--atlas-text-secondary)]' : 'text-[var(--atlas-text-muted)]'
                        }`}
                      />
                      <div>
                        <div
                          className={`font-bold ${
                            t.completed ? 'line-through text-[var(--atlas-text-muted)]' : 'text-[var(--atlas-text-primary)]'
                          }`}
                        >
                          {t.title}
                        </div>
                        <div className="text-[10px] text-[var(--atlas-text-muted)] flex items-center gap-2">
                          <span>Priority: {t.priority}</span>
                          <span>•</span>
                          <span>{t.sector}</span>
                        </div>
                      </div>
                    </div>

                    <span
                      className={`text-[9px] font-bold px-2 py-0.5 rounded border uppercase ${
                        t.completed
                          ? 'bg-[var(--atlas-surface-2)] text-[var(--atlas-text-secondary)] border-[var(--atlas-divider)]'
                          : 'bg-[var(--atlas-surface-1)] text-[var(--atlas-text-secondary)] border-[var(--atlas-divider)]'
                      }`}
                    >
                      {t.status}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      ) : (
        <div className="text-center py-12 text-[var(--atlas-text-muted)] text-xs">
          Select or create a project to view its roadmap and details.
        </div>
      )}

      {/* Create Project Modal */}
      {isCreateModalOpen && (
        <div className="fixed inset-0 z-50 bg-[var(--atlas-surface-2)] backdrop-blur-sm flex items-center justify-center p-4">
          <form
            onSubmit={handleCreateProject}
            className="bg-[var(--atlas-surface-1)] border border-[var(--atlas-divider)] rounded-xl max-w-md w-full p-6 space-y-4"
          >
            <div className="flex items-center justify-between pb-3 border-b border-[var(--atlas-divider)]">
              <h3 className="text-sm font-bold text-[var(--atlas-text-secondary)] uppercase tracking-wider flex items-center gap-2">
                <FolderKanban className="w-4 h-4 text-[var(--atlas-text-secondary)]" />
                <span>CREATE NEW PROJECT</span>
              </h3>
              <button
                type="button"
                onClick={() => setIsCreateModalOpen(false)}
                className="text-[var(--atlas-text-muted)] hover:text-[var(--atlas-text-secondary)]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-3">
              <div>
                <label className="text-[10px] text-[var(--atlas-text-secondary)] uppercase font-bold">
                  PROJECT NAME:
                </label>
                <input
                  type="text"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="e.g. Apollo Infrastructure Upgrade"
                  className="w-full bg-[var(--atlas-surface-2)] border border-[var(--atlas-divider)] rounded px-3 py-2 text-xs text-[var(--atlas-text-primary)] focus:outline-none focus:border-[var(--atlas-divider)]"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-[10px] text-[var(--atlas-text-secondary)] uppercase font-bold">
                    CODE / TAG:
                  </label>
                  <input
                    type="text"
                    value={code}
                    onChange={(e) => setCode(e.target.value)}
                    placeholder="e.g. PRJ-APOLLO"
                    className="w-full bg-[var(--atlas-surface-2)] border border-[var(--atlas-divider)] rounded px-3 py-2 text-xs text-[var(--atlas-text-primary)] focus:outline-none focus:border-[var(--atlas-divider)]"
                  />
                </div>

                <div>
                  <label className="text-[10px] text-[var(--atlas-text-secondary)] uppercase font-bold">
                    DEADLINE:
                  </label>
                  <input
                    type="date"
                    value={deadline}
                    onChange={(e) => setDeadline(e.target.value)}
                    className="w-full bg-[var(--atlas-surface-2)] border border-[var(--atlas-divider)] rounded px-3 py-2 text-xs text-[var(--atlas-text-primary)] focus:outline-none focus:border-[var(--atlas-divider)]"
                  />
                </div>
              </div>

              <div>
                <label className="text-[10px] text-[var(--atlas-text-secondary)] uppercase font-bold">
                  COLOR TAG:
                </label>
                <div className="flex items-center gap-2 pt-1">
                  {colorOptions.map((c) => (
                    <button
                      key={c.value}
                      type="button"
                      onClick={() => setColor(c.value)}
                      className={`w-6 h-6 rounded-full border-2 transition-all cursor-pointer ${
                        color === c.value ? 'border-white scale-110' : 'border-transparent'
                      }`}
                      style={{ backgroundColor: c.value }}
                      title={c.label}
                    />
                  ))}
                </div>
              </div>

              <div>
                <label className="text-[10px] text-[var(--atlas-text-secondary)] uppercase font-bold">
                  DESCRIPTION / SCOPE:
                </label>
                <textarea
                  rows={2}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="Brief project goals and deliverables..."
                  className="w-full bg-[var(--atlas-surface-2)] border border-[var(--atlas-divider)] rounded px-3 py-2 text-xs text-[var(--atlas-text-primary)] focus:outline-none focus:border-[var(--atlas-divider)]"
                />
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t border-[var(--atlas-divider)]">
              <button
                type="button"
                onClick={() => setIsCreateModalOpen(false)}
                className="px-4 py-2 rounded bg-[var(--atlas-surface-3)] hover:bg-[var(--atlas-surface-3)] text-[var(--atlas-text-secondary)] text-xs uppercase font-bold"
              >
                CANCEL
              </button>
              <button
                type="submit"
                className="px-4 py-2 rounded bg-[var(--atlas-text-primary)] hover:bg-white text-[var(--atlas-bg)] text-xs uppercase font-bold"
              >
                CREATE PROJECT
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
