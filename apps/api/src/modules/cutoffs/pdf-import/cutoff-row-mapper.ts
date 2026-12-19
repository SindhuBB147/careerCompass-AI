import { checkCategory } from './cutoff-category-registry';
import { aliasForBranchName, aliasForCode, branchKey, KcetBranchAlias, splitDegreePrefix } from './kcet-branch-aliases';
import { ImportRowStatus } from './cutoff-pdf-import.model';

/** Minimal college shape the mapper needs (lean college documents). */
export interface MapperCollege {
  id: string;
  collegeId?: string | null;
  name: string;
  aliasNames?: string[];
  status?: string;
  alternateAdmissionCodes?: Array<{ code: string; examBody?: string | null }>;
  courses?: Array<{ courseId: string; name: string; degreeType?: string; discipline?: string }>;
}

export interface MapperAlias {
  kind: 'college' | 'branch';
  sourceCollegeCode: string;
  sourceNameKey: string | null;
  collegeId: string;
  courseId: string | null;
  courseName: string | null;
}

export interface MapperContext {
  examCode: string;
  year: number;
  stream: string | null;
  colleges: MapperCollege[];
  aliases: MapperAlias[];
  /**
   * Official college code → college IDs, from earlier *verified* imports of
   * official PDFs that printed the same code (metadata.keaCollegeCode).
   */
  collegeCodeHistory?: Map<string, Set<string>>;
  /** College ID → course IDs already used by verified cutoff records. */
  courseIdHistory?: Map<string, Set<string>>;
  /** Highest plausible rank for this exam (anything above is suspicious). */
  maxPlausibleRank: number;
}

export interface CellInput {
  collegeCode: string | null;
  collegeHeading: string | null;
  courseName: string;
  category: string;
  rawValue: string;
  wrapped: boolean;
  rowIssues: Array<{ code: string; message: string; column?: string }>;
  /** Quota of the list this row belongs to (categories can be quota-specific). */
  quota?: string | null;
  /** KEA course code printed at the start of the row (2024 layout), e.g. "CS". */
  courseCode?: string | null;
}

export interface CellMapping {
  status: ImportRowStatus | 'empty';
  rank: number | null;
  rankText: string | null;
  issues: Array<{ code: string; message: string }>;
  mapping: {
    collegeId: string | null; collegeName: string | null; collegeMethod: string | null; collegeNameScore: number | null;
    courseId: string | null; courseName: string | null; branchCode: string | null; branchMethod: string | null;
    category: string | null; categoryValid: boolean;
    candidates: Array<{ id: string; name: string; reason: string }>;
  };
}

const GENERIC_NAME_WORDS = new Set([
  'COLLEGE', 'OF', 'AND', 'THE', 'ENGINEERING', 'ENGG', 'INSTITUTE', 'INSTITUTION', 'INSTITUTIONS', 'TECHNOLOGY', 'TECH',
  'SCIENCE', 'SCIENCES', 'MANAGEMENT', 'RESEARCH', 'ACADEMY', 'SCHOOL', 'CENTRE', 'CENTER', 'AUTONOMOUS', 'FOR', 'IN', 'AT',
  'UNIVERSITY', 'UNIVESITY', 'TECHNOLOGICAL', 'STUDIES', 'EDUCATION', 'GOVT', 'GOVERNMENT', 'ADVANCED', 'CAMPUS', 'DR', 'SRI', 'SHRI',
]);

const STOP_WORDS = new Set(['OF', 'AND', 'THE', 'FOR', 'IN', 'AT']);

function nameTokens(text: string): string[] {
  const words = text.toUpperCase().replace(/&/g, ' ').replace(/[^A-Z0-9 ]/g, ' ').split(/\s+/).filter(Boolean);
  // Collapse runs of single letters ("B M S" → "BMS") so initialisms match.
  const out: string[] = [];
  let run = '';
  for (const w of words) {
    if (w.length === 1) { run += w; continue; }
    if (run) { out.push(run); run = ''; }
    out.push(w);
  }
  if (run) out.push(run);
  return out;
}

