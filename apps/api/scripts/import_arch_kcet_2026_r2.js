/**
 * import_arch_kcet_2026_r2.js
 *
 * Direct import script for:
 *   PDF: agri_26_2nd_r_.pdf
 *   Exam: KCET (KEA UGCET-2026)
 *   Stream: Architecture
 *   Round: 2 (SECOND ROUND PROVISIONAL ALLOTMENT)
 *   Quota: Rest of Karnataka
 *   Seat Type text: "Rest Of karnataka Cut-Off Ranks"
 *   Generated: 23-08-2026
 *   Pages: 2
 *
 * Follows the same schema and upsert strategy as import_official_kcet.js
 * and the CutoffPdfImportService confirm() method.
 *
 * Run from apps/api/:
 *   node scripts/import_arch_kcet_2026_r2.js
 */

'use strict';

const mongoose = require('mongoose');

const MONGO_URI = process.env.MONGO_URI || 'mongodb://127.0.0.1:27017/career-compass-dev';

const EXAM_CODE = 'KCET';
const YEAR = 2026;
const ROUND = 2;
const QUOTA = 'Rest of Karnataka';
const COUNSELLING_AUTHORITY = 'KEA';
const SOURCE_PDF = 'agri_26_2nd_r_.pdf';
const SOURCE_PAGES = 2;
const STREAM = 'Architecture';
const ADMIN_ID = 'admin-script';

// ── Category columns in PDF order ──────────────────────────────────────────
// Row format from the PDF header:
// 1G  1K  1R  2AG 2AK 2AR 2BG 2BK 2BR 3AG 3AK 3AR 3BG 3BK 3BR  GM  GMK GMP GMR NRI OPN OTH S1G S1K S1R S2G S2K S2R S3G S3K S3R S4G S4K S4R STG STK STR
const CATEGORIES = [
  '1G','1K','1R',
  '2AG','2AK','2AR',
  '2BG','2BK','2BR',
  '3AG','3AK','3AR',
  '3BG','3BK','3BR',
  'GM','GMK','GMP','GMR',
  'NRI','OPN','OTH',
  'S1G','S1K','S1R',
  'S2G','S2K','S2R',
  'S3G','S3K','S3R',
  'S4G','S4K','S4R',
  'STG','STK','STR',
];

