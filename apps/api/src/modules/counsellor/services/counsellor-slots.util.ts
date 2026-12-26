/**
 * Deterministic understanding of an AI Counsellor question: which workflow
 * it needs (college prediction, comparison, scholarships, costs, career,
 * roadmap…) and which student facts it states (exam, rank, category,
 * branches, location, budget). Pure functions, no I/O, so every rule here
 * is unit-tested and works whether or not an LLM is configured.
 *
 * Facts are resolved newest-first: the current message, then earlier user
 * messages in the same conversation, then remembered slots, then the saved
 * profile. That is what lets "what about ECE?" reuse the rank from "I got
 * 5000 in KCET" two turns earlier without asking again.
 */

export type CounsellorExam = 'KCET' | 'COMEDK' | 'NEET';

export type CounsellorIntent =
  | 'college_prediction'
  | 'alternative_branches'
  | 'college_comparison'
  | 'exam_comparison'
  | 'scholarships'
  | 'cost_estimate'
  | 'career_options'
  | 'roadmap'
  | 'general';

/** One preferred-course option, labelled exactly as the College Prediction module expects. */
export interface BranchSlot {
  /** Label from course-matcher.util's KCET/COMEDK option lists. */
  kcetLabel: string;
  comedkLabel: string;
  short: string;
}

export interface ExtractedSlots {
  exam?: CounsellorExam;
  rank?: number;
  /** Category as the College Prediction engine takes it: GM, SC, ST, Cat-1, 2A… (KCET) or GM/KKR (COMEDK). */
  category?: string;
  /** KCET horizontal reservation encoded in a code like 2AR / GMK. */
  horizontalReservation?: 'Rural Quota' | 'Kannada Medium';
  branches: BranchSlot[];
  location?: string;
  budgetMax?: number;
  cutoffRound?: number;
  cutoffYear?: number;
  hostelRequired?: boolean;
}

export interface ResolvedSlots extends ExtractedSlots {
  /** Where each fact came from, for the explanation shown to the student. */
  sources: Partial<Record<keyof ExtractedSlots, 'message' | 'conversation' | 'memory' | 'profile'>>;
}

// ── Branches ────────────────────────────────────────────────────────────────

const BRANCHES: Array<{ pattern: RegExp } & BranchSlot> = [
  { pattern: /\b(ai\s*(&|and)?\s*ml|aiml|artificial intelligence (&|and) machine learning|machine learning)\b/i, kcetLabel: 'Artificial Intelligence & Machine Learning (AI & ML)', comedkLabel: 'Artificial Intelligence & Data Science', short: 'AI & ML' },
  { pattern: /\b(ai\s*(&|and)?\s*ds|aids|artificial intelligence (&|and) data science)\b/i, kcetLabel: 'Artificial Intelligence & Data Science (AI & DS)', comedkLabel: 'Artificial Intelligence & Data Science', short: 'AI & DS' },
  { pattern: /\b(data science|cse\s*\(?ds\)?)\b/i, kcetLabel: 'Computer Science & Engineering – Data Science', comedkLabel: 'Artificial Intelligence & Data Science', short: 'CSE (Data Science)' },
  { pattern: /\b(cyber\s*security)\b/i, kcetLabel: 'Computer Science & Engineering – Cyber Security', comedkLabel: 'Cyber Security / Emerging Technologies', short: 'CSE (Cyber Security)' },
  { pattern: /\b(cse|cs|computer science|computer engineering|comp sci)\b/i, kcetLabel: 'Computer Science & Engineering (CSE)', comedkLabel: 'Computer Science & IT', short: 'CSE' },
  { pattern: /\b(ise|is|information science|information technology|\bit\b branch)\b/i, kcetLabel: 'Information Science & Engineering (ISE)', comedkLabel: 'Computer Science & IT', short: 'ISE' },
  { pattern: /\b(eee|ee|electrical(?:\s*(?:and|&)\s*electronics)?)\b/i, kcetLabel: 'Electrical & Electronics Engineering (EEE)', comedkLabel: 'Electrical', short: 'EEE' },
  { pattern: /\b(ece|ec|electronics (and|&) communication|electronics)\b/i, kcetLabel: 'Electronics & Communication Engineering (ECE)', comedkLabel: 'Electronics & Communication', short: 'ECE' },
  { pattern: /\b(mech|mechanical|me)\b/i, kcetLabel: 'Mechanical Engineering', comedkLabel: 'Mechanical / Manufacturing / Automation', short: 'Mechanical' },
  { pattern: /\bcivil\b/i, kcetLabel: 'Civil Engineering', comedkLabel: 'Civil / Construction / Infrastructure', short: 'Civil' },
  { pattern: /\b(biotech|biotechnology)\b/i, kcetLabel: 'Biotechnology', comedkLabel: 'Biotechnology / Biomedical', short: 'Biotechnology' },
  { pattern: /\b(aero|aerospace|aeronautical)\b/i, kcetLabel: 'Aerospace Engineering', comedkLabel: 'Aerospace / Automobile / Marine', short: 'Aerospace' },
  { pattern: /\bchemical\b/i, kcetLabel: 'Chemical Engineering', comedkLabel: 'Chemical / Materials', short: 'Chemical' },
  { pattern: /\b(robotics)\b/i, kcetLabel: 'Robotics & Automation Engineering', comedkLabel: 'Mechanical / Manufacturing / Automation', short: 'Robotics' },
];

