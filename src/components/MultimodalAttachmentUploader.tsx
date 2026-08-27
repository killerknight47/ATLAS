import React, { useRef, useState } from 'react';
import {
  Paperclip,
  Image,
  FileText,
  FileSpreadsheet,
  FileCode,
  File,
  X,
  AlertCircle,
  Eye,
  CheckCircle,
} from 'lucide-react';
import { MultimodalAttachment, MultimodalModality } from '../moe/multimodal/types';
import { MultimodalIngestionService } from '../moe/multimodal/ingest';

export interface MultimodalAttachmentUploaderProps {
  attachments: MultimodalAttachment[];
  onAttachmentsChange: (attachments: MultimodalAttachment[]) => void;
  disabled?: boolean;
  triggerRef?: React.MutableRefObject<(() => void) | null>;
}

export function MultimodalAttachmentUploader({
  attachments,
  onAttachmentsChange,
  disabled = false,
  triggerRef,
}: MultimodalAttachmentUploaderProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [previewAttachment, setPreviewAttachment] = useState<MultimodalAttachment | null>(null);

  React.useEffect(() => {
    if (triggerRef) {
      triggerRef.current = () => {
        fileInputRef.current?.click();
      };
    }
  }, [triggerRef]);

  const getModalityIcon = (modality: MultimodalModality) => {
    switch (modality) {
      case 'image':
        return <Image className="w-3.5 h-3.5 text-blue-400" />;
      case 'document':
      case 'pdf':
        return <FileText className="w-3.5 h-3.5 text-amber-400" />;
      case 'data':
        return <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-400" />;
      case 'code':
        return <FileCode className="w-3.5 h-3.5 text-purple-400" />;
      default:
        return <File className="w-3.5 h-3.5 text-neutral-400" />;
    }
  };

  const processFiles = async (fileList: FileList | File[]) => {
    setErrorMessage(null);
    const newAttachments: MultimodalAttachment[] = [...attachments];

    for (let i = 0; i < fileList.length; i++) {
      const file = fileList[i];

      // Validate single file size (<20MB)
      if (file.size > 20 * 1024 * 1024) {
        setErrorMessage(`File "${file.name}" exceeds maximum allowed limit of 20MB.`);
        continue;
      }

      // Check max files limit
      if (newAttachments.length >= 8) {
        setErrorMessage('Maximum of 8 attachments allowed per query.');
        break;
      }

      try {
        const modality = MultimodalIngestionService.classifyModality(file.type || 'application/octet-stream', file.name);
        const attachmentId = `ATT-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`;

        if (modality === 'image' || file.type.startsWith('image/')) {
          const base64 = await readFileAsBase64(file);
          newAttachments.push({
            id: attachmentId,
            name: file.name,
            mimeType: file.type || 'image/png',
            modality: 'image',
            sizeBytes: file.size,
            base64Data: base64,
            uploadTimestamp: new Date().toISOString(),
            tokenEstimate: Math.max(300, Math.round(file.size / 500)),
          });
        } else if (
          file.type.includes('text') ||
          file.type.includes('csv') ||
          file.type.includes('json') ||
          file.name.endsWith('.csv') ||
          file.name.endsWith('.json') ||
          file.name.endsWith('.md') ||
          file.name.endsWith('.txt') ||
          file.name.endsWith('.ts') ||
          file.name.endsWith('.tsx') ||
          file.name.endsWith('.py')
        ) {
          const text = await readFileAsText(file);
          newAttachments.push({
            id: attachmentId,
            name: file.name,
            mimeType: file.type || 'text/plain',
            modality: file.name.endsWith('.csv') || file.type.includes('csv') ? 'data' : 'document',
            sizeBytes: file.size,
            textData: text,
            uploadTimestamp: new Date().toISOString(),
            tokenEstimate: Math.max(50, Math.round(text.length / 4)),
          });
        } else {
          // Binary or PDF
          const base64 = await readFileAsBase64(file);
          newAttachments.push({
            id: attachmentId,
            name: file.name,
            mimeType: file.type || 'application/pdf',
            modality: file.type.includes('pdf') || file.name.endsWith('.pdf') ? 'pdf' : 'document',
            sizeBytes: file.size,
            base64Data: base64,
            uploadTimestamp: new Date().toISOString(),
            tokenEstimate: Math.max(200, Math.round(file.size / 800)),
          });
        }
      } catch (err: any) {
        setErrorMessage(`Failed to read file "${file.name}": ${err.message}`);
      }
    }

    // Validate batch
    const batchValidation = MultimodalIngestionService.validateBatch(newAttachments);
    if (!batchValidation.valid) {
      setErrorMessage(batchValidation.errors?.join(', ') || 'Batch validation failed.');
    } else {
      onAttachmentsChange(batchValidation.sanitizedAttachments);
    }
  };

  const readFileAsBase64 = (file: File): Promise<string> => {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => {
        const result = reader.result as string;
        // Strip data:image/...;base64, prefix if present
        const base64 = result.includes(',') ? result.split(',')[1] : result;
        resolve(base64);
      };
      reader.onerror = () => reject(new Error('File read error'));
      reader.readAsDataURL(file);
    });
  };

  const readFileAsText = (file: File): Promise<string> => {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result as string);
      reader.onerror = () => reject(new Error('File read error'));
      reader.readAsText(file);
    });
  };

  const handleRemove = (id: string) => {
    const next = attachments.filter((a) => a.id !== id);
    onAttachmentsChange(next);
    if (previewAttachment?.id === id) {
      setPreviewAttachment(null);
    }
  };

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    if (!disabled) setIsDragging(true);
  };

  const handleDragLeave = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(false);
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(false);
    if (disabled || !e.dataTransfer.files) return;
    processFiles(e.dataTransfer.files);
  };

  const formatFileSize = (bytes: number) => {
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  };

  return (
    <div className="w-full space-y-2">
      {/* Hidden File Input */}
      <input
        ref={fileInputRef}
        type="file"
        multiple
        accept="image/*,.pdf,.csv,.json,.txt,.md,.py,.ts,.tsx,.yaml,.xml"
        onChange={(e) => {
          if (e.target.files) processFiles(e.target.files);
          e.target.value = '';
        }}
        className="hidden"
        disabled={disabled}
      />

      {/* Error Banner */}
      {errorMessage && (
        <div className="flex items-center justify-between px-3 py-1.5 rounded-lg bg-red-950/60 border border-red-800 text-[11px] font-mono text-red-200">
          <div className="flex items-center space-x-1.5">
            <AlertCircle className="w-3.5 h-3.5 text-red-400 shrink-0" />
            <span>{errorMessage}</span>
          </div>
          <button
            onClick={() => setErrorMessage(null)}
            className="text-red-400 hover:text-white cursor-pointer ml-2"
          >
            <X className="w-3 h-3" />
          </button>
        </div>
      )}

      {/* Drag Active Overlay / Zone */}
      {isDragging && (
        <div
          onDragOver={handleDragOver}
          onDragLeave={handleDragLeave}
          onDrop={handleDrop}
          className="border-2 border-dashed border-white bg-neutral-900/90 rounded-lg p-4 text-center text-xs font-mono text-white animate-pulse"
        >
          Drop diagrams, spreadsheets, documents, or logs to ingest into Atlas Perception Specialists
        </div>
      )}

      {/* Attachment Chips List */}
      {attachments.length > 0 && (
        <div className="flex flex-wrap gap-1.5 px-1 pt-1">
          {attachments.map((att) => (
            <div
              key={att.id}
              className="flex items-center space-x-1.5 px-2.5 py-1 rounded-lg bg-neutral-900 border border-neutral-800 text-[11px] font-mono text-neutral-200 hover:border-neutral-700 transition-colors"
            >
              {getModalityIcon(att.modality)}
              <span className="truncate max-w-[140px]" title={att.name}>
                {att.name}
              </span>
              <span className="text-[9px] text-neutral-500 font-mono">
                {formatFileSize(att.sizeBytes)}
              </span>

              {att.modality === 'image' && att.base64Data && (
                <button
                  type="button"
                  onClick={() => setPreviewAttachment(att)}
                  title="Inspect Thumbnail"
                  className="text-neutral-400 hover:text-white p-0.5"
                >
                  <Eye className="w-3 h-3" />
                </button>
              )}

              <button
                type="button"
                onClick={() => handleRemove(att.id)}
                title="Remove attachment"
                className="text-neutral-500 hover:text-red-400 p-0.5 cursor-pointer ml-0.5"
              >
                <X className="w-3 h-3" />
              </button>
            </div>
          ))}
        </div>
      )}

      {/* Image Preview Modal */}
      {previewAttachment && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-xs">
          <div className="bg-neutral-950 border border-neutral-800 rounded-xl max-w-lg w-full p-4 space-y-3">
            <div className="flex items-center justify-between border-b border-neutral-800 pb-2">
              <span className="text-xs font-mono text-white truncate">{previewAttachment.name}</span>
              <button
                onClick={() => setPreviewAttachment(null)}
                className="text-neutral-400 hover:text-white"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="max-h-80 overflow-auto flex items-center justify-center bg-black rounded-lg p-2">
              {previewAttachment.base64Data ? (
                <img
                  src={`data:${previewAttachment.mimeType};base64,${previewAttachment.base64Data}`}
                  alt={previewAttachment.name}
                  className="max-h-72 object-contain rounded"
                />
              ) : (
                <div className="text-xs font-mono text-neutral-500">Preview not available</div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export function AttachFileButton({
  onClick,
  disabled = false,
  attachmentsCount = 0,
}: {
  onClick: () => void;
  disabled?: boolean;
  attachmentsCount?: number;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      title="Attach architecture diagrams, CSVs, logs, or documents (Iris / Prism)"
      className={`flex items-center space-x-1 px-1.5 py-0.5 rounded transition-colors cursor-pointer text-xs font-mono ${
        attachmentsCount > 0
          ? 'bg-neutral-800 text-white border border-neutral-700'
          : 'text-neutral-400 hover:text-white hover:bg-neutral-900'
      }`}
    >
      <Paperclip className="w-3 h-3" />
      <span>{attachmentsCount > 0 ? `${attachmentsCount} Attached` : 'Attach'}</span>
    </button>
  );
}
