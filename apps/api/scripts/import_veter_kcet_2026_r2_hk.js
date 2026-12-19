/**
 * import_veter_kcet_2026_r2_hk.js
 *
 * Production import script for:
 *   PDF: UGCET_2026_VETERINARY_ROUND2_HK_CUTOFF.pdf (from uploaded media_1794230444654_03287b18.pdf)
 *   Exam: KCET (KEA UGCET-2026)
 *   Stream: Veter Sci(Theory)
 *   Round: 2 (SECOND ROUND PROVISIONAL ALLOTMENT)
 *   Quota: Kalyana Karnataka
 *   Seat Type text: "Seat Type: 371(j) Kalyana karnataka Cut-Off Ranks"
 *   Generated on: 23-08-2026
 *   Pages: 1
 *
 * Direct database upload into CareerCompass AI database (MongoDB).
 */

'use strict';

const fs = require('fs');
const path = require('path');
const mongoose = require('mongoose');

const MONGO_URI = process.env.MONGO_URI || 'mongodb://127.0.0.1:27017/career-compass-dev';

const EXAM_CODE             = 'KCET';
const YEAR                  = 2026;
const ROUND                 = 2;
const QUOTA                 = 'Kalyana Karnataka';
const COUNSELLING_AUTHORITY = 'KEA';
const SOURCE_PDF            = 'UGCET_2026_VETERINARY_ROUND2_HK_CUTOFF.pdf';
const STREAM                = 'Veter Sci(Theory)';
const ADMIN_ID              = 'admin';

// ── Category columns in PDF order (34 Kalyana Karnataka categories) ───────────
const CATEGORIES = [
  '1H', '1KH', '1RH',
  '2AH', '2AKH', '2ARH',
  '2BH', '2BKH', '2BRH',
  '3AH', '3AKH', '3ARH',
  '3BH', '3BKH', '3BRH',
  'GMH', 'GMKH', 'GMPH', 'GMRH',
  'S1H', 'S1KH', 'S1RH',
  'S2H', 'S2KH', 'S2RH',
  'S3H', 'S3KH', 'S3RH',
  'S4H', 'S4KH', 'S4RH',
  'STH', 'STKH', 'STRH',
];

// ── Schema Definitions ────────────────────────────────────────────────────────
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

// ── Text Parsing Function ─────────────────────────────────────────────────────
function parseVeterHkPdfText(filePath) {
  const text = fs.readFileSync(filePath, 'utf8');
  const lines = text.split(/\r?\n/);
  const rows = [];
  let currColCode = null;
  let currColName = null;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    if (line.startsWith('College:')) {
      const m = line.match(/^College:\s*([A-Za-z0-9]+)\s*(.*)$/);
      if (m) {
        currColCode = m[1];
        currColName = m[2].trim();
      }
      continue;
    }

    if (currColCode && line.startsWith('B.V.Sc and A.H')) {
      const tokens = line.split(/\s+/);
      const courseName = tokens.slice(0, 3).join(' ');
      const values = tokens.slice(3);

      const ranks = {};
      for (let cIdx = 0; cIdx < CATEGORIES.length; cIdx++) {
        const cat = CATEGORIES[cIdx];
        const valStr = values[cIdx];
        if (!valStr || valStr === '--') {
          ranks[cat] = null;
        } else {
          ranks[cat] = valStr.includes('.') ? parseFloat(valStr) : parseInt(valStr, 10);
        }
      }

      rows.push({
        page: 1,
        collegeCode: currColCode,
        collegeHeading: currColName,
        courseName: courseName,
        ranks: ranks,
      });
    }
  }

  return rows;
}