/** Related branches to suggest when the student's first choice is out of reach. */
export const ALTERNATIVE_BRANCHES: Record<string, string[]> = {
  CSE: ['ISE', 'AI & ML', 'AI & DS', 'CSE (Data Science)', 'ECE'],
  ISE: ['CSE', 'AI & ML', 'AI & DS', 'ECE'],
  'AI & ML': ['AI & DS', 'CSE (Data Science)', 'ISE', 'CSE'],
  'AI & DS': ['AI & ML', 'CSE (Data Science)', 'ISE'],
  ECE: ['EEE', 'ISE', 'AI & ML'],
  EEE: ['ECE', 'Mechanical'],
  Mechanical: ['Robotics', 'Aerospace', 'Civil'],
  Civil: ['Mechanical', 'Chemical'],
};

export const MAJOR_BRANCHES = ['CSE', 'ISE', 'AI & ML', 'ECE', 'EEE', 'Mechanical', 'Civil'];

export function branchByShort(short: string): BranchSlot | undefined {
  const hit = BRANCHES.find(b => b.short.toLowerCase() === short.toLowerCase());
  return hit ? { kcetLabel: hit.kcetLabel, comedkLabel: hit.comedkLabel, short: hit.short } : undefined;
}

export function extractBranches(text: string): BranchSlot[] {
  const found: BranchSlot[] = [];
  // Mask matched spans so "computer science & engineering – data science"
  // yields Data Science only, not also CSE.
  let rest = ` ${text} `;
  for (const b of BRANCHES) {
    const global = new RegExp(b.pattern.source, 'gi');
    // Bare two-letter codes ("is", "me", "it", "ee", "ec", "cs") are common
    // words; they count only when typed in upper case.
    const hits = [...rest.matchAll(global)].filter(m => m[0].length > 2 || m[0] === m[0].toUpperCase());
    if (!hits.length) continue;
    found.push({ kcetLabel: b.kcetLabel, comedkLabel: b.comedkLabel, short: b.short });
    for (const m of hits) rest = rest.replace(m[0], ' ');
  }
  return found;
}

/** Maps free-text profile course names ("CSE", "Computer Science Engineering") to branch slots. */
export function branchesFromProfile(courses: string[] | undefined): BranchSlot[] {
  const out: BranchSlot[] = [];
  for (const c of courses ?? []) {
    for (const b of extractBranches(c.length <= 3 ? c.toUpperCase() : c)) {
      if (!out.some(o => o.short === b.short)) out.push(b);
    }
  }
  return out;
}

// ── Exam / category / rank ──────────────────────────────────────────────────

export function extractExam(text: string): CounsellorExam | undefined {
  const named: CounsellorExam[] = [];
  if (/\bcomedk\b/i.test(text)) named.push('COMEDK');
  if (/\bneet\b/i.test(text)) named.push('NEET');
  if (/\b(kcet|kea|k-cet|cet)\b/i.test(text)) named.push('KCET');
  // "KCET vs COMEDK" names two exams: it doesn't tell us which one the student took.
  return named.length === 1 ? named[0] : undefined;
}

const KCET_CODE_TO_CATEGORY: Record<string, string> = {
  GM: 'GM', '1': 'Cat-1', '2A': '2A', '2B': '2B', '3A': '3A', '3B': '3B', SC: 'SC', ST: 'ST',
};

/**
 * Reservation category as the College Prediction engine accepts it. Handles
 * cutoff-list codes (2AG, 3BR, GMK, SCG), profile labels (Cat-1, 2A) and
 * plain words ("general merit", "SC"). "KKR" is the COMEDK seat type.
 */
export function extractCategory(text: string): { category: string; horizontal?: ExtractedSlots['horizontalReservation'] } | undefined {
  if (/\b(kkr|hyderabad[- ]karnataka|kalyana karnataka)\b/i.test(text)) return { category: 'KKR' };
  const code = text.match(/(?:^|[^a-z0-9])(GM|1|2A|2B|3A|3B|SC|ST)([GKR])(?=[^a-z0-9]|$)/i);
  if (code) {
    const base = KCET_CODE_TO_CATEGORY[code[1].toUpperCase()];
    const suffix = code[2].toUpperCase();
    return { category: base, horizontal: suffix === 'R' ? 'Rural Quota' : suffix === 'K' ? 'Kannada Medium' : undefined };
  }
  if (/\b(general merit|general category|gm category|\bgm\b|general|open category)\b/i.test(text)) return { category: 'GM' };
  if (/\bcat(egory)?[\s-]*(1|i|one)\b/i.test(text)) return { category: 'Cat-1' };
  const ab = text.match(/\b(?:cat(?:egory)?[\s-]*)?([23])\s*([ab])\b/i);
  if (ab) return { category: `${ab[1]}${ab[2].toUpperCase()}` };
  // Case-sensitive so "st." or "sc" inside words never match.
  if (/\bSC\b/.test(text) || /\bscheduled caste\b/i.test(text)) return { category: 'SC' };
  if (/\bST\b/.test(text) || /\bscheduled tribe\b/i.test(text)) return { category: 'ST' };
  if (/\bobc\b/i.test(text)) return undefined; // OBC has no single KCET code — ask instead of guessing.
  return undefined;
}

function parseNumber(raw: string): number | undefined {
  const cleaned = raw.toLowerCase().replace(/[,\s]/g, '');
  const k = cleaned.match(/^(\d+(?:\.\d+)?)k$/);
  const lakh = cleaned.match(/^(\d+(?:\.\d+)?)(l|lakh|lakhs|lac)$/);
  const value = k ? Number(k[1]) * 1000 : lakh ? Number(lakh[1]) * 100000 : Number(cleaned);
  return Number.isFinite(value) && value > 0 ? Math.round(value) : undefined;
}

const NUM = String.raw`(\d{1,3}(?:,\d{2,3})+|\d+(?:\.\d+)?\s?k\b|\d{1,7})`;

/**
 * The student's exam rank. Only numbers tied to the word "rank" (or "got N
 * in KCET") count, so years, fees and percentages are never mistaken for
 * a rank.
 */
export function extractRank(text: string): number | undefined {
  const t = text.replace(/ /g, ' ');
  const patterns = [
    new RegExp(String.raw`\brank(?:ed)?\s*(?:is|was|of|=|:|-|around|about|near|approx\.?)?\s*(?:#|no\.?\s*)?${NUM}`, 'i'),
    new RegExp(String.raw`${NUM}\s*(?:st|nd|rd|th)?\s*(?:rank|ranker)\b`, 'i'),
    new RegExp(String.raw`\b(?:got|scored|secured|have|has|with)\s+(?:a\s+)?${NUM}\s+(?:in|on|at)\s+(?:the\s+)?(?:kcet|comedk|neet|cet)\b`, 'i'),
    new RegExp(String.raw`\b(?:kcet|comedk|neet|cet)\s*(?:rank)?\s*(?:is|was|of|:|-)?\s*${NUM}\b(?!\s*(?:%|percent|marks|lpa|lakh|l\b|rs|₹))`, 'i'),
  ];
  for (const re of patterns) {
    const m = t.match(re);
    if (!m) continue;
    const n = parseNumber(m[1]);
    // A four-digit year next to the exam name ("KCET 2023") isn't a rank.
    if (n && /^(19|20)\d{2}$/.test(m[1].trim()) && !/rank/i.test(m[0])) continue;
    if (n && n <= 2_000_000) return n;
  }
  return undefined;
}

export function extractRound(text: string): number | undefined {
  const m = text.match(/\bround\s*([1-4])\b|\b(first|second|third|1st|2nd|3rd)\s+round\b/i);
  if (!m) return undefined;
  if (m[1]) return Number(m[1]);
  return { first: 1, '1st': 1, second: 2, '2nd': 2, third: 3, '3rd': 3 }[m[2].toLowerCase() as 'first'];
}

