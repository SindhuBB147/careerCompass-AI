/**
 * import_agri_kcet_2026_r2.js
 *
 * Production import script for:
 *   PDF: UGCET_2026_AGRI_ROUND2_CUTOFF.pdf (from uploaded media_1794227842446_ad1a5abb.pdf)
 *   Exam: KCET (KEA UGCET-2026)
 *   Stream: Agri(BSc)(Theory)
 *   Round: 2 (SECOND ROUND PROVISIONAL ALLOTMENT)
 *   Quota: Rest of Karnataka
 *   Seat Type text: "Rest Of karnataka Cut-Off Ranks"
 *   Generated on: 23-08-2026
 *   Pages: 3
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
const SOURCE_PDF            = 'UGCET_2026_AGRI_ROUND2_CUTOFF.pdf';
const STREAM                = 'Agri(BSc)(Theory)';
const ADMIN_ID              = 'admin';

// ── Category columns in PDF order ──────────────────────────────────────────
const CATEGORIES = [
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

// ── Official KEA Agriculture Code -> Database College ID Mapping ────────────
const KEA_TO_DB_COLLEGE_MAP = {
  'N001': 'A001', // College of Agriculture, GKVK
  'N002': 'A002', // College of Agriculture, V.C. Farm, Mandya
  'N003': 'A003', // College of Agriculture, Hassan
  'N004': 'A004', // College of Sericulture, Chintamani
  'N005': 'A005', // College of Agriculture, Shivamogga
  'N006': 'A006', // College of Horticulture, Bagalkot
  'N007': 'A007', // College of Horticulture, Bidar
  'N008': 'A008', // Kittur Rani Channamma College of Horticulture, Arabhavi
  'N009': 'A009', // College of Horticulture, Kolar
  'N010': 'A010', // College of Horticulture, Mysuru
  'N011': 'A011', // College of Horticulture, Sirsi
  'N012': 'A012', // College of Horticulture, Munirabad
  'N013': 'A013', // College of Horticulture, Mudigere
  'N014': 'A014', // College of Horticulture, Hiriyur
  'N015': 'A015', // College of Forestry, Ponnampet
  'N016': 'A016', // College of Agriculture, Dharwad
  'N018': 'A018', // College of Agriculture, Hanumanamatti
  'N019': 'A019', // College of Forestry, Sirsi
  'N020': 'A020', // College of Community Science, Dharwad
  'N022': 'A021', // College of Agriculture, Raichur
  'N023': 'A022', // College of Agriculture, Bheemarayanagudi
  'N024': 'A023', // College of Agriculture, Kalaburagi
  'N026': 'A024', // College of Horticulture, Bengaluru (GKVK Campus)
  'N029': 'A026', // College of Agricultural Sciences, Iruvakki
  'N030': 'A027', // College of Agriculture, Gangavathi
  'N031': 'A028', // College of Agriculture, Hagari (Hagaribommanahalli)
  'N033': 'A029', // College of Horticulture, Almel
  'N034': 'A030', // Sri S. Kariappa College of Agriculture
  'N035': 'A031', // Adichunchanagiri College of Agricultural Sciences
};

// Course specifications for courses offered at agriculture colleges
const COURSE_DEFINITIONS = {
  'B.Sc.(Hons) Agriculture': {
    canonicalName: 'B.Sc. (Hons.) Agriculture',
    degreeType: 'B.Sc Agriculture',
    discipline: 'Agriculture',
    durationYears: 4,
  },
  'B.Sc.(Hons) Food Nutrition and Dietetics': {
    canonicalName: 'B.Sc. (Hons.) Food Nutrition and Dietetics',
    degreeType: 'B.Sc',
    discipline: 'Food & Nutrition',
    durationYears: 4,
  },
  'B.Sc.(Hons) Forestry': {
    canonicalName: 'B.Sc. (Hons.) Forestry',
    degreeType: 'B.Sc Forestry',
    discipline: 'Forestry',
    durationYears: 4,
  },
  'B.Sc.(Hons) Natural Farming': {
    canonicalName: 'B.Sc. (Hons.) Natural Farming',
    degreeType: 'B.Sc',
    discipline: 'Agriculture',
    durationYears: 4,
  },
  'B.Tech (Biotechnology)': {
    canonicalName: 'B.Tech (Biotechnology)',
    degreeType: 'B.Tech',
    discipline: 'Biotechnology',
    durationYears: 4,
  },
  'B.Sc.(Hons) Sericulture': {
    canonicalName: 'B.Sc. (Hons.) Sericulture',
    degreeType: 'B.Sc Sericulture',
    discipline: 'Sericulture',
    durationYears: 4,
  },
  'B.Sc.(Hons) Horticulture': {
    canonicalName: 'B.Sc. (Hons.) Horticulture',
    degreeType: 'B.Sc Horticulture',
    discipline: 'Horticulture',
    durationYears: 4,
  },
  'B.Sc.(Hons) Community Science': {
    canonicalName: 'B.Sc. (Hons.) Community Science',
    degreeType: 'B.Sc Community Science',
    discipline: 'Community Science',
    durationYears: 4,
  },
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

const CutoffMappingAliasSchema = new mongoose.Schema({
  examCode:          { type: String, required: true },
  kind:              { type: String, enum: ['college', 'branch'], required: true },
  sourceCollegeCode: { type: String, required: true },
  sourceNameKey:     { type: String, default: null },
  sourceName:        { type: String, default: null },
  collegeId:         { type: String, required: true },
  courseId:          { type: String, default: null },
  courseName:        { type: String, default: null },
  verifiedBy:        { type: String, required: true },
  importId:          { type: String, default: null },
  note:              { type: String, default: '' },
  active:            { type: Boolean, default: true },
}, { timestamps: true });

CutoffMappingAliasSchema.index(
  { examCode: 1, kind: 1, sourceCollegeCode: 1, sourceNameKey: 1 },
  { unique: true, partialFilterExpression: { active: true } }
);

// ── Text Parsing Function ─────────────────────────────────────────────────────
function parseAgriPdfText(filePath) {
  const text = fs.readFileSync(filePath, 'utf8');
  const pages = text.split('\x0c').slice(0, 3);
  const rows = [];

  for (let pIdx = 0; pIdx < pages.length; pIdx++) {
    const pageNum = pIdx + 1;
    const lines = pages[pIdx].split(/\r?\n/);
    let currColCode = null;
    let currColName = null;
    let i = 0;

    while (i < lines.length) {
      const line = lines[i].trim();
      if (line.startsWith('College:')) {
        const m = line.match(/^College:\s*([A-Za-z0-9]+)\s*(.*)$/);
        if (m) {
          currColCode = m[1];
          currColName = m[2].trim();
        }
        i++;
        continue;
      }

      if (currColCode && (line.startsWith('B.Sc.') || line.startsWith('B.Tech'))) {
        const fullLine = lines[i];
        const tokens = fullLine.trim().split(/\s+/);
        let courseTokenCount = 1;
        if (line.startsWith('B.Sc.(Hons) Food') || line.startsWith('B.Sc.(Hons) Natural')) {
          courseTokenCount = 2;
        }

        const prefix = tokens.slice(0, courseTokenCount).join(' ');
        const values = tokens.slice(courseTokenCount);

        i++;
        const contParts = [];
        while (i < lines.length) {
          const nextL = lines[i].trim();
          if (!nextL) {
            i++;
            break;
          }
          if (
            nextL.startsWith('B.Sc.') ||
            nextL.startsWith('B.Tech') ||
            nextL.startsWith('College:') ||
            nextL.includes('SC sub category') ||
            nextL.includes('Page ') ||
            nextL.includes('UGCET-2026') ||
            nextL.includes('Generated on')
          ) {
            break;
          }
          contParts.push(nextL);
          i++;
        }

        let fullCourse = (prefix + ' ' + contParts.join(' ')).trim().replace(/\s+/g, ' ');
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
          page: pageNum,
          collegeCode: currColCode,
          collegeHeading: currColName,
          courseName: fullCourse,
          ranks: ranks,
        });
        continue;
      }

      i++;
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
  const CutoffMappingAliasModel = mongoose.model('CutoffMappingAlias', CutoffMappingAliasSchema, 'cutoffmappingaliases');
  const CollegeCollection = mongoose.connection.collection('colleges');

  const textPath = '/Users/iranna/.gemini/antigravity/brain/123b2630-9165-4758-b42b-3501681d57da/scratch/agri_26_2nd_r.txt';
  console.log(`Parsing extracted text from: ${textPath}`);
  const extractedRows = parseAgriPdfText(textPath);
  console.log(`Extracted ${extractedRows.length} course rows across pages.`);

  // Load all mapped colleges from DB
  const mappedCollegesMap = new Map();
  for (const [nCode, aCode] of Object.entries(KEA_TO_DB_COLLEGE_MAP)) {
    const col = await CollegeCollection.findOne({ collegeId: aCode });
    if (col) {
      mappedCollegesMap.set(nCode, col);
    }
  }
  console.log(`Found ${mappedCollegesMap.size} mapped colleges in the database.`);

  const importId = `PDF_AGRI_2026R2_${Date.now()}`;
  let totalExtractedRankCells = 0;
  const bulkOps = [];
  const skippedCollegesMap = new Map();
  const aliasDocs = [];

  for (const row of extractedRows) {
    const nCode = row.collegeCode;
    const page = row.page;
    const publishedCourse = row.courseName;

    // Check if college is mapped to an existing DB college
    if (!KEA_TO_DB_COLLEGE_MAP[nCode] || !mappedCollegesMap.has(nCode)) {
      const nonNullRanks = Object.values(row.ranks).filter(v => v !== null);
      totalExtractedRankCells += nonNullRanks.length;

      if (!skippedCollegesMap.has(nCode)) {
        let reason = 'College not found in colleges collection (unmatched college)';
        if (!row.collegeHeading) {
          reason = 'Blank college name in official PDF header; code not found in colleges collection';
        }
        skippedCollegesMap.set(nCode, {
          collegeCode: nCode,
          name: row.collegeHeading || '(Blank in PDF)',
          page: page,
          ranksCount: nonNullRanks.length,
          courses: [publishedCourse],
          reason: reason,
        });
      } else {
        const entry = skippedCollegesMap.get(nCode);
        entry.ranksCount += nonNullRanks.length;
        if (!entry.courses.includes(publishedCourse)) {
          entry.courses.push(publishedCourse);
        }
      }
      continue;
    }

    const dbCol = mappedCollegesMap.get(nCode);
    const targetCollegeId = dbCol.collegeId;

    // Match or create course on target college
    let targetCourseId = null;
    let targetCourseName = null;

    // Search existing courses on college
    const existingCourses = dbCol.courses || [];
    const courseDef = COURSE_DEFINITIONS[publishedCourse] || {
      canonicalName: publishedCourse,
      degreeType: publishedCourse.includes('B.Tech') ? 'B.Tech' : 'B.Sc Agriculture',
      discipline: 'Agriculture',
      durationYears: 4,
    };

    // Find course by canonical name or exact name
    const matchedCourse = existingCourses.find(c =>
      c.name.toLowerCase().replace(/[^a-z0-9]/g, '') === courseDef.canonicalName.toLowerCase().replace(/[^a-z0-9]/g, '') ||
      c.name.toLowerCase().replace(/[^a-z0-9]/g, '') === publishedCourse.toLowerCase().replace(/[^a-z0-9]/g, '')
    );

    if (matchedCourse) {
      targetCourseId = matchedCourse.courseId;
      targetCourseName = matchedCourse.name;
    } else {
      // Assign sequential courseId
      const nextIndex = existingCourses.length + 1;
      targetCourseId = `${targetCollegeId}-C${nextIndex}`;
      targetCourseName = courseDef.canonicalName;

      const newCourseDoc = {
        courseId: targetCourseId,
        name: targetCourseName,
        degreeType: courseDef.degreeType,
        durationYears: courseDef.durationYears,
        intake: 0,
        sanctionedIntake: null,
        examsAccepted: ['KCET'],
        discipline: courseDef.discipline,
        feePerYear: null,
        academicYear: '2026-27',
      };

      existingCourses.push(newCourseDoc);
      await CollegeCollection.updateOne(
        { _id: dbCol._id },
        { $push: { courses: newCourseDoc } }
      );
      console.log(`Added course ${targetCourseId} (${targetCourseName}) to college ${targetCollegeId} (${dbCol.name})`);
    }

    // Ensure alternateAdmissionCodes has the KEA official code
    const existingAltCodes = dbCol.alternateAdmissionCodes || [];
    if (!existingAltCodes.some(a => a.code === nCode)) {
      await CollegeCollection.updateOne(
        { _id: dbCol._id },
        { $addToSet: { alternateAdmissionCodes: { code: nCode, examBody: 'KCET', note: 'KEA UGCET official code' } } }
      );
    }

    // Queue alias document
    aliasDocs.push({
      examCode: EXAM_CODE,
      kind: 'college',
      sourceCollegeCode: nCode,
      sourceNameKey: null,
      sourceName: row.collegeHeading,
      collegeId: targetCollegeId,
      courseId: null,
      courseName: null,
      verifiedBy: ADMIN_ID,
      importId: importId,
      note: 'KEA UGCET official code mapping to CareerCompass collegeId',
      active: true,
    });

    // Build cutoff documents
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
        branch: publishedCourse,
        closingRank: rank,
        source: 'official',
        verifiedBy: null,
        status: 'imported',
        metadata: {
          sourcePdf: SOURCE_PDF,
          sourcePage: page,
          sourceCollegeCode: nCode,
          stream: STREAM,
          seatTypeText: 'Rest Of karnataka Cut-Off Ranks',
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

  // Insert or update aliases
  for (const alias of aliasDocs) {
    await CutoffMappingAliasModel.updateOne(
      { examCode: alias.examCode, kind: alias.kind, sourceCollegeCode: alias.sourceCollegeCode },
      { $set: alias },
      { upsert: true }
    );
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
        pages: 3,
        collegesInPdf: extractedRows.map(r => r.collegeCode).filter((v, i, a) => a.indexOf(v) === i).length,
        collegesMatched: mappedCollegesMap.size,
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
  console.log(`Colleges Successfully Mapped: ${mappedCollegesMap.size}`);
  console.log(`Colleges Skipped: ${skippedCollegesMap.size}`);
  console.log('Skipped Colleges Breakdown:');
  for (const [code, info] of skippedCollegesMap.entries()) {
    console.log(`  - [${code}] ${info.name} (Page ${info.page}): ${info.ranksCount} rank cells skipped. Reason: ${info.reason}`);
  }
  console.log('======================================================\n');

  await mongoose.disconnect();
}

run().catch(err => {
  console.error('Fatal import error:', err);
  process.exit(1);
});
