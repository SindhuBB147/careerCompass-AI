import { HttpStatus, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import * as crypto from 'crypto';
import * as path from 'path';
import { DomainException } from '../../../common/filters/domain.exception';
import { decryptSecret, encryptSecret } from '../../security/utils/crypto.util';
import { AiConversation, AiConversationDocument } from '../models/ai-conversation.model';
import {
  AiConversationAttachment, AiConversationAttachmentDocument, AttachmentKind,
} from '../models/ai-conversation-attachment.model';
import { AttachmentTextExtractorService } from './attachment-text-extractor.service';
import { DetectedDocumentDetails, detectDocumentDetails } from './counsellor-profile.service';

export const MAX_ATTACHMENTS_PER_SESSION = 10;
export const MAX_ATTACHMENTS_PER_MESSAGE = 3;
// How long an uploaded-but-never-sent attachment is kept.
const PENDING_TTL_MS = 24 * 60 * 60 * 1000;
const MAX_FILENAME_CHARS = 120;

export interface AttachmentSummary {
  attachmentId: string;
  filename: string;
  kind: AttachmentKind;
  mimeType: string;
  sizeBytes: number;
  pageCount?: number;
  charCount: number;
  truncated: boolean;
  sent: boolean;
  createdAt?: Date;
  /**
   * Exam/rank/category spotted in the file on upload (e.g. a rank card).
   * Returned once, never stored here — the student confirms before any of
   * it is saved to their profile.
   */
  detectedDetails?: DetectedDocumentDetails;
}

/** What gets stored on the chat message: a label, never the file text. */
export interface MessageAttachmentRef {
  attachmentId: string;
  filename: string;
  kind: AttachmentKind;
  sizeBytes: number;
}

/** Decrypted attachment text, for building this conversation's AI context only. */
export interface AttachmentContextSource {
  attachmentId: string;
  filename: string;
  kind: AttachmentKind;
  pageCount?: number;
  truncated: boolean;
  text: string;
  /** Sent with the message being answered right now. */
  current: boolean;
}

export interface UploadedAttachmentFile {
  originalname: string;
  buffer: Buffer;
  size: number;
}

/**
 * Multer decodes multipart filenames as latin1, so a UTF-8 name such as
 * "ಅಂಕಪಟ್ಟಿ.pdf" arrives garbled. Re-decode it, keep only the base name,
 * and strip control characters.
 */
export function sanitizeFilename(original: string): string {
  let name = original;
  const reDecoded = Buffer.from(original, 'latin1').toString('utf8');
  if (!reDecoded.includes('�')) name = reDecoded;
  // eslint-disable-next-line no-control-regex
  name = path.basename(name.replace(/\\/g, '/')).replace(/[\u0000-\u001F\u007F]/g, '').trim();
  if (name.length > MAX_FILENAME_CHARS) {
    const ext = path.extname(name).slice(0, 10);
    name = name.slice(0, MAX_FILENAME_CHARS - ext.length) + ext;
  }
  return name || 'attachment';
}

/**
 * Per-student, per-conversation file attachments for the AI Counsellor.
 * Every read and write is filtered by both userId and sessionId, so one
 * student can never reach another student's attachment, even with a
 * guessed attachmentId. Text is encrypted with the platform's AES-256-GCM
 * helper (security/utils/crypto.util). The key is derived from
 * SECURITY_ENCRYPTION_KEY with HKDF, so it differs from the 2FA secret key.
 */
@Injectable()
export class CounsellorAttachmentService {
  constructor(
    @InjectModel(AiConversationAttachment.name) private readonly attachmentModel: Model<AiConversationAttachmentDocument>,
    @InjectModel(AiConversation.name) private readonly convModel: Model<AiConversationDocument>,
    private readonly extractor: AttachmentTextExtractorService,
    private readonly config: ConfigService,
  ) {}

  async upload(userId: string, sessionId: string, file: UploadedAttachmentFile | undefined): Promise<AttachmentSummary> {
    if (!file?.buffer) {
      throw new DomainException('VALIDATION_ERROR', 'Choose a file to attach.', HttpStatus.BAD_REQUEST);
    }
    await this.assertOwnsActiveSession(userId, sessionId);

    const existing = await this.attachmentModel.countDocuments({ userId, sessionId }).exec();
    if (existing >= MAX_ATTACHMENTS_PER_SESSION) {
      throw new DomainException(
        'ATTACHMENT_LIMIT_REACHED',
        `A conversation can have at most ${MAX_ATTACHMENTS_PER_SESSION} attachments. Start a new chat to attach more files.`,
        HttpStatus.CONFLICT,
      );
    }

    const filename = sanitizeFilename(file.originalname ?? '');
    const extracted = await this.extractor.extract(filename, file.buffer);

    const doc = await this.attachmentModel.create({
      userId,
      sessionId,
      attachmentId: `att_${crypto.randomBytes(12).toString('hex')}`,
      filename,
      kind: extracted.kind,
      mimeType: extracted.mimeType,
      sizeBytes: file.size ?? file.buffer.length,
      pageCount: extracted.pageCount,
      charCount: extracted.text.length,
      truncated: extracted.truncated,
      textEncrypted: encryptSecret(extracted.text, this.encryptionKey()),
      expiresAt: new Date(Date.now() + PENDING_TTL_MS),
    });
    const detected = detectDocumentDetails(extracted.text);
    return { ...this.toSummary(doc), ...(Object.keys(detected).length ? { detectedDetails: detected } : {}) };
  }

  async list(userId: string, sessionId: string): Promise<AttachmentSummary[]> {
    await this.assertOwnsSession(userId, sessionId);
    const docs = await this.attachmentModel.find({ userId, sessionId }).sort({ createdAt: 1 }).exec();
    return docs.map(d => this.toSummary(d));
  }

  async remove(userId: string, sessionId: string, attachmentId: string): Promise<void> {
    const result = await this.attachmentModel.deleteOne({ userId, sessionId, attachmentId }).exec();
    if (result.deletedCount === 0) {
      throw new DomainException('NOT_FOUND', 'Attachment not found.', HttpStatus.NOT_FOUND);
    }
  }

  /**
   * Validates the attachment IDs sent with a message (all must belong to
   * this user and conversation) and marks them sent, so they persist as
   * context for the rest of the conversation. Returns the labels to store
   * on the user's chat message.
   */
  async attachToMessage(userId: string, sessionId: string, attachmentIds: string[] | undefined): Promise<MessageAttachmentRef[]> {
    const ids = [...new Set(attachmentIds ?? [])];
    if (!ids.length) return [];
    if (ids.length > MAX_ATTACHMENTS_PER_MESSAGE) {
      throw new DomainException('VALIDATION_ERROR', `Attach at most ${MAX_ATTACHMENTS_PER_MESSAGE} files to one message.`, HttpStatus.BAD_REQUEST);
    }
    const docs = await this.attachmentModel.find({ userId, sessionId, attachmentId: { $in: ids } }).exec();
    if (docs.length !== ids.length) {
      throw new DomainException(
        'ATTACHMENT_NOT_FOUND',
        'An attached file is no longer available. Remove it and attach it again.',
        HttpStatus.NOT_FOUND,
      );
    }
    await this.attachmentModel.updateMany(
      { userId, sessionId, attachmentId: { $in: ids } },
      { $set: { sentAt: new Date() }, $unset: { expiresAt: 1 } },
    ).exec();
    const byId = new Map(docs.map(d => [d.attachmentId, d]));
    return ids.map(id => {
      const d = byId.get(id)!;
      return { attachmentId: d.attachmentId, filename: d.filename, kind: d.kind, sizeBytes: d.sizeBytes };
    });
  }

  /**
   * Decrypted text of this conversation's attachments for the AI context:
   * the ones sent with the current message first, then earlier sent ones,
   * newest first. Uploads that were never sent are left out.
   */
  async contextSources(userId: string, sessionId: string, currentIds: string[] = [], limit = 3): Promise<AttachmentContextSource[]> {
    const docs = await this.attachmentModel
      .find({ userId, sessionId, $or: [{ sentAt: { $exists: true } }, { attachmentId: { $in: currentIds } }] })
      .select('+textEncrypted')
      .sort({ createdAt: -1 })
      .limit(MAX_ATTACHMENTS_PER_SESSION)
      .exec();
    const current = new Set(currentIds);
    const sources: AttachmentContextSource[] = [];
    for (const d of docs) {
      try {
        sources.push({
          attachmentId: d.attachmentId,
          filename: d.filename,
          kind: d.kind,
          pageCount: d.pageCount,
          truncated: d.truncated,
          text: decryptSecret(d.textEncrypted, this.encryptionKey()),
          current: current.has(d.attachmentId),
        });
      } catch {
        // Undecryptable (e.g. the key was rotated): leave it out rather
        // than fail the student's question.
      }
    }
    return sources.sort((a, b) => Number(b.current) - Number(a.current)).slice(0, limit);
  }

  async deleteForSession(userId: string, sessionId: string): Promise<void> {
    await this.attachmentModel.deleteMany({ userId, sessionId }).exec();
  }

  async deleteAllForUser(userId: string): Promise<void> {
    await this.attachmentModel.deleteMany({ userId }).exec();
  }

  // ── Helpers ─────────────────────────────────────────────────────────────────

  private async assertOwnsSession(userId: string, sessionId: string): Promise<void> {
    if (!(await this.convModel.exists({ sessionId, userId }).exec())) {
      throw new DomainException('NOT_FOUND', 'Session not found.', HttpStatus.NOT_FOUND);
    }
  }

  private async assertOwnsActiveSession(userId: string, sessionId: string): Promise<void> {
    if (!(await this.convModel.exists({ sessionId, userId, status: 'active' }).exec())) {
      throw new DomainException('NOT_FOUND', 'Session not found or already closed.', HttpStatus.NOT_FOUND);
    }
  }

  /** Purpose-bound subkey: same master secret as 2FA, different key bytes. */
  private encryptionKey(): string | undefined {
    const master = this.config.get<string>('SECURITY_ENCRYPTION_KEY');
    // Without a valid master key, crypto.util falls back to its dev-only key,
    // exactly as the 2FA service does.
    if (!master || !/^[0-9a-f]{64}$/i.test(master)) return undefined;
    return Buffer.from(
      crypto.hkdfSync('sha256', Buffer.from(master, 'hex'), Buffer.alloc(0), 'careercompass:counsellor-attachments:v1', 32),
    ).toString('hex');
  }

  private toSummary(d: AiConversationAttachmentDocument): AttachmentSummary {
    return {
      attachmentId: d.attachmentId,
      filename: d.filename,
      kind: d.kind,
      mimeType: d.mimeType,
      sizeBytes: d.sizeBytes,
      pageCount: d.pageCount ?? undefined,
      charCount: d.charCount,
      truncated: d.truncated,
      sent: Boolean(d.sentAt),
      createdAt: (d as unknown as { createdAt?: Date }).createdAt,
    };
  }
}
