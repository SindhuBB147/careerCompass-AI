// Mirrors apps/api/src/modules/predictions/utils/course-matcher.util.ts —
// labels here must match the backend's option labels exactly (case-insensitive),
// since the backend resolves selections by label lookup, not by ID.

export const EXAM_OPTIONS = [
  { value: 'KCET', label: 'KCET (Karnataka CET)' },
  { value: 'COMEDK', label: 'COMEDK UGET' },
  { value: 'NEET', label: 'NEET (Medical / Dental / AYUSH)' },
] as const;

export type ExamCode = 'KCET' | 'COMEDK' | 'NEET';

export const KCET_DISCIPLINES = [
  'Engineering', 'BNYS', 'NATA (Architecture)', 'Agriculture B.Sc', 'Veterinary Science',
  'Agriculture B.Sc (Practical)', 'Veterinary (Practical)', 'B.Sc Nursing', 'B-Pharma',
  'Pharma-D', 'Lateral Entry B-Pharma',
];

/** Which KEA cutoff stream each KCET discipline is compared against (mirrors course-matcher.util.ts). */
export const KCET_DISCIPLINE_STREAM: Record<string, string> = {
  Engineering: 'Engineering', 'B-Pharma': 'Pharmacy', 'Pharma-D': 'Pharmacy', 'Lateral Entry B-Pharma': 'Pharmacy',
  BNYS: 'Naturopathy', 'NATA (Architecture)': 'Architecture', 'Agriculture B.Sc': 'Agriculture', 'Agriculture B.Sc (Practical)': 'Agriculture',
  'Veterinary Science': 'Veterinary', 'Veterinary (Practical)': 'Veterinary', 'B.Sc Nursing': 'Nursing',
};

export const KCET_ENGINEERING_COURSES = [
  'Computer Science & Engineering (CSE)',
  'Information Science & Engineering (ISE)',
  'Artificial Intelligence & Machine Learning (AI & ML)',
  'Artificial Intelligence & Data Science (AI & DS)',
  'Computer Science & Engineering – Data Science',
  'Computer Science & Engineering – Cyber Security',
  'Computer Science & Engineering – Internet of Things (IoT)',
  'Computer Science & Engineering – Artificial Intelligence',
  'Computer Engineering',
  'Electronics & Communication Engineering (ECE)',
  'Electronics & Telecommunication Engineering',
  'Electronics Engineering',
  'VLSI Design & Technology',
  'Electronics & Instrumentation Engineering',
  'Electrical & Electronics Engineering (EEE)',
  'Mechanical Engineering',
  'Civil Engineering',
  'Chemical Engineering',
  'Industrial & Production Engineering',
  'Industrial Engineering & Management',
  'Aerospace Engineering',
  'Automobile Engineering',
  'Mechatronics Engineering',
  'Robotics & Automation Engineering',
  'Biotechnology',
  'Biomedical Engineering',
  'Environmental Engineering',
  'Textile Technology',
  'Construction Technology',
  'Mining Engineering',
  'Polymer Science & Engineering',
  'Printing Technology',
];

export const KCET_CATEGORIES = ['GM', 'SC', 'ST', 'Cat-1', '2A', '2B', '3A', '3B', 'SC-A', 'SC-B', 'SC-C (80%)', 'SC-C (20%)'];

/**
 * The KEA cutoff column each KCET category option is compared against
 * (mirrors KCET_CATEGORY_BASE in prediction-engine.service.ts). SC-A … SC-C
 * are the 2026 SC sub-categories KEA publishes as S1–S4.
 */
export const KCET_CATEGORY_CODES: Record<string, string> = {
  GM: 'GM', SC: 'SCG', ST: 'STG', 'Cat-1': '1G', '2A': '2AG', '2B': '2BG', '3A': '3AG', '3B': '3BG',
  'SC-A': 'S1G', 'SC-B': 'S2G', 'SC-C (80%)': 'S3G', 'SC-C (20%)': 'S4G',
};

/** KEA 371(j) Kalyana Karnataka lists publish "H" columns ("1G" → "1H", "GM" → "GMH"); mirrors the API. */
export function kcetCodeForQuota(code: string, quota?: string | null): string {
  if (!quota || !(quota === 'Kalyana Karnataka' || quota.startsWith('Kalyana Karnataka – '))) return code;
  return code.endsWith('G') ? `${code.slice(0, -1)}H` : `${code}H`;
}

