import { ExpertId, CapabilityType } from '../types';

export type ModalityType = 'image' | 'document' | 'pdf' | 'code' | 'data' | 'audio' | 'mixed';
export type MultimodalModality = ModalityType;

export interface MultimodalAttachment {
  id: string;
  name: string;
  sizeBytes: number;
  mimeType: string;
  modality: ModalityType;
  base64Data?: string;
  textData?: string;
  uploadTimestamp: string;
  tokenEstimate: number;
  checksum?: string;
  previewUrl?: string;
}

export interface ExtractedEntity {
  name: string;
  type: string;
  value: string;
}

export interface ExtractedDataPoint {
  key: string;
  value: string | number;
  unit?: string;
}

export interface VisualSpatialElement {
  element: string;
  description: string;
  position?: string;
  boundingBox?: string;
}

export interface ExtractedEvidence {
  evidenceId: string;
  attachmentId: string;
  attachmentName: string;
  mimeType: string;
  modality: ModalityType;
  specialistId: ExpertId;
  headline: string;
  extractedContent: string;
  keyEntities: ExtractedEntity[];
  structuredDataPoints: ExtractedDataPoint[];
  visualElements?: VisualSpatialElement[];
  confidenceScore: number; // 0 - 100
  sourceRef: string;
  timestamp: string;
}

export interface MultimodalSpecialistOutput {
  evidenceList: ExtractedEvidence[];
  groundingIntegrity: 'VERIFIED' | 'PARTIAL' | 'FAILED_UNREADABLE';
  processingLatencyMs: number;
  unresolvedGaps: string[];
}

export interface AttachmentValidationResult {
  valid: boolean;
  sanitizedAttachment?: MultimodalAttachment;
  error?: string;
}
