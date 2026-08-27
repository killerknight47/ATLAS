import React, { useState, useMemo } from 'react';
import {
  Plus,
  MessageSquare,
  Folder,
  FolderPlus,
  MoreVertical,
  Edit2,
  Trash2,
  FolderInput,
  ChevronDown,
  ChevronRight,
  PanelLeftClose,
  PanelLeft,
  Settings,
  LogOut,
  Target,
  Sparkles,
  Layers,
  X,
  Check,
  Clock,
  Cpu,
} from 'lucide-react';
import { ProjectItem, ChatSession } from '../types/chatSessions';
import { User } from 'firebase/auth';
import { AtlasStar } from './AtlasStar';

interface SidebarProps {
  isOpen: boolean;
  onToggle: () => void;
  sessions: ChatSession[];
  activeSessionId: string | null;
  onSelectSession: (id: string) => void;
  onNewChat: (projectId?: string | null) => void;
  onRenameSession: (id: string, newTitle: string) => void;
  onDeleteSession: (id: string) => void;
  projects: ProjectItem[];
  onCreateProject: () => void;
  onEditProject: (project: ProjectItem) => void;
  onDeleteProject: (projectId: string) => void;
  onMoveChat: (chat: ChatSession) => void;
  onOpenSettings: () => void;
  onSignOut: () => void;
  currentUser: User | null;
  activeProjectId?: string | null;
  onSelectProjectFilter?: (projectId: string | null) => void;
  currentView: 'chat' | 'automations' | 'engine';
  onSelectView: (view: 'chat' | 'automations' | 'engine') => void;
}

