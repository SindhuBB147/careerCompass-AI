import * as fs from 'node:fs';
import * as path from 'node:path';
import { extractPdfFile } from '../../src/modules/cutoffs/pdf-import/pdf-text-extractor';
import { parseCutoffGrid, joinNameLines } from '../../src/modules/cutoffs/pdf-import/cutoff-grid-table.parser';
import { detectPdfMetadata } from '../../src/modules/cutoffs/pdf-import/cutoff-pdf-metadata';
import { BRANCH_VOCABULARY } from '../../src/modules/cutoffs/pdf-import/kcet-branch-aliases';
import { PdfPageText } from '../../src/modules/cutoffs/pdf-import/pdf-layout.types';

// Official KEA "UGCET-2026 SECOND ROUND PROVISIONAL ALLOTMENT CUT-OFF RANKS FOR
// Engineering" (Rest of Karnataka), kept locally like the other source PDFs.
const SOURCE = path.resolve(__dirname, '../../data/kcet-sources/UGCET_2026_ENGG_ROUND2_CUTOFF.pdf');
const describeWithPdf = fs.existsSync(SOURCE) ? describe : describe.skip;

const cell = (parsed: ReturnType<typeof parseCutoffGrid>, college: string, course: string, category: string) => {
  const row = parsed.rows.find(r => r.collegeCode === college && r.courseName === course);
  return { row, cell: row?.cells.find(c => c.category === category) };
};

