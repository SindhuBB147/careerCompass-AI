'use client';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import {
  ArrowLeft, Bookmark, Check, Copy, Download, Flag, MoreHorizontal, RotateCcw, Share2, Square, ThumbsDown, ThumbsUp, Volume2,
} from 'lucide-react';
import type { ChatMessage } from '../../../hooks/useAiCounsellorChat';
import { downloadMarkdown } from '../../../lib/chat-export';
import { isBookmarked as readIsBookmarked, toggleBookmark } from '../../../lib/counsellor-storage';
import { chunkForSpeech, isSpeechSynthesisSupported, toSpeechText } from '../speech';
import { FloatingMenu } from './FloatingMenu';

const REPORT_REASONS = ['Inaccurate information', 'Not helpful', 'Inappropriate', 'Other'];
const ICON = 18;

interface Props {
  message: ChatMessage;
  index: number;
  sessionId: string | null;
  onFeedback: (index: number, rating: 'up' | 'down', comment?: string) => void;
  onRegenerate: (index: number) => void;
  /** Shows a visible regenerate button (latest answer only). */
  canRegenerate?: boolean;
  /** Optional trailing text (time · provider · confidence) shown at the end of the row. */
  meta?: ReactNode;
}

export function MessageActions({ message, index, sessionId, onFeedback, onRegenerate, canRegenerate = false, meta }: Props) {
  // Starts from the rating saved on the message, so thumbs survive a reload; can be changed.
  const [feedbackGiven, setFeedbackGiven] = useState<'up' | 'down' | null>(message.feedback ?? null);
  const [copied, setCopied] = useState(false);
  const [bookmarked, setBookmarked] = useState(() => (sessionId ? readIsBookmarked(sessionId, index) : false));
  const [reported, setReported] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const [moreView, setMoreView] = useState<'main' | 'report'>('main');
  const [canSpeak, setCanSpeak] = useState(false);
  const [speaking, setSpeaking] = useState(false);
  const speakingRef = useRef(false);
  const moreButtonRef = useRef<HTMLButtonElement>(null);

  // Feature-detect after mount so server and client render the same markup.
  useEffect(() => {
    setCanSpeak(isSpeechSynthesisSupported());
    return () => {
      if (speakingRef.current) window.speechSynthesis?.cancel();
    };
  }, []);

  const setSpeakingState = (value: boolean) => {
    speakingRef.current = value;
    setSpeaking(value);
  };

  const handleFeedback = (rating: 'up' | 'down') => {
    if (feedbackGiven === rating) return;
    setFeedbackGiven(rating);
    onFeedback(index, rating);
  };

  const copyText = async () => {
    try {
      await navigator.clipboard.writeText(message.content);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      // Clipboard access can be denied by the browser; the button simply won't confirm.
    }
  };

  const handleSpeak = () => {
    const synth = window.speechSynthesis;
    if (speakingRef.current) {
      synth.cancel();
      setSpeakingState(false);
      return;
    }
    const chunks = chunkForSpeech(toSpeechText(message.content));
    if (chunks.length === 0) return;
    synth.cancel(); // stop any other response that is being read out
    chunks.forEach((chunk, i) => {
      const utterance = new SpeechSynthesisUtterance(chunk);
      utterance.lang = 'en-IN';
      if (i === chunks.length - 1) utterance.onend = () => setSpeakingState(false);
      utterance.onerror = () => setSpeakingState(false);
      synth.speak(utterance);
    });
    setSpeakingState(true);
  };

  const handleShare = async () => {
    setMoreOpen(false);
    if (navigator.share) {
      try {
        await navigator.share({ title: 'CareerCompass AI Counsellor', text: message.content });
        return;
      } catch {
        // User cancelled the share sheet, or it's unsupported for this content — fall through to clipboard.
      }
    }
    await copyText();
  };

  const handleDownload = () => {
    setMoreOpen(false);
    downloadMarkdown('counsellor-response.md', message.content);
  };

  const handleBookmark = () => {
    setMoreOpen(false);
    if (!sessionId) return;
    const ids = toggleBookmark(sessionId, index);
    setBookmarked(ids.includes(`${sessionId}:${index}`));
  };

  const handleReport = (reason: string) => {
    onFeedback(index, 'down', `[Reported: ${reason}]`);
    setFeedbackGiven('down');
    setReported(true);
    setMoreOpen(false);
  };

  const openMore = () => {
    setMoreView('main');
    setMoreOpen(v => !v);
  };

  return (
    <div className="cc-actions">
      <button
        type="button"
        onClick={() => handleFeedback('up')}
        className="cc-icon-btn"
        data-active={feedbackGiven === 'up'}
        aria-pressed={feedbackGiven === 'up'}
        aria-label="Helpful"
        title="Helpful"
      >
        <ThumbsUp size={ICON} fill={feedbackGiven === 'up' ? 'currentColor' : 'none'} />
      </button>
      <button
        type="button"
        onClick={() => handleFeedback('down')}
        className="cc-icon-btn"
        data-active={feedbackGiven === 'down' && !reported}
        aria-pressed={feedbackGiven === 'down'}
        aria-label="Not helpful"
        title="Not helpful"
      >
        <ThumbsDown size={ICON} fill={feedbackGiven === 'down' && !reported ? 'currentColor' : 'none'} />
      </button>
      <button type="button" onClick={copyText} className="cc-icon-btn" data-active={copied} aria-label={copied ? 'Copied' : 'Copy response'} title={copied ? 'Copied' : 'Copy'}>
        {copied ? <Check size={ICON} /> : <Copy size={ICON} />}
      </button>
      {canRegenerate && (
        <button type="button" onClick={() => onRegenerate(index)} className="cc-icon-btn" aria-label="Regenerate response" title="Regenerate">
          <RotateCcw size={ICON} />
        </button>
      )}
      {canSpeak && (
        <button
          type="button"
          onClick={handleSpeak}
          className="cc-icon-btn"
          data-active={speaking}
          aria-pressed={speaking}
          aria-label={speaking ? 'Stop reading aloud' : 'Read response aloud'}
          title={speaking ? 'Stop reading' : 'Read aloud'}
        >
          {speaking ? <Square size={15} fill="currentColor" /> : <Volume2 size={ICON} />}
        </button>
      )}

      <button
        ref={moreButtonRef}
        type="button"
        onClick={openMore}
        className="cc-icon-btn"
        aria-haspopup="menu"
        aria-expanded={moreOpen}
        aria-label="More actions"
        title="More"
      >
        <MoreHorizontal size={ICON} />
      </button>
      <FloatingMenu anchorRef={moreButtonRef} open={moreOpen} onClose={() => setMoreOpen(false)} label="More response actions" align="start">
        {moreView === 'main' ? (
          <>
            <button type="button" role="menuitem" className="cc-menu-item" onClick={handleShare}>
              <Share2 size={16} aria-hidden="true" /> Share response
            </button>
            <button type="button" role="menuitem" className="cc-menu-item" onClick={handleDownload}>
              <Download size={16} aria-hidden="true" /> Download as Markdown
            </button>
            <button type="button" role="menuitem" className="cc-menu-item" onClick={handleBookmark}>
              <Bookmark size={16} fill={bookmarked ? 'currentColor' : 'none'} aria-hidden="true" />
              {bookmarked ? 'Remove bookmark' : 'Bookmark this response'}
            </button>
            {canRegenerate && (
              <button type="button" role="menuitem" className="cc-menu-item" onClick={() => { setMoreOpen(false); onRegenerate(index); }}>
                <RotateCcw size={16} aria-hidden="true" /> Regenerate response
              </button>
            )}
            <button type="button" role="menuitem" className="cc-menu-item" onClick={() => setMoreView('report')} disabled={reported}>
              <Flag size={16} fill={reported ? 'currentColor' : 'none'} aria-hidden="true" />
              {reported ? 'Reported' : 'Report response'}
            </button>
          </>
        ) : (
          <>
            <button type="button" role="menuitem" className="cc-menu-item cc-menu-back" onClick={() => setMoreView('main')}>
              <ArrowLeft size={16} aria-hidden="true" /> Why are you reporting this?
            </button>
            {REPORT_REASONS.map(reason => (
              <button key={reason} type="button" role="menuitem" className="cc-menu-item" onClick={() => handleReport(reason)}>
                {reason}
              </button>
            ))}
          </>
        )}
      </FloatingMenu>

      {meta && <span className="cc-actions-meta">{meta}</span>}
    </div>
  );
}
