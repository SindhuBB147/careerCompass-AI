'use client';

import { AlertCircle, Compass, User } from 'lucide-react';
import { renderMarkdown } from '../../../lib/markdown';
import type { ChatMessage } from '../../../hooks/useAiCounsellorChat';
import { CitationCard } from './CitationCard';
import { SuggestedQuestions } from './SuggestedQuestions';
import { QuickActions } from './QuickActions';
import { MessageActions } from './MessageActions';
import { TypingIndicator } from './TypingIndicator';
import { CollegeResultCard } from './CollegeResultCard';
import { ScholarshipResultCard } from './ScholarshipResultCard';
import { StructuredCitationCard } from './StructuredCitationCard';
import { AttachmentChip } from './AttachmentChip';
import { ResultBlocks, type BlockActions } from '../blocks/ResultBlocks';

const STRUCTURED_CARD_TYPES = ['prediction', 'financial', 'roadmap', 'cutoff', 'document', 'exam'];

export const PROVIDER_LABELS: Record<string, string> = {
  openai: 'OpenAI', azure_openai: 'Azure OpenAI', gemini: 'Gemini', ollama: 'Ollama',
  fallback: 'Guidance mode', 'careercompass-data': 'Verified data only',
};

const NOOP_ACTIONS: BlockActions = { ask: () => undefined, saveProfile: async () => undefined, openProfile: () => undefined };

interface Props {
  message: ChatMessage;
  index: number;
  sessionId: string | null;
  onPickSuggestion: (q: string) => void;
  onFeedback: (index: number, rating: 'up' | 'down', comment?: string) => void;
  onRegenerate: (index: number) => void;
  /** Latest answer in the conversation: shows follow-ups, regenerate and interactive cards. */
  isLatest?: boolean;
  /** Disables follow-up actions while another answer is generating. */
  busy?: boolean;
  blockActions?: BlockActions;
}

function formatTime(iso?: string): string {
  if (!iso) return '';
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? '' : date.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
}

export function MessageBubble({
  message, index, sessionId, onPickSuggestion, onFeedback, onRegenerate, isLatest = false, busy = false, blockActions = NOOP_ACTIONS,
}: Props) {
  const isUser = message.role === 'user';
  const role = isUser ? 'user' : 'assistant';
  const time = message.streaming ? '' : formatTime(message.timestamp);
  const blocks = message.blocks ?? [];

  // Legacy citation cards, only for answers without structured blocks
  // (older conversations, or questions the data tools didn't handle).
  const showLegacyCards = !isUser && !message.streaming && blocks.length === 0;
  const collegeCitations = showLegacyCards ? message.sourcesCited.filter(c => c.sourceType === 'college').slice(0, 1) : [];
  const scholarshipCitations = showLegacyCards ? message.sourcesCited.filter(c => c.sourceType === 'scholarship').slice(0, 2) : [];
  const structuredCitations = showLegacyCards ? message.sourcesCited.filter(c => STRUCTURED_CARD_TYPES.includes(c.sourceType)).slice(0, 2) : [];

  const providerLabel = !isUser && message.provider ? (PROVIDER_LABELS[message.provider] ?? message.provider) : '';
  const assistantMeta = !isUser && (time || providerLabel || message.confidenceLevel) ? (
    <>
      {message.confidenceLevel && !message.degraded && (
        <span
          className="chat-confidence-badge"
          data-level={message.confidenceLevel}
          title={message.intent ? `Intent: ${message.intent.replace(/_/g, ' ')}` : undefined}
        >
          {message.confidenceLevel} confidence
        </span>
      )}
      {(time || providerLabel) && (
        <span>
          {time && <time dateTime={message.timestamp}>{time}</time>}
          {time && providerLabel && ' · '}
          {providerLabel && (
            <span title={message.degraded ? 'Written from verified CareerCompass data without an AI model' : undefined}>{providerLabel}</span>
          )}
        </span>
      )}
    </>
  ) : null;

  if (isUser) {
    return (
      <div className="cc-msg" data-role="user" data-failed={message.failed || undefined}>
        <div className="cc-bubble" data-role="user">
          {message.attachments && message.attachments.length > 0 && (
            <ul className="cc-msg-attachments" aria-label="Files sent with this message">
              {message.attachments.map(a => (
                <li key={a.attachmentId}>
                  <AttachmentChip filename={a.filename} sizeBytes={a.sizeBytes} state="sent" />
                </li>
              ))}
            </ul>
          )}
          <div className="chat-markdown">{renderMarkdown(message.content)}</div>
          {time && <time className="cc-bubble-time" dateTime={message.timestamp}>{time}</time>}
          {message.failed && (
            <span className="cc-msg-failed"><AlertCircle size={13} aria-hidden="true" /> Not answered</span>
          )}
        </div>
        <div className="cc-avatar" aria-hidden="true">
          <User size={18} strokeWidth={1.75} />
        </div>
      </div>
    );
  }

  const waiting = message.streaming && !message.content;
  return (
    <div className="cc-msg" data-role="assistant">
      <div className="cc-avatar cc-avatar-ai" aria-hidden="true">
        <Compass size={18} strokeWidth={1.8} />
      </div>

      <div className="cc-bubble" data-role="assistant">
        <div className="cc-msg-head">
          <span className="cc-msg-name">CareerCompass Counsellor</span>
        </div>

        {waiting ? (
          <TypingIndicator statusIndex={blocks.length ? 2 : 0} />
        ) : (
          <div className="chat-markdown">{renderMarkdown(message.content, { extended: true })}</div>
        )}

        {message.streaming && message.content && (
          <div className="cc-bubble-streaming">
            <TypingIndicator statusIndex={3} />
          </div>
        )}

        <ResultBlocks blocks={blocks} actions={blockActions} interactive={isLatest && !message.streaming} />

        {collegeCitations.map(c => <CollegeResultCard key={c.sourceId} collegeId={c.sourceId} />)}
        {scholarshipCitations.map(c => <ScholarshipResultCard key={c.sourceId} scholarshipId={c.sourceId} />)}
        {structuredCitations.map(c => <StructuredCitationCard key={c.sourceId} citation={c} />)}

        {!message.streaming && <CitationCard citations={message.sourcesCited} />}

        {!message.streaming && isLatest && !busy && (
          <SuggestedQuestions questions={message.suggestedQuestions} onPick={onPickSuggestion} />
        )}
        {!message.streaming && isLatest && blocks.length === 0 && <QuickActions actions={message.actionButtons} />}

        {!message.streaming && (
          <MessageActions
            message={message}
            index={index}
            sessionId={sessionId}
            onFeedback={onFeedback}
            onRegenerate={onRegenerate}
            canRegenerate={isLatest && !busy}
            meta={assistantMeta}
          />
        )}
      </div>
    </div>
  );
}
