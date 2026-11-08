import { EventEmitter } from 'events';
import { CounsellorService, snippetAround, titleFromQuestion } from '../../src/modules/counsellor/services/counsellor.service';
import { DomainException } from '../../src/common/filters/domain.exception';

function chainable(resolvedValue: unknown, calls: Record<string, unknown[]> = {}) {
  const handler: ProxyHandler<any> = {
    get(_target, prop: string) {
      if (prop === 'exec') return () => Promise.resolve(resolvedValue);
      if (prop === 'then' || prop === 'catch') return undefined;
      return (...args: unknown[]) => { calls[prop] = args; return proxy; };
    },
  };
  const proxy = new Proxy({}, handler);
  return proxy;
}

function conversation(messages: any[] = []) {
  return {
    userId: 'u1', sessionId: 's1', title: undefined, titleCustomized: false, messages, status: 'active',
    flaggedForReview: false, save: jest.fn().mockResolvedValue(true),
  };
}

/** Minimal Express response that records SSE writes. */
function fakeRes() {
  const res: any = new EventEmitter();
  res.headersSent = false;
  res.writableEnded = false;
  res.writes = [] as string[];
  res.setHeader = jest.fn(() => { res.headersSent = true; });
  res.write = jest.fn((chunk: string) => { res.writes.push(chunk); return true; });
  res.end = jest.fn(() => { res.writableEnded = true; });
  return res;
}

const toolResult = {
  intent: 'college_prediction',
  slots: { branches: [{ short: 'CSE' }], exam: 'KCET', rank: 5000, sources: {} },
  blocks: [{ type: 'college_predictions', rows: [], source: 'KEA KCET 2023 Round 3 closing ranks (verified records)' }],
  contextItems: [
    { type: 'tool_summary', id: 'tool-college_prediction', title: 'CareerCompass answer', content: '## Colleges for KCET rank 5,000' },
    { type: 'tool_result', id: 'predictions', title: 'Verified', content: 'rows' },
  ],
  summary: '## Colleges for KCET rank 5,000',
  followUps: ['Compare the top 3 colleges', 'Which scholarships am I eligible for?'],
};

const ragResponse = {
  answer: 'Here are colleges [S2].', reasoning: '', intent: 'admissions', confidence_score: 0.8, confidence_level: 'high',
  low_confidence: false, sources_cited: [], suggested_questions: ['Which scholarships am I eligible for?', 'What is ROI?'],
  related_colleges: [], action_buttons: [], provider: 'gemini', model: 'gemini-x', degraded: false,
};

