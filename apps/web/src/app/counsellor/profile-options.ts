// Option lists shared by the counsellor's profile panel and inline forms.
// Values match the API's UpdateCounsellorProfileDto and the College
// Prediction module's categories.

export const EXAMS = ['KCET', 'COMEDK', 'NEET'] as const;

export const KCET_CATEGORIES = ['GM', 'Cat-1', '2A', '2B', '3A', '3B', 'SC', 'ST'];
export const COMEDK_SEAT_TYPES = ['GM', 'KKR'];
export const NEET_CATEGORIES = ['GM', 'Cat-1', '2A', '2B', '3A', '3B', 'SC', 'ST', 'EWS'];

export function categoriesForExam(exam: string): string[] {
  if (exam === 'COMEDK') return COMEDK_SEAT_TYPES;
  if (exam === 'NEET') return NEET_CATEGORIES;
  return KCET_CATEGORIES;
}

export const BRANCH_OPTIONS = ['CSE', 'ISE', 'AI & ML', 'AI & DS', 'CSE (Data Science)', 'ECE', 'EEE', 'Mechanical', 'Civil', 'Biotechnology'];

export const HORIZONTAL_RESERVATIONS = ['Rural Quota', 'Kannada Medium'];

export interface CounsellorProfile {
  exam: string | null;
  rank: number | null;
  examYear: number | null;
  category: string | null;
  horizontalReservations: string[];
  preferredBranches: string[];
  preferredLocations: string[];
  budgetMax: number | null;
  hostelRequired: boolean;
  familyIncomeAnnual: number | null;
  interests: string[];
  careerGoal: string | null;
  missing: string[];
  memoryEnabled: boolean;
}

export type CounsellorProfileUpdate = Partial<{
  exam: string;
  rank: number;
  examYear: number;
  category: string;
  horizontalReservations: string[];
  preferredBranches: string[];
  preferredLocations: string[];
  budgetMax: number;
  hostelRequired: boolean;
  familyIncomeAnnual: number;
  interests: string[];
  careerGoal: string;
}>;

/** Facts stated in chat (or found in a document) → profile update payload. */
export function profileUpdateFromStated(stated: {
  exam?: string; rank?: number; category?: string; branches?: string[]; location?: string; budgetMax?: number;
}): CounsellorProfileUpdate {
  const update: CounsellorProfileUpdate = {};
  if (stated.exam && (EXAMS as readonly string[]).includes(stated.exam)) update.exam = stated.exam;
  if (stated.rank) update.rank = stated.rank;
  if (stated.category) update.category = stated.category;
  if (stated.branches?.length) update.preferredBranches = stated.branches;
  if (stated.location) update.preferredLocations = [stated.location];
  if (stated.budgetMax) update.budgetMax = stated.budgetMax;
  return update;
}
