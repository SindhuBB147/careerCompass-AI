import { isAllotmentList, parseAllotmentList, readAllotmentCandidates } from '../../src/modules/cutoffs/pdf-import/cutoff-allotment-list.parser';
import { detectPdfMetadata } from '../../src/modules/cutoffs/pdf-import/cutoff-pdf-metadata';
import { checkCategory, resolveQuota } from '../../src/modules/cutoffs/pdf-import/cutoff-category-registry';
import { CutoffRowMapper, MapperCollege } from '../../src/modules/cutoffs/pdf-import/cutoff-row-mapper';
import { PdfPageText, PdfTextItem } from '../../src/modules/cutoffs/pdf-import/pdf-layout.types';

/**
 * KEA UGNEET "FINAL SEAT ALLOTMENT LIST": one row per candidate. Item positions
 * follow "d 2nd r.pdf" page 1 (UGNEET-2026 DENTAL 2nd ROUND).
 */
const item = (str: string, x: number, y: number): PdfTextItem => ({ str, x, y, w: str.length * 5, h: 9 });
const header = (): PdfTextItem[] => [
  item('Karnataka Examinations Authority', 208, 51), item('UGNEET -2026 DENTAL 2nd ROUND FINAL SEAT ALLOTMENT LIST', 123, 68),
  item('PUBLISHED ON', 232, 92), item('[16-09-2026]', 302, 92),
  item('All India', 60, 109), item('Allotted', 388, 109),
  item('SL.NO', 18, 114), item('Course Code', 112, 114), item('Name of the College Allotted.', 178, 114), item('Course Name', 314, 114), item('Course_fees', 445, 114), item('Status', 526, 114),
  item('Rank', 68, 119), item('Category', 387, 119),
];
/** One candidate: name fragments wrap above/below, status may sit on two lines. */
const row = (y: number, sl: number, rank: number, code: string, course: string, cat: string, fee: number, status: string[], name: string[]): PdfTextItem[] => [
  ...name.map((n, i) => item(n, 168, y - 10 + i * 10)),
  item(String(sl), 25, y), item(String(rank), 66, y), item(code, 121, y), item(course, 315, y - 1), item(cat, 395, y - 1), item(String(fee), 455, y - 1),
  ...status.map((s, i) => item(s, 520, y - 5 + i * 10)),
];
const page = (n: number, items: PdfTextItem[]): PdfPageText => ({ pageNumber: n, width: 595, height: 842, items, source: 'text-layer' } as PdfPageText);

const pages = [
  page(1, [
    ...header(),
    ...row(144, 1, 26918, 'D101DG', 'BDS-GOVT.', 'GM', 49350, ['Round-1', 'Reported'], ['Government Dental', 'College,Victoria Hospital', 'Premises,Bangalore']),
    ...row(178, 2, 47936, 'D115DP', 'BDS-PRIV.', 'OPN', 636950, ['Allotted'], ['Rashtreeya Vidyalaya Dental', 'College,No CA-37, 24th', 'Main,Bangalore']),
    ...row(212, 3, 77075, 'D101DG', 'BDS-GOVT.', 'GM', 49350, ['Round-1', 'Reported'], ['Government Dental', 'College,Victoria Hospital', 'Premises,Bangalore']),
  ]),
  page(2, [
    ...header(),
    ...row(144, 4, 83675, 'D101DG', 'BDS-GOVT.', 'GM', 49350, ['Allotted'], ['Government Dental', 'College,Victoria Hospital', 'Premises,Bangalore']),
    ...row(178, 5, 90210, 'D101DG', 'BDS-GOVT.', 'GMH', 49350, ['Not Upgraded'], ['Government Dental', 'College,Victoria Hospital', 'Premises,Bangalore']),
  ]),
];

