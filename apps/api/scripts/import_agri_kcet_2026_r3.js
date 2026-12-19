/**
 * import_agri_kcet_2026_r3.js
 *
 * Production import script for KCET 2026 Agriculture Round 3:
 *   1. UGCET_2026_AGRI_ROUND3_HK_CUTOFF.pdf (media_1794234278058_0e59d9f0.pdf)
 *      - Stream: Agri(BSc)(Theory)
 *      - Round: 3 (THIRD ROUND PROVISIONAL ALLOTMENT)
 *      - Quota: Kalyana Karnataka (Seat Type: 371(j) Kalyana karnataka Cut-Off Ranks)
 *      - Generated on: 04-09-2026
 *      - Pages: 3
 *
 *   2. UGCET_2026_AGRI_ROUND3_CUTOFF.pdf (media_1794234278058_c4c37821.pdf)
 *      - Stream: Agri(BSc)(Theory)
 *      - Round: 3 (THIRD ROUND PROVISIONAL ALLOTMENT)
 *      - Quota: Rest of Karnataka (Seat Type: Rest Of karnataka Cut-Off Ranks)
 *      - Generated on: 04-09-2026
 *      - Pages: 3
 *
 * Direct database upload into CareerCompass AI database (MongoDB: career-compass-dev).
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
const STREAM                = 'Agri(BSc)(Theory)';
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

// Official KEA Agriculture Code -> Database College ID Mapping (29 colleges)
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

// ── Text Parsing Function ─────────────────────────────────────────────────────
function parseAgriPdfText(filePath, categories) {
  const text = fs.readFileSync(filePath, 'utf8');
  const pages = text.split('\x0c').slice(0, 3);
  const rows = [];
  const numCats = categories.length;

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
          currColCode = m[1].toUpperCase();
          currColName = m[2].trim();
        }
        i++;
        continue;
      }

      if (currColCode && (line.startsWith('B.Sc.') || line.startsWith('B.Tech'))) {
        const fullLine = lines[i];
        const tokens = fullLine.trim().split(/\s+/);
        const courseWords = [];
        for (const t of tokens) {
          if (t === '--' || /^\d+(\.\d+)?$/.test(t)) break;
          courseWords.push(t);
        }

        const prefix = courseWords.join(' ');
        const values = tokens.slice(courseWords.length);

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

        const fullCourse = (prefix + ' ' + contParts.join(' ')).trim().replace(/\s+/g, ' ');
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
          courseName: fullCourse,
          ranks: ranks,
        });
      } else {
        i++;
      }
    }
  }

  return rows;
}

// ── Import One PDF Runner ─────────────────────────────────────────────────────
async function importPdf(config, models) {
  const { CutoffModel, CutoffImportLogModel, CollegeCollection } = models;
  const { fileName, textPath, quota, seatTypeText, categories, isHk } = config;

  console.log(`\n======================================================`);
  console.log(`Processing: ${fileName} (${quota})`);
  console.log(`======================================================`);

  const extractedRows = parseAgriPdfText(textPath, categories);
  console.log(`Extracted ${extractedRows.length} course rows.`);

  // Load all mapped colleges
  const mappedCollegesMap = new Map();
  for (const [nCode, aCode] of Object.entries(KEA_TO_DB_COLLEGE_MAP)) {
    const col = await CollegeCollection.findOne({ collegeId: aCode });
    if (col) {
      mappedCollegesMap.set(nCode, col);
    }
  }

  const importId = `PDF_AGRI_2026R3_${isHk ? 'HK_' : ''}${Date.now()}`;
  let totalExtractedRankCells = 0;
  const bulkOps = [];
  const skippedCollegesMap = new Map();
  const mappedCollegesSet = new Set();

  for (const row of extractedRows) {
    const nCode = row.collegeCode;
    const page = row.page;
    const publishedCourse = row.courseName;
    const nonNullRanks = Object.entries(row.ranks).filter(([_, v]) => v !== null);
    totalExtractedRankCells += nonNullRanks.length;

    if (!KEA_TO_DB_COLLEGE_MAP[nCode] || !mappedCollegesMap.has(nCode)) {
      if (!skippedCollegesMap.has(nCode)) {
        let reason = 'College code not found in colleges collection (unmatched college)';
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
    mappedCollegesSet.add(targetCollegeId);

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

    let targetCourseId = null;
    let targetCourseName = null;

    if (matchedCourse) {
      targetCourseId = matchedCourse.courseId;
      targetCourseName = matchedCourse.name;
    } else {
      const nextIndex = existingCourses.length + 1;
      targetCourseId = `${targetCollegeId}-C${nextIndex}`;
      targetCourseName = courseDef.canonicalName;
    }

    for (const [cat, rankVal] of nonNullRanks) {
      bulkOps.push({
        updateOne: {
          filter: {
            collegeId: targetCollegeId,
            courseId: targetCourseId,
            examCode: EXAM_CODE,
            counsellingAuthority: COUNSELLING_AUTHORITY,
            quota: quota,
            category: cat,
            year: YEAR,
            round: ROUND,
          },
          update: {
            $set: {
              courseName: targetCourseName,
              closingRank: rankVal,
              branch: publishedCourse,
              source: 'official',
              verifiedBy: null,
              status: 'imported',
              lastUpdated: new Date(),
              metadata: {
                sourcePdf: fileName,
                sourcePage: page,
                sourceCollegeCode: nCode,
                stream: STREAM,
                seatTypeText: seatTypeText,
                generatedOn: '04-09-2026',
                importId: importId,
                importedBy: ADMIN_ID,
                importedAt: new Date().toISOString(),
              },
            },
            $setOnInsert: {
              createdAt: new Date(),
            },
          },
          upsert: true,
        },
      });
    }
  }

  console.log(`Prepared ${bulkOps.length} bulk upsert operations across ${mappedCollegesSet.size} colleges.`);
  console.log(`Skipped ${skippedCollegesMap.size} colleges with unmapped codes.`);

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
        pages: 3,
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
      fileName: 'UGCET_2026_AGRI_ROUND3_HK_CUTOFF.pdf',
      textPath: '/Users/iranna/.gemini/antigravity/brain/123b2630-9165-4758-b42b-3501681d57da/scratch/agri_26_3rd_r_hk.txt',
      quota: 'Kalyana Karnataka',
      seatTypeText: 'Seat Type: 371(j) Kalyana karnataka Cut-Off Ranks',
      categories: HK_CATEGORIES,
      isHk: true,
    },
    {
      fileName: 'UGCET_2026_AGRI_ROUND3_CUTOFF.pdf',
      textPath: '/Users/iranna/.gemini/antigravity/brain/123b2630-9165-4758-b42b-3501681d57da/scratch/agri_26_3rd_r.txt',
      quota: 'Rest of Karnataka',
      seatTypeText: 'Seat Type: Rest Of karnataka Cut-Off Ranks',
      categories: ROK_CATEGORIES,
      isHk: false,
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
