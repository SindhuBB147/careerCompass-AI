import { HttpStatus, Injectable, Logger } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { ConfigService } from '@nestjs/config';
import { Model, Types } from 'mongoose';
import { createHash, randomBytes } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import * as path from 'node:path';
import { DomainException } from '../../../common/filters/domain.exception';
import { CollegeRepository } from '../../colleges/repositories/college.repository';
import { Cutoff, CutoffConflict, CutoffConflictDocument, CutoffDocument, CutoffImportLog, CutoffImportLogDocument } from '../models/cutoff.model';
import {
  CutoffMappingAlias, CutoffMappingAliasDocument, CutoffPdfImport, CutoffPdfImportDocument, CutoffPdfImportRow,
  CutoffPdfImportRowDocument, IMPORT_ROW_STATUSES, ImportRowStatus,
} from './cutoff-pdf-import.model';
import { extractPdfText, PdfExtractionError } from './pdf-text-extractor';
import { parseCutoffGrid, ParsedCutoffGrid } from './cutoff-grid-table.parser';
import { isAllotmentList, parseAllotmentList } from './cutoff-allotment-list.parser';
import { detectPdfMetadata, DetectedPdfMetadata, SUPPORTED_KCET_STREAMS } from './cutoff-pdf-metadata';
import { CutoffRowMapper, MapperAlias, MapperCollege, UG_ENGINEERING_DEGREE } from './cutoff-row-mapper';
import { BRANCH_VOCABULARY, aliasForBranchName, aliasForCode, branchKey, splitDegreePrefix } from './kcet-branch-aliases';
import { categoryOnlyInQuotas, resolveQuota } from './cutoff-category-registry';

export const MAX_CUTOFF_PDF_BYTES = 25 * 1024 * 1024;
const MAX_PLAUSIBLE_RANK: Record<string, number> = { KCET: 400000, COMEDK: 200000, NEET: 2500000 };

export interface ExpectedMetadata {
  examCode?: string;
  year?: number;
  round?: number;
  quota?: string;
  /** Used only when the PDF title names no recognised stream; a different printed stream blocks the import. */
  stream?: string;
}

export interface RowQuery {
  status?: string;
  collegeCode?: string;
  category?: string;
  page?: number;
  decision?: string;
  outcome?: string;
  search?: string;
  issue?: string;
  offset?: number;
  limit?: number;
}

type Effective = NonNullable<CutoffPdfImport['effective']>;

type CourseLike = { courseId: string; name: string; degreeType?: string };

/**
 * Stream stored on a cutoff record. Normally the list's stream; KEA 2024 rows
 * (which print a course code) can be finer-grained:
 * - its single "Agriculture & Farm Science" list covers what later years split
 *   by college-code letter (N agriculture, F food science / dairy / fisheries,
 *   S agricultural engineering, V veterinary), so the row follows its code letter;
 * - its engineering lists carry architecture seats (code AR → B.Arch).
 */
export function rowStream(listStream: string | null | undefined, collegeCode: string | null, printedCourseCode: string | null, programme: string | null): string | null {
  if (printedCourseCode && listStream === 'Agriculture') {
    const letter = collegeCode?.trim().charAt(0).toUpperCase();
    return letter === 'V' ? 'Veterinary' : letter === 'F' ? 'FoodScience' : letter === 'S' ? 'AgriculturalEngineering' : 'Agriculture';
  }
  if (printedCourseCode && listStream === 'Engineering' && programme === 'B.Arch') return 'Architecture';
  // KEA's NEET lists can mix programmes ("MEDICAL / DENTAL" 2024): each record follows its own programme.
  if (listStream && ['Medical', 'Dental', 'AYUSH'].includes(listStream) && programme) {
    if (programme === 'MBBS') return 'Medical';
    if (programme === 'BDS') return 'Dental';
    if (['BAMS', 'BHMS', 'BUMS', 'BNYS'].includes(programme)) return 'AYUSH';
  }
  return listStream ?? null;
}

/**
 * The course ID a programme gets at a college that has no course record for
 * it, following the ID convention the catalogue already uses, plus the checks
 * that keep it from becoming a second ID for an existing programme:
 * - engineering: `<collegeId>-<official KEA code>` (as existing KCET history);
 * - Pharm-D: `<collegeId>-PHARMD` (as every existing Doctor of Pharmacy record).
 * Returns null when no such convention exists (map to an existing course instead).
 */
export function officialCourseTarget(collegeCode: string, branchCode: string | null | undefined, courses: CourseLike[]) {
  if (!branchCode) return null;
  const alias = aliasForCode(branchCode);
  if (alias) {
    const courseId = `${collegeCode.toUpperCase()}-${branchCode}`;
    return {
      courseId,
      canonicalName: alias.canonicalName,
      clash: courses.find(c => c.courseId !== courseId && branchKey(c.name) === branchKey(alias.canonicalName)) ?? null,
      // A course record the alias table cannot read could be this programme under another name.
      unrecognized: courses.filter(c => UG_ENGINEERING_DEGREE.test((c.degreeType ?? '').trim()) && !aliasForBranchName(splitDegreePrefix(c.name).base)),
      note: 'official KEA course code',
    };
  }
  if (branchCode === 'Pharma-D') {
    const courseId = `${collegeCode.toUpperCase()}-PHARMD`;
    return {
      courseId,
      canonicalName: 'Doctor of Pharmacy',
      clash: courses.find(c => c.courseId !== courseId && (/pharm\.?[-\s]?d\b/i.test(c.degreeType ?? '') || /doctor of pharmacy|pharm(a)?[-.\s]?d\b/i.test(c.name))) ?? null,
      unrecognized: [] as CourseLike[],
      note: 'catalogue convention <collegeId>-PHARMD',
    };
  }
  return null;
}

/** "Rest of Karnataka" + "Agriculturist (Practical)" → "Rest of Karnataka – Agriculturist (Practical)". */
export function withQualifier(quota: string, qualifier?: string | null): string {
  return qualifier && !quota.endsWith(qualifier) ? `${quota} – ${qualifier}` : quota;
}

/** Rows that the confirm step may import, given their review state. */
function isImportable(row: Pick<CutoffPdfImportRow, 'status' | 'decision' | 'duplicate'>): boolean {
  if (row.decision === 'excluded') return false;
  if (row.status === 'valid') return true;
  if (row.status === 'suspicious') return row.decision === 'approved';
  if (row.status === 'duplicate') return row.duplicate?.kind === 'in_source' && row.decision === 'approved';
  return false;
}

@Injectable()
export class CutoffPdfImportService {
  private readonly logger = new Logger(CutoffPdfImportService.name);
  private readonly storageRoot: string;

  constructor(
    @InjectModel(CutoffPdfImport.name) private readonly importModel: Model<CutoffPdfImportDocument>,
    @InjectModel(CutoffPdfImportRow.name) private readonly rowModel: Model<CutoffPdfImportRowDocument>,
    @InjectModel(CutoffMappingAlias.name) private readonly aliasModel: Model<CutoffMappingAliasDocument>,
    @InjectModel(Cutoff.name) private readonly cutoffModel: Model<CutoffDocument>,
    @InjectModel(CutoffConflict.name) private readonly conflictModel: Model<CutoffConflictDocument>,
    @InjectModel(CutoffImportLog.name) private readonly importLogModel: Model<CutoffImportLogDocument>,
    private readonly collegeRepo: CollegeRepository,
    config: ConfigService,
  ) {
    this.storageRoot = config.get<string>('CUTOFF_IMPORT_STORAGE_DIR') ?? path.join(process.cwd(), 'storage', 'cutoff-imports');
  }

