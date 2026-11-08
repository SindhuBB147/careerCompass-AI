'use client';

import { AlertCircle, FileText, Loader2, X } from 'lucide-react';
import { formatFileSize } from '../attachments';

export type AttachmentChipState = 'uploading' | 'ready' | 'error' | 'sent';

interface Props {
  filename: string;
  sizeBytes: number;
  state: AttachmentChipState;
  /** Shown instead of the size: the rejection reason, or extra detail. */
  detail?: string;
  /** Upload progress, 0–100. At 100 the server is extracting the text. */
  progress?: number;
  onRemove?: () => void;
}

/**
 * A file chip, used both in the composer (uploading / ready / error, with a
 * remove button) and on a sent user message (state "sent", read-only).
 */
export function AttachmentChip({ filename, sizeBytes, state, detail, progress, onRemove }: Props) {
  const uploadingMeta = progress === undefined || progress === 0
    ? 'Uploading…'
    : progress >= 100 ? 'Reading file…' : `Uploading ${progress}%`;
  const meta = state === 'uploading' ? uploadingMeta : state === 'error' ? detail : (detail ?? formatFileSize(sizeBytes));
  return (
    <div className="cc-attachment-chip" data-state={state} title={filename}>
      <span className="cc-attachment-icon" aria-hidden="true">
        {state === 'uploading' ? <Loader2 size={16} className="cc-spin" /> : state === 'error' ? <AlertCircle size={16} /> : <FileText size={16} />}
      </span>
      <span className="cc-attachment-text">
        <span className="cc-attachment-name">{filename}</span>
        {meta && (
          <span className="cc-attachment-meta" role={state === 'error' ? 'alert' : undefined}>{meta}</span>
        )}
      </span>
      {state === 'uploading' && progress !== undefined && progress > 0 && progress < 100 && (
        <span className="cc-attachment-progress" role="progressbar" aria-valuenow={progress} aria-valuemin={0} aria-valuemax={100} aria-label={`Uploading ${filename}`}>
          <span style={{ width: `${progress}%` }} />
        </span>
      )}
      {onRemove && (
        <button
          type="button"
          className="cc-attachment-remove"
          onClick={onRemove}
          aria-label={state === 'uploading' ? `Cancel uploading ${filename}` : `Remove ${filename}`}
          title="Remove"
        >
          <X size={14} aria-hidden="true" />
        </button>
      )}
    </div>
  );
}
