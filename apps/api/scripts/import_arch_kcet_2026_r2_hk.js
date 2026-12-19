/**
 * import_arch_kcet_2026_r2_hk.js
 *
 * Direct import for:
 *   PDF: agri_26_2nd_r_hk.pdf
 *   Exam: KCET (KEA UGCET-2026)
 *   Stream: Architecture
 *   Round: 2 (SECOND ROUND PROVISIONAL ALLOTMENT)
 *   Quota: Kalyana Karnataka   [371(j) HK region]
 *   Seat Type text: "371(j) Kalyana karnataka Cut-Off Ranks"
 *   Generated: 23-08-2026  |  Pages: 2
 *
 * Category columns (H-suffix, KEA_KK_CATEGORIES):
 *   1H  1KH  1RH  2AH  2AKH  2ARH  2BH  2BKH  2BRH
 *   3AH 3AKH 3ARH 3BH  3BKH  3BRH
 *   GMH GMKH GMPH GMRH
 *   S1H S1KH S1RH  S2H S2KH S2RH  S3H S3KH S3RH  S4H S4KH S4RH
 *   STH STKH STRH
 */

'use strict';

const mongoose = require('mongoose');

const MONGO_URI = process.env.MONGO_URI || 'mongodb://127.0.0.1:27017/career-compass-dev';

const EXAM_CODE             = 'KCET';
const YEAR                  = 2026;
const ROUND                 = 2;
const QUOTA                 = 'Kalyana Karnataka';
const COUNSELLING_AUTHORITY = 'KEA';
const SOURCE_PDF            = 'agri_26_2nd_r_hk.pdf';
const STREAM                = 'Architecture';
const ADMIN_ID              = 'admin-script';

// All 35 KK category columns in PDF order
const CATEGORIES = [
  '1H','1KH','1RH',
  '2AH','2AKH','2ARH',
  '2BH','2BKH','2BRH',
  '3AH','3AKH','3ARH',
  '3BH','3BKH','3BRH',
  'GMH','GMKH','GMPH','GMRH',
  'S1H','S1KH','S1RH',
  'S2H','S2KH','S2RH',
  'S3H','S3KH','S3RH',
  'S4H','S4KH','S4RH',
  'STH','STKH','STRH',
];

