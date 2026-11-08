import {
  Controller, Delete, Get, Param, Post, Req, UploadedFile, UseInterceptors,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { Request } from 'express';
import { Roles } from '../../../common/decorators/auth.decorators';
import { AccessTokenPayload } from '../../auth/services/token.service';
import { CounsellorAttachmentService } from '../services/counsellor-attachment.service';
import { AttachmentUploadInterceptor } from '../interceptors/attachment-upload.interceptor';

type AuthReq = Request & { user: AccessTokenPayload };

/**
 * Student file attachments for one AI Counsellor conversation. These are
 * scoped to the student's own session and are not part of the admin
 * knowledge base (that's AdminCounsellorController's knowledge/upload).
 * There is deliberately no endpoint that returns a file's extracted text.
 */
@Controller('ai-counsellor/sessions/:sessionId/attachments')
@Roles('student')
export class CounsellorAttachmentController {
  constructor(private readonly attachments: CounsellorAttachmentService) {}

  @Post()
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @UseInterceptors(AttachmentUploadInterceptor)
  async upload(
    @Param('sessionId') sessionId: string,
    @UploadedFile() file: Express.Multer.File | undefined,
    @Req() req: AuthReq,
  ) {
    return { success: true, data: await this.attachments.upload(req.user.sub, sessionId, file) };
  }

  @Get()
  async list(@Param('sessionId') sessionId: string, @Req() req: AuthReq) {
    return { success: true, data: { attachments: await this.attachments.list(req.user.sub, sessionId) } };
  }

  @Delete(':attachmentId')
  async remove(@Param('sessionId') sessionId: string, @Param('attachmentId') attachmentId: string, @Req() req: AuthReq) {
    await this.attachments.remove(req.user.sub, sessionId, attachmentId);
    return { success: true, data: { attachmentId, deleted: true } };
  }
}
