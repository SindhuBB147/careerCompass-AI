'use client';

import { useEffect, useId, useRef, useState } from 'react';
import { Check, FileSearch, Mic, Paperclip, Send, Square, X } from 'lucide-react';
import { useSpeechRecognition } from '../../../hooks/useSpeechRecognition';
import type { DetectedDocumentDetails, UploadedAttachment } from '../../../hooks/useAiCounsellorChat';
import { profileUpdateFromStated, type CounsellorProfileUpdate } from '../profile-options';
import { ATTACHMENT_ACCEPT } from '../attachments';
import { useComposerAttachments } from '../useComposerAttachments';
import { AttachmentChip } from './AttachmentChip';

const MAX_LENGTH = 2000;
const MAX_TEXTAREA_HEIGHT = 160;
const SHOW_COUNT_FROM = 1500;

interface Props {
  onSend: (text: string, attachments: UploadedAttachment[]) => void;
  disabled: boolean;
  onStop: () => void;
  /** Conversation the attachments belong to (null for a new chat). */
  sessionId?: string | null;
  /** Without an upload handler the attach button is disabled. */
  onUploadAttachment?: (file: File, onProgress?: (percent: number) => void) => Promise<UploadedAttachment>;
  onRemoveAttachment?: (attachment: UploadedAttachment) => Promise<void>;
  /** Saves details found in an uploaded file, after the student confirms. */
  onSaveProfile?: (update: CounsellorProfileUpdate) => Promise<unknown>;
  /** No network: sending is paused with an explanation. */
  offline?: boolean;
}

function describeDetails(d: DetectedDocumentDetails): string {
  return [
    d.exam && d.rank ? `${d.exam} rank ${d.rank.toLocaleString('en-IN')}` : d.rank ? `rank ${d.rank.toLocaleString('en-IN')}` : d.exam,
    d.category ? `category ${d.category}` : null,
  ].filter(Boolean).join(' · ');
}

/** "We found KCET rank 12,345 in rank-card.pdf — save it?" Nothing is saved without a click. */
function DetectedDetailsPrompt({ filename, details, onSave, onDismiss }: {
  filename: string; details: DetectedDocumentDetails; onSave?: (u: CounsellorProfileUpdate) => Promise<unknown>; onDismiss: () => void;
}) {
  const [state, setState] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle');
  const text = describeDetails(details);
  // The "saved" confirmation clears itself after a moment.
  useEffect(() => {
    if (state !== 'saved') return;
    const timer = setTimeout(onDismiss, 3000);
    return () => clearTimeout(timer);
  }, [state, onDismiss]);
  if (!text) return null;
  if (state === 'saved') {
    return <p className="cc-detected cc-inline-done"><Check size={14} aria-hidden="true" /> Saved {text} to your profile.</p>;
  }
  return (
    <div className="cc-detected" role="group" aria-label="Details found in your file">
      <FileSearch size={15} aria-hidden="true" />
      <span className="cc-detected-text">Found in <strong>{filename}</strong>: {text}. Save to your profile?</span>
      {onSave && (
        <button
          type="button" className="cc-chip-btn" data-variant="primary" disabled={state === 'saving'}
          onClick={async () => {
            setState('saving');
            try {
              await onSave(profileUpdateFromStated({ exam: details.exam, rank: details.exam ? details.rank : undefined, category: details.category }));
              setState('saved');
            } catch {
              setState('error');
            }
          }}
        >{state === 'saving' ? 'Saving…' : 'Save'}</button>
      )}
      <button type="button" className="cc-icon-btn" onClick={onDismiss} aria-label="Dismiss"><X size={14} aria-hidden="true" /></button>
      {state === 'error' && <span className="cc-form-error" role="alert">Could not save.</span>}
    </div>
  );
}

const noUpload = () => Promise.reject(new Error('Attachments are unavailable.'));
const noRemove = () => Promise.resolve();

