import React, { useState, useRef, useMemo, useEffect } from 'react';
import {
  Task,
  Project,
  Priority,
  SectorTag,
  TaskStatus,
} from '../../types';
import {
  Workflow,
  Plus,
  Trash2,
  Edit3,
  CheckCircle2,
  Circle,
  Play,
  Zap,
  Search,
  Filter,
  Maximize2,
  Minimize2,
  Move,
  AlertTriangle,
  ArrowRight,
  Layers,
  ChevronRight,
  ChevronLeft,
  RotateCcw,
  Sparkles,
  X,
  Link2,
} from 'lucide-react';

interface NodeFlowViewProps {
  tasks: Task[];
  projects?: Project[];
  onUpdateTask: (task: Task) => void;
  onAddTask: (task: Omit<Task, 'id' | 'createdAt' | 'completedSessions'>) => void;
  onDeleteTask: (taskId: string) => void;
  onStartFocusOnTask: (task: Task) => void;
}

export const NodeFlowView: React.FC<NodeFlowViewProps> = ({
  tasks,
  projects = [],
  onUpdateTask,
  onAddTask,
  onDeleteTask,
  onStartFocusOnTask,
}) => {
  // Canvas Transform State (Pan & Zoom)
  const [zoom, setZoom] = useState<number>(1);
  const [pan, setPan] = useState<{ x: number; y: number }>({ x: 40, y: 40 });
  const [isPanning, setIsPanning] = useState<boolean>(false);
  const [panStart, setPanStart] = useState<{ x: number; y: number }>({ x: 0, y: 0 });

  // Side Panel State
  const [isPanelOpen, setIsPanelOpen] = useState<boolean>(true);
  const [depotSearch, setDepotSearch] = useState<string>('');
  const [depotSector, setDepotSector] = useState<string>('all');
  const [depotStatus, setDepotStatus] = useState<string>('all');

  // Dragging Node State
  const [draggingNodeId, setDraggingNodeId] = useState<string | null>(null);
  const [dragOffset, setDragOffset] = useState<{ x: number; y: number }>({ x: 0, y: 0 });

  // Cable Connection State
  const [connectingFromId, setConnectingFromId] = useState<string | null>(null);
  const [mouseCanvasPos, setMouseCanvasPos] = useState<{ x: number; y: number } | null>(null);

  // Edit Task Modal State
  const [editingTask, setEditingTask] = useState<Task | null>(null);

  const canvasRef = useRef<HTMLDivElement>(null);

  // Auto-pan refs for edge dragging
  const autoPanSpeedRef = useRef<{ x: number; y: number }>({ x: 0, y: 0 });
  const lastClientPosRef = useRef<{ x: number; y: number } | null>(null);
  const draggingNodeIdRef = useRef<string | null>(null);
  draggingNodeIdRef.current = draggingNodeId;
  const dragOffsetRef = useRef<{ x: number; y: number }>({ x: 0, y: 0 });
  dragOffsetRef.current = dragOffset;
  const tasksRef = useRef<Task[]>(tasks);
  tasksRef.current = tasks;
  const onUpdateTaskRef = useRef(onUpdateTask);
  onUpdateTaskRef.current = onUpdateTask;

  // Edge Auto-Pan RAF Loop
  useEffect(() => {
    if (!draggingNodeId && !connectingFromId) {
      autoPanSpeedRef.current = { x: 0, y: 0 };
      return;
    }

    let animId: number;
    const tick = () => {
      const { x: sx, y: sy } = autoPanSpeedRef.current;
      if (sx !== 0 || sy !== 0) {
        setPan((prevPan) => {
          const nextPanX = prevPan.x + sx;
          const nextPanY = prevPan.y + sy;

          if (draggingNodeIdRef.current && lastClientPosRef.current && canvasRef.current) {
            const rect = canvasRef.current.getBoundingClientRect();
            const mouseX = (lastClientPosRef.current.x - rect.left - nextPanX) / zoom;
            const mouseY = (lastClientPosRef.current.y - rect.top - nextPanY) / zoom;

            const activeTask = tasksRef.current.find((t) => t.id === draggingNodeIdRef.current);
            if (activeTask) {
              onUpdateTaskRef.current({
                ...activeTask,
                nodePosition: {
                  x: Math.max(10, Math.round(mouseX - dragOffsetRef.current.x)),
                  y: Math.max(10, Math.round(mouseY - dragOffsetRef.current.y)),
                },
              });
            }
          }

          return { x: nextPanX, y: nextPanY };
        });
      }
      animId = requestAnimationFrame(tick);
    };

    animId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(animId);
  }, [draggingNodeId, connectingFromId, zoom]);

  // Deployed Tasks on Canvas (tasks that have nodePosition defined)
  const deployedTasks = useMemo(() => {
    return tasks.filter((t) => t.nodePosition !== undefined);
  }, [tasks]);

  // Undeployed Tasks (in depot)
  const undeployedTasks = useMemo(() => {
    return tasks.filter((t) => t.nodePosition === undefined);
  }, [tasks]);

  // Filtered Depot Tasks
  const filteredDepotTasks = useMemo(() => {
    return tasks.filter((t) => {
      if (depotSearch.trim() && !t.title.toLowerCase().includes(depotSearch.toLowerCase())) {
        return false;
      }
      if (depotSector !== 'all' && t.sector !== depotSector) {
        return false;
      }
      if (depotStatus !== 'all') {
        const st = t.status || (t.completed ? 'done' : 'todo');
        if (st !== depotStatus) return false;
      }
      return true;
    });
  }, [tasks, depotSearch, depotSector, depotStatus]);

  // Calculate Critical Path and Tree Statistics
  const treeStats = useMemo(() => {
    const deployed = tasks.filter((t) => t.nodePosition !== undefined);
    const totalDeployed = deployed.length;
    const completedDeployed = deployed.filter(
      (t) => t.completed || t.status === 'done'
    ).length;
    const progressPct =
      totalDeployed > 0 ? Math.round((completedDeployed / totalDeployed) * 100) : 0;

    // Blocked tasks: Has uncompleted prerequisites
    const blockedCount = deployed.filter((t) => {
      if (t.completed || t.status === 'done') return false;
      if (!t.prerequisiteIds || t.prerequisiteIds.length === 0) return false;
      return t.prerequisiteIds.some((preId) => {
        const preTask = tasks.find((p) => p.id === preId);
        return preTask ? !preTask.completed && preTask.status !== 'done' : false;
      });
    }).length;

    // Calculate max path length in sessions
    const taskMap = new Map<string, Task>(tasks.map((t) => [t.id, t]));
    const memoPath = new Map<string, number>();

    const getLongestPathSessions = (taskId: string): number => {
      if (memoPath.has(taskId)) return memoPath.get(taskId)!;
      const t = taskMap.get(taskId);
      if (!t) return 0;

      let maxPreSessions = 0;
      if (t.prerequisiteIds && t.prerequisiteIds.length > 0) {
        for (const preId of t.prerequisiteIds) {
          maxPreSessions = Math.max(maxPreSessions, getLongestPathSessions(preId));
        }
      }

      const total = (t.estimatedSessions || 1) + maxPreSessions;
      memoPath.set(taskId, total);
      return total;
    };

    let maxPathSessions = 0;
    deployed.forEach((t) => {
      maxPathSessions = Math.max(maxPathSessions, getLongestPathSessions(t.id));
    });

    return {
      totalDeployed,
      completedDeployed,
      progressPct,
      blockedCount,
      maxPathSessions,
    };
  }, [tasks]);

  // Handle Deploy Task to Canvas
  const handleDeployTask = (taskId: string) => {
    const task = tasks.find((t) => t.id === taskId);
    if (!task) return;

    // Calculate default position centered on view
    const currentDeployedCount = deployedTasks.length;
    const cols = 3;
    const row = Math.floor(currentDeployedCount / cols);
    const col = currentDeployedCount % cols;

    const defaultX = 120 + col * 320;
    const defaultY = 120 + row * 220;

    onUpdateTask({
      ...task,
      nodePosition: task.nodePosition || { x: defaultX, y: defaultY },
    });
  };

  // Remove Task Node from Canvas
  const handleRemoveNodeFromCanvas = (taskId: string) => {
    const task = tasks.find((t) => t.id === taskId);
    if (!task) return;

    // Remove nodePosition
    const updated = { ...task };
    delete updated.nodePosition;
    onUpdateTask(updated);

    // Also remove prerequisite links pointing to this node
    tasks.forEach((t) => {
      if (t.prerequisiteIds?.includes(taskId)) {
        onUpdateTask({
          ...t,
          prerequisiteIds: t.prerequisiteIds.filter((id) => id !== taskId),
        });
      }
    });
  };

  // Canvas Pan Handlers
  const handleMouseDownCanvas = (e: React.MouseEvent) => {
    if ((e.target as HTMLElement).closest('.nodal-card') || (e.target as HTMLElement).closest('.nodal-port')) {
      return;
    }
    setIsPanning(true);
    setPanStart({ x: e.clientX - pan.x, y: e.clientY - pan.y });
  };

  const handleMouseMoveCanvas = (e: React.MouseEvent) => {
    if (isPanning) {
      setPan({ x: e.clientX - panStart.x, y: e.clientY - panStart.y });
    }

    if (canvasRef.current) {
      const rect = canvasRef.current.getBoundingClientRect();
      const canvasX = (e.clientX - rect.left - pan.x) / zoom;
      const canvasY = (e.clientY - rect.top - pan.y) / zoom;
      setMouseCanvasPos({ x: canvasX, y: canvasY });

      // Edge Auto-Pan Speed Calculation
      if (draggingNodeId || connectingFromId) {
        lastClientPosRef.current = { x: e.clientX, y: e.clientY };
        const edgeMargin = 70;
        let speedX = 0;
        let speedY = 0;

        if (e.clientX < rect.left + edgeMargin) {
          speedX = Math.min(18, (rect.left + edgeMargin - e.clientX) * 0.35);
        } else if (e.clientX > rect.right - edgeMargin) {
          speedX = -Math.min(18, (e.clientX - (rect.right - edgeMargin)) * 0.35);
        }

        if (e.clientY < rect.top + edgeMargin) {
          speedY = Math.min(18, (rect.top + edgeMargin - e.clientY) * 0.35);
        } else if (e.clientY > rect.bottom - edgeMargin) {
          speedY = -Math.min(18, (e.clientY - (rect.bottom - edgeMargin)) * 0.35);
        }

        autoPanSpeedRef.current = { x: speedX, y: speedY };
      } else {
        autoPanSpeedRef.current = { x: 0, y: 0 };
      }
    }

    if (draggingNodeId) {
      const task = tasks.find((t) => t.id === draggingNodeId);
      if (task && canvasRef.current) {
        const rect = canvasRef.current.getBoundingClientRect();
        const newX = Math.round((e.clientX - rect.left - pan.x) / zoom - dragOffset.x);
        const newY = Math.round((e.clientY - rect.top - pan.y) / zoom - dragOffset.y);
        onUpdateTask({
          ...task,
          nodePosition: { x: Math.max(10, newX), y: Math.max(10, newY) },
        });
      }
    }
  };

  const handleMouseUpCanvas = () => {
    setIsPanning(false);
    setDraggingNodeId(null);
    autoPanSpeedRef.current = { x: 0, y: 0 };
  };

  // Node Drag Start
  const handleNodeDragStart = (e: React.MouseEvent, taskId: string) => {
    e.stopPropagation();
    const task = tasks.find((t) => t.id === taskId);
    if (!task || !task.nodePosition || !canvasRef.current) return;

    const rect = canvasRef.current.getBoundingClientRect();
    const mouseX = (e.clientX - rect.left - pan.x) / zoom;
    const mouseY = (e.clientY - rect.top - pan.y) / zoom;

    setDraggingNodeId(taskId);
    setDragOffset({
      x: mouseX - task.nodePosition.x,
      y: mouseY - task.nodePosition.y,
    });
  };

  // Handle Prerequisite Connection Creation
  const handlePortClick = (taskId: string, portType: 'input' | 'output') => {
    if (portType === 'output') {
      // Start connecting line from this node
      setConnectingFromId(taskId);
    } else if (portType === 'input') {
      if (connectingFromId && connectingFromId !== taskId) {
        // Link connectingFromId as prerequisite to taskId
        const targetTask = tasks.find((t) => t.id === taskId);
        if (targetTask) {
          const currentPres = targetTask.prerequisiteIds || [];
          if (!currentPres.includes(connectingFromId)) {
            onUpdateTask({
              ...targetTask,
              prerequisiteIds: [...currentPres, connectingFromId],
            });
          }
        }
        setConnectingFromId(null);
      }
    }
  };

  // Disconnect Prerequisite Cable
  const handleRemoveDependency = (targetTaskId: string, preId: string) => {
    const targetTask = tasks.find((t) => t.id === targetTaskId);
    if (targetTask && targetTask.prerequisiteIds) {
      onUpdateTask({
        ...targetTask,
        prerequisiteIds: targetTask.prerequisiteIds.filter((id) => id !== preId),
      });
    }
  };

  // Auto Arrange Nodes into Topological Columns
  const handleAutoArrangeTechTree = () => {
    const deployed = tasks.filter((t) => t.nodePosition !== undefined);
    if (deployed.length === 0) return;

    // Group tasks into levels based on prerequisite count & chain depth
    const levels = new Map<string, number>();

    const getLevel = (taskId: string, visited = new Set<string>()): number => {
      if (visited.has(taskId)) return 0;
      if (levels.has(taskId)) return levels.get(taskId)!;

      visited.add(taskId);
      const task = tasks.find((t) => t.id === taskId);
      if (!task || !task.prerequisiteIds || task.prerequisiteIds.length === 0) {
        levels.set(taskId, 0);
        return 0;
      }

      let maxLevel = 0;
      for (const preId of task.prerequisiteIds) {
        maxLevel = Math.max(maxLevel, getLevel(preId, new Set(visited)) + 1);
      }

      levels.set(taskId, maxLevel);
      return maxLevel;
    };

    deployed.forEach((t) => getLevel(t.id));

    // Group tasks by level
    const levelGroups: Record<number, Task[]> = {};
    deployed.forEach((t) => {
      const lvl = levels.get(t.id) || 0;
      if (!levelGroups[lvl]) levelGroups[lvl] = [];
      levelGroups[lvl].push(t);
    });

    // Assign positions
    Object.keys(levelGroups).forEach((lvlStr) => {
      const lvl = parseInt(lvlStr, 10);
      const group = levelGroups[lvl];
      group.forEach((task, idx) => {
        const x = 100 + lvl * 340;
        const y = 100 + idx * 210;
        onUpdateTask({
          ...task,
          nodePosition: { x, y },
        });
      });
    });

    setPan({ x: 50, y: 50 });
    setZoom(1);
  };

  // Edit Task Submit
  const handleSaveEditedTask = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingTask || !editingTask.title.trim()) return;

    onUpdateTask(editingTask);
    setEditingTask(null);
  };

  return (
    <div className="space-y-4 font-mono select-none">
      {/* Top Tech-Tree Header & Calculator Bar */}
      <div className="p-4 rounded-xl bg-[var(--atlas-surface-1)] border border-[var(--atlas-divider)] flex flex-col lg:flex-row items-start lg:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <div className="p-1.5 rounded bg-[var(--atlas-surface-2)] text-[var(--atlas-text-secondary)] border border-[var(--atlas-divider)]">
              <Workflow className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base font-bold text-[var(--atlas-text-primary)] uppercase tracking-wide flex items-center gap-2">
                <span>TACTICAL NODAL TECH TREE & FLOW CANVAS</span>
                <span className="text-[10px] bg-[var(--atlas-surface-2)] text-[var(--atlas-text-secondary)] px-2 py-0.5 rounded border border-[var(--atlas-divider)]">
                  REAL-TIME DEPENDENCY GRAPH
                </span>
              </h2>
              <p className="text-xs text-[var(--atlas-text-secondary)]">
                Drag tasks from depot, map prerequisites, link workflows, and compute critical path productivity.
              </p>
            </div>
          </div>
        </div>

        {/* Productivity Analytics Badge */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 w-full lg:w-auto text-xs">
          <div className="p-2.5 rounded bg-[var(--atlas-surface-2)] border border-[var(--atlas-divider)] text-center">
            <div className="text-[9px] text-[var(--atlas-text-secondary)] uppercase font-bold">DEPLOYED NODES</div>
            <div className="text-sm font-black text-[var(--atlas-text-secondary)] mt-0.5">
              {treeStats.completedDeployed} / {treeStats.totalDeployed} ({treeStats.progressPct}%)
            </div>
          </div>

          <div className="p-2.5 rounded bg-[var(--atlas-surface-2)] border border-[var(--atlas-divider)] text-center">
            <div className="text-[9px] text-[var(--atlas-text-secondary)] uppercase font-bold">CRITICAL PATH TIME</div>
            <div className="text-sm font-black text-[var(--atlas-text-secondary)] mt-0.5 flex items-center justify-center gap-1">
              <Zap className="w-3.5 h-3.5 text-[var(--atlas-text-secondary)] inline" />
              <span>{treeStats.maxPathSessions * 25}m ({treeStats.maxPathSessions}⚡)</span>
            </div>
          </div>

          <div className="p-2.5 rounded bg-[var(--atlas-surface-2)] border border-[var(--atlas-divider)] text-center">
            <div className="text-[9px] text-[var(--atlas-text-secondary)] uppercase font-bold">BLOCKED NODES</div>
            <div className={`text-sm font-black mt-0.5 ${treeStats.blockedCount > 0 ? 'text-rose-400' : 'text-[var(--atlas-text-secondary)]'}`}>
              {treeStats.blockedCount} Tasks
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              onClick={handleAutoArrangeTechTree}
              title="Auto Organize Nodes into Tech Tree Hierarchy"
              className="w-full h-full px-3 py-2 rounded bg-[var(--atlas-text-primary)] hover:bg-white text-[var(--atlas-bg)] font-black text-xs uppercase tracking-wider flex items-center justify-center gap-1.5 transition-all cursor-pointer shadow-md"
            >
              <Sparkles className="w-4 h-4" />
              <span>AUTO-LAYOUT</span>
            </button>
          </div>
        </div>
      </div>

      {/* Main Workspace Layout: Side Depot Panel + Interactive Node Canvas */}
      <div className="relative w-full h-[620px] rounded-xl border border-[var(--atlas-divider)] bg-[var(--atlas-surface-2)] overflow-hidden flex">
        {/* Left Side Depot Drawer Panel */}
        <div
          className={`transition-all duration-300 z-20 h-full bg-[var(--atlas-surface-1)]/95 border-r border-[var(--atlas-divider)] flex flex-col shrink-0 ${
            isPanelOpen ? 'w-80' : 'w-12'
          }`}
        >
          {/* Panel Header */}
          <div className="p-3 border-b border-[var(--atlas-divider)] flex items-center justify-between bg-[var(--atlas-surface-1)]">
            {isPanelOpen ? (
              <div className="flex items-center gap-2">
                <Layers className="w-4 h-4 text-[var(--atlas-text-secondary)]" />
                <span className="text-xs font-bold text-[var(--atlas-text-primary)] uppercase tracking-wider">
                  TASK DEPOT ({undeployedTasks.length} UNPLACED)
                </span>
              </div>
            ) : null}

            <button
              onClick={() => setIsPanelOpen(!isPanelOpen)}
              className="p-1 rounded text-[var(--atlas-text-secondary)] hover:text-[var(--atlas-text-secondary)] hover:bg-[var(--atlas-surface-3)] mx-auto cursor-pointer"
              title={isPanelOpen ? 'Collapse Side Depot' : 'Expand Side Depot'}
            >
              {isPanelOpen ? <ChevronLeft className="w-4 h-4" /> : <ChevronRight className="w-4 h-4" />}
            </button>
          </div>

          {/* Panel Content */}
          {isPanelOpen && (
            <div className="p-3 space-y-3 flex-1 overflow-y-auto custom-scrollbar">
              {/* Search & Filter Inputs */}
              <div className="space-y-2">
                <div className="relative">
                  <Search className="w-3.5 h-3.5 absolute left-2.5 top-2.5 text-[var(--atlas-text-muted)]" />
                  <input
                    type="text"
                    placeholder="Search depot tasks..."
                    value={depotSearch}
                    onChange={(e) => setDepotSearch(e.target.value)}
                    className="w-full bg-[var(--atlas-surface-2)] border border-[var(--atlas-divider)] rounded pl-8 pr-3 py-1.5 text-xs text-[var(--atlas-text-primary)] placeholder-[var(--atlas-text-muted)] focus:outline-none focus:border-[var(--atlas-divider)]"
                  />
                </div>

                <div className="grid grid-cols-2 gap-2 text-[10px]">
                  <select
                    value={depotSector}
                    onChange={(e) => setDepotSector(e.target.value)}
                    className="bg-[var(--atlas-surface-2)] border border-[var(--atlas-divider)] rounded px-2 py-1 text-[var(--atlas-text-secondary)] focus:outline-none"
                  >
                    <option value="all">All Sectors</option>
                    <option value="Sector Alpha (Work)">Work</option>
                    <option value="Sector Bravo (Personal)">Personal</option>
                    <option value="Sector Charlie (Health)">Health</option>
                    <option value="Sector Delta (Intel)">Intel</option>
                    <option value="Sector Echo (Cyber)">Cyber</option>
                  </select>

                  <select
                    value={depotStatus}
                    onChange={(e) => setDepotStatus(e.target.value)}
                    className="bg-[var(--atlas-surface-2)] border border-[var(--atlas-divider)] rounded px-2 py-1 text-[var(--atlas-text-secondary)] focus:outline-none"
                  >
                    <option value="all">All Statuses</option>
                    <option value="todo">To Do</option>
                    <option value="ongoing">Ongoing</option>
                    <option value="done">Completed</option>
                  </select>
                </div>
              </div>

              {/* Task Depot List */}
              <div className="space-y-2 pt-1">
                {filteredDepotTasks.length === 0 ? (
                  <div className="text-center py-8 text-xs text-[var(--atlas-text-muted)] font-mono">
                    No matching tasks in depot.
                  </div>
                ) : (
                  filteredDepotTasks.map((t) => {
                    const isDeployed = t.nodePosition !== undefined;
                    const st = t.status || (t.completed ? 'done' : 'todo');
                    const todayStr = new Date().toISOString().split('T')[0];
                    const isBacklog = Boolean(t.dueDate && t.dueDate <= todayStr && st !== 'done');

                    return (
                      <div
                        key={t.id}
                        className={`p-2.5 rounded border text-xs transition-all space-y-1.5 ${
                          isDeployed
                            ? 'bg-[var(--atlas-surface-2)]/40 border-[var(--atlas-divider)] opacity-70'
                            : 'bg-[var(--atlas-surface-2)] border-[var(--atlas-divider)] hover:border-[var(--atlas-text-muted)]/80'
                        }`}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <span className="font-bold text-[var(--atlas-text-primary)] line-clamp-2">{t.title}</span>
                          <div className="flex items-center gap-1 shrink-0">
                            {isBacklog && (
                              <span className="text-[8px] px-1 py-0.2 rounded font-black uppercase bg-rose-950 text-rose-300 border border-rose-800 flex items-center gap-0.5 animate-pulse">
                                <AlertTriangle className="w-2.5 h-2.5 text-rose-400" />
                                <span>BACKLOG</span>
                              </span>
                            )}
                            <span
                              className={`text-[9px] px-1.5 py-0.2 rounded font-black uppercase border ${
                                st === 'done'
                                  ? 'bg-[var(--atlas-surface-2)] text-[var(--atlas-text-secondary)] border-[var(--atlas-divider)]'
                                  : st === 'ongoing'
                                  ? 'bg-amber-950 text-amber-400 border-amber-800'
                                  : 'bg-[var(--atlas-surface-1)] text-[var(--atlas-text-secondary)] border-[var(--atlas-divider)]'
                              }`}
                            >
                              {st}
                            </span>
                          </div>
                        </div>

                        <div className="flex items-center justify-between text-[10px] text-[var(--atlas-text-muted)] pt-1">
                          <span className="truncate">{t.sector.split(' ')[0]}</span>
                          <div className="flex items-center gap-1.5">
                            <span className="text-amber-400 font-bold">⚡ {t.estimatedSessions}</span>
                            {isDeployed ? (
                              <span className="text-[9px] text-[var(--atlas-text-secondary)] font-bold bg-[var(--atlas-surface-2)]/80 px-1.5 py-0.5 rounded border border-[var(--atlas-divider)]">
                                DEPLOYED
                              </span>
                            ) : (
                              <button
                                onClick={() => handleDeployTask(t.id)}
                                className="text-[9px] bg-[var(--atlas-text-primary)] hover:bg-white text-[var(--atlas-bg)] font-bold px-2 py-0.5 rounded uppercase flex items-center gap-1 transition-all cursor-pointer"
                              >
                                <Plus className="w-3 h-3" />
                                <span>CANVAS</span>
                              </button>
                            )}
                          </div>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          )}
        </div>

        {/* Interactive Canvas Canvas Area */}
        <div
          ref={canvasRef}
          onMouseDown={handleMouseDownCanvas}
          onMouseMove={handleMouseMoveCanvas}
          onMouseUp={handleMouseUpCanvas}
          className="flex-1 h-full relative overflow-hidden bg-[var(--atlas-surface-2)] cursor-grab active:cursor-grabbing"
          style={{
            backgroundImage: `radial-gradient(circle, rgba(255, 255, 255, 0.05) 1px, transparent 1px)`,
            backgroundSize: `${30 * zoom}px ${30 * zoom}px`,
            backgroundPosition: `${pan.x}px ${pan.y}px`,
          }}
        >
          {/* Canvas Navigation Toolbar */}
          <div className="absolute top-3 right-3 z-30 flex items-center gap-1.5 bg-[var(--atlas-surface-1)] border border-[var(--atlas-divider)] p-1.5 rounded-lg shadow-xl backdrop-blur-md">
            <button
              onClick={() => setZoom((z) => Math.min(2, z + 0.1))}
              className="p-1.5 rounded text-[var(--atlas-text-secondary)] hover:text-[var(--atlas-text-secondary)] hover:bg-[var(--atlas-surface-3)] text-xs font-bold cursor-pointer"
              title="Zoom In"
            >
              +
            </button>
            <span className="text-[10px] font-bold text-[var(--atlas-text-secondary)] px-1">
              {Math.round(zoom * 100)}%
            </span>
            <button
              onClick={() => setZoom((z) => Math.max(0.4, z - 0.1))}
              className="p-1.5 rounded text-[var(--atlas-text-secondary)] hover:text-[var(--atlas-text-secondary)] hover:bg-[var(--atlas-surface-3)] text-xs font-bold cursor-pointer"
              title="Zoom Out"
            >
              -
            </button>
            <div className="w-px h-4 bg-[var(--atlas-surface-3)] my-auto mx-0.5" />
            <button
              onClick={() => {
                setZoom(1);
                setPan({ x: 40, y: 40 });
              }}
              className="p-1.5 rounded text-[var(--atlas-text-secondary)] hover:text-[var(--atlas-text-secondary)] hover:bg-[var(--atlas-surface-3)] cursor-pointer"
              title="Reset View"
            >
              <RotateCcw className="w-3.5 h-3.5" />
            </button>
          </div>

          {/* SVG Overlay Layer for Dependency Wires */}
          <svg className="absolute inset-0 w-full h-full pointer-events-none z-10">
            <g style={{ transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`, transformOrigin: '0 0' }}>
              {/* Active Wire being drawn from connectingFromId */}
              {connectingFromId && mouseCanvasPos && (() => {
                const sourceTask = tasks.find((t) => t.id === connectingFromId);
                if (!sourceTask || !sourceTask.nodePosition) return null;
                const startX = sourceTask.nodePosition.x + 280; // Right side output port
                const startY = sourceTask.nodePosition.y + 60;
                const endX = mouseCanvasPos.x;
                const endY = mouseCanvasPos.y;
                const dx = Math.abs(endX - startX) * 0.5;

                return (
                  <path
                    d={`M ${startX} ${startY} C ${startX + dx} ${startY}, ${endX - dx} ${endY}, ${endX} ${endY}`}
                    fill="none"
                    stroke="#10b981"
                    strokeWidth="2.5"
                    strokeDasharray="4 4"
                    className="animate-pulse"
                  />
                );
              })()}

              {/* Render Existing Dependency Wires */}
              {deployedTasks.map((targetTask) => {
                if (!targetTask.prerequisiteIds || !targetTask.nodePosition) return null;

                return targetTask.prerequisiteIds.map((preId) => {
                  const preTask = tasks.find((t) => t.id === preId);
                  if (!preTask || !preTask.nodePosition) return null;

                  const startX = preTask.nodePosition.x + 280; // Output port right
                  const startY = preTask.nodePosition.y + 60;
                  const endX = targetTask.nodePosition.x; // Input port left
                  const endY = targetTask.nodePosition.y + 60;

                  const dx = Math.max(40, Math.abs(endX - startX) * 0.4);
                  const pathD = `M ${startX} ${startY} C ${startX + dx} ${startY}, ${endX - dx} ${endY}, ${endX} ${endY}`;

                  const isPreCompleted = preTask.completed || preTask.status === 'done';
                  const wireColor = isPreCompleted ? '#10b981' : '#f59e0b'; // Emerald if done, Amber if pending

                  return (
                    <g key={`wire-${preId}-${targetTask.id}`} className="group pointer-events-auto cursor-pointer">
                      <path
                        d={pathD}
                        fill="none"
                        stroke={wireColor}
                        strokeWidth="3"
                        strokeOpacity="0.85"
                      />
                      {/* Interactive Cable Mid-Point Delete Button */}
                      <circle
                        cx={(startX + endX) / 2}
                        cy={(startY + endY) / 2}
                        r="10"
                        fill="#020617"
                        stroke={wireColor}
                        strokeWidth="2"
                        className="hover:scale-125 transition-all"
                        onClick={() => handleRemoveDependency(targetTask.id, preId)}
                      />
                      <text
                        x={(startX + endX) / 2}
                        y={(startY + endY) / 2 + 3}
                        textAnchor="middle"
                        fill="#f87171"
                        fontSize="10"
                        fontWeight="bold"
                        onClick={() => handleRemoveDependency(targetTask.id, preId)}
                      >
                        ✕
                      </text>
                    </g>
                  );
                });
              })}
            </g>
          </svg>

          {/* Node Cards Layer */}
          <div
            className="absolute inset-0 w-full h-full pointer-events-none"
            style={{
              transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`,
              transformOrigin: '0 0',
            }}
          >
            {deployedTasks.map((t) => {
              if (!t.nodePosition) return null;

              const todayStr = new Date().toISOString().split('T')[0];
              const isCompleted = t.completed || t.status === 'done';
              const isOngoing = t.status === 'ongoing';
              const isBacklog = Boolean(t.dueDate && t.dueDate <= todayStr && !isCompleted);

              const uncompletedPres = (t.prerequisiteIds || [])
                .map((preId) => tasks.find((p) => p.id === preId))
                .filter((p): p is Task => Boolean(p && !p.completed && p.status !== 'done'));
              const isBlocked = uncompletedPres.length > 0 && !isCompleted;

              const isConnectingSource = connectingFromId === t.id;

              const handleToggleNodeCompletion = () => {
                if (!isCompleted && isBlocked) {
                  alert(
                    `PREREQUISITE DEPENDENCY LOCK:\nObjective "${t.title}" cannot be marked complete!\n\nYou must first complete its prerequisite task(s):\n• ${uncompletedPres
                      .map((p) => p.title)
                      .join('\n• ')}`
                  );
                  return;
                }

                onUpdateTask({
                  ...t,
                  completed: !isCompleted,
                  status: !isCompleted ? 'done' : 'todo',
                });
              };

              return (
                <div
                  key={`node-${t.id}`}
                  style={{
                    left: `${t.nodePosition.x}px`,
                    top: `${t.nodePosition.y}px`,
                    width: '280px',
                  }}
                  className={`nodal-card absolute pointer-events-auto rounded-xl border shadow-2xl transition-shadow ${
                    isConnectingSource
                      ? 'border-[var(--atlas-divider)] ring-2 ring-[var(--atlas-divider)]/80 bg-[var(--atlas-surface-1)]'
                      : isCompleted
                      ? 'bg-[var(--atlas-surface-1)] border-[var(--atlas-divider)]'
                      : isBlocked
                      ? 'bg-[var(--atlas-surface-2)]/95 border-rose-800/90 ring-1 ring-rose-900/50'
                      : isOngoing
                      ? 'bg-[var(--atlas-surface-2)]/95 border-amber-600/80'
                      : 'bg-[var(--atlas-surface-2)] border-[var(--atlas-divider)] hover:border-[var(--atlas-divider)]'
                  }`}
                >
                  {/* Left Input Port (Prerequisites) */}
                  <button
                    onClick={() => handlePortClick(t.id, 'input')}
                    className={`nodal-port absolute -left-3.5 top-[52px] w-7 h-7 rounded-full border-2 flex items-center justify-center transition-all cursor-pointer z-30 ${
                      connectingFromId && connectingFromId !== t.id
                        ? 'bg-[var(--atlas-text-primary)] animate-bounce text-[var(--atlas-bg)] font-bold text-xs'
                        : 'bg-[var(--atlas-surface-2)] border-[var(--atlas-divider)] hover:border-[var(--atlas-divider)] text-[var(--atlas-text-secondary)]'
                    }`}
                    title="Input Port: Click to connect prerequisite wire"
                  >
                    <Link2 className="w-3.5 h-3.5" />
                  </button>

                  {/* Right Output Port (Dependents) */}
                  <button
                    onClick={() => handlePortClick(t.id, 'output')}
                    className={`nodal-port absolute -right-3.5 top-[52px] w-7 h-7 rounded-full border-2 flex items-center justify-center transition-all cursor-pointer z-30 ${
                      isConnectingSource
                        ? 'bg-[var(--atlas-text-primary)] text-[var(--atlas-bg)]'
                        : 'bg-[var(--atlas-surface-2)] border-[var(--atlas-divider)] hover:border-[var(--atlas-divider)] text-[var(--atlas-text-secondary)]'
                    }`}
                    title="Output Port: Click to draw dependency wire to another task"
                  >
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>

                  {/* Node Header (Draggable Handle) */}
                  <div
                    onMouseDown={(e) => handleNodeDragStart(e, t.id)}
                    className="p-2.5 rounded-t-xl bg-[var(--atlas-surface-1)] border-b border-[var(--atlas-divider)] flex items-center justify-between cursor-grab active:cursor-grabbing"
                  >
                    <div className="flex items-center gap-1.5 text-[10px] font-bold">
                      <span
                        className={`px-1.5 py-0.2 rounded border uppercase ${
                          t.priority === 'P1'
                            ? 'bg-red-500/10 text-red-400 border-red-500/30'
                            : t.priority === 'P2'
                            ? 'bg-amber-500/10 text-amber-400 border-amber-500/30'
                            : 'bg-[var(--atlas-surface-3)] text-[var(--atlas-text-secondary)] border-[var(--atlas-divider)]'
                        }`}
                      >
                        {t.priority}
                      </span>

                      {/* BACKLOG TAG */}
                      {isBacklog && (
                        <span className="px-1.5 py-0.2 text-[9px] font-black uppercase tracking-widest text-rose-300 bg-rose-950 rounded border border-rose-800/80 flex items-center gap-0.5 animate-pulse shrink-0">
                          <AlertTriangle className="w-2.5 h-2.5 text-rose-400" />
                          <span>BACKLOG</span>
                        </span>
                      )}

                      <span className="text-[var(--atlas-text-secondary)] truncate max-w-[90px]">
                        {t.sector.split(' ')[0]}
                      </span>
                    </div>

                    <div className="flex items-center gap-1">
                      <button
                        onClick={() => setEditingTask(t)}
                        className="p-1 rounded text-[var(--atlas-text-secondary)] hover:text-[var(--atlas-text-secondary)] hover:bg-[var(--atlas-surface-3)] cursor-pointer"
                        title="Edit Task Details"
                      >
                        <Edit3 className="w-3 h-3" />
                      </button>
                      <button
                        onClick={() => handleRemoveNodeFromCanvas(t.id)}
                        className="p-1 rounded text-[var(--atlas-text-secondary)] hover:text-rose-400 hover:bg-[var(--atlas-surface-3)] cursor-pointer"
                        title="Remove from Canvas"
                      >
                        <X className="w-3 h-3" />
                      </button>
                    </div>
                  </div>

                  {/* Node Content Body */}
                  <div className="p-3 space-y-2">
                    <div className="flex items-start gap-2">
                      <button
                        onClick={handleToggleNodeCompletion}
                        className="mt-0.5 cursor-pointer text-[var(--atlas-text-secondary)] hover:text-[var(--atlas-text-secondary)] shrink-0"
                      >
                        {isCompleted ? (
                          <CheckCircle2 className="w-4 h-4 text-[var(--atlas-text-secondary)] fill-emerald-400/20" />
                        ) : (
                          <Circle className="w-4 h-4" />
                        )}
                      </button>

                      <div className="space-y-0.5 min-w-0">
                        <div
                          className={`text-xs font-bold truncate ${
                            isCompleted ? 'line-through text-[var(--atlas-text-muted)]' : 'text-[var(--atlas-text-primary)]'
                          }`}
                        >
                          {t.title}
                        </div>
                        {t.description && (
                          <p className="text-[10px] text-[var(--atlas-text-secondary)] line-clamp-2 leading-relaxed">
                            {t.description}
                          </p>
                        )}
                      </div>
                    </div>

                    {/* Prerequisite Blocked Warning Banner */}
                    {isBlocked && (
                      <div className="p-2 rounded bg-rose-950/90 border border-rose-800/90 text-[10px] text-rose-300 font-mono space-y-0.5">
                        <div className="font-bold uppercase text-rose-400 flex items-center gap-1">
                          <AlertTriangle className="w-3.5 h-3.5 text-rose-400 shrink-0" />
                          <span>PREREQUISITES PENDING</span>
                        </div>
                        <div className="text-[10px] text-rose-200 font-semibold pl-4">
                          Blocked by: {uncompletedPres.map((p) => p.title).join(', ')}
                        </div>
                      </div>
                    )}

                    {/* Footer Stats & Focus Action */}
                    <div className="pt-1 border-t border-[var(--atlas-divider)] flex items-center justify-between text-[10px] font-mono">
                      <div className="flex items-center gap-2 text-[var(--atlas-text-secondary)]">
                        <span className="text-amber-400 font-bold flex items-center gap-0.5">
                          ⚡ {t.estimatedSessions} sessions
                        </span>
                        {t.dueDate && <span>{t.dueDate}</span>}
                      </div>

                      <button
                        onClick={() => onStartFocusOnTask(t)}
                        className="px-2 py-0.5 rounded bg-[var(--atlas-surface-2)] hover:bg-emerald-900 border border-[var(--atlas-divider)] text-[var(--atlas-text-secondary)] font-bold uppercase tracking-wider flex items-center gap-1 cursor-pointer transition-all"
                      >
                        <Play className="w-2.5 h-2.5 fill-emerald-400" />
                        <span>FOCUS</span>
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* Edit Task Modal */}
      {editingTask && (
        <div className="fixed inset-0 z-50 bg-[var(--atlas-surface-2)] backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-lg bg-[var(--atlas-surface-1)] border border-[var(--atlas-divider)] rounded-xl p-5 shadow-2xl font-mono space-y-4">
            <div className="flex items-center justify-between border-b border-[var(--atlas-divider)] pb-3">
              <h3 className="text-sm font-bold text-[var(--atlas-text-primary)] uppercase tracking-wider flex items-center gap-2">
                <Edit3 className="w-4 h-4 text-[var(--atlas-text-secondary)]" />
                <span>EDIT TASK OBJECTIVE</span>
              </h3>
              <button
                onClick={() => setEditingTask(null)}
                className="p-1 text-[var(--atlas-text-secondary)] hover:text-[var(--atlas-text-primary)] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveEditedTask} className="space-y-3 text-xs">
              <div>
                <label className="block text-[10px] font-bold text-[var(--atlas-text-secondary)] uppercase mb-1">
                  OBJECTIVE TITLE
                </label>
                <input
                  type="text"
                  value={editingTask.title}
                  onChange={(e) => setEditingTask({ ...editingTask, title: e.target.value })}
                  className="w-full bg-[var(--atlas-surface-2)] border border-[var(--atlas-divider)] rounded p-2 text-[var(--atlas-text-primary)] focus:outline-none focus:border-[var(--atlas-divider)]"
                  required
                />
              </div>

              <div>
                <label className="block text-[10px] font-bold text-[var(--atlas-text-secondary)] uppercase mb-1">
                  DESCRIPTION / INTEL
                </label>
                <textarea
                  value={editingTask.description || ''}
                  onChange={(e) =>
                    setEditingTask({ ...editingTask, description: e.target.value || undefined })
                  }
                  rows={2}
                  className="w-full bg-[var(--atlas-surface-2)] border border-[var(--atlas-divider)] rounded p-2 text-[var(--atlas-text-primary)] focus:outline-none focus:border-[var(--atlas-divider)]"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[10px] font-bold text-[var(--atlas-text-secondary)] uppercase mb-1">
                    PRIORITY LEVEL
                  </label>
                  <select
                    value={editingTask.priority}
                    onChange={(e) =>
                      setEditingTask({ ...editingTask, priority: e.target.value as Priority })
                    }
                    className="w-full bg-[var(--atlas-surface-2)] border border-[var(--atlas-divider)] rounded p-2 text-[var(--atlas-text-primary)] focus:outline-none"
                  >
                    <option value="P1">P1 - Urgent</option>
                    <option value="P2">P2 - High</option>
                    <option value="P3">P3 - Medium</option>
                    <option value="P4">P4 - Low</option>
                  </select>
                </div>

                <div>
                  <label className="block text-[10px] font-bold text-[var(--atlas-text-secondary)] uppercase mb-1">
                    STATUS
                  </label>
                  <select
                    value={editingTask.status || (editingTask.completed ? 'done' : 'todo')}
                    onChange={(e) => {
                      const st = e.target.value as TaskStatus;
                      setEditingTask({
                        ...editingTask,
                        status: st,
                        completed: st === 'done',
                      });
                    }}
                    className="w-full bg-[var(--atlas-surface-2)] border border-[var(--atlas-divider)] rounded p-2 text-[var(--atlas-text-primary)] focus:outline-none"
                  >
                    <option value="todo">To Do</option>
                    <option value="ongoing">Ongoing</option>
                    <option value="done">Completed</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[10px] font-bold text-[var(--atlas-text-secondary)] uppercase mb-1">
                    SECTOR
                  </label>
                  <select
                    value={editingTask.sector}
                    onChange={(e) =>
                      setEditingTask({ ...editingTask, sector: e.target.value as SectorTag })
                    }
                    className="w-full bg-[var(--atlas-surface-2)] border border-[var(--atlas-divider)] rounded p-2 text-[var(--atlas-text-primary)] focus:outline-none"
                  >
                    <option value="Sector Alpha (Work)">Sector Alpha (Work)</option>
                    <option value="Sector Bravo (Personal)">Sector Bravo (Personal)</option>
                    <option value="Sector Charlie (Health)">Sector Charlie (Health)</option>
                    <option value="Sector Delta (Intel)">Sector Delta (Intel)</option>
                    <option value="Sector Echo (Cyber)">Sector Echo (Cyber)</option>
                  </select>
                </div>

                <div>
                  <label className="block text-[10px] font-bold text-[var(--atlas-text-secondary)] uppercase mb-1">
                    ESTIMATED SESSIONS (⚡)
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={20}
                    value={editingTask.estimatedSessions}
                    onChange={(e) =>
                      setEditingTask({
                        ...editingTask,
                        estimatedSessions: parseInt(e.target.value, 10) || 1,
                      })
                    }
                    className="w-full bg-[var(--atlas-surface-2)] border border-[var(--atlas-divider)] rounded p-2 text-[var(--atlas-text-primary)] focus:outline-none"
                  />
                </div>
              </div>

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-[var(--atlas-divider)]">
                <button
                  type="button"
                  onClick={() => setEditingTask(null)}
                  className="px-3 py-1.5 rounded bg-[var(--atlas-surface-3)] text-[var(--atlas-text-secondary)] font-bold hover:bg-[var(--atlas-surface-3)] cursor-pointer"
                >
                  CANCEL
                </button>
                <button
                  type="submit"
                  className="px-4 py-1.5 rounded bg-[var(--atlas-text-primary)] hover:bg-white text-[var(--atlas-bg)] font-black uppercase cursor-pointer"
                >
                  SAVE CHANGES
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
