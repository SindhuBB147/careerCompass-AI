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
  it('renders user text in a white on indigo bubble', () => {
    const message: ChatMessage = { ...base, role: 'user', content: 'My question' };
    render(<MessageBubble message={message} index={0} sessionId="s1" onPickSuggestion={vi.fn()} onFeedback={vi.fn()} onRegenerate={vi.fn()} />);
    const bubble = screen.getByText('My question').closest('[data-role="user"]');
    expect(bubble).toHaveStyle({ backgroundColor: '#2563EB', color: '#FFFFFF' });
  });

  it('renders assistant text in a charcoal bubble and shows its loading state', () => {
    const message: ChatMessage = { ...base, role: 'assistant', content: 'Helpful answer', streaming: true };
    render(<MessageBubble message={message} index={1} sessionId="s1" onPickSuggestion={vi.fn()} onFeedback={vi.fn()} onRegenerate={vi.fn()} />);
    const bubble = screen.getByText('Helpful answer').closest('[data-role="assistant"]');
    expect(bubble).toHaveStyle({ backgroundColor: '#252A32', color: '#FFFFFF' });
    expect(screen.getByText('Loading response')).toBeInTheDocument();
  });
});
