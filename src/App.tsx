import React, { useState, useEffect, useRef, useMemo } from 'react';
import {
  Settings,
  RotateCcw,
  Plus,
  X,
  ArrowUp,
  LogOut,
  PanelLeft,
  PanelLeftClose,
  Folder,
  Target,
  Terminal,
  KeyRound,
} from 'lucide-react';
import { SettingsModal, BYOKKeys } from './components/SettingsModal';
import { ChatMessage, ChatMessageItem } from './components/ChatMessage';
import { ThinkingIndicator } from './components/ThinkingIndicator';
import { AuthScreen } from './components/AuthScreen';
import { Sidebar } from './components/Sidebar';
import { ProjectModal } from './components/ProjectModal';
import { MoveChatModal } from './components/MoveChatModal';
import { onAuthStateChangedListener, logoutUser, authenticatedFetch } from './lib/firebase';
import { FirebaseDataService } from './lib/firebaseDataService';
import { User } from 'firebase/auth';
import { MoEExecutionResult } from './moe/types';
import { ProjectItem, ChatSession } from './types/chatSessions';
import { MultimodalAttachment } from './moe/multimodal/types';
import { MultimodalAttachmentUploader, AttachFileButton } from './components/MultimodalAttachmentUploader';
import { DmlModeToggle, DmlMode } from './components/DmlModeToggle';
import { DmlMessageState } from './components/DmlSessionViewer';
import { findLinkedEngineProject, resolveEngineContext, stripEngineTrigger } from './engine/linking';
// Suite views are lazy-loaded: the engine bundle (recharts, canvas-confetti,
// ~600KB) never loads for chat-only sessions (DML UPDATE.docx code-split item).
const AutomationsView = React.lazy(() =>
  import('./components/AutomationsView').then((m) => ({ default: m.AutomationsView }))
);
const EngineApp = React.lazy(() =>
  import('./engine/EngineApp').then((m) => ({ default: m.EngineApp }))
);

const STORAGE_KEYS = 'ATLAS_BYOK_KEYS';
const SESSIONS_STORAGE_KEY = 'ATLAS_CHAT_SESSIONS';
const PROJECTS_STORAGE_KEY = 'ATLAS_PROJECTS';
const ACTIVE_SESSION_STORAGE_KEY = 'ATLAS_ACTIVE_SESSION_ID';
const LEGACY_CHAT_STORAGE_KEY = 'ATLAS_CHAT_HISTORY';