  // ── Upload & extraction ─────────────────────────────────────────────────
  async upload(file: { buffer: Buffer; originalname: string; mimetype?: string; size: number }, adminId: string, expected: ExpectedMetadata = {}) {
    if (!file?.buffer?.length) throw new DomainException('VALIDATION_ERROR', 'A PDF file is required.', HttpStatus.BAD_REQUEST);
    if (file.size > MAX_CUTOFF_PDF_BYTES) throw new DomainException('VALIDATION_ERROR', 'The PDF exceeds the 25 MB limit.', HttpStatus.BAD_REQUEST);
    if (file.buffer.subarray(0, 5).toString('latin1') !== '%PDF-') {
      throw new DomainException('VALIDATION_ERROR', 'The file is not a PDF.', HttpStatus.BAD_REQUEST);
    }

    const sha256 = createHash('sha256').update(file.buffer).digest('hex');
    const importId = `PDF_${new Date().toISOString().replace(/[-:T]/g, '').slice(0, 14)}_${randomBytes(3).toString('hex')}`;
    const dir = path.join(this.storageRoot, importId);
    await mkdir(dir, { recursive: true });
    const storedPath = path.join(dir, `${sha256}.pdf`);
    await writeFile(storedPath, file.buffer, { flag: 'wx' });

    const previous = await this.importModel.findOne({ 'file.sha256': sha256, status: { $ne: 'discarded' } }).sort({ createdAt: -1 }).lean().exec();
    const doc = await this.importModel.create({
      importId,
      status: 'extracting',
      file: { originalName: file.originalname, storedPath: path.relative(process.cwd(), storedPath), sha256, sizeBytes: file.size, mimeType: 'application/pdf' },
      adminExpected: Object.keys(expected).length ? expected : null,
      uploadedBy: adminId,
      previousImportOfSameFile: previous ? { importId: previous.importId, status: previous.status, createdAt: (previous as any).createdAt } : null,
    });

    try {
      const started = Date.now();
      const text = await extractPdfText(file.buffer);
      // KEA UGNEET seat allotment lists (one row per candidate) have their own reader; closing ranks are derived from them.
      const parsed = isAllotmentList(text.pages) ? parseAllotmentList(text.pages) : parseCutoffGrid(text.pages, { vocabulary: BRANCH_VOCABULARY });
      const seatTypeLines = parsed.preamble.filter(l => /^Seat\s*Type\s*:/i.test(l.text));
      const detected = detectPdfMetadata(parsed.preamble, parsed.footers, seatTypeLines);
      const { effective, blockers, warnings } = this.resolveEffective(detected, expected, parsed, text.pageCount);

      const cells = parsed.rows.flatMap(r => r.cells);
      doc.detected = detected as any;
      doc.effective = effective;
      doc.blockers = blockers;
      doc.warnings = [...warnings, ...(previous ? [`This exact file (SHA-256 ${sha256.slice(0, 12)}…) was already uploaded as ${previous.importId} (${previous.status}).`] : [])];
      doc.file = { ...doc.file, pageCount: text.pageCount };
      doc.extraction = {
        method: text.extractionMethod, ocrEngine: text.ocrEngine, scannedPages: text.scannedPages, pageCount: text.pageCount,
        tables: parsed.tables.length, courseRows: parsed.rows.length, cells: cells.length,
        rankCells: cells.filter(c => c.raw !== '--' && c.raw !== '-').length,
        emptyCells: cells.filter(c => c.raw === '--' || c.raw === '-').length,
        tablesSpanningPages: parsed.tables.filter(t => t.spansPages).map(t => ({ collegeCode: t.collegeCode, fromPage: t.page, toPage: t.pageEnd })),
        pageStats: parsed.pageStats,
        headerLayouts: [...new Map(parsed.tables.map(t => [t.headers.join('|'), t.headers])).values()],
        parserWarnings: parsed.warnings,
        durationMs: Date.now() - started,
      };
      doc.markModified('file');
      await doc.save();

      await this.createRows(importId, parsed);
      await this.revalidate(importId);
      await this.importModel.updateOne({ importId }, { status: 'preview' }).exec();
    } catch (err) {
      const message = err instanceof PdfExtractionError ? err.message : `Extraction failed: ${(err as Error).message}`;
      this.logger.warn(`Cutoff PDF import ${importId} failed: ${message}`);
      await this.importModel.updateOne({ importId }, { status: 'failed', error: message }).exec();
    }
    return this.getImport(importId);
  }

  /**
   * Values the import will use. Detected values always win; an admin's
   * expected value only fills a value the PDF does not state, and any
   * disagreement between the two blocks the import.
   */
  private resolveEffective(detected: DetectedPdfMetadata, expected: ExpectedMetadata, parsed: ParsedCutoffGrid, pageCount: number) {
    const blockers = [...detected.blockers];
    const warnings = [...detected.warnings];
    const pick = <T>(label: string, value: T | null, wanted: T | undefined): T | null => {
      if (value !== null && value !== undefined) {
        if (wanted !== undefined && wanted !== null && String(wanted).toUpperCase() !== String(value).toUpperCase()) {
          blockers.push(`You selected ${label} "${wanted}", but the PDF states "${value}".`);
        }
        return value;
      }
      if (wanted !== undefined && wanted !== null && wanted !== '') {
        warnings.push(`${label} is not printed in the PDF; using the value you entered ("${wanted}").`);
        const idx = blockers.findIndex(b => b.toLowerCase().includes(label.toLowerCase()));
        if (idx >= 0) blockers.splice(idx, 1);
        return wanted;
      }
      return null;
    };
    const examCode = pick('exam', detected.examCode.value, expected.examCode?.toUpperCase() as any) as string | null;
    const year = pick('year', detected.year.value, expected.year);
    const round = pick('round', detected.round.value, expected.round);
    const quota = pick('quota', detected.quota.value, expected.quota);
    const stream = pick('stream', detected.stream.value, expected.stream as any) as string | null;
    if (expected.stream && !detected.stream.value && !SUPPORTED_KCET_STREAMS.includes(expected.stream as any)) blockers.push(`Stream "${expected.stream}" is not supported.`);
    if (expected.stream && !detected.stream.value) warnings.push(`PDF title: "${detected.title ?? ''}".`);

    // Every page must be accounted for, and footers must agree on the page total.
    const totals = new Set(parsed.footers.map(f => f.pageTotal).filter((n): n is number => typeof n === 'number'));
    if (totals.size > 1) blockers.push(`Page footers disagree on the page count (${[...totals].join(', ')}).`);
    if (totals.size === 1 && [...totals][0] !== pageCount) blockers.push(`Footers say ${[...totals][0]} pages but the file has ${pageCount}.`);
    const pagesWithoutTables = parsed.pageStats.filter(p => p.rows === 0).map(p => p.page);
    if (pagesWithoutTables.length) warnings.push(`No table rows were found on page(s) ${pagesWithoutTables.join(', ')}.`);
    if (!parsed.rows.length) blockers.push('No cutoff table rows were found in the PDF.');
    if (parsed.tables.some(t => t.headers.length !== parsed.tables[0].headers.length)) {
      warnings.push('Not every table has the same columns; each table is read with its own header row.');
    }

    const effective: Effective | null = examCode && year && round
      ? {
        examCode, year: Number(year), round: Number(round),
        quota: quota ? withQualifier(String(quota), detected.quotaQualifier) : null,
        quotaQualifier: detected.quotaQualifier ?? null,
        ...(detected.quotaByCategory ? { quotaByCategory: true } : {}),
        counsellingAuthority: detected.counsellingAuthority.value, stream, roundLabel: detected.roundLabel,
      }
      : null;
    if (!effective) blockers.push('Exam, year and round are all required before anything can be imported.');
    return { effective, blockers: [...new Set(blockers)], warnings: [...new Set(warnings)] };
  }

