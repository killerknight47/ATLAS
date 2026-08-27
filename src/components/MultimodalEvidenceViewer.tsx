import React, { useState } from 'react';
import {
  Eye,
  FileSpreadsheet,
  Layers,
  ShieldCheck,
  ChevronDown,
  ChevronUp,
  Table,
  CheckCircle2,
  ExternalLink,
  Sparkles,
} from 'lucide-react';
import { ExtractedEvidence, MultimodalAttachment } from '../moe/multimodal/types';

export interface MultimodalEvidenceViewerProps {
  evidenceList: ExtractedEvidence[];
  attachments?: MultimodalAttachment[];
}

export function MultimodalEvidenceViewer({
  evidenceList,
  attachments = [],
}: MultimodalEvidenceViewerProps) {
  const [isExpanded, setIsExpanded] = useState(false);
  const [selectedEvidenceIndex, setSelectedEvidenceIndex] = useState(0);

  if (!evidenceList || evidenceList.length === 0) return null;

  const currentEvidence = evidenceList[selectedEvidenceIndex] || evidenceList[0];

  return (
    <div className="border border-neutral-800 rounded-lg bg-[#070707] overflow-hidden">
      {/* Header Bar */}
      <button
        onClick={() => setIsExpanded(!isExpanded)}
        className="w-full px-4 py-3 flex items-center justify-between text-xs font-mono text-neutral-300 hover:text-white hover:bg-neutral-900/60 transition-colors cursor-pointer"
      >
        <div className="flex items-center space-x-2">
          <Layers className="w-3.5 h-3.5 text-blue-400" />
          <span className="font-semibold text-white">Grounded Multimodal Evidence</span>
          <span className="px-1.5 py-0.5 rounded bg-blue-950/60 border border-blue-800 text-[10px] text-blue-300">
            {evidenceList.length} Artifact{evidenceList.length > 1 ? 's' : ''} Parsed
          </span>
          <span className="hidden sm:inline text-[10px] text-neutral-500">
            (Prism & Iris Perception Specialists)
          </span>
        </div>

        <div className="flex items-center space-x-2 text-neutral-400">
          <span className="text-[10px] text-emerald-400 flex items-center gap-1 font-mono">
            <ShieldCheck className="w-3 h-3" /> Grounded
          </span>
          {isExpanded ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
        </div>
      </button>

      {/* Expanded Content */}
      {isExpanded && (
        <div className="p-4 border-t border-neutral-800 space-y-4 bg-black">
          {/* Artifact Selector Tabs if multiple */}
          {evidenceList.length > 1 && (
            <div className="flex space-x-1.5 border-b border-neutral-900 pb-2 overflow-x-auto">
              {evidenceList.map((ev, idx) => (
                <button
                  key={ev.evidenceId || idx}
                  onClick={() => setSelectedEvidenceIndex(idx)}
                  className={`px-2.5 py-1 rounded text-xs font-mono transition-colors cursor-pointer whitespace-nowrap ${
                    selectedEvidenceIndex === idx
                      ? 'bg-neutral-800 text-white border border-neutral-700'
                      : 'text-neutral-400 hover:text-neutral-200 hover:bg-neutral-900'
                  }`}
                >
                  {ev.attachmentName || ev.sourceRef || `Artifact ${idx + 1}`}
                </button>
              ))}
            </div>
          )}

          {/* Active Evidence Item */}
          <div className="space-y-3">
            {/* Metadata & Lineage */}
            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono text-neutral-400 bg-neutral-950 p-2.5 rounded border border-neutral-900">
              <div className="flex items-center space-x-2">
                <span className="text-white font-semibold">Specialist:</span>
                <span className="uppercase text-blue-300 font-bold">{currentEvidence.specialistId}</span>
                <span>•</span>
                <span>Artifact: <span className="text-neutral-200">{currentEvidence.attachmentName || currentEvidence.sourceRef}</span></span>
              </div>
              <div className="flex items-center space-x-2">
                <span>Confidence: <span className="text-emerald-400 font-bold">{currentEvidence.confidenceScore}%</span></span>
                <span>•</span>
                <span>Modality: <span className="text-neutral-200 uppercase">{currentEvidence.modality}</span></span>
              </div>
            </div>

            {/* Headline / Summary */}
            {currentEvidence.headline && (
              <div className="p-2.5 rounded bg-neutral-900/50 border border-neutral-800 text-xs font-mono text-neutral-200">
                <span className="text-blue-400 font-semibold mr-1.5">Extraction Headline:</span>
                {currentEvidence.headline}
              </div>
            )}

            {/* Extracted Key Facts & Entities */}
            {currentEvidence.keyEntities && currentEvidence.keyEntities.length > 0 && (
              <div className="space-y-1.5">
                <span className="text-[10px] font-mono uppercase tracking-wider text-neutral-400 font-semibold block">
                  Perceived Entities & Structural Nodes
                </span>
                <div className="flex flex-wrap gap-1.5">
                  {currentEvidence.keyEntities.map((ent: any, i: number) => {
                    const label = typeof ent === 'string' ? ent : `${ent.type ? `[${ent.type}] ` : ''}${ent.name}: ${ent.value}`;
                    return (
                      <span
                        key={i}
                        className="px-2 py-0.5 rounded bg-neutral-900 border border-neutral-800 text-xs font-mono text-neutral-200"
                      >
                        {label}
                      </span>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Tabular Data Points */}
            {currentEvidence.structuredDataPoints && currentEvidence.structuredDataPoints.length > 0 && (
              <div className="space-y-1.5">
                <span className="text-[10px] font-mono uppercase tracking-wider text-neutral-400 font-semibold flex items-center gap-1">
                  <Table className="w-3 h-3 text-neutral-400" />
                  Structured Records ({currentEvidence.structuredDataPoints.length})
                </span>
                <div className="overflow-x-auto max-h-48 border border-neutral-900 rounded">
                  <table className="w-full text-left font-mono text-[11px] text-neutral-300">
                    <thead className="bg-neutral-950 text-neutral-400 border-b border-neutral-900 sticky top-0">
                      <tr>
                        <th className="p-2 font-medium">Metric / Key</th>
                        <th className="p-2 font-medium">Value</th>
                        <th className="p-2 font-medium">Unit</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-neutral-900">
                      {currentEvidence.structuredDataPoints.map((row: any, rIdx: number) => (
                        <tr key={rIdx} className="hover:bg-neutral-950">
                          <td className="p-2 font-medium text-neutral-200">{row.key || `Metric ${rIdx + 1}`}</td>
                          <td className="p-2 text-white">{String(row.value ?? '')}</td>
                          <td className="p-2 text-neutral-500">{row.unit || '—'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {/* Spatial Visual Elements (Iris) */}
            {currentEvidence.visualElements && currentEvidence.visualElements.length > 0 && (
              <div className="space-y-1.5">
                <span className="text-[10px] font-mono uppercase tracking-wider text-neutral-400 font-semibold block">
                  Spatial Layout & Topology Elements
                </span>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 font-mono text-xs">
                  {currentEvidence.visualElements.map((elem, eIdx) => (
                    <div
                      key={eIdx}
                      className="p-2 rounded bg-neutral-950 border border-neutral-900 space-y-1"
                    >
                      <div className="flex items-center justify-between text-neutral-200 font-medium">
                        <span>{elem.element}</span>
                        {elem.position && (
                          <span className="text-[10px] text-neutral-500 uppercase">{elem.position}</span>
                        )}
                      </div>
                      {elem.description && (
                        <p className="text-[10px] text-neutral-400 leading-tight">
                          {elem.description}
                        </p>
                      )}
                      {elem.boundingBox && (
                        <div className="text-[9px] text-neutral-600 font-mono">
                          Bounds: {elem.boundingBox}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
