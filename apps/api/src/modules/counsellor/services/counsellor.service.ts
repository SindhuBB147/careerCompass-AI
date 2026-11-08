import { Injectable, Logger, NotFoundException, Optional } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import * as crypto from 'crypto';
import { Response as ExpressResponse } from 'express';
import { AiConversation, AiConversationDocument } from '../models/ai-conversation.model';
import { AiUsageLog, AiUsageLogDocument } from '../models/ai-usage-log.model';
import { AiFeedback, AiFeedbackDocument } from '../models/ai-feedback.model';
import { ContextAggregatorService } from './context-aggregator.service';
import { ConversationMemoryService } from './conversation-memory.service';
import { CounsellorAttachmentService, MessageAttachmentRef } from './counsellor-attachment.service';
import { AiServiceClient, ConversationTurn, RagQueryResponse } from '../../../common/ai-client/ai-service.client';
import { FeedbackDto } from '../dto/counsellor.dto';
import { DomainException } from '../../../common/filters/domain.exception';
import { HttpStatus } from '@nestjs/common';
import { maskPii } from '../../../common/utils/pii';
import { estimateCostUsd } from '../config/llm-cost-rates';
import { normalizeRagResponse } from '../../../common/ai-client/normalize-rag-response';
import { UserRepository } from '../../users/repositories/user.repository';
import { CounsellorToolsService, ToolResult } from './counsellor-tools.service';
import { CounsellorProfileService } from './counsellor-profile.service';
import { CounsellorBlock } from '../counsellor-blocks';
import { UpdateSessionDto } from '../dto/counsellor.dto';

export interface Citation {
  tag: string;
  sourceType: string;
  sourceId: string;
  title: string;
  snippet: string;
  page?: number | null;
  pageRange?: string | null;
}

export interface ChatResponseMessage {
  role: 'assistant';
  content: string;
  reasoning?: string;
  intent?: string;
  confidenceScore?: number;
  confidenceLevel?: string;
  lowConfidence: boolean;
  sourcesCited: Citation[];
  structuredSources: Array<{ type: string; id: string; title: string }>;
  suggestedQuestions: string[];
  relatedColleges: string[];
  actionButtons: RagQueryResponse['action_buttons'];
  provider?: string;
  blocks?: CounsellorBlock[];
  degraded?: boolean;
  timestamp: Date;
}

export interface SessionSummary {
  sessionId: string;
  title?: string;
  status: string;
  pinned: boolean;
  lastMessageAt?: Date;
  startedAt: Date;
  /** Text around the search term, when listing with ?q=. */
  matchSnippet?: string;
}

export interface CounsellorStatus {
  aiService: 'online' | 'offline';
  provider: string | null;
  mode: 'llm' | 'guidance' | 'data-only';
  message: string;
}

const MAX_HISTORY_TURNS = 6;
const MAX_SUGGESTIONS = 4;
const DATA_ONLY_PROVIDER = 'careercompass-data';