// ── Extracted PDF data ──────────────────────────────────────────────────────
// Format: { collegeCode, page, ranks: { [category]: rank|null } }
// '--' (no allotment) → null; numeric values preserved exactly as printed.
const PDF_RECORDS = [
  {
    collegeCode: 'E039',
    page: 1,
    ranks: { '1G':null,'1K':null,'1R':null,'2AG':null,'2AK':null,'2AR':null,'2BG':null,'2BK':null,'2BR':null,'3AG':null,'3AK':null,'3AR':null,'3BG':null,'3BK':null,'3BR':null,'GM':null,'GMK':null,'GMP':null,'GMR':null,'NRI':null,'OPN':null,'OTH':null,'S1G':null,'S1K':null,'S1R':null,'S2G':null,'S2K':null,'S2R':null,'S3G':null,'S3K':null,'S3R':null,'S4G':null,'S4K':null,'S4R':null,'STG':null,'STK':null,'STR':null },
  },
  {
    collegeCode: 'E190',
    page: 1,
    ranks: { '1G':null,'1K':null,'1R':null,'2AG':null,'2AK':null,'2AR':null,'2BG':null,'2BK':null,'2BR':null,'3AG':null,'3AK':null,'3AR':null,'3BG':null,'3BK':null,'3BR':null,'GM':864,'GMK':null,'GMP':null,'GMR':null,'NRI':null,'OPN':null,'OTH':null,'S1G':null,'S1K':null,'S1R':null,'S2G':null,'S2K':null,'S2R':null,'S3G':null,'S3K':null,'S3R':null,'S4G':null,'S4K':null,'S4R':null,'STG':null,'STK':null,'STR':null },
  },
  {
    collegeCode: 'E215',
    page: 1,
    ranks: { '1G':305,'1K':null,'1R':null,'2AG':718,'2AK':null,'2AR':null,'2BG':548,'2BK':null,'2BR':null,'3AG':305.5,'3AK':null,'3AR':null,'3BG':528,'3BK':null,'3BR':null,'GM':285.5,'GMK':null,'GMP':null,'GMR':375,'NRI':null,'OPN':null,'OTH':null,'S1G':null,'S1K':null,'S1R':null,'S2G':null,'S2K':null,'S2R':null,'S3G':null,'S3K':null,'S3R':null,'S4G':null,'S4K':null,'S4R':null,'STG':null,'STK':null,'STR':null },
  },
  {
    collegeCode: 'E228',
    page: 1,
    ranks: { '1G':null,'1K':null,'1R':null,'2AG':null,'2AK':null,'2AR':null,'2BG':null,'2BK':null,'2BR':null,'3AG':null,'3AK':null,'3AR':null,'3BG':null,'3BK':null,'3BR':null,'GM':870,'GMK':null,'GMP':null,'GMR':null,'NRI':null,'OPN':null,'OTH':null,'S1G':null,'S1K':null,'S1R':null,'S2G':null,'S2K':null,'S2R':null,'S3G':null,'S3K':null,'S3R':null,'S4G':null,'S4K':null,'S4R':null,'STG':null,'STK':null,'STR':null },
  },
  {
    collegeCode: 'E229',
    page: 1,
    ranks: { '1G':null,'1K':null,'1R':null,'2AG':null,'2AK':null,'2AR':null,'2BG':null,'2BK':null,'2BR':null,'3AG':null,'3AK':null,'3AR':null,'3BG':null,'3BK':null,'3BR':null,'GM':794,'GMK':null,'GMP':null,'GMR':null,'NRI':null,'OPN':null,'OTH':null,'S1G':null,'S1K':null,'S1R':null,'S2G':null,'S2K':null,'S2R':null,'S3G':null,'S3K':null,'S3R':null,'S4G':null,'S4K':null,'S4R':null,'STG':null,'STK':null,'STR':null },
  },
  {
    collegeCode: 'E244',
    page: 1,
    ranks: { '1G':252,'1K':null,'1R':null,'2AG':290,'2AK':null,'2AR':546,'2BG':293,'2BK':null,'2BR':null,'3AG':158,'3AK':null,'3AR':null,'3BG':133,'3BK':null,'3BR':438,'GM':82,'GMK':null,'GMP':null,'GMR':206,'NRI':null,'OPN':null,'OTH':null,'S1G':585,'S1K':null,'S1R':null,'S2G':432,'S2K':null,'S2R':null,'S3G':286,'S3K':null,'S3R':null,'S4G':null,'S4K':null,'S4R':null,'STG':261,'STK':null,'STR':null },
  },
  {
    collegeCode: 'E245',
    page: 1,
    ranks: { '1G':null,'1K':null,'1R':null,'2AG':null,'2AK':null,'2AR':null,'2BG':null,'2BK':null,'2BR':null,'3AG':null,'3AK':null,'3AR':null,'3BG':null,'3BK':null,'3BR':null,'GM':840,'GMK':null,'GMP':null,'GMR':null,'NRI':null,'OPN':null,'OTH':null,'S1G':null,'S1K':null,'S1R':null,'S2G':null,'S2K':null,'S2R':null,'S3G':null,'S3K':null,'S3R':null,'S4G':null,'S4K':null,'S4R':null,'STG':null,'STK':null,'STR':null },
  },
  {
    collegeCode: 'E247',
    page: 1,
    ranks: { '1G':null,'1K':null,'1R':null,'2AG':null,'2AK':null,'2AR':null,'2BG':null,'2BK':null,'2BR':null,'3AG':null,'3AK':null,'3AR':null,'3BG':null,'3BK':null,'3BR':null,'GM':611,'GMK':null,'GMP':null,'GMR':null,'NRI':null,'OPN':null,'OTH':null,'S1G':null,'S1K':null,'S1R':null,'S2G':null,'S2K':null,'S2R':null,'S3G':null,'S3K':null,'S3R':null,'S4G':null,'S4K':null,'S4R':null,'STG':null,'STK':null,'STR':null },
  },
  {
    collegeCode: 'E248',
    page: 1,
    ranks: { '1G':753,'1K':null,'1R':null,'2AG':858,'2AK':null,'2AR':null,'2BG':349,'2BK':null,'2BR':null,'3AG':264,'3AK':null,'3AR':null,'3BG':213,'3BK':null,'3BR':null,'GM':207,'GMK':null,'GMP':null,'GMR':436,'NRI':null,'OPN':null,'OTH':null,'S1G':null,'S1K':null,'S1R':null,'S2G':null,'S2K':null,'S2R':null,'S3G':null,'S3K':null,'S3R':null,'S4G':null,'S4K':null,'S4R':null,'STG':460,'STK':null,'STR':null },
  },
  {
    collegeCode: 'E249',
    page: 1,
    ranks: { '1G':null,'1K':null,'1R':null,'2AG':null,'2AK':null,'2AR':null,'2BG':null,'2BK':null,'2BR':null,'3AG':null,'3AK':null,'3AR':null,'3BG':null,'3BK':null,'3BR':null,'GM':null,'GMK':null,'GMP':null,'GMR':null,'NRI':null,'OPN':null,'OTH':null,'S1G':null,'S1K':null,'S1R':null,'S2G':null,'S2K':null,'S2R':null,'S3G':null,'S3K':null,'S3R':null,'S4G':null,'S4K':null,'S4R':null,'STG':null,'STK':null,'STR':null },
  },
  {
    collegeCode: 'E259',
    page: 1,
    ranks: { '1G':null,'1K':null,'1R':null,'2AG':null,'2AK':null,'2AR':null,'2BG':null,'2BK':null,'2BR':null,'3AG':null,'3AK':null,'3AR':null,'3BG':null,'3BK':null,'3BR':null,'GM':822,'GMK':null,'GMP':null,'GMR':null,'NRI':null,'OPN':null,'OTH':null,'S1G':null,'S1K':null,'S1R':null,'S2G':null,'S2K':null,'S2R':null,'S3G':null,'S3K':null,'S3R':null,'S4G':null,'S4K':null,'S4R':null,'STG':null,'STK':null,'STR':null },
  },
  {
    collegeCode: 'E261',
    page: 1,
    ranks: { '1G':null,'1K':null,'1R':null,'2AG':null,'2AK':null,'2AR':null,'2BG':null,'2BK':null,'2BR':null,'3AG':null,'3AK':null,'3AR':null,'3BG':null,'3BK':null,'3BR':null,'GM':null,'GMK':null,'GMP':null,'GMR':null,'NRI':null,'OPN':null,'OTH':null,'S1G':null,'S1K':null,'S1R':null,'S2G':null,'S2K':null,'S2R':null,'S3G':null,'S3K':null,'S3R':null,'S4G':null,'S4K':null,'S4R':null,'STG':null,'STK':null,'STR':null },
  },
  {
    collegeCode: 'E263',
    page: 1,
    ranks: { '1G':null,'1K':null,'1R':null,'2AG':null,'2AK':null,'2AR':null,'2BG':null,'2BK':null,'2BR':null,'3AG':null,'3AK':null,'3AR':null,'3BG':null,'3BK':null,'3BR':null,'GM':795,'GMK':null,'GMP':null,'GMR':null,'NRI':null,'OPN':null,'OTH':null,'S1G':null,'S1K':null,'S1R':null,'S2G':null,'S2K':null,'S2R':null,'S3G':null,'S3K':null,'S3R':null,'S4G':null,'S4K':null,'S4R':null,'STG':null,'STK':null,'STR':null },
  },
  {
    collegeCode: 'E266',
    page: 1,
    ranks: { '1G':287.5,'1K':null,'1R':null,'2AG':361,'2AK':null,'2AR':null,'2BG':179,'2BK':null,'2BR':null,'3AG':89,'3AK':null,'3AR':null,'3BG':169,'3BK':null,'3BR':null,'GM':69,'GMK':null,'GMP':null,'GMR':709,'NRI':null,'OPN':null,'OTH':null,'S1G':807,'S1K':null,'S1R':null,'S2G':344,'S2K':null,'S2R':null,'S3G':458,'S3K':null,'S3R':null,'S4G':null,'S4K':null,'S4R':null,'STG':463,'STK':null,'STR':null },
  },
  {
    collegeCode: 'E276',
    page: 1,
    ranks: { '1G':787,'1K':null,'1R':null,'2AG':694,'2AK':null,'2AR':null,'2BG':408,'2BK':null,'2BR':null,'3AG':371,'3AK':null,'3AR':null,'3BG':535,'3BK':null,'3BR':null,'GM':350,'GMK':null,'GMP':null,'GMR':null,'NRI':null,'OPN':null,'OTH':null,'S1G':null,'S1K':null,'S1R':null,'S2G':null,'S2K':null,'S2R':null,'S3G':null,'S3K':null,'S3R':null,'S4G':null,'S4K':null,'S4R':null,'STG':802,'STK':null,'STR':null },
  },
  {
    collegeCode: 'E293',
    page: 1,
    ranks: { '1G':null,'1K':null,'1R':null,'2AG':null,'2AK':null,'2AR':null,'2BG':null,'2BK':null,'2BR':null,'3AG':null,'3AK':null,'3AR':null,'3BG':null,'3BK':null,'3BR':null,'GM':870.5,'GMK':null,'GMP':null,'GMR':null,'NRI':null,'OPN':null,'OTH':null,'S1G':null,'S1K':null,'S1R':null,'S2G':null,'S2K':null,'S2R':null,'S3G':null,'S3K':null,'S3R':null,'S4G':null,'S4K':null,'S4R':null,'STG':null,'STK':null,'STR':null },
  },
  {
    collegeCode: 'E294',
    page: 2,
    ranks: { '1G':null,'1K':null,'1R':null,'2AG':null,'2AK':null,'2AR':null,'2BG':null,'2BK':null,'2BR':null,'3AG':null,'3AK':null,'3AR':null,'3BG':null,'3BK':null,'3BR':null,'GM':444,'GMK':null,'GMP':null,'GMR':null,'NRI':null,'OPN':null,'OTH':null,'S1G':null,'S1K':null,'S1R':null,'S2G':null,'S2K':null,'S2R':null,'S3G':null,'S3K':null,'S3R':null,'S4G':null,'S4K':null,'S4R':null,'STG':null,'STK':null,'STR':null },
  },
  {
    collegeCode: 'E295',
    page: 2,
    ranks: { '1G':null,'1K':null,'1R':null,'2AG':null,'2AK':null,'2AR':null,'2BG':null,'2BK':null,'2BR':null,'3AG':null,'3AK':null,'3AR':null,'3BG':null,'3BK':null,'3BR':null,'GM':869,'GMK':null,'GMP':null,'GMR':null,'NRI':null,'OPN':null,'OTH':null,'S1G':null,'S1K':null,'S1R':null,'S2G':null,'S2K':null,'S2R':null,'S3G':null,'S3K':null,'S3R':null,'S4G':null,'S4K':null,'S4R':null,'STG':null,'STK':null,'STR':null },
  },
  {
    collegeCode: 'E296',
    page: 2,
    ranks: { '1G':null,'1K':null,'1R':null,'2AG':null,'2AK':null,'2AR':null,'2BG':null,'2BK':null,'2BR':null,'3AG':null,'3AK':null,'3AR':null,'3BG':null,'3BK':null,'3BR':null,'GM':631,'GMK':null,'GMP':null,'GMR':null,'NRI':null,'OPN':null,'OTH':null,'S1G':null,'S1K':null,'S1R':null,'S2G':null,'S2K':null,'S2R':null,'S3G':null,'S3K':null,'S3R':null,'S4G':null,'S4K':null,'S4R':null,'STG':null,'STK':null,'STR':null },
  },
  {
    collegeCode: 'E298',
    page: 2,
    ranks: { '1G':450,'1K':null,'1R':null,'2AG':395,'2AK':null,'2AR':null,'2BG':300,'2BK':null,'2BR':null,'3AG':182,'3AK':null,'3AR':null,'3BG':186,'3BK':null,'3BR':null,'GM':134,'GMK':null,'GMP':null,'GMR':null,'NRI':null,'OPN':null,'OTH':null,'S1G':834,'S1K':null,'S1R':null,'S2G':462,'S2K':null,'S2R':null,'S3G':null,'S3K':null,'S3R':null,'S4G':null,'S4K':null,'S4R':null,'STG':244,'STK':null,'STR':null },
  },
];

