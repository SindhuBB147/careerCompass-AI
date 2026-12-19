/**
 * Categories and quotas that each exam's counselling actually publishes.
 * Category codes are stored exactly as printed in the source PDF; this
 * registry only decides whether a printed column header is a category the
 * authority uses, so an unknown header can never be imported silently.
 */

export interface CategoryDefinition {
  code: string;
  label: string;
  /** First counselling year the code appears in (inclusive), when known. */
  validFrom?: number;
  /** Last counselling year the code appears in (inclusive), when known. */
  validTo?: number;
  /** Where the code's meaning comes from. */
  source: string;
  /** When set, the code is published only in these quota lists. */
  quotas?: string[];
  /** The code is never published in these quota lists. */
  excludedQuotas?: string[];
}

const KEA_VERTICAL: Array<[string, string]> = [
  ['1', 'Category 1'], ['2A', 'Category 2A'], ['2B', 'Category 2B'], ['3A', 'Category 3A'], ['3B', 'Category 3B'],
];
const HORIZONTAL: Array<[string, string]> = [['G', 'General'], ['K', 'Kannada medium'], ['R', 'Rural']];

function keaGroup(prefix: string, label: string, extra: Partial<CategoryDefinition> = {}): CategoryDefinition[] {
  return HORIZONTAL.map(([suffix, hLabel]) => ({ code: `${prefix}${suffix}`, label: `${label} – ${hLabel}`, source: 'KEA cutoff column', ...extra }));
}

/**
 * KEA (KCET engineering and KEA UGNEET medical) category columns. The SC
 * sub-category codes S1–S4 are defined in the footer of the official 2026
 * KEA cutoff PDFs: "S1 -> SCA, S2->SCB, S3->SCC(80%), S4->SCC(20%)".
 */
export const KEA_CATEGORIES: CategoryDefinition[] = [
  ...KEA_VERTICAL.flatMap(([prefix, label]) => keaGroup(prefix, label)),
  { code: 'GM', label: 'General Merit', source: 'KEA cutoff column' },
  { code: 'GMK', label: 'General Merit – Kannada medium', source: 'KEA cutoff column' },
  { code: 'GMR', label: 'General Merit – Rural', source: 'KEA cutoff column' },
  { code: 'GMP', label: 'GMP (as published by KEA)', source: 'KEA cutoff column' },
  { code: 'NRI', label: 'NRI (as published by KEA)', source: 'KEA cutoff column' },
  { code: 'OPN', label: 'OPN (as published by KEA)', source: 'KEA cutoff column' },
  { code: 'OTH', label: 'OTH (as published by KEA)', source: 'KEA cutoff column' },
  ...keaGroup('SC', 'Scheduled Caste'),
  ...keaGroup('S1', 'SC sub-category A (SCA)', { validFrom: 2026, source: 'KEA 2026 cutoff PDF footer: S1 -> SCA' }),
  ...keaGroup('S2', 'SC sub-category B (SCB)', { validFrom: 2026, source: 'KEA 2026 cutoff PDF footer: S2 -> SCB' }),
  ...keaGroup('S3', 'SC sub-category C, 80% (SCC)', { validFrom: 2026, source: 'KEA 2026 cutoff PDF footer: S3 -> SCC(80%)' }),
  ...keaGroup('S4', 'SC sub-category C, 20% (SCC)', { validFrom: 2026, source: 'KEA 2026 cutoff PDF footer: S4 -> SCC(20%)' }),
  ...keaGroup('ST', 'Scheduled Tribe'),
];

const KK = 'Kalyana Karnataka';
const KK_SOURCE = 'KEA 371(j) Kalyana Karnataka cutoff column';

function kkGroup(prefix: string, label: string, extra: Partial<CategoryDefinition> = {}): CategoryDefinition[] {
  return [['H', 'General'], ['KH', 'Kannada medium'], ['RH', 'Rural']].map(([suffix, hLabel]) => ({
    code: `${prefix}${suffix}`, label: `${label} – ${hLabel} (371(j) Kalyana Karnataka)`, source: KK_SOURCE, quotas: [KK], ...extra,
  }));
}

/**
 * Article 371(j) Kalyana Karnataka seat lists publish their own columns:
 * the general columns with an "H" suffix ("1G" → "1H", "1K" → "1KH",
 * "GM" → "GMH", "S1G" → "S1H"). They are valid only in that quota's lists.
 */
export const KEA_KK_CATEGORIES: CategoryDefinition[] = [
  ...KEA_VERTICAL.flatMap(([prefix, label]) => kkGroup(prefix, label)),
  { code: 'GMH', label: 'General Merit (371(j) Kalyana Karnataka)', source: KK_SOURCE, quotas: [KK] },
  { code: 'GMKH', label: 'General Merit – Kannada medium (371(j) Kalyana Karnataka)', source: KK_SOURCE, quotas: [KK] },
  { code: 'GMPH', label: 'GMP (371(j) Kalyana Karnataka, as published by KEA)', source: KK_SOURCE, quotas: [KK] },
  { code: 'GMRH', label: 'General Merit – Rural (371(j) Kalyana Karnataka)', source: KK_SOURCE, quotas: [KK] },
  ...kkGroup('SC', 'Scheduled Caste'),
  ...kkGroup('S1', 'SC sub-category A (SCA)', { validFrom: 2026 }),
  ...kkGroup('S2', 'SC sub-category B (SCB)', { validFrom: 2026 }),
  ...kkGroup('S3', 'SC sub-category C, 80% (SCC)', { validFrom: 2026 }),
  ...kkGroup('S4', 'SC sub-category C, 20% (SCC)', { validFrom: 2026 }),
  ...kkGroup('ST', 'Scheduled Tribe'),
];

