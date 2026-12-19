import { Body, Controller, Get, HttpStatus, Param, Post, Query, Req, Res, UploadedFile, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { Request, Response } from 'express';
import { Type } from 'class-transformer';
import { ArrayMaxSize, IsArray, IsBoolean, IsIn, IsInt, IsOptional, IsString, Max, MaxLength, Min } from 'class-validator';
import { Roles } from '../../../common/decorators/auth.decorators';
import { DomainException } from '../../../common/filters/domain.exception';
import { AccessTokenPayload } from '../../auth/services/token.service';
import { CutoffPdfImportService, MAX_CUTOFF_PDF_BYTES } from './cutoff-pdf-import.service';
import { IMPORT_ROW_DECISIONS, IMPORT_ROW_STATUSES } from './cutoff-pdf-import.model';

type AdminReq = Request & { user: AccessTokenPayload };

export class UploadCutoffPdfDto {
  @IsOptional() @IsIn(['KCET', 'COMEDK', 'NEET']) examCode?: string;
  @IsOptional() @Type(() => Number) @IsInt() @Min(2000) @Max(2100) year?: number;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(10) round?: number;
  @IsOptional() @IsString() @MaxLength(60) quota?: string;
}

export class ImportRowQueryDto {
  @IsOptional() @IsIn(IMPORT_ROW_STATUSES as unknown as string[]) status?: string;
  @IsOptional() @IsString() @MaxLength(10) collegeCode?: string;
  @IsOptional() @IsString() @MaxLength(10) category?: string;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) page?: number;
  @IsOptional() @IsIn(IMPORT_ROW_DECISIONS as unknown as string[]) decision?: string;
  @IsOptional() @IsIn(['not_imported', 'inserted', 'skipped_duplicate', 'failed']) outcome?: string;
  @IsOptional() @IsString() @MaxLength(60) issue?: string;
  @IsOptional() @IsString() @MaxLength(100) search?: string;
  @IsOptional() @Type(() => Number) @IsInt() @Min(0) offset?: number;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(500) limit?: number;
}

export class ResolveCollegeDto {
  @IsString() @MaxLength(10) collegeCode: string;
  @IsString() @MaxLength(64) collegeId: string;
  @IsOptional() @IsString() @MaxLength(300) note?: string;
}

export class ResolveBranchDto {
  @IsString() @MaxLength(10) collegeCode: string;
  @IsString() @MaxLength(300) courseName: string;
  @IsOptional() @IsString() @MaxLength(80) courseId?: string;
  @IsOptional() @IsBoolean() useOfficialCode?: boolean;
  @IsOptional() @IsString() @MaxLength(300) note?: string;
}

export class RowDecisionDto {
  @IsIn(['approved', 'excluded', 'pending']) decision: 'approved' | 'excluded' | 'pending';
  @IsOptional() @IsArray() @ArrayMaxSize(5000) @IsString({ each: true }) rowIds?: string[];
  @IsOptional() @IsIn(IMPORT_ROW_STATUSES as unknown as string[]) status?: string;
  @IsOptional() @IsString() @MaxLength(60) issue?: string;
  @IsOptional() @IsString() @MaxLength(300) note?: string;
}

/**
 * Admin workflow for official round-wise cutoff PDFs:
 * upload → preview → review/correct mappings → confirm → report.
 */
@Controller('admin/cutoffs/pdf-imports')
export class CutoffPdfImportController {
  constructor(private readonly svc: CutoffPdfImportService) {}

