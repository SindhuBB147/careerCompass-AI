import { CutoffRowMapper, collegeNameScore, MapperCollege, nameScorePasses } from '../../src/modules/cutoffs/pdf-import/cutoff-row-mapper';
import { aliasForBranchName, branchKey, KCET_BRANCH_ALIASES, splitDegreePrefix } from '../../src/modules/cutoffs/pdf-import/kcet-branch-aliases';
import { checkCategory, resolveQuota } from '../../src/modules/cutoffs/pdf-import/cutoff-category-registry';
import { detectPdfMetadata } from '../../src/modules/cutoffs/pdf-import/cutoff-pdf-metadata';
import { HEADING_RE } from '../../src/modules/cutoffs/pdf-import/cutoff-grid-table.parser';

const be = (courseId: string, name: string, degreeType = 'B.E.') => ({ courseId, name, degreeType });

// Shapes mirror the college records the mapper reads; names and codes are the
// ones printed in the KEA 2026 PDF where a real counterpart exists.
const colleges: MapperCollege[] = [
  { id: 'uvce', collegeId: 'E001', name: 'University Visvesvaraya College of Engineering', aliasNames: ['UVCE'],
    courses: [be('UVCE-CSE', 'Computer Science Engineering'), be('E001-AI', 'Artificial Intelligence and Machine Learning'), be('E001-EC', 'Electronics and Communication Engineering'), be('E001-MT', 'Computer Science and Engineering', 'M.Tech.')] },
  { id: 'atria', collegeId: 'E152', name: 'Atria Institute of Technology', courses: [be('E152-CS', 'Computer Science and Engineering')] },
  { id: 'kle', collegeId: 'E030', name: 'KLE Technological University', alternateAdmissionCodes: [{ code: 'E241', examBody: 'KCET' }],
    courses: [be('KLETECH-CSE', 'Computer Science Engineering'), be('KLE-BT-CS', 'Computer Science and Engineering', 'B.Tech')] },
  { id: 'jain', collegeId: 'E161', name: 'Jain College of Engineering and Research', alternateAdmissionCodes: [{ code: 'E196', examBody: 'Historical KCET Code' }], courses: [] },
  { id: 'hira', collegeId: 'E040', name: 'Hirasugar Institute of Technology', courses: [be('E040-CE', 'Civil Engineering')] },
];

const mapper = (extra: Partial<ConstructorParameters<typeof CutoffRowMapper>[0]> = {}) => new CutoffRowMapper({
  examCode: 'KCET', year: 2026, stream: 'Engineering', colleges, aliases: [], maxPlausibleRank: 400000, ...extra,
});

const cell = (over: Partial<Parameters<CutoffRowMapper['map']>[0]> = {}) => ({
  collegeCode: 'E001',
  collegeHeading: 'Univesity of Visvesvaraya College of Engineering (A State Autonomous Public University on IIT Model) K R Circle, Bangalore',
  courseName: 'COMPUTER SCIENCE AND ENGINEERING', category: 'GM', rawValue: '4540', wrapped: false, rowIssues: [], ...over,
});