// ── Extracted PDF data (every college, every page) ─────────────────────────
// null = '--' (no allotment published)
const PDF_RECORDS = [
  // ── Page 1 ──────────────────────────────────────────────────────────────
  { collegeCode:'E039', page:1, ranks:{
    '1H':null,'1KH':null,'1RH':null,'2AH':null,'2AKH':null,'2ARH':null,
    '2BH':null,'2BKH':null,'2BRH':null,'3AH':null,'3AKH':null,'3ARH':null,
    '3BH':null,'3BKH':null,'3BRH':null,'GMH':null,'GMKH':null,'GMPH':null,
    'GMRH':null,'S1H':null,'S1KH':null,'S1RH':null,'S2H':null,'S2KH':null,
    'S2RH':null,'S3H':null,'S3KH':null,'S3RH':null,'S4H':null,'S4KH':null,
    'S4RH':null,'STH':null,'STKH':null,'STRH':null,
  }},
  { collegeCode:'E190', page:1, ranks:{
    '1H':null,'1KH':null,'1RH':null,'2AH':null,'2AKH':null,'2ARH':null,
    '2BH':null,'2BKH':null,'2BRH':null,'3AH':null,'3AKH':null,'3ARH':null,
    '3BH':null,'3BKH':null,'3BRH':null,'GMH':null,'GMKH':null,'GMPH':null,
    'GMRH':null,'S1H':null,'S1KH':null,'S1RH':null,'S2H':null,'S2KH':null,
    'S2RH':null,'S3H':null,'S3KH':null,'S3RH':null,'S4H':null,'S4KH':null,
    'S4RH':null,'STH':null,'STKH':null,'STRH':null,
  }},
  { collegeCode:'E215', page:1, ranks:{   // NOT IN DB — skipped below
    '1H':null,'1KH':null,'1RH':null,'2AH':null,'2AKH':null,'2ARH':null,
    '2BH':null,'2BKH':null,'2BRH':null,'3AH':null,'3AKH':null,'3ARH':null,
    '3BH':null,'3BKH':null,'3BRH':null,'GMH':365,'GMKH':null,'GMPH':null,
    'GMRH':null,'S1H':null,'S1KH':null,'S1RH':null,'S2H':null,'S2KH':null,
    'S2RH':null,'S3H':null,'S3KH':null,'S3RH':null,'S4H':null,'S4KH':null,
    'S4RH':null,'STH':null,'STKH':null,'STRH':null,
  }},
  { collegeCode:'E228', page:1, ranks:{
    '1H':null,'1KH':null,'1RH':null,'2AH':null,'2AKH':null,'2ARH':null,
    '2BH':null,'2BKH':null,'2BRH':null,'3AH':null,'3AKH':null,'3ARH':null,
    '3BH':null,'3BKH':null,'3BRH':null,'GMH':null,'GMKH':null,'GMPH':null,
    'GMRH':null,'S1H':null,'S1KH':null,'S1RH':null,'S2H':null,'S2KH':null,
    'S2RH':null,'S3H':null,'S3KH':null,'S3RH':null,'S4H':null,'S4KH':null,
    'S4RH':null,'STH':null,'STKH':null,'STRH':null,
  }},
  { collegeCode:'E229', page:1, ranks:{
    '1H':null,'1KH':null,'1RH':null,'2AH':null,'2AKH':null,'2ARH':null,
    '2BH':null,'2BKH':null,'2BRH':null,'3AH':null,'3AKH':null,'3ARH':null,
    '3BH':null,'3BKH':null,'3BRH':null,'GMH':null,'GMKH':null,'GMPH':null,
    'GMRH':null,'S1H':null,'S1KH':null,'S1RH':null,'S2H':null,'S2KH':null,
    'S2RH':null,'S3H':null,'S3KH':null,'S3RH':null,'S4H':null,'S4KH':null,
    'S4RH':null,'STH':null,'STKH':null,'STRH':null,
  }},
  { collegeCode:'E244', page:1, ranks:{
    '1H':null,'1KH':null,'1RH':null,'2AH':328,'2AKH':null,'2ARH':null,
    '2BH':null,'2BKH':null,'2BRH':null,'3AH':null,'3AKH':null,'3ARH':null,
    '3BH':null,'3BKH':null,'3BRH':null,'GMH':173,'GMKH':null,'GMPH':null,
    'GMRH':null,'S1H':null,'S1KH':null,'S1RH':null,'S2H':463.5,'S2KH':null,
    'S2RH':null,'S3H':null,'S3KH':null,'S3RH':null,'S4H':null,'S4KH':null,
    'S4RH':null,'STH':null,'STKH':null,'STRH':null,
  }},
  { collegeCode:'E245', page:1, ranks:{
    '1H':null,'1KH':null,'1RH':null,'2AH':null,'2AKH':null,'2ARH':null,
    '2BH':null,'2BKH':null,'2BRH':null,'3AH':null,'3AKH':null,'3ARH':null,
    '3BH':null,'3BKH':null,'3BRH':null,'GMH':null,'GMKH':null,'GMPH':null,
    'GMRH':null,'S1H':null,'S1KH':null,'S1RH':null,'S2H':null,'S2KH':null,
    'S2RH':null,'S3H':null,'S3KH':null,'S3RH':null,'S4H':null,'S4KH':null,
    'S4RH':null,'STH':null,'STKH':null,'STRH':null,
  }},
  { collegeCode:'E247', page:1, ranks:{
    '1H':null,'1KH':null,'1RH':null,'2AH':null,'2AKH':null,'2ARH':null,
    '2BH':null,'2BKH':null,'2BRH':null,'3AH':null,'3AKH':null,'3ARH':null,
    '3BH':null,'3BKH':null,'3BRH':null,'GMH':null,'GMKH':null,'GMPH':null,
    'GMRH':null,'S1H':null,'S1KH':null,'S1RH':null,'S2H':null,'S2KH':null,
    'S2RH':null,'S3H':null,'S3KH':null,'S3RH':null,'S4H':null,'S4KH':null,
    'S4RH':null,'STH':null,'STKH':null,'STRH':null,
  }},
  { collegeCode:'E248', page:1, ranks:{
    '1H':null,'1KH':null,'1RH':null,'2AH':null,'2AKH':null,'2ARH':null,
    '2BH':null,'2BKH':null,'2BRH':null,'3AH':null,'3AKH':null,'3ARH':null,
    '3BH':null,'3BKH':null,'3BRH':null,'GMH':340,'GMKH':null,'GMPH':null,
    'GMRH':null,'S1H':null,'S1KH':null,'S1RH':null,'S2H':null,'S2KH':null,
    'S2RH':null,'S3H':null,'S3KH':null,'S3RH':null,'S4H':null,'S4KH':null,
    'S4RH':null,'STH':null,'STKH':null,'STRH':null,
  }},
  { collegeCode:'E249', page:1, ranks:{
    '1H':null,'1KH':null,'1RH':null,'2AH':null,'2AKH':null,'2ARH':null,
    '2BH':null,'2BKH':null,'2BRH':null,'3AH':null,'3AKH':null,'3ARH':null,
    '3BH':null,'3BKH':null,'3BRH':null,'GMH':null,'GMKH':null,'GMPH':null,
    'GMRH':null,'S1H':null,'S1KH':null,'S1RH':null,'S2H':null,'S2KH':null,
    'S2RH':null,'S3H':null,'S3KH':null,'S3RH':null,'S4H':null,'S4KH':null,
    'S4RH':null,'STH':null,'STKH':null,'STRH':null,
  }},
  { collegeCode:'E259', page:1, ranks:{
    '1H':null,'1KH':null,'1RH':null,'2AH':null,'2AKH':null,'2ARH':null,
    '2BH':null,'2BKH':null,'2BRH':null,'3AH':null,'3AKH':null,'3ARH':null,
    '3BH':null,'3BKH':null,'3BRH':null,'GMH':null,'GMKH':null,'GMPH':null,
    'GMRH':null,'S1H':null,'S1KH':null,'S1RH':null,'S2H':null,'S2KH':null,
    'S2RH':null,'S3H':null,'S3KH':null,'S3RH':null,'S4H':null,'S4KH':null,
    'S4RH':null,'STH':null,'STKH':null,'STRH':null,
  }},
  { collegeCode:'E261', page:1, ranks:{
    '1H':null,'1KH':null,'1RH':null,'2AH':null,'2AKH':null,'2ARH':null,
    '2BH':null,'2BKH':null,'2BRH':null,'3AH':null,'3AKH':null,'3ARH':null,
    '3BH':null,'3BKH':null,'3BRH':null,'GMH':null,'GMKH':null,'GMPH':null,
    'GMRH':null,'S1H':null,'S1KH':null,'S1RH':null,'S2H':null,'S2KH':null,
    'S2RH':null,'S3H':null,'S3KH':null,'S3RH':null,'S4H':null,'S4KH':null,
    'S4RH':null,'STH':null,'STKH':null,'STRH':null,
  }},
  { collegeCode:'E263', page:1, ranks:{
    '1H':null,'1KH':null,'1RH':null,'2AH':null,'2AKH':null,'2ARH':null,
    '2BH':null,'2BKH':null,'2BRH':null,'3AH':null,'3AKH':null,'3ARH':null,
    '3BH':null,'3BKH':null,'3BRH':null,'GMH':null,'GMKH':null,'GMPH':null,
    'GMRH':null,'S1H':null,'S1KH':null,'S1RH':null,'S2H':null,'S2KH':null,
    'S2RH':null,'S3H':null,'S3KH':null,'S3RH':null,'S4H':null,'S4KH':null,
    'S4RH':null,'STH':null,'STKH':null,'STRH':null,
  }},
  { collegeCode:'E266', page:1, ranks:{
    '1H':null,'1KH':null,'1RH':null,'2AH':614,'2AKH':null,'2ARH':null,
    '2BH':null,'2BKH':null,'2BRH':null,'3AH':null,'3AKH':null,'3ARH':null,
    '3BH':null,'3BKH':null,'3BRH':null,'GMH':212,'GMKH':null,'GMPH':null,
    'GMRH':null,'S1H':null,'S1KH':null,'S1RH':null,'S2H':null,'S2KH':null,
    'S2RH':null,'S3H':null,'S3KH':null,'S3RH':null,'S4H':null,'S4KH':null,
    'S4RH':null,'STH':null,'STKH':null,'STRH':null,
  }},
  { collegeCode:'E276', page:1, ranks:{   // NOT IN DB — skipped below
    '1H':null,'1KH':null,'1RH':null,'2AH':850,'2AKH':null,'2ARH':null,
    '2BH':null,'2BKH':null,'2BRH':null,'3AH':null,'3AKH':null,'3ARH':null,
    '3BH':null,'3BKH':null,'3BRH':null,'GMH':488,'GMKH':null,'GMPH':null,
    'GMRH':null,'S1H':null,'S1KH':null,'S1RH':null,'S2H':null,'S2KH':null,
    'S2RH':null,'S3H':null,'S3KH':null,'S3RH':null,'S4H':null,'S4KH':null,
    'S4RH':null,'STH':null,'STKH':null,'STRH':null,
  }},
  { collegeCode:'E293', page:1, ranks:{
    '1H':null,'1KH':null,'1RH':null,'2AH':null,'2AKH':null,'2ARH':null,
    '2BH':null,'2BKH':null,'2BRH':null,'3AH':null,'3AKH':null,'3ARH':null,
    '3BH':null,'3BKH':null,'3BRH':null,'GMH':null,'GMKH':null,'GMPH':null,
    'GMRH':null,'S1H':null,'S1KH':null,'S1RH':null,'S2H':null,'S2KH':null,
    'S2RH':null,'S3H':null,'S3KH':null,'S3RH':null,'S4H':null,'S4KH':null,
    'S4RH':null,'STH':null,'STKH':null,'STRH':null,
  }},
  // ── Page 2 ──────────────────────────────────────────────────────────────
  { collegeCode:'E294', page:2, ranks:{
    '1H':null,'1KH':null,'1RH':null,'2AH':null,'2AKH':null,'2ARH':null,
    '2BH':null,'2BKH':null,'2BRH':null,'3AH':null,'3AKH':null,'3ARH':null,
    '3BH':null,'3BKH':null,'3BRH':null,'GMH':null,'GMKH':null,'GMPH':null,
    'GMRH':null,'S1H':null,'S1KH':null,'S1RH':null,'S2H':null,'S2KH':null,
    'S2RH':null,'S3H':null,'S3KH':null,'S3RH':null,'S4H':null,'S4KH':null,
    'S4RH':null,'STH':null,'STKH':null,'STRH':null,
  }},
  { collegeCode:'E295', page:2, ranks:{
    '1H':null,'1KH':null,'1RH':null,'2AH':null,'2AKH':null,'2ARH':null,
    '2BH':null,'2BKH':null,'2BRH':null,'3AH':null,'3AKH':null,'3ARH':null,
    '3BH':null,'3BKH':null,'3BRH':null,'GMH':null,'GMKH':null,'GMPH':null,
    'GMRH':null,'S1H':null,'S1KH':null,'S1RH':null,'S2H':null,'S2KH':null,
    'S2RH':null,'S3H':null,'S3KH':null,'S3RH':null,'S4H':null,'S4KH':null,
    'S4RH':null,'STH':null,'STKH':null,'STRH':null,
  }},
  { collegeCode:'E296', page:2, ranks:{
    '1H':null,'1KH':null,'1RH':null,'2AH':null,'2AKH':null,'2ARH':null,
    '2BH':null,'2BKH':null,'2BRH':null,'3AH':null,'3AKH':null,'3ARH':null,
    '3BH':null,'3BKH':null,'3BRH':null,'GMH':null,'GMKH':null,'GMPH':null,
    'GMRH':null,'S1H':null,'S1KH':null,'S1RH':null,'S2H':null,'S2KH':null,
    'S2RH':null,'S3H':null,'S3KH':null,'S3RH':null,'S4H':null,'S4KH':null,
    'S4RH':null,'STH':null,'STKH':null,'STRH':null,
  }},
  { collegeCode:'E298', page:2, ranks:{
    '1H':null,'1KH':null,'1RH':null,'2AH':null,'2AKH':null,'2ARH':null,
    '2BH':547,'2BKH':null,'2BRH':null,'3AH':null,'3AKH':null,'3ARH':null,
    '3BH':null,'3BKH':null,'3BRH':null,'GMH':null,'GMKH':null,'GMPH':null,
    'GMRH':null,'S1H':null,'S1KH':null,'S1RH':null,'S2H':null,'S2KH':null,
    'S2RH':null,'S3H':null,'S3KH':null,'S3RH':null,'S4H':null,'S4KH':null,
    'S4RH':null,'STH':null,'STKH':null,'STRH':null,
  }},
];

