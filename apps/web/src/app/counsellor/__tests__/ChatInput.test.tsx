import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { ChatInput } from '../components/ChatInput';

vi.mock('../../../hooks/useSpeechRecognition', () => ({
  useSpeechRecognition: () => ({ listening: false, speechSupported: false, toggleListening: vi.fn() }),
}));

describe('Counsellor ChatInput', () => {
  it('sends a non-empty question on Enter', () => {
    const onSend = vi.fn();
    render(<ChatInput onSend={onSend} disabled={false} onStop={vi.fn()} />);
    const input = screen.getByRole('textbox', { name: /message the ai counsellor/i });
    fireEvent.change(input, { target: { value: '  Explain KCET.  ' } });
    fireEvent.keyDown(input, { key: 'Enter', code: 'Enter' });
    expect(onSend).toHaveBeenCalledWith('Explain KCET.', []);
  });

  it('does not send whitespace-only messages', () => {
    const onSend = vi.fn();
    render(<ChatInput onSend={onSend} disabled={false} onStop={vi.fn()} />);
    const input = screen.getByRole('textbox', { name: /message the ai counsellor/i });
    fireEvent.change(input, { target: { value: '   ' } });
    fireEvent.keyDown(input, { key: 'Enter', code: 'Enter' });
    expect(onSend).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: /send message/i })).toBeDisabled();
  });

  it('uses the contrast-aware composer and sends through the existing button handler', () => {
    const onSend = vi.fn();
    const { container } = render(<ChatInput onSend={onSend} disabled={false} onStop={vi.fn()} />);
    const input = screen.getByRole('textbox', { name: /message the ai counsellor/i });
    expect(input).toHaveClass('chat-input-textarea');
    expect(container.querySelector('.chat-input-shell')).toBeInTheDocument();
    fireEvent.change(input, { target: { value: 'I would like help comparing engineering branches.' } });
    const send = screen.getByRole('button', { name: /send message/i });
    expect(send).toBeEnabled();
    fireEvent.click(send);
    expect(onSend).toHaveBeenCalledWith('I would like help comparing engineering branches.', []);
  });
});
