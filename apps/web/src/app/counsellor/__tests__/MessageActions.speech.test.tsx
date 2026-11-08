import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MessageActions } from '../components/MessageActions';
import { chunkForSpeech, toSpeechText } from '../speech';

const message = {
  role: 'assistant' as const,
  content: '## Verified cutoff records\n- **RVCE** CSE [S3]: R1 242\n\nSee [KEA](https://kea.kar.nic.in).',
  sourcesCited: [], suggestedQuestions: [], relatedColleges: [], actionButtons: [],
};

describe('toSpeechText / chunkForSpeech', () => {
  it('strips markdown, links and citation tags before reading aloud', () => {
    const text = toSpeechText(message.content);
    expect(text).toContain('Verified cutoff records');
    expect(text).toContain('RVCE CSE: R1 242');
    expect(text).toContain('See KEA.');
    expect(text).not.toMatch(/[#*[\]]|S3|https?:/);
  });

  it('splits long text into utterance-sized chunks', () => {
    const chunks = chunkForSpeech('One sentence here. '.repeat(30), 100);
    expect(chunks.length).toBeGreaterThan(1);
    chunks.forEach(c => expect(c.length).toBeLessThanOrEqual(100));
  });
});

describe('MessageActions text-to-speech', () => {
  const speak = vi.fn();
  const cancel = vi.fn();

  beforeEach(() => {
    class FakeUtterance { text: string; lang = ''; onend: (() => void) | null = null; onerror: (() => void) | null = null; constructor(t: string) { this.text = t; } }
    Object.defineProperty(window, 'speechSynthesis', { configurable: true, value: { speak, cancel } });
    Object.defineProperty(window, 'SpeechSynthesisUtterance', { configurable: true, value: FakeUtterance });
  });
  afterEach(() => {
    speak.mockReset();
    cancel.mockReset();
    delete (window as unknown as Record<string, unknown>).speechSynthesis;
    delete (window as unknown as Record<string, unknown>).SpeechSynthesisUtterance;
  });

  it('reads the response aloud and stops on a second click', () => {
    render(<MessageActions message={message} index={1} sessionId="s1" onFeedback={vi.fn()} onRegenerate={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: /read response aloud/i }));
    expect(speak).toHaveBeenCalled();
    const spoken = speak.mock.calls.map(([u]) => (u as { text: string }).text).join(' ');
    expect(spoken).toContain('RVCE CSE: R1 242');
    expect((speak.mock.calls[0][0] as { lang: string }).lang).toBe('en-IN');

    fireEvent.click(screen.getByRole('button', { name: /stop reading aloud/i }));
    expect(cancel).toHaveBeenCalled();
    expect(screen.getByRole('button', { name: /read response aloud/i })).toBeInTheDocument();
  });

  it('sends feedback, highlights the chosen thumb and lets the student change it', () => {
    const onFeedback = vi.fn();
    render(<MessageActions message={message} index={1} sessionId="s1" onFeedback={onFeedback} onRegenerate={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: /^helpful$/i }));
    expect(onFeedback).toHaveBeenCalledWith(1, 'up');
    expect(screen.getByRole('button', { name: /^helpful$/i })).toHaveAttribute('data-active', 'true');
    // Clicking the same thumb again doesn't resend.
    fireEvent.click(screen.getByRole('button', { name: /^helpful$/i }));
    expect(onFeedback).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole('button', { name: /not helpful/i }));
    expect(onFeedback).toHaveBeenLastCalledWith(1, 'down');
    expect(screen.getByRole('button', { name: /not helpful/i })).toHaveAttribute('data-active', 'true');
  });

  it('starts from the rating saved on the message', () => {
    render(<MessageActions message={{ ...message, feedback: 'down' }} index={1} sessionId="s1" onFeedback={vi.fn()} onRegenerate={vi.fn()} />);
    expect(screen.getByRole('button', { name: /not helpful/i })).toHaveAttribute('aria-pressed', 'true');
  });
});
