/**
 * Structured result cards the AI Counsellor API attaches to an answer.
 * Mirrors apps/api/src/modules/counsellor/counsellor-blocks.ts — every
 * value comes from a CareerCompass module, never from the language model.
 */

export type FitLabel = 'safer' | 'target' | 'reach' | 'outside' | 'no-data';

export interface PredictionBranchRow {
  courseName: string;
  closingRank: number | null;
  openingRank?: number | null;
  /** closingRank − studentRank. Positive means the rank was inside the historical closing rank. */
  margin: number | null;
  fit: FitLabel;
}

export interface PredictionCollegeRow {
  collegeId: string;
  collegeName: string;
  city: string;
  collegeType: string;
  nirfRank: number | null;
  feePerYear: number | null;
  placementAverage: number | null;
  bestFit: FitLabel;
  branches: PredictionBranchRow[];
}

export interface CollegePredictionsBlock {
  type: 'college_predictions';
  exam: string;
  rank: number;
  category: string;
  horizontalReservation?: string;
  year: number;
  round: number;
  branches: string[];
  location?: string;
  totalMatches: number;
  rows: PredictionCollegeRow[];
  probabilityNote: string;
  source: string;
}

export interface ComparisonCell { value: string; verified: boolean }

export interface CollegeComparisonBlock {
  type: 'college_comparison';
  colleges: Array<{ collegeId: string; collegeName: string; slug?: string }>;
  rows: Array<{ label: string; cells: ComparisonCell[] }>;
  highlights: string[];
  source: string;
}

export interface ScholarshipItem {
  id: string;
  slug?: string;
  name: string;
  provider: string;
  award: string;
  deadline: string | null;
  daysLeft: number | null;
  verdict: string;
  passed: string[];
  failed: string[];
  unknown: string[];
  incomeLimit: number | null;
  categories: string[];
  documents: string[];
  applyUrl: string | null;
}

export interface ScholarshipsBlock {
  type: 'scholarships';
  items: ScholarshipItem[];
  missingProfile: string[];
  source: string;
}

export interface CostLine { label: string; amount: number; source: 'verified' | 'estimated' }

export interface CostEstimateBlock {
  type: 'cost_estimate';
  collegeId: string;
  collegeName: string;
  courseName: string;
  durationYears: number;
  hostelIncluded: boolean;
  firstYear: CostLine[];
  totalProgramCost: number;
  scholarshipSavings: number;
  netCost: number;
  loanAmountNeeded: number;
  estimatedEmi: number;
  budgetMax?: number;
  withinBudget?: boolean;
  source: string;
}

export interface RoadmapMilestoneItem {
  title: string;
  category: string;
  estimatedWeeks: number;
  status: string;
  skills: string[];
  certifications: string[];
  projects: string[];
}

export interface RoadmapBlock {
  type: 'roadmap';
  careerId: string;
  careerName: string;
  completionPercent: number;
  totalMilestones: number;
  phases: Array<{ label: string; milestones: RoadmapMilestoneItem[]; moreCount: number }>;
  saved: boolean;
}

export interface CareerOptionsBlock {
  type: 'career_options';
  basis: string;
  careers: Array<{ careerId: string; name: string; category: string; description: string; tags: string[] }>;
}

export interface ExamOverviewBlock {
  type: 'exam_overview';
  rows: Array<{ exam: string; years: string; rounds: string; records: number; colleges: number; categories: string; studentRank?: number; inRange?: number }>;
  source: string;
}

export interface ProfileRequestBlock {
  type: 'profile_request';
  reason: string;
  fields: Array<'exam' | 'rank' | 'category' | 'branches' | 'location' | 'budget' | 'college'>;
  /** The question to re-ask once the student fills the fields in. */
  retryQuestion: string;
  known: Record<string, string>;
}

export interface ProfileUpdateBlock {
  type: 'profile_update';
  /** Values the student stated that differ from (or are missing in) the saved profile. */
  updates: { exam?: string; rank?: number; category?: string; branches?: string[]; location?: string; budgetMax?: number };
  summary: string;
}

export interface NoticeBlock {
  type: 'notice';
  tone: 'info' | 'warning';
  title: string;
  text: string;
}

export type CounsellorBlock =
  | CollegePredictionsBlock
  | CollegeComparisonBlock
  | ScholarshipsBlock
  | CostEstimateBlock
  | RoadmapBlock
  | CareerOptionsBlock
  | ExamOverviewBlock
  | ProfileRequestBlock
  | ProfileUpdateBlock
  | NoticeBlock;