  private async createRows(importId: string, parsed: ParsedCutoffGrid) {
    const docs: Partial<CutoffPdfImportRow>[] = [];
    for (const row of parsed.rows) {
      for (const cell of row.cells) {
        if (cell.raw === '--' || cell.raw === '-') continue; // "no allotment" — counted, never a record
        docs.push({
          importId,
          rowKey: `p${row.page}-t${row.tableIndex}-r${row.rowIndexInTable}-${cell.category}`,
          page: row.page, tableIndex: row.tableIndex, rowIndexInTable: row.rowIndexInTable,
          source: {
            collegeCode: row.collegeCode, collegeHeading: row.collegeHeading, courseName: row.courseName, courseNameLines: row.courseNameLines, courseCode: row.courseCode,
            category: cell.category, rawValue: cell.raw, wrapped: cell.wrapped, seatType: row.seatType, tableContinued: row.tableContinued,
            pageEnd: row.pageEnd, rowIssues: row.issues,
            ...((row as any).derived ? { derived: (row as any).derived } : {}),
          },
          status: 'suspicious', decision: 'pending', outcome: 'not_imported',
        });
      }
      // A row whose course name was read but which printed no cell at all is malformed.
      if (!row.cells.length) {
        docs.push({
          importId, rowKey: `p${row.page}-t${row.tableIndex}-r${row.rowIndexInTable}-ROW`,
          page: row.page, tableIndex: row.tableIndex, rowIndexInTable: row.rowIndexInTable,
          source: {
            collegeCode: row.collegeCode, collegeHeading: row.collegeHeading, courseName: row.courseName, courseNameLines: row.courseNameLines, courseCode: row.courseCode,
            category: '', rawValue: '', wrapped: false, seatType: row.seatType, tableContinued: row.tableContinued, pageEnd: row.pageEnd,
            rowIssues: [...row.issues, { code: 'no_values', message: 'Row has no readable values.' }],
          },
          status: 'suspicious', decision: 'pending', outcome: 'not_imported',
        });
      }
    }
    for (let i = 0; i < docs.length; i += 2000) {
      await this.rowModel.insertMany(docs.slice(i, i + 2000), { ordered: false });
    }
  }

  // ── Mapping & validation ────────────────────────────────────────────────
  private async buildMapper(effective: Effective): Promise<CutoffRowMapper> {
    const colleges = await this.collegeRepo.getModel()
      .find({}, { collegeId: 1, name: 1, aliasNames: 1, status: 1, alternateAdmissionCodes: 1, 'courses.courseId': 1, 'courses.name': 1, 'courses.degreeType': 1, 'courses.discipline': 1 })
      .lean().exec();
    const mapperColleges: MapperCollege[] = colleges.map((c: any) => ({ ...c, id: c._id.toString() }));
    const aliases = await this.aliasModel.find({
      examCode: effective.examCode, stream: effective.stream ?? 'Engineering', active: true,
      $or: [{ years: { $exists: false } }, { years: null }, { years: { $size: 0 } }, { years: effective.year }],
    }).lean().exec();
    const history = await this.cutoffModel.aggregate<{ _id: { code: string; collegeId: string }; courses: string[] }>([
      { $match: { examCode: effective.examCode, status: 'verified', 'metadata.keaCollegeCode': { $exists: true } } },
      { $group: { _id: { code: '$metadata.keaCollegeCode', collegeId: '$collegeId' }, courses: { $addToSet: '$courseId' } } },
    ]).exec();
    const collegeCodeHistory = new Map<string, Set<string>>();
    const courseIdHistory = new Map<string, Set<string>>();
    for (const h of history) {
      const code = String(h._id.code).toUpperCase();
      collegeCodeHistory.set(code, (collegeCodeHistory.get(code) ?? new Set()).add(h._id.collegeId));
      const courses = courseIdHistory.get(h._id.collegeId) ?? new Set<string>();
      h.courses.forEach(c => courses.add(c));
      courseIdHistory.set(h._id.collegeId, courses);
    }
    return new CutoffRowMapper({
      examCode: effective.examCode, year: effective.year, stream: effective.stream,
      colleges: mapperColleges,
      aliases: aliases.map(a => ({ kind: a.kind, sourceCollegeCode: a.sourceCollegeCode, sourceNameKey: a.sourceNameKey, collegeId: a.collegeId, courseId: a.courseId, courseName: a.courseName } as MapperAlias)),
      maxPlausibleRank: MAX_PLAUSIBLE_RANK[effective.examCode] ?? 2500000,
      collegeCodeHistory, courseIdHistory,
    });
  }

  private rowQuota(effective: Effective, seatType: string | null, category?: string | null, courseName?: string | null): string | null {
    // KEA's NEET cutoff grids print the seat type in the course name ("BHMS-Govt", "BHMS-Priv"); like the allotment
    // lists, that seat type is the quota and the region travels in the category (GM / GMH).
    const neetSeat = effective.examCode === 'NEET' ? courseName?.match(/-\s*(GOVT|PRIV|MNG|NRI|OTHERS)\.?$/i)?.[1] : undefined;
    if (neetSeat) return resolveQuota('NEET', neetSeat);
    const seatQuota = seatType ? resolveQuota(effective.examCode, seatType) : null;
    if (!seatQuota && effective.quotaByCategory && category) {
      // Mixed-seat-type list (KEA 2024 private list): a column published in only one quota list belongs to that quota.
      const only = categoryOnlyInQuotas(effective.examCode, category);
      if (only?.length === 1) return withQualifier(only[0], effective.quotaQualifier);
    }
    return seatQuota ? withQualifier(seatQuota, effective.quotaQualifier) : effective.quota;
  }

