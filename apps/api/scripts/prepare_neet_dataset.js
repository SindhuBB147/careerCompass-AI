const fs = require('node:fs');
const path = require('node:path');
const ExcelJS = require('exceljs');

const workbookPath = process.argv[2] || path.resolve(__dirname, '../../../../Karnataka_NEET_MBBS_Real_Cutoffs_2024_2025_Partial.xlsx');
const outputDir = path.resolve(__dirname, '../data/neet');
const quote = value => `"${String(value ?? '').replaceAll('"', '""')}"`;

async function main() {
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.readFile(workbookPath);
  const sheet = workbook.getWorksheet('Real_2024_GM_Cutoffs');
  if (!sheet) throw new Error('Missing worksheet Real_2024_GM_Cutoffs');
  const headers = sheet.getRow(1).values.slice(1).map(String);
  const rows = [];
  const rawRows = [];
  sheet.eachRow((row, rowNumber) => {
    if (rowNumber === 1) return;
    const raw = Object.fromEntries(headers.map((header, index) => [header, row.getCell(index + 1).value]));
    rawRows.push(raw);
    const sourceUrl = typeof raw.sourceURL === 'object' ? raw.sourceURL.hyperlink : raw.sourceURL;
    const roundLabel = String(raw.round ?? '').trim();
    const round = roundLabel === 'Round 1' ? 1 : roundLabel === 'Round 2 Final' ? 2 : null;
    const closingRank = Number(raw.closingRank);
    const errors = [];
    for (const field of ['collegeCode', 'collegeName', 'courseName', 'examCode', 'year', 'counsellingAuthority', 'round', 'quotaPool', 'category', 'closingRank', 'rankType', 'sourceURL']) {
      if (raw[field] === null || raw[field] === undefined || String(raw[field]).trim() === '') errors.push(`Missing required source field: ${field}`);
    }
    if (!round) errors.push(`Unsupported round: ${roundLabel}`);
    if (!Number.isInteger(closingRank) || closingRank < 1) errors.push('Closing rank is not a positive integer');
    if (String(raw.examCode).toUpperCase() !== 'NEET') errors.push('Unexpected exam code');
    if (String(raw.counsellingAuthority).toUpperCase() !== 'KEA') errors.push('Unexpected counselling authority');
    if (String(raw.category).toUpperCase() !== 'GM') errors.push('Unexpected category');
    if (String(raw.courseName).toUpperCase() !== 'MBBS') errors.push('Unexpected course');
    rows.push({
      sourceRow: rowNumber,
      collegeCode: String(raw.collegeCode ?? '').trim(),
      collegeName: String(raw.collegeName ?? '').trim().replace(/\s+/g, ' ').replace(/\s+,/g, ','),
      courseName: String(raw.courseName ?? '').trim().toUpperCase(),
      examCode: String(raw.examCode ?? '').trim().toUpperCase(),
      year: Number(raw.year),
      counsellingAuthority: String(raw.counsellingAuthority ?? '').trim(),
      sourceRoundLabel: roundLabel,
      round,
      quota: String(raw.quotaPool ?? '').trim(),
      category: String(raw.category ?? '').trim().toUpperCase(),
      closingRank,
      rankType: String(raw.rankType ?? '').trim(),
      sourceUrl,
      sourceAuthority: String(raw.sourceAuthority ?? '').trim(),
      verificationStatus: String(raw.verificationStatus ?? '').trim(),
      scopeNote: String(raw.scopeNote ?? '').trim(),
      sourceSheet: sheet.name,
      errors,
      reviewFlags: [],
    });
  });

  const duplicateRows = [];
  const conflictRows = [];
  const firstByKey = new Map();
  for (const record of rows) {
    const key = [record.collegeCode, record.courseName, record.examCode, record.year, record.round, record.counsellingAuthority, record.quota, record.category].join('|');
    const first = firstByKey.get(key);
    if (first && first.closingRank === record.closingRank) {
      duplicateRows.push({ key, sourceRows: [first.sourceRow, record.sourceRow], closingRank: record.closingRank });
      record.reviewFlags.push('exact_duplicate');
    } else if (first) {
      conflictRows.push({ key, sourceRows: [first.sourceRow, record.sourceRow], closingRanks: [first.closingRank, record.closingRank] });
      first.reviewFlags.push('conflicting_cutoff');
      record.reviewFlags.push('conflicting_cutoff');
    } else {
      firstByKey.set(key, record);
    }
  }
  const clean = rows.filter(record => record.errors.length === 0);
  const importRows = clean.filter(record => record.reviewFlags.length === 0).map(record => ({
    collegeId: record.collegeName,
    courseId: 'MBBS',
    courseName: record.courseName,
    examCode: record.examCode,
    year: record.year,
    round: record.round,
    category: record.category,
    counsellingAuthority: record.counsellingAuthority,
    quota: record.quota,
    closingRank: record.closingRank,
    sourceUrl: record.sourceUrl,
    sourceSheet: record.sourceSheet,
    sourceRow: record.sourceRow,
    sourceRoundLabel: record.sourceRoundLabel,
    sourceAuthority: record.sourceAuthority,
    sourceFile: path.basename(workbookPath),
    rankType: record.rankType,
    scopeNote: record.scopeNote,
  }));
  const rawCsv = [headers.map(quote).join(','), ...rawRows.map(record => headers.map(header => {
    const value = record[header] ?? '';
    return quote(typeof value === 'object' ? value.hyperlink || value.text || '' : value);
  }).join(','))].join('\n');
  fs.mkdirSync(outputDir, { recursive: true });
  fs.writeFileSync(path.join(outputDir, 'neet_cutoffs_raw_extracted.csv'), `${rawCsv}\n`);
  fs.writeFileSync(path.join(outputDir, 'neet_cutoffs_clean.json'), `${JSON.stringify(clean, null, 2)}\n`);
  fs.writeFileSync(path.join(outputDir, 'neet_cutoffs_admin_import.json'), `${JSON.stringify({ fileName: path.basename(workbookPath), overwriteExisting: false, rows: importRows }, null, 2)}\n`);
  fs.writeFileSync(path.join(outputDir, 'neet_cutoffs_validation.json'), `${JSON.stringify({ sourceFile: path.basename(workbookPath), sourceSheet: sheet.name, extractedRows: rows.length, cleanRows: clean.length, importableRows: importRows.length, rejectedRows: rows.filter(record => record.errors.length), duplicateRows, conflictRows, years: [...new Set(clean.map(record => record.year))], rounds: [...new Set(clean.map(record => record.sourceRoundLabel))], colleges: new Set(clean.map(record => record.collegeCode)).size }, null, 2)}\n`);
  console.log(`Extracted ${rows.length}; clean ${clean.length}; importable ${importRows.length}; exact duplicates ${duplicateRows.length}; conflicts ${conflictRows.length}; output ${outputDir}`);
}

main().catch(error => { console.error(error.message); process.exitCode = 1; });