function editDistanceAtMostOne(a: string, b: string): boolean {
  if (a === b) return true;
  if (Math.abs(a.length - b.length) > 1) return false;
  let i = 0; let j = 0; let edits = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) { i++; j++; continue; }
    if (++edits > 1) return false;
    if (a.length > b.length) i++;
    else if (b.length > a.length) j++;
    else { i++; j++; }
  }
  return edits + (a.length - i) + (b.length - j) <= 1;
}

/**
 * Share of the college's distinctive name words that appear in the PDF
 * heading (which also carries the address). Used only as a *guard* on a
 * code match — a low score sends the row to review; it never picks a
 * college on its own.
 */
export function collegeNameScore(collegeName: string, heading: string): number {
  const headingTokens = nameTokens(heading);
  const all = nameTokens(collegeName).filter(t => !STOP_WORDS.has(t));
  if (!all.length) return 0;
  const distinctive = all.filter(t => !GENERIC_NAME_WORDS.has(t));
  const headingSet = new Set(headingTokens);
  const headingPairs = new Set(headingTokens.slice(1).map((t, i) => headingTokens[i] + t));
  // Spelling tolerance only when the first two letters agree, so a typo
  // ("Univesity") passes but a different place ("Mangalore" / "Bangalore") does not.
  const tokenHit = (t: string) => headingSet.has(t) || headingPairs.has(t)
    || headingTokens.some(h => h.slice(0, 2) === t.slice(0, 2)
      && ((t.length >= 5 && editDistanceAtMostOne(h, t)) || (t.length >= 6 && h.startsWith(t)) || (h.length >= 6 && t.startsWith(h))));
  const ratio = (target: string[]) => {
    const hit = target.map(tokenHit);
    // "Guru Nanak" in one name vs "Gurunanak" in the other.
    for (let i = 0; i + 1 < target.length; i++) {
      if ((!hit[i] || !hit[i + 1]) && headingSet.has(target[i] + target[i + 1])) { hit[i] = true; hit[i + 1] = true; }
    }
    return hit.filter(Boolean).length / target.length;
  };
  if (!distinctive.length) return ratio(all);
  // One distinctive word, or only initials ("K.S."), is too weak on its own:
  // "K.S. School of Engineering & Management" must not pass for "K S
  // Institute of Technology", so the whole name has to agree as well.
  const weak = distinctive.length <= 1 || distinctive.every(t => t.length <= 3);
  return weak ? Math.min(ratio(distinctive), ratio(all)) : ratio(distinctive);
}

/** A code match is accepted only when MORE than half of the distinctive name words agree. */
export const COLLEGE_NAME_SCORE_THRESHOLD = 0.5;
export function nameScorePasses(score: number): boolean {
  return score > COLLEGE_NAME_SCORE_THRESHOLD;
}

export const UG_ENGINEERING_DEGREE = /^(B\.?\s*E\.?|B\.?\s*Tech\.?|B\.E\.?\s*\/\s*B\.?\s*Tech\.?)$/i;
const B_TECH_DEGREE = /B\.?\s*Tech/i;

/**
 * Non-engineering programmes, by the names KEA prints and the names college
 * course records use. Matching is exact on these names (spacing and
 * punctuation ignored); lateral-entry variants are deliberately absent, so
 * a regular "B-Pharma" list never lands on a lateral-entry course.
 */