  /**
   * Re-maps every row from its stored source text using the current
   * colleges, courses and verified aliases, then re-checks duplicates
   * against the database and within the PDF. Review decisions are kept.
   */
  async revalidate(importId: string) {
    const imp = await this.mustGet(importId);
    if (!imp.effective) {
      await this.rowModel.updateMany({ importId, outcome: { $ne: 'inserted' } }, {
        status: 'suspicious', issues: [{ code: 'metadata_unresolved', message: 'Exam, year or round could not be read from the PDF.' }],
      }).exec();
      return this.refreshSummary(importId);
    }
    const effective = imp.effective;
    const mapper = await this.buildMapper(effective);
    const rows = await this.rowModel.find({ importId }).lean().exec();

    // Rows imported earlier whose cutoff was since rolled back are importable again.
    const insertedIds = rows.filter(r => r.outcome === 'inserted' && r.cutoffId).map(r => r.cutoffId as string);
    const stillThere = new Set((await this.cutoffModel.find({ _id: { $in: insertedIds.map(id => new Types.ObjectId(id)) } }, { _id: 1 }).lean().exec()).map(d => d._id.toString()));

    type Work = { row: typeof rows[number]; status: ImportRowStatus; issues: Array<{ code: string; message: string }>; mapping: any; rank: number | null; rankText: string | null; key: string | null; quota: string | null; duplicate: CutoffPdfImportRow['duplicate']; outcome: string; cutoffId: string | null };
    const work: Work[] = rows.map(row => {
      const quota = this.rowQuota(effective, row.source.seatType, row.source.category, row.source.courseName);
      const m = row.source.category
        ? mapper.map({
          collegeCode: row.source.collegeCode, collegeHeading: row.source.collegeHeading, courseName: row.source.courseName,
          category: row.source.category, rawValue: row.source.rawValue, wrapped: row.source.wrapped, rowIssues: row.source.rowIssues ?? [], quota,
          courseCode: row.source.courseCode ?? null,
        })
        : { status: 'suspicious' as const, rank: null, rankText: null, issues: (row.source.rowIssues ?? []).map(i => ({ code: `row_${i.code}`, message: i.message })), mapping: {} as any };
      const status = (m.status === 'empty' ? 'suspicious' : m.status) as ImportRowStatus;
      const issues = [...m.issues];
      if (imp.blockers.length) issues.push(...imp.blockers.map(b => ({ code: 'import_blocked', message: b })));
      if (!quota) issues.push({ code: 'quota_unknown', message: 'The seat type / quota for this row is unknown.' });
      const mapped = ['valid', 'suspicious'].includes(status) && m.mapping.collegeId && m.mapping.courseId && m.mapping.categoryValid;
      const key = mapped ? [effective.examCode, effective.year, effective.round, quota, m.mapping.collegeId, m.mapping.courseId, row.source.category].join('|') : null;
      const outcome = row.outcome === 'inserted' && row.cutoffId && !stillThere.has(row.cutoffId) ? 'not_imported' : row.outcome;
      return {
        row, status: status === 'valid' && (!quota || imp.blockers.length) ? 'suspicious' : status, issues, mapping: m.mapping, rank: m.rank, rankText: m.rankText,
        key, quota, duplicate: null, outcome, cutoffId: outcome === 'not_imported' ? null : row.cutoffId,
      };
    });

    // Duplicates inside the PDF (two printed rows resolving to one record key).
    const byKey = new Map<string, Work[]>();
    for (const w of work) if (w.key && w.outcome !== 'inserted') byKey.set(w.key, [...(byKey.get(w.key) ?? []), w]);
    for (const group of byKey.values()) {
      if (group.length < 2) continue;
      for (const w of group) {
        w.duplicate = { kind: 'in_source', otherRowKeys: group.filter(o => o !== w).map(o => o.row.rowKey) };
        w.issues.push({ code: 'duplicate_in_source', message: `${group.length} printed rows map to the same college, branch, category and quota (pages ${[...new Set(group.map(o => o.row.page))].join(', ')}): ranks ${group.map(o => o.rankText).join(' / ')}.` });
        w.status = 'duplicate';
      }
    }

    // Duplicates against stored cutoffs (any status — archived rows still hold the unique key).
    const collegeIds = [...new Set(work.filter(w => w.key).map(w => w.mapping.collegeId as string))];
    const existing = collegeIds.length
      ? await this.cutoffModel.find({ examCode: effective.examCode, year: effective.year, round: effective.round, collegeId: { $in: collegeIds } },
        { collegeId: 1, courseId: 1, category: 1, quota: 1, closingRank: 1, status: 1, metadata: 1 }).lean().exec()
      : [];
    const existingByKey = new Map<string, typeof existing>();
    for (const e of existing) {
      const k = [e.collegeId, e.courseId, e.category].join('|');
      existingByKey.set(k, [...(existingByKey.get(k) ?? []), e]);
    }
    for (const w of work) {
      if (!w.key || w.duplicate) continue;
      const matches = (existingByKey.get([w.mapping.collegeId, w.mapping.courseId, w.row.source.category].join('|')) ?? [])
        .filter(e => e.quota === w.quota || e.quota === null || e.quota === undefined);
      // A row this very import inserted is not a duplicate of itself.
      const others = matches.filter(e => e._id.toString() !== w.cutoffId);
      if (!others.length) continue;
      const identical = others.find(e => e.closingRank === w.rank && e.status !== 'archived' && e.quota === w.quota);
      const first = identical ?? others[0];
      w.duplicate = identical
        ? { kind: 'existing_identical', cutoffId: first._id.toString(), existingRank: first.closingRank }
        : { kind: 'existing_conflict', cutoffId: first._id.toString(), existingRank: first.closingRank };
      const fromImport = (first.metadata as any)?.importId ? ` (imported by ${(first.metadata as any).importId})` : '';
      w.issues.push(identical
        ? { code: 'duplicate_existing', message: `Already stored with the same rank${fromImport}.` }
        : { code: 'duplicate_conflict', message: `A stored ${first.status} record${first.quota ? '' : ' with no quota'} has rank ${first.closingRank}${fromImport}; it will not be overwritten.` });
      w.status = 'duplicate';
    }

    const ops = work.map(w => ({
      updateOne: {
        filter: { _id: w.row._id },
        update: {
          $set: {
            status: w.outcome === 'inserted' ? 'valid' : w.status,
            issues: w.issues, mapping: w.mapping, rank: w.rank, rankText: w.rankText,
            duplicate: w.outcome === 'inserted' ? null : w.duplicate, outcome: w.outcome, cutoffId: w.cutoffId,
          },
        },
      },
    }));
    for (let i = 0; i < ops.length; i += 2000) await this.rowModel.bulkWrite(ops.slice(i, i + 2000) as any, { ordered: false });
    return this.refreshSummary(importId);
  }

  private async refreshSummary(importId: string) {
    const [byStatus, byOutcome, byDecision, importable] = await Promise.all([
      this.rowModel.aggregate([{ $match: { importId } }, { $group: { _id: '$status', n: { $sum: 1 } } }]).exec(),
      this.rowModel.aggregate([{ $match: { importId } }, { $group: { _id: '$outcome', n: { $sum: 1 } } }]).exec(),
      this.rowModel.aggregate([{ $match: { importId } }, { $group: { _id: '$decision', n: { $sum: 1 } } }]).exec(),
      this.rowModel.find({ importId, outcome: 'not_imported' }, { status: 1, decision: 1, duplicate: 1 }).lean().exec(),
    ]);
    const summary: Record<string, number> = { total: 0 };
    for (const s of IMPORT_ROW_STATUSES) summary[s] = 0;
    for (const s of byStatus) { summary[s._id] = s.n; summary.total += s.n; }
    for (const o of byOutcome) summary[`outcome_${o._id}`] = o.n;
    for (const d of byDecision) summary[`decision_${d._id}`] = d.n;
    summary.readyToImport = importable.filter(isImportable).length;
    summary.duplicateExisting = importable.filter(r => r.status === 'duplicate' && r.duplicate?.kind === 'existing_identical').length;
    summary.duplicateConflict = importable.filter(r => r.status === 'duplicate' && r.duplicate?.kind === 'existing_conflict').length;
    summary.duplicateInSource = importable.filter(r => r.status === 'duplicate' && r.duplicate?.kind === 'in_source').length;
    await this.importModel.updateOne({ importId }, { summary }).exec();
    return summary;
  }

  // ── Queries ─────────────────────────────────────────────────────────────
  async listImports(limit = 30) {
    return this.importModel.find({}, { detected: 0, report: 0, 'extraction.pageStats': 0 }).sort({ createdAt: -1 }).limit(Math.min(limit, 100)).lean().exec();
  }

  async getImport(importId: string) {
    const imp = await this.importModel.findOne({ importId }).lean().exec();
    if (!imp) throw new DomainException('NOT_FOUND', `Import "${importId}" not found.`, HttpStatus.NOT_FOUND);
    return imp;
  }

  private async mustGet(importId: string) {
    const imp = await this.importModel.findOne({ importId }).exec();
    if (!imp) throw new DomainException('NOT_FOUND', `Import "${importId}" not found.`, HttpStatus.NOT_FOUND);
    return imp;
  }