// The imported KEA cutoff files carry explicit R (rural) and K (Kannada
// medium) categories. Other horizontal reservations are not represented.
export const KCET_HORIZONTAL_RESERVATIONS = ['Rural Quota', 'Kannada Medium'];

export const COMEDK_COURSES = [
  'Computer Science & IT',
  'Artificial Intelligence & Data Science',
  'Cyber Security / Emerging Technologies',
  'Electronics & Communication',
  'Electrical',
  'Mechanical / Manufacturing / Automation',
  'Civil / Construction / Infrastructure',
  'Aerospace / Automobile / Marine',
  'Chemical / Materials',
  'Biotechnology / Biomedical',
  'Agriculture',
  'Textile',
  'Design / Planning',
];

/** Seat type present in the currently imported verified COMEDK source. */
export const COMEDK_SEAT_TYPES = ['GM', 'KKR'];

export const NEET_COURSES = [
  'MBBS', 'BDS', 'BAMS', 'BUMS', 'BHMS', 'BNYS', 'B.V.Sc & A.H',
  'B.Pharm', 'Pharma-D', 'B.Sc Nursing', 'Allied Health Sciences', 'Physiotherapy',
];

/**
 * The categories each KEA UGNEET seat type publishes (mirrors NEET_SEAT_TYPE_CATEGORIES
 * in course-matcher.util.ts). Government seats use the reservation categories, which
 * the API maps to KEA's columns ("SC" → "SCG", "Cat-1" + Rural → "1R"); private seats
 * publish GMP and OPN; NRI and management ("Others") seats one list each.
 */
export const NEET_CATEGORY_OPTIONS: Record<string, Array<{ value: string; label: string }>> = {
  Government: KCET_CATEGORIES.map(value => ({ value, label: value })),
  Private: [{ value: 'GMP', label: 'GMP – General merit (private seats)' }, { value: 'OPN', label: 'OPN – Open (private seats)' }],
  Management: [{ value: 'OTH', label: 'OTH – Others (management seats)' }],
  NRI: [{ value: 'NRI', label: 'NRI' }],
};

/** KEA publishes Rural (R) and Kannada medium (K) columns for NEET Government seats only. */
export const NEET_HORIZONTAL_RESERVATIONS = ['Rural Quota', 'Kannada Medium'];

/** 371(j) Kalyana Karnataka seats have their own KEA columns (GMH, 1RH, GMPH …). */
export const NEET_REGIONS = [
  { value: 'Rest of Karnataka', label: 'General seats' },
  { value: 'Kalyana Karnataka', label: 'Kalyana Karnataka (371(j)) seats' },
];

/** Whether KEA publishes a Kalyana Karnataka column for this seat type and category. */
export function neetHasKalyanaKarnatakaColumn(quota: string, category: string): boolean {
  return quota === 'Government' || (quota === 'Private' && category === 'GMP');
}

/** The KEA UGNEET cutoff stream each NEET course is published in (the cutoff catalogue's `stream`). */
export const NEET_COURSE_STREAM: Record<string, string> = { MBBS: 'Medical', BDS: 'Dental', BAMS: 'AYUSH', BUMS: 'AYUSH', BHMS: 'AYUSH' };

// Required by the backend to scope NEET cutoff comparisons to one counselling
// pool (see predict-colleges.dto.ts / prediction-engine.service.ts). The quota
// values are the seat types KEA prints in its UGNEET seat allotment lists
// ("MBBS-GOVT.", "BDS-PRIV.", "BAMS-MNG", "MBBS-NRI"), as stored on the cutoffs.
export const NEET_COUNSELLING_AUTHORITIES = [{ value: 'KEA', label: 'Karnataka Examinations Authority (KEA)' }];
export const NEET_QUOTAS = [
  { value: 'Government', label: 'Government seats' },
  { value: 'Private', label: 'Private seats' },
  { value: 'Management', label: 'Management seats' },
  { value: 'NRI', label: 'NRI seats' },
];

export const COLLEGE_TYPES = ['Government', 'Private', 'Autonomous', 'Deemed'];

export const PROBABILITY_COLORS: Record<string, string> = {
  'Very High': '#1B7A3D',
  High: '#2E7D46',
  Medium: '#B8860B',
  Low: '#C0622A',
  'Very Low': '#B3261E',
};
