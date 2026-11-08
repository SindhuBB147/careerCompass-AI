import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { Document } from 'mongoose';

export type AiConversationAttachmentDocument = AiConversationAttachment & Document;

export const ATTACHMENT_KINDS = ['pdf', 'docx', 'txt'] as const;
export type AttachmentKind = typeof ATTACHMENT_KINDS[number];

/**
 * A file a student attached to one AI Counsellor conversation. Only the
 * text extracted from the file is kept (AES-256-GCM encrypted at rest); the
 * uploaded bytes are discarded after extraction. It is never added to the
 * shared knowledge base. It is only ever read back for the same userId +
 * sessionId, as conversation-scoped context for that student's own
 * questions.
 */
@Schema({ timestamps: true })
export class AiConversationAttachment {
  @Prop({ required: true }) userId: string;
  @Prop({ required: true }) sessionId: string;
  @Prop({ required: true, unique: true }) attachmentId: string;
  @Prop({ required: true, maxlength: 160 }) filename: string;
  // Explicit type: a union alias emits no usable design:type metadata under
  // transpile-only builds (ts-node-dev), so Mongoose can't infer it.
  @Prop({ required: true, type: String, enum: ATTACHMENT_KINDS }) kind: AttachmentKind;
  @Prop({ required: true }) mimeType: string;
  @Prop({ required: true, min: 0 }) sizeBytes: number;
  @Prop() pageCount?: number;
  @Prop({ required: true, min: 0 }) charCount: number;
  // True when the file had more text than CareerCompass stores per file.
  @Prop({ default: false }) truncated: boolean;
  // `select: false` means a query must opt in with `.select('+textEncrypted')`
  // to read it, so no listing or admin view can return a student's file
  // text by accident.
  @Prop({ required: true, select: false }) textEncrypted: string;
  // Set when the attachment is first sent with a message. Only sent
  // attachments become context for later questions in the conversation.
  @Prop() sentAt?: Date;
  // Uploads that are never sent expire through the TTL index below. Sending
  // the attachment clears this field.
  @Prop() expiresAt?: Date;
}

export const AiConversationAttachmentSchema = SchemaFactory.createForClass(AiConversationAttachment);
AiConversationAttachmentSchema.index({ userId: 1, sessionId: 1, createdAt: -1 });
AiConversationAttachmentSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });
