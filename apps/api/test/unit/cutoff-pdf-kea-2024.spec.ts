import { parseCutoffGrid } from '../../src/modules/cutoffs/pdf-import/cutoff-grid-table.parser';
import { detectPdfMetadata } from '../../src/modules/cutoffs/pdf-import/cutoff-pdf-metadata';
import { CutoffRowMapper, MapperCollege } from '../../src/modules/cutoffs/pdf-import/cutoff-row-mapper';
import { categoryOnlyInQuotas, resolveQuota } from '../../src/modules/cutoffs/pdf-import/cutoff-category-registry';
import { PdfPageText, PdfTextItem } from '../../src/modules/cutoffs/pdf-import/pdf-layout.types';

// eslint-disable-next-line @typescript-eslint/no-var-requires
const { rowStream } = require('../../src/modules/cutoffs/pdf-import/cutoff-pdf-import.service');

/**
 * KEA's 2024 UGCET cutoff PDFs: "1 E001 Name Town" headings, a header row of
 * category labels only, rows that start with KEA's course code, a monospaced
 * font (6pt per character) with values centred on 36pt columns, and adjacent
 * values the PDF draws as one string. Positions below are taken from
 * ENGG_CUTOFF_2024_GEN_R1english.pdf, page 1.
 */
const CATS = ['1G', '1K', '1R', '2AG', '2AK', '2AR', '2BG', '2BK', '2BR', '3AG', '3AK', '3AR', '3BG', '3BK', '3BR', 'GM', 'GMK', 'GMR', 'SCG', 'SCK', 'SCR', 'STG', 'STK', 'STR'];
const CENTER = (i: number) => 211 + 36 * i;
const it6 = (str: string, x: number, y: number): PdfTextItem => ({ str, x, y, w: str.length * 6, h: 10 });
/** A value centred on column `col`. */
const val = (str: string, col: number, y: number) => it6(str, CENTER(col) - (str.length * 6) / 2, y);
/** A run of cells drawn as one string, starting at column `col` (left edge of its first value). */
const run = (str: string, firstLen: number, col: number, y: number, w?: number): PdfTextItem => ({ str, x: CENTER(col) - (firstLen * 6) / 2, y, w: w ?? str.length * 6, h: 10 });
const header = (y: number) => CATS.map((c, i) => it6(c, CENTER(i) - (c.length * 6) / 2, y));

function page(n: number, items: PdfTextItem[]): PdfPageText {
  return { pageNumber: n, width: 1100, height: 800, items, source: 'text-layer' } as PdfPageText;
}