describe('CutoffRowMapper', () => {
  it('matches college by official code and branch by its verified KEA code, keeping the printed rank', () => {
    const m = mapper().map(cell());
    expect(m.status).toBe('valid');
    expect(m.rank).toBe(4540);
    expect(m.mapping).toMatchObject({ collegeId: 'uvce', collegeMethod: 'kcet_code', courseId: 'UVCE-CSE', branchCode: 'CS', branchMethod: 'official_code_name', categoryValid: true });
  });

  it('prefers the course whose ID is the official KEA code and ignores postgraduate courses', () => {
    const m = mapper().map(cell({ courseName: 'ELECTRONICS AND COMMUNICATION ENGG' }));
    expect(m.mapping).toMatchObject({ courseId: 'E001-EC', branchMethod: 'official_code_course_id' });
  });

  it('keeps decimal ranks exactly as printed', () => {
    expect(mapper().map(cell({ rawValue: '7848.5' })).rank).toBe(7848.5);
  });

  it('treats "--" as no allotment, not a record', () => {
    expect(mapper().map(cell({ rawValue: '--' })).status).toBe('empty');
  });

  it('sends a code whose printed name disagrees to review instead of guessing', () => {
    const m = mapper().map(cell({ collegeCode: 'E152', collegeHeading: 'S D M Institute of Tech., Ujire, Dakshina Kannada UJIRE-574240' }));
    expect(m.status).toBe('unmatched_college');
    expect(m.issues[0].code).toBe('college_name_mismatch');
    expect(m.mapping.candidates.map(c => c.id)).toEqual(['atria']);
  });

  it('accepts an official alternate KCET code but not a historical one', () => {
    expect(mapper().map(cell({ collegeCode: 'E241', collegeHeading: 'KLE Technological University, Hubballi' })).mapping.collegeId).toBe('kle');
    const historical = mapper().map(cell({ collegeCode: 'E196', collegeHeading: 'Jain College of Engineering,Machche, Belgaum' }));
    expect(historical.status).toBe('unmatched_college');
    expect(historical.issues[0].code).toBe('historical_code_only');
  });

  it('reports an unknown code as not found', () => {
    const m = mapper().map(cell({ collegeCode: 'E999', collegeHeading: 'Some College' }));
    expect(m.status).toBe('unmatched_college');
    expect(m.issues[0].code).toBe('college_not_found');
  });

  it('uses a code from earlier verified imports only when the printed name agrees', () => {
    const history = new Map([['E098', new Set(['atria'])], ['E153', new Set(['atria'])]]);
    expect(mapper({ collegeCodeHistory: history }).map(cell({ collegeCode: 'E098', collegeHeading: 'Atria Institute of Technology, Anand Nagar, Hebbal PO, Bangalore' })).mapping)
      .toMatchObject({ collegeId: 'atria', collegeMethod: 'kcet_code_verified_history' });
    expect(mapper({ collegeCodeHistory: history }).map(cell({ collegeCode: 'E153', collegeHeading: 'S E A College of Engineering & Technology' })).status).toBe('unmatched_college');
  });

  it('tolerates joined words and spelling variants in the college name guard', () => {
    expect(nameScorePasses(collegeNameScore('Hirasugar Institute of Technology', 'Hira Sugar Institute of Technology, Nidasoshi'))).toBe(true);
    expect(nameScorePasses(collegeNameScore('Guru Nanak Dev Engineering College', 'Gurunanak Dev Engineering College, Bidar'))).toBe(true);
    expect(nameScorePasses(collegeNameScore('The National Institute of Engineering, North Campus', 'The National Institute of Engineering, Mysore'))).toBe(false);
    expect(nameScorePasses(collegeNameScore('University Visvesvaraya College of Engineering', 'Univesity of Visvesvaraya College of Engineering (A State Autonomous Public University on IIT Model) K R Circle, Bangalore'))).toBe(true);
    expect(nameScorePasses(collegeNameScore('B.M.S. College of Engineering', 'B M S College of Engineering, Basavanagudi, Bangalore'))).toBe(true);
  });

  it('does not let initials alone match a different college', () => {
    // KEA E091 is K S Institute of Technology; CareerCompass has K.S. School of Engineering & Management under that code.
    expect(nameScorePasses(collegeNameScore('K.S. School of Engineering & Management', 'K S Institute of Technology, Raghuvanahalli, Bangalore(AUTONOMOUS)'))).toBe(false);
    expect(nameScorePasses(collegeNameScore('K.S. School of Engineering & Management', 'K S School of Engineering & Management, Mallasandra, Bangalore'))).toBe(true);
    expect(nameScorePasses(collegeNameScore('Government Engineering College, Hassan', 'Government Engineering College, Hassan DAIRY CIRCLE'))).toBe(true);
    // KEA E322 is C M N Institute of Technology, Bangalore; "Mangalore" must not pass for "Bangalore".
    expect(nameScorePasses(collegeNameScore('Mangalore Institute of Technology & Engineering', 'C M N Institute Of Technology #18, LINGADHIRANAHALLI, HEROHALLI, BANGALORE - 560091'))).toBe(false);
  });

  it('never maps a branch the college does not offer', () => {
    const m = mapper().map(cell({ courseName: 'ARTIFICIAL INTELLIGENCE AND DATA SCIENCE' }));
    expect(m.status).toBe('unmatched_branch');
    expect(m.issues[0].code).toBe('branch_not_found');
    expect(m.mapping.branchCode).toBe('AD');
  });

  it('maps a branch without a verified KEA code only by exact name, otherwise sends it to review', () => {
    const m = mapper().map(cell({ courseName: 'COMPUTER SCIENCE AND TECHNOLOGY(BIG DATA)' }));
    expect(m.status).toBe('unmatched_branch');
    expect(m.issues[0].code).toBe('unverified_branch_name');
  });

  it('matches a "B TECH IN" programme only to a B.Tech course', () => {
    const m = mapper().map(cell({ collegeCode: 'E030', collegeHeading: 'KLE Technological University, Hubballi', courseName: 'B TECH IN COMPUTER SCIENCE AND ENGINEERING' }));
    expect(m.mapping).toMatchObject({ courseId: 'KLE-BT-CS', branchMethod: 'btech_official_code_name' });
    const plain = mapper().map(cell({ collegeCode: 'E030', collegeHeading: 'KLE Technological University, Hubballi' }));
    expect(plain.mapping.courseId).toBe('KLETECH-CSE');
  });

  it('applies an admin-verified branch alias', () => {
    const m = mapper({ aliases: [{ kind: 'branch', sourceCollegeCode: 'E001', sourceNameKey: branchKey('ARTIFICIAL INTELLIGENCE AND DATA SCIENCE'), collegeId: 'uvce', courseId: 'E001-AI', courseName: null }] })
      .map(cell({ courseName: 'ARTIFICIAL INTELLIGENCE AND DATA SCIENCE' }));
    expect(m.mapping).toMatchObject({ courseId: 'E001-AI', branchMethod: 'verified_alias' });
  });

  it('flags categories the exam does not publish, or does not publish that year', () => {
    expect(mapper().map(cell({ category: 'XYZ' })).status).toBe('unmatched_category');
    expect(mapper({ year: 2025 }).map(cell({ category: 'S1G' })).status).toBe('unmatched_category');
    expect(mapper().map(cell({ category: 'S1G' })).status).toBe('valid');
  });

  it('accepts 371(j) Kalyana Karnataka columns only in Kalyana Karnataka lists', () => {
    expect(mapper().map(cell({ category: 'GMH', quota: 'Kalyana Karnataka' })).status).toBe('valid');
    expect(mapper().map(cell({ category: 'S1KH', quota: 'Kalyana Karnataka' })).status).toBe('valid');
    expect(mapper().map(cell({ category: 'GMH', quota: 'Rest of Karnataka' })).status).toBe('unmatched_category');
    expect(mapper().map(cell({ category: 'GM', quota: 'Kalyana Karnataka' })).status).toBe('unmatched_category');
  });

  it('maps a KEA "B-Pharma" row only to the college\'s regular B.Pharm course', () => {
    const pharmacy: MapperCollege = { id: 'gcp', collegeId: 'B001', name: 'Government College of Pharmacy', courses: [
      { courseId: 'B001-C1', name: 'Bachelor of Pharmacy', degreeType: 'B.Pharm' },
      { courseId: 'B001-LE', name: 'Bachelor of Pharmacy (Lateral Entry)', degreeType: 'B.Pharm' },
      { courseId: 'B001-PD', name: 'Doctor of Pharmacy', degreeType: 'Pharma-D' },
    ] };
    const m = new CutoffRowMapper({ examCode: 'KCET', year: 2026, stream: 'Pharmacy', colleges: [pharmacy], aliases: [], maxPlausibleRank: 400000 })
      .map(cell({ collegeCode: 'B001', collegeHeading: 'Government College of Pharmacy,NO-2, P.KALINGA RAO ROAD,Bangalore', courseName: 'B-Pharma', rawValue: '18013' }));
    expect(m.status).toBe('valid');
    expect(m.mapping).toMatchObject({ courseId: 'B001-C1', branchCode: 'B.Pharm', branchMethod: 'medical_course_code' });
  });

  it('maps KEA B.Sc AHS abbreviations only to the same programme, word for word', () => {
    const ahs: MapperCollege = { id: 'fm', collegeId: 'L007', name: 'Father Muller College of Allied Health Sciences (FMCAHS)', courses: [
      { courseId: 'L007-MLT', name: 'BSc Medical Laboratory Technology', degreeType: 'B.Sc Allied Health Sciences' },
      { courseId: 'L007-RIT', name: 'BSc Radiology & Imaging Technology', degreeType: 'B.Sc Allied Health Sciences' },
    ] };
    const m = new CutoffRowMapper({ examCode: 'KCET', year: 2026, stream: 'AlliedHealth', colleges: [ahs], aliases: [{ kind: 'college', sourceCollegeCode: 'X124', sourceNameKey: null, collegeId: 'fm', courseId: null, courseName: null }], maxPlausibleRank: 400000 });
    const heading = 'Father Muller College of Allied Health Sciences, Father Muller Road, Kankanady, Mangalore';
    expect(m.map(cell({ collegeCode: 'X124', collegeHeading: heading, courseName: 'B.Sc Medical Lab. Tech.', rawValue: '109058' })).mapping)
      .toMatchObject({ courseId: 'L007-MLT', branchCode: 'B.Sc Medical Laboratory Technology' });
    // "Imaging Tech." is not assumed to be "Radiology & Imaging Technology".
    expect(m.map(cell({ collegeCode: 'X124', collegeHeading: heading, courseName: 'B.Sc Imaging Tech.', rawValue: '21781' })).status).toBe('unmatched_branch');
  });

  it('maps farm-science degrees to the college\'s same degree', () => {
    const agri: MapperCollege = { id: 'cof', collegeId: 'A015', name: 'College of Forestry, Ponnampet', courses: [{ courseId: 'A015-C1', name: 'B.Sc. Forestry', degreeType: 'B.Sc.' }] };
    const m = new CutoffRowMapper({ examCode: 'KCET', year: 2026, stream: 'Agriculture', colleges: [agri], aliases: [{ kind: 'college', sourceCollegeCode: 'P015', sourceNameKey: null, collegeId: 'cof', courseId: null, courseName: null }], maxPlausibleRank: 400000 });
    expect(m.map(cell({ collegeCode: 'P015', collegeHeading: 'College of Forestry,Ponnampet,Kodagu- Dist', courseName: 'B.Sc.(Hons) Forestry', rawValue: '4321' })).mapping)
      .toMatchObject({ courseId: 'A015-C1', branchCode: 'B.Sc Forestry' });
  });

  it('maps the KEA "ARCHITECTURE" row to the college\'s B.Arch course', () => {
    const arch: MapperCollege = { id: 'msi', collegeId: 'E039', name: 'Malik Sandal Institute of Arts and Architecture', courses: [{ courseId: 'E039-C1', name: 'Bachelor of Architecture', degreeType: 'B.Arch' }] };
    const m = new CutoffRowMapper({ examCode: 'KCET', year: 2025, stream: 'Architecture', colleges: [arch], aliases: [{ kind: 'college', sourceCollegeCode: 'A039', sourceNameKey: null, collegeId: 'msi', courseId: null, courseName: null }], maxPlausibleRank: 400000 });
    expect(m.map(cell({ collegeCode: 'A039', collegeHeading: 'Malik Sandal Institute of Arts and Architecture', courseName: 'ARCHITECTURE', rawValue: '196.5' })).mapping)
      .toMatchObject({ courseId: 'E039-C1', branchCode: 'B.Arch' });
  });

  it('maps the KEA "BNYS" row to the college\'s naturopathy degree', () => {
    const bnys: MapperCollege = { id: 'sdmn', collegeId: 'N008', name: 'S.D.M. College of Naturopathy and Yogic Science', courses: [{ courseId: 'N008-C1', name: 'Bachelor of Naturopathy and Yogic Sciences', degreeType: 'BNYS' }] };
    const m = new CutoffRowMapper({ examCode: 'KCET', year: 2026, stream: 'Naturopathy', colleges: [bnys], aliases: [{ kind: 'college', sourceCollegeCode: 'Y911', sourceNameKey: null, collegeId: 'sdmn', courseId: null, courseName: null }], maxPlausibleRank: 400000 });
    expect(m.map(cell({ collegeCode: 'Y911', collegeHeading: 'S.D.M.College Of Naturopathy and Yogic Science,Ujire- 574240,Dakshina Kannnada DIST', courseName: 'BNYS', rawValue: '24273' })).mapping)
      .toMatchObject({ courseId: 'N008-C1', branchCode: 'BNYS', branchMethod: 'medical_course_code' });
    // KEA's private-seat row (OPN only) lands on the same course, like nursing's Govt / Private rows.
    expect(m.map(cell({ collegeCode: 'Y911', collegeHeading: 'S.D.M.College Of Naturopathy and Yogic Science,Ujire', courseName: 'BNYS-Priv', category: 'OPN', rawValue: '78464' })).mapping)
      .toMatchObject({ courseId: 'N008-C1', categoryValid: true });
  });

  it('maps the KEA "B.V.Sc and A.H" row to the college\'s veterinary degree', () => {
    const vet: MapperCollege = { id: 'vch', collegeId: 'V001', name: 'Veterinary College, Hebbal, Bengaluru', courses: [{ courseId: 'V001-C1', name: 'Bachelor of Veterinary Science and Animal Husbandry', degreeType: 'B.V.Sc & A.H' }] };
    const m = new CutoffRowMapper({ examCode: 'KCET', year: 2026, stream: 'Veterinary', colleges: [vet], aliases: [{ kind: 'college', sourceCollegeCode: 'Q001', sourceNameKey: null, collegeId: 'vch', courseId: null, courseName: null }], maxPlausibleRank: 400000 });
    expect(m.map(cell({ collegeCode: 'Q001', collegeHeading: 'Veterinary College,KVAFSU, Hebbal Campus,Bangalore', courseName: 'B.V.Sc and A.H', rawValue: '138.5' })).mapping)
      .toMatchObject({ courseId: 'V001-C1', branchCode: 'B.V.Sc & A.H', branchMethod: 'medical_course_code' });
  });

  it('maps KEA nursing government and private seat rows to the college\'s B.Sc Nursing course', () => {
    const nursing: MapperCollege = { id: 'fmn', collegeId: 'G011', name: "Fr. Muller's College of Nursing", courses: [
      { courseId: 'G011-BSC-NURSING', name: 'B.Sc. Nursing', degreeType: 'B.Sc' },
      { courseId: 'G011-PBBSC', name: 'Post Basic B.Sc. Nursing', degreeType: 'B.Sc' },
    ] };
    const m = new CutoffRowMapper({ examCode: 'KCET', year: 2026, stream: 'Nursing', colleges: [nursing], aliases: [], maxPlausibleRank: 400000 });
    const heading = "Fr. Muller's College of Nursing, P.B.No.501, Kankanady, Mangalore - 575 002";
    expect(m.map(cell({ collegeCode: 'G011', collegeHeading: heading, courseName: 'BS.c Nursing Govt', category: '1G', rawValue: '85629' })).mapping)
      .toMatchObject({ courseId: 'G011-BSC-NURSING', branchCode: 'B.Sc Nursing', branchMethod: 'medical_course_code' });
    expect(m.map(cell({ collegeCode: 'G011', collegeHeading: heading, courseName: 'BS.c Nursing Private', category: 'GMP', rawValue: '162483' })).mapping)
      .toMatchObject({ courseId: 'G011-BSC-NURSING', categoryValid: true });
  });

  it('flags unreadable, implausible and wrapped values as suspicious', () => {
    expect(mapper().map(cell({ rawValue: '45O0' })).issues.map(i => i.code)).toContain('unreadable_value');
    expect(mapper().map(cell({ rawValue: '912345' })).status).toBe('suspicious');
    expect(mapper().map(cell({ rawValue: '258472.25', wrapped: true })).issues.map(i => i.code)).toContain('wrapped_value');
    expect(mapper().map(cell({ rowIssues: [{ code: 'cell_collision', message: 'two values', column: 'GMK' }] })).status).toBe('suspicious');
  });
});

