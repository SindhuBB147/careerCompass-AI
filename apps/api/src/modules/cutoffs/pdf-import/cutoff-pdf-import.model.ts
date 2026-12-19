import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { Document, Schema as MongooseSchema } from 'mongoose';

export type CutoffPdfImportDocument = CutoffPdfImport & Document;
export type CutoffPdfImportRowDocument = CutoffPdfImportRow & Document;
export type CutoffMappingAliasDocument = CutoffMappingAlias & Document;

export const IMPORT_ROW_STATUSES = [
  'valid',
  'unmatched_college',
  'unmatched_branch',
  'unmatched_category',
  'duplicate',
  'suspicious',
] as const;
export type ImportRowStatus = typeof IMPORT_ROW_STATUSES[number];

export const IMPORT_ROW_DECISIONS = ['pending', 'approved', 'excluded'] as const;
export type ImportRowDecision = typeof IMPORT_ROW_DECISIONS[number];

/**
 * One uploaded cutoff PDF and its review lifecycle:
 * extracting → preview → (importing) → imported | partially_imported,
 * or failed / discarded. The original file is kept on disk for audit.
 */
@Schema({ timestamps: true, collection: 'cutoffpdfimports' })
export class CutoffPdfImport {
  @Prop({ required: true, unique: true }) importId: string;
  @Prop({ type: String, enum: ['extracting', 'preview', 'importing', 'imported', 'partially_imported', 'failed', 'discarded'], default: 'extracting' })
  status: string;

  @Prop({ type: MongooseSchema.Types.Mixed, required: true })
  file: { originalName: string; storedPath: string; sha256: string; sizeBytes: number; mimeType: string; pageCount?: number };

  /** Values read from the PDF itself, each with the line and page it came from. */
  @Prop({ type: MongooseSchema.Types.Mixed, default: null }) detected: Record<string, any> | null;
  /** Values the import will use (detected, or explicitly supplied by the admin when unreadable). */
  @Prop({ type: MongooseSchema.Types.Mixed, default: null })
  effective: { examCode: string; year: number; round: number; quota: string | null; quotaQualifier?: string | null; quotaByCategory?: boolean; counsellingAuthority: string | null; stream: string | null; roundLabel: string | null } | null;
  @Prop({ type: MongooseSchema.Types.Mixed, default: null }) adminExpected: Record<string, any> | null;
  @Prop({ type: [String], default: [] }) blockers: string[];
  @Prop({ type: [String], default: [] }) warnings: string[];

  @Prop({ type: MongooseSchema.Types.Mixed, default: null })
  extraction: {
    method: string; ocrEngine?: string; scannedPages: number[]; pageCount: number; tables: number; courseRows: number;
    cells: number; rankCells: number; emptyCells: number; tablesSpanningPages: Array<{ collegeCode: string | null; fromPage: number; toPage: number }>;
    pageStats: Array<{ page: number; tables: number; rows: number; cells: number; textItems: number }>;
    headerLayouts: string[][]; parserWarnings: string[]; durationMs: number;
  } | null;

  @Prop({ type: MongooseSchema.Types.Mixed, default: {} }) summary: Record<string, number>;
  @Prop({ type: MongooseSchema.Types.Mixed, default: null }) report: Record<string, any> | null;
  @Prop({ type: String, default: null }) error: string | null;
  /** Earlier import of the identical file (same SHA-256), if any. */
  @Prop({ type: MongooseSchema.Types.Mixed, default: null }) previousImportOfSameFile: { importId: string; status: string; createdAt: Date } | null;

  @Prop({ required: true }) uploadedBy: string;
  @Prop({ type: [MongooseSchema.Types.Mixed], default: [] })
  confirmations: Array<{ by: string; at: Date; imported: number; skippedDuplicates: number; failed: number; cutoffImportLogId: string }>;
  @Prop({ type: Date, default: null }) importedAt: Date | null;
}

export const CutoffPdfImportSchema = SchemaFactory.createForClass(CutoffPdfImport);
CutoffPdfImportSchema.index({ createdAt: -1 });
CutoffPdfImportSchema.index({ 'file.sha256': 1 });
CutoffPdfImportSchema.index({ 'effective.examCode': 1, 'effective.year': 1, 'effective.round': 1 });

/**
 * One extracted cutoff cell (college × course × category) and how it maps
 * onto existing colleges and courses. Rows are never deleted by review
 * actions; they are re-validated, approved or excluded.
 */
@Schema({ timestamps: true, collection: 'cutoffpdfimportrows' })
export class CutoffPdfImportRow {
  @Prop({ required: true, index: true }) importId: string;
  /** Stable within an import: page, table, row and column. */
  @Prop({ required: true }) rowKey: string;
  @Prop({ required: true }) page: number;
  @Prop({ required: true }) tableIndex: number;
  @Prop({ required: true }) rowIndexInTable: number;

