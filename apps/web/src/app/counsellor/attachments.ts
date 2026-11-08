import type { AttachmentKind } from '../../hooks/useAiCounsellorChat';

// Mirrors the API's limits (counsellor-attachment.service / attachment-text-extractor.service).
// The server enforces them; checking here gives the student instant feedback.
export const MAX_ATTACHMENT_BYTES = 10 * 1024 * 1024;
export const MAX_ATTACHMENTS_PER_MESSAGE = 3;
export const ATTACHMENT_ACCEPT = '.pdf,.docx,.txt,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document,text/plain';

const KIND_BY_EXTENSION: Record<string, AttachmentKind> = { pdf: 'pdf', docx: 'docx', txt: 'txt' };

export function attachmentKindOf(filename: string): AttachmentKind | null {
  const ext = filename.split('.').pop()?.toLowerCase() ?? '';
  return filename.includes('.') ? KIND_BY_EXTENSION[ext] ?? null : null;
}

/** Returns a student-facing reason the file can't be attached, or null if it looks fine. */
export function validateAttachmentFile(file: File): string | null {
  if (!attachmentKindOf(file.name)) return 'Only PDF, DOCX and TXT files can be attached.';
  if (file.size > MAX_ATTACHMENT_BYTES) return 'Files can be at most 10 MB.';
  if (file.size === 0) return 'This file is empty.';
  return null;
}

export function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}