describe('KCET branch aliases', () => {
  it('gives every name exactly one official code', () => {
    const seen = new Map<string, string>();
    for (const alias of KCET_BRANCH_ALIASES) {
      for (const name of [alias.canonicalName, ...alias.publishedNames, ...alias.courseNames]) {
        const prior = seen.get(branchKey(name));
        expect(prior === undefined || prior === alias.code).toBe(true);
        seen.set(branchKey(name), alias.code);
      }
      expect(alias.evidence).toMatch(/KEA CET-2023/);
    }
  });

  it('compares names independent of KEA line wraps, "&" and "ENGG"', () => {
    expect(branchKey('ELECTRONICS AND INSTRUMENTATIO N ENGINEERING')).toBe(branchKey('Electronics & Instrumentation Engineering'));
    expect(aliasForBranchName('ELECTRONICS AND COMMUNICATION ENGG')?.code).toBe('EC');
    expect(aliasForBranchName('Computer Science Engineering')?.code).toBe('CS');
    expect(aliasForBranchName('ARTIFICIAL INTELLIGENCE AND MACHINE LEARNING')?.code).toBe('AI');
    expect(aliasForBranchName('ARTIFICIAL INTELLIGENCE AND DATA SCIENCE')?.code).toBe('AD');
    expect(aliasForBranchName('COMPUTER SCIENCE')).toBeNull();
    expect(splitDegreePrefix('B.TECH IN COMPUTER SCIENCE')).toEqual({ degree: 'B.Tech', base: 'COMPUTER SCIENCE' });
  });
});