  @Prop({ type: MongooseSchema.Types.Mixed, required: true })
  source: {
    collegeCode: string | null; collegeHeading: string | null; courseName: string; courseNameLines: string[]; courseCode?: string | null;
    derived?: { allotments: number; lowestRank: number; closingSerial: number; statuses: Record<string, number> };
    category: string; rawValue: string; wrapped: boolean; seatType: string | null; tableContinued: boolean; pageEnd: number;
    rowIssues: Array<{ code: string; message: string; column?: string }>;
  };

  /** Rank exactly as printed, as a number (KEA prints tie-broken ranks such as 7848.5). */
  @Prop({ type: Number, default: null }) rank: number | null;
  @Prop({ type: String, default: null }) rankText: string | null;

  @Prop({ type: MongooseSchema.Types.Mixed, default: {} })
  mapping: {
    collegeId?: string | null; collegeName?: string | null; collegeMethod?: string | null; collegeNameScore?: number | null;
    courseId?: string | null; courseName?: string | null; branchCode?: string | null; branchMethod?: string | null;
    category?: string | null; categoryValid?: boolean; candidates?: Array<{ id: string; name: string; reason: string }>;
  };

  @Prop({ type: String, enum: IMPORT_ROW_STATUSES, required: true, index: true }) status: ImportRowStatus;
  @Prop({ type: [MongooseSchema.Types.Mixed], default: [] }) issues: Array<{ code: string; message: string }>;
  @Prop({ type: MongooseSchema.Types.Mixed, default: null })
  duplicate: { kind: 'existing_identical' | 'existing_conflict' | 'in_source'; cutoffId?: string; existingRank?: number; otherRowKeys?: string[] } | null;

  @Prop({ type: String, enum: IMPORT_ROW_DECISIONS, default: 'pending' }) decision: ImportRowDecision;
  @Prop({ type: MongooseSchema.Types.Mixed, default: null }) decisionBy: { adminId: string; at: Date; note?: string } | null;

  @Prop({ type: String, enum: ['not_imported', 'inserted', 'skipped_duplicate', 'failed'], default: 'not_imported' }) outcome: string;
  @Prop({ type: String, default: null }) cutoffId: string | null;
  @Prop({ type: String, default: null }) outcomeMessage: string | null;
}

export const CutoffPdfImportRowSchema = SchemaFactory.createForClass(CutoffPdfImportRow);
CutoffPdfImportRowSchema.index({ importId: 1, rowKey: 1 }, { unique: true });
CutoffPdfImportRowSchema.index({ importId: 1, status: 1 });
CutoffPdfImportRowSchema.index({ importId: 1, 'source.collegeCode': 1 });
CutoffPdfImportRowSchema.index({ importId: 1, 'source.category': 1 });
CutoffPdfImportRowSchema.index({ importId: 1, page: 1 });

/**
 * Admin-verified name/code mappings that the importer may reuse. This is
 * the only way a printed name (rather than an official code) maps a row:
 * an admin confirmed it once, and it is recorded with who and when.
 */
@Schema({ timestamps: true, collection: 'cutoffmappingaliases' })
export class CutoffMappingAlias {
  @Prop({ required: true }) examCode: string;
  /**
   * KEA reuses code letters across streams (agriculture "P001" is not another
   * list's "P001"), so a confirmed mapping applies only within its stream.
   */
  @Prop({ type: String, default: 'Engineering' }) stream: string;
  @Prop({ type: String, enum: ['college', 'branch'], required: true }) kind: 'college' | 'branch';
  /** Official code printed in the PDF (college code). */
  @Prop({ required: true }) sourceCollegeCode: string;
  /** Compact key of the printed course name (branch aliases only). */
  @Prop({ type: String, default: null }) sourceNameKey: string | null;
  @Prop({ type: String, default: null }) sourceName: string | null;
  @Prop({ required: true }) collegeId: string;
  @Prop({ type: String, default: null }) courseId: string | null;
  @Prop({ type: String, default: null }) courseName: string | null;
  @Prop({ required: true }) verifiedBy: string;
  @Prop({ type: String, default: null }) importId: string | null;
  @Prop({ type: String, default: '' }) note: string;
  @Prop({ default: true }) active: boolean;
  /** Counselling years the mapping applies to; unset = every year. KEA reassigns some codes between years. */
  @Prop({ type: [Number], default: undefined }) years?: number[];
}

export const CutoffMappingAliasSchema = SchemaFactory.createForClass(CutoffMappingAlias);
CutoffMappingAliasSchema.index({ examCode: 1, stream: 1, kind: 1, sourceCollegeCode: 1, sourceNameKey: 1 }, { unique: true, partialFilterExpression: { active: true }, name: 'exam_stream_kind_code_name_unique' });