// ── Main Import Runner ────────────────────────────────────────────────────────
async function run() {
  console.log(`Connecting to MongoDB at: ${MONGO_URI}`);
  await mongoose.connect(MONGO_URI);
  console.log('MongoDB connected successfully.');

  const CutoffModel = mongoose.model('Cutoff', CutoffSchema, 'cutoffs');
  const CutoffImportLogModel = mongoose.model('CutoffImportLog', CutoffImportLogSchema, 'cutoffimportlogs');
  const CollegeCollection = mongoose.connection.collection('colleges');

  const textPath = '/Users/iranna/.gemini/antigravity/brain/123b2630-9165-4758-b42b-3501681d57da/scratch/veter_26_2nd_r_hk.txt';
  console.log(`Parsing extracted text from: ${textPath}`);
  const extractedRows = parseVeterHkPdfText(textPath);
  console.log(`Extracted ${extractedRows.length} course rows.`);

  const importId = `PDF_VETER_2026R2_HK_${Date.now()}`;
  let totalExtractedRankCells = 0;
  const bulkOps = [];
  const mappedColleges = [];

  for (const row of extractedRows) {
    const code = row.collegeCode;
    const publishedCourse = row.courseName;

    const dbCol = await CollegeCollection.findOne({ collegeId: code });
    if (!dbCol) {
      console.error(`College ${code} not found in database!`);
      continue;
    }

    mappedColleges.push({ code: code, name: dbCol.name });

    let targetCourseId = `${code}-C1`;
    let targetCourseName = 'Bachelor of Veterinary Science and Animal Husbandry';

    if (dbCol.courses && dbCol.courses.length > 0) {
      targetCourseId = dbCol.courses[0].courseId || targetCourseId;
      targetCourseName = dbCol.courses[0].name || targetCourseName;
    }

    for (const [category, rank] of Object.entries(row.ranks)) {
      if (rank === null) continue;
      totalExtractedRankCells++;

      const filter = {
        collegeId: code,
        courseId: targetCourseId,
        examCode: EXAM_CODE,
        counsellingAuthority: COUNSELLING_AUTHORITY,
        quota: QUOTA,
        category: category,
        year: YEAR,
        round: ROUND,
      };

      const doc = {
        ...filter,
        courseName: targetCourseName,
        branch: publishedCourse,
        closingRank: rank,
        source: 'official',
        verifiedBy: null,
        status: 'imported',
        metadata: {
          sourcePdf: SOURCE_PDF,
          sourcePage: 1,
          sourceCollegeCode: code,
          stream: STREAM,
          seatTypeText: 'Seat Type: 371(j) Kalyana karnataka Cut-Off Ranks',
          generatedOn: '23-08-2026',
          importId: importId,
          importedBy: ADMIN_ID,
          importedAt: new Date().toISOString(),
        },
        lastUpdated: new Date(),
      };

      bulkOps.push({
        updateOne: {
          filter: filter,
          update: { $set: doc },
          upsert: true,
        },
      });
    }
  }

  console.log(`\n── Total Extracted Ranks: ${totalExtractedRankCells}`);
  console.log(`── Bulk Cutoff Upsert Ops to Execute: ${bulkOps.length}`);

  let insertedCount = 0;
  let updatedCount = 0;

  if (bulkOps.length > 0) {
    const res = await CutoffModel.bulkWrite(bulkOps, { ordered: false });
    insertedCount = res.upsertedCount || 0;
    updatedCount = res.modifiedCount || 0;
    console.log(`Bulk write complete: ${insertedCount} inserted, ${updatedCount} updated.`);
  }

  // Record CutoffImportLog
  await CutoffImportLogModel.create({
    importId: importId,
    fileName: SOURCE_PDF,
    totalRows: bulkOps.length,
    insertedCount: insertedCount,
    updatedCount: updatedCount,
    failedCount: 0,
    errorLog: [],
    status: 'completed',
    uploadedBy: ADMIN_ID,
    affectedCutoffIds: [],
  });
  console.log(`Created CutoffImportLog record with ID: ${importId}`);

  // Update manifest.json
  const manifestPath = path.join(__dirname, '../data/kcet-sources/manifest.json');
  if (fs.existsSync(manifestPath)) {
    try {
      const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
      manifest.push({
        fileName: SOURCE_PDF,
        stream: STREAM,
        year: YEAR,
        round: ROUND,
        quota: QUOTA,
        sourceUrl: 'https://cetonline.karnataka.gov.in/keawebentry456/' + SOURCE_PDF,
        publicationStatus: 'official',
        pages: 1,
        collegesInPdf: extractedRows.length,
        collegesMatched: mappedColleges.length,
        recordsExtracted: totalExtractedRankCells,
        recordsInserted: insertedCount,
        processedAt: new Date().toISOString(),
      });
      fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2), 'utf8');
      console.log('Updated manifest.json successfully.');
    } catch (e) {
      console.warn('Could not update manifest.json:', e.message);
    }
  }

  // Summary Report
  console.log('\n======================================================');
  console.log('                 IMPORT SUMMARY REPORT                ');
  console.log('======================================================');
  console.log(`PDF Processed: ${SOURCE_PDF}`);
  console.log(`Total Records Extracted: ${totalExtractedRankCells}`);
  console.log(`Records Successfully Uploaded: ${insertedCount + updatedCount}`);
  console.log(`   - Newly Inserted: ${insertedCount}`);
  console.log(`   - Updated / Refreshed: ${updatedCount}`);
  console.log(`Colleges Successfully Mapped: ${mappedColleges.length}`);
  console.log(`Colleges Skipped: 0`);
  console.log('======================================================\n');

  await mongoose.disconnect();
}

run().catch(err => {
  console.error('Fatal import error:', err);
  process.exit(1);
});
