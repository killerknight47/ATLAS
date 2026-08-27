import { useState } from 'react';
import Markdown from 'react-markdown';
// GFM (tables, strikethrough, task lists, autolinks) — without this plugin a
// markdown table renders as a raw pipe-delimited text blob.
import remarkGfm from 'remark-gfm';

const MARKDOWN_PLUGINS = [remarkGfm];
import {
  Copy,
  Check,
  User,
  Clock,
  Paperclip,
  KeyRound,
} from 'lucide-react';
import { MoEExecutionResult, MultimodalAttachment } from '../moe/types';
import { SVGArtifact } from '../moe/visualization/types';
import { VisualArtifactViewer } from './VisualArtifactViewer';
import { DmlSessionViewer, DmlMessageState } from './DmlSessionViewer';
import { MultimodalEvidenceViewer } from './MultimodalEvidenceViewer';
import { AtlasStar } from './AtlasStar';

export interface ChatMessageItem {
  id: string;
  sender: 'user' | 'assistant';
  timestamp: string;
  prompt?: string;
  context?: string;
  attachments?: MultimodalAttachment[];
  result?: MoEExecutionResult;
  error?: string;
  /** Ephemeral streaming state — never persisted to chat history. */
  streaming?: { text: string; startedAt: number; tier?: string };
  /** DML session state — present when the message was executed as a DML goal. */
  dml?: DmlMessageState;
}

export interface ChatMessageProps {
  key?: React.Key;
  message: ChatMessageItem;
  onDmlGateAction?: (sessionId: string, action: 'APPROVE' | 'REJECT') => void;
  dmlActing?: boolean;
  /** Opens the BYOK keys settings tab — shown on credential/provider errors. */
  onOpenKeys?: () => void;
}

/** Short routing-tier tag shown in the streaming header and metadata row. */
function tierTagLabel(tier?: string | null): string | null {
  if (tier === 'TIER_1_DIRECT') return 'T1 · Direct';
  if (tier === 'TIER_2_TACTICAL_PLANNING') return 'T2 · Tactical';
  if (tier === 'TIER_3_HIGH_STRATEGIC') return 'T3 · Strategic';
  return null;
}

const TIER_TAG_CLASS =
  'px-1.5 py-0.5 rounded-[var(--radius-control)] bg-[var(--atlas-surface-2)] text-[var(--atlas-text-secondary)]';