describe('category and quota registry', () => {
  it('validates categories per exam', () => {
    expect(checkCategory('KCET', '2AG').valid).toBe(true);
    expect(checkCategory('KCET', 'KKR').valid).toBe(false);
    expect(checkCategory('COMEDK', 'KKR').valid).toBe(true);
    expect(checkCategory('NEET', 'GMR').valid).toBe(true);
  });

  it('maps printed seat types to quotas', () => {
    expect(resolveQuota('KCET', 'Rest Of karnataka')).toBe('Rest of Karnataka');
    expect(resolveQuota('KCET', 'Hyderabad Karnataka')).toBe('Kalyana Karnataka');
    expect(resolveQuota('KCET', 'Management')).toBeNull();
    expect(resolveQuota('NEET', 'Government Seats')).toBe('Government');
  });
});

describe('PDF metadata detection', () => {
  const footers = [{ page: 1, text: 'Generated on: 01-08-2026 Page 1 of 1', generatedOn: '01-08-2026' }];

  it('blocks mock allotments and conflicting years', () => {
    const meta = detectPdfMetadata([
      { page: 1, text: 'Non-Interactive Admission System - 2025-26' },
      { page: 1, text: 'UGCET-2026 MOCK ALLOTMENT CUT-OFF RANKS FOR Engineering' },
      { page: 1, text: 'Seat Type: Rest Of karnataka Cut-Off Ranks' },
    ], footers);
    expect(meta.allotmentType).toBe('mock');
    expect(meta.blockers.join(' ')).toMatch(/mock allotment/);
    expect(meta.blockers.join(' ')).toMatch(/does not match academic year 2025-26/);
    expect(meta.blockers.join(' ')).toMatch(/round could not be read/);
  });

  it('accepts a KEA UGCET B-Pharma list as the Pharmacy stream', () => {
    const meta = detectPdfMetadata([
      { page: 1, text: 'KARNATAKA EXAMINATIONS AUTHORITY' },
      { page: 1, text: 'Non-Interactive Admission System - 2026-27' },
      { page: 1, text: 'UGCET-2026 SECOND ROUND PROVISIONAL ALLOTMENT CUT-OFF RANKS FOR B-Pharma' },
      { page: 1, text: 'Seat Type: 371(j) Kalyana karnataka Cut-Off Ranks' },
    ], footers);
    expect(meta).toMatchObject({ examCode: { value: 'KCET' }, year: { value: 2026 }, round: { value: 2 }, stream: { value: 'Pharmacy' }, quota: { value: 'Kalyana Karnataka' } });
    expect(meta.blockers).toEqual([]);
  });

  it('accepts a KEA UGCET B.Sc AHS list as the Allied Health stream', () => {
    const meta = detectPdfMetadata([
      { page: 1, text: 'UGCET-2026 SECOND ROUND PROVISIONAL ALLOTMENT CUT-OFF RANKS FOR B.Sc. AHS' },
      { page: 1, text: 'Seat Type: Rest Of karnataka Cut-Off Ranks' },
    ], footers);
    expect(meta).toMatchObject({ examCode: { value: 'KCET' }, stream: { value: 'AlliedHealth' }, quota: { value: 'Rest of Karnataka' } });
    expect(meta.blockers).toEqual([]);
  });

  it('accepts a KEA UGCET BPT list as the Physiotherapy stream', () => {
    const meta = detectPdfMetadata([
      { page: 1, text: 'UGCET-2026 SECOND ROUND PROVISIONAL ALLOTMENT CUT-OFF RANKS FOR BPT' },
      { page: 1, text: 'Seat Type: 371(j) Kalyana karnataka Cut-Off Ranks' },
    ], footers);
    expect(meta).toMatchObject({ examCode: { value: 'KCET' }, stream: { value: 'Physiotherapy' }, quota: { value: 'Kalyana Karnataka' } });
    expect(meta.blockers).toEqual([]);
  });

  it('keeps a KEA "Veter Sci(Pract.)" list as Veterinary in the agriculturist quota', () => {
    const meta = detectPdfMetadata([
      { page: 1, text: 'UGCET-2026 THIRD ROUND PROVISIONAL ALLOTMENT CUT-OFF RANKS FOR Veter Sci(Pract.)' },
      { page: 1, text: 'Seat Type: Rest Of karnataka Cut-Off Ranks' },
    ], footers);
    expect(meta).toMatchObject({ stream: { value: 'Veterinary' }, quota: { value: 'Rest of Karnataka' }, quotaQualifier: 'Agriculturist (Practical)' });
    expect(meta.blockers).toEqual([]);
    expect(detectPdfMetadata([{ page: 1, text: 'UGCET-2026 SECOND ROUND PROVISIONAL ALLOTMENT CUT-OFF RANKS FOR Veter Sci(Theory)' }, { page: 1, text: 'Seat Type: Rest Of karnataka Cut-Off Ranks' }], footers))
      .toMatchObject({ stream: { value: 'Veterinary' }, quotaQualifier: null });
  });

  it('reads KEA "Agri(BSc)(Theory)" as Agriculture in the regular quota, and a round the PDF does not print stays unresolved', () => {
    const meta = detectPdfMetadata([
      { page: 1, text: 'UGCET-2026 ALLOTMENT CUT-OFF RANKS FOR Agri(BSc)(Theory)' },
      { page: 1, text: 'Seat Type: Rest Of karnataka Cut-Off Ranks' },
    ], footers);
    expect(meta).toMatchObject({ stream: { value: 'Agriculture' }, quota: { value: 'Rest of Karnataka' }, quotaQualifier: null, round: { value: null } });
    expect(meta.blockers.join(' ')).toMatch(/round could not be read/);
  });

  it('reads KEA "Agricultural Engineering" lists as their own stream, not Engineering', () => {
    const theory = detectPdfMetadata([{ page: 1, text: 'UGCET-2026 ALLOTMENT CUT-OFF RANKS FOR Agricultural Engineering' }, { page: 1, text: 'Seat Type: Rest Of karnataka Cut-Off Ranks' }], footers);
    expect(theory).toMatchObject({ stream: { value: 'AgriculturalEngineering' }, quotaQualifier: null });
    expect(detectPdfMetadata([{ page: 1, text: 'UGCET-2026 THIRD ROUND PROVISIONAL ALLOTMENT CUT-OFF RANKS FOR Agricultural Engineering(Pract.)' }, { page: 1, text: 'Seat Type: Rest Of karnataka Cut-Off Ranks' }], footers))
      .toMatchObject({ stream: { value: 'AgriculturalEngineering' }, quotaQualifier: 'Agriculturist (Practical)' });
  });

  it('reads both KEA college heading layouts (2026 "E001 Name", 2025 "(E001)Name")', () => {
    expect('College: E001 Univesity of Visvesvaraya College of Engineering'.match(HEADING_RE)?.slice(1, 3)).toEqual(['E001', 'Univesity of Visvesvaraya College of Engineering']);
    expect('College: (A039)Malik Sandal Institute of Arts and Architecture'.match(HEADING_RE)?.slice(1, 3)).toEqual(['A039', 'Malik Sandal Institute of Arts and Architecture']);
    expect('College: ( O100 ) Bangalore Medical College'.match(HEADING_RE)?.[1]).toBe('O100');
  });

  it('reads KEA 2025 Allied Health sub-lists ("BPO", "Medical Record Technology") and Architecture lists', () => {
    const rk = { page: 1, text: 'Seat Type: Rest Of karnataka Cut-Off Ranks' };
    expect(detectPdfMetadata([{ page: 1, text: 'UGCET-2025 PROVISIONAL ALLOTMENT CUT-OFF RANKS FOR BPO' }, rk], footers).stream.value).toBe('AlliedHealth');
    expect(detectPdfMetadata([{ page: 1, text: 'UGCET-2025 PROVISIONAL ALLOTMENT CUT-OFF RANKS FOR Medical Record Technology' }, rk], footers).stream.value).toBe('AlliedHealth');
    const arch = detectPdfMetadata([{ page: 1, text: 'UGCET-2025 PROVISIONAL ALLOTMENT CUT-OFF RANKS FOR Architecture' }, rk], footers);
    expect(arch.stream.value).toBe('Architecture');
    expect(arch.blockers.join(' ')).not.toMatch(/not supported/);
    // A title that names no recognised stream leaves the stream unresolved (an admin value may then fill it).
    expect(detectPdfMetadata([{ page: 1, text: 'UGCET-2025 PROVISIONAL ALLOTMENT CUT-OFF RANKS FOR Sericulture(Theory.)' }, rk], footers).stream.value).toBeNull();
  });

  it('accepts a KEA UGCET "Naturopathy & Yoga" list as the Naturopathy stream', () => {
    const meta = detectPdfMetadata([
      { page: 1, text: 'UGCET-2026 THIRD ROUND PROVISIONAL ALLOTMENT CUT-OFF RANKS FOR Naturopathy & Yoga' },
      { page: 1, text: 'Seat Type: 371(j) Kalyana karnataka Cut-Off Ranks' },
    ], footers);
    expect(meta).toMatchObject({ stream: { value: 'Naturopathy' }, quota: { value: 'Kalyana Karnataka' }, quotaQualifier: null });
    expect(meta.blockers).toEqual([]);
  });

  it('accepts a KEA UGCET Nursing list as the Nursing stream', () => {
    const meta = detectPdfMetadata([
      { page: 1, text: 'UGCET-2026 THIRD ROUND PROVISIONAL ALLOTMENT CUT-OFF RANKS FOR Nursing' },
      { page: 1, text: 'Seat Type: Rest Of karnataka Cut-Off Ranks' },
    ], footers);
    expect(meta).toMatchObject({ examCode: { value: 'KCET' }, round: { value: 3 }, stream: { value: 'Nursing' }, quota: { value: 'Rest of Karnataka' }, quotaQualifier: null });
    expect(meta.blockers).toEqual([]);
  });

  it('keeps KEA "(Pract.)" farm-science lists in their own agriculturist quota', () => {
    const meta = detectPdfMetadata([
      { page: 1, text: 'UGCET-2026 SECOND ROUND PROVISIONAL ALLOTMENT CUT-OFF RANKS FOR Agriculture(Pract.)' },
      { page: 1, text: 'Seat Type: 371(j) Kalyana karnataka Cut-Off Ranks' },
    ], footers);
    expect(meta).toMatchObject({ stream: { value: 'Agriculture' }, quota: { value: 'Kalyana Karnataka' }, quotaQualifier: 'Agriculturist (Practical)' });
    expect(meta.blockers).toEqual([]);
    expect(detectPdfMetadata([{ page: 1, text: 'UGCET-2026 SECOND ROUND PROVISIONAL ALLOTMENT CUT-OFF RANKS FOR Food Sci(Pract.)' }, { page: 1, text: 'Seat Type: Rest Of karnataka Cut-Off Ranks' }], footers))
      .toMatchObject({ stream: { value: 'FoodScience' }, quotaQualifier: 'Agriculturist (Practical)' });
    // Qualified quotas use their seat type's category columns.
    expect(checkCategory('KCET', 'GMH', 2026, 'Kalyana Karnataka – Agriculturist (Practical)').valid).toBe(true);
    expect(checkCategory('KCET', 'GM', 2026, 'Kalyana Karnataka – Agriculturist (Practical)').valid).toBe(false);
    expect(checkCategory('KCET', 'GM', 2026, 'Rest of Karnataka – Agriculturist (Practical)').valid).toBe(true);
  });

  it('detects a KEA medical list as NEET with its own quota', () => {
    const meta = detectPdfMetadata([
      { page: 1, text: 'KARNATAKA EXAMINATIONS AUTHORITY' },
      { page: 1, text: 'UGNEET-2025 FIRST ROUND ALLOTMENT CUT-OFF RANKS FOR Medical' },
      { page: 1, text: 'Seat Type: Government Seats' },
    ], footers);
    expect(meta.examCode.value).toBe('NEET');
    expect(meta.year.value).toBe(2025);
    expect(meta.round.value).toBe(1);
    expect(meta.stream.value).toBe('Medical');
    expect(meta.quota.value).toBe('Government');
  });
});

