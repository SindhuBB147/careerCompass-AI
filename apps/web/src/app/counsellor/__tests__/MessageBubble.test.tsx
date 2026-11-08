import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { MessageBubble } from '../components/MessageBubble';
import type { ChatMessage } from '../../../hooks/useAiCounsellorChat';

vi.mock('../components/CitationCard', () => ({ CitationCard: () => null }));
vi.mock('../components/SuggestedQuestions', () => ({ SuggestedQuestions: () => null }));
vi.mock('../components/QuickActions', () => ({ QuickActions: () => null }));
vi.mock('../components/MessageActions', () => ({ MessageActions: () => null }));
vi.mock('../components/TypingIndicator', () => ({ TypingIndicator: () => <span>Loading response</span> }));
vi.mock('../components/CollegeResultCard', () => ({ CollegeResultCard: () => null }));
vi.mock('../components/ScholarshipResultCard', () => ({ ScholarshipResultCard: () => null }));
vi.mock('../components/StructuredCitationCard', () => ({ StructuredCitationCard: () => null }));

const base: Pick<ChatMessage, 'sourcesCited' | 'suggestedQuestions' | 'relatedColleges' | 'actionButtons'> = {
  sourcesCited: [], suggestedQuestions: [], relatedColleges: [], actionButtons: [],
};

describe('AI Counsellor message bubbles', () => {
  it('renders user text in a right-aligned user bubble with its time', () => {
    const message: ChatMessage = { ...base, role: 'user', content: 'My question', timestamp: '2026-11-08T05:10:00.000Z' };
    const { container } = render(<MessageBubble message={message} index={0} sessionId="s1" onPickSuggestion={vi.fn()} onFeedback={vi.fn()} onRegenerate={vi.fn()} />);
    const bubble = screen.getByText('My question').closest('.cc-bubble');
    expect(bubble).toHaveAttribute('data-role', 'user');
    expect(container.querySelector('.cc-msg')).toHaveAttribute('data-role', 'user');
    expect(bubble?.querySelector('time.cc-bubble-time')).toHaveAttribute('dateTime', '2026-11-08T05:10:00.000Z');
  });

  it('shows the files sent with a user message as read-only chips', () => {
    const message: ChatMessage = {
      ...base, role: 'user', content: 'summarise my attached marks card',
      attachments: [{ attachmentId: 'att_1', filename: 'marks-card.pdf', kind: 'pdf', sizeBytes: 250_000 }],
    };
    render(<MessageBubble message={message} index={0} sessionId="s1" onPickSuggestion={vi.fn()} onFeedback={vi.fn()} onRegenerate={vi.fn()} />);
    const list = screen.getByRole('list', { name: /files sent with this message/i });
    expect(list).toHaveTextContent('marks-card.pdf');
    expect(list).toHaveTextContent('244 KB');
    expect(list.querySelector('.cc-attachment-chip')).toHaveAttribute('data-state', 'sent');
    expect(screen.queryByRole('button', { name: /remove/i })).not.toBeInTheDocument();
  });

  it('renders assistant text in an assistant bubble with the AI avatar and shows its loading state', () => {
    const message: ChatMessage = { ...base, role: 'assistant', content: 'Helpful answer', streaming: true };
    const { container } = render(<MessageBubble message={message} index={1} sessionId="s1" onPickSuggestion={vi.fn()} onFeedback={vi.fn()} onRegenerate={vi.fn()} />);
    const bubble = screen.getByText('Helpful answer').closest('.cc-bubble');
    expect(bubble).toHaveAttribute('data-role', 'assistant');
    expect(container.querySelector('.cc-avatar-ai')).toBeInTheDocument();
    expect(screen.getByText('Loading response')).toBeInTheDocument();
  });

  it('renders assistant headings, lists, tables and links from markdown', () => {
    const message: ChatMessage = {
      ...base,
      role: 'assistant',
      content: '## Verified cutoff records\n- **RVCE** CSE\n\n| Round | Closing rank |\n|---|---|\n| R1 | 242 |\n\nSee [KEA](https://cetonline.karnataka.gov.in).',
    };
    render(<MessageBubble message={message} index={1} sessionId="s1" onPickSuggestion={vi.fn()} onFeedback={vi.fn()} onRegenerate={vi.fn()} />);
    expect(screen.getByRole('heading', { name: 'Verified cutoff records' })).toBeInTheDocument();
    expect(screen.getByRole('listitem')).toHaveTextContent('RVCE CSE');
    expect(screen.getByRole('columnheader', { name: 'Closing rank' })).toBeInTheDocument();
    expect(screen.getByRole('cell', { name: '242' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'KEA' })).toHaveAttribute('href', 'https://cetonline.karnataka.gov.in');
  });
});
