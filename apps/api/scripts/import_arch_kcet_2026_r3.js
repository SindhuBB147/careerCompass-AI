/**
 * import_arch_kcet_2026_r3.js
 *
 * Production import script for KCET 2026 Architecture Round 3:
 *   1. UGCET_2026_ARCH_ROUND3_HK_CUTOFF.pdf
 *      - Stream: Architecture
 *      - Round: 3 (THIRD ROUND PROVISIONAL ALLOTMENT)
 *      - Quota: Kalyana Karnataka (371(j) Kalyana karnataka Cut-Off Ranks)
 *      - Generated on: 04-09-2026
 *      - Pages: 2
 *
 *   2. UGCET_2026_ARCH_ROUND3_CUTOFF.pdf
 *      - Stream: Architecture
 *      - Round: 3 (THIRD ROUND PROVISIONAL ALLOTMENT)
 *      - Quota: Rest of Karnataka (Rest Of karnataka Cut-Off Ranks)
 *      - Generated on: 04-09-2026
 *      - Pages: 2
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
const ROUND                 = 3;
const COUNSELLING_AUTHORITY = 'KEA';
const STREAM                = 'Architecture';
const ADMIN_ID              = 'admin';

const HK_CATEGORIES = [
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

const ROK_CATEGORIES = [
  '1G', '1K', '1R',
  '2AG', '2AK', '2AR',
  '2BG', '2BK', '2BR',
  '3AG', '3AK', '3AR',
  '3BG', '3BK', '3BR',
  'GM', 'GMK', 'GMP', 'GMR',
  'NRI', 'OPN', 'OTH',
  'S1G', 'S1K', 'S1R',
  'S2G', 'S2K', 'S2R',
  'S3G', 'S3K', 'S3R',
  'S4G', 'S4K', 'S4R',
  'STG', 'STK', 'STR',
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

// ── Parsing Function ──────────────────────────────────────────────────────────
function parseArchPdfText(filePath, categories) {
  const text = fs.readFileSync(filePath, 'utf8');
  const pages = text.split('\x0c').slice(0, 2);
  const rows = [];

  for (let pIdx = 0; pIdx < pages.length; pIdx++) {
    const pageNum = pIdx + 1;
    const lines = pages[pIdx].split(/\r?\n/);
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

      if (currColCode && line.startsWith('ARCHITECTURE')) {
        const tokens = line.split(/\s+/);
        const courseName = tokens[0];
        const values = tokens.slice(1);

        const ranks = {};
        for (let cIdx = 0; cIdx < categories.length; cIdx++) {
          const cat = categories[cIdx];
          const valStr = values[cIdx];
          if (!valStr || valStr === '--') {
            ranks[cat] = null;
          } else {
            ranks[cat] = valStr.includes('.') ? parseFloat(valStr) : parseInt(valStr, 10);
          }
        }

        rows.push({
          page: pageNum,
          collegeCode: currColCode,
          collegeHeading: currColName,
          courseName: courseName,
          ranks: ranks,
        });
      }
    }
  }

  return rows;
}

// ── Import One PDF Runner ─────────────────────────────────────────────────────
async function importPdf(config, models) {
  const { CutoffModel, CutoffImportLogModel, CollegeCollection } = models;
  const { fileName, textPath, quota, seatTypeText, categories } = config;

  console.log(`\n======================================================`);
  console.log(`Processing: ${fileName} (${quota})`);
  console.log(`======================================================`);

  const extractedRows = parseArchPdfText(textPath, categories);
  console.log(`Extracted ${extractedRows.length} course rows.`);

  const importId = `PDF_ARCH_2026R3_${quota === 'Kalyana Karnataka' ? 'HK_' : ''}${Date.now()}`;
  let totalExtractedRankCells = 0;
  const bulkOps = [];
  const skippedCollegesMap = new Map();
  const mappedCollegesSet = new Set();

  for (const row of extractedRows) {
    const code = row.collegeCode;
    const page = row.page;
    const nonNullRanks = Object.values(row.ranks).filter(v => v !== null);
    totalExtractedRankCells += nonNullRanks.length;

    const dbCol = await CollegeCollection.findOne({ collegeId: code });
    if (!dbCol) {
      if (!skippedCollegesMap.has(code)) {
        skippedCollegesMap.set(code, {
          collegeCode: code,
          name: row.collegeHeading,
          page: page,
          ranksCount: nonNullRanks.length,
          reason: 'College code not found in colleges collection (unmatched college)',
        });
      } else {
        const entry = skippedCollegesMap.get(code);
        entry.ranksCount += nonNullRanks.length;
      }
      continue;
    }

    mappedCollegesSet.add(code);

    let targetCourseId = `${code}-C1`;
    let targetCourseName = 'Bachelor of Architecture';

    if (dbCol.courses && dbCol.courses.length > 0) {
      const archCourse = dbCol.courses.find(c => /arch/i.test(c.name));
      if (archCourse) {
        targetCourseId = archCourse.courseId;
        targetCourseName = archCourse.name;
      } else {
        targetCourseId = dbCol.courses[0].courseId;
        targetCourseName = dbCol.courses[0].name;
      }
    }

    for (const [category, rank] of Object.entries(row.ranks)) {
      if (rank === null) continue;

      const filter = {
        collegeId: code,
        courseId: targetCourseId,
        examCode: EXAM_CODE,
        counsellingAuthority: COUNSELLING_AUTHORITY,
        quota: quota,
        category: category,
        year: YEAR,
        round: ROUND,
      };

      const doc = {
        ...filter,
        courseName: targetCourseName,
        branch: 'Architecture',
        closingRank: rank,
        source: 'official',
        verifiedBy: null,
        status: 'imported',
        metadata: {
          sourcePdf: fileName,
          sourcePage: page,
          sourceCollegeCode: code,
          stream: STREAM,
          seatTypeText: seatTypeText,
          generatedOn: '04-09-2026',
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

  console.log(`Total Extracted Ranks: ${totalExtractedRankCells}`);
  console.log(`Bulk Cutoff Upsert Ops to Execute: ${bulkOps.length}`);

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
    fileName: fileName,
    totalRows: bulkOps.length,
    insertedCount: insertedCount,
    updatedCount: updatedCount,
    failedCount: 0,
    errorLog: [],
    status: 'completed',
    uploadedBy: ADMIN_ID,
    affectedCutoffIds: [],
  });

  // Update manifest.json
  const manifestPath = path.join(__dirname, '../data/kcet-sources/manifest.json');
  if (fs.existsSync(manifestPath)) {
    try {
      const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
      manifest.push({
        fileName: fileName,
        stream: STREAM,
        year: YEAR,
        round: ROUND,
        quota: quota,
        sourceUrl: 'https://cetonline.karnataka.gov.in/keawebentry456/' + fileName,
        publicationStatus: 'official',
        pages: 2,
        collegesInPdf: extractedRows.length,
        collegesMatched: mappedCollegesSet.size,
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

  return {
    fileName,
    quota,
    totalExtracted: totalExtractedRankCells,
    insertedCount,
    updatedCount,
    mappedCollegesCount: mappedCollegesSet.size,
    skippedColleges: skippedCollegesMap,
  };
}

// ── Main Runner ───────────────────────────────────────────────────────────────
async function run() {
  console.log(`Connecting to MongoDB at: ${MONGO_URI}`);
  await mongoose.connect(MONGO_URI);
  console.log('MongoDB connected successfully.');

  const CutoffModel = mongoose.model('Cutoff', CutoffSchema, 'cutoffs');
  const CutoffImportLogModel = mongoose.model('CutoffImportLog', CutoffImportLogSchema, 'cutoffimportlogs');
  const CollegeCollection = mongoose.connection.collection('colleges');

  const models = { CutoffModel, CutoffImportLogModel, CollegeCollection };

  const pdfConfigs = [
    {
      fileName: 'UGCET_2026_ARCH_ROUND3_HK_CUTOFF.pdf',
      textPath: '/Users/iranna/.gemini/antigravity/brain/123b2630-9165-4758-b42b-3501681d57da/scratch/arch_26_3rd_r_hk.txt',
      quota: 'Kalyana Karnataka',
      seatTypeText: 'Seat Type: 371(j) Kalyana karnataka Cut-Off Ranks',
      categories: HK_CATEGORIES,
    },
    {
      fileName: 'UGCET_2026_ARCH_ROUND3_CUTOFF.pdf',
      textPath: '/Users/iranna/.gemini/antigravity/brain/123b2630-9165-4758-b42b-3501681d57da/scratch/arch_26_3rd_r.txt',
      quota: 'Rest of Karnataka',
      seatTypeText: 'Seat Type: Rest Of karnataka Cut-Off Ranks',
      categories: ROK_CATEGORIES,
    },
  ];

  const results = [];
  for (const cfg of pdfConfigs) {
    const res = await importPdf(cfg, models);
    results.push(res);
  }

  // Deduplicate manifest.json
  const manifestPath = path.join(__dirname, '../data/kcet-sources/manifest.json');
  if (fs.existsSync(manifestPath)) {
    const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
    const unique = [];
    const seen = new Set();
    for (let i = manifest.length - 1; i >= 0; i--) {
      const key = manifest[i].fileName + '_' + (manifest[i].quota || '');
      if (!seen.has(key)) {
        seen.add(key);
        unique.unshift(manifest[i]);
      }
    }
    fs.writeFileSync(manifestPath, JSON.stringify(unique, null, 2), 'utf8');
  }

  console.log('\n======================================================');
  console.log('                 OVERALL IMPORT SUMMARY               ');
  console.log('======================================================');
  for (const res of results) {
    console.log(`\nPDF: ${res.fileName} (${res.quota})`);
    console.log(`  - Total Extracted: ${res.totalExtracted}`);
    console.log(`  - Uploaded: ${res.insertedCount + res.updatedCount} (Inserted: ${res.insertedCount}, Updated: ${res.updatedCount})`);
    console.log(`  - Colleges Mapped: ${res.mappedCollegesCount}`);
    console.log(`  - Colleges Skipped: ${res.skippedColleges.size}`);
    for (const [code, info] of res.skippedColleges.entries()) {
      console.log(`      * [${code}] ${info.name}: ${info.ranksCount} rank cells skipped. Reason: ${info.reason}`);
    }
  }
  console.log('======================================================\n');

  await mongoose.disconnect();
}

run().catch(err => {
  console.error('Fatal import error:', err);
  process.exit(1);
});