  async listRows(importId: string, q: RowQuery) {
    await this.mustGet(importId);
    const filter: Record<string, any> = { importId };
    if (q.status) filter.status = q.status;
    if (q.collegeCode) filter['source.collegeCode'] = q.collegeCode.toUpperCase();
    if (q.category) filter['source.category'] = q.category;
    if (q.page) filter.page = Number(q.page);
    if (q.decision) filter.decision = q.decision;
    if (q.outcome) filter.outcome = q.outcome;
    if (q.issue) filter['issues.code'] = q.issue;
    if (q.search?.trim()) {
      const re = new RegExp(q.search.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
      filter.$or = [{ 'source.courseName': re }, { 'source.collegeHeading': re }, { 'mapping.collegeName': re }, { 'mapping.courseName': re }, { 'source.collegeCode': re }];
    }
    const limit = Math.max(1, Math.min(500, Number(q.limit) || 100));
    const offset = Math.max(0, Number(q.offset) || 0);
    const [rows, total] = await Promise.all([
      this.rowModel.find(filter).sort({ page: 1, tableIndex: 1, rowIndexInTable: 1, 'source.category': 1 }).skip(offset).limit(limit).lean().exec(),
      this.rowModel.countDocuments(filter).exec(),
    ]);
    return { rows, total, offset, limit };
  }

  /** Review work grouped the way it is resolved: per college code, per printed branch, per column. */
  async reviewGroups(importId: string) {
    await this.mustGet(importId);
    const [colleges, branches, categories, issues] = await Promise.all([
      this.rowModel.aggregate([
        { $match: { importId, status: 'unmatched_college', outcome: 'not_imported' } },
        { $group: {
          _id: '$source.collegeCode', heading: { $first: '$source.collegeHeading' }, rows: { $sum: 1 }, pages: { $addToSet: '$page' },
          issue: { $first: { $arrayElemAt: ['$issues', 0] } }, candidates: { $first: '$mapping.candidates' },
        } },
        { $sort: { _id: 1 } },
      ]).exec(),
      this.rowModel.aggregate([
        { $match: { importId, status: 'unmatched_branch', outcome: 'not_imported' } },
        { $group: {
          _id: { collegeCode: '$source.collegeCode', courseName: '$source.courseName' },
          collegeId: { $first: '$mapping.collegeId' }, collegeName: { $first: '$mapping.collegeName' }, branchCode: { $first: '$mapping.branchCode' },
          rows: { $sum: 1 }, pages: { $addToSet: '$page' }, issue: { $first: { $arrayElemAt: ['$issues', 0] } }, candidates: { $first: '$mapping.candidates' },
        } },
        { $sort: { '_id.collegeCode': 1, '_id.courseName': 1 } },
      ]).exec(),
      this.rowModel.aggregate([
        { $match: { importId, status: 'unmatched_category', outcome: 'not_imported' } },
        { $group: { _id: '$source.category', rows: { $sum: 1 }, issue: { $first: { $arrayElemAt: ['$issues', 0] } } } },
      ]).exec(),
      this.rowModel.aggregate([
        { $match: { importId, outcome: 'not_imported' } },
        { $unwind: '$issues' },
        { $group: { _id: '$issues.code', rows: { $sum: 1 } } },
        { $sort: { rows: -1 } },
      ]).exec(),
    ]);
    const branchColleges = await this.collegeRepo.getModel()
      .find({ _id: { $in: [...new Set(branches.map(b => b.collegeId).filter(Boolean))].map((id: string) => new Types.ObjectId(id)) } }, { collegeId: 1, 'courses.courseId': 1, 'courses.name': 1, 'courses.degreeType': 1 })
      .lean().exec();
    const dbCollege = new Map(branchColleges.map((c: any) => [c._id.toString(), c]));
    return {
      colleges: colleges.map(c => ({ collegeCode: c._id, heading: c.heading, rows: c.rows, pages: c.pages.sort((a: number, b: number) => a - b), issue: c.issue, candidates: c.candidates ?? [] })),
      branches: branches.map(b => ({
        collegeCode: b._id.collegeCode, courseName: b._id.courseName, courseNameKey: branchKey(b._id.courseName), collegeId: b.collegeId, collegeName: b.collegeName,
        branchCode: b.branchCode,
        officialCourseId: officialCourseTarget(dbCollege.get(b.collegeId)?.collegeId ?? b._id.collegeCode, b.branchCode, dbCollege.get(b.collegeId)?.courses ?? [])?.courseId ?? null,
        collegeCourses: (dbCollege.get(b.collegeId)?.courses ?? []).map((c: any) => ({ courseId: c.courseId, name: c.name, degreeType: c.degreeType })),
        rows: b.rows, pages: b.pages.sort((a: number, x: number) => a - x), issue: b.issue, candidates: b.candidates ?? [],
      })),
      categories: categories.map(c => ({ category: c._id, rows: c.rows, issue: c.issue })),
      issues: issues.map(i => ({ code: i._id, rows: i.rows })),
    };
  }

  // ── Review actions ──────────────────────────────────────────────────────
  async resolveCollege(importId: string, collegeCode: string, collegeId: string, adminId: string, note = '') {
    const imp = await this.mustGet(importId);
    if (!imp.effective) throw new DomainException('VALIDATION_ERROR', 'Resolve the exam, year and round first.', HttpStatus.BAD_REQUEST);
    const college = await this.collegeRepo.findById(collegeId);
    if (!college) throw new DomainException('NOT_FOUND', `College "${collegeId}" not found.`, HttpStatus.NOT_FOUND);
    const code = collegeCode.toUpperCase();
    const inImport = await this.rowModel.exists({ importId, 'source.collegeCode': code });
    if (!inImport) throw new DomainException('NOT_FOUND', `College code ${code} does not appear in this PDF.`, HttpStatus.NOT_FOUND);
    await this.aliasModel.findOneAndUpdate(
      { examCode: imp.effective.examCode, stream: imp.effective.stream ?? 'Engineering', kind: 'college', sourceCollegeCode: code, sourceNameKey: null, active: true },
      { $set: { collegeId: college.id, courseId: null, courseName: null, verifiedBy: adminId, importId, note, sourceName: null } },
      { upsert: true },
    ).exec();
    await this.collegeRepo.recordAudit({ adminId, action: 'cutoff_pdf_import.map_college', targetCollection: 'cutoffmappingaliases', targetId: `${imp.effective.examCode}:${code}`, afterSnapshot: { importId, collegeCode: code, collegeId: college.id, collegeName: college.name, note } as any });
    return this.revalidate(importId);
  }

  async resolveBranch(importId: string, collegeCode: string, courseName: string, target: { courseId?: string; useOfficialCode?: boolean }, adminId: string, note = '') {
    const imp = await this.mustGet(importId);
    if (!imp.effective) throw new DomainException('VALIDATION_ERROR', 'Resolve the exam, year and round first.', HttpStatus.BAD_REQUEST);
    const code = collegeCode.toUpperCase();
    const sample = await this.rowModel.findOne({ importId, 'source.collegeCode': code, 'source.courseName': courseName }).lean().exec();
    if (!sample) throw new DomainException('NOT_FOUND', `"${courseName}" under ${code} does not appear in this PDF.`, HttpStatus.NOT_FOUND);
    if (!sample.mapping?.collegeId) throw new DomainException('VALIDATION_ERROR', `Map college ${code} before its branches.`, HttpStatus.BAD_REQUEST);
    const college = await this.collegeRepo.findById(sample.mapping.collegeId);
    if (!college) throw new DomainException('NOT_FOUND', 'Mapped college no longer exists.', HttpStatus.NOT_FOUND);

    let courseId: string;
    let resolvedName: string;
    if (target.useOfficialCode) {
      const official = officialCourseTarget(college.collegeId || code, sample.mapping.branchCode, college.courses ?? []);
      if (!official) {
        throw new DomainException('VALIDATION_ERROR', `"${courseName}" has no official course ID convention, so it can only be mapped to an existing course.`, HttpStatus.BAD_REQUEST);
      }
      courseId = official.courseId;
      if (official.clash) {
        throw new DomainException('CONFLICT', `${college.name} already has "${official.clash.name}" (${official.clash.courseId}); map to it instead of creating a second ID.`, HttpStatus.CONFLICT);
      }
      resolvedName = college.courses?.find(c => c.courseId === courseId)?.name ?? official.canonicalName;
    } else {
      if (!target.courseId) throw new DomainException('VALIDATION_ERROR', 'Choose a course.', HttpStatus.BAD_REQUEST);
      const course = college.courses?.find(c => c.courseId === target.courseId);
      if (!course) throw new DomainException('NOT_FOUND', `Course "${target.courseId}" is not offered by ${college.name}.`, HttpStatus.NOT_FOUND);
      courseId = course.courseId;
      resolvedName = course.name;
    }

    await this.aliasModel.findOneAndUpdate(
      { examCode: imp.effective.examCode, stream: imp.effective.stream ?? 'Engineering', kind: 'branch', sourceCollegeCode: code, sourceNameKey: branchKey(courseName), active: true },
      { $set: { sourceName: courseName, collegeId: college.id, courseId, courseName: resolvedName, verifiedBy: adminId, importId, note: note || (target.useOfficialCode ? 'Keyed by official KEA course code (no existing course record).' : '') } },
      { upsert: true },
    ).exec();
    await this.collegeRepo.recordAudit({ adminId, action: 'cutoff_pdf_import.map_branch', targetCollection: 'cutoffmappingaliases', targetId: `${imp.effective.examCode}:${code}:${branchKey(courseName)}`, afterSnapshot: { importId, collegeCode: code, courseName, collegeId: college.id, courseId, courseName2: resolvedName, useOfficialCode: !!target.useOfficialCode } as any });
    // Branch aliases resolve only when the mapper sees them; it reads aliases on revalidate.
    return this.revalidate(importId);
  }

  /** Applies "key by official KEA code" to every unmatched branch group that has a verified code and no existing course for it. */
  async resolveAllOfficialBranches(importId: string, adminId: string) {
    const groups = (await this.reviewGroups(importId)).branches.filter(b => b.branchCode && b.collegeId && b.issue?.code === 'branch_not_found');
    const imp = await this.mustGet(importId);
    let applied = 0;
    const skipped: Array<{ collegeCode: string; courseName: string; reason: string }> = [];
    for (const g of groups) {
      const college = await this.collegeRepo.findById(g.collegeId);
      const official = college ? officialCourseTarget(college.collegeId || g.collegeCode, g.branchCode, college.courses ?? []) : null;
      if (!college || !official) { skipped.push({ collegeCode: g.collegeCode, courseName: g.courseName, reason: 'no official course ID convention for this programme' }); continue; }
      const courseId = official.courseId;
      if (official.clash) { skipped.push({ collegeCode: g.collegeCode, courseName: g.courseName, reason: `existing course ${official.clash.courseId}` }); continue; }
      if (official.unrecognized.length) {
        skipped.push({ collegeCode: g.collegeCode, courseName: g.courseName, reason: `college has course record(s) without a verified KEA code (${official.unrecognized.map(c => c.name).join('; ')}); map manually` });
        continue;
      }
      await this.aliasModel.findOneAndUpdate(
        { examCode: imp.effective!.examCode, stream: imp.effective!.stream ?? 'Engineering', kind: 'branch', sourceCollegeCode: g.collegeCode, sourceNameKey: g.courseNameKey, active: true },
        { $set: { sourceName: g.courseName, collegeId: college.id, courseId, courseName: college.courses?.find(c => c.courseId === courseId)?.name ?? official.canonicalName, verifiedBy: adminId, importId, note: `Bulk: keyed by ${official.note} (no existing course record).` } },
        { upsert: true },
      ).exec();
      applied++;
    }
    await this.collegeRepo.recordAudit({ adminId, action: 'cutoff_pdf_import.map_branches_official_code', targetCollection: 'cutoffmappingaliases', targetId: importId, afterSnapshot: { applied, skipped } as any });
    const summary = await this.revalidate(importId);
    return { applied, skipped, summary };
  }

  async setDecision(importId: string, selector: { rowIds?: string[]; status?: string; issue?: string }, decision: 'approved' | 'excluded' | 'pending', adminId: string, note = '') {
    await this.mustGet(importId);
    const filter: Record<string, any> = { importId, outcome: 'not_imported' };
    if (selector.rowIds?.length) filter._id = { $in: selector.rowIds.filter(id => Types.ObjectId.isValid(id)).map(id => new Types.ObjectId(id)) };
    else if (selector.status) {
      filter.status = selector.status;
      if (selector.issue) filter['issues.code'] = selector.issue;
    } else {
      throw new DomainException('VALIDATION_ERROR', 'Select rows by ID or by status.', HttpStatus.BAD_REQUEST);
    }
    if (decision === 'approved') {
      // Approval confirms a value against the PDF; it cannot fix a mapping or override a stored record.
      filter.$or = [{ status: 'suspicious' }, { status: 'duplicate', 'duplicate.kind': 'in_source' }];
    }
    const result = await this.rowModel.updateMany(filter, { decision, decisionBy: { adminId, at: new Date(), note } }).exec();
    await this.collegeRepo.recordAudit({ adminId, action: `cutoff_pdf_import.${decision}`, targetCollection: 'cutoffpdfimportrows', targetId: importId, afterSnapshot: { selector, decision, note, modified: result.modifiedCount } as any });
    const summary = await this.refreshSummary(importId);
    return { modified: result.modifiedCount, summary };
  }

  async discard(importId: string, adminId: string) {
    const imp = await this.mustGet(importId);
    if (['imported', 'partially_imported'].includes(imp.status)) {
      throw new DomainException('CONFLICT', 'Rows from this PDF were already imported; roll back the import from Import History instead.', HttpStatus.CONFLICT);
    }
    imp.status = 'discarded';
    await imp.save();
    await this.collegeRepo.recordAudit({ adminId, action: 'cutoff_pdf_import.discard', targetCollection: 'cutoffpdfimports', targetId: importId });
    return { importId, status: 'discarded' };
  }

  // ── Confirm & import ────────────────────────────────────────────────────
  async confirm(importId: string, adminId: string) {
    const imp = await this.mustGet(importId);
    if (['discarded', 'failed', 'extracting', 'importing'].includes(imp.status)) {
      throw new DomainException('CONFLICT', `This import is ${imp.status}.`, HttpStatus.CONFLICT);
    }
    if (!imp.effective) throw new DomainException('VALIDATION_ERROR', 'Exam, year and round are unresolved.', HttpStatus.BAD_REQUEST);
    if (imp.blockers.length) throw new DomainException('VALIDATION_ERROR', `Import is blocked: ${imp.blockers.join(' ')}`, HttpStatus.BAD_REQUEST);
    const claimed = await this.importModel.findOneAndUpdate({ importId, status: imp.status }, { status: 'importing' }).exec();
    if (!claimed) throw new DomainException('CONFLICT', 'Another confirmation is already running for this import.', HttpStatus.CONFLICT);

    try {
      await this.revalidate(importId); // fresh duplicate check right before writing
      const effective = imp.effective;
      const candidates = await this.rowModel.find({ importId, outcome: 'not_imported' }).lean().exec();
      const importable = candidates.filter(isImportable);

      // An approved in-source duplicate may be imported only if it is the sole approval for its key.
      const keyOf = (r: typeof candidates[number]) => [r.mapping.collegeId, r.mapping.courseId, r.source.category, this.rowQuota(effective, r.source.seatType, r.source.category, r.source.courseName)].join('|');
      const approvalsPerKey = new Map<string, number>();
      for (const r of importable) approvalsPerKey.set(keyOf(r), (approvalsPerKey.get(keyOf(r)) ?? 0) + 1);

      const now = new Date();
      const confirmationNo = (imp.confirmations?.length ?? 0) + 1;
      const logId = `${importId}-C${confirmationNo}`;
      const toInsert: Array<{ rowId: Types.ObjectId; doc: Record<string, any> }> = [];
      const failures: Array<{ rowId: Types.ObjectId; message: string }> = [];
      for (const r of importable) {
        if ((approvalsPerKey.get(keyOf(r)) ?? 0) > 1) { failures.push({ rowId: r._id, message: 'More than one printed row was approved for the same record key.' }); continue; }
        if (r.rank === null || !r.mapping.collegeId || !r.mapping.courseId) { failures.push({ rowId: r._id, message: 'Row is not fully mapped.' }); continue; }
        toInsert.push({
          rowId: r._id,
          doc: {
            collegeId: r.mapping.collegeId,
            courseId: r.mapping.courseId,
            courseName: r.mapping.courseName,
            branch: r.source.courseName,
            examCode: effective.examCode,
            year: effective.year,
            round: effective.round,
            category: r.source.category,
            counsellingAuthority: effective.counsellingAuthority ?? null,
            quota: this.rowQuota(effective, r.source.seatType, r.source.category, r.source.courseName),
            closingRank: r.rank,
            source: 'official',
            status: 'verified',
            verifiedBy: adminId,
            lastUpdated: now,
            metadata: {
              sourceType: 'pdf_import',
              importId,
              cutoffImportLogId: logId,
              sourceFile: imp.file.originalName,
              sourceFileSha256: imp.file.sha256,
              sourceStoredPath: imp.file.storedPath,
              sourcePage: r.page,
              ...(r.source.pageEnd !== r.page ? { sourcePageEnd: r.source.pageEnd } : {}),
              sourceRowKey: r.rowKey,
              sourceRoundLabel: effective.roundLabel,
              sourceSeatType: r.source.seatType,
              sourceAuthority: effective.counsellingAuthority === 'KEA' ? 'Karnataka Examinations Authority' : effective.counsellingAuthority,
              allotmentType: (imp.detected as any)?.allotmentType ?? null,
              sourceGeneratedOn: (imp.detected as any)?.generatedOn ?? null,
              rankText: r.rankText,
              keaCollegeCode: r.source.collegeCode,
              keaCollegeName: r.source.collegeHeading,
              keaCourseName: r.source.courseName,
              stream: rowStream(effective.stream, r.source.collegeCode, r.source.courseCode ?? null, r.mapping.branchCode ?? null),
              ...(r.source.courseCode ? { keaCourseCode: r.source.courseCode, keaCourseCodeSource: 'printed in this PDF' } : {}),
              ...(r.mapping.branchCode && rowStream(effective.stream, r.source.collegeCode, r.source.courseCode ?? null, r.mapping.branchCode ?? null) === 'Engineering'
                ? (r.source.courseCode ? {} : { keaCourseCode: r.mapping.branchCode, keaCourseCodeSource: 'verified name→code alias (code not printed in this PDF)' })
                : r.mapping.branchCode ? { programme: r.mapping.branchCode } : {}),
              ...((r.source as any).derived ? {
                valueBasis: 'derived_closing_rank',
                derivation: 'Highest All India Rank holding a seat in this KEA seat allotment list (every seat-holding status counted), per college, course code and allotted category. KEA publishes no cutoff rank in this list.',
                allotments: (r.source as any).derived.allotments,
                lowestAllottedRank: (r.source as any).derived.lowestRank,
                closingCandidateSerial: (r.source as any).derived.closingSerial,
                allotmentStatuses: (r.source as any).derived.statuses,
                printedCourseName: r.source.courseNameLines?.[0] ?? null,
              } : {}),
              collegeMatch: r.mapping.collegeMethod,
              branchMatch: r.mapping.branchMethod,
              extractionMethod: imp.extraction?.method,
              reviewDecision: r.decision,
              importedAt: now,
              importedBy: adminId,
            },
          },
        });
      }

      const inserted: Array<{ rowId: Types.ObjectId; cutoffId: string }> = [];
      for (let i = 0; i < toInsert.length; i += 1000) {
        const batch = toInsert.slice(i, i + 1000);
        try {
          const docs = await this.cutoffModel.insertMany(batch.map(b => b.doc), { ordered: false });
          docs.forEach((d, idx) => inserted.push({ rowId: batch[idx].rowId, cutoffId: d._id.toString() }));
        } catch (err: any) {
          // ordered:false — some inserted, some hit the unique key (a concurrent import).
          const insertedDocs: any[] = err?.insertedDocs ?? [];
          const writeErrors: any[] = err?.writeErrors ?? [];
          const failedIdx = new Set(writeErrors.map((w: any) => w.index ?? w.err?.index));
          batch.forEach((b, idx) => {
            if (failedIdx.has(idx)) failures.push({ rowId: b.rowId, message: 'A record with the same key was stored while this import ran.' });
          });
          for (const d of insertedDocs) {
            const idx = batch.findIndex(b => b.doc.metadata.sourceRowKey === d.metadata?.sourceRowKey);
            if (idx >= 0) inserted.push({ rowId: batch[idx].rowId, cutoffId: d._id.toString() });
          }
          if (!writeErrors.length) throw err;
        }
      }

      // Approved conflicts with stored records go to the existing conflict queue; nothing is overwritten.
      const conflicts = candidates.filter(r => r.status === 'duplicate' && r.duplicate?.kind === 'existing_conflict' && r.decision === 'approved');
      for (const r of conflicts) {
        await this.conflictModel.create({
          collegeId: r.mapping.collegeId, courseId: r.mapping.courseId, examCode: effective.examCode, year: effective.year, round: effective.round,
          category: r.source.category, counsellingAuthority: effective.counsellingAuthority ?? null, quota: this.rowQuota(effective, r.source.seatType, r.source.category, r.source.courseName),
          field: 'closingRank', existingValue: r.duplicate?.existingRank ?? 0, incomingValue: r.rank ?? 0, status: 'open',
        });
      }

      const rowOps: any[] = [
        ...inserted.map(i => ({ updateOne: { filter: { _id: i.rowId }, update: { $set: { outcome: 'inserted', cutoffId: i.cutoffId, outcomeMessage: null } } } })),
        ...failures.map(f => ({ updateOne: { filter: { _id: f.rowId }, update: { $set: { outcome: 'failed', outcomeMessage: f.message } } } })),
        ...conflicts.map(r => ({ updateOne: { filter: { _id: r._id }, update: { $set: { outcomeMessage: 'Queued in Cutoffs › Conflicts; stored record unchanged.' } } } })),
      ];
      for (let i = 0; i < rowOps.length; i += 2000) await this.rowModel.bulkWrite(rowOps.slice(i, i + 2000), { ordered: false });

      const skippedDuplicates = candidates.filter(r => r.status === 'duplicate' && r.duplicate?.kind === 'existing_identical').length;
      await this.importLogModel.create({
        importId: logId,
        fileName: imp.file.originalName,
        totalRows: importable.length,
        insertedCount: inserted.length,
        updatedCount: 0,
        failedCount: failures.length,
        errorLog: failures.slice(0, 500).map(f => `${f.rowId}: ${f.message}`),
        status: inserted.length === 0 && importable.length > 0 ? 'failed' : 'completed',
        uploadedBy: adminId,
        affectedCutoffIds: inserted.map(i => i.cutoffId),
      });

      const summary = await this.refreshSummary(importId);
      const remainingReview = (summary.unmatched_college ?? 0) + (summary.unmatched_branch ?? 0) + (summary.unmatched_category ?? 0)
        + (await this.rowModel.countDocuments({ importId, outcome: 'not_imported', decision: { $ne: 'excluded' }, $or: [{ status: 'suspicious' }, { status: 'duplicate', 'duplicate.kind': { $ne: 'existing_identical' } }] }).exec());
      await this.importModel.updateOne({ importId }, {
        status: remainingReview > 0 ? 'partially_imported' : 'imported',
        importedAt: now,
        $push: { confirmations: { by: adminId, at: now, imported: inserted.length, skippedDuplicates, failed: failures.length, cutoffImportLogId: logId } },
      }).exec();
      await this.collegeRepo.recordAudit({ adminId, action: 'cutoff_pdf_import.confirm', targetCollection: 'cutoffs', targetId: logId, afterSnapshot: { importId, inserted: inserted.length, failed: failures.length, conflictsQueued: conflicts.length } as any });
      const report = await this.buildReport(importId);
      return { importId, cutoffImportLogId: logId, inserted: inserted.length, failed: failures.length, conflictsQueued: conflicts.length, skippedDuplicates, report };
    } catch (err) {
      await this.importModel.updateOne({ importId, status: 'importing' }, { status: imp.status }).exec();
      throw err;
    }
  }

  // ── Report ──────────────────────────────────────────────────────────────
  async buildReport(importId: string) {
    const imp = await this.getImport(importId);
    const rows = await this.rowModel.find({ importId }, { status: 1, decision: 1, outcome: 1, duplicate: 1, issues: 1, 'source.collegeCode': 1, 'source.courseName': 1 }).lean().exec();
    const count = (pred: (r: typeof rows[number]) => boolean) => rows.filter(pred).length;
    const hasIssue = (r: typeof rows[number], code: string) => (r.issues ?? []).some(i => i.code === code);
    const pending = (r: typeof rows[number]) => r.outcome === 'not_imported' && r.decision !== 'excluded';
    const groups = await this.reviewGroups(importId);
    const d: any = imp.detected ?? {};
    const report = {
      importId,
      generatedAt: new Date(),
      status: imp.status,
      source: {
        fileName: imp.file.originalName,
        sha256: imp.file.sha256,
        sizeBytes: imp.file.sizeBytes,
        pageCount: imp.file.pageCount ?? imp.extraction?.pageCount ?? null,
        storedAt: imp.file.storedPath,
        uploadedBy: imp.uploadedBy,
        uploadedAt: (imp as any).createdAt,
        title: d.title ?? null,
        generatedOn: d.generatedOn ?? null,
        extractionMethod: imp.extraction?.method ?? null,
        ocrUsed: imp.extraction?.method === 'ocr' || imp.extraction?.method === 'mixed',
        scannedPages: imp.extraction?.scannedPages ?? [],
      },
      detected: {
        examCode: d.examCode, year: d.year, round: d.round, roundLabel: d.roundLabel, quota: d.quota, seatTypeText: d.seatTypeText,
        counsellingAuthority: d.counsellingAuthority, stream: d.stream, allotmentType: d.allotmentType, academicYear: d.academicYear,
      },
      effective: imp.effective,
      blockers: imp.blockers,
      warnings: imp.warnings,
      extraction: imp.extraction ? {
        pages: imp.extraction.pageCount, tables: imp.extraction.tables, courseRows: imp.extraction.courseRows,
        cells: imp.extraction.cells, publishedRanks: imp.extraction.rankCells, noAllotmentCells: imp.extraction.emptyCells,
        tablesSpanningPages: imp.extraction.tablesSpanningPages, headerLayouts: imp.extraction.headerLayouts, parserWarnings: imp.extraction.parserWarnings,
      } : null,
      counts: {
        extracted: rows.length,
        matched: count(r => ['valid', 'suspicious', 'duplicate'].includes(r.status)),
        imported: count(r => r.outcome === 'inserted'),
        needsReview: count(r => pending(r) && (['unmatched_college', 'unmatched_branch', 'unmatched_category', 'suspicious'].includes(r.status) || (r.status === 'duplicate' && r.duplicate?.kind !== 'existing_identical'))),
        duplicates: count(r => r.status === 'duplicate'),
        duplicatesAlreadyStored: count(r => r.status === 'duplicate' && r.duplicate?.kind === 'existing_identical'),
        duplicatesConflicting: count(r => r.status === 'duplicate' && r.duplicate?.kind === 'existing_conflict'),
        duplicatesInSource: count(r => r.status === 'duplicate' && r.duplicate?.kind === 'in_source'),
        invalid: count(r => hasIssue(r, 'unreadable_value') || hasIssue(r, 'invalid_category')),
        skipped: (imp.extraction?.emptyCells ?? 0) + count(r => r.decision === 'excluded' && r.outcome !== 'inserted') + count(r => r.status === 'duplicate' && r.duplicate?.kind === 'existing_identical' && r.outcome !== 'inserted'),
        skippedNoAllotment: imp.extraction?.emptyCells ?? 0,
        excludedByAdmin: count(r => r.decision === 'excluded' && r.outcome !== 'inserted'),
        failed: count(r => r.outcome === 'failed'),
      },
      byStatus: imp.summary,
      review: {
        unmatchedColleges: groups.colleges.map(c => ({ collegeCode: c.collegeCode, heading: c.heading, rows: c.rows, pages: c.pages, reason: c.issue?.message })),
        unmatchedBranches: groups.branches.map(b => ({ collegeCode: b.collegeCode, college: b.collegeName, courseName: b.courseName, keaCode: b.branchCode, rows: b.rows, pages: b.pages, reason: b.issue?.message })),
        unmatchedCategories: groups.categories,
        issueCounts: groups.issues,
      },
      confirmations: imp.confirmations,
    };
    await this.importModel.updateOne({ importId }, { report }).exec();
    return report;
  }

  async reportCsv(importId: string): Promise<string> {
    await this.mustGet(importId);
    const rows = await this.rowModel.find({ importId }).sort({ page: 1, tableIndex: 1, rowIndexInTable: 1, 'source.category': 1 }).lean().exec();
    const esc = (v: unknown) => {
      const s = v === null || v === undefined ? '' : String(v);
      return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    };
    const header = ['row_key', 'page', 'college_code', 'college_heading', 'course_name_printed', 'category', 'rank_printed', 'status', 'issues',
      'mapped_college_id', 'mapped_college', 'college_match', 'mapped_course_id', 'mapped_course', 'kea_course_code', 'branch_match', 'decision', 'outcome', 'cutoff_id', 'outcome_message'];
    const lines = [header.join(',')];
    for (const r of rows) {
      lines.push([
        r.rowKey, r.page, r.source.collegeCode, r.source.collegeHeading, r.source.courseName, r.source.category, r.source.rawValue, r.status,
        (r.issues ?? []).map(i => `${i.code}: ${i.message}`).join(' | '),
        r.mapping?.collegeId, r.mapping?.collegeName, r.mapping?.collegeMethod, r.mapping?.courseId, r.mapping?.courseName, r.mapping?.branchCode, r.mapping?.branchMethod,
        r.decision, r.outcome, r.cutoffId, r.outcomeMessage,
      ].map(esc).join(','));
    }
    return lines.join('\n');
  }

  async readOriginal(importId: string): Promise<{ buffer: Buffer; fileName: string }> {
    const imp = await this.getImport(importId);
    const abs = path.resolve(process.cwd(), imp.file.storedPath);
    if (!abs.startsWith(path.resolve(this.storageRoot))) {
      throw new DomainException('NOT_FOUND', 'Stored file is outside the import storage directory.', HttpStatus.NOT_FOUND);
    }
    return { buffer: await readFile(abs), fileName: imp.file.originalName };
  }
}