  @Post() @Roles('data_manager', 'super_admin')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: MAX_CUTOFF_PDF_BYTES } }))
  async upload(@UploadedFile() file: Express.Multer.File, @Body() dto: UploadCutoffPdfDto, @Req() req: AdminReq) {
    if (!file) throw new DomainException('VALIDATION_ERROR', 'A PDF file is required.', HttpStatus.BAD_REQUEST);
    const data = await this.svc.upload(file, req.user?.sub || 'admin', {
      ...(dto.examCode ? { examCode: dto.examCode } : {}),
      ...(dto.year ? { year: dto.year } : {}),
      ...(dto.round ? { round: dto.round } : {}),
      ...(dto.quota ? { quota: dto.quota } : {}),
    });
    return { success: true, data };
  }

  @Get() @Roles('data_manager', 'super_admin')
  async list() {
    return { success: true, data: { imports: await this.svc.listImports() } };
  }

  @Get(':importId') @Roles('data_manager', 'super_admin')
  async get(@Param('importId') importId: string) {
    return { success: true, data: await this.svc.getImport(importId) };
  }

  @Get(':importId/rows') @Roles('data_manager', 'super_admin')
  async rows(@Param('importId') importId: string, @Query() q: ImportRowQueryDto) {
    return { success: true, data: await this.svc.listRows(importId, q) };
  }

  @Get(':importId/review-groups') @Roles('data_manager', 'super_admin')
  async groups(@Param('importId') importId: string) {
    return { success: true, data: await this.svc.reviewGroups(importId) };
  }

  @Post(':importId/revalidate') @Roles('data_manager', 'super_admin')
  async revalidate(@Param('importId') importId: string) {
    return { success: true, data: { summary: await this.svc.revalidate(importId) } };
  }

  @Post(':importId/resolve-college') @Roles('data_manager', 'super_admin')
  async resolveCollege(@Param('importId') importId: string, @Body() dto: ResolveCollegeDto, @Req() req: AdminReq) {
    const summary = await this.svc.resolveCollege(importId, dto.collegeCode, dto.collegeId, req.user?.sub || 'admin', dto.note);
    return { success: true, data: { summary } };
  }

  @Post(':importId/resolve-branch') @Roles('data_manager', 'super_admin')
  async resolveBranch(@Param('importId') importId: string, @Body() dto: ResolveBranchDto, @Req() req: AdminReq) {
    const summary = await this.svc.resolveBranch(importId, dto.collegeCode, dto.courseName, { courseId: dto.courseId, useOfficialCode: dto.useOfficialCode }, req.user?.sub || 'admin', dto.note);
    return { success: true, data: { summary } };
  }

  @Post(':importId/resolve-branches/official-codes') @Roles('data_manager', 'super_admin')
  async resolveOfficial(@Param('importId') importId: string, @Req() req: AdminReq) {
    return { success: true, data: await this.svc.resolveAllOfficialBranches(importId, req.user?.sub || 'admin') };
  }

  @Post(':importId/decisions') @Roles('data_manager', 'super_admin')
  async decide(@Param('importId') importId: string, @Body() dto: RowDecisionDto, @Req() req: AdminReq) {
    const data = await this.svc.setDecision(importId, { rowIds: dto.rowIds, status: dto.status, issue: dto.issue }, dto.decision, req.user?.sub || 'admin', dto.note);
    return { success: true, data };
  }

  @Post(':importId/confirm') @Roles('data_manager', 'super_admin')
  async confirm(@Param('importId') importId: string, @Req() req: AdminReq) {
    return { success: true, data: await this.svc.confirm(importId, req.user?.sub || 'admin') };
  }

  @Post(':importId/discard') @Roles('data_manager', 'super_admin')
  async discard(@Param('importId') importId: string, @Req() req: AdminReq) {
    return { success: true, data: await this.svc.discard(importId, req.user?.sub || 'admin') };
  }

  @Get(':importId/report') @Roles('data_manager', 'super_admin')
  async report(@Param('importId') importId: string, @Query('format') format: string | undefined, @Res() res: Response) {
    if (format === 'csv') {
      const csv = await this.svc.reportCsv(importId);
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="${importId}-rows.csv"`);
      res.send(csv);
      return;
    }
    const report = await this.svc.buildReport(importId);
    if (format === 'json') {
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="${importId}-report.json"`);
      res.send(JSON.stringify(report, null, 2));
      return;
    }
    res.json({ success: true, data: report });
  }

  @Get(':importId/file') @Roles('data_manager', 'super_admin')
  async file(@Param('importId') importId: string, @Res() res: Response) {
    const { buffer, fileName } = await this.svc.readOriginal(importId);
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `inline; filename="${fileName.replace(/[^\w.\- ]/g, '_')}"`);
    res.send(buffer);
  }
}
