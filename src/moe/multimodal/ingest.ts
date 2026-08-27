import { MultimodalAttachment, ModalityType, AttachmentValidationResult } from './types';

export const ALLOWED_MIME_TYPES = new Set<string>([
  // Images
  'image/png',
  'image/jpeg',
  'image/jpg',
  'image/webp',
  'image/gif',
  'image/svg+xml',
  // Documents / PDFs
  'application/pdf',
  'text/plain',
  'text/markdown',
  'text/csv',
  // Structured Data / Code
  'application/json',
  'application/xml',
  'text/xml',
  'text/html',
  'text/css',
  'text/javascript',
  'application/javascript',
  'text/typescript',
  'application/typescript',
  'text/x-python',
  'application/x-yaml',
  'text/yaml',
]);

export const MAX_FILE_SIZE_BYTES = 20 * 1024 * 1024; // 20 MB per file
export const MAX_BATCH_SIZE_BYTES = 50 * 1024 * 1024; // 50 MB total batch

export class MultimodalIngestionService {
  /**
   * Deterministic simple hash for checksum verification
   */
  public static computeChecksum(content: string): string {
    let hash = 0;
    for (let i = 0; i < content.length; i++) {
      const char = content.charCodeAt(i);
      hash = (hash << 5) - hash + char;
      hash |= 0;
    }
    return `chk-${Math.abs(hash).toString(16)}`;
  }

  /**
   * Classifies MIME type into standard modality category
   */
  public static classifyModality(mimeType: string, filename: string): ModalityType {
    const lowerMime = mimeType.toLowerCase();
    const ext = filename.split('.').pop()?.toLowerCase() || '';

    if (lowerMime.startsWith('image/')) return 'image';
    if (lowerMime === 'application/pdf' || ext === 'pdf') return 'pdf';
    if (lowerMime.includes('csv') || ext === 'csv' || lowerMime.includes('json') || ext === 'json') return 'data';
    if (
      lowerMime.includes('javascript') ||
      lowerMime.includes('typescript') ||
      lowerMime.includes('python') ||
      ['ts', 'tsx', 'js', 'jsx', 'py', 'go', 'rs', 'java', 'cpp', 'c', 'sql'].includes(ext)
    ) {
      return 'code';
    }
    if (lowerMime.startsWith('text/') || ['md', 'txt', 'rtf', 'log'].includes(ext)) return 'document';
    if (lowerMime.startsWith('audio/')) return 'audio';
    return 'mixed';
  }

  /**
   * Validates a single incoming attachment payload
   */
  public static validateAttachment(file: Partial<MultimodalAttachment>): AttachmentValidationResult {
    if (!file.name || !file.name.trim()) {
      return { valid: false, error: 'Attachment must have a valid filename.' };
    }

    const sanitizedName = file.name.replace(/[<>:"/\\|?*\x00-\x1F]/g, '_').trim();
    const mimeType = (file.mimeType || 'application/octet-stream').toLowerCase();

    // Check MIME type whitelist
    const isAllowed = ALLOWED_MIME_TYPES.has(mimeType) || mimeType.startsWith('text/');
    if (!isAllowed) {
      return {
        valid: false,
        error: `Unsupported MIME type: ${mimeType}. Allowed formats: PNG, JPEG, WEBP, PDF, CSV, JSON, Markdown, Text, Code.`,
      };
    }

    const sizeBytes = file.sizeBytes || (file.base64Data ? Math.round((file.base64Data.length * 3) / 4) : file.textData?.length || 0);

    if (sizeBytes > MAX_FILE_SIZE_BYTES) {
      return {
        valid: false,
        error: `File size exceeds 20MB maximum threshold (${Math.round(sizeBytes / (1024 * 1024))}MB uploaded).`,
      };
    }

    const modality = file.modality || this.classifyModality(mimeType, sanitizedName);
    const rawPayload = file.base64Data || file.textData || '';
    const checksum = file.checksum || this.computeChecksum(rawPayload);
    const tokenEstimate = Math.max(10, Math.ceil(sizeBytes / 4));

    const id = file.id || `ATT-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`;

    const sanitizedAttachment: MultimodalAttachment = {
      id,
      name: sanitizedName,
      sizeBytes,
      mimeType,
      modality,
      base64Data: file.base64Data,
      textData: file.textData,
      uploadTimestamp: file.uploadTimestamp || new Date().toISOString(),
      tokenEstimate,
      checksum,
      previewUrl: file.previewUrl,
    };

    return {
      valid: true,
      sanitizedAttachment,
    };
  }

  /**
   * Validates and sanitizes a complete batch of attachments
   */
  public static validateBatch(attachments: Partial<MultimodalAttachment>[]): {
    valid: boolean;
    sanitizedAttachments: MultimodalAttachment[];
    errors: string[];
    totalSizeBytes: number;
  } {
    const sanitizedAttachments: MultimodalAttachment[] = [];
    const errors: string[] = [];
    let totalSizeBytes = 0;

    for (const att of attachments) {
      const validation = this.validateAttachment(att);
      if (!validation.valid) {
        errors.push(`[${att.name || 'Unnamed'}] ${validation.error}`);
      } else if (validation.sanitizedAttachment) {
        totalSizeBytes += validation.sanitizedAttachment.sizeBytes;
        sanitizedAttachments.push(validation.sanitizedAttachment);
      }
    }

    if (totalSizeBytes > MAX_BATCH_SIZE_BYTES) {
      errors.push(`Batch upload exceeds aggregate 50MB limit (${Math.round(totalSizeBytes / (1024 * 1024))}MB total).`);
    }

    return {
      valid: errors.length === 0,
      sanitizedAttachments,
      errors,
      totalSizeBytes,
    };
  }
}
