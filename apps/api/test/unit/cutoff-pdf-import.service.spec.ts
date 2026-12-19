import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { MongoMemoryServer } from 'mongodb-memory-server';
import mongoose, { Connection, Model } from 'mongoose';
import { CollegeRepository } from '../../src/modules/colleges/repositories/college.repository';
import { College, CollegeDocument, CollegeSchema } from '../../src/modules/colleges/models/college.model';
import { AuditLog, AuditLogDocument, AuditLogSchema } from '../../src/modules/colleges/models/audit-log.model';
import {
  Cutoff, CutoffConflict, CutoffConflictDocument, CutoffConflictSchema, CutoffDocument, CutoffImportLog, CutoffImportLogDocument, CutoffImportLogSchema, CutoffSchema,
} from '../../src/modules/cutoffs/models/cutoff.model';
import {
  CutoffMappingAlias, CutoffMappingAliasDocument, CutoffMappingAliasSchema, CutoffPdfImport, CutoffPdfImportDocument, CutoffPdfImportRow,
  CutoffPdfImportRowDocument, CutoffPdfImportRowSchema, CutoffPdfImportSchema,
} from '../../src/modules/cutoffs/pdf-import/cutoff-pdf-import.model';
import { CutoffPdfImportService } from '../../src/modules/cutoffs/pdf-import/cutoff-pdf-import.service';

const SOURCE = path.resolve(__dirname, '../../data/kcet-sources/UGCET_2026_ENGG_ROUND2_CUTOFF.pdf');
const describeWithPdf = fs.existsSync(SOURCE) ? describe : describe.skip;

const course = (courseId: string, name: string) => ({ courseId, name, degreeType: 'B.E.', durationYears: 4, intake: 60, discipline: 'Engineering' });