describe('KEA UGNEET seat allotment lists', () => {
  it('reads every candidate row, with wrapped college names and two-line statuses', () => {
    expect(isAllotmentList(pages)).toBe(true);
    const { candidates, warnings } = readAllotmentCandidates(pages);
    expect(warnings).toEqual([]);
    expect(candidates.map(c => [c.serial, c.rank, c.courseCode, c.programme, c.seatType, c.category, c.status])).toEqual([
      [1, 26918, 'D101DG', 'BDS', 'GOVT', 'GM', 'Round-1 Reported'], [2, 47936, 'D115DP', 'BDS', 'PRIV', 'OPN', 'Allotted'],
      [3, 77075, 'D101DG', 'BDS', 'GOVT', 'GM', 'Round-1 Reported'], [4, 83675, 'D101DG', 'BDS', 'GOVT', 'GM', 'Allotted'],
      [5, 90210, 'D101DG', 'BDS', 'GOVT', 'GMH', 'Not Upgraded'],
    ]);
    expect(candidates[0].collegeName).toBe('Government Dental College,Victoria Hospital Premises,Bangalore');
  });

  it('derives one closing rank per course code and category, with its evidence and page', () => {
    const parsed = parseAllotmentList(pages);
    const cell = (code: string, cat: string) => parsed.rows.find(r => r.courseCode === code && r.cells[0].category === cat) as any;
    expect(cell('D101DG', 'GM')).toMatchObject({ collegeCode: 'D101', courseName: 'BDS', seatType: 'GOVT', page: 2, courseNameLines: ['BDS-GOVT.'] });
    expect(cell('D101DG', 'GM').cells[0].raw).toBe('83675');
    expect(cell('D101DG', 'GM').derived).toEqual({ allotments: 3, lowestRank: 26918, closingSerial: 4, statuses: { 'Round-1 Reported': 2, Allotted: 1 } });
    expect(cell('D101DG', 'GMH').cells[0].raw).toBe('90210');
    expect(cell('D115DP', 'OPN').cells[0].raw).toBe('47936');
    expect(parsed.rows).toHaveLength(3);
  });

  it('reports serial numbers that were not read', () => {
    const gap = [page(1, [...header(), ...row(144, 1, 100, 'D101DG', 'BDS-GOVT.', 'GM', 1, ['Allotted'], ['X']), ...row(178, 3, 200, 'D101DG', 'BDS-GOVT.', 'GM', 1, ['Allotted'], ['X'])])];
    expect(readAllotmentCandidates(gap).warnings.join(' ')).toContain('missing between 1 and 3: 2');
  });

  it('reads exam, year, round, programme and publication date; the seat type comes from each row', () => {
    const meta = detectPdfMetadata(parseAllotmentList(pages).preamble, []);
    expect([meta.examCode.value, meta.year.value, meta.round.value, meta.stream.value, meta.listType, meta.generatedOn, meta.allotmentType, meta.blockers])
      .toEqual(['NEET', 2026, 2, 'Dental', 'seat_allotment', '16-09-2026', 'final', []]);
    expect(detectPdfMetadata([{ page: 1, text: 'UGNEET -2026 AYUSH 1st ROUND FINAL SEAT ALLOTMENT LIST' }], []).stream.value).toBe('AYUSH');
    expect(detectPdfMetadata([{ page: 1, text: 'UGNEET -2026 MEDICAL 3rd ROUND FINAL SEAT ALLOTMENT LIST' }], []).stream.value).toBe('Medical');
    expect(['GOVT', 'PRIV', 'MNG', 'NRI'].map(s => resolveQuota('NEET', s))).toEqual(['Government', 'Private', 'Management', 'NRI']);
  });

  it('accepts region-coded categories in a NEET seat-type quota and still holds undefined ones', () => {
    expect(checkCategory('NEET', 'GMH', 2026, 'Government').valid).toBe(true);
    expect(checkCategory('NEET', 'OPN', 2026, 'Private').valid).toBe(true);
    expect(checkCategory('NEET', 'ME', 2026, 'Private').valid).toBe(false);
    // KCET regional lists keep their rules.
    expect(checkCategory('KCET', 'GMH', 2026, 'Rest of Karnataka').valid).toBe(false);
  });

  it('reads KEA 2023 lists: "College / Type" code header, "Medical College" name header, N/A fees, split mop-up title', () => {
    // Positions follow "final_ayush_ALLOT_2023english.pdf" page 1.
    const head23 = (): PdfTextItem[] => [
      item('UG NEET -2023 AYUSH MOPUP', 185, 50), item('ROUND SEAT ALLOTMENT LIST [03-11-2023]', 374, 50),
      item('All India', 104, 75), item('College', 171, 75), item('Allotted', 636, 75),
      item('SL.NO', 67, 81), item('Name of the Medical College Allotted.', 260, 82), item('Course Name', 524, 82), item('Course_fees', 692, 82),
      item('Rank', 114, 88), item('Type', 179, 88), item('Category', 634, 88),
    ];
    const row23 = (y: number, sl: number, rank: number, code: string, course: string, cat: string, fee: string, name: string): PdfTextItem[] => [
      item(name, 228, y - 6), item(course, 524, y - 1), item(cat, 648, y - 1), item(fee, 706, y - 1),
      item(String(sl), 79, y), item(String(rank), 112, y), item(code, 176, y),
    ];
    const p23 = [page(1, [
      ...head23(),
      ...row23(110, 1, 102332, 'I701AG', 'BAMS-GOVT', 'GM', '25750', 'Govt. Ayurveda Medical College,Dhanvanthri'),
      ...row23(137, 2, 127285, 'I714AQ', 'BAMS-OTHERS', 'OTH', '400750', 'S.D.M College of Ayurveda and Hospital'),
      ...row23(164, 3, 175200, 'D121DN', 'BDS-NRI', 'NRI', 'N/A', 'K.G.F. College of Dental Sciences'),
    ])];
    expect(isAllotmentList(p23)).toBe(true);
    const { candidates, warnings } = readAllotmentCandidates(p23);
    expect(warnings).toEqual([]);
    // "N/A" is a fee KEA did not print, not a status: the candidate holds the seat.
    expect(candidates.map(c => [c.serial, c.rank, c.courseCode, c.seatType, c.category, c.status])).toEqual([
      [1, 102332, 'I701AG', 'GOVT', 'GM', ''], [2, 127285, 'I714AQ', 'OTHERS', 'OTH', ''], [3, 175200, 'D121DN', 'NRI', 'NRI', ''],
    ]);
    expect(parseAllotmentList(p23).rows).toHaveLength(3);
    const meta = detectPdfMetadata(parseAllotmentList(p23).preamble, []);
    expect([meta.examCode.value, meta.year.value, meta.stream.value, meta.roundLabel, meta.generatedOn, meta.listType]).toEqual(['NEET', 2023, 'AYUSH', 'MOP-UP ROUND', '03-11-2023', 'seat_allotment']);
    // The 2023 lists do not print "Karnataka Examinations Authority"; KEA is taken from the list format, with a warning.
    expect(meta.counsellingAuthority.value).toBe('KEA');
    expect(meta.warnings.join(' ')).toContain('KEA is taken from its seat allotment list format');
    // Lists that print the authority keep it from the printed line.
    const printed = detectPdfMetadata(parseAllotmentList(pages).preamble, []);
    expect(printed.counsellingAuthority.evidence?.text).toBe('Karnataka Examinations Authority');
  });

  it('maps the programme to the college course by its full name', () => {
    const dental: MapperCollege = { id: 'gdc', collegeId: 'D101', name: 'Government Dental College', aliasNames: ['Government Dental College, Victoria Hospital Premises, Bangalore'], courses: [{ courseId: 'D101-C1', name: 'Bachelor of Dental Surgery', degreeType: 'BDS' }] };
    const m = new CutoffRowMapper({ examCode: 'NEET', year: 2026, stream: 'Dental', colleges: [dental], aliases: [], maxPlausibleRank: 2500000 });
    const r = m.map({ collegeCode: 'D101', collegeHeading: 'Government Dental College,Victoria Hospital Premises,Bangalore', courseName: 'BDS', courseCode: 'D101DG', category: 'GM', rawValue: '83675', wrapped: false, rowIssues: [], quota: 'Government' });
    expect(r.status).toBe('valid');
    expect(r.mapping).toMatchObject({ courseId: 'D101-C1', branchCode: 'BDS', branchMethod: 'medical_course_code' });
  });
});
