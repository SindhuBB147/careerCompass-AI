import type { ExamCode } from './constants';

export type ProbabilityLevel = string;

export interface RankedCollegeResult {
  collegeId: string;
  collegeName: string;
  collegeImage?: string;
  nirfRank: number | null;
  naacGrade?: string | null;
  aicteApproved?: boolean | null;
  discipline: string;
  courseId: string;
  courseName: string;
  probabilityPercent: number | null;
  probabilityLevel: ProbabilityLevel;
  previousYearCutoff: number | null;
  expectedClosingRank: number | null;
  feePerYear: number | null;
  placementAverage: number | null;
  city: string;
  district?: string;
  address?: string;
  aliases?: string[];
  collegeType: string;
  hostelAvailable: boolean;
  scholarshipsCount: number;
  rationale: {
    trendingClosingRank: number;
    studentRank: number;
    confidenceLevel: string;
    horizontalReservationBonus: number;
  };
  dataStatus?: 'complete' | 'insufficient' | 'unavailable';
  evidenceStatus?: 'verified-cutoff' | 'unavailable';
  historicalCutoffs: Array<{
    year: number;
    round: number;
    phase?: number | string | null;
    category: string;
    openingRank?: number | null;
    closingRank: number;
    source?: string;
    sourceUrl?: string;
    sourceCollegeCode?: string;
    sourceBranchCode?: string;
    quota?: string | null;
    sourceFile?: string;
    sourcePage?: number;
  }>;
  branches?: Array<{
    courseId: string;
    courseName: string;
    openingRank?: number | null;
    studentRank?: number;
    probabilityPercent: number | null;
    probabilityLevel: string;
    previousYearCutoff: number | null;
    dataStatus?: 'complete' | 'insufficient' | 'unavailable';
    historicalCutoffs: RankedCollegeResult['historicalCutoffs'];
  }>;
}

export interface PredictCollegesResponse {
  results: RankedCollegeResult[];
  page: number;
  limit: number;
  totalPages: number;
  totalResults: number;
  insights: string[];
  locationCollegeDiscoveries?: number;
  /** The exact cutoff list the results were compared against (KCET). */
  cutoffBasis?: {
    examCode: string; year: number | null; round: number | null; quota: string | null; category: string;
    records: number; sourceFiles: string[];
  };
  filterDiagnostics?: {
    sourceCutoffRecords: number;
    afterPreferredCourse: number;
    afterAdditionalFilters: number;
    afterLocation: number;
    afterRankAssessment: number;
    afterUniqueCollegeGrouping: number;
    returnedOnPage: number;
    rankComparisonExcludesRecords: false;
    locationCollegeCount?: number;
    districtCollegeCount?: number;
    locationCourseCollegeCount?: number;
  };
}

export interface PredictorFilters {
  course?: string;
  search?: string;
  collegeType?: string;
  district?: string;
  minFee?: number;
  maxFee?: number;
  hostelRequired?: boolean;
  minPlacementAverage?: number;
  maxNirfRank?: number;
}

export interface PredictCollegesRequest {
  examCode: ExamCode;
  rank: number;
  category?: string;
  /** NEET-only counselling dimensions; required for NEET, exact-match against sourced cutoffs. */
  counsellingAuthority?: string;
  quota?: string;
  /** NEET: "Kalyana Karnataka" compares against KEA's 371(j) columns. */
  region?: string;
  cutoffYear?: number;
  cutoffRound?: number;
  discipline?: string;
  courseSelections?: string[];
  horizontalReservations?: string[];
  filters?: PredictorFilters;
  sortBy?: 'nirf' | 'fee_asc' | 'placement_desc' | 'rank_fit';
  page?: number;
  limit?: number;
}