describe('CounsellorService with data tools', () => {
  let convModel: any;
  let feedbackModel: any;
  let contextAggregator: any;
  let aiServiceClient: any;
  let attachments: any;
  let tools: any;
  let profiles: any;
  let userRepo: any;
  let service: CounsellorService;

  beforeEach(() => {
    convModel = {
      findOne: jest.fn(), find: jest.fn(), create: jest.fn(), deleteOne: jest.fn(), deleteMany: jest.fn(),
      findOneAndUpdate: jest.fn(), updateOne: jest.fn().mockReturnValue(chainable({})),
    };
    feedbackModel = { findOneAndUpdate: jest.fn().mockReturnValue(chainable({})) };
    contextAggregator = { gather: jest.fn().mockResolvedValue({ studentContext: {}, structuredContext: [{ type: 'college', id: 'c1', title: 'RVCE', content: '…' }] }) };
    aiServiceClient = { query: jest.fn(), streamQuery: jest.fn(), health: jest.fn(), getLlmProviderSettings: jest.fn() };
    attachments = {
      attachToMessage: jest.fn().mockResolvedValue([]), contextSources: jest.fn().mockResolvedValue([]),
      deleteForSession: jest.fn(), deleteAllForUser: jest.fn().mockResolvedValue(undefined),
    };
    tools = { run: jest.fn().mockResolvedValue(toolResult) };
    profiles = { toProfileSlots: jest.fn().mockReturnValue({ exam: 'KCET' }) };
    userRepo = { findById: jest.fn().mockResolvedValue({ _id: 'u1' }) };
    service = new CounsellorService(
      convModel, { create: jest.fn().mockResolvedValue(true) } as any, feedbackModel, contextAggregator,
      { extractAndMerge: jest.fn().mockResolvedValue({ examCode: 'KCET' }) } as any, aiServiceClient, attachments, tools, profiles, userRepo,
    );
  });

  it('puts verified tool results first in the prompt, fills facts from the conversation and stores the cards', async () => {
    const conv = conversation([
      { role: 'user', content: 'I got 5000 rank in KCET' },
      { role: 'assistant', content: 'ok', blocks: [{ type: 'notice' }] },
    ]);
    convModel.findOne.mockReturnValue(chainable(conv));
    aiServiceClient.query.mockResolvedValue(ragResponse);

    const msg = await service.sendMessage('u1', 's1', 'Suggest colleges for CSE');

    expect(tools.run).toHaveBeenCalledWith(expect.objectContaining({
      query: 'Suggest colleges for CSE',
      previousUserMessages: ['I got 5000 rank in KCET'],
      previousBlocks: [[{ type: 'notice' }]],
      profile: { exam: 'KCET' },
      memory: { examCode: 'KCET' },
    }));
    const payload = aiServiceClient.query.mock.calls[0][0];
    expect(payload.structured_context.map((i: any) => i.type)).toEqual(['tool_summary', 'tool_result', 'college']);
    expect(payload.student_context).toMatchObject({ examCode: 'KCET', rank: 5000, preferredBranch: 'CSE' });
    expect(msg.blocks).toEqual(toolResult.blocks);
    // A tool-handled answer keeps only the tool's data-aware follow-ups.
    expect(msg.suggestedQuestions).toEqual(['Compare the top 3 colleges', 'Which scholarships am I eligible for?']);
    expect(conv.messages[conv.messages.length - 1]).toMatchObject({ role: 'assistant', blocks: toolResult.blocks, degraded: false });
    expect(conv.title).toBe('Suggest colleges for CSE');
  });

  it('answers from verified records alone when the AI service is down, and says so', async () => {
    const conv = conversation();
    convModel.findOne.mockReturnValue(chainable(conv));
    aiServiceClient.query.mockRejectedValue(new DomainException('AI_SERVICE_UNAVAILABLE', 'down', 503));

    const msg = await service.sendMessage('u1', 's1', 'KCET rank 5000 colleges');

    expect(msg.provider).toBe('careercompass-data');
    expect(msg.degraded).toBe(true);
    expect(msg.content).toMatch(/^## Colleges for KCET rank 5,000/);
    expect(msg.content).toMatch(/AI model is unavailable/);
    expect(msg.sourcesCited[0]).toMatchObject({ sourceType: 'verified_records', title: expect.stringMatching(/KEA KCET 2023/) });
    expect(conv.save).toHaveBeenCalled();
  });

  it('still surfaces the outage when no tool could answer the question', async () => {
    convModel.findOne.mockReturnValue(chainable(conversation()));
    tools.run.mockResolvedValue({ ...toolResult, blocks: [], contextItems: [], summary: undefined, followUps: [] });
    aiServiceClient.query.mockRejectedValue(new DomainException('AI_SERVICE_UNAVAILABLE', 'down', 503));
    await expect(service.sendMessage('u1', 's1', 'How do I prepare for interviews?')).rejects.toThrow('down');
  });

  it('streams the cards before the text and decorates the final frame', async () => {
    const conv = conversation();
    convModel.findOne.mockReturnValue(chainable(conv));
    const res = fakeRes();
    aiServiceClient.streamQuery.mockImplementation(async (_payload: any, _res: any, options: any) => {
      const decorated = options.decorateDone({ content: 'x', provider: 'fallback', suggestedQuestions: ['What is ROI?'] });
      expect(decorated).toMatchObject({ blocks: toolResult.blocks, degraded: true, suggestedQuestions: ['Compare the top 3 colleges', 'Which scholarships am I eligible for?'] });
      expect(options.preambleFrames[0]).toMatch(/^event: blocks\ndata: /);
      return { ...ragResponse, provider: 'fallback', degraded: true };
    });

    await service.sendMessageStream('u1', 's1', 'KCET rank 5000 colleges', res);

    const saved = conv.messages[conv.messages.length - 1];
    expect(saved).toMatchObject({ role: 'assistant', degraded: true, blocks: toolResult.blocks });
  });

  it('writes a complete data-only SSE answer when the AI service cannot be reached', async () => {
    const conv = conversation();
    convModel.findOne.mockReturnValue(chainable(conv));
    const res = fakeRes();
    aiServiceClient.streamQuery.mockRejectedValue(new DomainException('AI_SERVICE_UNAVAILABLE', 'down', 503));

    await service.sendMessageStream('u1', 's1', 'KCET rank 5000 colleges', res);

    const body = res.writes.join('');
    expect(body).toMatch(/event: blocks/);
    expect(body).toMatch(/"delta":"## Colleges for KCET rank 5,000/);
    expect(body).toMatch(/event: done\ndata: .*"provider":"careercompass-data"/);
    expect(res.end).toHaveBeenCalled();
  });

  it('regenerates by replacing the last answer, without adding another question', async () => {
    const conv = conversation([
      { role: 'user', content: 'KCET rank 5000 colleges', attachments: [] },
      { role: 'assistant', content: 'old answer' },
    ]);
    convModel.findOne.mockReturnValue(chainable(conv));
    aiServiceClient.streamQuery.mockResolvedValue(ragResponse);

    await service.sendMessageStream('u1', 's1', '', fakeRes(), undefined, { regenerate: true });

    expect(attachments.attachToMessage).not.toHaveBeenCalled();
    expect(aiServiceClient.streamQuery.mock.calls[0][0].query).toBe('KCET rank 5000 colleges');
    expect(conv.messages.map((m: any) => m.content)).toEqual(['KCET rank 5000 colleges', 'Here are colleges [S2].']);
  });

  it('refuses to regenerate when there is no question', async () => {
    convModel.findOne.mockReturnValue(chainable(conversation([])));
    await expect(service.sendMessageStream('u1', 's1', '', fakeRes(), undefined, { regenerate: true })).rejects.toThrow(/no question/);
  });

  describe('conversation management', () => {
    it('searches titles and message text for this user only, with a snippet', async () => {
      const calls: Record<string, unknown[]> = {};
      convModel.find.mockImplementation((filter: any) => {
        calls.filter = [filter];
        return chainable([{ sessionId: 's1', title: 'Admissions', status: 'active', pinned: true, startedAt: new Date(), messages: [{ content: 'The CSE closing rank at RVCE was 242 in round one.' }] }], calls);
      });
      const out = await service.listSessions('u1', 'closing rank (');
      const filter: any = calls.filter[0];
      expect(filter.userId).toBe('u1');
      expect(filter.$or[0].title.source).toBe('closing rank \\(');
      expect(calls.sort[0]).toEqual({ pinned: -1, lastMessageAt: -1, startedAt: -1 });
      expect(out[0]).toMatchObject({ sessionId: 's1', pinned: true });
      // The literal term isn't in the stored text, so the snippet falls back to its start.
      expect(out[0].matchSnippet).toBe('The CSE closing rank at RVCE was 242 in round one.');
    });

    it('renames (marking the title as custom) and pins only the owner\'s conversation', async () => {
      convModel.findOneAndUpdate.mockReturnValue(chainable({ sessionId: 's1', title: 'My plan', pinned: true, status: 'active', startedAt: new Date() }));
      const out = await service.updateSession('u1', 's1', { title: 'My plan', pinned: true });
      expect(convModel.findOneAndUpdate).toHaveBeenCalledWith(
        { sessionId: 's1', userId: 'u1' }, { $set: { title: 'My plan', titleCustomized: true, pinned: true } }, { new: true },
      );
      expect(out).toMatchObject({ title: 'My plan', pinned: true });
    });

    it('404s when renaming someone else\'s conversation', async () => {
      convModel.findOneAndUpdate.mockReturnValue(chainable(null));
      await expect(service.updateSession('u2', 's1', { title: 'x' })).rejects.toThrow(/not found/i);
    });

    it('rejects an empty update', async () => {
      await expect(service.updateSession('u1', 's1', {})).rejects.toThrow(/Nothing to update/);
    });

    it('clears all of this user\'s conversations and attachments', async () => {
      convModel.deleteMany.mockReturnValue(chainable({ deletedCount: 4 }));
      await expect(service.deleteAllSessions('u1')).resolves.toBe(4);
      expect(convModel.deleteMany).toHaveBeenCalledWith({ userId: 'u1' });
      expect(attachments.deleteAllForUser).toHaveBeenCalledWith('u1');
    });

    it('mirrors feedback onto the message so the thumb survives a reload', async () => {
      convModel.findOne.mockReturnValue(chainable(conversation([{ role: 'user' }, { role: 'assistant' }])));
      await service.submitFeedback('u1', { sessionId: 's1', messageIndex: 1, rating: 'down' });
      expect(convModel.updateOne).toHaveBeenCalledWith({ sessionId: 's1', userId: 'u1' }, { $set: { 'messages.1.feedback': 'down' } });
    });
  });

  describe('getStatus', () => {
    it('reports the AI service offline', async () => {
      aiServiceClient.health.mockRejectedValue(new Error('ECONNREFUSED'));
      await expect(service.getStatus()).resolves.toMatchObject({ aiService: 'offline', mode: 'data-only' });
    });

    it('reports guidance mode when the effective provider is the rule-based fallback', async () => {
      aiServiceClient.health.mockResolvedValue({ llm_provider: 'gemini' });
      aiServiceClient.getLlmProviderSettings.mockResolvedValue({ effective_provider: 'fallback' });
      const status = await service.getStatus();
      expect(status).toMatchObject({ aiService: 'online', mode: 'guidance', provider: 'fallback' });
      expect(status.message).toMatch(/GEMINI_API_KEY/);
    });

    it('reports the live model', async () => {
      aiServiceClient.health.mockResolvedValue({ llm_provider: 'openai' });
      aiServiceClient.getLlmProviderSettings.mockRejectedValue(new Error('no db'));
      await expect(service.getStatus()).resolves.toMatchObject({ mode: 'llm', provider: 'openai' });
    });
  });
});

describe('counsellor service helpers', () => {
  it('cuts a snippet around the first match', () => {
    expect(snippetAround('a'.repeat(100) + ' closing rank 242 ' + 'b'.repeat(100), 'closing rank', 10)).toBe('…aaaaaaaaa closing rank 242 bbbbb…');
  });

  it('titles a conversation from its first question at a word boundary', () => {
    expect(titleFromQuestion('Short question')).toBe('Short question');
    const long = titleFromQuestion('I got 5000 rank in KCET and I want to know which colleges I can get for computer science');
    expect(long.length).toBeLessThanOrEqual(61);
    expect(long.endsWith('…')).toBe(true);
  });
});
