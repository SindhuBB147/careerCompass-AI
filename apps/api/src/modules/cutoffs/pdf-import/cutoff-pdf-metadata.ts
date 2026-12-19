import { resolveQuota } from './cutoff-category-registry';

export type DetectedStream = 'Engineering' | 'Pharmacy' | 'AlliedHealth' | 'Physiotherapy' | 'Nursing' | 'Veterinary' | 'Naturopathy' | 'AgriculturalEngineering' | 'Agriculture' | 'FoodScience' | 'Medical' | 'Dental' | 'AYUSH' | 'Architecture' | 'Other';

/** UGCET streams whose cutoff lists the importer can map onto college courses. */
export const SUPPORTED_KCET_STREAMS: DetectedStream[] = ['Engineering', 'Pharmacy', 'AlliedHealth', 'Physiotherapy', 'Nursing', 'Veterinary', 'Naturopathy', 'AgriculturalEngineering', 'Agriculture', 'FoodScience', 'Architecture'];

export interface Evidence {
  page: number;
  text: string;
}

export interface DetectedField<T> {
  value: T | null;
  evidence: Evidence | null;
}

export interface DetectedPdfMetadata {
  examCode: DetectedField<'KCET' | 'COMEDK' | 'NEET'>;
  year: DetectedField<number>;
  round: DetectedField<number>;
  roundLabel: string | null;
  /**
   * Set for KEA's "(Pract.)" farm-science lists: seats under the agriculturist
   * (practical examination) quota, a separate pool from the regular lists.
   */
  quotaQualifier: string | null;
  /** Provisional / final / mock, as printed. */
  allotmentType: 'provisional' | 'final' | 'mock' | null;
  quota: DetectedField<string>;
  /**
   * KEA 2024's "Private(P), NRI(N), Others(O)" list mixes seat types by column:
   * a column published only in one quota (GMPH → Kalyana Karnataka) is stored
   * under that quota, every other column under `quota`.
   */
  quotaByCategory: boolean;
  /** "seat_allotment": a candidate-level KEA allotment list; the seat type is read per row and cutoffs are derived. */
  listType: 'cutoff' | 'seat_allotment';
  /** Seat-type text exactly as printed. */
  seatTypeText: string | null;
  counsellingAuthority: DetectedField<string>;
  stream: DetectedField<DetectedStream>;
  academicYear: string | null;
  title: string | null;
  generatedOn: string | null;
  /** Problems that block import until an admin resolves them. */
  blockers: string[];
  warnings: string[];
}

// KEA 2024 titles name the programme first and print no "FOR"; "AGRICULTURE & FARM SCIENCE" is one list for every farm-science programme.
const TITLE_2024_RE = /^(ENGINEERING|PHARMA|B\.?\s?Sc\.?\s+NURSING|NURSING|AGRICULTURE\s*&\s*FARM\s+SCIENCE|MEDICAL\s*\/\s*DENTAL|MEDICAL|DENTAL|ISMH)\s+CUT-?\s*OFF\b.*\bRANK\b/i;
const TITLE_SEAT_2024_RE = /CUT-?\s*OFF.*\(\s*(?:Practical\s*-\s*)?(GENERAL|HYD\.?\s*KAR\.?)\s*\)/i;
const TITLE_PRIVATE_2024_RE = /CUT-?\s*OFF.*\(\s*Private\s*\(P\)\s*,\s*NRI\s*\(N\)\s*,\s*Others\s*\(O\)\s*\)/i;
const PRINT_DATE_RE = /^(\d{1,2}-[A-Z]{3}-\d{2})(?:\s+\d{1,2}:\d{2}\s*[AP]M)?$/i;

const ROUND_WORDS: Record<string, number> = {
  FIRST: 1, '1ST': 1, SECOND: 2, '2ND': 2, THIRD: 3, '3RD': 3, FOURTH: 4, '4TH': 4, FIFTH: 5, '5TH': 5,
};

function find(lines: Evidence[], re: RegExp): { line: Evidence; match: RegExpMatchArray } | null {
  for (const line of lines) {
    const match = line.text.match(re);
    if (match) return { line, match };
  }
  return null;
}

/**
 * Reads exam, year, round, quota and stream from the PDF's own title block,
 * seat-type lines and footers. Nothing is inferred from the file name. When
 * a value cannot be read it is left null and reported as a blocker so the
 * admin must supply it explicitly.
 */