function escapeRegex(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** "…the CSE closing rank at RVCE was…" — a short window around the first match. */
export function snippetAround(text: string, term: string, radius = 48): string {
  const i = text.toLowerCase().indexOf(term.toLowerCase());
  if (i < 0) return text.slice(0, radius * 2).trim();
  const start = Math.max(0, i - radius);
  const end = Math.min(text.length, i + term.length + radius);
  return `${start > 0 ? '…' : ''}${text.slice(start, end).replace(/\s+/g, ' ').trim()}${end < text.length ? '…' : ''}`;
}

/** A readable conversation title from the first question (word boundary, ≤ 60 chars). */
export function titleFromQuestion(content: string): string {
  const clean = content.replace(/\s+/g, ' ').trim();
  if (clean.length <= 60) return clean;
  const cut = clean.slice(0, 60);
  return `${cut.slice(0, cut.lastIndexOf(' ') > 30 ? cut.lastIndexOf(' ') : 60)}…`;
}

interface PreparedTurn {
  studentContext: Record<string, unknown>;
  structuredContext: Array<{ type: string; id: string; title: string; content: string }>;
  history: ConversationTurn[];
  tools: ToolResult | null;
}

/**
 * Orchestrates the AI Counsellor: owns session lifecycle, per-user
 * isolation, and conversation memory (Mongo). Delegates structured-context
 * gathering to ContextAggregatorService and the actual RAG pipeline
 * (retrieval, prompting, LLM call, validation) to the Python ai-service via
 * AiServiceClient — see architecture notes in those files.
 */
@Injectable()
export class CounsellorService {
  private readonly logger = new Logger('CounsellorService');

  constructor(
    @InjectModel(AiConversation.name) private readonly convModel: Model<AiConversationDocument>,
    @InjectModel(AiUsageLog.name) private readonly usageModel: Model<AiUsageLogDocument>,
    @InjectModel(AiFeedback.name) private readonly feedbackModel: Model<AiFeedbackDocument>,
    private readonly contextAggregator: ContextAggregatorService,
    private readonly conversationMemory: ConversationMemoryService,
    private readonly aiServiceClient: AiServiceClient,
    private readonly attachments: CounsellorAttachmentService,
    // Optional so a counsellor without the data tools (e.g. a narrow unit
    // test) still answers through the RAG pipeline alone.
    @Optional() private readonly tools?: CounsellorToolsService,
    @Optional() private readonly profiles?: CounsellorProfileService,
    @Optional() private readonly userRepo?: UserRepository,
  ) {}

  async startSession(userId: string, initialMessage?: string): Promise<{ sessionId: string; status: string; firstMessage?: ChatResponseMessage }> {
    const sessionId = `sess_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
    await this.convModel.create({
      userId, sessionId, messages: [], startedAt: new Date(), status: 'active',
    });

    let firstMessage: ChatResponseMessage | undefined;
    if (initialMessage) {
      firstMessage = await this.sendMessage(userId, sessionId, initialMessage);
    }

    return { sessionId, status: 'active', firstMessage };
  }

  async sendMessage(userId: string, sessionId: string, content: string, attachmentIds?: string[]): Promise<ChatResponseMessage> {
    const conv = await this.findActiveConversation(userId, sessionId);
    const startedAt = Date.now();

    const attached = await this.attachments.attachToMessage(userId, sessionId, attachmentIds);
    conv.messages.push(this.userMessage(content, attached) as any);
    this.autoTitle(conv, content);

    const turn = await this.prepareTurn(userId, sessionId, conv, content, attached);

    let assistantMsg: ChatResponseMessage;
    let ragResponse: RagQueryResponse | null = null;
    try {
      ragResponse = await this.aiServiceClient.query(this.ragPayload(content, sessionId, turn));
      assistantMsg = this.withTools(this.toAssistantMessage(ragResponse), turn.tools, ragResponse.degraded);
    } catch (err) {
      const dataOnly = this.dataOnlyMessage(turn.tools);
      await this.logUsage(userId, sessionId, content, null, Date.now() - startedAt, true);
      if (!dataOnly) throw err;
      assistantMsg = dataOnly;
    }

    conv.messages.push(assistantMsg as any);
    conv.lastMessageAt = assistantMsg.timestamp;
    if (ragResponse?.low_confidence) conv.flaggedForReview = true;
    await conv.save();

    if (ragResponse) await this.logUsage(userId, sessionId, content, ragResponse, Date.now() - startedAt, false);

    return assistantMsg;
  }

  /**
   * Streams the assistant's answer over SSE straight from ai-service, then
   * persists the completed message once the stream ends. The structured
   * result cards are sent first (`event: blocks`) so they render while the
   * text streams. With `regenerate`, the last answer is replaced instead of
   * a new question being added.
   */
  async sendMessageStream(
    userId: string, sessionId: string, content: string, res: ExpressResponse, attachmentIds?: string[],
    options: { regenerate?: boolean } = {},
  ): Promise<void> {
    const conv = await this.findActiveConversation(userId, sessionId);
    const startedAt = Date.now();

    let attached: MessageAttachmentRef[];
    if (options.regenerate) {
      const last = conv.messages[conv.messages.length - 1];
      if (last?.role === 'assistant') conv.messages.pop();
      const question = conv.messages[conv.messages.length - 1];
      if (!question || question.role !== 'user') {
        throw new DomainException('UNPROCESSABLE', 'There is no question to regenerate an answer for.', HttpStatus.UNPROCESSABLE_ENTITY);
      }
      content = question.content;
      attached = (question.attachments ?? []).map(a => ({
        attachmentId: a.attachmentId, filename: a.filename, kind: a.kind as MessageAttachmentRef['kind'], sizeBytes: a.sizeBytes,
      }));
    } else {
      attached = await this.attachments.attachToMessage(userId, sessionId, attachmentIds);
      conv.messages.push(this.userMessage(content, attached) as any);
      this.autoTitle(conv, content);
    }
    await conv.save();

    const turn = await this.prepareTurn(userId, sessionId, conv, content, attached);
    const blocks = turn.tools?.blocks ?? [];
    const preambleFrames = blocks.length ? [`event: blocks\ndata: ${JSON.stringify({ blocks })}\n\n`] : [];

    let donePayload: Record<string, unknown> | null;
    try {
      donePayload = await this.aiServiceClient.streamQuery(this.ragPayload(content, sessionId, turn), res, {
        preambleFrames,
        decorateDone: normalized => ({
          ...normalized,
          blocks,
          degraded: normalized.provider === 'fallback',
          suggestedQuestions: this.mergeSuggestions(turn.tools, normalized.suggestedQuestions as string[]),
        }),
      });
    } catch (err) {
      await this.logUsage(userId, sessionId, content, null, Date.now() - startedAt, true);
      const dataOnly = !res.headersSent ? this.dataOnlyMessage(turn.tools) : null;
      if (!dataOnly) throw err;
      this.logger.warn(`ai-service unavailable; answered from verified records only (${(err as Error).message})`);
      this.writeDataOnlyStream(res, dataOnly);
      await this.persistAssistant(userId, sessionId, dataOnly, false);
      return;
    }

    if (!donePayload) return; // client disconnected or stream produced no final frame

    const ragResponse = donePayload as unknown as RagQueryResponse & { answer: string };
    const assistantMsg = this.withTools(
      this.toAssistantMessage({ ...ragResponse, model: (ragResponse as any).provider ?? 'unknown' } as RagQueryResponse),
      turn.tools,
      ragResponse.provider === 'fallback' || ragResponse.degraded,
    );
    await this.persistAssistant(userId, sessionId, assistantMsg, Boolean(ragResponse.low_confidence));
    await this.logUsage(userId, sessionId, content, ragResponse, Date.now() - startedAt, false);
  }

  async getSession(userId: string, sessionId: string): Promise<AiConversationDocument> {
    const conv = await this.convModel.findOne({ sessionId, userId }).exec();
    if (!conv) throw new NotFoundException({ code: 'NOT_FOUND', message: 'Session not found.' });
    return conv;
  }

  /**
   * The student's conversations, pinned first then most recent. With `q`,
   * only conversations whose title or any message contains the text, each
   * with a snippet of the first matching message.
   */
  async listSessions(userId: string, q?: string): Promise<SessionSummary[]> {
    const term = q?.trim();
    const filter: Record<string, unknown> = { userId };
    const projection: Record<string, string | number | boolean | object> = { sessionId: 1, title: 1, status: 1, lastMessageAt: 1, startedAt: 1, pinned: 1 };
    if (term) {
      const re = new RegExp(escapeRegex(term), 'i');
      filter.$or = [{ title: re }, { 'messages.content': re }];
      projection.messages = { $elemMatch: { content: re } };
    }
    const convs = await this.convModel
      .find(filter)
      .select(projection)
      .sort({ pinned: -1, lastMessageAt: -1, startedAt: -1 })
      .limit(200)
      .exec();
    return convs.map(c => ({
      sessionId: c.sessionId, title: c.title, status: c.status, pinned: Boolean(c.pinned),
      lastMessageAt: c.lastMessageAt, startedAt: c.startedAt,
      ...(term && c.messages?.[0]?.content ? { matchSnippet: snippetAround(c.messages[0].content, term) } : {}),
    }));
  }

  /** Rename and/or pin a conversation. Only the owner's conversation can change. */
  async updateSession(userId: string, sessionId: string, dto: UpdateSessionDto): Promise<SessionSummary> {
    const set: Record<string, unknown> = {};
    if (dto.title !== undefined) { set.title = dto.title; set.titleCustomized = true; }
    if (dto.pinned !== undefined) set.pinned = dto.pinned;
    if (!Object.keys(set).length) {
      throw new DomainException('VALIDATION_ERROR', 'Nothing to update. Send a title or pinned value.', HttpStatus.BAD_REQUEST);
    }
    const conv = await this.convModel
      .findOneAndUpdate({ sessionId, userId }, { $set: set }, { new: true })
      .select({ sessionId: 1, title: 1, status: 1, lastMessageAt: 1, startedAt: 1, pinned: 1 })
      .exec();
    if (!conv) throw new DomainException('NOT_FOUND', 'Session not found.', HttpStatus.NOT_FOUND);
    return {
      sessionId: conv.sessionId, title: conv.title, status: conv.status, pinned: Boolean(conv.pinned),
      lastMessageAt: conv.lastMessageAt, startedAt: conv.startedAt,
    };
  }

  async deleteSession(userId: string, sessionId: string): Promise<void> {
    const result = await this.convModel.deleteOne({ sessionId, userId }).exec();
    if (result.deletedCount === 0) {
      throw new DomainException('NOT_FOUND', 'Session not found.', HttpStatus.NOT_FOUND);
    }
    await this.attachments.deleteForSession(userId, sessionId);
  }

  /** AI Conversation Memory — bulk clear ("Delete Conversation History" / Clear All). */
  async deleteAllSessions(userId: string): Promise<number> {
    const result = await this.convModel.deleteMany({ userId }).exec();
    await this.attachments.deleteAllForUser(userId);
    return result?.deletedCount ?? 0;
  }

  async submitFeedback(userId: string, dto: FeedbackDto): Promise<void> {
    const conv = await this.convModel.findOne({ sessionId: dto.sessionId, userId }).exec();
    if (!conv) throw new DomainException('NOT_FOUND', 'Session not found.', HttpStatus.NOT_FOUND);
    if (!conv.messages[dto.messageIndex] || conv.messages[dto.messageIndex].role !== 'assistant') {
      throw new DomainException('UNPROCESSABLE', 'That message cannot receive feedback.', HttpStatus.UNPROCESSABLE_ENTITY);
    }

    await this.feedbackModel.findOneAndUpdate(
      { userId, sessionId: dto.sessionId, messageIndex: dto.messageIndex },
      { rating: dto.rating, comment: dto.comment },
      { upsert: true },
    ).exec();
    // Mirror the rating onto the message so the thumbs state survives a reload.
    if (typeof (this.convModel as any).updateOne === 'function') {
      await this.convModel.updateOne(
        { sessionId: dto.sessionId, userId },
        { $set: { [`messages.${dto.messageIndex}.feedback`]: dto.rating } },
      ).exec();
    }
  }

  /**
   * What is answering right now: the language model, guidance mode (no
   * model configured, or switched off by an admin), or nothing but
   * CareerCompass data because the AI service is down. Shown in the chat
   * header so the student knows how answers are produced.
   */
  async getStatus(): Promise<CounsellorStatus> {
    let provider: string;
    try {
      provider = (await this.aiServiceClient.health()).llm_provider;
    } catch {
      return {
        aiService: 'offline', provider: null, mode: 'data-only',
        message: 'The AI service is offline. College predictions, comparisons, scholarships, costs and roadmaps still work from CareerCompass data; open-ended questions need the AI service.',
      };
    }
    try {
      provider = (await this.aiServiceClient.getLlmProviderSettings()).effective_provider ?? provider;
    } catch {
      // Settings need the AI service's database; the env-configured provider is still a good answer.
    }
    if (provider === 'fallback') {
      return {
        aiService: 'online', provider, mode: 'guidance',
        message: 'No AI model is configured, so answers come from verified CareerCompass data and rule-based guidance. Set OPENAI_API_KEY, GEMINI_API_KEY or OLLAMA in apps/ai-service/.env to enable the AI model.',
      };
    }
    return { aiService: 'online', provider, mode: 'llm', message: `Answers are written by ${provider} from verified CareerCompass records.` };
  }

  async listFlaggedSessions(): Promise<AiConversationDocument[]> {
    return this.convModel.find({ flaggedForReview: true }).sort({ lastMessageAt: -1 }).exec();
  }

  async getUsageSummary(): Promise<Record<string, unknown>> {
    const [totals] = await this.usageModel.aggregate([
      {
        $group: {
          _id: null,
          totalRequests: { $sum: 1 },
          avgConfidence: { $avg: '$confidenceScore' },
          avgLatencyMs: { $avg: '$latencyMs' },
          lowConfidenceCount: { $sum: { $cond: ['$lowConfidence', 1, 0] } },
          erroredCount: { $sum: { $cond: ['$errored', 1, 0] } },
          totalTokensIn: { $sum: { $ifNull: ['$tokensIn', 0] } },
          totalTokensOut: { $sum: { $ifNull: ['$tokensOut', 0] } },
          totalCostUsd: { $sum: { $ifNull: ['$estimatedCostUsd', 0] } },
        },
      },
    ]).exec();

    const byIntent = await this.usageModel.aggregate([
      { $group: { _id: '$intent', count: { $sum: 1 } } },
      { $sort: { count: -1 } },
    ]).exec();

    const totalRequests = totals?.totalRequests ?? 0;
    const totalCostUsd = totals?.totalCostUsd ?? 0;

    return {
      totalRequests,
      avgConfidence: totals?.avgConfidence ?? null,
      avgLatencyMs: totals?.avgLatencyMs ?? null,
      lowConfidenceRate: totalRequests ? (totals.lowConfidenceCount / totalRequests) : 0,
      erroredRate: totalRequests ? (totals.erroredCount / totalRequests) : 0,
      totalTokensIn: totals?.totalTokensIn ?? 0,
      totalTokensOut: totals?.totalTokensOut ?? 0,
      totalCostUsd,
      avgCostPerRequest: totalRequests ? totalCostUsd / totalRequests : 0,
      byIntent: byIntent.map(b => ({ intent: b._id ?? 'unknown', count: b.count })),
    };
  }

  // ── Helpers ─────────────────────────────────────────────────────────────────

  private async findActiveConversation(userId: string, sessionId: string): Promise<AiConversationDocument> {
    const conv = await this.convModel.findOne({ sessionId, userId, status: 'active' }).exec();
    if (!conv) throw new DomainException('NOT_FOUND', 'Session not found or already closed.', HttpStatus.NOT_FOUND);
    return conv;
  }

  private userMessage(content: string, attached: MessageAttachmentRef[]) {
    return {
      role: 'user', content, sourcesCited: [], timestamp: new Date(),
      ...(attached.length ? { attachments: attached } : {}),
    };
  }

  private autoTitle(conv: AiConversationDocument, content: string): void {
    if (!conv.title && !conv.titleCustomized) conv.title = titleFromQuestion(content);
  }

  /**
   * Everything one answer needs: remembered facts, the student's files,
   * platform context from the aggregator, and the data tools' verified
   * results (placed first so they win the prompt's context budget).
   */
  private async prepareTurn(
    userId: string, sessionId: string, conv: AiConversationDocument, content: string, attached: MessageAttachmentRef[],
  ): Promise<PreparedTurn> {
    const rememberedSlots = await this.conversationMemory.extractAndMerge(userId, sessionId, content);
    const attachmentSources = await this.attachments.contextSources(userId, sessionId, attached.map(a => a.attachmentId));

    let tools: ToolResult | null = null;
    if (this.tools) {
      try {
        const user = this.userRepo ? await this.userRepo.findById(userId) : null;
        const earlier = conv.messages.slice(0, -1);
        tools = await this.tools.run({
          userId,
          query: content,
          previousUserMessages: earlier.filter(m => m.role === 'user').map(m => m.content),
          previousBlocks: earlier.filter(m => m.role === 'assistant').map(m => (m.blocks ?? []) as unknown as CounsellorBlock[]),
          profile: this.profiles?.toProfileSlots(user) ?? {},
          user,
          memory: rememberedSlots,
        });
      } catch (err) {
        this.logger.warn(`Counsellor tools failed; answering without them: ${(err as Error).message}`);
      }
    }

    const { studentContext, structuredContext } = await this.contextAggregator.gather(userId, content, rememberedSlots, attachmentSources);
    if (tools) {
      structuredContext.unshift(...tools.contextItems);
      // Facts the student gave earlier in this conversation, so the model
      // doesn't ask for them again.
      const s = tools.slots;
      const fill: Record<string, unknown> = {
        examCode: s.exam, rank: s.rank, category: s.category,
        preferredBranch: s.branches.map(b => b.short).join(', ') || undefined,
        preferredLocation: s.location, budgetMax: s.budgetMax,
      };
      for (const [key, value] of Object.entries(fill)) {
        if (value !== undefined && value !== '' && (studentContext[key] === undefined || studentContext[key] === null)) studentContext[key] = value;
      }
    }
    return { studentContext, structuredContext, history: this.recentHistory(conv), tools };
  }

  private ragPayload(content: string, sessionId: string, turn: PreparedTurn) {
    return {
      query: content,
      session_id: sessionId,
      student_context: turn.studentContext,
      structured_context: turn.structuredContext,
      conversation_history: turn.history,
    };
  }

  /**
   * When a data tool handled the question its follow-ups are used alone:
   * they know the results just shown (and an inline form is the next step
   * when details are missing). Otherwise ai-service's generic ones apply.
   */
  private mergeSuggestions(tools: ToolResult | null, fromRag: string[] | undefined): string[] {
    const handled = Boolean(tools?.blocks.length);
    const merged = handled ? [...(tools?.followUps ?? [])] : [...(tools?.followUps ?? []), ...(fromRag ?? [])];
    const seen = new Set<string>();
    return merged.filter(q => {
      const key = q.trim().toLowerCase();
      if (!key || seen.has(key)) return false;
      seen.add(key);
      return true;
    }).slice(0, MAX_SUGGESTIONS);
  }

  private withTools(msg: ChatResponseMessage, tools: ToolResult | null, degraded: boolean): ChatResponseMessage {
    return {
      ...msg,
      blocks: tools?.blocks ?? [],
      degraded,
      suggestedQuestions: this.mergeSuggestions(tools, msg.suggestedQuestions),
    };
  }

  /**
   * When the AI service can't be reached, a question the data tools fully
   * answered still gets that answer, clearly labelled. Anything else
   * surfaces the outage instead of a made-up reply.
   */
  private dataOnlyMessage(tools: ToolResult | null): ChatResponseMessage | null {
    if (!tools?.summary) return null;
    const sources = tools.blocks
      .map(b => ('source' in b ? (b as { source: string }).source : null))
      .filter((v): v is string => Boolean(v));
    return {
      role: 'assistant',
      content: `${tools.summary}\n\n_The AI model is unavailable right now, so this answer was written directly from CareerCompass records._`,
      intent: tools.intent,
      lowConfidence: false,
      sourcesCited: sources.map((title, i) => ({ tag: `S${i + 1}`, sourceType: 'verified_records', sourceId: `${tools.intent}-${i}`, title, snippet: '' })),
      structuredSources: [],
      suggestedQuestions: this.mergeSuggestions(tools, []),
      relatedColleges: [],
      actionButtons: [],
      provider: DATA_ONLY_PROVIDER,
      blocks: tools.blocks,
      degraded: true,
      timestamp: new Date(),
    };
  }

  private writeDataOnlyStream(res: ExpressResponse, msg: ChatResponseMessage): void {
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    if (msg.blocks?.length) res.write(`event: blocks\ndata: ${JSON.stringify({ blocks: msg.blocks })}\n\n`);
    res.write(`data: ${JSON.stringify({ delta: msg.content })}\n\n`);
    res.write(`event: done\ndata: ${JSON.stringify({ ...msg, timestamp: msg.timestamp.toISOString() })}\n\n`);
    res.end();
  }

  private async persistAssistant(userId: string, sessionId: string, msg: ChatResponseMessage, lowConfidence: boolean): Promise<void> {
    const freshConv = await this.convModel.findOne({ sessionId, userId }).exec();
    if (!freshConv) return;
    freshConv.messages.push(msg as any);
    freshConv.lastMessageAt = msg.timestamp;
    if (lowConfidence) freshConv.flaggedForReview = true;
    await freshConv.save();
  }

  private recentHistory(conv: AiConversationDocument): ConversationTurn[] {
    return conv.messages
      .slice(-MAX_HISTORY_TURNS)
      .map(m => ({
        role: m.role as 'user' | 'assistant',
        // Lets the model see which turn a file arrived with. The file's text
        // goes in as structured context, not in the history.
        content: m.attachments?.length
          ? `${m.content}\n[Attached: ${m.attachments.map(a => a.filename).join(', ')}]`
          : m.content,
      }));
  }

  private toAssistantMessage(rag: RagQueryResponse & { answer?: string }): ChatResponseMessage {
    return { role: 'assistant', timestamp: new Date(), ...normalizeRagResponse(rag) };
  }

  private async logUsage(
    userId: string, sessionId: string, query: string,
    rag: RagQueryResponse | null, latencyMs: number, errored: boolean,
  ): Promise<void> {
    try {
      const tokensIn = rag?.tokens_in ?? 0;
      const tokensOut = rag?.tokens_out ?? 0;
      await this.usageModel.create({
        userId, sessionId, queryMasked: maskPii(query),
        intent: rag?.intent, provider: rag?.provider, model: rag?.model,
        confidenceScore: rag?.confidence_score, lowConfidence: rag?.low_confidence ?? false,
        degraded: rag?.degraded ?? false, latencyMs, errored,
        tokensIn, tokensOut,
        estimatedCostUsd: rag ? estimateCostUsd(rag.provider, rag.model, tokensIn, tokensOut) : undefined,
      });
    } catch {
      // Usage logging must never break the chat response.
    }
  }
}