// ── College → courseId map (Bachelor of Architecture course in each college) ──
// Unmapped colleges are flagged for manual review.
const COLLEGE_COURSE_MAP = {
  'E039': { courseId: 'E039-C1', courseName: 'Bachelor of Architecture' },
  'E190': { courseId: 'E190-C1', courseName: 'Bachelor of Architecture' },
  // E215 (BMS School of Architecture, Yelahanka) – NOT in DB → skipped
  'E228': { courseId: 'E228-C1', courseName: 'Bachelor of Architecture' },
  'E229': { courseId: 'E229-C1', courseName: 'Bachelor of Architecture' },
  'E244': { courseId: 'E244-C1', courseName: 'Bachelor of Architecture' },
  'E245': { courseId: 'E245-C1', courseName: 'Bachelor of Architecture' },
  'E247': { courseId: 'E247-C1', courseName: 'Bachelor of Architecture' },
  'E248': { courseId: 'E248-C1', courseName: 'Bachelor of Architecture' },
  // E249 (Sri Siddhartha School of Architecture, Tumkur) – NOT in DB → skipped
  'E259': { courseId: 'E259-C1', courseName: 'Architecture' },
  'E261': { courseId: 'E261-C1', courseName: 'Bachelor of Architecture' },
  'E263': { courseId: 'E263-C1', courseName: 'Architecture' },
  'E266': { courseId: 'E266-C1', courseName: 'Bachelor of Architecture' },
  // E276 (Dayananda Sagar College of Architecture) – NOT in DB → skipped
  'E293': { courseId: 'E293-C1', courseName: 'Bachelor of Architecture' },
  'E294': { courseId: 'E294-C1', courseName: 'Bachelor of Architecture' },
  'E295': { courseId: 'E295-C1', courseName: 'Bachelor of Architecture' },
  'E296': { courseId: 'E296-C1', courseName: 'Bachelor of Architecture' },
  'E298': { courseId: 'E298-C1', courseName: 'Bachelor of Architecture' },
};