describe('official course ID for a programme with no course record', () => {
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const { officialCourseTarget } = require('../../src/modules/cutoffs/pdf-import/cutoff-pdf-import.service');

  it('follows the catalogue conventions and refuses to create a second ID', () => {
    expect(officialCourseTarget('E075', 'EC', [{ courseId: 'BITM-CSE', name: 'Computer Science Engineering', degreeType: 'B.E.' }]))
      .toMatchObject({ courseId: 'E075-EC', canonicalName: 'Electronics and Communication Engineering', clash: null, unrecognized: [] });
    expect(officialCourseTarget('B004', 'Pharma-D', [{ courseId: 'B004-C1', name: 'Bachelor of Pharmacy', degreeType: 'B.Pharm' }]))
      .toMatchObject({ courseId: 'B004-PHARMD', canonicalName: 'Doctor of Pharmacy', clash: null });
    expect(officialCourseTarget('B003', 'Pharma-D', [{ courseId: 'B003-PD', name: 'Doctor of Pharmacy', degreeType: 'Pharma-D' }]).clash?.courseId).toBe('B003-PD');
    expect(officialCourseTarget('B004', 'B.Pharm', [])).toBeNull();
    expect(officialCourseTarget('X124', 'B.Sc Medical Laboratory Technology', [])).toBeNull();
  });
});