export default function App() {
  const [currentUser, setCurrentUser] = useState<User | null>(null);
  const [authLoading, setAuthLoading] = useState(true);

  // Sidebar & Projects State
  const [isSidebarOpen, setIsSidebarOpen] = useState(true);
  const [projects, setProjects] = useState<ProjectItem[]>([]);
  const [sessions, setSessions] = useState<ChatSession[]>([]);
  const [activeSessionId, setActiveSessionId] = useState<string | null>(null);
  const [currentView, setCurrentView] = useState<'chat' | 'automations' | 'engine'>('chat');

  // Modals for Project Management
  const [projectModalState, setProjectModalState] = useState<{
    isOpen: boolean;
    initialProject: ProjectItem | null;
  }>({ isOpen: false, initialProject: null });

  const [moveChatModalState, setMoveChatModalState] = useState<{
    isOpen: boolean;
    chat: ChatSession | null;
  }>({ isOpen: false, chat: null });

  // Input & Execution State
  const [promptInput, setPromptInput] = useState('');
  const [contextInput, setContextInput] = useState('');
  const [attachments, setAttachments] = useState<MultimodalAttachment[]>([]);
  const [showContextField, setShowContextField] = useState(false);
  const [explicitSwarm, setExplicitSwarm] = useState(false);
  const [dmlMode, setDmlMode] = useState<DmlMode>('off');
  // Pin the linked Engine project's live task/goal data onto every send
  // (off = inject only on explicit trigger or task/plan intent).
  const [engineDataPinned, setEngineDataPinned] = useState(false);
  const [dmlActing, setDmlActing] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [executionStartTime, setExecutionStartTime] = useState<number | null>(null);

  // Settings & BYOK
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  const [settingsInitialTab, setSettingsInitialTab] = useState<'account' | 'keys' | undefined>(undefined);

  const openSettings = (tab?: 'account' | 'keys') => {
    setSettingsInitialTab(tab);
    setIsSettingsOpen(true);
  };
  const [byokKeys, setByokKeys] = useState<BYOKKeys>({
    geminiKey: '',
    groqKey: '',
    openRouterKey: '',
    openAIKey: '',
    cloudflareKey: '',
    cloudflareAccountId: '',
    customOpenAIProviders: [],
  });
  const [showWelcomePopup, setShowWelcomePopup] = useState(
    () => !localStorage.getItem('ATLAS_WELCOME_DISMISSED')
  );

  const hasAnyByokKey = Boolean(
    byokKeys.geminiKey || byokKeys.groqKey || byokKeys.openRouterKey || byokKeys.openAIKey ||
    byokKeys.cloudflareKey || (byokKeys.customOpenAIProviders && byokKeys.customOpenAIProviders.length > 0)
  );

  const buildRequestApiKeys = () => ({
    geminiKey: byokKeys.geminiKey || undefined,
    groqKey: byokKeys.groqKey || undefined,
    openRouterKey: byokKeys.openRouterKey || undefined,
    openAIKey: byokKeys.openAIKey || undefined,
    cloudflareKey: byokKeys.cloudflareKey || undefined,
    cloudflareAccountId: byokKeys.cloudflareAccountId || undefined,
    customOpenAIProviders: byokKeys.customOpenAIProviders?.filter((p) => p.baseUrl && p.defaultModel) || undefined,
  });

  const dismissWelcomePopup = () => {
    localStorage.setItem('ATLAS_WELCOME_DISMISSED', 'true');
    setShowWelcomePopup(false);
  };

  const chatEndRef = useRef<HTMLDivElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const uploadTriggerRef = useRef<(() => void) | null>(null);

  // Computed Active Session & Active Project
  const activeSession = useMemo(() => {
    return sessions.find((s) => s.id === activeSessionId) || sessions[0] || null;
  }, [sessions, activeSessionId]);

  const activeProject = useMemo(() => {
    if (!activeSession?.projectId) return null;
    return projects.find((p) => p.id === activeSession.projectId) || null;
  }, [projects, activeSession]);

  // Linked Engine project for the active chat. Read fresh per render (not
  // memoized) — the link can change from the Engine view between renders.

  const currentMessages = activeSession ? activeSession.messages : [];

  // Helper to create a new session
  const linkedEngineProject = findLinkedEngineProject(activeSession?.projectId);

  const createNewSession = (projectId?: string | null, customTitle?: string): ChatSession => {
    const now = new Date().toISOString();
    return {
      id: `CHAT-${Date.now()}-${Math.random().toString(36).substr(2, 4)}`,
      title: customTitle || 'New Conversation',
      projectId: projectId || null,
      createdAt: now,
      updatedAt: now,
      messages: [],
    };
  };

  // 1. Listen for Firebase Auth State changes & Restore Data
  useEffect(() => {
    const unsubscribe = onAuthStateChangedListener(async (user) => {
      setCurrentUser(user);
      if (user) {
        try {
          await FirebaseDataService.initUserProfile(user.uid, user.email);
        } catch (e) {
          console.warn('Failed to init user profile:', e);
        }

        // Restore Projects & Sessions from Firestore or LocalStorage
        try {
          // A. Load Projects
          let loadedProjects: ProjectItem[] = [];
          const cloudProjects = await FirebaseDataService.getUserData<ProjectItem[]>(user.uid, 'chat_projects');
          if (cloudProjects && Array.isArray(cloudProjects)) {
            loadedProjects = cloudProjects;
          } else {
            const savedProjects = localStorage.getItem(PROJECTS_STORAGE_KEY);
            if (savedProjects) loadedProjects = JSON.parse(savedProjects);
          }
          setProjects(loadedProjects);

          // B. Load Sessions
          let loadedSessions: ChatSession[] = [];
          const cloudSessions = await FirebaseDataService.getUserData<ChatSession[]>(user.uid, 'chat_sessions');
          if (cloudSessions && Array.isArray(cloudSessions) && cloudSessions.length > 0) {
            loadedSessions = cloudSessions;
          } else {
            const savedSessions = localStorage.getItem(SESSIONS_STORAGE_KEY);
            if (savedSessions) {
              loadedSessions = JSON.parse(savedSessions);
            } else {
              // Legacy migration check
              const legacyCloud = await FirebaseDataService.getChatHistory(user.uid);
              const legacyLocal = localStorage.getItem(LEGACY_CHAT_STORAGE_KEY);
              const legacyMessages = (legacyCloud && legacyCloud.length > 0)
                ? legacyCloud
                : (legacyLocal ? JSON.parse(legacyLocal) : []);

              if (legacyMessages && legacyMessages.length > 0) {
                const initialSession = createNewSession(null, 'Recent Session');
                initialSession.messages = legacyMessages;
                loadedSessions = [initialSession];
              }
            }
          }

          if (loadedSessions.length === 0) {
            const fresh = createNewSession();
            loadedSessions = [fresh];
          }

          setSessions(loadedSessions);

          // Restore or select active session
          const savedActiveId = localStorage.getItem(ACTIVE_SESSION_STORAGE_KEY);
          if (savedActiveId && loadedSessions.some((s) => s.id === savedActiveId)) {
            setActiveSessionId(savedActiveId);
          } else {
            setActiveSessionId(loadedSessions[0].id);
          }

          // C. Load BYOK Keys
          const cloudKeys = await FirebaseDataService.getByokKeys(user.uid);
          if (cloudKeys) {
            setByokKeys(cloudKeys);
          } else {
            const savedKeys = localStorage.getItem(STORAGE_KEYS);
            if (savedKeys) setByokKeys(JSON.parse(savedKeys));
          }
        } catch (e) {
          console.warn('Failed to load cloud sessions/projects:', e);
        }
      } else {
        setSessions([]);
        setProjects([]);
        setActiveSessionId(null);
      }
      setAuthLoading(false);
    });

    return () => unsubscribe();
  }, []);

  // 2. Auto-scroll on new messages or thinking state
  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [currentMessages, isLoading]);

  // 3. Persist Sessions & Projects to LocalStorage and Firestore
  const persistSessionsAndProjects = async (
    updatedSessions: ChatSession[],
    updatedProjects?: ProjectItem[]
  ) => {
    const projs = updatedProjects || projects;
    try {
      localStorage.setItem(SESSIONS_STORAGE_KEY, JSON.stringify(updatedSessions));
      localStorage.setItem(PROJECTS_STORAGE_KEY, JSON.stringify(projs));
      if (activeSessionId) {
        localStorage.setItem(ACTIVE_SESSION_STORAGE_KEY, activeSessionId);
      }
    } catch (e) {
      console.error('Failed to save sessions locally:', e);
    }

    if (currentUser) {
      try {
        await FirebaseDataService.saveUserData(currentUser.uid, 'chat_sessions', updatedSessions);
        if (updatedProjects) {
          await FirebaseDataService.saveUserData(currentUser.uid, 'chat_projects', updatedProjects);
        }
      } catch (err) {
        console.warn('Failed to sync sessions/projects to Firestore:', err);
      }
    }
  };

  // Keyboard shortcut: Cmd/Ctrl + N for new chat, Cmd/Ctrl + B for sidebar toggle
  useEffect(() => {
    const handleGlobalKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'n') {
        e.preventDefault();
        handleNewChat();
      }
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'b') {
        e.preventDefault();
        setIsSidebarOpen((prev) => !prev);
      }
    };
    window.addEventListener('keydown', handleGlobalKeyDown);
    return () => window.removeEventListener('keydown', handleGlobalKeyDown);
  }, [activeSession, projects]);

  // Handle New Chat Creation
  const handleNewChat = (projectId?: string | null) => {
    const targetProjectId = projectId !== undefined ? projectId : (activeSession?.projectId || null);
    const targetProject = targetProjectId ? projects.find((p) => p.id === targetProjectId) : null;

    const newSession = createNewSession(targetProjectId);
    const updated = [newSession, ...sessions];
    setSessions(updated);
    setActiveSessionId(newSession.id);
    setCurrentView('chat');
    setPromptInput('');
    
    // If project has default instructions, offer them in context
    if (targetProject?.customInstructions) {
      setContextInput(targetProject.customInstructions);
      setShowContextField(true);
    } else {
      setContextInput('');
      setShowContextField(false);
    }

    persistSessionsAndProjects(updated);
    setTimeout(() => textareaRef.current?.focus(), 50);
  };

  // Switch Active Session
  const handleSelectSession = (id: string) => {
    setActiveSessionId(id);
    setCurrentView('chat');
    localStorage.setItem(ACTIVE_SESSION_STORAGE_KEY, id);
    const target = sessions.find((s) => s.id === id);
    if (target?.projectId) {
      const proj = projects.find((p) => p.id === target.projectId);
      if (proj?.customInstructions && !contextInput) {
        setContextInput(proj.customInstructions);
      }
    }
  };

  // Rename Session
  const handleRenameSession = (id: string, newTitle: string) => {
    const updated = sessions.map((s) => (s.id === id ? { ...s, title: newTitle, updatedAt: new Date().toISOString() } : s));
    setSessions(updated);
    persistSessionsAndProjects(updated);
  };

  // Delete Session
  const handleDeleteSession = (id: string) => {
    const updated = sessions.filter((s) => s.id !== id);
    let nextActiveId = activeSessionId;
    if (activeSessionId === id) {
      if (updated.length > 0) {
        nextActiveId = updated[0].id;
      } else {
        const fresh = createNewSession();
        updated.push(fresh);
        nextActiveId = fresh.id;
      }
    }
    setSessions(updated);
    setActiveSessionId(nextActiveId);
    persistSessionsAndProjects(updated);
  };

  // Project CRUD Operations
  const handleSaveProject = (
    projectData: Omit<ProjectItem, 'id' | 'createdAt' | 'updatedAt'>,
    existingId?: string
  ) => {
    const now = new Date().toISOString();
    let updatedProjects: ProjectItem[];

    if (existingId) {
      updatedProjects = projects.map((p) =>
        p.id === existingId
          ? { ...p, ...projectData, updatedAt: now }
          : p
      );
    } else {
      const newProj: ProjectItem = {
        id: `PROJ-${Date.now()}-${Math.random().toString(36).substr(2, 4)}`,
        ...projectData,
        createdAt: now,
        updatedAt: now,
      };
      updatedProjects = [...projects, newProj];
    }

    setProjects(updatedProjects);
    persistSessionsAndProjects(sessions, updatedProjects);
  };

  const handleDeleteProject = (projectId: string) => {
    const updatedProjects = projects.filter((p) => p.id !== projectId);
    // Unlink chats that belonged to this project
    const updatedSessions = sessions.map((s) =>
      s.projectId === projectId ? { ...s, projectId: null, updatedAt: new Date().toISOString() } : s
    );

    setProjects(updatedProjects);
    setSessions(updatedSessions);
    persistSessionsAndProjects(updatedSessions, updatedProjects);
  };

  const handleAssignProject = (chatId: string, projectId: string | null) => {
    const updated = sessions.map((s) =>
      s.id === chatId ? { ...s, projectId, updatedAt: new Date().toISOString() } : s
    );
    setSessions(updated);
    persistSessionsAndProjects(updated);
  };

  // ─── DML (Decision-Making Layer) ─────────────────────────────────────────
  const DML_GOAL_VERBS = /^(add|fix|write|create|implement|analy[sz]e|summari[sz]e|generate|refactor|update|build|draft|audit)\b/i;

  const mapDmlSessionBody = (body: any, prev?: DmlMessageState): DmlMessageState => ({
    sessionId: body.sessionId,
    status: body.status,
    currentStep: body.currentStep ?? 0,
    totalSteps: body.totalSteps ?? 0,
    planReasoning: body.planReasoning,
    steps: body.steps ?? [],
    tokensUsed: body.tokensUsed ?? 0,
    tokensBudget: body.tokensBudget ?? 0,
    humanGate: body.humanGate,
    progress: body.progress ?? [],
    report: prev?.report,
    chatId: prev?.chatId,
    messageId: prev?.messageId,
  });

  const fetchDmlReport = async (sessionId: string): Promise<DmlMessageState['report'] | undefined> => {
    const res = await authenticatedFetch(`/api/dml/session/${sessionId}/report`);
    if (!res.ok) return undefined;
    const body = await res.json();
    return { summary: body.summary, filesChanged: body.filesChanged, nextSteps: body.nextSteps };
  };

  /** Polls until the session pauses at a human gate or reaches a terminal state. */
  const pollDmlSession = async (
    dmlSessionId: string,
    onUpdate: (state: DmlMessageState) => void,
    prev?: DmlMessageState
  ): Promise<DmlMessageState> => {
    const deadline = Date.now() + 20 * 60 * 1000; // 20 min safety cap
    let state = prev;
    for (;;) {
      await new Promise((r) => setTimeout(r, 2000));
      const res = await authenticatedFetch(`/api/dml/session/${dmlSessionId}`);
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.error || `DML session poll failed (${res.status})`);
      }
      const body = await res.json();
      state = mapDmlSessionBody(body, state);
      onUpdate(state);
      if (body.status === 'HUMAN_GATE') return state;
      if (['COMPLETED', 'FAILED', 'ABORTED'].includes(body.status)) {
        if (body.status === 'COMPLETED') {
          state = { ...state, report: await fetchDmlReport(dmlSessionId) };
          onUpdate(state);
        }
        return state;
      }
      if (Date.now() > deadline) {
        throw new Error('DML session timed out while polling. Check the session again later.');
      }
    }
  };

  const submitDmlGoal = async (goal: string, context?: string): Promise<string> => {
    const res = await authenticatedFetch('/api/dml/goal', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        goal,
        context,
        apiKeys: buildRequestApiKeys(),
      }),
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error(err.error || `DML goal submission failed (${res.status})`);
    }
    const body = await res.json();
    return body.sessionId as string;
  };

  const handleDmlGateAction = async (dmlSessionId: string, action: 'APPROVE' | 'REJECT') => {
    if (dmlActing) return;
    setDmlActing(true);
    try {
      const res = await authenticatedFetch(`/api/dml/session/${dmlSessionId}/act`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action }),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.error || `Gate action failed (${res.status})`);
      }
      // Locate the chat message holding this DML session and resume polling.
      const holder = sessions
        .flatMap((sess) => sess.messages.map((m) => ({ sess, m })))
        .find(({ m }) => m.dml?.sessionId === dmlSessionId);
      if (!holder) return;
      const updateMsg = (state: DmlMessageState) => {
        setSessions((prev) =>
          prev.map((sess) =>
            sess.id === holder.sess.id
              ? {
                  ...sess,
                  updatedAt: new Date().toISOString(),
                  messages: sess.messages.map((m) =>
                    m.id === holder.m.id ? { ...m, dml: { ...state, chatId: sess.id, messageId: m.id } } : m
                  ),
                }
              : sess
          )
        );
      };
      const finalState = await pollDmlSession(dmlSessionId, updateMsg, holder.m.dml);
      setSessions((prev) => {
        const next = prev.map((sess) =>
          sess.id === holder.sess.id
            ? {
                ...sess,
                updatedAt: new Date().toISOString(),
                messages: sess.messages.map((m) =>
                  m.id === holder.m.id ? { ...m, dml: { ...finalState, chatId: sess.id, messageId: m.id } } : m
                ),
              }
            : sess
        );
        persistSessionsAndProjects(next);
        return next;
      });
    } catch (err: any) {
      console.error('DML gate action error:', err);
    } finally {
      setDmlActing(false);
    }
  };

  // Message Sending
  const handleSend = async (overridePrompt?: string, overrideContext?: string) => {
    const rawQuery = (overridePrompt ?? promptInput).trim();
    // Engine-data triggers (@engine, /tasks, …) are control syntax — strip
    // them from the text actually sent to the engine.
    const engineTrigger = stripEngineTrigger(rawQuery);
    const query = engineTrigger.query;
    const context = (overrideContext ?? contextInput).trim();
    const currentAttachments = [...attachments];
    if ((!query && currentAttachments.length === 0) || isLoading) return;

    const effectiveQuery = query || 'Analyze attached file artifacts, diagram topology, or dataset.';

    let currentSession = activeSession;
    let updatedSessions = [...sessions];

    if (!currentSession) {
      currentSession = createNewSession();
      updatedSessions = [currentSession, ...updatedSessions];
      setActiveSessionId(currentSession.id);
    }

    // Auto-title session if it's the first message
    const isFirstMessage = currentSession.messages.length === 0 || currentSession.title === 'New Conversation';
    let newTitle = currentSession.title;
    if (isFirstMessage) {
      if (query) {
        newTitle = query.length > 36 ? query.slice(0, 36).trim() + '...' : query;
      } else if (currentAttachments.length > 0) {
        newTitle = `File: ${currentAttachments[0].name}`;
      }
    }

    const userMessage: ChatMessageItem = {
      id: `USER-${Date.now()}`,
      sender: 'user',
      timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      prompt: effectiveQuery,
      context: context || undefined,
      attachments: currentAttachments.length > 0 ? currentAttachments : undefined,
    };

    const sessionWithUserMsg: ChatSession = {
      ...currentSession,
      title: newTitle,
      updatedAt: new Date().toISOString(),
      messages: [...currentSession.messages, userMessage],
    };

    const intermediateSessions = updatedSessions.map((s) => (s.id === currentSession!.id ? sessionWithUserMsg : s));
    setSessions(intermediateSessions);
    setPromptInput('');
    setAttachments([]);
    setIsLoading(true);
    setExecutionStartTime(Date.now());

    // DML routing: explicit /dml prefix, DML mode on, or auto goal-verb detection.
    const dmlPrefixMatch = query.match(/^\/dml\s+/i);
    const dmlRequested =
      !!dmlPrefixMatch || dmlMode === 'on' || (dmlMode === 'auto' && DML_GOAL_VERBS.test(query));
    const dmlGoalText = dmlPrefixMatch ? query.replace(/^\/dml\s+/i, '') : effectiveQuery;

    // Engine bridge (on-demand): inject the linked Engine project's live
    // task/goal data only when the user pins the composer chip, prefixes an
    // explicit trigger (@engine, /tasks), or the request reads as
    // task/plan/status intent — i.e. a plan likely requires it. Applies to
    // both the MoE chat path and DML goal submissions below.
    const engineCtx = resolveEngineContext(currentSession.projectId, query, {
      force: engineDataPinned || engineTrigger.explicit,
    });
    const baseContext = context || (activeProject?.goal ? `Project Goal: ${activeProject.goal}` : '');
    const mergedContext = [baseContext, engineCtx.block].filter(Boolean).join('\n\n') || undefined;

    const execPayload = {
      query: effectiveQuery,
      context: mergedContext,
      attachments: currentAttachments,
      explicitSwarm,
      apiKeys: buildRequestApiKeys(),
      sessionId: currentSession.id,
    };

    const requestStart = Date.now();

    const applyToSession = (mutate: (session: ChatSession) => ChatSession) => {
      setSessions((prev) => prev.map((s) => (s.id === currentSession!.id ? mutate(s) : s)));
    };

    try {
      if (dmlRequested) {
        const attachNote =
          currentAttachments.length > 0
            ? `\nAttached artifacts: ${currentAttachments.map((a) => a.name).join(', ')}`
            : '';
        const dmlContext = ([mergedContext ?? '', attachNote].filter(Boolean).join('\n')).trim() || undefined;

        const dmlMsgId = `ASST-DML-${Date.now()}`;
        const dmlSessionId = await submitDmlGoal(dmlGoalText, dmlContext);
        const initialDmlState: DmlMessageState = {
          sessionId: dmlSessionId,
          status: 'QUEUED',
          currentStep: 0,
          totalSteps: 0,
          steps: [],
          tokensUsed: 0,
          tokensBudget: 0,
          progress: [],
          chatId: currentSession.id,
          messageId: dmlMsgId,
        };
        applyToSession((session) => ({
          ...session,
          updatedAt: new Date().toISOString(),
          messages: [
            ...session.messages,
            {
              id: dmlMsgId,
              sender: 'assistant',
              timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
              dml: initialDmlState,
            },
          ],
        }));

        const updateDmlMsg = (state: DmlMessageState) => {
          applyToSession((session) => ({
            ...session,
            messages: session.messages.map((m) =>
              m.id === dmlMsgId ? { ...m, dml: { ...state, chatId: session.id, messageId: dmlMsgId } } : m
            ),
          }));
        };

        const finalDmlState = await pollDmlSession(dmlSessionId, updateDmlMsg, initialDmlState);

        const dmlFinalSession: ChatSession = {
          ...sessionWithUserMsg,
          updatedAt: new Date().toISOString(),
          messages: [
            ...sessionWithUserMsg.messages,
            {
              id: dmlMsgId,
              sender: 'assistant',
              timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
              dml: { ...finalDmlState, chatId: currentSession.id, messageId: dmlMsgId },
            },
          ],
        };
        const dmlFinalSessions = intermediateSessions.map((s) =>
          s.id === currentSession!.id ? dmlFinalSession : s
        );
        setSessions(dmlFinalSessions);
        persistSessionsAndProjects(dmlFinalSessions);
        return;
      }

      // All tiers answer over SSE: Tier-1 streams provider tokens live;
      // Tier-2/3 runs the swarm on this same request and reveals the composed
      // answer word-by-word (the full result rides the terminal `done` event).
      const streamRes = await authenticatedFetch('/api/moe/execute/stream', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(execPayload),
      });

      if (!streamRes.ok) {
        const errorData = await streamRes.json().catch(() => ({}));
        throw new Error(errorData.error || `Server responded with status ${streamRes.status}`);
      }

      const contentType = streamRes.headers.get('content-type') || '';
      let data: MoEExecutionResult;

      if (contentType.includes('text/event-stream')) {
        const streamMsgId = `ASST-STREAM-${Date.now()}`;
        applyToSession((session) => ({
          ...session,
          updatedAt: new Date().toISOString(),
          messages: [
            ...session.messages,
            {
              id: streamMsgId,
              sender: 'assistant',
              timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
              streaming: { text: '', startedAt: Date.now() },
            },
          ],
        }));

        let accumulated = '';
        let telemetry: any = null;
        let streamError: string | null = null;
        // Tier-2/3: the full pipeline result arrives on the terminal `done`
        // event (carries artifacts, attribution, swarm telemetry).
        let finalResult: MoEExecutionResult | null = null;

        const reader = streamRes.body!.getReader();
        const decoder = new TextDecoder();
        let buffer = '';

        for (;;) {
          const { value, done } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          const events = buffer.split('\n\n');
          buffer = events.pop() || '';
          for (const evt of events) {
            const line = evt.split('\n').find((l) => l.startsWith('data: '));
            if (!line) continue;
            try {
              const payload = JSON.parse(line.slice(6));
              if (payload.tier) {
                // Swarm path announces its routing tier before the pipeline runs.
                const tier = String(payload.tier);
                applyToSession((session) => ({
                  ...session,
                  messages: session.messages.map((m) =>
                    m.id === streamMsgId
                      ? { ...m, streaming: { text: m.streaming?.text || '', startedAt: m.streaming?.startedAt || Date.now(), tier } }
                      : m
                  ),
                }));
              } else if (payload.token) {
                accumulated += payload.token;
                const text = accumulated;
                applyToSession((session) => ({
                  ...session,
                  messages: session.messages.map((m) =>
                    m.id === streamMsgId
                      ? {
                          ...m,
                          streaming: {
                            text,
                            startedAt: m.streaming?.startedAt || Date.now(),
                            // First token without a tier event = Tier-1 live stream.
                            tier: m.streaming?.tier || 'TIER_1_DIRECT',
                          },
                        }
                      : m
                  ),
                }));
              } else if (payload.done) {
                telemetry = payload.telemetry;
                finalResult = payload.result || null;
              } else if (payload.error) {
                streamError = payload.error;
              }
            } catch {
              // ignore malformed SSE payloads
            }
          }
        }

        if (streamError) {
          if (!accumulated) throw new Error(streamError);
          // Partial stream: keep what arrived instead of discarding it into a
          // bare error bubble — the catch path rebuilds from sessionWithUserMsg,
          // which drops the streaming placeholder and the partial answer.
          accumulated += `\n\n*[Stream interrupted: ${streamError}]*`;
        }

        data = finalResult
          ? // Tier-2/3: keep the streamed text as the response (it may carry a
            // stream-interruption note); everything else comes from the result.
            ({ ...finalResult, response: accumulated || finalResult.response } as MoEExecutionResult)
          : ({
              response: accumulated,
              artifacts: [],
              query: effectiveQuery,
              answerAttribution:
                telemetry?.providerId && telemetry.providerId !== 'none'
                  ? [{ providerId: telemetry.providerId, modelId: telemetry.modelId }]
                  : [],
              telemetry: telemetry
                ? {
                    totalDurationMs: telemetry.totalDurationMs ?? Date.now() - requestStart,
                    timing: { lifecycle: telemetry.lifecycle },
                  }
                : { totalDurationMs: Date.now() - requestStart },
            } as unknown as MoEExecutionResult);
      } else {
        const body = await streamRes.json();
        if (body.streamed === false) {
          // Legacy fallback: a pre-swarm-streaming server answered with JSON.
          const res = await authenticatedFetch('/api/moe/execute', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(execPayload),
          });
          if (!res.ok) {
            const errorData = await res.json().catch(() => ({}));
            throw new Error(errorData.error || `Server responded with status ${res.status}`);
          }
          data = await res.json();
        } else {
          data = body;
        }
      }

      const assistantMessage: ChatMessageItem = {
        id: `ASST-${Date.now()}`,
        sender: 'assistant',
        timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        result: data,
      };

      const finalSession: ChatSession = {
        ...sessionWithUserMsg,
        updatedAt: new Date().toISOString(),
        messages: [...sessionWithUserMsg.messages, assistantMessage],
      };

      const finalSessions = intermediateSessions.map((s) => (s.id === currentSession!.id ? finalSession : s));
      setSessions(finalSessions);
      persistSessionsAndProjects(finalSessions);
    } catch (err: any) {
      console.error('MoE Execution Error:', err);
      const errorMessage: ChatMessageItem = {
        id: `ERR-${Date.now()}`,
        sender: 'assistant',
        timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        error: err.message || 'An error occurred during execution.',
      };

      const sessionWithError: ChatSession = {
        ...sessionWithUserMsg,
        updatedAt: new Date().toISOString(),
        messages: [...sessionWithUserMsg.messages, errorMessage],
      };

      const errorSessions = intermediateSessions.map((s) => (s.id === currentSession!.id ? sessionWithError : s));
      setSessions(errorSessions);
      persistSessionsAndProjects(errorSessions);
    } finally {
      setIsLoading(false);
      setExecutionStartTime(null);
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleSend();
    }
  };

  const handleClearCurrentChat = async () => {
    if (!activeSession) return;
    const updated = sessions.map((s) => (s.id === activeSession.id ? { ...s, messages: [], updatedAt: new Date().toISOString() } : s));
    setSessions(updated);
    persistSessionsAndProjects(updated);
  };

  const handleSignOut = async () => {
    try {
      await logoutUser();
    } catch (e) {
      console.error('Sign out error:', e);
    }
  };

  // Loading screen
  if (authLoading) {
    return (
      <div className="flex items-center justify-center min-h-screen bg-black text-white font-mono text-xs">
        <div className="flex items-center space-x-2">
          <div className="w-2.5 h-2.5 border-t border-r border-white rounded-full animate-spin"></div>
          <span className="tracking-widest uppercase text-neutral-400">Authenticating...</span>
        </div>
      </div>
    );
  }

  // Unauthenticated screen
  if (!currentUser) {
    return <AuthScreen onAuthenticated={() => {}} />;
  }

  const configuredKeysCount = [
    byokKeys.geminiKey,
    byokKeys.groqKey,
    byokKeys.openRouterKey,
    byokKeys.openAIKey,
  ].filter(Boolean).length;

  return (
    <div className="flex h-screen bg-[var(--atlas-bg)] text-[var(--atlas-text-primary)] font-sans antialiased overflow-hidden selection:bg-neutral-800 selection:text-white">
      {/* ========================================================================= */}
      {/* 1. CHATGPT-STYLE SIDEBAR (Projects & Chats)                               */}
      {/* ========================================================================= */}
      <Sidebar
        isOpen={isSidebarOpen}
        onToggle={() => setIsSidebarOpen(!isSidebarOpen)}
        sessions={sessions}
        activeSessionId={activeSession?.id || null}
        onSelectSession={handleSelectSession}
        onNewChat={handleNewChat}
        onRenameSession={handleRenameSession}
        onDeleteSession={handleDeleteSession}
        projects={projects}
        onCreateProject={() => setProjectModalState({ isOpen: true, initialProject: null })}
        onEditProject={(p) => setProjectModalState({ isOpen: true, initialProject: p })}
        onDeleteProject={handleDeleteProject}
        onMoveChat={(chat) => setMoveChatModalState({ isOpen: true, chat })}
        onOpenSettings={() => openSettings()}
        onSignOut={handleSignOut}
        currentUser={currentUser}
        activeProjectId={activeSession?.projectId || null}
        currentView={currentView}
        onSelectView={setCurrentView}
      />

      {/* ========================================================================= */}
      {/* 2. MAIN WORKSPACE / CHAT INTERFACE                                        */}
      {/* ========================================================================= */}
      <div className="flex-1 flex flex-col h-screen overflow-hidden min-w-0">
        {/* Top Header — quiet utility layer; the conversation stays primary */}
        <header className="h-12 px-3 md:px-5 flex items-center justify-between z-30 shrink-0">
          {/* Left: Sidebar Toggle & Active Chat Title */}
          <div className="flex items-center space-x-2.5 truncate min-w-0 flex-1 pr-2">
            <button
              onClick={() => setIsSidebarOpen(!isSidebarOpen)}
              title={isSidebarOpen ? 'Collapse Sidebar' : 'Open Sidebar'}
              className="p-1.5 rounded-[var(--radius-control)] text-[var(--atlas-text-muted)] hover:text-[var(--atlas-text-primary)] hover:bg-[var(--atlas-hover)] transition-colors cursor-pointer shrink-0"
            >
              {isSidebarOpen ? <PanelLeftClose className="w-4 h-4" /> : <PanelLeft className="w-4 h-4" />}
            </button>

            {/* Active Project Pill if assigned */}
            {activeProject && (
              <div
                title={activeProject.goal ? `Project Goal: ${activeProject.goal}` : activeProject.name}
                className="hidden sm:flex items-center space-x-1.5 px-2 py-0.5 rounded-[var(--radius-control)] bg-[var(--atlas-surface-2)] text-[10px] font-mono text-[var(--atlas-text-secondary)] shrink-0"
              >
                <Folder className="w-3 h-3 text-[var(--atlas-text-muted)]" />
                <span className="truncate max-w-[130px] font-semibold text-[var(--atlas-text-primary)]">{activeProject.name}</span>
              </div>
            )}

            <span className="text-xs font-mono font-medium text-[var(--atlas-text-secondary)] truncate">
              {currentView === 'engine'
                ? 'Atlas Engine'
                : currentView === 'automations'
                ? 'Automations'
                : activeSession?.title || 'Atlas Directives'}
            </span>
          </div>

          {/* Center: Active Provider / Custom Keys — understated status */}
          <div className="hidden lg:flex items-center space-x-2 text-[10px] font-mono text-[var(--atlas-text-muted)] shrink-0">
            <span className="w-1.5 h-1.5 rounded-full bg-white/70 animate-pulse"></span>
            <span>
              {configuredKeysCount > 0
                ? `${configuredKeysCount} Custom Key${configuredKeysCount > 1 ? 's' : ''} Active`
                : 'Default Constellation Active'}
            </span>
          </div>

          {/* Right: Actions */}
          <div className="flex items-center space-x-1.5 shrink-0">
            <button
              onClick={() => handleNewChat()}
              title="New Chat (⌘N)"
              className="hidden sm:flex items-center space-x-1 px-2 py-1 rounded-[var(--radius-control)] text-[var(--atlas-text-secondary)] hover:text-[var(--atlas-text-primary)] hover:bg-[var(--atlas-hover)] transition-colors cursor-pointer text-xs font-mono"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>New</span>
            </button>

            {currentMessages.length > 0 && (
              <button
                onClick={handleClearCurrentChat}
                title="Clear Current Conversation"
                className="p-1.5 rounded-[var(--radius-control)] text-[var(--atlas-text-muted)] hover:text-[var(--atlas-text-primary)] hover:bg-[var(--atlas-hover)] transition-colors cursor-pointer"
              >
                <RotateCcw className="w-4 h-4" />
              </button>
            )}

            {/* Settings Trigger */}
            <button
              onClick={() => openSettings()}
              title="Account, Backup & API Keys"
              className="flex items-center space-x-1.5 px-2.5 py-1 rounded-[var(--radius-control)] text-[var(--atlas-text-secondary)] hover:text-[var(--atlas-text-primary)] hover:bg-[var(--atlas-hover)] transition-colors cursor-pointer text-xs font-mono"
            >
              <Settings className="w-3.5 h-3.5" />
              <span className="hidden sm:inline text-[11px]">Settings</span>
            </button>
          </div>
        </header>

        {currentView === 'automations' && (
          <React.Suspense fallback={<div className="flex-1 flex items-center justify-center text-[11px] font-mono text-[var(--atlas-text-muted)]">Loading Automations…</div>}>
            <AutomationsView />
          </React.Suspense>
        )}

        {currentView === 'engine' && (
          <React.Suspense fallback={<div className="flex-1 flex items-center justify-center text-[11px] font-mono text-[var(--atlas-text-muted)]">Loading Atlas Engine…</div>}>
            <EngineApp currentUser={currentUser} aceProjects={projects.map((p) => ({ id: p.id, name: p.name }))} />
          </React.Suspense>
        )}

        {currentView === 'chat' && (<>
        {/* Project Goal Header Banner if Chat is in a Project */}
        {activeProject?.goal && (
          <div className="px-4 py-1.5 bg-[var(--atlas-surface-1)] flex items-center justify-between text-[11px] font-mono text-[var(--atlas-text-muted)] shrink-0">
            <div className="flex items-center space-x-2 truncate">
              <Target className="w-3 h-3 shrink-0" />
              <span className="font-semibold uppercase text-[10px] tracking-wider">Project Goal:</span>
              <span className="text-[var(--atlas-text-secondary)] truncate">{activeProject.goal}</span>
            </div>
            <button
              onClick={() => setProjectModalState({ isOpen: true, initialProject: activeProject })}
              className="text-[10px] text-[var(--atlas-text-muted)] hover:text-[var(--atlas-text-primary)] underline shrink-0 cursor-pointer ml-2"
            >
              Edit Project
            </button>
          </div>
        )}

        {/* Chat Stream / Response Window — one continuous conversational canvas */}
        <main className="flex-1 overflow-y-auto px-4 md:px-6 py-8 max-w-3xl w-full mx-auto">
          {currentMessages.length === 0 ? (
            /* Empty State */
            <div className="h-full flex flex-col items-center justify-center text-center max-w-md mx-auto space-y-3 my-auto pt-16">
              {activeProject ? (
                <div className="space-y-2">
                  <div className="w-8 h-8 mx-auto rounded-[var(--radius-surface)] bg-[var(--atlas-surface-2)] flex items-center justify-center">
                    <Folder className="w-4 h-4 text-[var(--atlas-text-secondary)]" />
                  </div>
                  <h2 className="text-sm font-mono font-bold tracking-wider uppercase text-[var(--atlas-text-primary)]">
                    {activeProject.name}
                  </h2>
                  <p className="text-xs text-[var(--atlas-text-muted)] font-mono">
                    {activeProject.goal || 'Project Workspace ready. Send directives below.'}
                  </p>
                </div>
              ) : (
                <div className="space-y-1">
                  <h2 className="text-sm font-mono font-medium tracking-wider uppercase text-[var(--atlas-text-primary)]">
                    Atlas Intelligence Swarm
                  </h2>
                  <p className="text-xs text-[var(--atlas-text-muted)] font-mono">
                    Ready for directives. Enter prompt below.
                  </p>
                </div>
              )}
            </div>
          ) : (
            /* Message List */
            currentMessages.map((msg) => (
              <ChatMessage key={msg.id} message={msg} onDmlGateAction={handleDmlGateAction} dmlActing={dmlActing} onOpenKeys={() => openSettings('keys')} />
            ))
          )}

          {/* Live Thinking Indicator */}
          {isLoading && executionStartTime && <ThinkingIndicator startTime={executionStartTime} />}

          <div ref={chatEndRef} />
        </main>

        {/* Bottom Prompt Typing Bar — the one surface with real visual weight */}
        <footer className="p-4 md:px-6 pb-5 max-w-3xl w-full mx-auto shrink-0 z-20">
          <div className="bg-[var(--atlas-surface-1)] rounded-[var(--radius-composer)] p-2.5 space-y-2 ring-1 ring-[var(--atlas-divider)]">
            {/* Optional Context / Constraints Input */}
            {showContextField && (
              <div className="px-1 pt-0.5 flex items-center gap-2">
                <input
                  type="text"
                  value={contextInput}
                  onChange={(e) => setContextInput(e.target.value)}
                  placeholder="Constraints / SLA (e.g. latency < 20ms, p99, 99.99% availability)..."
                  className="w-full bg-[var(--atlas-surface-2)] rounded-[var(--radius-control)] px-2.5 py-1 text-xs text-[var(--atlas-text-primary)] placeholder-[var(--atlas-text-muted)] focus:outline-none ring-1 ring-transparent focus:ring-[var(--atlas-divider)] font-mono"
                />
                <button
                  type="button"
                  onClick={() => {
                    setContextInput('');
                    setShowContextField(false);
                  }}
                  className="p-1 text-[var(--atlas-text-muted)] hover:text-[var(--atlas-text-primary)] rounded-[var(--radius-control)] hover:bg-[var(--atlas-hover)] transition-colors cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            )}

            {/* Multimodal Attachment Drag & Drop Area and Attachment Chips */}
            <MultimodalAttachmentUploader
              attachments={attachments}
              onAttachmentsChange={setAttachments}
              disabled={isLoading}
              triggerRef={uploadTriggerRef}
            />

            {/* Main Input Textarea */}
            <div className="flex items-end gap-2 px-1">
              <textarea
                ref={textareaRef}
                value={promptInput}
                onChange={(e) => setPromptInput(e.target.value)}
                onKeyDown={handleKeyDown}
                disabled={isLoading}
                rows={2}
                placeholder={
                  activeProject?.name
                    ? `Directive for ${activeProject.name}...`
                    : attachments.length > 0
                    ? `Describe task for ${attachments.length} attached file${attachments.length > 1 ? 's' : ''}...`
                    : 'Enter directive or system evaluation query...'
                }
                className="flex-1 bg-transparent border-0 text-xs md:text-sm text-[var(--atlas-text-primary)] placeholder-[var(--atlas-text-muted)] focus:outline-none resize-none leading-relaxed font-sans max-h-32 min-h-[38px] p-1"
              />

              <button
                onClick={() => handleSend()}
                disabled={isLoading || (!promptInput.trim() && attachments.length === 0)}
                className="p-2 rounded-[var(--radius-control)] bg-white text-black disabled:opacity-30 hover:bg-neutral-200 transition-colors cursor-pointer shrink-0 font-medium"
              >
                <ArrowUp className="w-4 h-4" />
              </button>
            </div>

            {/* Controls: Attachments, Constraints & Full Swarm — system-state treatments, not form widgets */}
            <div className="flex items-center justify-between pt-1 px-1 text-[11px] text-[var(--atlas-text-muted)] font-mono">
              <div className="flex items-center space-x-2">
                <AttachFileButton
                  onClick={() => uploadTriggerRef.current?.()}
                  disabled={isLoading}
                  attachmentsCount={attachments.length}
                />

                {!showContextField && (
                  <button
                    type="button"
                    onClick={() => setShowContextField(true)}
                    className="flex items-center space-x-1 px-1.5 py-0.5 rounded-[var(--radius-control)] hover:bg-[var(--atlas-hover)] text-[var(--atlas-text-muted)] hover:text-[var(--atlas-text-primary)] transition-colors cursor-pointer"
                  >
                    <Plus className="w-3 h-3" />
                    <span>Constraints</span>
                  </button>
                )}

                <DmlModeToggle mode={dmlMode} onChange={setDmlMode} disabled={isLoading} />

                {linkedEngineProject && (
                  <button
                    type="button"
                    onClick={() => setEngineDataPinned(!engineDataPinned)}
                    title={`Linked Engine project "${linkedEngineProject.name}" — pin to attach its live task/goal data to every message, or use @engine / /tasks for a one-off`}
                    className={`flex items-center space-x-1.5 px-1.5 py-0.5 rounded-[var(--radius-control)] transition-colors cursor-pointer ${
                      engineDataPinned
                        ? 'bg-[var(--atlas-active)] text-[var(--atlas-text-primary)]'
                        : 'hover:bg-[var(--atlas-hover)] text-[var(--atlas-text-muted)] hover:text-[var(--atlas-text-primary)]'
                    }`}
                  >
                    <span className={`w-1.5 h-1.5 rounded-full ${engineDataPinned ? 'bg-emerald-400' : 'bg-[var(--atlas-text-muted)] opacity-60'}`} />
                    <span>{engineDataPinned ? 'Engine data · ON' : 'Engine data'}</span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => setExplicitSwarm(!explicitSwarm)}
                  title="Full Swarm — route through the Tier-3 specialist constellation"
                  className={`flex items-center space-x-1.5 px-1.5 py-0.5 rounded-[var(--radius-control)] transition-colors cursor-pointer ${
                    explicitSwarm
                      ? 'bg-[var(--atlas-active)] text-[var(--atlas-text-primary)]'
                      : 'hover:bg-[var(--atlas-hover)] text-[var(--atlas-text-muted)] hover:text-[var(--atlas-text-primary)]'
                  }`}
                >
                  <span className={explicitSwarm ? 'text-white' : ''}>◇</span>
                  <span className={explicitSwarm ? 'font-semibold tracking-wider' : ''}>
                    {explicitSwarm ? 'SWARM · T3' : 'Swarm'}
                  </span>
                </button>
              </div>

              <div className="hidden sm:flex items-center space-x-1 text-[10px] text-[var(--atlas-text-muted)] font-mono">
                <span>Press <kbd className="px-1 py-0.5 rounded bg-[var(--atlas-surface-2)] text-[var(--atlas-text-secondary)]">Enter</kbd> to send</span>
              </div>
            </div>
          </div>
        </footer>
        </>)}
      </div>

      {/* ========================================================================= */}
      {/* 3. MODALS & POPUPS                                                        */}
      {/* ========================================================================= */}
      {/* Settings Modal (Account, Backup & BYOK) */}
      <SettingsModal
        isOpen={isSettingsOpen}
        onClose={() => {
          setIsSettingsOpen(false);
          setSettingsInitialTab(undefined);
        }}
        onKeysUpdated={(keys) => setByokKeys(keys)}
        currentUser={currentUser}
        initialTab={settingsInitialTab}
      />

      {/* Welcome / API Key Onboarding Popup */}
      {showWelcomePopup && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/70 backdrop-blur-sm p-4">
          <div className="relative w-full max-w-md bg-[var(--atlas-surface-1)] rounded-[var(--radius-composer)] ring-1 ring-[var(--atlas-divider)] shadow-2xl p-6">
            <button
              onClick={dismissWelcomePopup}
              className="absolute top-3 right-3 text-neutral-500 hover:text-white transition-colors"
              aria-label="Dismiss"
            >
              <X className="w-4 h-4" />
            </button>

            <div className="flex items-center gap-2.5 mb-4">
              <KeyRound className="w-5 h-5 text-emerald-400" />
              <h2 className="text-lg font-semibold text-white tracking-tight">Welcome to ATLAS</h2>
            </div>

            <p className="text-sm text-neutral-300 leading-relaxed mb-2">
              ATLAS routes your requests across the AI providers you connect — Gemini, Groq,
              OpenRouter, OpenAI/OpenAI-compatible, and Cloudflare Workers AI — using
              <span className="text-white font-medium"> your own API keys</span>. Drop in any additional
              OpenAI-compatible endpoint as a custom provider.
            </p>
            <p className="text-sm text-neutral-400 leading-relaxed mb-5">
              {hasAnyByokKey
                ? 'You already have a key saved — you\'re all set. Add more anytime for deeper failover.'
                : 'No keys detected yet. Without one, the AI engine won\'t respond. A Gemini key from Google AI Studio is the quickest way to get online, and each extra provider adds failover depth.'}
            </p>

            {!hasAnyByokKey && (
              <button
                onClick={() => {
                  dismissWelcomePopup();
                  openSettings('keys');
                }}
                className="w-full mb-2 px-4 py-2 bg-emerald-500 hover:bg-emerald-400 text-black text-sm font-semibold rounded-lg transition-colors"
              >
                Add a Free API Key
              </button>
            )}
            <button
              onClick={dismissWelcomePopup}
              className="w-full px-4 py-2 text-sm text-neutral-500 hover:text-neutral-300 transition-colors"
            >
              Dismiss
            </button>
          </div>
        </div>
      )}

      {/* Project Creation & Editing Modal */}
      <ProjectModal
        isOpen={projectModalState.isOpen}
        onClose={() => setProjectModalState({ isOpen: false, initialProject: null })}
        initialProject={projectModalState.initialProject}
        onSave={handleSaveProject}
        onDelete={handleDeleteProject}
      />

      {/* Move Chat to Project Modal */}
      <MoveChatModal
        isOpen={moveChatModalState.isOpen}
        onClose={() => setMoveChatModalState({ isOpen: false, chat: null })}
        chat={moveChatModalState.chat}
        projects={projects}
        onAssignProject={handleAssignProject}
      />
    </div>
  );
}