// College → Bachelor of Architecture courseId (same mapping as ROK import)
// E215 and E276 not in DB; E249 all-dash.
const COLLEGE_COURSE_MAP = {
  'E039': { courseId:'E039-C1', courseName:'Bachelor of Architecture' },
  'E190': { courseId:'E190-C1', courseName:'Bachelor of Architecture' },
  // E215 – NOT IN DB
  'E228': { courseId:'E228-C1', courseName:'Bachelor of Architecture' },
  'E229': { courseId:'E229-C1', courseName:'Bachelor of Architecture' },
  'E244': { courseId:'E244-C1', courseName:'Bachelor of Architecture' },
  'E245': { courseId:'E245-C1', courseName:'Bachelor of Architecture' },
  'E247': { courseId:'E247-C1', courseName:'Bachelor of Architecture' },
  'E248': { courseId:'E248-C1', courseName:'Bachelor of Architecture' },
  // E249 – NOT IN DB
  'E259': { courseId:'E259-C1', courseName:'Architecture' },
  'E261': { courseId:'E261-C1', courseName:'Bachelor of Architecture' },
  'E263': { courseId:'E263-C1', courseName:'Architecture' },
  'E266': { courseId:'E266-C1', courseName:'Bachelor of Architecture' },
  // E276 – NOT IN DB
  'E293': { courseId:'E293-C1', courseName:'Bachelor of Architecture' },
  'E294': { courseId:'E294-C1', courseName:'Bachelor of Architecture' },
  'E295': { courseId:'E295-C1', courseName:'Bachelor of Architecture' },
  'E296': { courseId:'E296-C1', courseName:'Bachelor of Architecture' },
  'E298': { courseId:'E298-C1', courseName:'Bachelor of Architecture' },
};

