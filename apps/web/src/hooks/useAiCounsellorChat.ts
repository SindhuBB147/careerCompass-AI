'use client';
import { useCallback, useRef, useState } from 'react';
import { apiClient, ApiError } from '../lib/api-client';
import type { CounsellorBlock } from '../app/counsellor/blocks/types';

export interface Citation {
  tag: string;
  sourceType: string;
  sourceId: string;
  title: string;
  snippet: string;
  // Only ever set for sourceType 'document' chunks drawn from a PDF with
  // page markers — omitted (never guessed) for formats with no page
  // concept, or when a chunk spans more than one page (pageRange instead).
  page?: number | null;
  pageRange?: string | null;
}

export interface ActionButtonSpec {
  label: string;
  action: string;
  params: Record<string, string>;
}

export type AttachmentKind = 'pdf' | 'docx' | 'txt';

/** A file a student sent with a message. Only a label: the file's text stays server-side. */
export interface MessageAttachment {
  attachmentId: string;
  filename: string;
  kind: AttachmentKind;
  sizeBytes: number;
}

/** Exam / rank / category the server spotted in an uploaded file. Never saved without the student's say-so. */
export interface DetectedDocumentDetails {
  exam?: string;
  rank?: number;
  category?: string;
}

/** POST /ai-counsellor/sessions/:sessionId/attachments response, plus the session it belongs to. */
export interface UploadedAttachment extends MessageAttachment {
  sessionId: string;
  mimeType: string;
  pageCount?: number;
  charCount: number;
  truncated: boolean;
  detectedDetails?: DetectedDocumentDetails;
}

export interface ChatMessage {
  role: 'user' | 'assistant';
  content: string;
  attachments?: MessageAttachment[];
  reasoning?: string;
  intent?: string;
  confidenceScore?: number;
  confidenceLevel?: 'high' | 'medium' | 'low';
  lowConfidence?: boolean;
  sourcesCited: Citation[];
  suggestedQuestions: string[];
  relatedColleges: string[];
  actionButtons: ActionButtonSpec[];
  /** Structured result cards built from CareerCompass data. */
  blocks?: CounsellorBlock[];
  /** True when no language model wrote the text (guidance mode / data only). */
  degraded?: boolean;
  feedback?: 'up' | 'down';
  provider?: string;
  timestamp?: string;
  streaming?: boolean;
  /** A question whose answer failed; Retry answers it again. */
  failed?: boolean;
}

export interface SessionSummary {
  sessionId: string;
  title?: string;
  status: string;
  pinned?: boolean;
  lastMessageAt?: string;
  startedAt: string;
  /** Text around the search term (server search only). */
  matchSnippet?: string;
}

export interface CounsellorStatus {
  aiService: 'online' | 'offline';
  provider: string | null;
  mode: 'llm' | 'guidance' | 'data-only';
  message: string;
}

export type ChatErrorKind = 'network' | 'auth' | 'rate-limit' | 'server';

/**
 * Both the non-streaming `POST /messages` response and the streaming
 * endpoint's final `event: done` frame are already camelCase by the time
 * they reach the frontend — Nest normalizes the streaming frame server-side
 * (see AiServiceClient.streamQuery) before forwarding it, so there's a
 * single response shape to handle here instead of two.
 */
function normalizeAssistantMessage(raw: any): ChatMessage {
  return {
    role: 'assistant',
    content: raw.content ?? '',
    reasoning: raw.reasoning,
    intent: raw.intent,
    confidenceScore: raw.confidenceScore,
    confidenceLevel: raw.confidenceLevel,
    lowConfidence: raw.lowConfidence,
    sourcesCited: raw.sourcesCited ?? [],
    suggestedQuestions: raw.suggestedQuestions ?? [],
    relatedColleges: raw.relatedColleges ?? [],
    actionButtons: raw.actionButtons ?? [],
    blocks: Array.isArray(raw.blocks) ? raw.blocks : undefined,
    degraded: raw.degraded,
    feedback: raw.feedback,
    provider: raw.provider,
    timestamp: raw.timestamp,
  };
}

function emptyAssistant(): ChatMessage {
  return { role: 'assistant', content: '', sourcesCited: [], suggestedQuestions: [], relatedColleges: [], actionButtons: [], streaming: true };
}

function errorKind(status?: number): ChatErrorKind {
  if (status === 401 || status === 403) return 'auth';
  if (status === 429) return 'rate-limit';
  if (status === undefined) return 'network';
  return 'server';
}

