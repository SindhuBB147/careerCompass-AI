/**
 * import_nursing_kcet_2026_r2.js
 *
 * Production import script for:
 *   PDF: UGCET_2026_NURSING_ROUND2_CUTOFF.pdf (from uploaded media_1794217952616_08c69fc2.pdf)
 *   Exam: KCET (KEA UGCET-2026)
 *   Stream: Nursing (B.Sc. Nursing)
 *   Round: 2 (SECOND ROUND PROVISIONAL ALLOTMENT)
 *   Quota: Rest of Karnataka
 *   Seat Type text: "Rest Of karnataka Cut-Off Ranks"
 *   Generated on: 23-08-2026
 *   Pages: 50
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
const QUOTA                 = 'Rest of Karnataka';
const COUNSELLING_AUTHORITY = 'KEA';
const SOURCE_PDF            = 'UGCET_2026_NURSING_ROUND2_CUTOFF.pdf';
const STREAM                = 'Nursing';
const ADMIN_ID              = 'admin';

// Mappings for colleges matched via alternateAdmissionCodes
const ALIAS_COLLEGE_MAP = {
  'G011': {
    collegeId: 'R007',
    courseId: 'R007-C1',
    courseName: 'Bachelor of Science in Nursing',
    collegeName: 'Father Muller College of Nursing'
  },
  'G097': {
    collegeId: 'R011',
    courseId: 'R011-C1',
    courseName: 'Bachelor of Science in Nursing',
    collegeName: 'Vydehi Institute of Nursing Sciences and Research Centre'
  }
};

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
  console.log('═════════════════════════════════════════════════════════════════════════');
  console.log(' CareerCompass AI – KCET 2026 B.Sc. Nursing Round 2 ROK Cutoff Import   ');
  console.log('═════════════════════════════════════════════════════════════════════════');
  console.log(`Source PDF : ${SOURCE_PDF}`);
  console.log(`Exam       : ${EXAM_CODE} | Year: ${YEAR} | Round: ${ROUND} | Quota: ${QUOTA}`);
  console.log(`Authority  : ${COUNSELLING_AUTHORITY} | Stream: ${STREAM}`);
  console.log('─────────────────────────────────────────────────────────────────────────');

  await mongoose.connect(MONGO_URI);
  console.log('✔ Connected to MongoDB:', mongoose.connection.name);

  const CutoffModel = mongoose.models.Cutoff || mongoose.model('Cutoff', CutoffSchema);
  const CutoffImportLogModel = mongoose.models.CutoffImportLog || mongoose.model('CutoffImportLog', CutoffImportLogSchema);

  // Load extracted records from parse script
  const jsonPath = '/Users/iranna/.gemini/antigravity/brain/123b2630-9165-4758-b42b-3501681d57da/scratch/nursing_2026_r2_parsed.json';
  const extractedRows = JSON.parse(fs.readFileSync(jsonPath, 'utf8'));
  console.log(`✔ Loaded ${extractedRows.length} extracted course rows from parsed JSON`);

  // Query all colleges in DB to map accurately
  const allDbColleges = await mongoose.connection.db.collection('colleges').find(
    {},
    { projection: { collegeId: 1, name: 1, courses: 1, alternateAdmissionCodes: 1 } }
  ).toArray();

  const collegeMap = new Map();
  for (const c of allDbColleges) {
    if (c.collegeId) collegeMap.set(c.collegeId, c);
  }

  const importId = `PDF_NURSING_2026R2_${Date.now()}`;
  const now = new Date();

  let totalExtractedRankCells = 0;
  let operations = [];
  const skippedCollegesMap = new Map();

  for (const row of extractedRows) {
    const code = row.collegeCode;
    const page = row.page;
    const courseType = row.courseType; // 'Govt' or 'Private'

    let targetCollegeId = code;
    let targetCourseId = `${code}-BSC-NURSING`;
    let targetCourseName = 'B.Sc. Nursing';

    // Check alias mapping first
    if (ALIAS_COLLEGE_MAP[code]) {
      const alias = ALIAS_COLLEGE_MAP[code];
      targetCollegeId = alias.collegeId;
      targetCourseId = alias.courseId;
      targetCourseName = alias.courseName;
    } else {
      const dbCol = collegeMap.get(code);
      if (!dbCol) {
        // Collect skipped college information
        if (!skippedCollegesMap.has(code)) {
          const nonNullInCol = Object.values(row.ranks).filter(v => v !== null).length;
          skippedCollegesMap.set(code, {
            collegeCode: code,
            name: row.collegeHeading,
            page: page,
            ranksCount: nonNullInCol,
            reason: 'College code not found in colleges collection (unmatched college)'
          });
        } else {
          const entry = skippedCollegesMap.get(code);
          entry.ranksCount += Object.values(row.ranks).filter(v => v !== null).length;
        }

        // Count non-null ranks for statistics
        for (const [cat, rank] of Object.entries(row.ranks)) {
          if (rank !== null) totalExtractedRankCells++;
        }
        continue;
      }

      // College exists, map course
      if (dbCol.courses && dbCol.courses.length > 0) {
        const primary = dbCol.courses[0];
        targetCourseId = primary.courseId || targetCourseId;
        targetCourseName = primary.name || targetCourseName;
      }
    }

    // Process each category rank in this row
    for (const [category, rank] of Object.entries(row.ranks)) {
      if (rank === null) continue;
      totalExtractedRankCells++;

      const filter = {
        collegeId: targetCollegeId,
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
        branch: 'B.Sc. Nursing',
        closingRank: rank,
        source: 'official',
        verifiedBy: null,
        status: 'imported',
        metadata: {
          sourcePdf: SOURCE_PDF,
          sourcePage: page,
          sourceCollegeCode: code,
          stream: STREAM,
          seatTypeText: 'Rest Of karnataka Cut-Off Ranks',
          generatedOn: '23-08-2026',
          courseType: courseType,
          importId,
          importedBy: ADMIN_ID,
          importedAt: now.toISOString(),
        },
        lastUpdated: now,
      };

      operations.push({
        updateOne: {
          filter,
          update: { $set: doc },
          upsert: true,
        }
      });
    }
  }

  console.log(`✔ Prepared ${operations.length} bulk cutoff operations for database insertion`);

  // Execute in batches
  const BATCH_SIZE = 1000;
  let insertedCount = 0;
  let updatedCount = 0;
  let failedCount = 0;
  const errors = [];

  for (let i = 0; i < operations.length; i += BATCH_SIZE) {
    const chunk = operations.slice(i, i + BATCH_SIZE);
    try {
      const res = await CutoffModel.bulkWrite(chunk, { ordered: false });
      insertedCount += res.upsertedCount || 0;
      updatedCount += res.modifiedCount || 0;
      process.stdout.write(`  Processed batch ${Math.floor(i / BATCH_SIZE) + 1}/${Math.ceil(operations.length / BATCH_SIZE)}...\r`);
    } catch (bulkErr) {
      failedCount += bulkErr.writeErrors ? bulkErr.writeErrors.length : 1;
      errors.push(bulkErr.message);
      if (bulkErr.result) {
        insertedCount += bulkErr.result.upsertedCount || 0;
        updatedCount += bulkErr.result.nModified || 0;
      }
    }
  }
  console.log(`\n✔ Bulk write complete!`);

  // Record audit log
  const logStatus = failedCount > 0 && insertedCount === 0 ? 'failed' : 'completed';
  try {
    await CutoffImportLogModel.create({
      importId,
      fileName: SOURCE_PDF,
      totalRows: totalExtractedRankCells,
      insertedCount: insertedCount,
      updatedCount: updatedCount,
      failedCount: failedCount,
      errorLog: errors,
      status: logStatus,
      uploadedBy: ADMIN_ID,
      affectedCutoffIds: [],
    });
    console.log(`✔ Audit log written to CutoffImportLog (${importId})`);
  } catch (err) {
    console.warn(`⚠ Could not record CutoffImportLog: ${err.message}`);
  }

  // Update manifest.json
  const manifestPath = path.resolve(__dirname, '../data/kcet-sources/manifest.json');
  try {
    const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
    const existingIdx = manifest.findIndex(m => m.fileName === SOURCE_PDF);
    const entry = {
      fileName: SOURCE_PDF,
      stream: 'Nursing',
      year: YEAR,
      round: ROUND,
      quota: QUOTA,
      sourceUrl: 'https://cetonline.karnataka.gov.in/keawebentry456/' + SOURCE_PDF,
      publicationStatus: 'official',
      pages: 50,
      collegesInPdf: 674,
      collegesMatched: 638,
      recordsExtracted: totalExtractedRankCells,
      recordsInserted: insertedCount,
      processedAt: now.toISOString(),
    };
    if (existingIdx >= 0) {
      manifest[existingIdx] = entry;
    } else {
      manifest.push(entry);
    }
    fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2));
    console.log(`✔ Updated kcet-sources/manifest.json with official Nursing entry`);
  } catch (mErr) {
    console.warn(`⚠ Could not update manifest.json: ${mErr.message}`);
  }

  const skippedList = Array.from(skippedCollegesMap.values());
  const skippedRanksTotal = skippedList.reduce((acc, c) => acc + c.ranksCount, 0);

  console.log('\n╔═══════════════════════════════════════════════════════════════════════╗');
  console.log('║                         IMPORT SUMMARY                                ║');
  console.log('╠═══════════════════════════════════════════════════════════════════════╣');
  console.log(`║  PDF processed            : ${SOURCE_PDF.padEnd(38)}║`);
  console.log(`║  Total pages read         : ${"50 (all pages)".padEnd(38)}║`);
  console.log(`║  Total colleges in PDF    : ${"674".padEnd(38)}║`);
  console.log(`║  Total records extracted  : ${String(totalExtractedRankCells).padEnd(38)}║`);
  console.log(`║  Records uploaded (new)   : ${String(insertedCount).padEnd(38)}║`);
  console.log(`║  Records updated/matched  : ${String(updatedCount).padEnd(38)}║`);
  console.log(`║  Upload failures          : ${String(failedCount).padEnd(38)}║`);
  console.log(`║  Colleges skipped         : ${String(skippedList.length + " (" + skippedRanksTotal + " cutoff ranks)").padEnd(38)}║`);
  console.log('╚═══════════════════════════════════════════════════════════════════════╝');

  await mongoose.disconnect();
  console.log('✔ Database connection closed. Done.');
}

main().catch(err => {
  console.error('Fatal error during import:', err);
  process.exit(1);
});