// ── Mongoose schemas (mirror cutoff.model.ts) ─────────────────────────────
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
  console.log('═══════════════════════════════════════════════════════════════════');
  console.log(' CareerCompass AI – KCET 2026 Architecture R2 HK Cutoff Import   ');
  console.log('═══════════════════════════════════════════════════════════════════');
  console.log(`PDF : ${SOURCE_PDF}`);
  console.log(`Exam: ${EXAM_CODE} | Year: ${YEAR} | Round: ${ROUND} | Quota: ${QUOTA}`);
  console.log('───────────────────────────────────────────────────────────────────');

  await mongoose.connect(MONGO_URI);
  console.log('✔ Connected to MongoDB:', mongoose.connection.name);

  const CutoffModel = mongoose.models.Cutoff ||
    mongoose.model('Cutoff', CutoffSchema);
  const CutoffImportLogModel = mongoose.models.CutoffImportLog ||
    mongoose.model('CutoffImportLog', CutoffImportLogSchema);

  const importId = `PDF_ARCH_2026R2_HK_${Date.now()}`;
  const now = new Date();

  let totalExtracted = 0;
  let inserted = 0;
  let skippedDuplicate = 0;
  let skippedNoCollege = 0;
  let skippedAllDash = 0;
  let failed = 0;
  const errors = [];
  const affectedIds = [];
  const skippedColleges = [];

  for (const record of PDF_RECORDS) {
    const { collegeCode, page, ranks } = record;
    const courseInfo = COLLEGE_COURSE_MAP[collegeCode];

    if (!courseInfo) {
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
      console.log(`  ○ ${collegeCode} → no allotment in any KK category (all '--')`);
      continue;
    }

    console.log(`\n  Processing ${collegeCode} (${courseName}) — ${nonNullRanks.length} KK categories with ranks`);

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
          seatTypeText: '371(j) Kalyana karnataka Cut-Off Ranks',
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
    console.log('\n✔ Import log written (importId:', importId, ')');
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
  console.log('║  Colleges not in DB (skipped — requires manual mapping):  ║');
  if (skippedColleges.length === 0) {
    console.log('║    None                                                   ║');
  } else {
    for (const c of skippedColleges) {
      const hasRanks = c.hasAnyRank ? 'HAS RANKS' : 'all --';
      const line = `║    ${c.collegeCode} (page ${c.page}) – ${hasRanks}`;
      console.log(line.padEnd(61) + '║');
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