describe('KEA 2024 cutoff layout', () => {
  const page1 = page(1, [
    it6('ENGINEERING CUTOFF RANK OF CET-2024 - R1 ALLOTMENT ( GENERAL )', 410, 53),
    it6('30-AUG-24 04:44 PM', 900, 71),
    it6('1', 89, 89), it6('E001', 113, 89), it6('University of Visvesvaraya College of Engineering', 149, 89), it6('Bangalore ( PUBLIC UNIV. )', 455, 89),
    ...header(107),
    // "AI Artificial" / "Intelligence": 1G…GMR as single cells, SCG…STG drawn as one spaced run, STK "--", STR.
    it6('AI Artificial', 83, 121),
    ...['9684', '--', '--', '7993', '--', '8135', '10578', '--', '--', '4868', '--', '--', '5660', '--', '--', '4757', '6053', '6502'].map((v, i) => val(v, i, 121)),
    run('25239 35775 36559 23027', 5, 18, 121, 138), val('--', 22, 121), val('30896', 23, 121),
    it6('Intelligence', 77, 132),
    // "CE Civil": two six-digit ranks drawn without a space ("124574123121") at the end of a long run.
    it6('CE Civil', 83, 156),
    ...['69263', '--', '--', '73001', '84647', '81829', '74438', '--', '107808', '65915', '--', '70221', '67681', '--'].map((v, i) => val(v, i, 156)),
    run('69405 48502 54450 67191 93280 93824 101995 96958 124574123121', 5, 14, 156, 357),
  ]);
  const page2 = page(2, [
    // Repeated banner; must not be attached to the previous page's last row.
    it6('ENGINEERING CUTOFF RANK OF CET-2024 - R1 ALLOTMENT ( GENERAL )', 410, 53),
    it6('30-AUG-24 04:44 PM', 900, 71),
    it6('2', 89, 89), it6('E002', 113, 89), it6('S K S J T Institute of Engineering.', 149, 89), it6('Bangalore', 371, 89),
    ...header(107),
    it6('CS Computers', 83, 121), ...CATS.map((_, i) => val(i === 15 ? '17352' : '--', i, 121)),
  ]);

  it('reads serial headings, label-only header rows, printed course codes and joined value runs', () => {
    const parsed = parseCutoffGrid([page1, page2]);
    expect(parsed.warnings).toEqual([]);
    expect(parsed.tables.map(t => [t.collegeCode, t.collegeHeading])).toEqual([
      ['E001', 'University of Visvesvaraya College of Engineering Bangalore ( PUBLIC UNIV. )'],
      ['E002', 'S K S J T Institute of Engineering. Bangalore'],
    ]);
    const [ai, ce, cs] = parsed.rows;
    expect(ai).toMatchObject({ courseName: 'AI Artificial Intelligence', courseCode: 'AI', issues: [] });
    const v = (row: typeof ai, cat: string) => row.cells.find(c => c.category === cat)?.raw;
    expect(['SCG', 'SCK', 'SCR', 'STG', 'STK', 'STR'].map(c => v(ai, c))).toEqual(['25239', '35775', '36559', '23027', '--', '30896']);
    expect(ce).toMatchObject({ courseCode: 'CE', issues: [] });
    expect(['3BR', 'GM', 'GMK', 'GMR', 'SCG', 'SCK', 'SCR', 'STG', 'STK', 'STR'].map(c => v(ce, c)))
      .toEqual(['69405', '48502', '54450', '67191', '93280', '93824', '101995', '96958', '124574', '123121']);
    expect(cs).toMatchObject({ collegeCode: 'E002', courseCode: 'CS', issues: [] });
    expect(ce.cells.every(c => /^(--|\d+)$/.test(c.raw))).toBe(true);
    expect(parsed.preamble.map(p => p.text)).toEqual(['ENGINEERING CUTOFF RANK OF CET-2024 - R1 ALLOTMENT ( GENERAL )', '30-AUG-24 04:44 PM']);
  });

  it('places a joined run by position and flags it when its values cannot fill consecutive columns', () => {
    // A seven-digit token is not a whole number of six-digit ranks: the row must not be silently accepted.
    const bad = page(1, [
      it6('1', 89, 89), it6('E001', 113, 89), it6('College', 149, 89), ...header(107),
      it6('CE Civil', 83, 121), ...CATS.slice(0, 22).map((_, i) => val('--', i, 121)), run('1234567', 7, 22, 121, 72),
    ]);
    const row = parseCutoffGrid([bad]).rows[0];
    expect(row.issues.some(i => ['cell_offset', 'cell_collision', 'off_grid_value'].includes(i.code))).toBe(true);
  });

  it('reads exam, year, round, stream and seat type from 2024 titles', () => {
    const meta = (title: string) => detectPdfMetadata([{ page: 1, text: title }, { page: 1, text: '30-AUG-24 05:28 PM' }], []);
    const eng = meta('ENGINEERING CUTOFF RANK OF CET-2024 - R1 ALLOTMENT ( GENERAL )');
    expect([eng.examCode.value, eng.year.value, eng.round.value, eng.stream.value, eng.quota.value, eng.generatedOn, eng.blockers]).toEqual(['KCET', 2024, 1, 'Engineering', 'Rest of Karnataka', '30-AUG-24', []]);
    expect(eng.counsellingAuthority.value).toBeNull();
    // The medical / ISMH lists of this template are NEET seats in KEA's counselling, though the authority is not printed.
    const med = meta('MEDICAL / DENTAL CUTOFF RANK OF CET-2024          ( GENERAL ) - ROUND 2 ALLOTMENT');
    expect([med.examCode.value, med.stream.value, med.round.value, med.quota.value, med.counsellingAuthority.value, med.blockers]).toEqual(['NEET', 'Medical', 2, 'Rest of Karnataka', 'KEA', []]);
    expect(med.warnings.join(' ')).toContain('KEA is taken from its cutoff-list format');
    expect(meta('ISMH CUTOFF RANK OF CET-2024      ( HYD KAR ) - ROUND 2 ALLOTMENT').counsellingAuthority.value).toBe('KEA');
    // 2023 titles name no seat type: each row's course name carries it, so the list is not blocked.
    const m23 = meta('MEDICAL / DENTAL CUTOFF RANK OF UGNEET-2023 - FIRST ROUND ALLOTMENT');
    expect([m23.examCode.value, m23.year.value, m23.round.value, m23.stream.value, m23.quota.value, m23.seatTypeText, m23.counsellingAuthority.value, m23.blockers])
      .toEqual(['NEET', 2023, 1, 'Medical', null, 'per row (course name)', 'KEA', []]);
    // A KCET list with no seat type is still blocked.
    expect(meta('ENGINEERING CUTOFF RANK OF CET-2024 - R1 ALLOTMENT').blockers).toContain('The seat type / quota could not be read from the PDF.');
    const hk = meta('BSc NURSING CUTOFF RANK OF CET-2024 - ROUND 1 ( HYD KAR )');
    expect([hk.stream.value, hk.quota.value]).toEqual(['Nursing', 'Kalyana Karnataka']);
    const prct = meta('AGRICULTURE & FARM SCIENCE CUTOFF (Practical - GENERAL ) RANK OF UGCET-2024 - ROUND 1');
    expect([prct.stream.value, prct.quota.value, prct.quotaQualifier]).toEqual(['Agriculture', 'Rest of Karnataka', 'Agriculturist (Practical)']);
    expect(meta('PHARMA CUTOFF RANK OF CET-2024 - ROUND 1 ( HYD KAR )').stream.value).toBe('Pharmacy');
    const priv = meta('NURSING CUTOFF RANK OF CET-2024 ( Private(P), NRI(N), Others(O) ) - ROUND 1 ALLOTMENT');
    expect([priv.stream.value, priv.quota.value, priv.quotaByCategory, priv.blockers]).toEqual(['Nursing', 'Rest of Karnataka', true, []]);
    // The third allotment is an "extended round": its label is kept, the round number must be entered.
    const ext = meta('PHARMA CUTOFF RANK OF CET-2024 - 2 EXT ROUND ( GENERAL )');
    expect([ext.round.value, ext.roundLabel]).toEqual([null, '2 EXT ROUND']);
    expect(ext.blockers.some(b => /round/i.test(b))).toBe(true);
    expect(meta('ENGINEERING CUTOFF RANK OF CET-2024 - EXT RND ALLOTMENT ( HYD KAR )').roundLabel).toBe('EXT RND ALLOTMENT');
    // 2025-style lists are unaffected.
    const later = detectPdfMetadata([{ page: 1, text: 'UGCET-2025 THIRD ROUND CUT-OFF RANKS FOR Engineering' }, { page: 1, text: 'Seat Type: Rest Of karnataka Cut-Off Ranks' }], []);
    expect([later.round.value, later.quota.value, later.quotaByCategory]).toEqual([3, 'Rest of Karnataka', false]);
  });

  it('maps seat-type words and quota-only columns', () => {
    expect(resolveQuota('KCET', 'GENERAL')).toBe('Rest of Karnataka');
    expect(resolveQuota('KCET', 'HYD KAR')).toBe('Kalyana Karnataka');
    expect(resolveQuota('COMEDK', 'GENERAL')).toBe('General');
    expect(categoryOnlyInQuotas('KCET', 'GMPH')).toEqual(['Kalyana Karnataka']);
    expect(categoryOnlyInQuotas('KCET', 'OPN')).toBeNull();
  });

  describe('mapping rows that print a KEA course code', () => {
    const be = (courseId: string, name: string, degreeType = 'B.E.') => ({ courseId, name, degreeType });
    const colleges: MapperCollege[] = [
      { id: 'uvce', collegeId: 'E001', name: 'University Visvesvaraya College of Engineering',
        courses: [be('E001-CS', 'Computer Science and Engineering'), be('E001-AI', 'Artificial Intelligence and Machine Learning'), be('E001-UP', 'Planning', 'B.Plan'), { courseId: 'E001-BARCH', name: 'Bachelor of Architecture', degreeType: 'B.Arch' }] },
      { id: 'reva', collegeId: 'E232', name: 'REVA University', courses: [be('E232-UE10CC', 'B Tech in Computer Science and Information Technology', 'B.Tech')] },
    ];
    const m = new CutoffRowMapper({ examCode: 'KCET', year: 2024, stream: 'Engineering', colleges, aliases: [], maxPlausibleRank: 400000 });
    const cell = (code: string, name: string, collegeCode = 'E001', heading = 'University of Visvesvaraya College of Engineering Bangalore') =>
      m.map({ collegeCode, collegeHeading: heading, courseName: `${code} ${name}`, courseCode: code, category: 'GM', rawValue: '3649', wrapped: false, rowIssues: [], quota: 'Rest of Karnataka' });

    it('uses the printed code, not the abbreviated name', () => {
      expect(cell('CS', 'Computers').mapping).toMatchObject({ courseId: 'E001-CS', branchCode: 'CS', branchMethod: 'printed_code_course_id' });
      // KEA code AI is Artificial Intelligence and Machine Learning, whatever the abbreviation says.
      expect(cell('AI', 'Artificial Intelligence').mapping).toMatchObject({ courseId: 'E001-AI', branchCode: 'AI' });
    });

    it('maps the architecture code in an engineering list to the B.Arch course', () => {
      expect(cell('AR', 'Architecture').mapping).toMatchObject({ courseId: 'E001-BARCH', branchCode: 'B.Arch', branchMethod: 'medical_course_code' });
    });

    it('never guesses a programme for a code the alias table does not know', () => {
      const r = cell('BW', 'B Tech in CS', 'E232', 'REVA University Kattigenahalli');
      expect(r.status).toBe('unmatched_branch');
      expect(r.issues[0].message).toContain('E232-BW');
      // A different code with a name another code uses ("UR Planning" vs KEA UP) is not merged with it.
      expect(cell('UR', 'Planning').status).toBe('unmatched_branch');
    });

    it('accepts a course keyed by the exact printed code whatever its degree', () => {
      expect(cell('UP', 'Planning').mapping).toMatchObject({ courseId: 'E001-UP', branchMethod: 'printed_code_course_id' });
    });

    it('reads 2024 nursing and farm-science names after the code', () => {
      const nursing: MapperCollege = { id: 'g4', collegeId: 'G004', name: 'Little Flower College of Nursing', courses: [{ courseId: 'G004-BSC-NURSING', name: 'B.Sc. Nursing', degreeType: 'B.Sc. Nursing' }] };
      const n = new CutoffRowMapper({ examCode: 'KCET', year: 2024, stream: 'Nursing', colleges: [nursing], aliases: [], maxPlausibleRank: 400000 });
      const base = { collegeCode: 'G004', collegeHeading: 'Little Flower College of Nursing Bengaluru', category: 'OPN', rawValue: '132922', wrapped: false, rowIssues: [] };
      expect(n.map({ ...base, courseName: 'BSC NURSING Priv', courseCode: null }).mapping.courseId).toBe('G004-BSC-NURSING');
      expect(n.map({ ...base, courseName: 'GG BSC NURSING GOVT', courseCode: 'GG', category: 'GM' }).mapping.courseId).toBe('G004-BSC-NURSING');
    });
  });

  it('stores farm-science rows under the stream their college-code letter stands for', () => {
    expect(rowStream('Agriculture', 'V001', 'VS', 'B.V.Sc & A.H')).toBe('Veterinary');
    expect(rowStream('Agriculture', 'F004', 'FS', null)).toBe('FoodScience');
    expect(rowStream('Agriculture', 'S025', 'AE', null)).toBe('AgriculturalEngineering');
    expect(rowStream('Agriculture', 'N006', 'HT', 'B.Sc Horticulture')).toBe('Agriculture');
    expect(rowStream('Engineering', 'E001', 'AR', 'B.Arch')).toBe('Architecture');
    expect(rowStream('Engineering', 'E001', 'CS', null)).toBe('Engineering');
    // Lists without printed codes keep their own stream.
    expect(rowStream('Agriculture', 'V001', null, null)).toBe('Agriculture');
  });
});