export function extractYear(text: string): number | undefined {
  const m = text.match(/\b(20[12]\d)\b(?=[^%]*?(cutoff|round|data|year|list|kcet|comedk|neet))/i) ?? text.match(/\b(?:cutoff|year)\s*(20[12]\d)\b/i);
  return m ? Number(m[1]) : undefined;
}

/** "under 2 lakh", "budget 150000", "₹1.5L per year". Returns rupees per year. */
export function extractBudget(text: string): number | undefined {
  const m = text.match(/(?:budget|under|below|within|less than|upto|up to|max(?:imum)?|afford)\s*(?:of|is|:)?\s*(?:rs\.?|inr|₹)?\s*(\d+(?:\.\d+)?\s?(?:k|l|lakh|lakhs|lac)?|\d{1,3}(?:,\d{2,3})+)/i);
  if (!m) return undefined;
  const value = parseNumber(m[1]);
  // "under 5000 rank" is a rank, not a budget; real annual budgets are ≥ ₹10k.
  return value && value >= 10_000 ? value : undefined;
}

// ── Location ────────────────────────────────────────────────────────────────

const LOCATION_ALIASES: Array<[RegExp, string]> = [
  [/\b(bangalore|bengaluru|blr)\b/i, 'Bengaluru'],
  [/\b(mysore|mysuru)\b/i, 'Mysuru'],
  [/\b(mangalore|mangaluru|dakshina kannada)\b/i, 'Mangaluru'],
  [/\b(hubli|hubballi|dharwad)\b/i, 'Dharwad'],
  [/\b(belgaum|belagavi)\b/i, 'Belagavi'],
  [/\b(tumkur|tumakuru)\b/i, 'Tumakuru'],
  [/\b(davangere|davanagere)\b/i, 'Davanagere'],
  [/\b(shimoga|shivamogga)\b/i, 'Shivamogga'],
  [/\b(gulbarga|kalaburagi)\b/i, 'Kalaburagi'],
  [/\b(udupi|manipal)\b/i, 'Udupi'],
  [/\b(hassan)\b/i, 'Hassan'],
  [/\b(mandya)\b/i, 'Mandya'],
  [/\b(bidar)\b/i, 'Bidar'],
  [/\b(ballari|bellary)\b/i, 'Ballari'],
];

export function extractLocation(text: string): string | undefined {
  for (const [re, canonical] of LOCATION_ALIASES) if (re.test(text)) return canonical;
  return undefined;
}

/** Same aliasing, applied to college city/district values when filtering results. */
export function locationMatches(location: string, ...fields: Array<string | undefined | null>): boolean {
  const canonical = extractLocation(location) ?? location;
  return fields.some(f => {
    if (!f) return false;
    const fieldCanonical = extractLocation(f);
    return fieldCanonical ? fieldCanonical === canonical : f.toLowerCase().includes(canonical.toLowerCase());
  });
}

// ── Intent ──────────────────────────────────────────────────────────────────

const has = (text: string, re: RegExp) => re.test(text);

