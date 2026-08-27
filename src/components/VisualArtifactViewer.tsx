import React, { useState } from 'react';
import {
  Maximize2,
  Minimize2,
  Copy,
  Check,
  Download,
  ShieldCheck,
  ZoomIn,
  ZoomOut,
  RotateCcw,
} from 'lucide-react';
import { ForgeVisualArtifact } from '../moe/visualization/types';

export interface VisualArtifactViewerProps {
  key?: React.Key;
  artifact: ForgeVisualArtifact;
}

export function VisualArtifactViewer({ artifact }: VisualArtifactViewerProps) {
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [copied, setCopied] = useState(false);
  const [zoom, setZoom] = useState(1);

  const handleCopySvg = () => {
    navigator.clipboard.writeText(artifact.renderedContent);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const handleDownloadSvg = () => {
    const blob = new Blob([artifact.renderedContent], { type: 'image/svg+xml' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${artifact.title.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.svg`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  return (
    <div
      className={`relative rounded-lg border border-neutral-800 bg-black overflow-hidden transition-all duration-150 ${
        isFullscreen ? 'fixed inset-4 z-50 flex flex-col bg-black shadow-2xl p-6' : 'my-2.5 p-3.5'
      }`}
    >
      {/* Header bar */}
      <div className="flex items-center justify-between pb-2.5 mb-2.5 border-b border-neutral-900">
        <div className="flex items-center space-x-2">
          <div className="flex items-center space-x-1.5 px-2 py-0.5 rounded bg-neutral-900 border border-neutral-800 text-neutral-300 font-mono text-[10px] uppercase">
            <ShieldCheck className="w-3 h-3 text-white" />
            <span>Forge Visualizer</span>
          </div>
          <h4 className="text-xs font-mono font-medium text-white tracking-wide">{artifact.title}</h4>
        </div>

        {/* Controls */}
        <div className="flex items-center space-x-1 text-neutral-400">
          <button
            onClick={() => setZoom((z) => Math.min(z + 0.2, 2.5))}
            title="Zoom In"
            className="p-1 rounded hover:bg-neutral-900 hover:text-white transition-colors cursor-pointer"
          >
            <ZoomIn className="w-3.5 h-3.5" />
          </button>
          <button
            onClick={() => setZoom((z) => Math.max(z - 0.2, 0.6))}
            title="Zoom Out"
            className="p-1 rounded hover:bg-neutral-900 hover:text-white transition-colors cursor-pointer"
          >
            <ZoomOut className="w-3.5 h-3.5" />
          </button>
          {zoom !== 1 && (
            <button
              onClick={() => setZoom(1)}
              title="Reset Zoom"
              className="p-1 rounded hover:bg-neutral-900 hover:text-white transition-colors cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
            </button>
          )}
          <div className="w-[1px] h-3 bg-neutral-800 mx-1"></div>
          <button
            onClick={handleCopySvg}
            title="Copy SVG"
            className="p-1 rounded hover:bg-neutral-900 hover:text-white transition-colors cursor-pointer"
          >
            {copied ? <Check className="w-3.5 h-3.5 text-white" /> : <Copy className="w-3.5 h-3.5" />}
          </button>
          <button
            onClick={handleDownloadSvg}
            title="Download SVG"
            className="p-1 rounded hover:bg-neutral-900 hover:text-white transition-colors cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
          </button>
          <button
            onClick={() => setIsFullscreen(!isFullscreen)}
            title={isFullscreen ? 'Exit Fullscreen' : 'Fullscreen'}
            className="p-1 rounded hover:bg-neutral-900 hover:text-white transition-colors cursor-pointer"
          >
            {isFullscreen ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5 text-neutral-400" />}
          </button>
        </div>
      </div>

      {/* SVG Canvas Container */}
      <div
        className={`w-full overflow-auto flex items-center justify-center p-2 rounded bg-black border border-neutral-900 ${
          isFullscreen ? 'flex-1 min-h-[70vh]' : 'min-h-[220px] max-h-[460px]'
        }`}
      >
        <div
          style={{ transform: `scale(${zoom})`, transformOrigin: 'center center' }}
          className="transition-transform duration-100 flex items-center justify-center"
          dangerouslySetInnerHTML={{ __html: artifact.renderedContent }}
        />
      </div>

      {/* Footer Info */}
      <div className="mt-2.5 pt-2 border-t border-neutral-900 flex items-center justify-between text-[10px] text-neutral-500 font-mono">
        <span>Artifact: {artifact.type}</span>
        <span>Grounded Elements: {artifact.visualElementsCount || 0} nodes</span>
      </div>
    </div>
  );
}
