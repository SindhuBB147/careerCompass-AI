import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';

const apiRoot = path.resolve(__dirname, '../../..');
// Same default location scripts/prepare_neet_dataset.js reads from (four
// levels above apps/api/scripts); override with NEET_WORKBOOK_PATH.
const workbookPath = process.env.NEET_WORKBOOK_PATH
  || path.resolve(apiRoot, '../../../Karnataka_NEET_MBBS_Real_Cutoffs_2024_2025_Partial.xlsx');

// The source workbook is supplied out-of-band and is not committed, so this
// extraction check can only run where that file is present.
const describeIfWorkbook = existsSync(workbookPath) ? describe : describe.skip;
if (!existsSync(workbookPath)) {
  // eslint-disable-next-line no-console
  console.warn(`[neet-workbook.spec] Skipped: source workbook not found at ${workbookPath} (set NEET_WORKBOOK_PATH to run it).`);
}

describeIfWorkbook('supplied NEET workbook extraction', () => {
  it('parses the real workbook, records provenance, and reports duplicates/conflicts without inventing fields', () => {
    execFileSync(process.execPath, [path.join(apiRoot, 'scripts/prepare_neet_dataset.js'), workbookPath], { cwd: apiRoot });
    const dataDir = path.join(apiRoot, 'data/neet');
    const validation = JSON.parse(readFileSync(path.join(dataDir, 'neet_cutoffs_validation.json'), 'utf8'));
    const rows = JSON.parse(readFileSync(path.join(dataDir, 'neet_cutoffs_clean.json'), 'utf8'));
    expect(validation).toMatchObject({ extractedRows: 92, cleanRows: 92, importableRows: 92, duplicateRows: [], conflictRows: [] });
    expect(rows.every((row: any) => row.year === 2024 && row.counsellingAuthority === 'KEA' && row.category === 'GM' && row.courseName === 'MBBS')).toBe(true);
    expect(rows.every((row: any) => Number.isInteger(row.closingRank) && row.closingRank > 0 && row.openingRank === undefined && row.closingMarks === undefined)).toBe(true);
    expect(rows.every((row: any) => row.sourceSheet === 'Real_2024_GM_Cutoffs' && row.sourceRow > 1 && row.sourceUrl)).toBe(true);
  });
});