describeWithPdf('CutoffPdfImportService with the KEA 2026 Round 2 PDF', () => {
  jest.setTimeout(120_000);
  let mongod: MongoMemoryServer;
  let connection: Connection;
  let svc: CutoffPdfImportService;
  let cutoffs: Model<CutoffDocument>;
  let rows: Model<CutoffPdfImportRowDocument>;
  let conflicts: Model<CutoffConflictDocument>;
  let storage: string;
  const file = () => {
    const buffer = fs.readFileSync(SOURCE);
    return { buffer, originalname: 'e 2026 2nd round .pdf', mimetype: 'application/pdf', size: buffer.length };
  };
  let uvceId: string;
  let rvceId: string;

  beforeAll(async () => {
    mongod = await MongoMemoryServer.create();
    connection = (await mongoose.connect(mongod.getUri())).connection;
    const model = <T>(name: string, schema: mongoose.Schema) => connection.model(name, schema) as unknown as Model<T>;
    const colleges = model<CollegeDocument>(College.name, CollegeSchema);
    cutoffs = model<CutoffDocument>(Cutoff.name, CutoffSchema);
    rows = model<CutoffPdfImportRowDocument>(CutoffPdfImportRow.name, CutoffPdfImportRowSchema);
    conflicts = model<CutoffConflictDocument>(CutoffConflict.name, CutoffConflictSchema);
    await Promise.all([cutoffs.init(), rows.init()]);
    storage = fs.mkdtempSync(path.join(os.tmpdir(), 'cutoff-import-test-'));
    svc = new CutoffPdfImportService(
      model<CutoffPdfImportDocument>(CutoffPdfImport.name, CutoffPdfImportSchema),
      rows,
      model<CutoffMappingAliasDocument>(CutoffMappingAlias.name, CutoffMappingAliasSchema),
      cutoffs,
      conflicts,
      model<CutoffImportLogDocument>(CutoffImportLog.name, CutoffImportLogSchema),
      new CollegeRepository(colleges, model<AuditLogDocument>(AuditLog.name, AuditLogSchema)),
      { get: (key: string) => (key === 'CUTOFF_IMPORT_STORAGE_DIR' ? storage : undefined) } as any,
    );

    const [uvce, rvce] = await colleges.create([
      { collegeId: 'E001', name: 'University Visvesvaraya College of Engineering', slug: 'uvce', state: 'Karnataka', city: 'Bengaluru', collegeType: 'Government',
        courses: [course('UVCE-CSE', 'Computer Science Engineering'), course('E001-EC', 'Electronics and Communication Engineering'), course('E001-ME', 'Mechanical Engineering')] },
      { collegeId: 'E005', name: 'R.V. College of Engineering', slug: 'rvce', state: 'Karnataka', city: 'Bengaluru', collegeType: 'Autonomous',
        courses: [course('E005-CS', 'Computer Science and Engineering')] },
      { collegeId: 'E152', name: 'Atria Institute of Technology', slug: 'atria', state: 'Karnataka', city: 'Bengaluru', collegeType: 'Private',
        courses: [course('E152-CS', 'Computer Science and Engineering')] },
    ]);
    uvceId = uvce.id;
    rvceId = rvce.id;

    // Historical record for another year/round that must stay untouched.
    await cutoffs.create({ collegeId: uvceId, courseId: 'UVCE-CSE', examCode: 'KCET', year: 2023, round: 2, category: 'GM', closingRank: 2929, source: 'official', status: 'verified', metadata: { keaCollegeCode: 'E001' } });
    // A stored 2026 Round 2 record whose rank disagrees with the PDF.
    await cutoffs.create({ collegeId: rvceId, courseId: 'E005-CS', examCode: 'KCET', year: 2026, round: 2, category: 'GM', quota: 'Rest of Karnataka', counsellingAuthority: 'KEA', closingRank: 300, source: 'manual_admin_entry', status: 'verified' });
  });

  afterAll(async () => {
    if (connection) await mongoose.disconnect();
    if (mongod) await mongod.stop();
    fs.rmSync(storage, { recursive: true, force: true });
  });

  let importId: string;

  it('extracts, detects metadata, keeps the original file and builds a preview', async () => {
    const imp = await svc.upload(file(), 'admin-test');
    importId = imp.importId;
    expect(imp.status).toBe('preview');
    expect(imp.effective).toMatchObject({ examCode: 'KCET', year: 2026, round: 2, quota: 'Rest of Karnataka', counsellingAuthority: 'KEA', stream: 'Engineering' });
    expect(imp.blockers).toEqual([]);
    expect(imp.extraction).toMatchObject({ method: 'text-layer', pageCount: 70, tables: 242, courseRows: 1673, rankCells: 16025, emptyCells: 45876 });
    const stored = path.resolve(process.cwd(), imp.file.storedPath);
    expect(fs.readFileSync(stored).equals(fs.readFileSync(SOURCE))).toBe(true);
    expect(imp.summary.total).toBe(16025);
  });

  it('maps by official code, guards names, and never drops a row', async () => {
    const uvceCse = await rows.findOne({ importId, 'source.collegeCode': 'E001', 'source.courseName': 'COMPUTER SCIENCE AND ENGINEERING', 'source.category': 'GM' }).lean();
    expect(uvceCse).toMatchObject({ status: 'valid', rank: 4540, page: 1, mapping: { collegeId: uvceId, courseId: 'UVCE-CSE', branchCode: 'CS' } });

    const aids = await rows.findOne({ importId, 'source.collegeCode': 'E001', 'source.courseName': 'ARTIFICIAL INTELLIGENCE AND DATA SCIENCE', 'source.category': '1G' }).lean();
    expect(aids).toMatchObject({ status: 'unmatched_branch', rank: 7848.5, rankText: '7848.5', mapping: { branchCode: 'AD' } });

    const sdm = await rows.findOne({ importId, 'source.collegeCode': 'E152' }).lean();
    expect(sdm?.status).toBe('unmatched_college');
    expect(sdm?.issues[0].code).toBe('college_name_mismatch');

    const conflict = await rows.findOne({ importId, 'source.collegeCode': 'E005', 'source.courseName': 'COMPUTER SCIENCE AND ENGINEERING', 'source.category': 'GM' }).lean();
    expect(conflict).toMatchObject({ status: 'duplicate', rank: 285, duplicate: { kind: 'existing_conflict', existingRank: 300 } });

    expect(await rows.countDocuments({ importId })).toBe(16025);
  });

  it('applies an admin branch mapping and reuses it on revalidation', async () => {
    await svc.resolveBranch(importId, 'E001', 'ARTIFICIAL INTELLIGENCE AND DATA SCIENCE', { useOfficialCode: true }, 'admin-test');
    const aids = await rows.findOne({ importId, 'source.collegeCode': 'E001', 'source.courseName': 'ARTIFICIAL INTELLIGENCE AND DATA SCIENCE', 'source.category': '1G' }).lean();
    expect(aids).toMatchObject({ status: 'valid', mapping: { courseId: 'E001-AD', branchMethod: 'verified_alias' } });
  });

  it('imports only validated rows, with source page and exact rank, and never overwrites', async () => {
    const before = await svc.getImport(importId);
    const result = await svc.confirm(importId, 'admin-test');
    expect(result.inserted).toBe(before.summary.readyToImport);
    expect(result.inserted).toBeGreaterThan(0);

    const aids = await cutoffs.findOne({ collegeId: uvceId, courseId: 'E001-AD', category: '1G', year: 2026, round: 2 }).lean();
    expect(aids).toMatchObject({
      examCode: 'KCET', quota: 'Rest of Karnataka', counsellingAuthority: 'KEA', closingRank: 7848.5, status: 'verified', source: 'official',
      metadata: { importId, sourcePage: 1, rankText: '7848.5', keaCollegeCode: 'E001', keaCourseCode: 'AD', sourceFile: 'e 2026 2nd round .pdf' },
    });
    expect((await cutoffs.findOne({ collegeId: rvceId, courseId: 'E005-CS', year: 2026, round: 2, category: 'GM' }).lean())?.closingRank).toBe(300);
    expect((await cutoffs.findOne({ collegeId: uvceId, year: 2023, round: 2, category: 'GM' }).lean())?.closingRank).toBe(2929);
    expect(await cutoffs.countDocuments({ 'metadata.importId': importId })).toBe(result.inserted);

    expect(result.report.counts.imported).toBe(result.inserted);
    expect(result.report.counts.skippedNoAllotment).toBe(45876);
    expect(result.report.review.unmatchedColleges.some(c => c.collegeCode === 'E152')).toBe(true);
    const csv = await svc.reportCsv(importId);
    expect(csv.split('\n')).toHaveLength(16025 + 1);
  });

  it('detects every row as a duplicate when the same PDF is imported again', async () => {
    const again = await svc.upload(file(), 'admin-test');
    expect(again.previousImportOfSameFile?.importId).toBe(importId);
    expect(again.summary.readyToImport).toBe(0);
    const firstInserted = (await svc.getImport(importId)).summary.outcome_inserted;
    expect(again.summary.duplicateExisting).toBe(firstInserted);
    const result = await svc.confirm(again.importId, 'admin-test');
    expect(result.inserted).toBe(0);
    expect(result.skippedDuplicates).toBe(firstInserted);
  });

  it('queues an approved conflict instead of overwriting the stored record', async () => {
    const again = (await svc.listImports())[0];
    const conflictRow = await rows.findOne({ importId: again.importId, 'source.collegeCode': 'E005', 'source.category': 'GM', 'source.courseName': 'COMPUTER SCIENCE AND ENGINEERING' }).lean();
    expect(conflictRow?.duplicate?.kind).toBe('existing_conflict');
    // Approval is only for value checks; it cannot force a conflicting row in.
    const res = await svc.setDecision(again.importId, { rowIds: [String(conflictRow!._id)] }, 'approved', 'admin-test');
    expect(res.modified).toBe(0);
    expect((await cutoffs.findOne({ collegeId: rvceId, year: 2026, round: 2, category: 'GM' }).lean())?.closingRank).toBe(300);
  });
});
