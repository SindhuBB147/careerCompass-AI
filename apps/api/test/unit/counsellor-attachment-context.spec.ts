import {
  ATTACHMENT_EXCERPT_CHARS, buildAttachmentContextItems, ContextAggregatorService, queryRefersToAttachment,
} from '../../src/modules/counsellor/services/context-aggregator.service';
import { queryTerms, selectAttachmentExcerpt } from '../../src/modules/counsellor/services/attachment-excerpt.util';
import type { AttachmentContextSource } from '../../src/modules/counsellor/services/counsellor-attachment.service';

function source(overrides: Partial<AttachmentContextSource> = {}): AttachmentContextSource {
  return {
    attachmentId: 'att_0123456789abcdef01234567',
    filename: 'marks-card.pdf',
    kind: 'pdf',
    pageCount: 1,
    truncated: false,
    text: 'Physics 88\nChemistry 91',
    current: false,
    ...overrides,
  };
}

describe('selectAttachmentExcerpt', () => {
  it('returns short text whole and unmodified', () => {
    expect(selectAttachmentExcerpt('Physics 88\nMaths 95', 'summarise', 4000)).toEqual({ excerpt: 'Physics 88\nMaths 95', partial: false });
  });

  it('keeps the opening and the passage matching the question, verbatim, within budget', () => {
    const filler = (label: string) => Array.from({ length: 12 }, (_, i) => `${label} line ${i} lorem ipsum dolor sit amet`).join('\n');
    const text = [
      'Resume of Test Student',
      filler('Education'),
      filler('Hobbies'),
      'Internship: Summer 2025 data analyst intern at a Bengaluru startup',
      filler('References'),
    ].join('\n\n');
    const { excerpt, partial } = selectAttachmentExcerpt(text, 'Tell me about my internship', 1600);

    expect(partial).toBe(true);
    expect(excerpt.startsWith('Resume of Test Student')).toBe(true);
    expect(excerpt).toContain('Internship: Summer 2025 data analyst intern at a Bengaluru startup');
    expect(excerpt).toContain('[…]');
    expect(excerpt.length).toBeLessThanOrEqual(1600 + 10);
    // Every non-marker line is copied verbatim from the source.
    for (const line of excerpt.split('\n').filter(l => l && l !== '[…]')) expect(text).toContain(line);
  });

  it('drops filler words and file words from the matching terms', () => {
    expect(queryTerms('Summarise my attached marks card please')).toEqual(['marks', 'card']);
  });
});

describe('attachment context items', () => {
  it('labels the file and marks partial excerpts', () => {
    const [item] = buildAttachmentContextItems([source({ truncated: true })], 'summarise');
    expect(item).toEqual({
      type: 'attachment',
      id: 'att_0123456789abcdef01234567',
      title: 'Attached file: marks-card.pdf (PDF, 1 page)',
      content: 'Physics 88\nChemistry 91\n(Excerpt — only part of this file\'s text is shown.)',
    });
  });

  it('caps each file at the per-file prompt budget', () => {
    const long = Array.from({ length: 400 }, (_, i) => `Row ${i}: some marks data`).join('\n');
    const [item] = buildAttachmentContextItems([source({ text: long, kind: 'txt', pageCount: undefined, filename: 'n.txt' })], 'row 399');
    expect(item.title).toBe('Attached file: n.txt (TXT)');
    expect(item.content.length).toBeLessThan(ATTACHMENT_EXCERPT_CHARS + 120);
    expect(item.content).toContain('Row 399: some marks data');
  });

  it.each([
    ['summarise my attached marks card', true],
    ['what does my resume say about projects?', true],
    ['check the uploaded file', true],
    ['summarise my II PUC marks card', true],
    ['Which colleges can I get with rank 5000?', false],
    ['What documents do I need for KCET counselling?', false],
    ['How do I write a good resume?', false],
  ])('queryRefersToAttachment(%p) → %p', (q, expected) => {
    expect(queryRefersToAttachment(q)).toBe(expected);
  });
});

describe('ContextAggregatorService.gather with attachments', () => {
  let service: ContextAggregatorService;
  const college = { _id: 'c1', name: 'RVCE', city: 'Bengaluru', courses: [], placementSummary: [] };

  beforeEach(() => {
    service = new ContextAggregatorService(
      { findById: jest.fn().mockResolvedValue(null) } as any,
      { findMentionedInText: jest.fn().mockResolvedValue([]), search: jest.fn().mockResolvedValue({ results: [college] }) } as any,
      { getTrend: jest.fn().mockResolvedValue([]), findCollegeCutoffsForContext: jest.fn().mockResolvedValue([]) } as any,
      { getPrediction: jest.fn() } as any,
      { getMatched: jest.fn().mockResolvedValue([]) } as any,
      { getDashboard: jest.fn() } as any,
      { getOrGenerate: jest.fn() } as any,
      { listForUser: jest.fn().mockResolvedValue({ notifications: [] }) } as any,
      { listRecentForUser: jest.fn().mockResolvedValue([]) } as any,
    );
  });

  it('puts the file first when it was sent with this message', async () => {
    const { structuredContext } = await service.gather('u1', 'what should I improve?', undefined, [source({ current: true })]);
    expect(structuredContext[0].type).toBe('attachment');
  });

  it('puts the file first when the question refers to it', async () => {
    const { structuredContext } = await service.gather('u1', 'summarise my marks card', undefined, [source()]);
    expect(structuredContext[0].type).toBe('attachment');
  });

  it('keeps platform data first for unrelated questions, with the file after it', async () => {
    const { structuredContext } = await service.gather('u1', 'Tell me about RVCE', undefined, [source()]);
    expect(structuredContext[0].type).toBe('college');
    expect(structuredContext[structuredContext.length - 1].type).toBe('attachment');
  });

  it('adds nothing when the conversation has no attachments', async () => {
    const { structuredContext } = await service.gather('u1', 'summarise my marks card');
    expect(structuredContext.some(i => i.type === 'attachment')).toBe(false);
  });
});
