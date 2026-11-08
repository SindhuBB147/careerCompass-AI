import { act, renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { apiClient } from '../../lib/api-client';
import { useAiCounsellorChat } from '../useAiCounsellorChat';

vi.mock('../../lib/api-client', () => ({
  apiClient: {
    get: vi.fn().mockResolvedValue({ sessions: [] }),
    post: vi.fn().mockResolvedValue({ sessionId: 'session-demo' }),
    del: vi.fn(),
    postForm: vi.fn(),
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

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.mocked(apiClient.post).mockClear();
    vi.mocked(apiClient.postForm).mockReset();
    vi.mocked(apiClient.del).mockReset();
  });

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

  describe('attachments', () => {
    const summary = {
      attachmentId: 'att_0123456789abcdef01234567', filename: 'marks-card.pdf', kind: 'pdf', sizeBytes: 2048,
      mimeType: 'application/pdf', pageCount: 1, charCount: 120, truncated: false, sent: false,
    };

    it('creates the conversation once for files picked together in a new chat, then uploads each to it', async () => {
      let resolveSession!: (v: { sessionId: string }) => void;
      vi.mocked(apiClient.post).mockReturnValueOnce(new Promise(res => { resolveSession = res; }) as never);
      vi.mocked(apiClient.postForm).mockResolvedValue(summary as never);
      const { result } = renderHook(() => useAiCounsellorChat('token'));

      let uploads!: Promise<unknown[]>;
      act(() => {
        uploads = Promise.all([
          result.current.uploadAttachment(new File(['a'], 'a.pdf')),
          result.current.uploadAttachment(new File(['b'], 'b.pdf')),
        ]);
      });
      await act(async () => { resolveSession({ sessionId: 'sess-new' }); await uploads; });

      expect(apiClient.post).toHaveBeenCalledTimes(1);
      expect(apiClient.post).toHaveBeenCalledWith('/ai-counsellor/sessions', {}, 'token');
      expect(apiClient.postForm).toHaveBeenCalledTimes(2);
      const [path, form, token] = vi.mocked(apiClient.postForm).mock.calls[0];
      expect(path).toBe('/ai-counsellor/sessions/sess-new/attachments');
      expect((form as FormData).get('file')).toBeInstanceOf(File);
      expect(token).toBe('token');
      expect(await uploads).toEqual([{ ...summary, sessionId: 'sess-new' }, { ...summary, sessionId: 'sess-new' }]);
      expect(result.current.sessionId).toBe('sess-new');
    });

    it('sends attachment ids with the question and shows the files on the user message', async () => {
      const fetchMock = vi.fn().mockResolvedValue(new Response(doneFrame('Quoted from your file'), { status: 200 }));
      vi.stubGlobal('fetch', fetchMock);
      const { result } = renderHook(() => useAiCounsellorChat('token'));

      await act(async () => {
        await result.current.sendMessage('summarise my attached marks card', [{ ...summary, sessionId: 'session-demo' } as never]);
      });

      const body = JSON.parse(fetchMock.mock.calls[0][1].body);
      expect(body).toEqual({ content: 'summarise my attached marks card', attachmentIds: ['att_0123456789abcdef01234567'] });
      expect(result.current.messages[0].attachments).toEqual([
        { attachmentId: 'att_0123456789abcdef01234567', filename: 'marks-card.pdf', kind: 'pdf', sizeBytes: 2048 },
      ]);
    });

    it('omits attachmentIds for plain questions', async () => {
      const fetchMock = vi.fn().mockResolvedValue(new Response(doneFrame('ok'), { status: 200 }));
      vi.stubGlobal('fetch', fetchMock);
      const { result } = renderHook(() => useAiCounsellorChat('token'));
      await act(async () => { await result.current.sendMessage('Explain KCET.'); });
      expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toEqual({ content: 'Explain KCET.' });
      expect(result.current.messages[0]).not.toHaveProperty('attachments');
    });

    it('keeps attachment labels when reloading a conversation', async () => {
      vi.mocked(apiClient.get).mockResolvedValueOnce({
        messages: [
          { role: 'user', content: 'summarise my file', timestamp: '2026-11-08T05:00:00Z', attachments: [{ attachmentId: 'att_x', filename: 'm.pdf', kind: 'pdf', sizeBytes: 9 }] },
          { role: 'assistant', content: 'Quoted', sourcesCited: [] },
        ],
      } as never);
      const { result } = renderHook(() => useAiCounsellorChat('token'));
      await act(async () => { await result.current.loadSession('sess-9'); });
      expect(result.current.messages[0].attachments).toEqual([{ attachmentId: 'att_x', filename: 'm.pdf', kind: 'pdf', sizeBytes: 9 }]);
    });

    it('deletes a removed attachment from the conversation it was uploaded to', async () => {
      vi.mocked(apiClient.del).mockResolvedValue(undefined as never);
      const { result } = renderHook(() => useAiCounsellorChat('token'));
      await act(async () => { await result.current.removeAttachment({ attachmentId: 'att_y', sessionId: 'sess-2' }); });
      expect(apiClient.del).toHaveBeenCalledWith('/ai-counsellor/sessions/sess-2/attachments/att_y', 'token');
    });
  });
});