function friendlyStatusMessage(status: number): string {
  if (status === 401) return 'Your session has expired. Sign in again to continue the conversation.';
  if (status === 429) return 'You are sending messages too quickly. Wait a minute and try again.';
  if (status === 503) return 'The AI Counsellor service is unavailable right now. Please try again shortly.';
  return `The AI Counsellor could not answer this request (${status}).`;
}

/** POST a multipart form with upload progress (fetch has no upload progress events). */
function postFormWithProgress<T>(path: string, form: FormData, token: string, onProgress: (percent: number) => void): Promise<T> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', `/api/v1${path}`);
    xhr.setRequestHeader('Authorization', `Bearer ${token}`);
    xhr.upload.onprogress = event => {
      if (event.lengthComputable) onProgress(Math.min(100, Math.round((event.loaded / event.total) * 100)));
    };
    xhr.onerror = () => reject(new ApiError('Upload failed. Check your connection and try again.', 'NETWORK'));
    xhr.onload = () => {
      let json: any = null;
      try { json = JSON.parse(xhr.responseText); } catch { /* not JSON */ }
      if (xhr.status >= 200 && xhr.status < 300 && json?.success) resolve(json.data as T);
      else reject(new ApiError(json?.error?.message || `Request failed with status ${xhr.status}`, json?.error?.code, xhr.status));
    };
    xhr.send(form);
  });
}