// ── Schema (mirrors cutoff.model.ts exactly) ─────────────────────────────────
const CutoffSchema = new mongoose.Schema({
  collegeId: { type: String, required: true },
  courseId:  { type: String, required: true },
  courseName: String,
  examCode:  { type: String, required: true },
  year:      { type: Number, required: true },
  round:     { type: Number, required: true },
  category:  { type: String, required: true },
  counsellingAuthority: { type: String, default: null },
  quota:     { type: String, default: null },
  branch:    String,
  closingRank: { type: Number, required: true },
  source:    { type: String, enum: ['official','manual_admin_entry','import'], default: 'official' },
  verifiedBy: { type: String, default: null },
  status:    { type: String, enum: ['verified','needs_review','imported','archived','invalid'], default: 'imported' },
  metadata:  { type: mongoose.Schema.Types.Mixed, default: {} },
  lastUpdated: { type: Date, default: Date.now },
}, { timestamps: true });

CutoffSchema.index(
  { collegeId:1, courseId:1, examCode:1, counsellingAuthority:1, quota:1, category:1, year:-1, round:1 },
  { unique: true, name: 'college_exam_authority_quota_category_history_unique' }
);

const CutoffImportLogSchema = new mongoose.Schema({
  importId:       { type: String, required: true, unique: true },
  fileName:       { type: String, required: true },
  totalRows:      { type: Number, required: true },
  insertedCount:  { type: Number, required: true, default: 0 },
  updatedCount:   { type: Number, required: true, default: 0 },
  failedCount:    { type: Number, required: true, default: 0 },
  errorLog:       { type: [String], default: [] },
  status:         { type: String, enum: ['completed','failed','rolled_back'], default: 'completed' },
  uploadedBy:     { type: String, required: true },
  affectedCutoffIds: { type: [String], default: [] },
}, { timestamps: true });

