import {
  Body, Controller, Delete, Get, Param, Patch, Post, Query, Req, Res,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { Request, Response } from 'express';
import { CounsellorService } from '../services/counsellor.service';
import { CounsellorProfileService } from '../services/counsellor-profile.service';
import {
  StartSessionDto, SendMessageDto, FeedbackDto, ListSessionsQueryDto, UpdateSessionDto, UpdateCounsellorProfileDto,
} from '../dto/counsellor.dto';
import { AccessTokenPayload } from '../../auth/services/token.service';

type AuthReq = Request & { user: AccessTokenPayload };

/**
 * AI Counsellor API. Every route runs behind the global JWT guard and every
 * query is filtered by the caller's user id, so one student can never read,
 * rename or delete another student's conversation.
 */
@Controller('ai-counsellor')
export class CounsellorController {
  constructor(
    private readonly svc: CounsellorService,
    private readonly profiles: CounsellorProfileService,
  ) {}

  @Get('status')
  async status() {
    return { success: true, data: await this.svc.getStatus() };
  }

  @Get('profile')
  async profile(@Req() req: AuthReq) {
    return { success: true, data: await this.profiles.getProfile(req.user.sub) };
  }

  @Patch('profile')
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  async updateProfile(@Body() dto: UpdateCounsellorProfileDto, @Req() req: AuthReq) {
    return { success: true, data: await this.profiles.updateProfile(req.user.sub, dto) };
  }

  @Post('sessions')
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  async start(@Body() dto: StartSessionDto, @Req() req: AuthReq) {
    const session = await this.svc.startSession(req.user.sub, dto.initialMessage);
    return { success: true, data: session };
  }

  @Get('sessions')
  async listSessions(@Query() query: ListSessionsQueryDto, @Req() req: AuthReq) {
    return { success: true, data: { sessions: await this.svc.listSessions(req.user.sub, query.q) } };
  }

  /** Clear All — deletes every conversation (and its attachments) of the caller. */
  @Delete('sessions')
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  async clearAll(@Req() req: AuthReq) {
    const deleted = await this.svc.deleteAllSessions(req.user.sub);
    return { success: true, data: { deleted } };
  }

  @Post('sessions/:sessionId/messages')
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  async send(@Param('sessionId') sid: string, @Body() dto: SendMessageDto, @Req() req: AuthReq) {
    const msg = await this.svc.sendMessage(req.user.sub, sid, dto.content, dto.attachmentIds);
    return { success: true, data: msg };
  }

  @Post('sessions/:sessionId/messages/stream')
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  async sendStream(
    @Param('sessionId') sid: string,
    @Body() dto: SendMessageDto,
    @Req() req: AuthReq,
    @Res() res: Response,
  ) {
    await this.svc.sendMessageStream(req.user.sub, sid, dto.content, res, dto.attachmentIds);
  }

  /** Replaces the last answer with a fresh one for the same question. */
  @Post('sessions/:sessionId/regenerate/stream')
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  async regenerateStream(@Param('sessionId') sid: string, @Req() req: AuthReq, @Res() res: Response) {
    await this.svc.sendMessageStream(req.user.sub, sid, '', res, undefined, { regenerate: true });
  }

  @Get('sessions/:sessionId')
  async history(@Param('sessionId') sid: string, @Req() req: AuthReq) {
    const conv = await this.svc.getSession(req.user.sub, sid);
    return { success: true, data: conv };
  }

  /** Rename and/or pin. */
  @Patch('sessions/:sessionId')
  async update(@Param('sessionId') sid: string, @Body() dto: UpdateSessionDto, @Req() req: AuthReq) {
    return { success: true, data: await this.svc.updateSession(req.user.sub, sid, dto) };
  }

  @Delete('sessions/:sessionId')
  async remove(@Param('sessionId') sid: string, @Req() req: AuthReq) {
    await this.svc.deleteSession(req.user.sub, sid);
    return { success: true, data: { sessionId: sid, deleted: true } };
  }

  @Post('feedback')
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  async feedback(@Body() dto: FeedbackDto, @Req() req: AuthReq) {
    await this.svc.submitFeedback(req.user.sub, dto);
    return { success: true, data: { received: true } };
  }
}
