import { act, renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { apiClient } from '../../lib/api-client';
import { useAiCounsellorChat } from '../useAiCounsellorChat';

vi.mock('../../lib/api-client', () => ({
  apiClient: {
    get: vi.fn().mockResolvedValue({ sessions: [] }),
    post: vi.fn().mockResolvedValue({ sessionId: 'session-demo' }),
    del: vi.fn(),
  },
  ApiError: class ApiError extends Error {
    constructor(message: string) { super(message); this.name = 'ApiError'; }
  },
}));

function doneFrame(content: string) {
  return `data: ${JSON.stringify({ delta: content })}\n\nevent: done\ndata: ${JSON.stringify({
    content, provider: 'fallback', sourcesCited: [], suggestedQuestions: [], relatedColleges: [], actionButtons: [],
  })}\n\n`;
}

describe('useAiCounsellorChat', () => {
  beforeEach(() => {
    vi.mocked(apiClient.get).mockResolvedValue({ sessions: [] } as never);
    vi.mocked(apiClient.post).mockResolvedValue({ sessionId: 'session-demo' } as never);
  });

  afterEach(() => vi.unstubAllGlobals());

  it('sends multiple turns and keeps user and counselor messages in order', async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(new Response(doneFrame('First answer'), { status: 200 }))
      .mockResolvedValueOnce(new Response(doneFrame('Second answer'), { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
    const { result } = renderHook(() => useAiCounsellorChat('token'));

    await act(async () => { await result.current.sendMessage('Explain KCET.'); });
    await act(async () => { await result.current.sendMessage('What about COMEDK?'); });

    expect(result.current.messages.map(message => [message.role, message.content])).toEqual([
      ['user', 'Explain KCET.'], ['assistant', 'First answer'],
      ['user', 'What about COMEDK?'], ['assistant', 'Second answer'],
    ]);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('ignores empty questions and clears the current chat view', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    const { result } = renderHook(() => useAiCounsellorChat('token'));

    await act(async () => { await result.current.sendMessage('   '); });
    expect(fetchMock).not.toHaveBeenCalled();

    await act(async () => { result.current.startNewSession(); });
    expect(result.current.sessionId).toBeNull();
    expect(result.current.messages).toEqual([]);
  });

  it('shows a useful API error instead of leaving a permanent loading bubble', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(
      JSON.stringify({ error: { message: 'The AI Counsellor is temporarily unavailable. Please try again shortly.' } }),
      { status: 503, headers: { 'Content-Type': 'application/json' } },
    )));
    const { result } = renderHook(() => useAiCounsellorChat('token'));

    await act(async () => { await result.current.sendMessage('Explain KCET.'); });
    await waitFor(() => expect(result.current.error).toMatch(/temporarily unavailable/i));
    expect(result.current.loading).toBe(false);
    expect(result.current.messages.filter(message => message.streaming)).toHaveLength(0);
  });
});