async function main() {
  console.log('═══════════════════════════════════════════════════════════════');
  console.log(' CareerCompass AI – KCET 2026 Architecture R2 Cutoff Import   ');
  console.log('═══════════════════════════════════════════════════════════════');
  console.log(`PDF : ${SOURCE_PDF}`);
  console.log(`Exam: ${EXAM_CODE} | Year: ${YEAR} | Round: ${ROUND} | Quota: ${QUOTA}`);
  console.log('───────────────────────────────────────────────────────────────');

  await mongoose.connect(MONGO_URI);
  console.log('✔ Connected to MongoDB:', mongoose.connection.name);

  const CutoffModel = mongoose.models.Cutoff ||
    mongoose.model('Cutoff', CutoffSchema);
  const CutoffImportLogModel = mongoose.models.CutoffImportLog ||
    mongoose.model('CutoffImportLog', CutoffImportLogSchema);

  const importId = `PDF_ARCH_2026R2_${Date.now()}`;
  const now = new Date();

  let totalExtracted = 0;  // non-null rank cells
  let inserted = 0;
  let skippedDuplicate = 0;
  let skippedNoCollege = 0;  // college not in DB
  let skippedAllDash = 0;    // college had no allotment in any category
  let failed = 0;
  const errors = [];
  const affectedIds = [];
  const skippedColleges = [];

  for (const record of PDF_RECORDS) {
    const { collegeCode, page, ranks } = record;
    const courseInfo = COLLEGE_COURSE_MAP[collegeCode];

    if (!courseInfo) {
      // College not in DB
      const hasAnyRank = Object.values(ranks).some(r => r !== null);
      skippedColleges.push({ collegeCode, page, hasAnyRank });
      skippedNoCollege++;
      console.log(`  ⚠ SKIPPED (not in DB): ${collegeCode} (page ${page})`);
      continue;
    }

    const { courseId, courseName } = courseInfo;
    const nonNullRanks = Object.entries(ranks).filter(([, v]) => v !== null);

    if (nonNullRanks.length === 0) {
      skippedAllDash++;
      console.log(`  ○ ${collegeCode} → no allotment in any category (all '--')`);
      continue;
    }

    console.log(`\n  Processing ${collegeCode} (${courseName}) — ${nonNullRanks.length} categories with ranks`);

    for (const [category, rank] of nonNullRanks) {
      totalExtracted++;
      const filter = {
        collegeId: collegeCode,
        courseId,
        examCode: EXAM_CODE,
        counsellingAuthority: COUNSELLING_AUTHORITY,
        quota: QUOTA,
        category,
        year: YEAR,
        round: ROUND,
      };

      const doc = {
        ...filter,
        courseName,
        branch: 'Architecture',
        closingRank: rank,
        source: 'official',
        verifiedBy: null,
        status: 'imported',
        metadata: {
          sourcePdf: SOURCE_PDF,
          sourcePage: page,
          stream: STREAM,
          seatTypeText: 'Rest Of karnataka Cut-Off Ranks',
          generatedOn: '23-08-2026',
          importId,
          importedBy: ADMIN_ID,
          importedAt: now.toISOString(),
        },
        lastUpdated: now,
      };

      try {
        const result = await CutoffModel.findOneAndUpdate(
          filter,
          { $set: doc },
          { upsert: true, new: true, rawResult: true }
        );

        if (result.lastErrorObject?.upserted) {
          inserted++;
          affectedIds.push(result.value._id.toString());
          process.stdout.write('    ✔ ');
        } else {
          skippedDuplicate++;
          process.stdout.write('    ↺ ');
        }
        console.log(`${collegeCode}/${category} = ${rank}`);
      } catch (err) {
        failed++;
        const msg = `${collegeCode}/${category}: ${err.message}`;
        errors.push(msg);
        console.log(`    ✗ ${msg}`);
      }
    }
  }

  // ── Write import log ────────────────────────────────────────────────────
  const logStatus = failed > 0 && inserted === 0 ? 'failed' : 'completed';
  try {
    await CutoffImportLogModel.create({
      importId,
      fileName: SOURCE_PDF,
      totalRows: totalExtracted,
      insertedCount: inserted,
      updatedCount: skippedDuplicate,
      failedCount: failed,
      errorLog: errors,
      status: logStatus,
      uploadedBy: ADMIN_ID,
      affectedCutoffIds: affectedIds,
    });
    console.log('\n✔ Import log written to DB (importId:', importId, ')');
  } catch (logErr) {
    console.error('⚠ Could not write import log:', logErr.message);
  }

  // ── Summary ─────────────────────────────────────────────────────────────
  console.log('\n╔═══════════════════════════════════════════════════════════╗');
  console.log('║                     IMPORT SUMMARY                       ║');
  console.log('╠═══════════════════════════════════════════════════════════╣');
  console.log(`║  PDF processed        : ${SOURCE_PDF.padEnd(33)}║`);
  console.log(`║  Colleges in PDF      : ${String(PDF_RECORDS.length).padEnd(33)}║`);
  console.log(`║  Total rank cells     : ${String(totalExtracted).padEnd(33)}║`);
  console.log(`║  Records inserted     : ${String(inserted).padEnd(33)}║`);
  console.log(`║  Already existed      : ${String(skippedDuplicate).padEnd(33)}║`);
  console.log(`║  All-dash (no allot.) : ${String(skippedAllDash).padEnd(33)}║`);
  console.log(`║  Failed               : ${String(failed).padEnd(33)}║`);
  console.log('╠═══════════════════════════════════════════════════════════╣');
  console.log(`║  Colleges not in DB (skipped — requires manual mapping):  ║`);
  if (skippedColleges.length === 0) {
    console.log('║    None                                                   ║');
  } else {
    for (const c of skippedColleges) {
      const hasRanks = c.hasAnyRank ? 'HAS RANKS' : 'all --';
      console.log(`║    ${c.collegeCode} (page ${c.page}) – ${hasRanks}`.padEnd(61) + '║');
    }
  }
  console.log('╚═══════════════════════════════════════════════════════════╝');

  if (errors.length) {
    console.log('\nErrors:');
    errors.forEach(e => console.log('  ✗', e));
  }

  await mongoose.disconnect();
  console.log('\n✔ Disconnected. Import complete.');
}

main().catch(err => {
  console.error('Fatal error:', err);
  process.exit(1);
});
