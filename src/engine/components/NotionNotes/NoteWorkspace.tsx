import React, { useState } from 'react';
import { Note } from '../../types';
import { authenticatedFetch } from '../../../lib/firebase';
import {
  FileText,
  Plus,
  Trash2,
  Tag,
  Sparkles,
  BookOpen,
  Calendar,
  Smile,
  CheckCircle2,
  Save,
  RotateCcw,
} from 'lucide-react';

interface NoteWorkspaceProps {
  notes: Note[];
  onSaveNote: (note: Omit<Note, 'id' | 'createdAt' | 'updatedAt'> & { id?: string }) => void;
  onDeleteNote: (noteId: string) => void;
}

export const NoteWorkspace: React.FC<NoteWorkspaceProps> = ({
  notes,
  onSaveNote,
  onDeleteNote,
}) => {
  const [selectedNoteId, setSelectedNoteId] = useState<string | null>(
    notes.length > 0 ? notes[0].id : null
  );

  const activeNote = notes.find((n) => n.id === selectedNoteId) || null;

  // Editor states
  const [title, setTitle] = useState(activeNote ? activeNote.title : '');
  const [content, setContent] = useState(activeNote ? activeNote.content : '');
  const [tagsInput, setTagsInput] = useState(
    activeNote ? activeNote.tags.join(', ') : 'Journal, Discipline'
  );
  const [isJournal, setIsJournal] = useState(activeNote ? !!activeNote.isJournal : true);

  // AI Summarizer State
  const [isSummarizing, setIsSummarizing] = useState(false);
  const [aiSummaryResult, setAiSummaryResult] = useState<any | null>(
    activeNote?.aiSummary || null
  );

  // Update editor state when active note changes
  React.useEffect(() => {
    if (activeNote) {
      setTitle(activeNote.title);
      setContent(activeNote.content);
      setTagsInput(activeNote.tags.join(', '));
      setIsJournal(!!activeNote.isJournal);
      setAiSummaryResult(activeNote.aiSummary || null);
    }
  }, [selectedNoteId]);

  const handleCreateNewNote = () => {
    const newNote = {
      title: 'Untitled Note / Journal',
      content: '# Morning Reflection & Deep Work Intention\n\n- Write key goals for today...',
      tags: ['Journal'],
      isJournal: true,
    };
    onSaveNote(newNote);
  };

  const handleApplyTemplate = (templateType: string) => {
    let tTitle = '';
    let tContent = '';
    let tTags: string[] = [];

    if (templateType === 'standup') {
      tTitle = '☀️ Daily Standup & Mindset Log';
      tContent = `# Daily Reflection & Execution Plan

## 1. Morning Intention
- Single Most Important Goal (P1): 
- Protected Deep Work Hours: 

## 2. Key Accomplishments
- [ ] Completed primary focus session
- [ ] Reviewed AI discipline coach guidance

## 3. Friction & Distraction Audit
- What pulled my attention away today?
- How will I protect my focus tomorrow?`;
      tTags = ['Journal', 'Standup', 'Habits'];
    } else if (templateType === 'weekly') {
      tTitle = '📊 Weekly Retrospective & System Audit';
      tContent = `# Weekly Productivity Audit

## Key Wins & Milestones
- Total Deep Work Minutes:
- Planted Trees Count:

## Bottlenecks & Energy Leaks
- What caused procrastination this week?

## Strategy for Next Week
- 3 Core Objectives:`;
      tTags = ['Weekly', 'Strategy', 'Audit'];
    } else if (templateType === 'braindump') {
      tTitle = '🧠 Brain Dump & Idea Incubator';
      tContent = `# Unstructured Brain Dump

Capture raw thoughts, project ideas, and creative concepts before organizing them into tasks.

- Concept 1:
- Concept 2:`;
      tTags = ['BrainDump', 'Ideas', 'Creative'];
    }

    setTitle(tTitle);
    setContent(tContent);
    setTagsInput(tTags.join(', '));
  };

  const handleSaveCurrentNote = () => {
    const parsedTags = tagsInput
      .split(',')
      .map((t) => t.trim())
      .filter(Boolean);

    onSaveNote({
      id: selectedNoteId || undefined,
      title: title || 'Untitled Note',
      content,
      tags: parsedTags.length > 0 ? parsedTags : ['General'],
      isJournal,
      aiSummary: aiSummaryResult || undefined,
    });
  };

  const handleRunAiSummary = async () => {
    if (!content.trim()) return;
    setIsSummarizing(true);

    try {
      const res = await authenticatedFetch('/api/engine/summarize-note', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title,
          content,
        }),
      });

      const data = await res.json();
      if (data.summary) {
        setAiSummaryResult(data);
      }
    } catch (err) {
      console.error('Error in note summarization:', err);
    } finally {
      setIsSummarizing(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Top Banner */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-[var(--atlas-divider)] font-mono">
        <div>
          <h2 className="text-xl font-bold tracking-tight text-[var(--atlas-text-secondary)] flex items-center gap-2">
            <BookOpen className="w-5 h-5 text-[var(--atlas-text-secondary)]" />
            <span>FIELD INTEL & SITUATION REPORTS (SITREPs)</span>
            <span className="text-[10px] font-bold text-[var(--atlas-text-secondary)] uppercase tracking-wider px-2 py-0.5 rounded bg-[var(--atlas-surface-2)] border border-[var(--atlas-divider)]">
              KNOWLEDGE LOGS
            </span>
          </h2>
          <p className="text-xs text-[var(--atlas-text-secondary)] mt-0.5">
            Log tactical situation reports, operational notes, and extract Atlas intelligence summaries.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            onClick={handleCreateNewNote}
            className="flex items-center gap-2 px-4 py-2 rounded-lg bg-[var(--atlas-text-primary)] hover:bg-white text-[var(--atlas-bg)] font-bold text-xs uppercase tracking-wider transition-all cursor-pointer shadow-md"
          >
            <Plus className="w-4 h-4 text-[var(--atlas-bg)]" />
            <span>New Note</span>
          </button>
        </div>
      </div>

      {/* Main Workspace Layout */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 font-mono">
        {/* Left Sidebar: Notes List & Template Quick Triggers */}
        <div className="lg:col-span-4 space-y-4">
          {/* Quick Template Selector */}
          <div className="p-4 rounded-xl bg-[var(--atlas-surface-1)] border border-[var(--atlas-divider)] space-y-2">
            <div className="text-[10px] font-bold uppercase tracking-wider text-[var(--atlas-text-secondary)] flex items-center gap-1.5">
              <Sparkles className="w-3.5 h-3.5 text-[var(--atlas-text-secondary)]" />
              <span>QUICK TEMPLATES</span>
            </div>
            <div className="flex flex-wrap gap-1.5">
              <button
                onClick={() => handleApplyTemplate('standup')}
                className="px-2.5 py-1 rounded-lg bg-[var(--atlas-surface-2)] hover:bg-[var(--atlas-surface-3)] text-[var(--atlas-text-secondary)] text-[10px] font-black uppercase tracking-wider border border-[var(--atlas-divider)] cursor-pointer"
              >
                ☀️ DAILY STANDUP
              </button>
              <button
                onClick={() => handleApplyTemplate('weekly')}
                className="px-2.5 py-1 rounded-lg bg-[var(--atlas-surface-2)] hover:bg-[var(--atlas-surface-3)] text-[var(--atlas-text-secondary)] text-[10px] font-black uppercase tracking-wider border border-[var(--atlas-divider)] cursor-pointer"
              >
                📊 WEEKLY REVIEW
              </button>
              <button
                onClick={() => handleApplyTemplate('braindump')}
                className="px-2.5 py-1 rounded-lg bg-[var(--atlas-surface-2)] hover:bg-[var(--atlas-surface-3)] text-[var(--atlas-text-secondary)] text-[10px] font-black uppercase tracking-wider border border-[var(--atlas-divider)] cursor-pointer"
              >
                🧠 BRAIN DUMP
              </button>
            </div>
          </div>

          {/* Notes List */}
          <div className="space-y-2 max-h-[600px] overflow-y-auto pr-1">
            {notes.length === 0 ? (
              <div className="text-center py-8 px-4 rounded-2xl bg-[var(--atlas-surface-1)]/40 border border-[var(--atlas-divider)] text-[var(--atlas-text-muted)] text-xs">
                No notes created yet. Click &ldquo;New Note&rdquo; or use a template!
              </div>
            ) : (
              notes.map((note) => {
                const isSelected = note.id === selectedNoteId;

                return (
                  <div
                    key={note.id}
                    onClick={() => setSelectedNoteId(note.id)}
                    className={`p-3.5 rounded-2xl border transition-all cursor-pointer group flex items-start justify-between gap-2 ${
                      isSelected
                        ? 'bg-[var(--atlas-active)] border-[var(--atlas-divider)]'
                        : 'bg-[var(--atlas-surface-1)] border-[var(--atlas-divider)] hover:border-[var(--atlas-divider)]'
                    }`}
                  >
                    <div className="space-y-1 overflow-hidden flex-1">
                      <div className="font-semibold text-xs text-[var(--atlas-text-primary)] truncate">
                        {note.title || 'Untitled Note'}
                      </div>
                      <p className="text-[11px] text-[var(--atlas-text-secondary)] line-clamp-2 font-mono">
                        {note.content.replace(/[#*`]/g, '')}
                      </p>
                      <div className="flex flex-wrap items-center gap-1.5 pt-1">
                        {note.tags.map((t, idx) => (
                          <span
                            key={idx}
                            className="text-[9px] font-semibold text-[var(--atlas-text-secondary)] bg-[var(--atlas-surface-2)] px-1.5 py-0.5 rounded border border-[var(--atlas-divider)]/20"
                          >
                            #{t}
                          </span>
                        ))}
                      </div>
                    </div>

                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        onDeleteNote(note.id);
                        if (selectedNoteId === note.id) {
                          setSelectedNoteId(null);
                        }
                      }}
                      className="p-1 rounded text-[var(--atlas-text-muted)] hover:text-red-400 transition-colors opacity-0 group-hover:opacity-100"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                );
              })
            )}
          </div>
        </div>

        {/* Right Editor Area */}
        <div className="lg:col-span-8 space-y-4">
          <div className="p-6 rounded-2xl bg-[var(--atlas-surface-1)] border border-[var(--atlas-divider)] space-y-4 shadow-xl">
            {/* Note Metadata Header Controls */}
            <div className="space-y-3">
              <input
                type="text"
                placeholder="Note Title..."
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                className="w-full bg-transparent font-bold text-xl text-[var(--atlas-text-primary)] focus:outline-none placeholder:text-[var(--atlas-text-muted)]"
              />

              <div className="flex flex-wrap items-center justify-between gap-3 text-xs pt-2 border-t border-[var(--atlas-divider)]">
                <div className="flex items-center gap-2">
                  <Tag className="w-3.5 h-3.5 text-[var(--atlas-text-secondary)]" />
                  <input
                    type="text"
                    placeholder="Tags (comma separated)..."
                    value={tagsInput}
                    onChange={(e) => setTagsInput(e.target.value)}
                    className="bg-[var(--atlas-surface-2)] border border-[var(--atlas-divider)] text-[var(--atlas-text-secondary)] text-xs rounded-xl px-3 py-1 focus:outline-none focus:border-[var(--atlas-divider)] w-52"
                  />
                </div>

                <div className="flex items-center gap-2">
                  {/* AI Summarizer Trigger */}
                  <button
                    onClick={handleRunAiSummary}
                    disabled={isSummarizing || !content.trim()}
                    className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[var(--atlas-surface-2)] hover:bg-[var(--atlas-hover)] text-[var(--atlas-text-secondary)] text-xs font-semibold cursor-pointer disabled:opacity-50"
                  >
                    {isSummarizing ? (
                      <RotateCcw className="w-3.5 h-3.5 animate-spin text-[var(--atlas-text-secondary)]" />
                    ) : (
                      <Sparkles className="w-3.5 h-3.5 text-[var(--atlas-text-secondary)]" />
                    )}
                    <span>AI Summarize & Extract</span>
                  </button>

                  {/* Save Note Button */}
                  <button
                    onClick={handleSaveCurrentNote}
                    className="flex items-center gap-1.5 px-4 py-1.5 rounded-xl bg-[var(--atlas-text-primary)] hover:bg-white text-[var(--atlas-bg)] text-xs font-bold shadow-md cursor-pointer active:scale-95"
                  >
                    <Save className="w-3.5 h-3.5" />
                    <span>Save Note</span>
                  </button>
                </div>
              </div>
            </div>

            {/* Content Textarea */}
            <textarea
              rows={14}
              placeholder="Start writing your reflection, notes, or deep work protocol..."
              value={content}
              onChange={(e) => setContent(e.target.value)}
              className="w-full bg-[var(--atlas-surface-2)] border border-[var(--atlas-divider)] text-[var(--atlas-text-primary)] text-sm font-mono rounded-2xl p-4 focus:outline-none focus:border-[var(--atlas-divider)] leading-relaxed resize-y"
            />

            {/* AI Summary Block if generated */}
            {aiSummaryResult && (
              <div className="p-4 rounded-xl bg-[var(--atlas-surface-1)] border border-[var(--atlas-divider)] space-y-3 font-mono">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2 font-bold text-xs text-[var(--atlas-text-secondary)]">
                    <Sparkles className="w-4 h-4 text-[var(--atlas-text-secondary)]" />
                    <span>Atlas Summary & Extracted Actions</span>
                  </div>

                  {aiSummaryResult.detectedMood && (
                    <span className="flex items-center gap-1 text-[10px] font-semibold px-2 py-0.5 rounded bg-[var(--atlas-surface-2)] text-[var(--atlas-text-secondary)] border border-[var(--atlas-divider)]">
                      <Smile className="w-3 h-3 text-[var(--atlas-text-secondary)]" />
                      Mood: {aiSummaryResult.detectedMood}
                    </span>
                  )}
                </div>

                <p className="text-xs text-[var(--atlas-text-secondary)] leading-relaxed italic">
                  &ldquo;{aiSummaryResult.summary}&rdquo;
                </p>

                {aiSummaryResult.keyTakeaways?.length > 0 && (
                  <div className="space-y-1">
                    <div className="text-[10px] font-bold text-[var(--atlas-text-secondary)] uppercase">
                      Key Takeaways:
                    </div>
                    <ul className="list-disc list-inside text-xs text-[var(--atlas-text-secondary)] space-y-0.5">
                      {aiSummaryResult.keyTakeaways.map((kt: string, idx: number) => (
                        <li key={idx}>{kt}</li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
