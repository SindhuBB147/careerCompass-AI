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
    sessions: [], sessionsLoaded: true, sessionId: null, messages: [], loading: false, error: null, status: null,
    loadSessions: vi.fn(), loadSession: vi.fn(), loadStatus: vi.fn(), startNewSession: vi.fn(), sendMessage: vi.fn(),
    deleteSession: vi.fn(), submitFeedback: vi.fn(), stopGenerating: vi.fn(),
  }),
}));
vi.mock('../../../hooks/useCounsellorProfile', () => ({
  useCounsellorProfile: () => ({ profile: null, loading: false, load: vi.fn(), save: vi.fn() }),
}));
vi.mock('../../../hooks/useSessionState', () => ({
  useSessionState: () => ({ state: null, hydrated: true, patch: vi.fn() }),
}));
vi.mock('../../../components/ui/ReportDownloadButton', () => ({ ReportDownloadButton: () => null }));
vi.mock('../components/ChatSidebar', () => ({ ChatSidebar: () => null }));
vi.mock('../components/MessageBubble', () => ({ MessageBubble: () => null }));
vi.mock('../components/ChatInput', () => ({ ChatInput: () => <div aria-label="chat input" /> }));

describe('AI Counsellor page', () => {
  it('opens an authenticated chat workspace with a welcome message, message log and composer', () => {
    render(<CounsellorPage />);
    // Visually hidden page heading keeps the page titled for screen readers.
    expect(screen.getByRole('heading', { name: /careercompass ai counsellor/i })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: /how can i help with your admissions today/i })).toBeInTheDocument();
    // Quick actions start real workflows from the empty state.
    expect(screen.getByRole('button', { name: /check admission chances/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^profile$/i })).toBeInTheDocument();
    expect(screen.getByRole('log', { name: /conversation with the ai counsellor/i })).toBeInTheDocument();
    // Tablet/mobile top bar: open the conversation drawer, or start a new chat.
    expect(screen.getByRole('button', { name: /open conversation list/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /start a new chat/i })).toBeInTheDocument();
    expect(screen.getByLabelText('chat input')).toBeInTheDocument();
  });
});