export function Sidebar({
  isOpen,
  onToggle,
  sessions,
  activeSessionId,
  onSelectSession,
  onNewChat,
  onRenameSession,
  onDeleteSession,
  projects,
  onCreateProject,
  onEditProject,
  onDeleteProject,
  onMoveChat,
  onOpenSettings,
  onSignOut,
  currentUser,
  activeProjectId,
  onSelectProjectFilter,
  currentView,
  onSelectView,
}: SidebarProps) {
  const [editingSessionId, setEditingSessionId] = useState<string | null>(null);
  const [editTitleInput, setEditTitleInput] = useState('');
  const [openMenuSessionId, setOpenMenuSessionId] = useState<string | null>(null);
  const [openMenuProjectId, setOpenMenuProjectId] = useState<string | null>(null);
  const [expandedProjects, setExpandedProjects] = useState<Record<string, boolean>>({});

  const toggleProjectExpand = (projId: string) => {
    setExpandedProjects((prev) => ({ ...prev, [projId]: !prev[projId] }));
  };

  const filteredSessions = sessions;

  // Project map for quick badge lookups
  const projectMap = useMemo(() => {
    const map = new Map<string, ProjectItem>();
    projects.forEach((p) => map.set(p.id, p));
    return map;
  }, [projects]);

  // Ungrouped / standalone chats
  const ungroupedSessions = useMemo(() => {
    return filteredSessions.filter((s) => !s.projectId);
  }, [filteredSessions]);

  // Start inline rename
  const handleStartRename = (s: ChatSession, e: React.MouseEvent) => {
    e.stopPropagation();
    setEditingSessionId(s.id);
    setEditTitleInput(s.title);
    setOpenMenuSessionId(null);
  };

  const handleSaveRename = (id: string) => {
    if (editTitleInput.trim()) {
      onRenameSession(id, editTitleInput.trim());
    }
    setEditingSessionId(null);
  };

  return (
    <>
      {/* Mobile Backdrop */}
      {isOpen && (
        <div
          className="fixed inset-0 bg-black/70 backdrop-blur-xs z-40 md:hidden"
          onClick={onToggle}
        />
      )}

      {/* Sidebar Container — a navigation plane, not a stack of containers */}
      <aside
        className={`fixed md:static inset-y-0 left-0 z-40 flex flex-col w-72 bg-[var(--atlas-surface-1)] transition-all duration-200 ease-in-out font-mono text-xs select-none ${
          isOpen ? 'translate-x-0' : '-translate-x-full md:w-0 md:overflow-hidden'
        }`}
      >
        {/* Top Header: Logo, New Chat & Close */}
        <div className="p-3 flex items-center justify-between shrink-0">
          <div className="flex items-center space-x-2">
            <AtlasStar size={16} />
            <span className="font-bold tracking-widest text-[var(--atlas-text-primary)] uppercase text-xs">Atlas</span>
            <span className="text-[10px] text-[var(--atlas-text-muted)] font-mono">Workspace</span>
          </div>

          <div className="flex items-center space-x-1">
            <button
              onClick={onToggle}
              title="Close Sidebar"
              className="p-1.5 rounded-[var(--radius-control)] text-[var(--atlas-text-muted)] hover:text-[var(--atlas-text-primary)] hover:bg-[var(--atlas-hover)] transition-colors cursor-pointer"
            >
              <PanelLeftClose className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Primary Action: New Chat Button */}
        <div className="p-3 space-y-2 shrink-0">
          <button
            onClick={() => onNewChat(activeProjectId || null)}
            className="w-full flex items-center justify-between px-3 py-2 rounded-[var(--radius-control)] bg-[var(--atlas-surface-2)] hover:bg-[var(--atlas-hover)] text-[var(--atlas-text-primary)] font-medium transition-colors cursor-pointer group"
          >
            <div className="flex items-center space-x-2">
              <Plus className="w-4 h-4 text-[var(--atlas-text-primary)] group-hover:rotate-90 transition-transform duration-150" />
              <span className="text-xs font-semibold">New Chat</span>
            </div>
            <span className="text-[10px] text-[var(--atlas-text-muted)] font-mono">⌘N</span>
          </button>

        </div>

        {/* Suite Navigation: Automations (DML scheduled jobs) & Engine (productivity suite) */}
        <div className="px-3 pb-2 space-y-0.5 shrink-0">
          {([
            { id: 'automations' as const, label: 'Automations', icon: Clock },
            { id: 'engine' as const, label: 'Engine', icon: Cpu },
          ]).map(({ id, label, icon: Icon }) => {
            const isActive = currentView === id;
            return (
              <button
                key={id}
                onClick={() => onSelectView(isActive ? 'chat' : id)}
                title={id === 'automations' ? 'Scheduled DML jobs (cron / webhook)' : 'Atlas Engine productivity suite'}
                className={`w-full flex items-center space-x-2 px-3 py-1.5 rounded-[var(--radius-control)] text-xs font-medium transition-colors cursor-pointer ${
                  isActive
                    ? 'bg-[var(--atlas-surface-2)] text-[var(--atlas-text-primary)]'
                    : 'text-[var(--atlas-text-secondary)] hover:bg-[var(--atlas-hover)] hover:text-[var(--atlas-text-primary)]'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                <span>{label}</span>
              </button>
            );
          })}
        </div>

        {/* Scrollable Navigation List */}
        <div className="flex-1 overflow-y-auto px-2 space-y-4 py-1">
          {/* ========================================================================= */}
          {/* SECTION 1: PROJECTS (Grouped Workspaces with Shared Values & Goals)       */}
          {/* ========================================================================= */}
          <div className="space-y-1">
            <div className="flex items-center justify-between px-2 py-1 text-[10px] text-[var(--atlas-text-muted)] font-semibold uppercase tracking-wider">
              <div className="flex items-center space-x-1.5">
                <Folder className="w-3 h-3" />
                <span>Projects{projects.length > 0 ? ` (${projects.length})` : ''}</span>
              </div>
              <button
                type="button"
                onClick={onCreateProject}
                title="Create New Project"
                className="flex items-center justify-center p-0.5 rounded-[var(--radius-control)] hover:bg-[var(--atlas-hover)] text-[var(--atlas-text-muted)] hover:text-[var(--atlas-text-primary)] transition-colors cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
              </button>
            </div>

            {projects.length === 0 ? null : (
              projects.map((proj) => {
                const isExpanded = expandedProjects[proj.id] ?? true;
                const projectSessions = filteredSessions.filter((s) => s.projectId === proj.id);
                const isMenuOpen = openMenuProjectId === proj.id;
                const isCurrentActiveProject = activeProjectId === proj.id;

                const colorDotClass =
                  proj.colorTag === 'blue'
                    ? 'bg-blue-400'
                    : proj.colorTag === 'emerald'
                    ? 'bg-emerald-400'
                    : proj.colorTag === 'amber'
                    ? 'bg-amber-400'
                    : proj.colorTag === 'purple'
                    ? 'bg-purple-400'
                    : proj.colorTag === 'rose'
                    ? 'bg-rose-400'
                    : 'bg-white';

                return (
                  <div key={proj.id} className="space-y-0.5">
                    {/* Project Row */}
                    <div
                      className={`group relative flex items-center justify-between px-2 py-1.5 rounded-[var(--radius-control)] transition-colors cursor-pointer ${
                        isCurrentActiveProject
                          ? 'bg-[var(--atlas-active)] text-[var(--atlas-text-primary)] font-medium'
                          : 'hover:bg-[var(--atlas-hover)] text-[var(--atlas-text-secondary)]'
                      }`}
                      onClick={() => toggleProjectExpand(proj.id)}
                    >
                      <div className="flex items-center space-x-2 truncate flex-1 min-w-0 pr-1">
                        <span className="text-[var(--atlas-text-muted)] group-hover:text-[var(--atlas-text-secondary)]">
                          {isExpanded ? (
                            <ChevronDown className="w-3.5 h-3.5" />
                          ) : (
                            <ChevronRight className="w-3.5 h-3.5" />
                          )}
                        </span>
                        <span className={`w-2 h-2 rounded-full shrink-0 ${colorDotClass}`} />
                        <span className="truncate text-xs font-semibold">{proj.name}</span>
                        <span className="text-[10px] text-[var(--atlas-text-muted)] font-mono shrink-0">
                          ({projectSessions.length})
                        </span>
                      </div>

                      {/* Hover / Context Actions */}
                      <div className="flex items-center space-x-1 shrink-0 opacity-0 group-hover:opacity-100 transition-opacity">
                        <button
                          type="button"
                          title="New Chat in Project"
                          onClick={(e) => {
                            e.stopPropagation();
                            onNewChat(proj.id);
                          }}
                          className="p-1 text-[var(--atlas-text-muted)] hover:text-[var(--atlas-text-primary)] rounded hover:bg-[var(--atlas-hover)]"
                        >
                          <Plus className="w-3 h-3" />
                        </button>
                        <button
                          type="button"
                          title="Project Options"
                          onClick={(e) => {
                            e.stopPropagation();
                            setOpenMenuProjectId(isMenuOpen ? null : proj.id);
                          }}
                          className="p-1 text-[var(--atlas-text-muted)] hover:text-[var(--atlas-text-primary)] rounded hover:bg-[var(--atlas-hover)]"
                        >
                          <MoreVertical className="w-3 h-3" />
                        </button>
                      </div>

                      {/* Project Action Menu Dropdown */}
                      {isMenuOpen && (
                        <div
                          className="absolute right-2 top-8 z-30 w-44 bg-[var(--atlas-surface-2)] rounded-[var(--radius-surface)] ring-1 ring-[var(--atlas-divider)] shadow-xl py-1 text-xs font-mono space-y-0.5"
                          onClick={(e) => e.stopPropagation()}
                        >
                          {proj.goal && (
                            <div className="px-2.5 py-1 text-[10px] text-[var(--atlas-text-muted)] line-clamp-2">
                              Goal: {proj.goal}
                            </div>
                          )}
                          <button
                            type="button"
                            onClick={() => {
                              onNewChat(proj.id);
                              setOpenMenuProjectId(null);
                            }}
                            className="w-full flex items-center space-x-2 px-2.5 py-1.5 text-[var(--atlas-text-secondary)] hover:text-[var(--atlas-text-primary)] hover:bg-[var(--atlas-hover)]"
                          >
                            <Plus className="w-3 h-3 text-[var(--atlas-text-muted)]" />
                            <span>New Chat Inside</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              onEditProject(proj);
                              setOpenMenuProjectId(null);
                            }}
                            className="w-full flex items-center space-x-2 px-2.5 py-1.5 text-[var(--atlas-text-secondary)] hover:text-[var(--atlas-text-primary)] hover:bg-[var(--atlas-hover)]"
                          >
                            <Edit2 className="w-3 h-3 text-[var(--atlas-text-muted)]" />
                            <span>Edit Project</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              onDeleteProject(proj.id);
                              setOpenMenuProjectId(null);
                            }}
                            className="w-full flex items-center space-x-2 px-2.5 py-1.5 text-red-400 hover:text-red-300 hover:bg-[var(--atlas-hover)]"
                          >
                            <Trash2 className="w-3 h-3" />
                            <span>Delete Project</span>
                          </button>
                        </div>
                      )}
                    </div>

                    {/* Nested Chats in Project */}
                    {isExpanded && (
                      <div className="pl-4 space-y-0.5 ml-3.5">
                        {projectSessions.length === 0 ? (
                          <div className="py-1 px-2 text-[10px] text-[var(--atlas-text-muted)] italic">
                            No chats yet in this project
                          </div>
                        ) : (
                          projectSessions.map((session) => renderSessionItem(session))
                        )}
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>

          {/* ========================================================================= */}
          {/* SECTION 2: INDIVIDUAL / UNGROUPED CHATS                                   */}
          {/* ========================================================================= */}
          <div className="space-y-1 pt-2">
            <div className="flex items-center justify-between px-2 py-1 text-[10px] text-[var(--atlas-text-muted)] font-semibold uppercase tracking-wider">
              <div className="flex items-center space-x-1.5">
                <MessageSquare className="w-3 h-3" />
                <span>Chats ({ungroupedSessions.length})</span>
              </div>
            </div>

            {ungroupedSessions.length === 0 ? (
              <div className="px-2 py-2 text-[11px] text-[var(--atlas-text-muted)] italic">
                'No general conversations yet.'
              </div>
            ) : (
              ungroupedSessions.map((session) => renderSessionItem(session))
            )}
          </div>
        </div>

        {/* Footer: User Info & Settings Action */}
        <div className="p-3 shrink-0 space-y-2">
          <div className="flex items-center justify-between">
            <div className="flex items-center space-x-2 truncate min-w-0 pr-1">
              <div className="w-6 h-6 rounded-[var(--radius-control)] bg-[var(--atlas-surface-3)] flex items-center justify-center font-bold text-[10px] text-[var(--atlas-text-primary)] shrink-0">
                {currentUser?.email ? currentUser.email[0].toUpperCase() : 'A'}
              </div>
              <div className="truncate min-w-0">
                <p className="text-[11px] text-[var(--atlas-text-primary)] truncate font-medium">
                  {currentUser?.email || (currentUser?.isAnonymous ? 'Guest User' : 'Authenticated')}
                </p>
                <p className="text-[9px] text-[var(--atlas-text-muted)] font-mono">Atlas Session Active</p>
              </div>
            </div>

            <div className="flex items-center space-x-1">
              <button
                type="button"
                onClick={onOpenSettings}
                title="Settings"
                className="p-1.5 text-[var(--atlas-text-muted)] hover:text-[var(--atlas-text-primary)] rounded-[var(--radius-control)] hover:bg-[var(--atlas-hover)] transition-colors cursor-pointer"
              >
                <Settings className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={onSignOut}
                title="Sign Out"
                className="p-1.5 text-[var(--atlas-text-muted)] hover:text-[var(--atlas-text-primary)] rounded-[var(--radius-control)] hover:bg-[var(--atlas-hover)] transition-colors cursor-pointer"
              >
                <LogOut className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        </div>
      </aside>
    </>
  );

  // Helper to render individual chat item
  function renderSessionItem(session: ChatSession) {
    const isActive = activeSessionId === session.id;
    const isEditing = editingSessionId === session.id;
    const isMenuOpen = openMenuSessionId === session.id;
    const assignedProject = session.projectId ? projectMap.get(session.projectId) : null;

    if (isEditing) {
      return (
        <div
          key={session.id}
          className="flex items-center space-x-1 px-2 py-1 bg-[var(--atlas-surface-2)] rounded-[var(--radius-control)]"
          onClick={(e) => e.stopPropagation()}
        >
          <input
            type="text"
            autoFocus
            value={editTitleInput}
            onChange={(e) => setEditTitleInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') handleSaveRename(session.id);
              if (e.key === 'Escape') setEditingSessionId(null);
            }}
            className="w-full bg-transparent text-xs text-[var(--atlas-text-primary)] focus:outline-none font-mono"
          />
          <button
            onClick={() => handleSaveRename(session.id)}
            className="p-1 text-[var(--atlas-text-primary)] hover:bg-[var(--atlas-hover)] rounded cursor-pointer"
          >
            <Check className="w-3 h-3" />
          </button>
          <button
            onClick={() => setEditingSessionId(null)}
            className="p-1 text-[var(--atlas-text-muted)] hover:text-[var(--atlas-text-primary)] rounded cursor-pointer"
          >
            <X className="w-3 h-3" />
          </button>
        </div>
      );
    }

    return (
      <div
        key={session.id}
        onClick={() => onSelectSession(session.id)}
        className={`group relative flex items-center justify-between px-2.5 py-1.5 rounded-[var(--radius-control)] transition-colors cursor-pointer ${
          isActive
            ? 'bg-[var(--atlas-active)] text-[var(--atlas-text-primary)] font-medium'
            : 'hover:bg-[var(--atlas-hover)] text-[var(--atlas-text-secondary)]'
        }`}
      >
        <div className="flex items-center space-x-2 truncate flex-1 min-w-0 pr-1">
          <MessageSquare className={`w-3.5 h-3.5 shrink-0 ${isActive ? 'text-[var(--atlas-text-primary)]' : 'text-[var(--atlas-text-muted)]'}`} />
          <span className="truncate text-xs">{session.title || 'New Conversation'}</span>
        </div>

        {/* Action button menu on hover */}
        <div className="flex items-center space-x-1 shrink-0 opacity-0 group-hover:opacity-100 transition-opacity">
          <button
            type="button"
            title="Chat Options"
            onClick={(e) => {
              e.stopPropagation();
              setOpenMenuSessionId(isMenuOpen ? null : session.id);
            }}
            className="p-1 text-[var(--atlas-text-muted)] hover:text-[var(--atlas-text-primary)] rounded hover:bg-[var(--atlas-hover)] cursor-pointer"
          >
            <MoreVertical className="w-3 h-3" />
          </button>
        </div>

        {/* Dropdown Menu for Chat */}
        {isMenuOpen && (
          <div
            className="absolute right-2 top-8 z-30 w-40 bg-[var(--atlas-surface-2)] rounded-[var(--radius-surface)] ring-1 ring-[var(--atlas-divider)] shadow-xl py-1 text-xs font-mono space-y-0.5"
            onClick={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              onClick={(e) => handleStartRename(session, e)}
              className="w-full flex items-center space-x-2 px-2.5 py-1.5 text-[var(--atlas-text-secondary)] hover:text-[var(--atlas-text-primary)] hover:bg-[var(--atlas-hover)]"
            >
              <Edit2 className="w-3 h-3 text-[var(--atlas-text-muted)]" />
              <span>Rename</span>
            </button>
            <button
              type="button"
              onClick={() => {
                onMoveChat(session);
                setOpenMenuSessionId(null);
              }}
              className="w-full flex items-center space-x-2 px-2.5 py-1.5 text-[var(--atlas-text-secondary)] hover:text-[var(--atlas-text-primary)] hover:bg-[var(--atlas-hover)]"
            >
              <FolderInput className="w-3 h-3 text-[var(--atlas-text-muted)]" />
              <span>Move to Project</span>
            </button>
            <button
              type="button"
              onClick={() => {
                onDeleteSession(session.id);
                setOpenMenuSessionId(null);
              }}
              className="w-full flex items-center space-x-2 px-2.5 py-1.5 text-red-400 hover:text-red-300 hover:bg-[var(--atlas-hover)]"
            >
              <Trash2 className="w-3 h-3" />
              <span>Delete Chat</span>
            </button>
          </div>
        )}
      </div>
    );
  }
}
