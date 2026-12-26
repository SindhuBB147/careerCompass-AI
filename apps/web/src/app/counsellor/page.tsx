'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { AlertTriangle, Compass, Lock, Menu, Plus, RotateCcw, UserRound, WifiOff, X } from 'lucide-react';
import { useUserAuth } from '../../contexts/UserAuthContext';
import { useAiCounsellorChat } from '../../hooks/useAiCounsellorChat';
import { useCounsellorProfile } from '../../hooks/useCounsellorProfile';
import { useSessionState } from '../../hooks/useSessionState';
import { ChatSidebar } from './components/ChatSidebar';
import { MessageBubble } from './components/MessageBubble';
import { ChatInput } from './components/ChatInput';
import { WelcomeScreen } from './components/WelcomeScreen';
import { ProfilePanel } from './components/ProfilePanel';
import type { BlockActions } from './blocks/ResultBlocks';
import type { CounsellorProfileUpdate } from './profile-options';
import './counsellor.css';

const MODE_LABEL = { llm: 'AI model online', guidance: 'Guidance mode', 'data-only': 'AI service offline' } as const;

function useOnline(): boolean {
  const [online, setOnline] = useState(true);
  useEffect(() => {
    setOnline(typeof navigator === 'undefined' ? true : navigator.onLine !== false);
    const up = () => setOnline(true);
    const down = () => setOnline(false);
    window.addEventListener('online', up);
    window.addEventListener('offline', down);
    return () => {
      window.removeEventListener('online', up);
      window.removeEventListener('offline', down);
    };
  }, []);
  return online;
}

