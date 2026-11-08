import {
  ArrayMaxSize, IsArray, IsBoolean, IsIn, IsInt, IsOptional, IsString, Max, Min, MaxLength, MinLength, Matches,
} from 'class-validator';
import { Transform } from 'class-transformer';

export class StartSessionDto {
  @IsOptional() @IsString() @MaxLength(2000) initialMessage?: string;
}

export class SendMessageDto {
  @Transform(({ value }) => typeof value === 'string' ? value.trim() : value)
  @IsString() @MinLength(1) @MaxLength(2000) @Matches(/\S/, { message: 'Question cannot be empty.' }) content: string;

  // IDs returned by POST /ai-counsellor/sessions/:sessionId/attachments.
  // Ownership is checked in CounsellorAttachmentService.attachToMessage.
  @IsOptional() @IsArray() @ArrayMaxSize(3)
  @Matches(/^att_[a-f0-9]{24}$/, { each: true, message: 'Invalid attachment id.' })
  attachmentIds?: string[];
}

export class ListSessionsQueryDto {
  @IsOptional() @IsString() @MaxLength(100) q?: string;
}

export class UpdateSessionDto {
  @IsOptional() @Transform(({ value }) => typeof value === 'string' ? value.trim() : value)
  @IsString() @MinLength(1) @MaxLength(80) @Matches(/\S/, { message: 'Title cannot be empty.' }) title?: string;

  @IsOptional() @IsBoolean() pinned?: boolean;
}

/** Fields the AI Counsellor reads for personalised answers. Stored on the User profile. */
export class UpdateCounsellorProfileDto {
  @IsOptional() @IsIn(['KCET', 'COMEDK', 'NEET']) exam?: string;
  @IsOptional() @IsInt() @Min(1) @Max(2000000) rank?: number;
  @IsOptional() @IsInt() @Min(2015) @Max(2100) examYear?: number;
  @IsOptional() @IsIn(['', 'GM', 'SC', 'ST', 'Cat-1', '2A', '2B', '3A', '3B', 'EWS', 'KKR']) category?: string;
  @IsOptional() @IsArray() @ArrayMaxSize(2) @IsIn(['Rural Quota', 'Kannada Medium'], { each: true }) horizontalReservations?: string[];
  @IsOptional() @IsArray() @ArrayMaxSize(8) @IsString({ each: true }) @MaxLength(80, { each: true }) preferredBranches?: string[];
  @IsOptional() @IsArray() @ArrayMaxSize(6) @IsString({ each: true }) @MaxLength(60, { each: true }) preferredLocations?: string[];
  @IsOptional() @IsInt() @Min(0) @Max(10000000) budgetMax?: number;
  @IsOptional() @IsBoolean() hostelRequired?: boolean;
  @IsOptional() @IsInt() @Min(0) @Max(100000000) familyIncomeAnnual?: number;
  @IsOptional() @IsArray() @ArrayMaxSize(10) @IsString({ each: true }) @MaxLength(60, { each: true }) interests?: string[];
  @IsOptional() @IsString() @MaxLength(120) careerGoal?: string;
}

export class FeedbackDto {
  @IsString() sessionId: string;
  @IsInt() @Min(0) messageIndex: number;
  @IsIn(['up', 'down']) rating: 'up' | 'down';
  @IsOptional() @IsString() @MaxLength(1000) comment?: string;
}

export class KnowledgeUploadQueryDto {
  @IsOptional() @IsString() @MaxLength(200) title?: string;
  // Not an @IsIn() enum — valid values come from the knowledge_categories
  // DB table (ai-service GET /knowledge/categories), not a hardcoded list
  // here. An unknown code is still rejected — ai-service's doc_type ->
  // knowledge_categories FK constraint catches it (main.py's
  // ForeignKeyViolationError handling).
  @IsOptional() @IsString() @MaxLength(100) docType?: string;
}

export class ReindexDto {
  @IsOptional() @IsString() documentId?: string;
}

export class CreatePromptTemplateDto {
  @IsString() @MinLength(1) @MaxLength(200) name: string;
  @IsString() @MinLength(1) @MaxLength(20000) systemPrompt: string;
}

export class UpdatePromptTemplateDto {
  @IsString() @MinLength(1) @MaxLength(20000) systemPrompt: string;
}

export class SetLlmProviderDto {
  @IsIn(['azure_openai', 'openai', 'gemini', 'ollama', 'fallback'])
  provider: string;
}