export function useAiCounsellorChat(token: string | null) {
  const [sessions, setSessions] = useState<SessionSummary[]>([]);
  const [sessionsLoaded, setSessionsLoaded] = useState(false);
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [loading, setLoading] = useState(false);
  const [loadingSession, setLoadingSession] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [errorType, setErrorType] = useState<ChatErrorKind | null>(null);
  const [status, setStatus] = useState<CounsellorStatus | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  // `saved`: the server stored the question before failing (AI service down
  // or the stream broke), so Retry re-answers it instead of re-sending it.
  const lastFailedRef = useRef<{ content: string; attachments: MessageAttachment[]; saved: boolean } | null>(null);
  const [canRetry, setCanRetry] = useState(false);
  // Mirrors sessionId synchronously, and shares one in-flight "create
  // session" request, so attaching two files in a brand-new chat can't
  // create two sessions.
  const sessionIdRef = useRef<string | null>(null);
  const pendingSessionRef = useRef<Promise<string> | null>(null);
  const setActiveSession = useCallback((sid: string | null) => {
    sessionIdRef.current = sid;
    setSessionId(sid);
  }, []);

  const fail = useCallback((message: string, kind: ChatErrorKind) => {
    setError(message);
    setErrorType(kind);
  }, []);

  const clearError = useCallback(() => {
    setError(null);
    setErrorType(null);
  }, []);

  const loadSessions = useCallback(async () => {
    if (!token) return;
    try {
      const data = await apiClient.get<{ sessions: SessionSummary[] }>('/ai-counsellor/sessions', token);
      setSessions(data.sessions);
    } catch {
      // Session history is a nice-to-have — a failure here shouldn't block the chat itself.
    } finally {
      setSessionsLoaded(true);
    }
  }, [token]);

  /** Server-side search across conversation titles and message text. */
  const searchSessions = useCallback(async (q: string): Promise<SessionSummary[]> => {
    if (!token) return [];
    const data = await apiClient.get<{ sessions: SessionSummary[] }>(`/ai-counsellor/sessions?q=${encodeURIComponent(q)}`, token);
    return data.sessions;
  }, [token]);

  const loadStatus = useCallback(async () => {
    if (!token) return;
    try {
      setStatus(await apiClient.get<CounsellorStatus>('/ai-counsellor/status', token));
    } catch {
      setStatus({ aiService: 'offline', provider: null, mode: 'data-only', message: 'Could not reach the CareerCompass API.' });
    }
  }, [token]);

  const loadSession = useCallback(async (sid: string) => {
    if (!token) return;
    clearError();
    setLoadingSession(true);
    try {
      const conv = await apiClient.get<{ messages: any[] }>(`/ai-counsellor/sessions/${sid}`, token);
      setActiveSession(sid);
      setMessages(
        conv.messages.map(m =>
          m.role === 'user'
            ? {
              role: 'user', content: m.content, timestamp: m.timestamp,
              ...(m.attachments?.length ? { attachments: m.attachments } : {}),
              sourcesCited: [], suggestedQuestions: [], relatedColleges: [], actionButtons: [],
            }
            : normalizeAssistantMessage(m),
        ),
      );
    } catch (err) {
      fail(err instanceof ApiError ? err.message : 'Could not load this conversation.', errorKind(err instanceof ApiError ? err.status : undefined));
    } finally {
      setLoadingSession(false);
    }
  }, [token, setActiveSession, clearError, fail]);

  const startNewSession = useCallback(() => {
    abortRef.current?.abort();
    setActiveSession(null);
    setMessages([]);
    clearError();
    lastFailedRef.current = null;
    setCanRetry(false);
  }, [setActiveSession, clearError]);

  const ensureSession = useCallback(async (): Promise<string> => {
    if (sessionIdRef.current) return sessionIdRef.current;
    if (!pendingSessionRef.current) {
      pendingSessionRef.current = apiClient
        .post<{ sessionId: string }>('/ai-counsellor/sessions', {}, token)
        .then(session => {
          setActiveSession(session.sessionId);
          return session.sessionId;
        })
        .finally(() => { pendingSessionRef.current = null; });
    }
    return pendingSessionRef.current;
  }, [token, setActiveSession]);

  /**
   * Uploads a file to the current conversation (creating the conversation
   * first if this is a new chat). The server extracts and keeps the text,
   * scoped to this student and conversation. With `onProgress`, reports
   * upload progress as a percentage.
   */
  const uploadAttachment = useCallback(async (file: File, onProgress?: (percent: number) => void): Promise<UploadedAttachment> => {
    if (!token) throw new ApiError('Sign in to attach files.');
    const sid = await ensureSession();
    const form = new FormData();
    form.append('file', file);
    const path = `/ai-counsellor/sessions/${sid}/attachments`;
    const uploaded = onProgress && typeof XMLHttpRequest !== 'undefined'
      ? await postFormWithProgress<Omit<UploadedAttachment, 'sessionId'>>(path, form, token, onProgress)
      : await apiClient.postForm<Omit<UploadedAttachment, 'sessionId'>>(path, form, token);
    return { ...uploaded, sessionId: sid };
  }, [token, ensureSession]);

  /** Deletes an attachment the student removed before sending it. */
  const removeAttachment = useCallback(async (attachment: Pick<UploadedAttachment, 'attachmentId' | 'sessionId'>) => {
    if (!token) return;
    await apiClient.del(`/ai-counsellor/sessions/${attachment.sessionId}/attachments/${attachment.attachmentId}`, token);
  }, [token]);

  /** Reads an SSE answer into the trailing streaming message. */
  const consumeStream = useCallback(async (res: Response) => {
    if (!res.ok || !res.body) {
      let message = friendlyStatusMessage(res.status);
      try {
        const payload = await res.json();
        message = payload?.error?.message ?? payload?.message ?? message;
      } catch {
        // Keep the useful status-based message when the server has no JSON body.
      }
      throw new ApiError(message, undefined, res.status);
    }

    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    let accumulatedText = '';
    let receivedFinalResponse = false;
    const patchLast = (patch: Partial<ChatMessage>) => setMessages(prev => {
      const next = [...prev];
      const last = next[next.length - 1];
      if (last?.streaming) next[next.length - 1] = { ...last, ...patch };
      return next;
    });
    const dataOf = (frame: string) => {
      const dataLine = frame.split('\n').find(l => l.startsWith('data:'));
      return dataLine ? JSON.parse(dataLine.slice(5).trim()) : undefined;
    };

    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });

      let frameEnd = buffer.indexOf('\n\n');
      while (frameEnd !== -1) {
        const frame = buffer.slice(0, frameEnd);
        buffer = buffer.slice(frameEnd + 2);

        if (frame.startsWith('event: done')) {
          const finalPayload = dataOf(frame);
          if (finalPayload) {
            const finalMsg = normalizeAssistantMessage(finalPayload);
            receivedFinalResponse = true;
            setMessages(prev => {
              const next = [...prev];
              next[next.length - 1] = finalMsg;
              return next;
            });
          }
        } else if (frame.startsWith('event: error')) {
          const payload = dataOf(frame);
          throw new ApiError(payload?.message ?? 'The counsellor response was interrupted. Please try again.');
        } else if (frame.startsWith('event: blocks')) {
          const payload = dataOf(frame);
          if (Array.isArray(payload?.blocks)) patchLast({ blocks: payload.blocks });
        } else if (frame.startsWith('event: replace')) {
          const replacement = dataOf(frame);
          if (replacement) {
            accumulatedText = replacement.text ?? '';
            patchLast({ content: accumulatedText });
          }
        } else if (frame.startsWith('data:')) {
          const payload = JSON.parse(frame.slice(5).trim());
          if (payload.delta) {
            accumulatedText += payload.delta;
            patchLast({ content: accumulatedText });
          }
        }

        frameEnd = buffer.indexOf('\n\n');
      }
    }

    if (!receivedFinalResponse) {
      throw new ApiError('The AI Counsellor response ended before it was complete. Please try again.');
    }
  }, []);

  const handleStreamFailure = useCallback((err: unknown, retry: { content: string; attachments: MessageAttachment[]; saved: boolean } | null) => {
    if (err instanceof DOMException && err.name === 'AbortError') {
      // User-initiated Stop — keep whatever partial answer streamed in so
      // far, just drop the "still streaming" flag, rather than treating
      // a deliberate cancel as an error.
      setMessages(prev => {
        const next = [...prev];
        const last = next[next.length - 1];
        if (last?.streaming) next[next.length - 1] = { ...last, streaming: false };
        return next;
      });
      return;
    }
    setMessages(prev => prev.filter(m => !m.streaming));
    const offline = typeof navigator !== 'undefined' && navigator.onLine === false;
    const status = err instanceof ApiError ? err.status : undefined;
    const kind = offline ? 'network' : err instanceof ApiError ? (status ? errorKind(status) : 'server') : 'network';
    const message = offline
      ? 'You appear to be offline. Reconnect and retry.'
      : err instanceof ApiError ? err.message : 'Could not reach CareerCompass. Check your connection and try again.';
    fail(message, kind);
    lastFailedRef.current = retry;
    setCanRetry(Boolean(retry) && kind !== 'auth');
  }, [fail]);

  const sendMessage = useCallback(async (content: string, attachments: MessageAttachment[] = []) => {
    if (!token || !content.trim() || loading) return;
    clearError();
    setCanRetry(false);
    setLoading(true);
    const labels = attachments.map(({ attachmentId, filename, kind, sizeBytes }) => ({ attachmentId, filename, kind, sizeBytes }));
    setMessages(prev => [...prev, {
      role: 'user', content: content.trim(), timestamp: new Date().toISOString(),
      ...(labels.length ? { attachments: labels } : {}),
      sourcesCited: [], suggestedQuestions: [], relatedColleges: [], actionButtons: [],
    }]);

    try {
      const sid = await ensureSession();
      setMessages(prev => [...prev, emptyAssistant()]);

      const controller = new AbortController();
      abortRef.current = controller;

      const res = await fetch(`/api/v1/ai-counsellor/sessions/${sid}/messages/stream`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify(labels.length ? { content, attachmentIds: labels.map(a => a.attachmentId) } : { content }),
        signal: controller.signal,
      });
      await consumeStream(res);
      lastFailedRef.current = null;
      loadSessions();
    } catch (err) {
      const aborted = err instanceof DOMException && err.name === 'AbortError';
      if (!aborted) {
        // Keep the question visible, marked as failed, so Retry is obvious.
        setMessages(prev => {
          const next = prev.filter(m => !m.streaming);
          const last = next[next.length - 1];
          if (last?.role === 'user' && last.content === content.trim()) next[next.length - 1] = { ...last, failed: true };
          return next;
        });
      }
      const status = err instanceof ApiError ? err.status : undefined;
      const saved = status === 503 || (err instanceof ApiError && status === undefined && Boolean(sessionIdRef.current));
      handleStreamFailure(err, { content: content.trim(), attachments: labels, saved });
    } finally {
      setLoading(false);
      abortRef.current = null;
    }
  }, [token, loading, ensureSession, loadSessions, consumeStream, handleStreamFailure, clearError]);

  /** Replaces the latest answer with a new one for the same question (server-side, so history stays clean). */
  const regenerate = useCallback(async () => {
    const sid = sessionIdRef.current;
    if (!token || !sid || loading) return;
    clearError();
    setLoading(true);
    let removed: ChatMessage | undefined;
    setMessages(prev => {
      const next = [...prev];
      if (next[next.length - 1]?.role === 'assistant') removed = next.pop();
      return [...next, emptyAssistant()];
    });
    try {
      const controller = new AbortController();
      abortRef.current = controller;
      const res = await fetch(`/api/v1/ai-counsellor/sessions/${sid}/regenerate/stream`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: '{}',
        signal: controller.signal,
      });
      await consumeStream(res);
    } catch (err) {
      if (!(err instanceof DOMException && err.name === 'AbortError') && removed) {
        const previous = removed;
        setMessages(prev => [...prev.filter(m => !m.streaming), previous]);
        const status = err instanceof ApiError ? err.status : undefined;
        fail(err instanceof ApiError ? err.message : 'Could not regenerate the answer. Try again.', errorKind(status));
      } else {
        // Retrying a failed question: keep it marked so Retry stays available.
        const aborted = err instanceof DOMException && err.name === 'AbortError';
        if (!aborted) {
          setMessages(prev => {
            const next = prev.filter(m => !m.streaming);
            const last = next[next.length - 1];
            if (last?.role === 'user') next[next.length - 1] = { ...last, failed: true };
            return next;
          });
        }
        handleStreamFailure(err, aborted ? null : { content: '', attachments: [], saved: true });
      }
    } finally {
      setLoading(false);
      abortRef.current = null;
    }
  }, [token, loading, consumeStream, handleStreamFailure, clearError, fail]);

  /** Answers the question that failed: re-asks the server if it already stored it, otherwise re-sends it. */
  const retryLast = useCallback(async () => {
    const last = lastFailedRef.current;
    if (!last) return;
    lastFailedRef.current = null;
    setCanRetry(false);
    if (last.saved && sessionIdRef.current) {
      setMessages(prev => prev.map(m => (m.failed ? { ...m, failed: false } : m)));
      await regenerate();
      return;
    }
    setMessages(prev => {
      const next = [...prev];
      if (next[next.length - 1]?.failed) next.pop();
      return next;
    });
    await sendMessage(last.content, last.attachments);
  }, [sendMessage, regenerate]);

  /** Aborts an in-flight streaming request — the AbortController is created
   * fresh per sendMessage() call above; this just exposes cancelling it. */
  const stopGenerating = useCallback(() => {
    abortRef.current?.abort();
  }, []);

  const deleteSession = useCallback(async (sid: string) => {
    if (!token) return;
    await apiClient.del(`/ai-counsellor/sessions/${sid}`, token);
    setSessions(prev => prev.filter(s => s.sessionId !== sid));
    if (sid === sessionIdRef.current) startNewSession();
  }, [token, startNewSession]);

  /** Clear All: one request deletes every conversation of this student. */
  const clearAllSessions = useCallback(async () => {
    if (!token) return;
    await apiClient.del('/ai-counsellor/sessions', token);
    setSessions([]);
    startNewSession();
  }, [token, startNewSession]);

  const renameSession = useCallback(async (sid: string, title: string) => {
    if (!token) return;
    const updated = await apiClient.patch<SessionSummary>(`/ai-counsellor/sessions/${sid}`, { title }, token);
    setSessions(prev => prev.map(s => (s.sessionId === sid ? { ...s, title: updated.title } : s)));
  }, [token]);

  const setSessionPinned = useCallback(async (sid: string, pinned: boolean) => {
    if (!token) return;
    setSessions(prev => prev.map(s => (s.sessionId === sid ? { ...s, pinned } : s)));
    try {
      await apiClient.patch(`/ai-counsellor/sessions/${sid}`, { pinned }, token);
      loadSessions();
    } catch {
      setSessions(prev => prev.map(s => (s.sessionId === sid ? { ...s, pinned: !pinned } : s)));
    }
  }, [token, loadSessions]);

  const submitFeedback = useCallback(async (messageIndex: number, rating: 'up' | 'down', comment?: string) => {
    if (!token || !sessionIdRef.current) return;
    setMessages(prev => prev.map((m, i) => (i === messageIndex ? { ...m, feedback: rating } : m)));
    try {
      await apiClient.post('/ai-counsellor/feedback', { sessionId: sessionIdRef.current, messageIndex, rating, comment }, token);
    } catch {
      // Feedback is best-effort; don't surface an error toast for it.
    }
  }, [token]);

  return {
    sessions, sessionsLoaded, sessionId, messages, loading, loadingSession, error, errorType, canRetry, status,
    loadSessions, searchSessions, loadSession, loadStatus, startNewSession, sendMessage, retryLast, regenerate,
    deleteSession, clearAllSessions, renameSession, setSessionPinned, submitFeedback, stopGenerating, clearError,
    uploadAttachment, removeAttachment,
  };
}