const KEA_ALL = [...KEA_CATEGORIES.map(c => ({ ...c, excludedQuotas: [KK] })), ...KEA_KK_CATEGORIES];

export const EXAM_CATEGORY_REGISTRY: Record<string, CategoryDefinition[]> = {
  KCET: KEA_ALL,
  // KEA medical (UGNEET) cutoff lists use the same reservation columns.
  NEET: KEA_ALL,
  COMEDK: [
    { code: 'GM', label: 'General Merit', source: 'COMEDK seat type' },
    { code: 'KKR', label: 'Kalyana Karnataka Region', source: 'COMEDK seat type' },
  ],
};

export type CategoryCheck =
  | { valid: true; definition: CategoryDefinition }
  | { valid: false; reason: string };

export function checkCategory(examCode: string, code: string, year?: number, quota?: string | null): CategoryCheck {
  const registry = EXAM_CATEGORY_REGISTRY[examCode.toUpperCase()];
  if (!registry) return { valid: false, reason: `No category list is registered for ${examCode}.` };
  const definition = registry.find(d => d.code === code.trim());
  if (!definition) return { valid: false, reason: `"${code}" is not a ${examCode} counselling category.` };
  if (year !== undefined && definition.validFrom !== undefined && year < definition.validFrom) {
    return { valid: false, reason: `"${code}" is only used from ${definition.validFrom} (${definition.source}); this list is for ${year}.` };
  }
  if (year !== undefined && definition.validTo !== undefined && year > definition.validTo) {
    return { valid: false, reason: `"${code}" was last used in ${definition.validTo}; this list is for ${year}.` };
  }
  // A qualified quota ("Kalyana Karnataka – Agriculturist (Practical)") uses its seat type's columns.
  const inQuota = (q: string) => quota === q || !!quota?.startsWith(`${q} – `);
  // Region restrictions (H columns only in Kalyana Karnataka lists) apply to regional lists; a NEET seat-type quota
  // (Government / Private / Management / NRI) carries the region in the category code itself.
  const regional = !!quota && /^(Rest of Karnataka|Kalyana Karnataka)( – |$)/.test(quota);
  if (regional && definition.quotas && !definition.quotas.some(inQuota)) {
    return { valid: false, reason: `"${code}" is published only in ${definition.quotas.join(' / ')} lists; this list is ${quota}.` };
  }
  if (regional && definition.excludedQuotas?.some(inQuota)) {
    return { valid: false, reason: `"${code}" is not a ${quota} column; that list publishes its own codes.` };
  }
  return { valid: true, definition };
}

/** The only quota lists a category is published in (e.g. GMPH → Kalyana Karnataka), or null when unrestricted / unknown. */
export function categoryOnlyInQuotas(examCode: string, code: string): string[] | null {
  const definition = EXAM_CATEGORY_REGISTRY[examCode.toUpperCase()]?.find(d => d.code === code.trim());
  return definition?.quotas?.length ? definition.quotas : null;
}

export interface QuotaDefinition {
  value: string;
  examCodes: string[];
  patterns: RegExp[];
}

/** Seat-type text in the PDF → the quota value stored on the cutoff record. */
export const QUOTA_REGISTRY: QuotaDefinition[] = [
  { value: 'Rest of Karnataka', examCodes: ['KCET', 'NEET'], patterns: [/rest\s*of\s*karnataka/i, /^\s*RK\s*$/i] },
  { value: 'Kalyana Karnataka', examCodes: ['KCET', 'NEET'], patterns: [/(kalyana|hyderabad)[\s-]*karnataka/i, /^\s*(HK|KK)\s*$/i, /\bHK\s*region\b/i, /^\s*HYD\.?\s*KAR\.?\s*$/i] },
  // KEA's 2024 UGCET lists are titled "( GENERAL )" (columns 1G … STR) and "( HYD KAR )" (1H … STRH).
  { value: 'Rest of Karnataka', examCodes: ['KCET', 'NEET'], patterns: [/^\s*GENERAL\s*$/i] },
  // KEA UGNEET allotment lists print the seat type in the course name: "MBBS-GOVT.", "BDS-PRIV.", "BAMS-MNG", "MBBS-NRI".
  { value: 'Government', examCodes: ['NEET'], patterns: [/^\s*government(\s+seats?)?\s*$/i, /\bgovt\.?\s*seats?\b/i, /^\s*GOVT\.?\s*$/i] },
  { value: 'Private', examCodes: ['NEET'], patterns: [/^\s*private(\s+seats?)?\s*$/i, /\bpvt\.?\s*seats?\b/i, /^\s*PRIV\.?\s*$/i] },
  // KEA 2025 prints these seats as "OTHERS" (course-code letter Q, category OTH), 2026 as "MNG".
  { value: 'Management', examCodes: ['NEET'], patterns: [/^\s*management(\s+seats?)?\s*$/i, /^\s*MNG\.?\s*$/i, /^\s*OTHERS\.?\s*$/i] },
  { value: 'NRI', examCodes: ['NEET'], patterns: [/^\s*NRI\.?(\s+seats?)?\s*$/i] },
  { value: 'General', examCodes: ['COMEDK'], patterns: [/^\s*general\s*$/i] },
];

export function resolveQuota(examCode: string, seatTypeText: string | null | undefined): string | null {
  if (!seatTypeText) return null;
  const match = QUOTA_REGISTRY.find(q => q.examCodes.includes(examCode.toUpperCase()) && q.patterns.some(p => p.test(seatTypeText)));
  return match?.value ?? null;
}

export function quotasForExam(examCode: string): string[] {
  return QUOTA_REGISTRY.filter(q => q.examCodes.includes(examCode.toUpperCase())).map(q => q.value);
}
