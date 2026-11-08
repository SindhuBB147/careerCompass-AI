import { INestApplication, ValidationPipe } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { ConfigModule } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { getConnectionToken, getModelToken, MongooseModule } from '@nestjs/mongoose';
import { PassportModule } from '@nestjs/passport';
import { Test } from '@nestjs/testing';
import { Connection, Model } from 'mongoose';
import request from 'supertest';
import { GlobalJwtAuthGuard } from '../../src/common/guards/jwt-auth.guard';
import { RolesGuard } from '../../src/common/guards/roles.guard';
import { GlobalExceptionFilter } from '../../src/common/filters/global-exception.filter';
import { JwtStrategy } from '../../src/modules/auth/strategies/jwt.strategy';
import { AiServiceClient } from '../../src/common/ai-client/ai-service.client';
import { CounsellorController } from '../../src/modules/counsellor/controllers/counsellor.controller';
import { CounsellorAttachmentController } from '../../src/modules/counsellor/controllers/counsellor-attachment.controller';
import { CounsellorService } from '../../src/modules/counsellor/services/counsellor.service';
import { CounsellorProfileService } from '../../src/modules/counsellor/services/counsellor-profile.service';
import { CounsellorAttachmentService, MAX_ATTACHMENTS_PER_SESSION } from '../../src/modules/counsellor/services/counsellor-attachment.service';
import { AttachmentTextExtractorService, MAX_ATTACHMENT_BYTES } from '../../src/modules/counsellor/services/attachment-text-extractor.service';
import { ContextAggregatorService } from '../../src/modules/counsellor/services/context-aggregator.service';
import { ConversationMemoryService } from '../../src/modules/counsellor/services/conversation-memory.service';
import { AiConversation, AiConversationSchema } from '../../src/modules/counsellor/models/ai-conversation.model';
import {
  AiConversationAttachment, AiConversationAttachmentDocument, AiConversationAttachmentSchema,
} from '../../src/modules/counsellor/models/ai-conversation-attachment.model';
import { AiUsageLog, AiUsageLogSchema } from '../../src/modules/counsellor/models/ai-usage-log.model';
import { AiFeedback, AiFeedbackSchema } from '../../src/modules/counsellor/models/ai-feedback.model';
import { UserRepository } from '../../src/modules/users/repositories/user.repository';
import { CollegeRepository } from '../../src/modules/colleges/repositories/college.repository';
import { CutoffService } from '../../src/modules/cutoffs/cutoff.service';
import { PredictionService } from '../../src/modules/predictions/services/prediction.service';
import { ScholarshipService } from '../../src/modules/scholarships/services/scholarship.service';
import { FinancialDashboardService } from '../../src/modules/financial-planning/services/financial-dashboard.service';
import { RoadmapGeneratorService } from '../../src/modules/roadmap/services/roadmap-generator.service';
import { NotificationService } from '../../src/modules/notifications/services/notification.service';
import { ReportGeneratorService } from '../../src/modules/student-reports/services/report-generator.service';
import { docxParagraph, makeDocx, makePdf, makeTextlessPdf } from './fixtures/counsellor-attachment-fixtures';

jest.setTimeout(60_000);

const TEST_JWT_SECRET = 'attachments-spec-access-secret-0123456789abcdef';
const TEST_ENCRYPTION_KEY = 'a1'.repeat(32);

const MARKS_CARD_LINES = ['Karnataka PUC Board - Marks Card 2026', 'Student: Test Student A', 'Physics 88', 'Chemistry 91', 'Mathematics 95'];

const ragAnswer = {
  answer: 'Summary grounded in [S1].',
  reasoning: '',
  intent: 'general',
  confidence_score: 0.7,
  confidence_level: 'medium',
  low_confidence: false,
  sources_cited: [],
  suggested_questions: [],
  related_colleges: [],
  action_buttons: [],
  provider: 'fallback',
  model: 'fallback-template',
  degraded: true,
  tokens_in: 0,
  tokens_out: 0,
};

/**
 * Real HTTP stack for the counsellor attachment feature: global JWT +
 * Roles guards, ValidationPipe, the global exception filter, multer
 * uploads, real text extraction and a real Mongo. Only ai-service (the
 * outbound HTTP call) and the platform-data lookups the context aggregator
 * makes are stubbed. Every ai-service payload is captured, so the tests can
 * check exactly what the model would see.
 */