export function ChatInput({
  onSend, disabled, onStop, sessionId = null, onUploadAttachment, onRemoveAttachment, onSaveProfile, offline = false,
}: Props) {
  const [input, setInput] = useState('');
  const [dismissedDetails, setDismissedDetails] = useState<Set<string>>(new Set());
  const [detected, setDetected] = useState<Array<{ attachmentId: string; filename: string; details: DetectedDocumentDetails }>>([]);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const hintId = useId();
  const attachmentsId = useId();
  const attachments = useComposerAttachments({
    sessionId,
    upload: onUploadAttachment ?? noUpload,
    remove: onRemoveAttachment ?? noRemove,
  });
  const canSend = Boolean(input.trim()) && !attachments.uploading && !offline;

  // Remember details found in uploaded files until dismissed or saved.
  useEffect(() => {
    for (const item of attachments.items) {
      const up = item.uploaded;
      if (up?.detectedDetails && Object.keys(up.detectedDetails).length && !dismissedDetails.has(up.attachmentId)) {
        setDetected(prev => (prev.some(d => d.attachmentId === up.attachmentId) ? prev : [...prev, { attachmentId: up.attachmentId, filename: up.filename, details: up.detectedDetails! }]));
      }
    }
  }, [attachments.items, dismissedDetails]);
  const { listening, speechSupported, toggleListening } = useSpeechRecognition({
    onResult: (transcript) => setInput(prev => (prev ? `${prev} ${transcript}` : transcript)),
  });

  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, MAX_TEXTAREA_HEIGHT)}px`;
  }, [input]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!canSend || disabled) return;
    onSend(input.trim(), attachments.takeReady());
    setInput('');
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleSubmit(e);
    }
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (files?.length) attachments.addFiles(files);
    if (fileInputRef.current) fileInputRef.current.value = '';
    textareaRef.current?.focus();
  };

  const placeholder = attachments.readyCount || attachments.uploading
    ? 'Ask a question about your attached file...'
    : offline ? 'You are offline — reconnect to send a message' : 'Ask about colleges, cutoffs, scholarships, costs or careers…';

  return (
    <form onSubmit={handleSubmit} className="cc-composer-form">
      <input
        type="file"
        ref={fileInputRef}
        onChange={handleFileChange}
        hidden
        accept={ATTACHMENT_ACCEPT}
        multiple
        aria-label="Upload document"
      />
      {detected.filter(d => !dismissedDetails.has(d.attachmentId)).map(d => (
        <DetectedDetailsPrompt
          key={d.attachmentId}
          filename={d.filename}
          details={d.details}
          onSave={onSaveProfile}
          onDismiss={() => setDismissedDetails(prev => new Set(prev).add(d.attachmentId))}
        />
      ))}
      <div className="chat-input-shell cc-composer-shell">
        {attachments.items.length > 0 && (
          <ul id={attachmentsId} className="cc-composer-attachments" aria-label="Attached files">
            {attachments.items.map(item => (
              <li key={item.localId}>
                <AttachmentChip
                  filename={item.filename}
                  sizeBytes={item.sizeBytes}
                  state={item.status}
                  progress={item.progress}
                  detail={item.error}
                  onRemove={() => attachments.removeItem(item.localId)}
                />
              </li>
            ))}
          </ul>
        )}

        <button
          type="button"
          onClick={() => fileInputRef.current?.click()}
          className="cc-attach"
          disabled={!onUploadAttachment}
          aria-label="Attach document or resume (PDF, DOCX or TXT, up to 10 MB)"
          title="Attach a PDF, DOCX or TXT file (up to 10 MB)"
        >
          <Paperclip size={20} aria-hidden="true" />
        </button>

        <textarea
          className="chat-input-textarea"
          ref={textareaRef}
          rows={1}
          placeholder={placeholder}
          value={input}
          maxLength={MAX_LENGTH}
          onChange={e => setInput(e.target.value)}
          onKeyDown={handleKeyDown}
          disabled={disabled}
          aria-label="Message the AI Counsellor"
          aria-describedby={attachments.items.length ? `${hintId} ${attachmentsId}` : hintId}
        />
        <span id={hintId} className="cc-sr-only">Press Enter to send, Shift plus Enter for a new line.</span>

        {speechSupported && (
          <button
            type="button"
            onClick={toggleListening}
            className="cc-icon-btn cc-mic"
            data-active={listening}
            aria-pressed={listening}
            aria-label={listening ? 'Stop voice input' : 'Start voice input'}
            title={listening ? 'Listening... click to stop' : 'Ask by voice'}
          >
            <Mic size={19} aria-hidden="true" />
          </button>
        )}

        {disabled ? (
          <button type="button" onClick={onStop} className="cc-send cc-send-stop" aria-label="Stop generating" title="Stop generating">
            <Square size={16} fill="currentColor" aria-hidden="true" />
          </button>
        ) : (
          <button
            type="submit"
            className="cc-send chat-send-button"
            disabled={!canSend}
            aria-label="Send message"
            title={offline ? 'You are offline' : attachments.uploading ? 'Wait for the upload to finish' : 'Send'}
          >
            <Send size={20} aria-hidden="true" />
          </button>
        )}
      </div>

      <div className="cc-composer-hint" aria-hidden="true">
        <span>Enter to send · Shift + Enter for a new line · PDF, DOCX or TXT up to 10 MB</span>
        <span>Answers can be wrong — verify with official notices.</span>
      </div>
      {input.length >= SHOW_COUNT_FROM && (
        <div className="cc-composer-count" aria-live="polite">
          {input.length}/{MAX_LENGTH}
        </div>
      )}
    </form>
  );
}