const MEDICAL_COURSES: Record<string, string[]> = {
  MBBS: ['MBBS', 'M.B.B.S', 'Bachelor of Medicine, Bachelor of Surgery', 'Bachelor of Medicine and Bachelor of Surgery'], BDS: ['BDS', 'B.D.S', 'Bachelor of Dental Surgery'],
  BAMS: ['BAMS', 'Bachelor of Ayurvedic Medicine and Surgery'], BHMS: ['BHMS', 'Bachelor of Homoeopathic Medicine and Surgery', 'Bachelor of Homeopathic Medicine and Surgery'],
  BUMS: ['BUMS', 'Bachelor of Unani Medicine and Surgery'], BNYS: ['BNYS', 'BNYS-Priv', 'B.N.Y.S', 'Bachelor of Naturopathy and Yogic Sciences'],
  'B.Pharm': ['B-Pharma', 'B Pharma', 'B.Pharma', 'B.Pharm', 'B Pharm', 'Bachelor of Pharmacy'],
  'Pharma-D': ['Pharma-D', 'Pharm-D', 'Pharm.D', 'Doctor of Pharmacy'],
  // KEA B.Sc AHS lists abbreviate programme names; each entry pairs KEA's
  // abbreviation with the same programme's full name, word for word. Names
  // that could mean two programmes (KEA's "Imaging Tech." vs a college's
  // "Radiology & Imaging Technology") or a different degree ("B. Occupational
  // Therapy" vs "BSc Occupational Therapy"), and "(Hons)" variants, are left out.
  'B.Sc Medical Laboratory Technology': ['B.Sc Medical Lab. Tech.', 'BSc Medical Laboratory Technology'],
  'B.Sc Anaesthesia and Operation Theatre Technology': ['B.Sc Anaest, Oper.Theater', 'BSc Anaesthesia & Operation Theatre Technology', 'BSc Anaesthesia and Operation Theatre Technology'],
  'B.Sc Medical Imaging Technology': ['B.Sc Imaging Tech.', 'BSc Medical Imaging Technology'],
  'B.Sc Renal Dialysis Technology': ['B.Sc Renal dialysis Tech.', 'BSc Renal Dialysis Technology'],
  'B.Sc Cardiac Care Technology': ['B.Sc Cardiac Care Tech.', 'BSc Cardiac Care Technology'],
  'B.Sc Optometry': ['B.Sc Optometry', 'BSc Optometry'],
  'B.Sc Emergency and Trauma Care Technology': ['B.Sc Emerg. Trauma Tech.', 'BSc Emergency & Trauma Care Technology'],
  'B.Sc Respiratory Care Technology': ['B.Sc Resp. Care Tech.', 'BSc Respiratory Care Technology'],
  'B.Sc Perfusion Technology': ['B.Sc Perfusion Tech.', 'BSc Perfusion Technology'],
  'B.Sc Neuroscience Technology': ['B.Sc Neuro Science Tech.', 'BSc Neuro Science Technology', 'BSc Neuroscience Technology'],
  'B.Sc Radiotherapy Technology': ['B.Sc Radiotherapy', 'BSc Radiotherapy Technology', 'BSc Radio Therapy Technology'],
  'B.Sc Hospital Administration': ['B.Sc Hosp. Admin', 'BSc Hospital Administration'],
  BPT: ['Bachelor of Physiotherapy', 'BPT', 'B.P.T'],
  'B.Arch': ['ARCHITECTURE', 'B.Arch', 'B. Arch', 'Bachelor of Architecture'],
  // KEA's nursing lists print one row for government seats and one for private
  // seats; their categories differ (GMP / OPN sit in the private row), as in the
  // engineering lists where both appear on one course row. A category printed in
  // both rows for one college is caught by the in-PDF duplicate check.
  // KEA 2024 prints "BSC NURSING" + "GOVT" (same key as "BS.c Nursing Govt") and, in its private list, "BSC NURSING" + "Priv".
  'B.Sc Nursing': ['BS.c Nursing Govt', 'BS.c Nursing Private', 'BSC NURSING Priv', 'B.Sc Nursing', 'B.Sc. Nursing', 'BSc Nursing', 'Bachelor of Science in Nursing'],
  'B.V.Sc & A.H': ['B.V.Sc and A.H', 'B.V.Sc & A.H', 'B.V.Sc. & A.H.', 'BVSc & AH', 'Bachelor of Veterinary Science and Animal Husbandry'],
  // Farm-science degrees. Keys start with the College Prediction degree hint
  // ("B.Sc Agriculture"). Forestry records in this catalogue sometimes drop
  // "(Hons)"; the colleges concerned offer a single forestry degree.
  'B.Sc Agriculture': ['B.Sc.(Hons) Agriculture', 'B.Sc. (Hons.) Agriculture'],
  'B.Sc Horticulture': ['B.Sc.(Hons) Horticulture', 'B.Sc. (Hons.) Horticulture'],
  'B.Sc Sericulture': ['B.Sc.(Hons) Sericulture', 'B.Sc. (Hons.) Sericulture'],
  'B.Sc Community Science': ['B.Sc.(Hons) Community Science', 'B.Sc. (Hons.) Community Science'],
  'B.Sc Forestry': ['B.Sc.(Hons) Forestry', 'B.Sc. (Hons.) Forestry', 'B.Sc. Forestry'],
};