describe('AI Counsellor attachments (HTTP integration)', () => {
  let app: INestApplication;
  let jwt: JwtService;
  let attachmentModel: Model<AiConversationAttachmentDocument>;
  let connection: Connection;
  const aiClient = { query: jest.fn(), streamQuery: jest.fn() };

  const tokenFor = (sub: string, role = 'student') =>
    `Bearer ${jwt.sign({ sub, email: `${sub}@example.test`, role }, { secret: TEST_JWT_SECRET, algorithm: 'HS256', expiresIn: '5m' })}`;
  const studentA = () => tokenFor('student-a');
  const studentB = () => tokenFor('student-b');

  async function newSession(auth: string): Promise<string> {
    const res = await request(app.getHttpServer()).post('/api/v1/ai-counsellor/sessions').set('Authorization', auth).send({}).expect(201);
    return res.body.data.sessionId;
  }

  function upload(auth: string, sessionId: string, buffer: Buffer, filename: string) {
    return request(app.getHttpServer())
      .post(`/api/v1/ai-counsellor/sessions/${sessionId}/attachments`)
      .set('Authorization', auth)
      .attach('file', buffer, filename);
  }

  beforeAll(async () => {
    const dbName = `counsellor-attachments-${Date.now()}`;
    const moduleRef = await Test.createTestingModule({
      imports: [
        ConfigModule.forRoot({
          isGlobal: true,
          ignoreEnvFile: true,
          load: [() => ({ JWT_ACCESS_SECRET: TEST_JWT_SECRET, SECURITY_ENCRYPTION_KEY: TEST_ENCRYPTION_KEY })],
        }),
        PassportModule,
        MongooseModule.forRoot(process.env.MONGO_URI!, { dbName }),
        MongooseModule.forFeature([
          { name: AiConversation.name, schema: AiConversationSchema },
          { name: AiConversationAttachment.name, schema: AiConversationAttachmentSchema },
          { name: AiUsageLog.name, schema: AiUsageLogSchema },
          { name: AiFeedback.name, schema: AiFeedbackSchema },
        ]),
      ],
      controllers: [CounsellorController, CounsellorAttachmentController],
      providers: [
        JwtService,
        JwtStrategy,
        { provide: APP_GUARD, useClass: GlobalJwtAuthGuard },
        { provide: APP_GUARD, useClass: RolesGuard },
        CounsellorService,
        CounsellorProfileService,
        CounsellorAttachmentService,
        AttachmentTextExtractorService,
        ContextAggregatorService,
        { provide: AiServiceClient, useValue: aiClient },
        { provide: ConversationMemoryService, useValue: { extractAndMerge: jest.fn().mockResolvedValue({}) } },
        { provide: UserRepository, useValue: { findById: jest.fn().mockResolvedValue(null) } },
        { provide: CollegeRepository, useValue: { findMentionedInText: jest.fn().mockResolvedValue([]), search: jest.fn().mockResolvedValue({ results: [] }) } },
        { provide: CutoffService, useValue: { getTrend: jest.fn().mockResolvedValue([]), findCollegeCutoffsForContext: jest.fn().mockResolvedValue([]) } },
        { provide: PredictionService, useValue: { getPrediction: jest.fn() } },
        { provide: ScholarshipService, useValue: { getMatched: jest.fn().mockResolvedValue([]) } },
        { provide: FinancialDashboardService, useValue: { getDashboard: jest.fn() } },
        { provide: RoadmapGeneratorService, useValue: { getOrGenerate: jest.fn() } },
        { provide: NotificationService, useValue: { listForUser: jest.fn().mockResolvedValue({ notifications: [], total: 0 }) } },
        { provide: ReportGeneratorService, useValue: { listRecentForUser: jest.fn().mockResolvedValue([]) } },
      ],
    }).compile();

    app = moduleRef.createNestApplication();
    app.setGlobalPrefix('api/v1');
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
    app.useGlobalFilters(new GlobalExceptionFilter());
    await app.init();

    jwt = moduleRef.get(JwtService);
    attachmentModel = moduleRef.get(getModelToken(AiConversationAttachment.name));
    connection = moduleRef.get(getConnectionToken());
  });

  afterAll(async () => {
    if (app) {
      await connection.dropDatabase().catch(() => undefined);
      await app.close();
    }
  });

  beforeEach(() => {
    aiClient.query.mockReset().mockResolvedValue(ragAnswer);
  });

  describe('auth', () => {
    it('requires a JWT', async () => {
      await request(app.getHttpServer())
        .post('/api/v1/ai-counsellor/sessions/sess_x/attachments')
        .attach('file', Buffer.from('hello'), 'a.txt')
        .expect(401);
    });

    it('requires the student role', async () => {
      const res = await upload(tokenFor('admin-1', 'super_admin'), 'sess_x', Buffer.from('hello'), 'a.txt').expect(403);
      expect(res.body.error.code).toBe('FORBIDDEN');
    });
  });

  describe('upload + extraction', () => {
    it('extracts a PDF, stores only encrypted text, and returns metadata (never the text)', async () => {
      const sid = await newSession(studentA());
      const res = await upload(studentA(), sid, makePdf([MARKS_CARD_LINES]), 'marks-card.pdf').expect(201);

      expect(res.body.success).toBe(true);
      expect(res.body.data).toMatchObject({
        filename: 'marks-card.pdf', kind: 'pdf', mimeType: 'application/pdf', pageCount: 1, truncated: false, sent: false,
      });
      expect(res.body.data.attachmentId).toMatch(/^att_[a-f0-9]{24}$/);
      expect(JSON.stringify(res.body)).not.toContain('Physics');

      const stored = await attachmentModel.findOne({ attachmentId: res.body.data.attachmentId }).select('+textEncrypted').lean();
      expect(stored!.userId).toBe('student-a');
      expect(stored!.sessionId).toBe(sid);
      expect(stored!.textEncrypted).not.toContain('Physics');
      expect(stored!.expiresAt).toBeInstanceOf(Date); // pending until sent
      // The default projection never returns the text field.
      const plain = await attachmentModel.findOne({ attachmentId: res.body.data.attachmentId }).lean();
      expect(plain).not.toHaveProperty('textEncrypted');
    });

    it('extracts a DOCX and a TXT', async () => {
      const sid = await newSession(studentA());
      const docx = await makeDocx(docxParagraph('Resume — Test Student A') + docxParagraph('Python, SQL'));
      await upload(studentA(), sid, docx, 'resume.docx').expect(201).expect(r => expect(r.body.data.kind).toBe('docx'));
      await upload(studentA(), sid, Buffer.from('KCET rank 4521'), 'notes.txt').expect(201).expect(r => expect(r.body.data.kind).toBe('txt'));
    });

    it('rejects unsupported, mismatched, unreadable, empty and missing files with clear codes', async () => {
      const sid = await newSession(studentA());
      const png = await upload(studentA(), sid, Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a]), 'photo.png').expect(415);
      expect(png.body.error).toEqual({ code: 'ATTACHMENT_UNSUPPORTED_TYPE', message: 'Only PDF, DOCX and TXT files can be attached.' });
      await upload(studentA(), sid, Buffer.from('not a pdf'), 'fake.pdf').expect(415);
      const scanned = await upload(studentA(), sid, makeTextlessPdf(), 'scan.pdf').expect(422);
      expect(scanned.body.error.code).toBe('ATTACHMENT_UNREADABLE');
      await upload(studentA(), sid, Buffer.from('  \n '), 'blank.txt').expect(422);

      const none = await request(app.getHttpServer())
        .post(`/api/v1/ai-counsellor/sessions/${sid}/attachments`)
        .set('Authorization', studentA())
        .field('note', 'no file')
        .expect(400);
      expect(none.body.error.code).toBe('VALIDATION_ERROR');
      expect(await attachmentModel.countDocuments({ sessionId: sid })).toBe(0);
    });

    it('rejects files over 10 MB without storing anything', async () => {
      const sid = await newSession(studentA());
      const res = await upload(studentA(), sid, Buffer.alloc(MAX_ATTACHMENT_BYTES + 1, 0x61), 'huge.txt').expect(413);
      expect(res.body.error.code).toBe('ATTACHMENT_TOO_LARGE');
      expect(await attachmentModel.countDocuments({ sessionId: sid })).toBe(0);
    });

    it(`caps a conversation at ${MAX_ATTACHMENTS_PER_SESSION} attachments`, async () => {
      const sid = await newSession(studentA());
      for (let i = 0; i < MAX_ATTACHMENTS_PER_SESSION; i++) {
        await upload(studentA(), sid, Buffer.from(`note ${i}`), `n${i}.txt`).expect(201);
      }
      const res = await upload(studentA(), sid, Buffer.from('one more'), 'extra.txt').expect(409);
      expect(res.body.error.code).toBe('ATTACHMENT_LIMIT_REACHED');
    });

    it('keeps a UTF-8 filename readable and strips any path', async () => {
      const sid = await newSession(studentA());
      const res = await upload(studentA(), sid, Buffer.from('ಅಂಕ 97'), '../../ಅಂಕಪಟ್ಟಿ.txt').expect(201);
      expect(res.body.data.filename).toBe('ಅಂಕಪಟ್ಟಿ.txt');
    });
  });

  describe('ownership', () => {
    it('another student cannot upload to, list, delete from, or reference attachments in someone else’s session', async () => {
      const sidA = await newSession(studentA());
      const { body } = await upload(studentA(), sidA, makePdf([MARKS_CARD_LINES]), 'marks-card.pdf').expect(201);
      const attachmentId = body.data.attachmentId;

      await upload(studentB(), sidA, Buffer.from('intruder'), 'x.txt').expect(404);
      await request(app.getHttpServer()).get(`/api/v1/ai-counsellor/sessions/${sidA}/attachments`).set('Authorization', studentB()).expect(404);
      await request(app.getHttpServer())
        .delete(`/api/v1/ai-counsellor/sessions/${sidA}/attachments/${attachmentId}`)
        .set('Authorization', studentB())
        .expect(404);

      // Even inside B's own session, A's attachment id resolves to nothing.
      const sidB = await newSession(studentB());
      const send = await request(app.getHttpServer())
        .post(`/api/v1/ai-counsellor/sessions/${sidB}/messages`)
        .set('Authorization', studentB())
        .send({ content: 'summarise my attached marks card', attachmentIds: [attachmentId] })
        .expect(404);
      expect(send.body.error.code).toBe('ATTACHMENT_NOT_FOUND');
      expect(aiClient.query).not.toHaveBeenCalled();

      // A's own listing still shows it, untouched.
      const list = await request(app.getHttpServer()).get(`/api/v1/ai-counsellor/sessions/${sidA}/attachments`).set('Authorization', studentA()).expect(200);
      expect(list.body.data.attachments.map((a: any) => a.attachmentId)).toEqual([attachmentId]);
    });

    it('an attachment from one of my conversations cannot be pulled into another of my conversations', async () => {
      const sid1 = await newSession(studentA());
      const sid2 = await newSession(studentA());
      const { body } = await upload(studentA(), sid1, Buffer.from('private note'), 'n.txt').expect(201);
      await request(app.getHttpServer())
        .post(`/api/v1/ai-counsellor/sessions/${sid2}/messages`)
        .set('Authorization', studentA())
        .send({ content: 'read my file', attachmentIds: [body.data.attachmentId] })
        .expect(404);
    });

    it('rejects malformed attachment ids at validation', async () => {
      const sid = await newSession(studentA());
      const res = await request(app.getHttpServer())
        .post(`/api/v1/ai-counsellor/sessions/${sid}/messages`)
        .set('Authorization', studentA())
        .send({ content: 'hi', attachmentIds: [{ $ne: null }] })
        .expect(400);
      expect(res.body.error.code).toBe('VALIDATION_ERROR');
    });
  });

  describe('grounding the counsellor in the file', () => {
    it('sends the extracted text as conversation-scoped context, labels the user message, and keeps it for follow-ups', async () => {
      const sid = await newSession(studentA());
      const { body } = await upload(studentA(), sid, makePdf([MARKS_CARD_LINES]), 'marks-card.pdf').expect(201);
      const attachmentId = body.data.attachmentId;

      await request(app.getHttpServer())
        .post(`/api/v1/ai-counsellor/sessions/${sid}/messages`)
        .set('Authorization', studentA())
        .send({ content: 'summarise my attached marks card', attachmentIds: [attachmentId] })
        .expect(201);

      const payload = aiClient.query.mock.calls[0][0];
      expect(payload.session_id).toBe(sid);
      expect(payload.structured_context[0]).toMatchObject({
        type: 'attachment',
        id: attachmentId,
        title: 'Attached file: marks-card.pdf (PDF, 1 page)',
      });
      for (const line of MARKS_CARD_LINES) expect(payload.structured_context[0].content).toContain(line);
      expect(payload.conversation_history.at(-1).content).toBe('summarise my attached marks card\n[Attached: marks-card.pdf]');

      // Sent attachments stop expiring and the message carries a label (no text).
      const stored = await attachmentModel.findOne({ attachmentId }).lean();
      expect(stored!.sentAt).toBeInstanceOf(Date);
      expect(stored!.expiresAt).toBeUndefined();
      const history = await request(app.getHttpServer()).get(`/api/v1/ai-counsellor/sessions/${sid}`).set('Authorization', studentA()).expect(200);
      const userMsg = history.body.data.messages[0];
      expect(userMsg.attachments).toEqual([{ attachmentId, filename: 'marks-card.pdf', kind: 'pdf', sizeBytes: expect.any(Number) }]);
      expect(JSON.stringify(history.body)).not.toContain('Chemistry 91');

      // A follow-up without re-attaching still sees the file.
      aiClient.query.mockClear();
      await request(app.getHttpServer())
        .post(`/api/v1/ai-counsellor/sessions/${sid}/messages`)
        .set('Authorization', studentA())
        .send({ content: 'what did I score in chemistry?' })
        .expect(201);
      const followUp = aiClient.query.mock.calls[0][0];
      const item = followUp.structured_context.find((i: any) => i.type === 'attachment');
      expect(item.content).toContain('Chemistry 91');
    });

    it('never sends uploads that were not sent with a message, nor another student’s files', async () => {
      const sidB = await newSession(studentB());
      await upload(studentB(), sidB, Buffer.from('B secret diary'), 'diary.txt').expect(201); // pending, never sent

      const sidA = await newSession(studentA());
      const { body } = await upload(studentA(), sidA, Buffer.from('A marks: Biology 77'), 'a.txt').expect(201);
      await request(app.getHttpServer())
        .post(`/api/v1/ai-counsellor/sessions/${sidA}/messages`)
        .set('Authorization', studentA())
        .send({ content: 'summarise my file', attachmentIds: [body.data.attachmentId] })
        .expect(201);
      await request(app.getHttpServer())
        .post(`/api/v1/ai-counsellor/sessions/${sidB}/messages`)
        .set('Authorization', studentB())
        .send({ content: 'summarise my file' })
        .expect(201);

      const [aPayload, bPayload] = aiClient.query.mock.calls.map(c => c[0]);
      expect(JSON.stringify(aPayload)).not.toContain('B secret diary');
      expect(JSON.stringify(bPayload)).not.toContain('Biology 77');
      expect(bPayload.structured_context.some((i: any) => i.type === 'attachment')).toBe(false);
    });
  });

  describe('removal and deletion', () => {
    it('removing a chip deletes the attachment', async () => {
      const sid = await newSession(studentA());
      const { body } = await upload(studentA(), sid, Buffer.from('draft'), 'd.txt').expect(201);
      await request(app.getHttpServer())
        .delete(`/api/v1/ai-counsellor/sessions/${sid}/attachments/${body.data.attachmentId}`)
        .set('Authorization', studentA())
        .expect(200);
      expect(await attachmentModel.countDocuments({ attachmentId: body.data.attachmentId })).toBe(0);
    });

    it('deleting the conversation deletes its attachments', async () => {
      const sid = await newSession(studentA());
      await upload(studentA(), sid, Buffer.from('to be deleted'), 'd.txt').expect(201);
      await request(app.getHttpServer()).delete(`/api/v1/ai-counsellor/sessions/${sid}`).set('Authorization', studentA()).expect(200);
      expect(await attachmentModel.countDocuments({ sessionId: sid })).toBe(0);
    });
  });
});
