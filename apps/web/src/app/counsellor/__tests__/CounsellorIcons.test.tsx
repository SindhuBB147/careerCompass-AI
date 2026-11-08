import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { ChatSidebar } from '../components/ChatSidebar';
import { ChatInput } from '../components/ChatInput';
import { MessageActions } from '../components/MessageActions';
import { WelcomeScreen } from '../components/WelcomeScreen';
import { QuickActions } from '../components/QuickActions';

// Mock next/navigation
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn() }),
}));
vi.mock('../../../components/ui/ReportDownloadButton', () => ({
  ReportDownloadButton: () => <button type="button" aria-label="Download Conversation PDF" />,
}));

describe('AI Counsellor Icon Rendering', () => {
  it('renders ChatSidebar with search, new chat, history rows and the clear-all footer', () => {
    const { container } = render(
      <ChatSidebar
        sessions={[
          { sessionId: 's1', title: 'Test Session 1', status: 'active', startedAt: '2026-08-23' },
        ]}
        activeSessionId="s1"
        onSelect={vi.fn()}
        onNewChat={vi.fn()}
        onDelete={vi.fn()}
        mobileOpen={false}
      />
    );

    // Verify SVG icons exist in the rendered container
    const svgs = container.querySelectorAll('svg');
    expect(svgs.length).toBeGreaterThan(0);

    // Verify New Chat button renders icon + text
    expect(screen.getByRole('button', { name: /new chat/i })).toBeDefined();

    // Verify Search input
    expect(screen.getByLabelText(/search conversations/i)).toBeDefined();

    // Verify the history row, its options menu button and the footer actions
    expect(screen.getByRole('button', { name: /^test session 1/i })).toBeDefined();
    expect(screen.getByRole('button', { name: /options for test session 1/i })).toBeDefined();
    expect(screen.getByRole('button', { name: /clear all/i })).toBeDefined();
  });

  it('renders ChatInput with send, mic, and paperclip attachment icons', () => {
    const { container } = render(
      <ChatInput onSend={vi.fn()} disabled={false} onStop={vi.fn()} />
    );

    // Verify paperclip attachment button
    expect(screen.getByLabelText(/attach document/i)).toBeDefined();

    // Verify send button
    expect(screen.getByLabelText(/send message/i)).toBeDefined();

    // Verify SVGs are present
    const svgs = container.querySelectorAll('svg');
    expect(svgs.length).toBeGreaterThan(0);
  });

  it('renders MessageActions with feedback and copy, and share/download/bookmark/regenerate/report in the more menu', () => {
    const mockMessage = {
      role: 'assistant' as const,
      content: 'Hello, this is a test response.',
      sourcesCited: [],
      suggestedQuestions: [],
      relatedColleges: [],
      actionButtons: [],
    };

    const { container } = render(
      <MessageActions
        message={mockMessage}
        index={0}
        sessionId="s1"
        onFeedback={vi.fn()}
        onRegenerate={vi.fn()}
        canRegenerate
      />
    );

    expect(screen.getByLabelText(/^Helpful$/i)).toBeDefined();
    expect(screen.getByLabelText(/not helpful/i)).toBeDefined();
    expect(screen.getByLabelText(/copy/i)).toBeDefined();
    expect(screen.getByRole('button', { name: /regenerate response/i })).toBeDefined();

    // Like, dislike, copy, regenerate and "more" (jsdom has no speechSynthesis, so no speaker button)
    expect(container.querySelectorAll('svg').length).toBe(5);

    fireEvent.click(screen.getByRole('button', { name: /more actions/i }));
    expect(screen.getByRole('menuitem', { name: /share/i })).toBeDefined();
    expect(screen.getByRole('menuitem', { name: /download/i })).toBeDefined();
    expect(screen.getByRole('menuitem', { name: /bookmark/i })).toBeDefined();
    expect(screen.getByRole('menuitem', { name: /regenerate/i })).toBeDefined();
    expect(screen.getByRole('menuitem', { name: /report/i })).toBeDefined();
  });

  it('renders WelcomeScreen with the seven quick-action icons', () => {
    const { container } = render(<WelcomeScreen onPick={vi.fn()} />);

    expect(screen.getByRole('button', { name: /check admission chances/i })).toBeDefined();
    expect(screen.getByRole('button', { name: /build career roadmap/i })).toBeDefined();

    const svgs = container.querySelectorAll('svg');
    expect(svgs.length).toBe(8); // 1 compass mark + 7 quick-action icons
  });

  it('renders QuickActions with action icons', () => {
    const actions = [
      { label: 'Compare Colleges', action: 'compare_colleges', params: {} },
      { label: 'Predict Admission', action: 'predict_admission', params: {} },
    ];

    const { container } = render(<QuickActions actions={actions} />);

    expect(screen.getByRole('button', { name: /compare colleges/i })).toBeDefined();
    expect(screen.getByRole('button', { name: /predict admission/i })).toBeDefined();

    const svgs = container.querySelectorAll('svg');
    expect(svgs.length).toBe(2);
  });
});
