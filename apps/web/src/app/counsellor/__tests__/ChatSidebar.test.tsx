import React from 'react';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { ChatSidebar, formatSessionTime } from '../components/ChatSidebar';
import type { SessionSummary } from '../../../hooks/useAiCounsellorChat';

vi.mock('next/link', () => ({ default: ({ children, ...props }: React.AnchorHTMLAttributes<HTMLAnchorElement>) => <a {...props}>{children}</a> }));
vi.mock('../../../components/ui/ReportDownloadButton', () => ({
  ReportDownloadButton: () => <button type="button" aria-label="Download Conversation PDF" />,
}));

const sessions: SessionSummary[] = [
  { sessionId: 'a', title: 'Admission probability at RVCE', status: 'active', startedAt: '2026-11-08T05:00:00.000Z' },
  { sessionId: 'b', title: 'Best colleges for CSE', status: 'active', startedAt: '2026-11-07T05:00:00.000Z' },
];

function renderSidebar(overrides: Partial<React.ComponentProps<typeof ChatSidebar>> = {}) {
  const props: React.ComponentProps<typeof ChatSidebar> = {
    sessions,
    activeSessionId: 'a',
    onSelect: vi.fn(),
    onNewChat: vi.fn(),
    onDelete: vi.fn(),
    onClearAll: vi.fn().mockResolvedValue(undefined),
    mobileOpen: false,
    onCloseMobile: vi.fn(),
    ...overrides,
  };
  render(<ChatSidebar {...props} />);
  return props;
}

describe('formatSessionTime', () => {
  const now = new Date(2026, 10, 8, 15, 0);
  it('shows a time for today, "Yesterday", a short date this year, and a full date otherwise', () => {
    expect(formatSessionTime(new Date(2026, 10, 8, 10, 40).toISOString(), now)).toMatch(/10:40/);
    expect(formatSessionTime(new Date(2026, 10, 7, 9, 0).toISOString(), now)).toBe('Yesterday');
    expect(formatSessionTime(new Date(2026, 10, 6, 9, 0).toISOString(), now)).toMatch(/Nov/);
    expect(formatSessionTime(new Date(2025, 10, 6, 9, 0).toISOString(), now)).toMatch(/2025/);
    expect(formatSessionTime(undefined, now)).toBe('');
  });
});

describe('ChatSidebar', () => {
  it('marks the active conversation, filters by search and selects on click', () => {
    const props = renderSidebar();
    expect(screen.getByRole('button', { name: /^admission probability at rvce/i })).toHaveAttribute('aria-current', 'true');

    fireEvent.change(screen.getByLabelText(/search conversations/i), { target: { value: 'cse' } });
    expect(screen.queryByRole('button', { name: /^admission probability/i })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /^best colleges for cse/i }));
    expect(props.onSelect).toHaveBeenCalledWith('b');
  });

  it('opens the three-dot menu with pin, rename and delete', () => {
    const props = renderSidebar();
    fireEvent.click(screen.getByRole('button', { name: /options for best colleges for cse/i }));
    const menu = screen.getByRole('menu', { name: /conversation options/i });
    expect(within(menu).getByRole('menuitem', { name: /pin conversation/i })).toBeInTheDocument();
    expect(within(menu).getByRole('menuitem', { name: /rename conversation/i })).toBeInTheDocument();
    fireEvent.click(within(menu).getByRole('menuitem', { name: /delete conversation/i }));
    expect(props.onDelete).toHaveBeenCalledWith('b');
    expect(screen.queryByRole('menu')).toBeNull();
  });

  it('asks for confirmation before clearing all conversations', async () => {
    const props = renderSidebar();
    fireEvent.click(screen.getByRole('button', { name: /clear all/i }));
    expect(props.onClearAll).not.toHaveBeenCalled();
    expect(screen.getByText(/delete all 2 conversations/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /cancel/i }));
    expect(screen.queryByText(/delete all 2 conversations/i)).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: /clear all/i }));
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: /delete all/i })); });
    expect(props.onClearAll).toHaveBeenCalledTimes(1);
  });

  it('collapses and expands the conversation list', () => {
    renderSidebar();
    const toggle = screen.getByRole('button', { name: /collapse conversations/i });
    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    fireEvent.click(toggle);
    expect(screen.getByRole('button', { name: /expand conversations/i })).toHaveAttribute('aria-expanded', 'false');
    expect(screen.getByLabelText(/search conversations/i)).not.toBeVisible();
    // New Chat stays reachable while collapsed.
    expect(screen.getByRole('button', { name: /new chat/i })).toBeInTheDocument();
  });

  it('disables Clear All when there are no conversations', () => {
    renderSidebar({ sessions: [] });
    expect(screen.getByRole('button', { name: /clear all/i })).toBeDisabled();
    expect(screen.getByText(/no conversations yet/i)).toBeInTheDocument();
  });
});