export default function CounsellorPage() {
  const { accessToken, isAuthenticated, isLoading, user } = useUserAuth();
  const chat = useAiCounsellorChat(accessToken);
  const {
    sessions, sessionId, messages, loading, error, loadSessions, loadSession, startNewSession, sendMessage, deleteSession,
    submitFeedback, stopGenerating, uploadAttachment, removeAttachment,
  } = chat;
  const profileState = useCounsellorProfile(accessToken);
  const { state: sessionState, hydrated: sessionStateHydrated, patch: patchSessionState } = useSessionState();
  const online = useOnline();

  const scrollRef = useRef<HTMLDivElement>(null);
  const resumedRef = useRef(false);
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const [statusOpen, setStatusOpen] = useState(false);

  const { loadStatus } = chat;
  const loadProfile = profileState.load;
  useEffect(() => {
    if (!accessToken) return;
    loadSessions();
    loadStatus?.();
    loadProfile?.();
  }, [accessToken, loadSessions, loadStatus, loadProfile]);

  // Session Persistence — resume the last AI Counsellor session on return.
  // This is a one-time decision on arrival: once any session has been active
  // (resumed, picked or started) or the user asked for a new chat, an empty
  // sessionId means "new chat", not "resume" — otherwise New Chat would
  // immediately reload the previous conversation.
  useEffect(() => {
    if (resumedRef.current || !sessionStateHydrated || sessionId) return;
    const lastId = sessionState?.lastAiSessionId;
    if (lastId && sessions.some(s => s.sessionId === lastId)) {
      resumedRef.current = true;
      loadSession(lastId);
    }
  }, [sessionStateHydrated, sessionState, sessions, sessionId, loadSession]);

  useEffect(() => {
    if (!sessionId) return;
    resumedRef.current = true;
    patchSessionState({ lastAiSessionId: sessionId });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sessionId]);

  const handleNewChat = useCallback(() => {
    resumedRef.current = true;
    startNewSession();
    setMobileSidebarOpen(false);
  }, [startNewSession]);

  // Keep the newest message in view by scrolling the message log itself
  // (not the window), so the page around the workspace never jumps. Opening a
  // different conversation jumps straight to its end; new messages glide in.
  const lastScrolledSessionRef = useRef<string | null>(null);
  useEffect(() => {
    const log = scrollRef.current;
    if (!log) return;
    const sessionChanged = lastScrolledSessionRef.current !== sessionId;
    lastScrolledSessionRef.current = sessionId;
    const frame = requestAnimationFrame(() => {
      if (typeof log.scrollTo === 'function') {
        log.scrollTo({ top: log.scrollHeight, behavior: sessionChanged ? 'auto' : 'smooth' });
      } else {
        log.scrollTop = log.scrollHeight;
      }
    });
    return () => cancelAnimationFrame(frame);
  }, [messages, sessionId]);

  // Escape closes the conversation drawer on tablet/mobile.
  useEffect(() => {
    if (!mobileSidebarOpen) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setMobileSidebarOpen(false); };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [mobileSidebarOpen]);

  const handleClearAll = useCallback(async () => {
    resumedRef.current = true;
    if (chat.clearAllSessions) {
      await chat.clearAllSessions();
      return;
    }
    for (const s of [...sessions]) await deleteSession(s.sessionId);
    startNewSession();
  }, [chat, sessions, deleteSession, startNewSession]);

  const saveProfile = useCallback(async (update: CounsellorProfileUpdate) => {
    await profileState.save(update);
  }, [profileState]);

  const blockActions: BlockActions = useMemo(() => ({
    ask: (q: string) => { sendMessage(q); },
    saveProfile,
    openProfile: () => setProfileOpen(true),
    profile: profileState.profile,
  }), [sendMessage, saveProfile, profileState.profile]);

  const activeTitle = sessions.find(s => s.sessionId === sessionId)?.title || 'New conversation';
  // Follow-ups, forms and regenerate belong to the answer at the very end of the conversation.
  const latestAssistantIndex = messages.length && messages[messages.length - 1].role === 'assistant' ? messages.length - 1 : -1;
  const lastProvider = [...messages].reverse().find(m => m.role === 'assistant' && m.provider && !m.streaming)?.provider;
  const status = chat.status;
  // Prefer the live status check so an older "data-only" message doesn't
  // keep displaying "AI service offline" once the AI service is back up.
  const mode = status?.mode
    ?? (lastProvider === 'careercompass-data' ? 'data-only'
      : lastProvider === 'fallback' ? 'guidance'
        : lastProvider ? 'llm'
          : undefined);

  // Re-check the service after each answer or failure, so the chip recovers when it comes back.
  const answerCount = messages.filter(m => m.role === 'assistant' && !m.streaming).length;
  useEffect(() => {
    if (accessToken && (answerCount > 0 || error)) loadStatus?.();
  }, [answerCount, error, accessToken, loadStatus]);
  const firstName = user?.name?.split(' ')[0];

  if (!isLoading && !isAuthenticated) {
    return (
      <div className="cc-counsellor">
        <div className="cc-auth">
          <div className="cc-auth-card">
            <span className="cc-auth-mark" aria-hidden="true"><Lock size={20} strokeWidth={1.8} /></span>
            <h1 className="cc-auth-title">Sign in to use the AI Counsellor</h1>
            <p className="cc-auth-text">
              Your conversations, profile and uploaded documents are private to your account. Sign in to get admission, college,
              scholarship and career guidance grounded in CareerCompass data.
            </p>
            <Link href="/login/student" className="cc-primary-btn">Sign in</Link>
            <Link href="/register" className="cc-text-btn">Create a free account</Link>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="cc-counsellor">
      <h1 className="cc-sr-only">CareerCompass AI Counsellor</h1>
      <div className="cc-workspace" data-profile-open={profileOpen}>
        <ChatSidebar
          sessions={sessions}
          activeSessionId={sessionId}
          onSelect={(id) => { loadSession(id); setMobileSidebarOpen(false); }}
          onNewChat={handleNewChat}
          onDelete={deleteSession}
          onClearAll={handleClearAll}
          onRename={chat.renameSession}
          onTogglePin={chat.setSessionPinned}
          onSearch={chat.searchSessions}
          loaded={chat.sessionsLoaded ?? true}
          mobileOpen={mobileSidebarOpen}
          onCloseMobile={() => setMobileSidebarOpen(false)}
        />
        {(mobileSidebarOpen || profileOpen) && (
          <div className="cc-backdrop" data-for={profileOpen ? 'profile' : 'sidebar'} onClick={() => { setMobileSidebarOpen(false); setProfileOpen(false); }} aria-hidden="true" />
        )}

        <section className="cc-chat" aria-label="Chat with the AI Counsellor">
          <header className="cc-chat-topbar">
            <button
              type="button"
              className="cc-icon-btn cc-menu-toggle"
              onClick={() => setMobileSidebarOpen(true)}
              aria-label="Open conversation list"
              aria-expanded={mobileSidebarOpen}
            >
              <Menu size={19} aria-hidden="true" />
            </button>
            <div className="cc-chat-heading">
              <span className="cc-chat-topbar-title">{activeTitle}</span>
              {mode && (
                <button
                  type="button"
                  className="cc-status"
                  data-mode={mode}
                  onClick={() => setStatusOpen(v => !v)}
                  aria-expanded={statusOpen}
                  aria-label={`${MODE_LABEL[mode]}. Show details`}
                >
                  <span className="cc-status-dot" aria-hidden="true" /> {MODE_LABEL[mode]}
                </button>
              )}
            </div>
            <div className="cc-topbar-actions">
              <button type="button" className="cc-ghost-btn" onClick={() => setProfileOpen(v => !v)} aria-expanded={profileOpen}>
                <UserRound size={16} aria-hidden="true" /> <span className="cc-hide-sm">Profile</span>
                {profileState.profile && profileState.profile.missing.includes('rank') && <span className="cc-dot-alert" aria-label="Profile incomplete" />}
              </button>
              <button type="button" className="cc-icon-btn" onClick={handleNewChat} aria-label="Start a new chat" title="New chat">
                <Plus size={19} aria-hidden="true" />
              </button>
            </div>
          </header>

          {statusOpen && status && (
            <div className="cc-banner" data-tone={mode === 'llm' ? 'info' : 'warning'} role="status">
              <Compass size={15} aria-hidden="true" />
              <span>{mode === 'guidance' && status.mode === 'llm'
                ? `The configured AI model (${status.provider}) didn't answer the last question, so guidance mode answered from verified data instead.`
                : status.message}</span>
              <button type="button" className="cc-icon-btn" onClick={() => setStatusOpen(false)} aria-label="Hide details"><X size={14} aria-hidden="true" /></button>
            </div>
          )}
          {!online && (
            <div className="cc-banner" data-tone="warning" role="alert">
              <WifiOff size={15} aria-hidden="true" /> <span>You&apos;re offline. Reconnect to send messages — your conversation is saved.</span>
            </div>
          )}

          <div
            ref={scrollRef}
            className="cc-log"
            role="log"
            aria-live="polite"
            aria-busy={loading}
            aria-label="Conversation with the AI Counsellor"
          >
            <div className="cc-log-inner">
              {chat.loadingSession && messages.length === 0 ? (
                <div className="cc-log-skeleton" aria-label="Loading conversation"><span /><span /><span /></div>
              ) : messages.length === 0 ? (
                <WelcomeScreen
                  onPick={sendMessage}
                  profile={profileState.profile}
                  firstName={firstName}
                  onEditProfile={() => setProfileOpen(true)}
                  disabled={loading || !online}
                />
              ) : (
                messages.map((msg, idx) => (
                  <MessageBubble
                    key={idx}
                    message={msg}
                    index={idx}
                    sessionId={sessionId}
                    isLatest={idx === latestAssistantIndex}
                    busy={loading}
                    blockActions={blockActions}
                    onPickSuggestion={sendMessage}
                    onFeedback={submitFeedback}
                    onRegenerate={() => chat.regenerate?.()}
                  />
                ))
              )}
              {error && (
                <div role="alert" className="cc-error" data-kind={chat.errorType ?? 'server'}>
                  <AlertTriangle size={16} aria-hidden="true" />
                  <span className="cc-error-text">{error}</span>
                  <span className="cc-error-actions">
                    {chat.errorType === 'auth' ? (
                      <Link href="/login/student" className="cc-chip-btn">Sign in again</Link>
                    ) : chat.canRetry ? (
                      <button type="button" className="cc-chip-btn" onClick={() => chat.retryLast?.()} disabled={!online}>
                        <RotateCcw size={13} aria-hidden="true" /> Retry
                      </button>
                    ) : null}
                    <button type="button" className="cc-icon-btn" onClick={() => chat.clearError?.()} aria-label="Dismiss error"><X size={14} aria-hidden="true" /></button>
                  </span>
                </div>
              )}
            </div>
          </div>

          <div className="cc-composer">
            <ChatInput
              onSend={sendMessage}
              disabled={loading}
              onStop={stopGenerating}
              sessionId={sessionId}
              onUploadAttachment={uploadAttachment}
              onRemoveAttachment={removeAttachment}
              onSaveProfile={saveProfile}
              offline={!online}
            />
          </div>
        </section>

        <ProfilePanel
          open={profileOpen}
          profile={profileState.profile}
          loading={profileState.loading}
          onClose={() => setProfileOpen(false)}
          onSave={update => profileState.save(update, { merge: false })}
        />
      </div>
    </div>
  );
}