/** KEA 2024 engineering-list codes that are not engineering programmes. */
const PRINTED_PROGRAMME_CODES: Record<string, string> = { AR: 'B.Arch' };

function medicalCode(name: string): string | null {
  const key = branchKey(name);
  for (const [code, names] of Object.entries(MEDICAL_COURSES)) if (names.some(n => branchKey(n) === key)) return code;
  return null;
}

function parseRank(raw: string): { value: number | null; problem: string | null } {
  const text = raw.trim();
  if (text === '--' || text === '-' || text === '') return { value: null, problem: null };
  if (!/^\d+(\.\d+)?$/.test(text)) return { value: null, problem: `"${raw}" is not a number.` };
  const value = Number(text);
  if (!Number.isFinite(value) || value <= 0) return { value: null, problem: `"${raw}" is not a positive rank.` };
  return { value, problem: null };
}

export class CutoffRowMapper {
  private readonly byPrimaryCode = new Map<string, MapperCollege[]>();
  private readonly byAlternateCode = new Map<string, Array<{ college: MapperCollege; examBody: string }>>();
  private readonly byId = new Map<string, MapperCollege>();
  private readonly collegeAliases = new Map<string, MapperAlias>();
  private readonly branchAliases = new Map<string, MapperAlias>();
  private readonly collegeCache = new Map<string, ReturnType<CutoffRowMapper['resolveCollegeUncached']>>();
  private readonly branchCache = new Map<string, ReturnType<CutoffRowMapper['resolveBranchUncached']>>();

  constructor(private readonly ctx: MapperContext) {
    for (const college of ctx.colleges) {
      this.byId.set(college.id, college);
      if (college.collegeId) {
        const code = college.collegeId.toUpperCase().trim();
        this.byPrimaryCode.set(code, [...(this.byPrimaryCode.get(code) ?? []), college]);
      }
      for (const alt of college.alternateAdmissionCodes ?? []) {
        const code = alt.code?.toUpperCase().trim();
        if (!code) continue;
        this.byAlternateCode.set(code, [...(this.byAlternateCode.get(code) ?? []), { college, examBody: alt.examBody ?? '' }]);
      }
    }
    for (const alias of ctx.aliases) {
      if (alias.kind === 'college') this.collegeAliases.set(alias.sourceCollegeCode.toUpperCase(), alias);
      else this.branchAliases.set(`${alias.sourceCollegeCode.toUpperCase()}|${alias.sourceNameKey}`, alias);
    }
  }