export function detectPdfMetadata(preamble: Evidence[], footers: Array<{ page: number; text: string; generatedOn?: string }>, seatTypes: Evidence[] = []): DetectedPdfMetadata {
  const lines = [...preamble, ...footers.map(f => ({ page: f.page, text: f.text }))];
  const blockers: string[] = [];
  const warnings: string[] = [];

  // Exam: KEA's engineering list is titled UGCET; KEA medical lists UGNEET.
  let examCode: DetectedField<'KCET' | 'COMEDK' | 'NEET'> = { value: null, evidence: null };
  const comedk = find(lines, /\bCOMEDK\b/i);
  const neet = find(lines, /\b(UG\s*NEET|NEET[-\s]?UG|NEET)\b/i);
  const cet = find(lines, /\b(UG\s*CET|KCET|CET)[-\s]?(20\d{2})\b/i) ?? find(lines, /\bUG\s*CET\b|\bKCET\b/i);
  const kea = find(lines, /KARNATAKA\s+EXAMINATIONS\s+AUTHORITY/i);
  const signals = [comedk && 'COMEDK', neet && 'NEET', cet && 'KCET'].filter(Boolean);
  if (signals.length > 1) {
    blockers.push(`The PDF mentions more than one exam (${signals.join(', ')}); confirm the exam manually.`);
  } else if (comedk) examCode = { value: 'COMEDK', evidence: comedk.line };
  else if (neet) examCode = { value: 'NEET', evidence: neet.line };
  else if (cet) examCode = { value: 'KCET', evidence: cet.line };
  else blockers.push('The exam (KCET / COMEDK / NEET) could not be read from the PDF.');

  // Stream / course type ("CUT-OFF RANKS FOR Engineering").
  let stream: DetectedField<DetectedStream> = { value: null, evidence: null };
  const forMatch = find(lines, /\bFOR\s+(Engineering|Medical\s+Record\s+Technology|Medical\s*&\s*Dental|Medical|Dental|AYUSH|Architecture|B[-.\s]?Pharma?|Pharma?[-.\s]?D|B\.?\s?Sc\.?\s*AHS|Allied\s+Health(?:\s+Sciences)?|BPO|B\.?\s?P\.?\s?T|Physiotherapy|B\.?\s?Sc\.?\s*Nursing|Nursing|Veter(?:inary)?\s*Sci(?:ence)?|Veterinary|B\.?\s?V\.?\s?Sc|Naturopathy(?:\s*&\s*Yoga)?|BNYS|Agricultural\s+Engineering|Agri\s*\(\s*B\.?\s?Sc|Agriculture|Food\s*Sci(?:ence)?)\b/i);
  if (forMatch) {
    const word = forMatch.match[1].toLowerCase();
    stream = {
      value: word.startsWith('engineering') ? 'Engineering' : /^medical\s+record/.test(word) ? 'AlliedHealth' : word.startsWith('medical') ? 'Medical' : word === 'dental' ? 'Dental'
        : word === 'ayush' ? 'AYUSH' : /pharm/.test(word) ? 'Pharmacy' : /ahs|allied|medical\s+record|^bpo$/.test(word) ? 'AlliedHealth' : /^b\.?\s?p\.?\s?t$|physio/.test(word) ? 'Physiotherapy'
        : /nursing/.test(word) ? 'Nursing' : /veter|^b\.?\s?v\.?\s?sc$/.test(word) ? 'Veterinary' : /naturopathy|^bnys$/.test(word) ? 'Naturopathy' : /^agricultural\s+engineering/.test(word) ? 'AgriculturalEngineering' : /^agriculture$|^agri\s*\(/.test(word) ? 'Agriculture' : /^food/.test(word) ? 'FoodScience' : 'Architecture',
      evidence: forMatch.line,
    };
  } else if (find(lines, TITLE_2024_RE)) {
    // KEA 2024: "ENGINEERING CUTOFF RANK OF CET-2024 …", "AGRICULTURE & FARM SCIENCE CUTOFF RANK OF UGCET-2024 …".
    const t = find(lines, TITLE_2024_RE)!;
    const word = t.match[1].toLowerCase();
    stream = {
      // "MEDICAL / DENTAL" is one list for MBBS and BDS seats (each record keeps its programme's stream); ISMH = AYUSH.
      value: word.startsWith('engineering') ? 'Engineering' : word.startsWith('pharma') ? 'Pharmacy' : /nursing/.test(word) ? 'Nursing'
        : /^medical/.test(word) ? 'Medical' : word === 'dental' ? 'Dental' : word === 'ismh' ? 'AYUSH' : 'Agriculture',
      evidence: t.line,
    };
  } else if (examCode.value === 'NEET' && find(lines, /\bUG\s*NEET\b.*?\b(MEDICAL|DENTAL|AYUSH|BAMS|BHMS|BUMS)\b/i)) {
    // "UGNEET -2026 DENTAL 1st ROUND FINAL SEAT ALLOTMENT LIST", "UGNEET -2025 BHMS 1st ROUND FINAL RESULT"
    const t = find(lines, /\bUG\s*NEET\b.*?\b(MEDICAL|DENTAL|AYUSH|BAMS|BHMS|BUMS)\b/i)!;
    const word = t.match[1].toUpperCase();
    stream = { value: word === 'DENTAL' ? 'Dental' : word === 'MEDICAL' ? 'Medical' : 'AYUSH', evidence: t.line };
  } else if (examCode.value === 'NEET' && find(lines, /^(MEDICAL|DENTAL|DENDAL|AYUSH)\b.*\bSEAT\s+ALLOTMENT\b/i)) {
    // 2024 lists name the programme on a second title line: "DENDAL (BDS) 1st ROUND SEAT ALLOTMENT LIST" (sic).
    const t = find(lines, /^(MEDICAL|DENTAL|DENDAL|AYUSH)\b.*\bSEAT\s+ALLOTMENT\b/i)!;
    const word = t.match[1].toUpperCase();
    stream = { value: word === 'AYUSH' ? 'AYUSH' : word === 'MEDICAL' ? 'Medical' : 'Dental', evidence: t.line };
  } else if (examCode.value === 'NEET') {
    const med = find(lines, /\b(MBBS|BDS|Medical)\b/i);
    if (med) stream = { value: 'Medical', evidence: med.line };
  } else if (examCode.value === 'COMEDK') {
    const eng = find(lines, /\bEngineering\b/i);
    if (eng) stream = { value: 'Engineering', evidence: eng.line };
  }
  // KEA prints its AYUSH / medical / dental cutoff lists in the UGCET template ("UGCET-2025 ALLOTMENT CUT-OFF RANKS FOR
  // AYUSH"), but these seats are allotted on NEET ranks.
  if (examCode.value === 'KCET' && stream.value && ['AYUSH', 'Medical', 'Dental'].includes(stream.value)) {
    examCode = { value: 'NEET', evidence: stream.evidence };
    warnings.push(`The title says UGCET, but KEA allots ${stream.value} seats on NEET ranks; this list is stored as NEET (title: "${stream.evidence?.text ?? ''}").`);
  }
  if (!stream.value) warnings.push('The course stream (Engineering / Medical …) is not stated in the PDF title.');
  if (examCode.value === 'KCET' && stream.value && !SUPPORTED_KCET_STREAMS.includes(stream.value)) {
    blockers.push(`KEA UGCET lists for "${stream.value}" are not supported yet; supported streams: ${SUPPORTED_KCET_STREAMS.join(', ')}.`);
  }

  // Year, from the exam title ("UGCET-2026"); cross-checked against "2026-27".
  let year: DetectedField<number> = { value: null, evidence: null };
  const yearMatch = find(lines, /\b(?:UG\s*CET|KCET|CET|UG\s*NEET|NEET(?:[-\s]?UG)?|COMEDK(?:\s*UGET)?)[-\s]*(20\d{2})\b/i);
  if (yearMatch) year = { value: Number(yearMatch.match[1]), evidence: yearMatch.line };
  const academic = find(lines, /\b(20\d{2})\s*[-–]\s*(\d{2,4})\b/);
  const academicYear = academic ? `${academic.match[1]}-${academic.match[2]}` : null;
  if (!year.value && academic) {
    year = { value: Number(academic.match[1]), evidence: academic.line };
    warnings.push(`Year taken from the academic year "${academicYear}" because the exam title has no year.`);
  }
  if (year.value && academic && Number(academic.match[1]) !== year.value) {
    blockers.push(`Exam year ${year.value} does not match academic year ${academicYear} printed on page ${academic.line.page}.`);
  }
  if (!year.value) blockers.push('The counselling year could not be read from the PDF.');

  // Round ("SECOND ROUND", "ROUND 2", "MOCK ALLOTMENT").
  let round: DetectedField<number> = { value: null, evidence: null };
  let roundLabel: string | null = null;
  const wordRound = find(lines, /\b(FIRST|SECOND|THIRD|FOURTH|FIFTH|1ST|2ND|3RD|4TH|5TH)\s+(EXTENDED\s+)?ROUND\b/i);
  const numRound = find(lines, /\bROUND\s*[-:]?\s*(\d)\b/i) ?? find(lines, /\bR(\d)\s+ALLOTMENT\b/i);
  if (wordRound) {
    round = { value: ROUND_WORDS[wordRound.match[1].toUpperCase()], evidence: wordRound.line };
    roundLabel = wordRound.match[0].replace(/\s+/g, ' ').trim();
    if (wordRound.match[2]) blockers.push(`"${roundLabel}" is an extended round; confirm which round number it should be stored as.`);
  } else if (numRound) {
    round = { value: Number(numRound.match[1]), evidence: numRound.line };
    roundLabel = numRound.match[0].trim();
  } else {
    // KEA 2024's third allotment is titled "2nd EXT ROUND" / "EXT RND ALLOTMENT": keep the printed label, but the
    // round number it is stored as must come from the admin.
    const ext = find(lines, /\b(?:\d(?:st|nd|rd|th)?\s+)?EXT(?:ENDED)?\.?\s+R(?:OU)?ND\b(?:\s+ALLOTMENT)?/i) ?? find(lines, /\bMOP\s*-?\s*UP\s+ROUND\b/i);
    if (ext) {
      roundLabel = ext.match[0].replace(/\s+/g, ' ').replace(/MOP\s*-?\s*UP/i, 'MOP-UP').trim();
      // e.g. "( KIMS NEW 100 SEAS )" (sic): a separate list within the round.
      const part = find(lines, /\(\s*([A-Z][A-Z ]*\bNEW\s+\d+\s+SEA\w*)\s*\)/i);
      if (part) roundLabel += ` (${part.match[1].replace(/\s+/g, ' ').replace(/SEAS\b/i, 'SEATS')})`;
      blockers.push(`"${roundLabel}" is an extended round; the counselling round number it should be stored as could not be read from the PDF.`);
    } else {
      blockers.push('The counselling round could not be read from the PDF.');
    }
  }
  const practical = find(lines, /CUT-?\s*OFF.*\(\s*Pract\.?\s*\)|CUT-?\s*OFF.*\bPractical\b/i);
  const quotaQualifier = practical ? 'Agriculturist (Practical)' : null;
  const mock = find(lines, /\bMOCK\b/i);
  const provisional = find(lines, /\bPROVISIONAL\b/i);
  const finalAllot = find(lines, /\bFINAL\s+(SEAT\s+)?ALLOTMENT\b/i);
  const allotmentList = !!find(lines, /SEAT\s+ALLOTMENT\s+LIST|FINAL\s+SEAT\s+ALLOTMENT\b/i);
  const allotmentType = mock ? 'mock' : finalAllot ? 'final' : provisional ? 'provisional' : null;
  if (mock) blockers.push(`This is a mock allotment list (page ${mock.line.page}); mock cutoffs are not real admission results.`);

  // Quota from the "Seat Type" line(s).
  let quota: DetectedField<string> = { value: null, evidence: null };
  let quotaByCategory = false;
  const seatLines = seatTypes.length ? seatTypes : preamble.filter(l => /^Seat\s*Type\s*:/i.test(l.text));
  const seatTypeTexts = [...new Set(seatLines.map(l => l.text.replace(/^Seat\s*Type\s*:\s*/i, '').replace(/\s*cut-?\s*off\s*ranks?\s*$/i, '').trim()))];
  let seatTypeText = seatTypeTexts[0] ?? null;
  if (seatTypeTexts.length > 1) {
    warnings.push(`The PDF has ${seatTypeTexts.length} seat-type sections (${seatTypeTexts.join(', ')}); each row keeps its own section's quota.`);
  }
  // KEA 2024 prints the seat type in the title: "( GENERAL )", "(Practical - HYD KAR )", "( Private(P), NRI(N), Others(O) )".
  const titleSeat = seatLines.length ? null : find(preamble, TITLE_SEAT_2024_RE);
  const titlePrivate = seatLines.length || titleSeat ? null : find(preamble, TITLE_PRIVATE_2024_RE);
  if (titleSeat) seatTypeText = titleSeat.match[1].replace(/\s+/g, ' ').trim();
  if (allotmentList && !seatLines.length) {
    // One row per candidate: each row's course name carries its seat type (GOVT / PRIV / MNG / NRI).
    seatTypeText = 'per candidate row (course name)';
    warnings.push('Seat allotment list: each row\'s quota is its seat type printed in the course name (GOVT / PRIV / MNG / NRI); closing ranks are derived from the allotments.');
  } else if (titlePrivate && (examCode.value === 'KCET' || examCode.value === 'NEET')) {
    seatTypeText = 'Private (P), NRI (N), Others (O)';
    quota = { value: 'Rest of Karnataka', evidence: titlePrivate.line };
    quotaByCategory = true;
    warnings.push('Private / NRI / Others list: columns published only in Kalyana Karnataka lists (GMPH) are stored under Kalyana Karnataka; every other column under Rest of Karnataka, where KEA\'s later lists print GMP, NRI and OPN.');
  } else if (seatTypeText && examCode.value) {
    const value = resolveQuota(examCode.value, seatTypeText);
    if (value) quota = { value, evidence: seatLines[0] ?? titleSeat?.line ?? null };
    else blockers.push(`Seat type "${seatTypeText}" is not a known ${examCode.value} quota.`);
  } else if (examCode.value === 'COMEDK') {
    quota = { value: 'General', evidence: null };
  } else if (examCode.value === 'NEET' && find(lines, TITLE_2024_RE)) {
    // KEA's 2023 medical / dental grids name no seat type in the title ("MEDICAL / DENTAL CUTOFF RANK OF UGNEET-2023 -
    // FIRST ROUND ALLOTMENT"): every row's course name carries it ("MBBS-GOVT.", "BDS-PRIV.") and the Kalyana Karnataka
    // columns have their own "H" codes.
    seatTypeText = 'per row (course name)';
    warnings.push('No seat type in the title: each row\'s quota is the seat type printed in its course name (GOVT / PRIV / OTHERS / NRI); Kalyana Karnataka columns keep their "H" codes.');
  } else {
    blockers.push('The seat type / quota could not be read from the PDF.');
  }

  // KEA's 2023 / 2024 medical / ISMH cutoff lists ("MEDICAL / DENTAL CUTOFF RANK OF CET-2024 ( GENERAL ) - ROUND 2 ALLOTMENT") do not
  // print the authority's name, but the template (KEA college codes, GENERAL / HYD KAR lists, KEA reservation columns) is KEA's
  // own, and NEET cutoffs are compared only within one counselling pool. KCET lists of this template keep no authority, as stored.
  const keaTemplate2024 = !kea && examCode.value === 'NEET' ? find(lines, TITLE_2024_RE) : null;
  if (keaTemplate2024) warnings.push(`The PDF does not print the counselling authority; KEA is taken from its cutoff-list format (title: "${keaTemplate2024.line.text}").`);
  // KEA's 2023 UGNEET seat allotment lists ("UG NEET -2023 MEDICAL 2nd ROUND SEAT ALLOTMENT LIST") do not print it either;
  // their template (KEA course codes such as "M001MG", the "Course_fees" and "Allotted Category" columns) is the one KEA
  // prints its name on from 2024, and only lists with KEA course codes are read as allotment lists.
  const keaAllotmentTemplate = !kea && !keaTemplate2024 && examCode.value === 'NEET' && allotmentList && find(lines, /^Course_?fees$/i)
    ? find(lines, /SEAT\s+ALLOTMENT\s+LIST/i) : null;
  if (keaAllotmentTemplate) warnings.push(`The PDF does not print the counselling authority; KEA is taken from its seat allotment list format (title: "${keaAllotmentTemplate.line.text}").`);
  const keaInferred = keaTemplate2024 ?? keaAllotmentTemplate;
  const counsellingAuthority: DetectedField<string> = kea
    ? { value: 'KEA', evidence: kea.line }
    : keaInferred ? { value: 'KEA', evidence: keaInferred.line }
      : comedk ? { value: 'COMEDK', evidence: comedk.line } : { value: null, evidence: null };

  const titleLine = find(preamble, /CUT-?\s*OFF/i);
  const generatedOn = footers.find(f => f.generatedOn)?.generatedOn ?? find(preamble, PRINT_DATE_RE)?.match[1]
    ?? find(preamble, /^\[?(\d{2}-\d{2}-\d{4})\]?$/)?.match[1] ?? find(preamble, /\[(\d{2}-\d{2}-\d{4})\]/)?.match[1] ?? null;
  // A round re-run under court orders keeps that on its label ("3rd Round (as per Hon'ble High Court orders in WP No.31934/2025)").
  const court = find(lines, /As per the Orders of Hon.?ble High Court in (WP\s*No\.?\s*[\d/]+)/i);
  if (court && roundLabel) roundLabel = `${roundLabel} (as per Hon'ble High Court orders in ${court.match[1].replace(/\s+/g, ' ')})`;

  return {
    examCode, year, round, roundLabel, quotaQualifier, allotmentType, quota, quotaByCategory, listType: allotmentList ? 'seat_allotment' : 'cutoff', seatTypeText, counsellingAuthority, stream,
    academicYear, title: titleLine?.line.text ?? null, generatedOn, blockers, warnings,
  };
}
