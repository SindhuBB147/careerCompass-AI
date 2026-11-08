'use client';

import { useEffect, useId, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import {
  Loader2, MoreHorizontal, PanelLeftClose, PanelLeftOpen, Pencil, Pin, PinOff, Plus, Search, Settings, Trash2, X,
} from 'lucide-react';
import type { SessionSummary } from '../../../hooks/useAiCounsellorChat';
import { ReportDownloadButton } from '../../../components/ui/ReportDownloadButton';
import { FloatingMenu } from './FloatingMenu';

interface Props {
  sessions: SessionSummary[];
  activeSessionId: string | null;
  onSelect: (sessionId: string) => void;
  onNewChat: () => void;
  onDelete: (sessionId: string) => void | Promise<void>;
  /** Deletes every conversation; resolves once done, rejects on failure. */
  onClearAll?: () => Promise<void>;
  /** Persists a new title. */
  onRename?: (sessionId: string, title: string) => Promise<void>;
  onTogglePin?: (sessionId: string, pinned: boolean) => void;
  /** Server-side search across titles and message text. Without it, titles are filtered locally. */
  onSearch?: (q: string) => Promise<SessionSummary[]>;
  /** False until the first history load finishes. */
  loaded?: boolean;
  mobileOpen: boolean;
  onCloseMobile?: () => void;
}

/** "10:40 AM" today, "Yesterday", "Nov 6" this year, "Nov 6, 2025" otherwise. */
export function formatSessionTime(iso?: string, now: Date = new Date()): string {
  if (!iso) return '';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const dayDiff = Math.round((startOfDay(now) - startOfDay(date)) / 86_400_000);
  if (dayDiff === 0) return date.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  if (dayDiff === 1) return 'Yesterday';
  if (date.getFullYear() === now.getFullYear()) return date.toLocaleDateString([], { month: 'short', day: 'numeric' });
  return date.toLocaleDateString([], { month: 'short', day: 'numeric', year: 'numeric' });
}

/** Today / Yesterday / Previous 7 days / Older, by last activity. */
export function groupLabel(iso: string | undefined, now: Date = new Date()): string {
  if (!iso) return 'Older';
  const d = new Date(iso);
  const startOfDay = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const diff = Math.round((startOfDay(now) - startOfDay(d)) / 86_400_000);
  if (diff <= 0) return 'Today';
  if (diff === 1) return 'Yesterday';
  if (diff < 7) return 'Previous 7 days';
  return 'Older';
}

function SessionRow({
  session, isActive, displayTitle, onSelect, onDelete, onTogglePin, onRename, snippet,
}: {
  session: SessionSummary; isActive: boolean; displayTitle: string; snippet?: string;
  onSelect: () => void; onDelete: () => void; onTogglePin: () => void; onRename: (title: string) => Promise<void>;
}) {
  const [renaming, setRenaming] = useState(false);
  const [draft, setDraft] = useState(displayTitle);
  const [renameError, setRenameError] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const menuButtonRef = useRef<HTMLButtonElement>(null);
  const time = formatSessionTime(session.lastMessageAt ?? session.startedAt);

  const commitRename = async () => {
    const title = draft.trim();
    setRenaming(false);
    if (!title || title === displayTitle) return;
    try {
      await onRename(title);
      setRenameError(false);
    } catch {
      setRenameError(true);
    }
  };

  if (renaming) {
    return (
      <div className="cc-session-row" data-active={isActive}>
        <input
          className="cc-session-rename"
          value={draft}
          autoFocus
          onFocus={e => e.currentTarget.select()}
          maxLength={80}
          onChange={e => setDraft(e.target.value)}
          onBlur={commitRename}
          onKeyDown={e => {
            if (e.key === 'Enter') e.currentTarget.blur();
            if (e.key === 'Escape') { setDraft(displayTitle); setRenaming(false); }
          }}
          aria-label="Rename conversation"
        />
      </div>
    );
  }

  return (
    <div className="cc-session-row" data-active={isActive}>
      <button
        type="button"
        onClick={onSelect}
        className="cc-session-open"
        aria-current={isActive ? 'true' : undefined}
        title={displayTitle}
      >
        <span className="cc-session-line">
          {session.pinned && <Pin size={12} className="cc-session-pin" aria-label="Pinned" />}
          <span className="cc-session-title">{displayTitle}</span>
        </span>
        {snippet ? <span className="cc-session-snippet">{snippet}</span> : time && <span className="cc-session-time">{time}</span>}
        {renameError && <span className="cc-session-error" role="alert">Rename failed</span>}
      </button>
      <button
        ref={menuButtonRef}
        type="button"
        className="cc-kebab"
        onClick={() => setMenuOpen(v => !v)}
        aria-haspopup="menu"
        aria-expanded={menuOpen}
        aria-label={`Options for ${displayTitle}`}
        title="More options"
      >
        <MoreHorizontal size={16} aria-hidden="true" />
      </button>
      <FloatingMenu anchorRef={menuButtonRef} open={menuOpen} onClose={() => setMenuOpen(false)} label="Conversation options">
        <button type="button" role="menuitem" className="cc-menu-item" onClick={() => { setMenuOpen(false); onTogglePin(); }}>
          {session.pinned ? <PinOff size={15} aria-hidden="true" /> : <Pin size={15} aria-hidden="true" />}
          {session.pinned ? 'Unpin conversation' : 'Pin conversation'}
        </button>
        <button type="button" role="menuitem" className="cc-menu-item" onClick={() => { setMenuOpen(false); setDraft(displayTitle); setRenaming(true); }}>
          <Pencil size={15} aria-hidden="true" /> Rename conversation
        </button>
        <button type="button" role="menuitem" className="cc-menu-item" data-danger="true" onClick={() => { setMenuOpen(false); onDelete(); }}>
          <Trash2 size={15} aria-hidden="true" /> Delete conversation
        </button>
      </FloatingMenu>
    </div>
  );
}

export function ChatSidebar({
  sessions, activeSessionId, onSelect, onNewChat, onDelete, onClearAll, onRename, onTogglePin, onSearch,
  loaded = true, mobileOpen, onCloseMobile,
}: Props) {
  const [search, setSearch] = useState('');
  const [serverResults, setServerResults] = useState<SessionSummary[] | null>(null);
  const [searching, setSearching] = useState(false);
  const [collapsed, setCollapsed] = useState(false);
  const [confirmingClear, setConfirmingClear] = useState(false);
  const [clearing, setClearing] = useState(false);
  const [clearError, setClearError] = useState<string | null>(null);
  const bodyId = useId();

  useEffect(() => {
    if (sessions.length === 0) setConfirmingClear(false);
  }, [sessions.length]);

  // Debounced server search; local title filtering shows instantly meanwhile.
  const query = search.trim();
  useEffect(() => {
    if (!onSearch || query.length < 2) {
      setServerResults(null);
      setSearching(false);
      return;
    }
    setSearching(true);
    let cancelled = false;
    const timer = setTimeout(() => {
      onSearch(query)
        .then(results => { if (!cancelled) setServerResults(results); })
        .catch(() => { if (!cancelled) setServerResults(null); })
        .finally(() => { if (!cancelled) setSearching(false); });
    }, 300);
    return () => { cancelled = true; clearTimeout(timer); };
  }, [query, onSearch]);

  const displayTitle = (s: SessionSummary) => s.title || 'New conversation';
  const lowered = query.toLowerCase();
  const visible = query
    ? (serverResults ?? sessions.filter(s => displayTitle(s).toLowerCase().includes(lowered)))
    : sessions;

  const groups = useMemo(() => {
    const out = new Map<string, SessionSummary[]>();
    for (const s of visible) {
      const label = query ? 'Results' : s.pinned ? 'Pinned' : groupLabel(s.lastMessageAt ?? s.startedAt);
      out.set(label, [...(out.get(label) ?? []), s]);
    }
    return Array.from(out.entries());
  }, [visible, query]);

  const handleClearAll = async () => {
    if (!onClearAll) return;
    setClearing(true);
    setClearError(null);
    try {
      await onClearAll();
      setConfirmingClear(false);
    } catch {
      setClearError('Some conversations could not be deleted. Please try again.');
    } finally {
      setClearing(false);
    }
  };

  return (
    <aside
      className="cc-sidebar"
      data-mobile-open={mobileOpen}
      data-collapsed={collapsed}
      aria-label="Conversations"
    >
      <div className="cc-sidebar-head">
        <h2 className="cc-sidebar-title">Conversations</h2>
        <button
          type="button"
          className="cc-icon-btn cc-collapse-btn"
          onClick={() => setCollapsed(v => !v)}
          aria-expanded={!collapsed}
          aria-controls={bodyId}
          aria-label={collapsed ? 'Expand conversations' : 'Collapse conversations'}
          title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
        >
          {collapsed ? <PanelLeftOpen size={18} aria-hidden="true" /> : <PanelLeftClose size={18} aria-hidden="true" />}
        </button>
        {onCloseMobile && (
          <button type="button" className="cc-icon-btn cc-drawer-close" onClick={onCloseMobile} aria-label="Close conversation list">
            <X size={18} aria-hidden="true" />
          </button>
        )}
      </div>

      <button type="button" onClick={onNewChat} className="cc-new-chat" aria-label="New Chat" title="New chat">
        <Plus size={17} aria-hidden="true" /> <span className="cc-new-chat-label">New Chat</span>
      </button>

      <div className="cc-sidebar-body" id={bodyId} hidden={collapsed}>
        <div className="cc-search">
          <Search size={15} className="cc-search-icon" aria-hidden="true" />
          <input
            type="search"
            value={search}
            onChange={e => setSearch(e.target.value)}
            placeholder="Search conversations"
            aria-label="Search conversations"
          />
          {searching && <Loader2 size={14} className="cc-spin cc-search-spin" aria-label="Searching" />}
        </div>

        <div className="cc-session-list">
          {!loaded && (
            <div className="cc-session-skeleton" aria-hidden="true"><span /><span /><span /></div>
          )}
          {loaded && sessions.length === 0 && (
            <p className="cc-session-empty">No conversations yet. Your chats are saved to your account and appear here.</p>
          )}
          {loaded && sessions.length > 0 && query && visible.length === 0 && !searching && (
            <p className="cc-session-empty">No conversations match &quot;{search}&quot;.</p>
          )}
          {groups.map(([label, rows]) => (
            <div key={label} className="cc-session-group-wrap">
              <span className="cc-session-group">{label}</span>
              {rows.map(s => (
                <SessionRow
                  key={s.sessionId}
                  session={s}
                  isActive={s.sessionId === activeSessionId}
                  displayTitle={displayTitle(s)}
                  snippet={query ? s.matchSnippet : undefined}
                  onSelect={() => onSelect(s.sessionId)}
                  onDelete={() => onDelete(s.sessionId)}
                  onTogglePin={() => onTogglePin?.(s.sessionId, !s.pinned)}
                  onRename={title => (onRename ? onRename(s.sessionId, title) : Promise.resolve())}
                />
              ))}
            </div>
          ))}
        </div>

        <div className="cc-sidebar-foot">
          {confirmingClear ? (
            <div className="cc-clear-confirm" role="group" aria-label="Confirm clearing all conversations">
              <p>
                Delete all {sessions.length} conversation{sessions.length === 1 ? '' : 's'} and their attachments? This can&apos;t be undone.
              </p>
              <div className="cc-clear-confirm-actions">
                <button type="button" className="cc-text-btn" onClick={() => setConfirmingClear(false)} disabled={clearing}>
                  Cancel
                </button>
                <button type="button" className="cc-danger-btn" onClick={handleClearAll} disabled={clearing}>
                  {clearing ? 'Deleting…' : 'Delete all'}
                </button>
              </div>
            </div>
          ) : (
            <div className="cc-foot-row">
              <button
                type="button"
                className="cc-clear-all"
                onClick={() => { setClearError(null); setConfirmingClear(true); }}
                disabled={!onClearAll || sessions.length === 0}
              >
                <Trash2 size={15} aria-hidden="true" /> Clear All
              </button>
              <div className="cc-foot-icons">
                <ReportDownloadButton
                  reportType="ai_recommendation"
                  tooltip="Download Conversation PDF"
                  size="md"
                  className="cc-foot-report"
                  style={{ width: '32px', height: '32px', padding: 0, boxShadow: 'none' }}
                />
                <Link href="/profile/memory-privacy" className="cc-foot-icon" aria-label="AI Counsellor settings and memory controls" title="Memory & privacy">
                  <Settings size={16} aria-hidden="true" />
                </Link>
              </div>
            </div>
          )}
          {clearError && <p className="cc-clear-error" role="alert">{clearError}</p>}
        </div>
      </div>
    </aside>
  );
}