  map(cell: CellInput): CellMapping {
    const issues: Array<{ code: string; message: string }> = [];
    const mapping: CellMapping['mapping'] = {
      collegeId: null, collegeName: null, collegeMethod: null, collegeNameScore: null,
      courseId: null, courseName: null, branchCode: null, branchMethod: null,
      category: cell.category, categoryValid: false, candidates: [],
    };

    const { value, problem } = parseRank(cell.rawValue);
    if (value === null && !problem) {
      return { status: 'empty', rank: null, rankText: null, issues: [], mapping };
    }

    // College: official code first; the published name only guards the match.
    const college = this.resolveCollege(cell.collegeCode, cell.collegeHeading ?? '');
    mapping.collegeId = college.college?.id ?? null;
    mapping.collegeName = college.college?.name ?? null;
    mapping.collegeMethod = college.method;
    mapping.collegeNameScore = college.score;
    if (college.issue) issues.push(college.issue);

    // Branch: only within the matched college's own courses.
    let branchOk = false;
    if (college.college && !college.issue) {
      const branch = this.resolveBranch(college.college, cell.collegeCode ?? '', cell.courseName, cell.courseCode ?? null);
      mapping.courseId = branch.course?.courseId ?? null;
      mapping.courseName = branch.course?.name ?? null;
      mapping.branchCode = branch.code;
      mapping.branchMethod = branch.method;
      mapping.candidates = branch.candidates;
      if (branch.issue) issues.push(branch.issue);
      branchOk = !!branch.course && !branch.issue;
    } else if (college.candidates.length) {
      mapping.candidates = college.candidates;
    }

    // Category: exactly as printed, and valid for this exam's counselling.
    const category = checkCategory(this.ctx.examCode, cell.category, this.ctx.year, cell.quota);
    mapping.categoryValid = category.valid;
    if (!category.valid) issues.push({ code: 'invalid_category', message: category.reason });

    // Value checks.
    const suspicious: Array<{ code: string; message: string }> = [];
    if (problem) suspicious.push({ code: 'unreadable_value', message: problem });
    if (value !== null && value > this.ctx.maxPlausibleRank) {
      suspicious.push({ code: 'rank_out_of_range', message: `Rank ${cell.rawValue} is above the plausible maximum (${this.ctx.maxPlausibleRank}) for ${this.ctx.examCode}.` });
    }
    if (value !== null && /\.\d{3,}$/.test(cell.rawValue)) {
      suspicious.push({ code: 'unusual_precision', message: `Rank ${cell.rawValue} has more than two decimal places.` });
    }
    if (cell.wrapped) {
      suspicious.push({ code: 'wrapped_value', message: `The value wrapped onto two lines in its cell and was read as ${cell.rawValue}; confirm against the PDF.` });
    }
    for (const rowIssue of cell.rowIssues) {
      const relevant = !rowIssue.column || rowIssue.column === cell.category || ['cell_collision', 'off_grid_value', 'missing_cells', 'extra_cells'].includes(rowIssue.code);
      if (relevant) suspicious.push({ code: `row_${rowIssue.code}`, message: rowIssue.message });
    }
    issues.push(...suspicious);

    let status: ImportRowStatus;
    if (!college.college || college.issue) status = 'unmatched_college';
    else if (!branchOk) status = 'unmatched_branch';
    else if (!category.valid) status = 'unmatched_category';
    else if (suspicious.length) status = 'suspicious';
    else status = 'valid';

    return { status, rank: value, rankText: cell.rawValue.trim(), issues, mapping };
  }

  // ── College ──────────────────────────────────────────────────────────────
  private resolveCollege(code: string | null, heading: string) {
    const key = `${code}|${heading}`;
    let hit = this.collegeCache.get(key);
    if (!hit) { hit = this.resolveCollegeUncached(code, heading); this.collegeCache.set(key, hit); }
    return hit;
  }