export function ChatMessage({ message, onDmlGateAction, dmlActing, onOpenKeys }: ChatMessageProps) {
  const [copied, setCopied] = useState(false);

  const handleCopyText = (text: string) => {
    navigator.clipboard.writeText(text);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  if (message.sender === 'user') {
    return (
      <div className="flex justify-end mb-7">
        <div className="max-w-2xl space-y-2">
          <div className="flex items-center justify-end gap-2 text-[10px] font-mono uppercase tracking-widest text-[var(--atlas-text-muted)]">
            <span className="flex items-center gap-1.5">
              <User className="w-3 h-3" />
              Prompt Directive
            </span>
            <span>·</span>
            <span>{message.timestamp}</span>
          </div>

          <p className="text-xs md:text-sm font-sans leading-relaxed whitespace-pre-wrap text-[var(--atlas-text-primary)] text-right">
            {message.prompt}
          </p>

          {/* User Attachments Badges */}
          {message.attachments && message.attachments.length > 0 && (
            <div className="flex flex-wrap justify-end gap-1.5 pt-1">
              {message.attachments.map((att) => (
                <div
                  key={att.id}
                  className="flex items-center space-x-1 px-2 py-0.5 rounded-[var(--radius-control)] bg-[var(--atlas-surface-2)] text-[10px] font-mono text-[var(--atlas-text-secondary)]"
                >
                  <Paperclip className="w-2.5 h-2.5 text-[var(--atlas-text-muted)]" />
                  <span className="truncate max-w-[150px]">{att.name}</span>
                </div>
              ))}
            </div>
          )}

          {message.context && (
            <div className="mt-2 flex items-center justify-end gap-2 text-[11px] text-[var(--atlas-text-muted)] font-mono">
              <span className="px-1.5 py-0.5 rounded-[var(--radius-control)] bg-[var(--atlas-surface-2)] text-[var(--atlas-text-secondary)] text-[10px] uppercase tracking-wider">
                Constraints
              </span>
              <span>{message.context}</span>
            </div>
          )}
        </div>
      </div>
    );
  }

  // Assistant Response
  const res = message.result;

  // Tier-1 live stream: tokens render directly on the conversational canvas
  // with a caret — no card, per the tonal-surface design language.
  if (message.streaming) {
    const streamingTier = tierTagLabel(message.streaming.tier);
    return (
      <div className="flex justify-start mb-6 w-full animate-in fade-in duration-150">
        <div className="w-full space-y-2">
          <div className="flex items-center gap-1.5 text-[10px] font-mono uppercase tracking-widest text-[var(--atlas-text-muted)]">
            <AtlasStar size={13} animated />
            <span>ATLAS · streaming</span>
            {streamingTier && <span className={TIER_TAG_CLASS}>{streamingTier}</span>}
          </div>
          <div className="markdown-body text-xs md:text-sm text-[var(--atlas-text-primary)] leading-relaxed font-sans space-y-3">
            {message.streaming.text ? (
              <>
                <Markdown remarkPlugins={MARKDOWN_PLUGINS}>{message.streaming.text}</Markdown>
                <span className="inline-block w-[7px] h-[14px] bg-white/80 align-text-bottom ml-0.5 animate-pulse" />
              </>
            ) : (
              <span className="inline-block w-[7px] h-[14px] bg-white/80 align-text-bottom animate-pulse" />
            )}
          </div>
        </div>
      </div>
    );
  }

  if (message.dml) {
    return (
      <div className="flex justify-start mb-6 w-full animate-in fade-in duration-150">
        <DmlSessionViewer state={message.dml} acting={dmlActing} onGateAction={onDmlGateAction} />
      </div>
    );
  }

  if (message.error) {
    const isCredentialError = /api key|provider|credential|unauthorized|forbidden|\b401\b|\b403\b|quota|rate limit|cooldown/i.test(message.error);
    return (
      <div className="flex justify-start mb-7">
        <div className="max-w-3xl w-full space-y-2">
          <div className="text-[10px] font-mono uppercase tracking-widest text-[var(--atlas-text-muted)]">
            [Notice] Execution Interrupted
          </div>
          <p className="font-sans text-xs md:text-sm leading-relaxed text-[var(--atlas-text-secondary)]">
            {message.error || "I couldn't complete the analysis. Please check your network connection and API configuration."}
          </p>
          {isCredentialError && onOpenKeys && (
            <button
              onClick={onOpenKeys}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-[var(--radius-control)] text-xs font-mono text-[var(--atlas-text-secondary)] hover:text-[var(--atlas-text-primary)] hover:bg-[var(--atlas-hover)] transition-colors cursor-pointer"
            >
              <KeyRound className="w-3 h-3" />
              Manage API Keys
            </button>
          )}
        </div>
      </div>
    );
  }

  if (!res) return null;

  // Extract visual artifacts from Forge (never exposes Forge internals)
  const forgeOutput = res.expertOutputs?.find((e) => e.expertId === 'forge');
  const forgeArtifacts: SVGArtifact[] =
    res.artifacts ||
    forgeOutput?.visualization?.artifacts ||
    (forgeOutput?.visualization?.artifact ? [forgeOutput.visualization.artifact] : []);

  // Primary Natural-Language Answer (clean text only)
  const userFacingAnswer = res.response || res.consensus?.verdict || res.expertOutputs?.[0]?.content || 'Response generated successfully.';

  // Final end-to-end latency is the only execution metadata visible to the user.
  const finalLatencyMs =
    res.telemetry?.totalDurationMs ??
    res.execution?.latency?.totalDurationMs ??
    res.diagnostics?.totalDurationMs ??
    0;

  // Provider/model attribution tags. Older persisted messages predate
  // answerAttribution — fall back to the telemetry provider list (no model).
  const attribution = (res.answerAttribution ?? []).filter((a) => a.providerId && a.providerId !== 'none');
  const legacyProviders =
    attribution.length === 0 ? (res.telemetry?.providersEngaged ?? []).filter((p) => p && p !== 'none') : [];
  // Model ids carry org prefixes on aggregators ("openai/gpt-oss-120b") —
  // tags show just the model name.
  const shortModel = (m: string) => m.split('/').pop() || m;

  // Routing-tier visibility tag. Swarm results carry execution.tier; Tier-1
  // streamed results only carry the lifecycle fastPath flag.
  const routingTier: string | undefined =
    res.execution?.tier ||
    ((res.telemetry?.timing?.lifecycle as any)?.fastPath ? 'TIER_1_DIRECT' : undefined);
  const tierLabel = tierTagLabel(routingTier);

  return (
    <div className="flex justify-start mb-7 w-full">
      <div className="w-full space-y-4">
        {/* Response content lives directly on the conversational canvas —
            no card, no nested surface. Hierarchy comes from spacing + type. */}

        {/* Identity mark at top-left — one-shot pop when the response lands. */}
        <div className="flex items-center">
          <AtlasStar size={18} pop />
        </div>

        {/* Forge visualizations render above the answer; container only if non-empty */}
        {forgeArtifacts.length > 0 && (
          <div className="space-y-2">
            {forgeArtifacts.map((art, idx) => (
              <VisualArtifactViewer key={art.path || idx} artifact={art} />
            ))}
          </div>
        )}

        {/* Grounded Multimodal Evidence Viewer if Perception Specialists Executed */}
        {res.multimodalEvidence && res.multimodalEvidence.length > 0 && (
          <MultimodalEvidenceViewer
            evidenceList={res.multimodalEvidence}
            attachments={res.attachments}
          />
        )}

        {/* Primary Natural-Language User Answer */}
        <div className="markdown-body text-xs md:text-sm text-[var(--atlas-text-primary)] leading-relaxed font-sans space-y-3">
          <Markdown remarkPlugins={MARKDOWN_PLUGINS}>{userFacingAnswer}</Markdown>
        </div>

        {/* Telemetry / actions: quiet machine metadata, secondary to the answer */}
        <div className="flex items-center justify-start gap-3 pt-1 text-[10px] font-mono uppercase tracking-widest text-[var(--atlas-text-muted)]">
          {tierLabel && <span className={TIER_TAG_CLASS}>{tierLabel}</span>}
          {attribution.slice(0, 3).map((a) => (
            <span key={`${a.providerId}:${a.modelId}`} className="flex items-center gap-1.5">
              <span className="text-[var(--atlas-text-secondary)]">{a.providerId}</span>
              <span className="opacity-50">·</span>
              <span>{shortModel(a.modelId)}</span>
            </span>
          ))}
          {attribution.length > 3 && <span>+{attribution.length - 3}</span>}
          {legacyProviders.slice(0, 3).map((p) => (
            <span key={p} className="text-[var(--atlas-text-secondary)]">{p}</span>
          ))}
          {legacyProviders.length > 3 && <span>+{legacyProviders.length - 3}</span>}
          {finalLatencyMs > 0 && (
            <span className="flex items-center gap-1.5">
              <Clock className="w-3 h-3" />
              {finalLatencyMs}ms
            </span>
          )}
          <button
            onClick={() => handleCopyText(userFacingAnswer)}
            title="Copy Output"
            className="p-1 rounded-[var(--radius-control)] text-[var(--atlas-text-muted)] hover:text-[var(--atlas-text-primary)] hover:bg-[var(--atlas-hover)] transition-colors cursor-pointer"
          >
            {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
          </button>
        </div>
      </div>
    </div>
  );
}