describeWithPdf('KEA 2026 Round 2 engineering cutoff PDF', () => {
  jest.setTimeout(60_000);
  let pages: PdfPageText[];
  let parsed: ReturnType<typeof parseCutoffGrid>;

  beforeAll(async () => {
    const doc = await extractPdfFile(SOURCE, { allowOcr: false });
    expect(doc.extractionMethod).toBe('text-layer');
    expect(doc.scannedPages).toEqual([]);
    pages = doc.pages;
    parsed = parseCutoffGrid(pages, { vocabulary: BRANCH_VOCABULARY });
  });

  it('reads every page, table, row and cell without layout issues', () => {
    expect(parsed.pageCount).toBe(70);
    expect(parsed.tables).toHaveLength(242);
    expect(parsed.rows).toHaveLength(1673);
    const cells = parsed.rows.flatMap(r => r.cells);
    expect(cells).toHaveLength(1673 * 37);
    expect(cells.filter(c => c.raw !== '--')).toHaveLength(16025);
    expect(cells.every(c => c.raw === '--' || /^\d+(\.\d+)?$/.test(c.raw))).toBe(true);
    expect(parsed.rows.flatMap(r => r.issues)).toEqual([]);
    expect(parsed.warnings).toEqual([]);
    expect(parsed.footers.map(f => f.pageNumber)).toEqual(Array.from({ length: 70 }, (_, i) => i + 1));
  });

  it('reads all 37 category columns exactly as printed', () => {
    const layouts = new Set(parsed.tables.map(t => t.headers.join(',')));
    expect([...layouts]).toEqual([
      '1G,1K,1R,2AG,2AK,2AR,2BG,2BK,2BR,3AG,3AK,3AR,3BG,3BK,3BR,GM,GMK,GMP,GMR,NRI,OPN,OTH,S1G,S1K,S1R,S2G,S2K,S2R,S3G,S3K,S3R,S4G,S4K,S4R,STG,STK,STR',
    ]);
  });

  it('keeps ranks exactly as published, including tie-broken decimals', () => {
    // Page 1, E001 (UVCE): values checked against the printed page.
    expect(cell(parsed, 'E001', 'ARTIFICIAL INTELLIGENCE AND DATA SCIENCE', '1G').cell?.raw).toBe('7848.5');
    expect(cell(parsed, 'E001', 'ARTIFICIAL INTELLIGENCE AND DATA SCIENCE', 'STK').cell?.raw).toBe('25433');
    expect(cell(parsed, 'E001', 'COMPUTER SCIENCE AND ENGINEERING', 'GM').cell?.raw).toBe('4540');
    expect(cell(parsed, 'E001', 'MECHANICAL ENGINEERING', 'S1R').cell?.raw).toBe('183960');
    expect(cell(parsed, 'E002', 'COMPUTER SCIENCE AND ENGINEERING', '2BG').cell?.raw).toBe('33692.5');
    // Page 2, E005 (RVCE).
    expect(cell(parsed, 'E005', 'COMPUTER SCIENCE AND ENGINEERING', 'GM').cell?.raw).toBe('285');
    expect(cell(parsed, 'E005', 'COMPUTER SCIENCE AND ENGINEERING', 'STR').cell?.raw).toBe('3977.5');
  });

  it('joins a value that wrapped inside its cell and flags it', () => {
    // Page 70, E326 CSE, STG prints "258472.2" / "5" on two lines.
    const { row, cell: c } = cell(parsed, 'E326', 'COMPUTER SCIENCE AND ENGINEERING', 'STG');
    expect(row?.page).toBe(70);
    expect(c).toMatchObject({ raw: '258472.25', wrapped: true });
    expect(parsed.rows.flatMap(r => r.cells).filter(x => x.wrapped).map(x => x.raw).sort())
      .toEqual(['122378.75', '125461.25', '151480.75', '258472.25', '267464.25']);
  });

  it('rebuilds course names that KEA wrapped mid-word', () => {
    const names = new Set(parsed.rows.map(r => r.courseName));
    expect(names.has('ELECTRONICS AND COMMUNICATION ENGG')).toBe(true);
    expect(names.has('ELECTRONICS AND INSTRUMENTATION ENGINEERING')).toBe(true);
    expect(names.has('COMPUTER SCIENCE AND ENGINEERING(DATA SCIENCE)')).toBe(true);
    expect(names.has('ELECTRONICS ENGINEERING(VLSI DESIGN & TECHNOLOGY)')).toBe(true);
    expect(joinNameLines(['ELECTRONICS', 'AND', 'TELECOMMUNICA', 'TION', 'ENGINEERING'], BRANCH_VOCABULARY)).toBe('ELECTRONICS AND TELECOMMUNICATION ENGINEERING');
  });

  it('detects exam, year, round, quota and stream from the PDF text itself', () => {
    const meta = detectPdfMetadata(parsed.preamble, parsed.footers);
    expect(meta.examCode.value).toBe('KCET');
    expect(meta.year.value).toBe(2026);
    expect(meta.round.value).toBe(2);
    expect(meta.roundLabel).toBe('SECOND ROUND');
    expect(meta.quota.value).toBe('Rest of Karnataka');
    expect(meta.seatTypeText).toBe('Rest Of karnataka');
    expect(meta.stream.value).toBe('Engineering');
    expect(meta.counsellingAuthority.value).toBe('KEA');
    expect(meta.allotmentType).toBe('provisional');
    expect(meta.academicYear).toBe('2026-27');
    expect(meta.generatedOn).toBe('23-08-2026');
    expect(meta.blockers).toEqual([]);
    expect(meta.year.evidence).toEqual({ page: 1, text: 'UGCET-2026 SECOND ROUND PROVISIONAL ALLOTMENT CUT-OFF RANKS FOR Engineering' });
  });

  describe('tables that span pages', () => {
    // This file starts every college on a fresh page, so split a real table
    // across a page break the way other KEA lists do.
    const splitPageOne = (repeatHeader: boolean): PdfPageText[] => {
      const first = pages[0];
      const e004Heading = first.items.find(i => i.str.startsWith('College: E004'))!;
      // Break at a row start (a line carrying all 37 values), never inside a wrapped course name.
      const lineYs = [...new Set(first.items.filter(i => i.y > e004Heading.y + 20 && i.y < 1100).map(i => i.y))].sort((a, b) => a - b);
      const rowStarts = lineYs.filter(y => first.items.filter(i => i.y === y && i.x > 80).length >= 30);
      const breakAt = rowStarts[Math.floor(rowStarts.length / 2)] - 1;
      const footer = first.items.filter(i => i.y > 1100);
      const header = first.items.filter(i => Math.abs(i.y - (e004Heading.y + 18)) < 1.6);
      const moved = first.items.filter(i => i.y >= breakAt && i.y < 1100).map(i => ({ ...i, y: i.y - breakAt + 60 }));
      const top: PdfPageText = { ...first, items: first.items.filter(i => i.y < breakAt || i.y > 1100) };
      const bottom: PdfPageText = {
        ...first, pageNumber: 2,
        items: [...(repeatHeader ? header.map(h => ({ ...h, y: 40 })) : []), ...moved, ...footer],
      };
      return [top, bottom];
    };

    it.each([false, true])('continues the college when the next page has %s repeated header', (repeatHeader) => {
      const original = parsed.rows.filter(r => r.collegeCode === 'E004');
      const split = parseCutoffGrid(splitPageOne(repeatHeader), { vocabulary: BRANCH_VOCABULARY });
      const rows = split.rows.filter(r => r.collegeCode === 'E004');
      expect(rows.map(r => r.courseName)).toEqual(original.map(r => r.courseName));
      expect(rows.map(r => r.cells.map(c => c.raw))).toEqual(original.map(r => r.cells.map(c => c.raw)));
      expect(new Set(rows.map(r => r.page))).toEqual(new Set([1, 2]));
      expect(rows.filter(r => r.page === 2).every(r => r.tableContinued)).toBe(true);
      expect(split.tables.find(t => t.collegeCode === 'E004')).toMatchObject({ spansPages: true, page: 1, pageEnd: 2 });
      expect(split.rows.flatMap(r => r.issues)).toEqual([]);
    });
  });
});