  private resolveCollegeUncached(code: string | null, heading: string): {
    college: MapperCollege | null; method: string | null; score: number | null;
    issue: { code: string; message: string } | null; candidates: Array<{ id: string; name: string; reason: string }>;
  } {
    if (!code) return { college: null, method: null, score: null, issue: { code: 'no_college_code', message: 'The row has no college code.' }, candidates: [] };
    const upper = code.toUpperCase();

    const alias = this.collegeAliases.get(upper);
    if (alias) {
      const college = this.byId.get(alias.collegeId);
      if (college && college.status !== 'archived') {
        return { college, method: 'verified_alias', score: collegeNameScore(college.name, heading), issue: null, candidates: [] };
      }
    }

    const primary = (this.byPrimaryCode.get(upper) ?? []).filter(c => c.status !== 'archived');
    const examBody = this.ctx.examCode === 'KCET' ? 'KCET' : this.ctx.examCode;
    const alternates = (this.byAlternateCode.get(upper) ?? []).filter(a => a.college.status !== 'archived');
    const officialAlternates = alternates.filter(a => a.examBody.toUpperCase() === examBody);
    const historicalAlternates = alternates.filter(a => /historical/i.test(a.examBody) && this.ctx.examCode === 'KCET');
    const historyIds = [...(this.ctx.collegeCodeHistory?.get(upper) ?? [])];
    const fromHistory = historyIds.length === 1
      ? historyIds.map(id => this.byId.get(id)).filter((c): c is MapperCollege => !!c && c.status !== 'archived')
      : [];

    const exam = this.ctx.examCode.toLowerCase();
    const raw = [
      ...primary.map(c => ({ college: c, method: `${exam}_code` })),
      ...officialAlternates.map(a => ({ college: a.college, method: `${exam}_alternate_code` })),
      ...fromHistory.map(c => ({ college: c, method: `${exam}_code_verified_history` })),
    ];
    const candidates = [...new Map(raw.map(c => [c.college.id, c])).values()].map(c => ({
      ...c,
      score: Math.max(collegeNameScore(c.college.name, heading), ...(c.college.aliasNames ?? []).map(a => collegeNameScore(a, heading))),
    }));
    const passing = candidates.filter(c => nameScorePasses(c.score));

    if (passing.length === 1) {
      const { college, method, score } = passing[0];
      return { college, method, score, issue: null, candidates: [] };
    }
    if (passing.length > 1) {
      return {
        college: null, method: null, score: null,
        issue: { code: 'ambiguous_college_code', message: `College code ${upper} could be ${passing.length} colleges (${passing.map(c => c.college.name).join('; ')}).` },
        candidates: passing.map(c => ({ id: c.college.id, name: c.college.name, reason: c.method })),
      };
    }
    if (candidates.length) {
      const best = [...candidates].sort((a, b) => b.score - a.score)[0];
      return {
        college: best.college, method: best.method, score: best.score,
        issue: { code: 'college_name_mismatch', message: `Code ${upper} is linked to "${candidates.map(c => c.college.name).join('" / "')}" in CareerCompass, but the PDF prints "${heading.slice(0, 140)}". Confirm they are the same college before importing.` },
        candidates: candidates.map(c => ({ id: c.college.id, name: c.college.name, reason: `${c.method}; name agreement ${(c.score * 100).toFixed(0)}%` })),
      };
    }
    if (historicalAlternates.length) {
      return {
        college: null, method: null, score: null,
        issue: { code: 'historical_code_only', message: `Code ${upper} is recorded only as a historical KCET code of ${historicalAlternates.map(a => a.college.name).join('; ')}; confirm it still refers to that college.` },
        candidates: historicalAlternates.map(a => ({ id: a.college.id, name: a.college.name, reason: 'historical_code' })),
      };
    }
    return {
      college: null, method: null, score: null,
      issue: { code: 'college_not_found', message: `No CareerCompass college has ${this.ctx.examCode} code ${upper}.` },
      candidates: [],
    };
  }

  // ── Branch ───────────────────────────────────────────────────────────────
  private resolveBranch(college: MapperCollege, sourceCode: string, publishedName: string, printedCode: string | null = null) {
    const key = `${college.id}|${sourceCode}|${publishedName}|${printedCode ?? ''}`;
    let hit = this.branchCache.get(key);
    if (!hit) { hit = this.resolveBranchUncached(college, sourceCode, publishedName, printedCode); this.branchCache.set(key, hit); }
    return hit;
  }