export function detectIntent(text: string, slots: ExtractedSlots): CounsellorIntent {
  const t = text.toLowerCase();
  if (has(t, /\b(roadmap|road map|learning path|plan to become|how (do|can) i become|path to become|steps to become)\b/)) return 'roadmap';
  if (has(t, /\b(kcet|cet)\b.*\b(vs|versus|or|and|compare|comparison)\b.*\bcomedk\b|\bcomedk\b.*\b(vs|versus|or|and|compare|comparison)\b.*\b(kcet|cet)\b/)) return 'exam_comparison';
  const comparing = has(t, /\b(compare|comparison|vs\.?|versus|difference between|better between|which is better)\b/);
  // "CSE vs ISE" compares branches, not colleges: general guidance answers it.
  if (comparing && (slots.branches.length >= 2 || has(t, /\b(branch|branches|course|courses)\b/)) && !has(t, /\bcolleges?\b/)) return 'general';
  if (comparing) return 'college_comparison';
  if (has(t, /\bscholarship|fee waiver|financial aid|stipend|freeship\b/)) return 'scholarships';
  if (has(t, /\b(afford|cost|fees?|expense|budget|loan|emi|hostel fee|tuition|how much)\b/) && !has(t, /\b(which colleges?|suggest colleges?|colleges? (can|could|will) i)\b/)) return 'cost_estimate';
  if (has(t, /\b(alternative|instead of|if i (can ?not|cannot|don't|do not) get|backup|other branches|other courses|apart from)\b/)) return 'alternative_branches';
  if (has(t, /\b(career options?|career paths?|careers? (in|for|after)|what (job|career)s?|job opportunities|scope of|future of|career guidance|which career)\b/)) return 'career_options';
  // "Explain how I can choose an engineering college..." is general counselling
  // guidance, not a rank-vs-cutoff table lookup.
  if (has(t, /\b(explain how|how (do|can|should) i (choose|pick|select|decide|shortlist)|tips (for|to) (choosing|selecting)|guide me on choosing)\b/)) return 'general';
  // A factual historical cutoff lookup ("What was the KCET closing rank for CSE at RVCE?")
  // needs verified cutoff records, not the student's personal rank.
  const isCutoffLookup =
    has(t, /\b(cutoff|cut-off|closing rank)\b/) &&
    slots.rank === undefined &&
    !has(t, /\b(my|can i|could i|will i|safe(r|st)?|chances?|predict|shortlist|suggest|recommend|get into|admission)\b/);
  if (isCutoffLookup) return 'general';
  if (has(t, /\b(colleges?|chances?|admission|safe(r|st)?|get into|seat|cutoff|closing rank|predict|shortlist|options?)\b/) || (slots.rank !== undefined && has(t, /\b(rank|suggest|recommend|which|what|where)\b/))) return 'college_prediction';
  return 'general';
}

export function wantsComparisonOfPrevious(text: string): boolean {
  return /\b(these|those|them|above|top\s*(two|three|four|2|3|4)|first\s*(two|three|2|3)|the\s*(two|three|2|3)\s*colleges)\b/i.test(text);
}

export function requestedCount(text: string, fallback: number): number {
  const m = text.match(/\b(top|first|best)\s*(two|three|four|five|2|3|4|5)\b/i) ?? text.match(/\b(two|three|four|five|2|3|4|5)\s+colleges\b/i);
  if (!m) return fallback;
  const word = (m[2] ?? m[1]).toLowerCase();
  return ({ two: 2, three: 3, four: 4, five: 5 } as Record<string, number>)[word] ?? Number(word) ?? fallback;
}

// ── Extraction + resolution ────────────────────────────────────────────────

export function extractSlots(text: string): ExtractedSlots {
  const category = extractCategory(text);
  return {
    exam: extractExam(text),
    rank: extractRank(text),
    category: category?.category,
    horizontalReservation: category?.horizontal,
    branches: extractBranches(text),
    location: extractLocation(text),
    budgetMax: extractBudget(text),
    cutoffRound: extractRound(text),
    cutoffYear: extractYear(text),
    hostelRequired: /\b(need|want|require)s?\s+(a\s+)?hostel\b|\bhostel (is )?(required|needed|must)\b/i.test(text) ? true : undefined,
  };
}

export interface ProfileSlots {
  exam?: string;
  rank?: number;
  category?: string;
  horizontalReservations?: string[];
  preferredCourses?: string[];
  preferredLocations?: string[];
  budgetMax?: number;
  hostelRequired?: boolean;
}

export interface MemorySlotsLike {
  examCode?: string;
  category?: string;
  discipline?: string;
  city?: string;
  budgetMax?: number;
  hostelRequired?: boolean;
}

const PROFILE_CATEGORY: Record<string, string> = {
  GM: 'GM', GENERAL: 'GM', SC: 'SC', ST: 'ST', 'CAT-1': 'Cat-1', CAT1: 'Cat-1', '2A': '2A', '2B': '2B', '3A': '3A', '3B': '3B', KKR: 'KKR',
};

export function normalizeProfileCategory(value?: string): string | undefined {
  if (!value) return undefined;
  return PROFILE_CATEGORY[value.trim().toUpperCase()];
}

function normalizeExam(value?: string): CounsellorExam | undefined {
  const v = value?.toUpperCase();
  return v === 'KCET' || v === 'COMEDK' || v === 'NEET' ? v : undefined;
}

/**
 * Merges facts newest-first. `previousUserMessages` is ordered oldest →
 * newest (as stored); only the last few are scanned. Branches and location
 * come from the latest place that states any, so a new "what about ECE?"
 * replaces an earlier CSE rather than adding to it.
 */
export function resolveSlots(
  current: string,
  previousUserMessages: string[],
  memory: MemorySlotsLike | undefined,
  profile: ProfileSlots | undefined,
): ResolvedSlots {
  const resolved: ResolvedSlots = { branches: [], sources: {} };
  const layers: Array<{ slots: ExtractedSlots; source: ResolvedSlots['sources'][keyof ExtractedSlots] }> = [
    { slots: extractSlots(current), source: 'message' },
    ...previousUserMessages.slice(-8).reverse().map(m => ({ slots: extractSlots(m), source: 'conversation' as const })),
  ];

  const profileExam = normalizeExam(profile?.exam);
  const memoryCategory = normalizeProfileCategory(memory?.category);
  layers.push({
    slots: {
      exam: normalizeExam(memory?.examCode),
      category: memoryCategory,
      branches: memory?.discipline ? extractBranches(memory.discipline) : [],
      location: memory?.city ? extractLocation(memory.city) ?? memory.city : undefined,
      budgetMax: memory?.budgetMax,
      hostelRequired: memory?.hostelRequired || undefined,
    },
    source: 'memory',
  });
  const horizontal = profile?.horizontalReservations?.find(r => r === 'Rural Quota' || r === 'Kannada Medium') as ExtractedSlots['horizontalReservation'];
  layers.push({
    slots: {
      exam: profileExam,
      rank: profile?.rank && profile.rank > 0 ? profile.rank : undefined,
      category: normalizeProfileCategory(profile?.category),
      horizontalReservation: horizontal,
      branches: branchesFromProfile(profile?.preferredCourses),
      location: profile?.preferredLocations?.[0] ? extractLocation(profile.preferredLocations[0]) ?? profile.preferredLocations[0] : undefined,
      budgetMax: profile?.budgetMax,
      hostelRequired: profile?.hostelRequired || undefined,
    },
    source: 'profile',
  });

  const scalarKeys: Array<keyof Omit<ExtractedSlots, 'branches'>> = [
    'exam', 'rank', 'category', 'horizontalReservation', 'location', 'budgetMax', 'cutoffRound', 'cutoffYear', 'hostelRequired',
  ];
  for (const key of scalarKeys) {
    for (const layer of layers) {
      const value = layer.slots[key];
      if (value !== undefined) {
        (resolved as any)[key] = value;
        resolved.sources[key] = layer.source;
        break;
      }
    }
  }
  // A horizontal reservation only makes sense with the category it came with.
  if (resolved.sources.horizontalReservation && resolved.sources.category && resolved.sources.horizontalReservation !== resolved.sources.category) {
    const sameLayer = layers.find(l => l.source === resolved.sources.category && l.slots.category === resolved.category);
    resolved.horizontalReservation = sameLayer?.slots.horizontalReservation;
  }
  for (const layer of layers) {
    if (layer.slots.branches.length) {
      resolved.branches = layer.slots.branches;
      resolved.sources.branches = layer.source;
      break;
    }
  }
  // A rank belongs to the exam it was stated with ("my KCET rank is 5000",
  // or the profile's exam). Never pair it with a different exam named
  // later — a KCET rank says nothing about COMEDK cutoffs.
  if (resolved.rank !== undefined && resolved.exam) {
    const rankLayer = layers.find(l => l.slots.rank === resolved.rank && l.source === resolved.sources.rank);
    const rankExam = rankLayer?.slots.exam ?? (resolved.sources.rank === 'profile' ? profileExam : undefined);
    if (rankExam && rankExam !== resolved.exam) {
      resolved.rank = undefined;
      delete resolved.sources.rank;
    }
  }
  return resolved;
}

/** (exam, rank) pairs stated together in these messages, newest first. */
export function statedExamRanks(messages: string[]): Array<{ exam: CounsellorExam; rank: number }> {
  const out: Array<{ exam: CounsellorExam; rank: number }> = [];
  for (const m of [...messages].reverse()) {
    const s = extractSlots(m);
    if (s.exam && s.rank && !out.some(o => o.exam === s.exam)) out.push({ exam: s.exam, rank: s.rank });
  }
  return out;
}

export function formatRank(n: number): string {
  return n.toLocaleString('en-IN');
}

export function formatInr(n: number | null | undefined): string {
  if (n === null || n === undefined || !Number.isFinite(n)) return 'Not available';
  if (n >= 100000) return `₹${(n / 100000).toFixed(n % 100000 === 0 ? 0 : 2)} L`;
  return `₹${Math.round(n).toLocaleString('en-IN')}`;
}
