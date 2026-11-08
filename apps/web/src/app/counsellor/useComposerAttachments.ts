'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { ApiError } from '../../lib/api-client';
import type { UploadedAttachment } from '../../hooks/useAiCounsellorChat';
import { MAX_ATTACHMENTS_PER_MESSAGE, validateAttachmentFile } from './attachments';

export interface ComposerAttachment {
  localId: string;
  filename: string;
  sizeBytes: number;
  status: 'uploading' | 'ready' | 'error';
  /** 0–100 while the bytes upload; 100 means the server is reading the file. */
  progress?: number;
  error?: string;
  uploaded?: UploadedAttachment;
}

interface Options {
  sessionId: string | null;
  upload: (file: File, onProgress?: (percent: number) => void) => Promise<UploadedAttachment>;
  remove: (attachment: UploadedAttachment) => Promise<void>;
}

function uploadErrorMessage(err: unknown): string {
  if (err instanceof ApiError) {
    if (err.status === 413) return 'Files can be at most 10 MB.';
    if (err.status === 429) return 'Too many uploads. Wait a minute and try again.';
    if (err.message && !/^Request failed with status/.test(err.message)) return err.message;
  }
  return 'Upload failed. Check your connection and try again.';
}

let localIdSeed = 0;

/**
 * Composer attachment chips. Each file uploads as soon as it is picked and
 * moves from "uploading" to "ready" or "error". Removing a ready chip
 * deletes the server copy. Switching conversation or starting a new chat
 * drops chips that belong to another conversation.
 */
export function useComposerAttachments({ sessionId, upload, remove }: Options) {
  const [items, setItems] = useState<ComposerAttachment[]>([]);
  const itemsRef = useRef(items);
  const sessionRef = useRef(sessionId);
  // Chips removed while still uploading: their upload is deleted on arrival.
  const discardedRef = useRef(new Set<string>());

  useEffect(() => { itemsRef.current = items; }, [items]);

  const discardRemote = useCallback((item: ComposerAttachment) => {
    if (item.status === 'uploading') discardedRef.current.add(item.localId);
    if (item.status === 'ready' && item.uploaded) remove(item.uploaded).catch(() => undefined);
  }, [remove]);

  useEffect(() => {
    const previous = sessionRef.current;
    sessionRef.current = sessionId;
    if (previous === sessionId) return;
    // null → id is the first upload creating this conversation: keep chips
    // that belong to it. Any other change means a different conversation.
    const keep = (item: ComposerAttachment) =>
      previous === null && sessionId !== null && (!item.uploaded || item.uploaded.sessionId === sessionId);
    const dropped = itemsRef.current.filter(item => !keep(item));
    if (!dropped.length) return;
    dropped.forEach(discardRemote);
    setItems(prev => prev.filter(keep));
  }, [sessionId, discardRemote]);

  const addFiles = useCallback((files: FileList | File[]) => {
    let slots = MAX_ATTACHMENTS_PER_MESSAGE - itemsRef.current.filter(i => i.status !== 'error').length;
    const added: ComposerAttachment[] = [];
    for (const file of Array.from(files)) {
      const localId = `att-local-${++localIdSeed}`;
      const reason = validateAttachmentFile(file)
        ?? (slots <= 0 ? `You can attach up to ${MAX_ATTACHMENTS_PER_MESSAGE} files to one message.` : null);
      if (reason) {
        added.push({ localId, filename: file.name, sizeBytes: file.size, status: 'error', error: reason });
        continue;
      }
      slots -= 1;
      added.push({ localId, filename: file.name, sizeBytes: file.size, status: 'uploading', progress: 0 });
      const onProgress = (percent: number) =>
        setItems(prev => prev.map(i => (i.localId === localId && i.status === 'uploading' ? { ...i, progress: percent } : i)));
      upload(file, onProgress).then(
        uploaded => {
          if (discardedRef.current.delete(localId)) {
            remove(uploaded).catch(() => undefined);
            return;
          }
          setItems(prev => prev.map(i => (i.localId === localId ? { ...i, status: 'ready', uploaded, filename: uploaded.filename } : i)));
        },
        err => {
          if (discardedRef.current.delete(localId)) return;
          setItems(prev => prev.map(i => (i.localId === localId ? { ...i, status: 'error', error: uploadErrorMessage(err) } : i)));
        },
      );
    }
    if (added.length) setItems(prev => [...prev, ...added]);
  }, [upload, remove]);

  const removeItem = useCallback((localId: string) => {
    const item = itemsRef.current.find(i => i.localId === localId);
    if (item) discardRemote(item);
    setItems(prev => prev.filter(i => i.localId !== localId));
  }, [discardRemote]);

  /** Hands the ready attachments to the message being sent and clears the composer. */
  const takeReady = useCallback((): UploadedAttachment[] => {
    const ready = itemsRef.current.filter(i => i.status === 'ready' && i.uploaded).map(i => i.uploaded!);
    setItems([]);
    return ready;
  }, []);

  return {
    items,
    addFiles,
    removeItem,
    takeReady,
    uploading: items.some(i => i.status === 'uploading'),
    readyCount: items.filter(i => i.status === 'ready').length,
  };
}