  private resolveBranchUncached(college: MapperCollege, sourceCode: string, publishedName: string, printedCode: string | null): {
    course: { courseId: string; name: string } | null; code: string | null; method: string | null;
    issue: { code: string; message: string } | null; candidates: Array<{ id: string; name: string; reason: string }>;
  } {
    const courses = college.courses ?? [];
    // KEA 2024 rows start with the printed course code; match on the name after it.
    const printedName = printedCode && publishedName.startsWith(`${printedCode} `) ? publishedName.slice(printedCode.length + 1).trim() : publishedName;
    const printedProgramme = printedCode ? PRINTED_PROGRAMME_CODES[printedCode] ?? null : null;
    const medical = this.ctx.examCode === 'NEET' || (this.ctx.stream && this.ctx.stream !== 'Engineering') || !!printedProgramme;
    const eligible = courses.filter(c => medical ? true : UG_ENGINEERING_DEGREE.test((c.degreeType ?? '').trim()));
    const candidatesFor = () => eligible.map(c => ({ id: c.courseId, name: `${c.name}${c.degreeType ? ` (${c.degreeType})` : ''}`, reason: 'college course' }));
    const nameKey = branchKey(publishedName);

    const alias = this.branchAliases.get(`${sourceCode.toUpperCase()}|${nameKey}`);
    if (alias && alias.collegeId === college.id && alias.courseId) {
      // Either an existing course, or an official KEA course ID the admin
      // explicitly confirmed for a programme the college has no record for.
      const course = courses.find(c => c.courseId === alias.courseId) ?? { courseId: alias.courseId, name: alias.courseName ?? alias.courseId };
      const code = printedProgramme ?? (medical ? medicalCode(printedName) : printedCode ?? aliasForBranchName(splitDegreePrefix(printedName).base)?.code ?? null);
      return { course, code, method: 'verified_alias', issue: null, candidates: [] };
    }

    if (!printedName.trim()) {
      return { course: null, code: null, method: null, issue: { code: 'no_course_name', message: 'The row has no course name.' }, candidates: candidatesFor() };
    }

    if (medical) {
      // NEET cutoff grids print "BHMS-Govt" / "BAMS-Priv": the seat type is the quota, the programme is the course.
      const programmeName = printedName.replace(/\s*-\s*(GOVT|PRIV|MNG|NRI|OTHERS)\.?$/i, '');
      const code = printedProgramme ?? medicalCode(programmeName);
      const printedKey = branchKey(programmeName);
      const matches = eligible.filter(c => (code && medicalCode(c.name) === code) || (!printedProgramme && branchKey(c.name) === printedKey));
      if (matches.length === 1) return { course: matches[0], code, method: code ? 'medical_course_code' : 'exact_name', issue: null, candidates: [] };
      return {
        course: null, code, method: null,
        issue: matches.length > 1
          ? { code: 'ambiguous_branch', message: `"${publishedName}" matches ${matches.length} courses at ${college.name}.` }
          : { code: 'branch_not_found', message: `"${publishedName}" is not a course of ${college.name}.` },
        candidates: candidatesFor(),
      };
    }

    // Engineering: translate the printed name to its official KEA code, then
    // find the college's course that is the same official programme.
    const { degree, base } = splitDegreePrefix(printedName);
    // A printed KEA code is authoritative: use its programme, never a name lookup.
    const alias2: KcetBranchAlias | null = printedCode ? aliasForCode(printedCode) : aliasForBranchName(base);
    const src = printedCode ? 'printed_code' : 'official_code';
    const pool = degree === 'B.Tech' ? eligible.filter(c => B_TECH_DEGREE.test(c.degreeType ?? '')) : eligible;

    if (!alias2 && printedCode) {
      // A KEA code the alias table has no programme for (mostly per-university "B Tech in …" codes):
      // accept only the college's course keyed by that official code.
      const officialIds = new Set([`${sourceCode.toUpperCase()}-${printedCode}`, ...(college.collegeId ? [`${college.collegeId.toUpperCase()}-${printedCode}`] : [])]);
      // The course ID names the exact KEA code, so any degree is accepted (planning / design seats sit in the engineering list).
      const byId = courses.filter(c => officialIds.has(c.courseId.toUpperCase()));
      if (byId.length === 1) return { course: byId[0], code: printedCode, method: 'printed_code_course_id', issue: null, candidates: [] };
      return {
        course: null, code: printedCode, method: null,
        issue: { code: 'unverified_branch_name', message: `KEA code ${printedCode} ("${printedName}") has no verified programme mapping and ${college.name} has no course ${[...officialIds][0]}.` },
        candidates: candidatesFor(),
      };
    }

    if (alias2) {
      const code = alias2.code;
      const officialIds = new Set([`${sourceCode.toUpperCase()}-${code}`, ...(college.collegeId ? [`${college.collegeId.toUpperCase()}-${code}`] : [])]);
      const byOfficialId = (printedCode ? courses : pool).filter(c => officialIds.has(c.courseId.toUpperCase()));
      if (byOfficialId.length === 1) {
        return { course: byOfficialId[0], code, method: `${degree ? 'btech_' : ''}${src}_course_id`, issue: null, candidates: [] };
      }
      // Course ID already used by verified cutoffs from an official KEA PDF that
      // printed this code for this college (no course record exists for it).
      const historyIds = [...(this.ctx.courseIdHistory?.get(college.id) ?? [])].filter(id => officialIds.has(id.toUpperCase()));
      if (!degree && byOfficialId.length === 0 && historyIds.length === 1 && !pool.some(c => aliasForBranchName(splitDegreePrefix(c.name).base)?.code === code)) {
        return { course: { courseId: historyIds[0], name: alias2.canonicalName }, code, method: `${src}_verified_history`, issue: null, candidates: [] };
      }
      let sameProgramme = pool.filter(c => aliasForBranchName(splitDegreePrefix(c.name).base)?.code === code);
      if (sameProgramme.length > 1 && !degree) {
        const be = sameProgramme.filter(c => !B_TECH_DEGREE.test(c.degreeType ?? ''));
        if (be.length === 1) sameProgramme = be;
      }
      if (sameProgramme.length === 1) {
        return { course: sameProgramme[0], code, method: `${degree ? 'btech_' : ''}${src}_name`, issue: null, candidates: [] };
      }
      if (sameProgramme.length > 1) {
        return {
          course: null, code, method: null,
          issue: { code: 'ambiguous_branch', message: `"${publishedName}" (KEA ${code}) matches ${sameProgramme.length} courses at ${college.name}: ${sameProgramme.map(c => c.name).join('; ')}.` },
          candidates: sameProgramme.map(c => ({ id: c.courseId, name: c.name, reason: `same KEA programme ${code}` })),
        };
      }
      if (degree === 'B.Tech') {
        const beOnly = eligible.filter(c => aliasForBranchName(splitDegreePrefix(c.name).base)?.code === code);
        if (beOnly.length) {
          return {
            course: null, code, method: null,
            issue: { code: 'degree_mismatch', message: `"${publishedName}" is a B.Tech programme, but ${college.name} lists only ${beOnly.map(c => `${c.name} (${c.degreeType})`).join('; ')}.` },
            candidates: candidatesFor(),
          };
        }
      }
      return {
        course: null, code, method: null,
        issue: { code: 'branch_not_found', message: `${college.name} has no course for KEA ${code} (${alias2.canonicalName}).` },
        candidates: candidatesFor(),
      };
    }

    // No verified code alias: accept only an exact (spacing/punctuation-insensitive) name match.
    const exact = pool.filter(c => branchKey(c.name) === nameKey || (degree && branchKey(c.name) === branchKey(base)));
    if (exact.length === 1) return { course: exact[0], code: null, method: 'exact_name', issue: null, candidates: [] };
    return {
      course: null, code: null, method: null,
      issue: exact.length > 1
        ? { code: 'ambiguous_branch', message: `"${publishedName}" matches ${exact.length} courses at ${college.name}.` }
        : { code: 'unverified_branch_name', message: `"${publishedName}" has no verified KEA code mapping and no identically named course at ${college.name}.` },
      candidates: candidatesFor(),
    };
  }
}
