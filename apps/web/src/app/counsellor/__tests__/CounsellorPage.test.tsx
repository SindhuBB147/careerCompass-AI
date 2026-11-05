import React from 'react';
import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import CounsellorPage from '../page';

Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', { configurable: true, value: vi.fn() });

vi.mock('next/link', () => ({ default: ({ children, ...props }: React.AnchorHTMLAttributes<HTMLAnchorElement>) => <a {...props}>{children}</a> }));
vi.mock('../../../contexts/UserAuthContext', () => ({
  useUserAuth: () => ({ accessToken: 'demo-token', isAuthenticated: true, isLoading: false }),
}));
vi.mock('../../../hooks/useAiCounsellorChat', () => ({
  useAiCounsellorChat: () => ({
    sessions: [], sessionId: null, messages: [], loading: false, error: null,
    loadSessions: vi.fn(), loadSession: vi.fn(), startNewSession: vi.fn(), sendMessage: vi.fn(),
    deleteSession: vi.fn(), submitFeedback: vi.fn(), stopGenerating: vi.fn(),
  }),
}));
vi.mock('../../../hooks/useSessionState', () => ({
  useSessionState: () => ({ state: null, hydrated: true, patch: vi.fn() }),
}));
vi.mock('../../../components/ui/ReportDownloadButton', () => ({ ReportDownloadButton: () => null }));
vi.mock('../components/ChatSidebar', () => ({ ChatSidebar: () => null }));
vi.mock('../components/MessageBubble', () => ({ MessageBubble: () => null }));
vi.mock('../components/ChatInput', () => ({ ChatInput: () => <div aria-label="chat input" /> }));

describe('AI Counsellor page', () => {
  it('opens an authenticated chat with a welcome message and clear-chat action', () => {
    render(<CounsellorPage />);
    expect(screen.getByRole('heading', { name: /careercompass ai counsellor/i })).toBeInTheDocument();
    expect(screen.getByText(/how can i help you with your career journey/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /clear conversation and start a new chat/i })).toBeInTheDocument();
    expect(screen.getByLabelText('chat input')).toBeInTheDocument();
  });
});
