import React from 'react';
import { X, Folder, Layers, Check } from 'lucide-react';
import { ProjectItem, ChatSession } from '../types/chatSessions';

interface MoveChatModalProps {
  isOpen: boolean;
  onClose: () => void;
  chat: ChatSession | null;
  projects: ProjectItem[];
  onAssignProject: (chatId: string, projectId: string | null) => void;
}

export function MoveChatModal({
  isOpen,
  onClose,
  chat,
  projects,
  onAssignProject,
}: MoveChatModalProps) {
  if (!isOpen || !chat) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/85 backdrop-blur-sm animate-in fade-in duration-150">
      <div
        className="bg-[#080808] border border-neutral-800 rounded-xl w-full max-w-sm shadow-2xl overflow-hidden flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-4 py-3 border-b border-neutral-800 flex items-center justify-between bg-black">
          <div className="flex items-center space-x-2">
            <Folder className="w-3.5 h-3.5 text-white" />
            <h3 className="text-xs font-mono uppercase tracking-wider text-white font-semibold">
              Move to Project
            </h3>
          </div>
          <button
            onClick={onClose}
            className="p-1 text-neutral-400 hover:text-white rounded hover:bg-neutral-900 transition-colors cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>

        {/* List of Projects */}
        <div className="p-3 max-h-72 overflow-y-auto space-y-1 text-xs font-mono">
          <p className="px-2 py-1 text-[11px] text-neutral-400 truncate mb-1">
            Assign &ldquo;{chat.title}&rdquo; to:
          </p>

          {/* Option: No Project (General Chats) */}
          <button
            type="button"
            onClick={() => {
              onAssignProject(chat.id, null);
              onClose();
            }}
            className={`w-full flex items-center justify-between px-3 py-2 rounded-lg text-left transition-colors cursor-pointer ${
              !chat.projectId
                ? 'bg-neutral-900 border border-neutral-700 text-white font-semibold'
                : 'hover:bg-neutral-950 text-neutral-300'
            }`}
          >
            <div className="flex items-center space-x-2">
              <Layers className="w-3.5 h-3.5 text-neutral-400" />
              <span>General Chats (Ungrouped)</span>
            </div>
            {!chat.projectId && <Check className="w-3.5 h-3.5 text-white" />}
          </button>

          {/* Project Options */}
          {projects.map((proj) => {
            const isSelected = chat.projectId === proj.id;
            return (
              <button
                key={proj.id}
                type="button"
                onClick={() => {
                  onAssignProject(chat.id, proj.id);
                  onClose();
                }}
                className={`w-full flex items-center justify-between px-3 py-2 rounded-lg text-left transition-colors cursor-pointer ${
                  isSelected
                    ? 'bg-neutral-900 border border-neutral-700 text-white font-semibold'
                    : 'hover:bg-neutral-950 text-neutral-300'
                }`}
              >
                <div className="flex items-center space-x-2 truncate">
                  <Folder className="w-3.5 h-3.5 text-neutral-400 shrink-0" />
                  <span className="truncate">{proj.name}</span>
                </div>
                {isSelected && <Check className="w-3.5 h-3.5 text-white shrink-0 ml-2" />}
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}
