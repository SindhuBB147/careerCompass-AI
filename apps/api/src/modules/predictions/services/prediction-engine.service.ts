import { Injectable, HttpStatus, Inject, forwardRef } from '@nestjs/common';
import { CollegeRepository } from '../../colleges/repositories/college.repository';
import { CollegeDocument, Course } from '../../colleges/models/college.model';
import { CutoffService } from '../../cutoffs/cutoff.service';
import { CutoffDocument } from '../../cutoffs/models/cutoff.model';
import { ScholarshipService } from '../../scholarships/services/scholarship.service';
import { PredictionLocationService } from './prediction-location.service';
import { DomainException } from '../../../common/filters/domain.exception';
import { PredictCollegesDto, PredictorFiltersDto } from '../dto/predict-colleges.dto';
import {
  courseOptionsForExam, courseMatchesSelection, courseMatchesDiscipline,
  resolveDisciplineOption, allowedCategoriesForExam,
  NEET_SEAT_TYPE_CATEGORIES, NEET_HORIZONTAL_RESERVATIONS, NEET_REGIONS, NEET_KALYANA_KARNATAKA_SEAT_CATEGORIES,
  SupportedExam,
} from '../utils/course-matcher.util';
import {
  confidenceFromDataPoints,
} from '../utils/prediction-math.util';
import { districtMatches } from '../utils/district-normalizer.util';
import { assessNeetRank, matchesNeetDimensions } from '../utils/neet-assessment.util';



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
  probabilityPercent: null;
  probabilityLevel: string;
  previousYearCutoff: number | null;
  expectedClosingRank: number | null;
  feePerYear: number | null;
  placementAverage: number | null;
  city: string;
  district?: string;
  address?: string;
  aliases: string[];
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
  historicalCutoffs: Array<{ year: number; round: number; roundLabel?: string; phase?: number | string | null; category: string; openingRank?: number | null; closingRank: number; source?: string; sourceUrl?: string; sourceCollegeCode?: string; sourceBranchCode?: string; quota?: string | null; sourceFile?: string; sourcePage?: number }>;
  eligibilityStatus?: 'HISTORICALLY_ELIGIBLE' | 'HISTORICALLY_NOT_ELIGIBLE' | 'INSUFFICIENT_DATA';
  portfolioClassification?: 'SAFE' | 'TARGET' | 'DREAM' | 'OUTSIDE_HISTORICAL_RANGE' | 'INSUFFICIENT_DATA';
  rankMargin?: number | null;
  counsellingAuthority?: string;
  quota?: string;
  explanation?: string;
  dataAvailability?: { yearsAvailable: number[]; comparableRecords: boolean };
  sourceFreshness?: string;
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

export interface PredictCollegesResult {
  results: RankedCollegeResult[];
  page: number;
  limit: number;
  totalPages: number;
  totalResults: number;
  insights: string[];
  locationCollegeDiscoveries?: number;
  /** The exact cutoff list the results were compared against (KCET; NEET across the matching years and rounds). */
  cutoffBasis?: {
    examCode: string; year: number | null; round: number | null; quota: string | null; category: string;
    records: number; sourceFiles: string[];
  };
  /** Read-only COMEDK pipeline counts, used to explain empty filtered results. */
  filterDiagnostics?: {
    sourceCutoffRecords: number;
    afterPreferredCourse: number;
    afterAdditionalFilters: number;
    afterLocation: number;
    afterRankAssessment: number;
    afterUniqueCollegeGrouping: number;
    returnedOnPage: number;
    rankComparisonExcludesRecords: false;
    /** Exam-supported colleges and preferred-course colleges in the location intersection. */
    locationCollegeCount?: number;
    districtCollegeCount?: number;
    locationCourseCollegeCount?: number;
  };
}

/** A branch's admission evidence for ordering: probability (null below two comparable years), closing-rank margin, years. */
interface BranchFit { probability: number | null; margin: number | null; years: number }

interface MatchedPair {
  college: CollegeDocument;
  course: Course;
}

const CACHE_TTL_MS = 60_000;
const KCET_CATEGORY_BASE: Record<string, string> = {
  GM: 'GM', SC: 'SCG', ST: 'STG', 'CAT-1': '1G',
  '2A': '2AG', '2B': '2BG', '3A': '3AG', '3B': '3BG',
  'SC-A': 'S1G', 'SC-B': 'S2G', 'SC-C (80%)': 'S3G', 'SC-C (20%)': 'S4G',
};
const KCET_SUPPORTED_HORIZONTAL = new Set(['Rural Quota', 'Kannada Medium']);
function kcetCutoffCategory(category: string, reservations: string[] = []): string {
  const base = KCET_CATEGORY_BASE[category.trim().toUpperCase()];
  const reservation = reservations[0];
  if (reservation === 'Rural Quota') return base === 'GM' ? 'GMR' : `${base.slice(0, -1)}R`;
  if (reservation === 'Kannada Medium') return base === 'GM' ? 'GMK' : `${base.slice(0, -1)}K`;
  return base;
}

/**
 * Stream and programme of a KCET cutoff record. Imported records carry them
 * in metadata; older records without them are read from the course name
 * (all such KCET records so far are engineering).
 */
export function kcetRowStream(row: { courseName?: string; metadata?: Record<string, any> }): { stream: string; programme: string | null } {
  if (row.metadata?.stream) return { stream: row.metadata.stream, programme: row.metadata.programme ?? null };
  const name = row.courseName ?? '';
  if (/doctor of pharmacy|pharm(a)?[-.\s]?d\b/i.test(name)) return { stream: 'Pharmacy', programme: 'Pharma-D' };
  if (/pharm/i.test(name)) return { stream: 'Pharmacy', programme: /lateral/i.test(name) ? 'B.Pharm (Lateral Entry)' : 'B.Pharm' };
  return { stream: 'Engineering', programme: null };
}

/**
 * KEA's 371(j) Kalyana Karnataka lists publish their own columns: the
 * general column with an "H" suffix ("1G" → "1H", "1K" → "1KH",
 * "GM" → "GMH", "S1G" → "S1H").
 */
export function kcetCategoryForQuota(code: string, quota?: string | null): string {
  if (!quota || !(quota === 'Kalyana Karnataka' || quota.startsWith('Kalyana Karnataka – '))) return code;
  return /G$/.test(code) && code !== 'G' ? `${code.slice(0, -1)}H` : `${code}H`;
}

/**
 * The KEA UGNEET cutoff column a student is compared against. Government seats
 * use the reservation columns, with the Rural / Kannada medium variant and the
 * 371(j) Kalyana Karnataka "H" variant ("SC" → "SCG", "Cat-1" + Rural + Kalyana
 * Karnataka → "1RH"); private GMP seats in Kalyana Karnataka are "GMPH"; OPN,
 * NRI and OTH are printed as they are.
 */
export function neetCutoffCategory(quota: string, category: string, reservations: string[] = [], region?: string | null): string {
  if (quota === 'Government') return kcetCategoryForQuota(kcetCutoffCategory(category, reservations), region);
  const code = category.trim().toUpperCase();
  return quota === 'Private' && code === 'GMP' ? kcetCategoryForQuota(code, region) : code;
}

/**
 * Multi-college ranked Admission Probability Predictor. Separate from
 * (and additive to) `PredictionService`, which stays exactly as-is for the
 * single college+course 4-band path used by the AI Counsellor and the
 * choice-filling optimizer — see prediction-math.util.ts for the shared
 * pure-math extraction that keeps both paths consistent.
 */
@Injectable()
export class PredictionEngineService {
  private examCollegeCache = new Map<string, { fetchedAt: number; colleges: CollegeDocument[] }>();

  constructor(
    private readonly collegeRepo: CollegeRepository,
    private readonly cutoffService: CutoffService,
    private readonly scholarshipService: ScholarshipService,
    private readonly locationService: PredictionLocationService,
  ) {}

  async predictColleges(dto: PredictCollegesDto): Promise<PredictCollegesResult> {
    this.validateRequest(dto);

    // COMEDK has its own source-keyed cutoff path. It deliberately does not
    // consult courses.examsAccepted or the KCET category/rank logic below.
    if (dto.examCode === 'COMEDK') return this.predictComedk(dto);
    if (dto.examCode === 'KCET') return this.predictKcet(dto);

    const examCode = dto.examCode;
    const disciplineValue = 'Engineering';
    // NEET cutoffs are stored under the column KEA printed for the seat type (validated in validateRequest).
    const effectiveCategory = neetCutoffCategory(dto.quota!, dto.category!, dto.horizontalReservations, dto.region);

    const verifiedExamCutoffs = await this.cutoffService.countVerifiedCutoffs(examCode);
    const hasLocationSearch = Boolean(dto.filters?.district?.trim());
    if (verifiedExamCutoffs === 0 && !hasLocationSearch) {
      throw new DomainException(
        'INSUFFICIENT_DATA',
        `No verified ${examCode} cutoff records are available. Recommendations are disabled until official cutoff data is imported and verified.`,
        HttpStatus.UNPROCESSABLE_ENTITY,
      );
    }

    const colleges = await this.getCollegesForExam(examCode);
    const matches = this.matchCourses(colleges, examCode, disciplineValue, dto.discipline, dto.courseSelections ?? []);


    const scholarshipsCount = await this.scholarshipService.countMatchingForProfile(
      effectiveCategory,
      undefined,
      examCode,
    );

    // Bulk-fetch every verified cutoff for this exam/category once, instead of
    // one getTrend() round trip (plus its own college-existence check) per
    // matched college+course pair — the same single-query pattern already
    // used by the KCET/COMEDK paths below.
    const categoryCutoffRows = await this.cutoffService.findVerifiedCutoffs(examCode, { category: effectiveCategory });
    const cutoffsByCollegeCourse = new Map<string, CutoffDocument[]>();
    for (const row of categoryCutoffRows) {
      const key = `${row.collegeId}|${row.courseId}`;
      const bucket = cutoffsByCollegeCourse.get(key);
      if (bucket) bucket.push(row); else cutoffsByCollegeCourse.set(key, [row]);
    }

    const results: RankedCollegeResult[] = [];
    const comparedRows: CutoffDocument[] = [];
    for (const { college, course } of matches) {
      const trend = cutoffsByCollegeCourse.get(`${college.id}|${course.courseId}`) ?? [];
      // The repository already queries this category exactly. Keep this guard
      // at the prediction boundary too, so a stale or faulty repository cannot
      // leak another reservation's rank evidence into the recommendation.
      const categoryTrend = trend.filter((row: any) =>
        String(row.category).toUpperCase() === effectiveCategory.toUpperCase() &&
        matchesNeetDimensions(row, { category: effectiveCategory, counsellingAuthority: dto.counsellingAuthority!, quota: dto.quota! }) &&
        (dto.cutoffYear === undefined || row.year === dto.cutoffYear) &&
        (dto.cutoffRound === undefined || row.round === dto.cutoffRound));
      comparedRows.push(...categoryTrend);
      const historicalCutoffs = categoryTrend.map((t: any) => ({ year: t.year, round: t.round, roundLabel: t.metadata?.sourceRoundLabel, category: t.category, closingRank: t.closingRank, source: t.source, sourceUrl: t.metadata?.sourceUrl }));
      // NEET does not expose a selected counselling round in this form. For
      // rank-fit context, compare the latest verified round in each year so
      // multiple rounds in one year are not treated as independent evidence.
      const latestRoundPerYear = [...categoryTrend.reduce((byYear: Map<number, any>, row: any) => {
        const current = byYear.get(row.year);
        if (!current || row.round > current.round) byYear.set(row.year, row);
        return byYear;
      }, new Map<number, any>()).values()];
      const ranks = latestRoundPerYear.map((row: any) => row.closingRank);
      const historicalYearCount = latestRoundPerYear.length;
      const rankPosition = ranks.length === 0 ? 'insufficient' : dto.rank < Math.min(...ranks) ? 'better' : dto.rank > Math.max(...ranks) ? 'worse' : 'within';
      const evidenceLabel = historicalYearCount === 0 ? 'Insufficient cutoff data'
        : historicalYearCount < 2 ? 'Insufficient multi-year cutoff data'
        : rankPosition === 'better' ? 'Better than all observed cutoffs'
        : rankPosition === 'within' ? 'Within the observed cutoff range'
          : rankPosition === 'worse' ? 'Beyond all observed cutoffs' : 'Insufficient cutoff data';
      const confidence = confidenceFromDataPoints(historicalYearCount);

      const mostRecent = [...latestRoundPerYear].sort((a: any, b: any) => b.year - a.year)[0];
      const assessment = assessNeetRank(dto.rank, mostRecent?.closingRank);
      const latestPlacement = [...(college.placementSummary ?? [])].sort((a: any, b: any) => b.year - a.year)[0];

      results.push({
        collegeId: college.id,
        collegeName: college.name,
        collegeImage: college.bannerImage,
        nirfRank: college.accreditation?.nirfRank ?? null,
        naacGrade: college.accreditation?.naac ?? null,
        aicteApproved: college.aicteApproved ?? null,
        discipline: course.discipline || 'Engineering',
        courseId: course.courseId,
        courseName: course.name,
        probabilityPercent: null,
        probabilityLevel: evidenceLabel,
        previousYearCutoff: mostRecent?.closingRank ?? null,
        expectedClosingRank: null,
        feePerYear: course.feePerYear ?? college.feeBreakdown?.totalAnnualFee ?? null,
        placementAverage: latestPlacement?.averagePackage ?? null,
        city: college.city,
        district: college.district,
        address: college.contact?.address,
        aliases: college.aliasNames ?? [],
        collegeType: college.collegeType,
        hostelAvailable: Boolean(college.hostelInfo?.boysHostel || college.hostelInfo?.girlsHostel),
        scholarshipsCount,
        rationale: {
          trendingClosingRank: 0, studentRank: dto.rank, confidenceLevel: confidence,
          horizontalReservationBonus: 0,
        },
        dataStatus: historicalYearCount === 0 ? 'unavailable' : historicalYearCount < 2 ? 'insufficient' : 'complete',
        evidenceStatus: historicalCutoffs.length ? 'verified-cutoff' : 'unavailable',
        ...assessment,
        counsellingAuthority: dto.counsellingAuthority,
        quota: dto.quota,
        explanation: !mostRecent ? 'No historical cutoff matches the selected course, category, counselling authority and quota.'
          : dto.rank <= mostRecent.closingRank ? `Rank ${dto.rank} is within the ${mostRecent.year} closing-rank threshold of ${mostRecent.closingRank} for the matching category, authority and quota.`
            : `Rank ${dto.rank} is beyond the ${mostRecent.year} closing-rank threshold of ${mostRecent.closingRank} for the matching category, authority and quota. This is a historical comparison, not an admission guarantee.`,
        dataAvailability: { yearsAvailable: [...new Set(categoryTrend.map((row: any) => row.year))].sort((a: number, b: number) => a - b), comparableRecords: categoryTrend.length > 0 },
        sourceFreshness: mostRecent ? `Historical ${mostRecent.year} record from ${mostRecent.metadata?.sourceFile ?? 'source file unavailable'}` : 'No matching source record',
        historicalCutoffs,
      });
    }

    const discoveryResults = await this.buildLocationDiscoveryResults(dto, results, scholarshipsCount);
    const filteredBranches = this.applyFilters([...results, ...discoveryResults], dto.filters, examCode);
    const branchesByCollege = new Map<string, RankedCollegeResult[]>();
    for (const result of filteredBranches) {
      const group = branchesByCollege.get(result.collegeId) ?? [];
      if (!group.some((branch) => branch.courseId === result.courseId)) group.push(result);
      branchesByCollege.set(result.collegeId, group);
    }
    const filtered = [...branchesByCollege.values()].map((branches) => {
      const ordered = [...branches].sort((a, b) => {
        if (dto.sortBy === 'rank_fit') return this.compareHistoricalRankFit(a, b);
        const probabilityDelta = (b.probabilityPercent ?? -1) - (a.probabilityPercent ?? -1);
        return probabilityDelta || ((b.previousYearCutoff ?? 0) - dto.rank) - ((a.previousYearCutoff ?? 0) - dto.rank);
      });
      const representative = ordered[0];
      return {
        ...representative,
        branches: ordered.map((branch) => ({
          courseId: branch.courseId,
          courseName: branch.courseName,
          probabilityPercent: branch.probabilityPercent,
          probabilityLevel: branch.probabilityLevel,
          previousYearCutoff: branch.previousYearCutoff,
          dataStatus: branch.dataStatus,
          historicalCutoffs: branch.historicalCutoffs,
        })),
      };
    });
    const sorted = [
      ...this.sortResults(filtered.filter(result => result.dataStatus !== 'unavailable'), dto.sortBy),
      ...this.sortResults(filtered.filter(result => result.dataStatus === 'unavailable'), dto.sortBy),
    ];
    const insights = this.buildInsights(sorted);

    const totalResults = sorted.length;
    const totalPages = Math.max(1, Math.ceil(totalResults / dto.limit));
    const start = (dto.page - 1) * dto.limit;
    const page = sorted.slice(start, start + dto.limit);
    const locationCounts = await this.getLocationMatchCounts(dto);
    const filtersWithoutDistrict = dto.filters ? { ...dto.filters, district: undefined } : undefined;
    const afterAdditionalFilters = this.applyFilters([...results, ...discoveryResults], filtersWithoutDistrict, examCode).length;

    return {
      results: page, page: dto.page, limit: dto.limit, totalPages, totalResults, insights,
      locationCollegeDiscoveries: discoveryResults.length,
      // The KEA column the student's seat type, category, reservation and region resolved to ("SC" → "SCG").
      cutoffBasis: {
        examCode: 'NEET', year: dto.cutoffYear ?? null, round: dto.cutoffRound ?? null, quota: dto.quota ?? null, category: effectiveCategory, records: comparedRows.length,
        sourceFiles: [...new Set(comparedRows.map(row => (row as any).metadata?.sourceFile).filter((f): f is string => typeof f === 'string'))],
      },
      filterDiagnostics: {
        sourceCutoffRecords: results.reduce((count, item) => count + item.historicalCutoffs.length, 0),
        afterPreferredCourse: results.length,
        afterAdditionalFilters,
        afterLocation: filteredBranches.length,
        afterRankAssessment: filteredBranches.length,
        afterUniqueCollegeGrouping: filtered.length,
        returnedOnPage: page.length,
        rankComparisonExcludesRecords: false,
        ...locationCounts,
      },
    };
  }

  /** Build KCET recommendations from exact verified cutoff rows. The cutoff
   * catalogue is authoritative here: course.examsAccepted is incomplete for
   * some rows in the imported KEA dataset. */
  private async predictKcet(dto: PredictCollegesDto): Promise<PredictCollegesResult> {
    const category = kcetCategoryForQuota(kcetCutoffCategory(dto.category!, dto.horizontalReservations), dto.quota?.trim());
    const hasLocationSearch = Boolean(dto.filters?.district?.trim());
    const verifiedCount = await this.cutoffService.countVerifiedCutoffs('KCET');
    if (verifiedCount === 0 && !hasLocationSearch) {
      throw new DomainException('INSUFFICIENT_DATA', 'No verified KCET cutoff records are available.', HttpStatus.UNPROCESSABLE_ENTITY);
    }
    // Fetch same-category, same-round records across years for branch history.
    // The result set itself still uses the exact selected year and round.
    // Quota is matched exactly: a selected quota compares only against records
    // published for that seat type; no quota compares only against older
    // records stored without one. Lists are never mixed across quotas.
    const disciplineOption = resolveDisciplineOption(dto.discipline!);
    const discipline = disciplineOption?.disciplineValue ?? 'Engineering';
    // Each KCET stream (engineering, pharmacy …) is its own cutoff list.
    // Records stored before streams were recorded are engineering records.
    // Within a stream, the programme must match too (B.Pharm vs Pharm-D), and
    // lateral-entry options never compare against regular lists.
    const inSelectedStream = (row: { courseName?: string; quota?: string | null; metadata?: Record<string, any> }) => {
      const { stream, programme } = kcetRowStream(row);
      if (stream !== discipline) return false;
      if (discipline === 'Engineering') return true;
      // "(Practical)" disciplines compare only with the agriculturist (practical) quota lists, and vice versa.
      if (/\(practical\)/i.test(disciplineOption?.label ?? '') !== /practical/i.test(row.quota ?? '')) return false;
      const lateralOption = /lateral/i.test(disciplineOption?.label ?? '');
      if (lateralOption !== /lateral/i.test(programme ?? '')) return false;
      return !disciplineOption?.degreeTypeHint || (programme ?? '').startsWith(disciplineOption.degreeTypeHint);
    };
    const quota = dto.quota?.trim() || null;
    const sameQuota = (row: { quota?: string | null }) => quota ? row.quota === quota : (row.quota === null || row.quota === undefined);
    const historyRows = (await this.cutoffService.findVerifiedCutoffs('KCET', {
      category,
      round: dto.cutoffRound,
    })).filter(row => sameQuota(row) && inSelectedStream(row));
    const supported = historyRows.filter(row => row.category === category &&
      (dto.cutoffYear === undefined || row.year === dto.cutoffYear) &&
      (dto.cutoffRound === undefined || row.round === dto.cutoffRound));
    if (!supported.length && !hasLocationSearch) {
      throw new DomainException('INSUFFICIENT_DATA', `No verified KCET cutoff evidence is available for ${category}${dto.cutoffYear ? `, ${dto.cutoffYear}` : ''}${dto.cutoffRound ? ` Round ${dto.cutoffRound}` : ''}${quota ? `, ${quota}` : ''}. Data unavailable for this exact category, round and quota.`, HttpStatus.UNPROCESSABLE_ENTITY);
    }
    const colleges = supported.length ? await this.collegeRepo.findByIds([...new Set(supported.map(row => row.collegeId))]) : [];
    const byId = new Map(colleges.filter(c => c.isVerified !== false && c.status !== 'archived').map(c => [c.id, c]));
    const options = courseOptionsForExam('KCET');
    const chosen = dto.courseSelections ?? [];
    const scholarshipCount = await this.scholarshipService.countMatchingForProfile(category, undefined, 'KCET');
    const results: RankedCollegeResult[] = [];
    for (const row of supported) {
      const college = byId.get(row.collegeId);
      const name = row.courseName || row.branch || row.courseId;
      if (!college || (discipline === 'Engineering' && !courseMatchesSelection({ name, degreeType: '', discipline }, chosen, options))) continue;
      const rankFit = dto.rank <= row.closingRank;
      const openingRankValue = row.metadata?.openingRank;
      const openingRank = typeof openingRankValue === 'number' && Number.isFinite(openingRankValue) ? openingRankValue : null;
      const historicalCutoffs = historyRows
        .filter(history => history.collegeId === row.collegeId && history.courseId === row.courseId &&
          history.category === row.category && history.round === row.round)
        .sort((a, b) => a.year - b.year)
        .map(history => ({
          year: history.year, round: history.round, category: history.category,
          openingRank: typeof history.metadata?.openingRank === 'number' && Number.isFinite(history.metadata.openingRank) ? history.metadata.openingRank : null,
          closingRank: history.closingRank, source: history.source, sourceUrl: history.metadata?.sourceUrl,
          sourceCollegeCode: history.metadata?.keaCollegeCode, sourceBranchCode: history.metadata?.keaCourseCode,
          quota: history.quota ?? null, sourceFile: history.metadata?.sourceFile, sourcePage: history.metadata?.sourcePage,
        }));
      results.push({
        collegeId: college.id, collegeName: college.name, collegeImage: college.bannerImage,
        nirfRank: college.accreditation?.nirfRank ?? null,
        naacGrade: college.accreditation?.naac ?? null, aicteApproved: college.aicteApproved ?? null,
        discipline, courseId: row.courseId, courseName: name,
        probabilityPercent: null, probabilityLevel: rankFit ? 'Historical rank fit' : 'Outside historical closing rank',
        previousYearCutoff: row.closingRank, expectedClosingRank: null,
        feePerYear: college.feeBreakdown?.totalAnnualFee ?? null,
        placementAverage: [...(college.placementSummary ?? [])].sort((a: any,b: any) => b.year-a.year)[0]?.averagePackage ?? null,
        city: college.city ?? '', district: college.district, address: college.contact?.address, aliases: college.aliasNames ?? [],
        collegeType: college.collegeType, hostelAvailable: Boolean(college.hostelInfo?.boysHostel || college.hostelInfo?.girlsHostel),
        scholarshipsCount: scholarshipCount,
        rationale: { trendingClosingRank: 0, studentRank: dto.rank, confidenceLevel: 'historical record', horizontalReservationBonus: 0 },
        dataStatus: new Set(historicalCutoffs.map(cutoff => cutoff.year)).size >= 2 ? 'complete' : 'insufficient',
        evidenceStatus: 'verified-cutoff', historicalCutoffs,
      });
    }
    const discoveries = await this.buildLocationDiscoveryResults(dto, results, scholarshipCount);
    const filtered = this.applyFilters([...results, ...discoveries], dto.filters, 'KCET');
    const filtersWithoutDistrict = dto.filters ? { ...dto.filters, district: undefined } : undefined;
    const afterAdditionalFilters = this.applyFilters([...results, ...discoveries], filtersWithoutDistrict, 'KCET').length;
    const branchesByCollege = new Map<string, RankedCollegeResult[]>();
    for (const item of filtered) {
      const group = branchesByCollege.get(item.collegeId) ?? [];
      if (!group.some(branch => branch.courseId === item.courseId)) group.push(item);
      branchesByCollege.set(item.collegeId, group);
    }
    const collegeResults = [...branchesByCollege.values()].map(branches => {
      const ordered = [...branches].sort((a, b) =>
        (dto.sortBy === 'rank_fit' ? this.compareHistoricalRankFit(a, b) :
        ((b.previousYearCutoff ?? -1) - dto.rank) - ((a.previousYearCutoff ?? -1) - dto.rank)) ||
        a.courseName.localeCompare(b.courseName),
      );
      const representative = ordered[0];
      return {
        ...representative,
        branches: ordered.map(branch => ({
          courseId: branch.courseId,
          courseName: branch.courseName,
          openingRank: branch.historicalCutoffs.find(cutoff => cutoff.year === dto.cutoffYear && cutoff.round === dto.cutoffRound)?.openingRank ?? null,
          studentRank: dto.rank,
          probabilityPercent: branch.probabilityPercent,
          probabilityLevel: branch.probabilityLevel,
          previousYearCutoff: branch.previousYearCutoff,
          dataStatus: branch.dataStatus,
          historicalCutoffs: branch.historicalCutoffs,
        })),
      };
    });
    const sorted = this.sortResults(collegeResults, dto.sortBy);
    const start = (dto.page - 1) * dto.limit;
    const page = sorted.slice(start, start + dto.limit);
    const locationCounts = await this.getLocationMatchCounts(dto);
    return { results: page, page: dto.page, limit: dto.limit, totalPages: Math.max(1, Math.ceil(sorted.length / dto.limit)), totalResults: sorted.length,
      insights: sorted.length ? [`${sorted.filter(item => item.evidenceStatus === 'verified-cutoff').length} options have verified KCET ${category} cutoff evidence for the selected filters. Historical rank fit is not an admission guarantee.${discoveries.length ? ` ${discoveries.length} location/course discovery results have no cutoff evidence.` : ''}`] : ['No KCET college matches the selected course and filters.'],
      locationCollegeDiscoveries: discoveries.length,
      cutoffBasis: {
        examCode: 'KCET', year: dto.cutoffYear ?? null, round: dto.cutoffRound ?? null, quota, category, records: supported.length,
        sourceFiles: [...new Set(supported.map(row => row.metadata?.sourceFile).filter((f): f is string => typeof f === 'string'))],
      },
      filterDiagnostics: {
        sourceCutoffRecords: historyRows.length,
        afterPreferredCourse: results.length,
        afterAdditionalFilters,
        afterLocation: filtered.length,
        afterRankAssessment: filtered.length,
        afterUniqueCollegeGrouping: collegeResults.length,
        returnedOnPage: page.length,
        rankComparisonExcludesRecords: false,
        ...locationCounts,
      } };
  }

  private async predictComedk(dto: PredictCollegesDto): Promise<PredictCollegesResult> {
    const verifiedCount = await this.cutoffService.countVerifiedCutoffs('COMEDK');
    const hasLocationSearch = Boolean(dto.filters?.district?.trim());
    if (verifiedCount === 0 && !hasLocationSearch) {
      throw new DomainException('INSUFFICIENT_DATA', 'No verified COMEDK cutoff records are available.', HttpStatus.UNPROCESSABLE_ENTITY);
    }

    // Keep all displayed predictions pinned to the selected year/round while
    // retaining same-seat-type and same-round records for branch history.
    const historyRows = await this.cutoffService.findVerifiedCutoffs('COMEDK', {
      category: dto.category,
      round: dto.cutoffRound,
    });
    const cutoffs = historyRows.filter(row => row.category.toUpperCase() === dto.category!.toUpperCase() &&
      (dto.cutoffYear === undefined || row.year === dto.cutoffYear) &&
      (dto.cutoffRound === undefined || row.round === dto.cutoffRound));
    if (cutoffs.length === 0 && !hasLocationSearch) {
      const requested = [dto.category && `seat type ${dto.category}`, dto.cutoffYear && `year ${dto.cutoffYear}`, dto.cutoffRound && `Round ${dto.cutoffRound}`].filter(Boolean).join(', ');
      throw new DomainException('INSUFFICIENT_DATA', `No verified COMEDK cutoff evidence is available for ${requested || 'the selected filters'}.`, HttpStatus.UNPROCESSABLE_ENTITY);
    }

    const collegeIds = [...new Set(cutoffs.map((cutoff) => cutoff.collegeId))];
    const collegeDocs = await this.collegeRepo.findByIds(collegeIds);
    const colleges = new Map(collegeDocs.map((college) => [college.id, college]));
    const options = courseOptionsForExam('COMEDK');
    const selected = dto.courseSelections ?? [];
    const grouped = new Map<string, { college: CollegeDocument; courseId: string; courseName: string; rows: CutoffDocument[] }>();

    for (const cutoff of cutoffs) {
      if (String(cutoff.category).toUpperCase() !== dto.category!.toUpperCase()) continue;
      if (dto.cutoffYear !== undefined && cutoff.year !== dto.cutoffYear) continue;
      if (dto.cutoffRound !== undefined && cutoff.round !== dto.cutoffRound) continue;
      const college = colleges.get(cutoff.collegeId);
      if (!college || college.isVerified === false || college.status === 'archived') continue;
      const courseName = cutoff.courseName || cutoff.branch || cutoff.courseId;
      if (!courseMatchesSelection({ name: courseName, degreeType: 'B.E.', discipline: 'Engineering' }, selected, options)) continue;

      const key = `${cutoff.collegeId}|${cutoff.courseId}|${cutoff.category}`;
      const current: { college: CollegeDocument; courseId: string; courseName: string; rows: CutoffDocument[] } =
        grouped.get(key) ?? { college, courseId: cutoff.courseId, courseName, rows: [] };
      current.rows.push(cutoff);
      grouped.set(key, current);
    }

    const scholarshipsCount = await this.scholarshipService.countMatchingForProfile(undefined, undefined, 'COMEDK');
    const results: RankedCollegeResult[] = [];
    for (const { college, courseId, courseName, rows } of grouped.values()) {
      const selectedPhase = rows[0]?.metadata?.sourcePhase ?? null;
      const matchingHistory = historyRows.filter(row => row.collegeId === college.id && row.courseId === courseId &&
        row.category.toUpperCase() === dto.category!.toUpperCase() && row.round === dto.cutoffRound &&
        (row.metadata?.sourcePhase ?? null) === selectedPhase);
      const historicalCutoffs = matchingHistory
        .sort((a, b) => a.year - b.year || a.round - b.round)
        .map((row) => ({
          year: row.year,
          round: row.round,
          phase: row.metadata?.sourcePhase ?? null,
          category: row.category,
          openingRank: typeof row.metadata?.openingRank === 'number' && Number.isFinite(row.metadata.openingRank) ? row.metadata.openingRank : null,
          closingRank: row.closingRank,
          source: row.source,
          sourceUrl: row.metadata?.sourceUrl,
          sourceCollegeCode: row.metadata?.comedkCollegeCode,
          sourceBranchCode: row.metadata?.comedkBranchCode ?? row.courseId,
        }));
      const yearCount = new Set(historicalCutoffs.map((row) => row.year)).size;
      const latest = rows.find(row => row.year === dto.cutoffYear && row.round === dto.cutoffRound) ?? rows[0];
      const placement = [...(college.placementSummary ?? [])].sort((a: any, b: any) => b.year - a.year)[0];

      results.push({
        collegeId: college.id,
        collegeName: college.name,
        collegeImage: college.bannerImage,
        nirfRank: college.accreditation?.nirfRank ?? null,
        naacGrade: college.accreditation?.naac ?? null,
        aicteApproved: college.aicteApproved ?? null,
        discipline: 'Engineering',
        courseId,
        courseName,
        probabilityPercent: null,
        probabilityLevel: dto.rank <= latest.closingRank ? 'Historical rank fit' : 'Outside historical closing rank',
        previousYearCutoff: latest?.closingRank ?? null,
        expectedClosingRank: null,
        feePerYear: college.feeBreakdown?.byQuota?.comedkFee ?? college.feeBreakdown?.totalAnnualFee ?? null,
        placementAverage: placement?.averagePackage ?? null,
        city: college.city,
        district: college.district,
        address: college.contact?.address,
        aliases: college.aliasNames ?? [],
        collegeType: college.collegeType,
        hostelAvailable: Boolean(college.hostelInfo?.boysHostel || college.hostelInfo?.girlsHostel),
        scholarshipsCount,
        rationale: { trendingClosingRank: 0, studentRank: dto.rank, confidenceLevel: confidenceFromDataPoints(yearCount), horizontalReservationBonus: 0 },
        dataStatus: yearCount < 2 ? 'insufficient' : 'complete',
        evidenceStatus: 'verified-cutoff',
        historicalCutoffs,
      });
    }

    const filtersWithoutDistrict = dto.filters
      ? { ...dto.filters, district: undefined }
      : undefined;
    const discoveryResults = await this.buildLocationDiscoveryResults(dto, results, scholarshipsCount);
    const resultsIncludingDiscovery = [...results, ...discoveryResults];
    const afterAdditionalFilters = this.applyFilters(resultsIncludingDiscovery, filtersWithoutDistrict, 'COMEDK');
    const filteredBranches = afterAdditionalFilters.filter((result) => {
      if (dto.filters?.district && !districtMatches(result.district, dto.filters.district)) return false;
      return true;
    });
    // Course selection and all user filters are applied per branch above. Keep
    // one result per stable college ID, choosing the branch with the strongest
    // observed rank fit while retaining only that branch's cutoff evidence.
    const branchesByCollege = new Map<string, RankedCollegeResult[]>();
    for (const result of filteredBranches) {
      const group = branchesByCollege.get(result.collegeId) ?? [];
      if (!group.some((branch) => branch.courseId === result.courseId)) group.push(result);
      branchesByCollege.set(result.collegeId, group);
    }
    const filtered = [...branchesByCollege.values()].map((branches) => {
      const ordered = [...branches].sort((a, b) => dto.sortBy === 'rank_fit'
        ? this.compareHistoricalRankFit(a, b)
        : ((b.previousYearCutoff ?? 0) - dto.rank) - ((a.previousYearCutoff ?? 0) - dto.rank));
      const representative = ordered[0];
      return {
        ...representative,
        branches: ordered.map((branch) => ({
          courseId: branch.courseId,
          courseName: branch.courseName,
          openingRank: branch.historicalCutoffs.find(cutoff => cutoff.year === dto.cutoffYear && cutoff.round === dto.cutoffRound)?.openingRank ?? null,
          studentRank: dto.rank,
          probabilityPercent: branch.probabilityPercent,
          probabilityLevel: branch.probabilityLevel,
          previousYearCutoff: branch.previousYearCutoff,
          dataStatus: branch.dataStatus,
          historicalCutoffs: branch.historicalCutoffs,
        })),
      };
    });
    const sortHistorical = (items: RankedCollegeResult[]) => dto.sortBy === 'nirf'
      ? [...items].sort((a, b) => ((b.previousYearCutoff ?? 0) - dto.rank) - ((a.previousYearCutoff ?? 0) - dto.rank) ||
        (a.collegeName || '').localeCompare(b.collegeName || ''))
      : this.sortResults(items, dto.sortBy);
    const sorted = [
      ...sortHistorical(filtered.filter(result => result.dataStatus !== 'unavailable')),
      ...sortHistorical(filtered.filter(result => result.dataStatus === 'unavailable')),
    ];
    const totalResults = sorted.length;
    const totalPages = Math.max(1, Math.ceil(totalResults / dto.limit));
    const start = (dto.page - 1) * dto.limit;
    const page = sorted.slice(start, start + dto.limit);
    const verifiedCollegeCount = filtered.filter(result => result.evidenceStatus === 'verified-cutoff').length;
    const withoutCutoffCount = filtered.filter(result => result.evidenceStatus === 'unavailable').length;
    const insights = totalResults === 0
      ? ['No COMEDK college matches the selected branches and filters.']
      : [
        `${verifiedCollegeCount} colleges have verified historical COMEDK cutoff evidence for the selected filters. This is a historical comparison, not an admission probability.`,
        ...(withoutCutoffCount ? [`${withoutCutoffCount} colleges exist in the selected location and course group, but verified cutoff data is unavailable for the selected filters.`] : []),
      ];
    const locationCounts = await this.getLocationMatchCounts(dto);
    return {
      results: page, page: dto.page, limit: dto.limit, totalPages, totalResults, insights,
      locationCollegeDiscoveries: discoveryResults.length,
      filterDiagnostics: {
        sourceCutoffRecords: cutoffs.length,
        afterPreferredCourse: results.length,
        afterAdditionalFilters: afterAdditionalFilters.length,
        afterLocation: filteredBranches.length,
        // Historical rank comparison labels the evidence; it is not a cutoff that removes colleges.
        afterRankAssessment: filteredBranches.length,
        afterUniqueCollegeGrouping: filtered.length,
        returnedOnPage: page.length,
        rankComparisonExcludesRecords: false,
        ...locationCounts,
      },
    };
  }

  // ── Validation ────────────────────────────────────────────────────────────

  private validateRequest(dto: PredictCollegesDto): void {
    if (!['KCET', 'COMEDK', 'NEET'].includes(dto.examCode)) {
      throw new DomainException('UNSUPPORTED_EXAM', 'College Prediction supports KCET, COMEDK, and NEET.', HttpStatus.BAD_REQUEST);
    }
    const reservations = dto.horizontalReservations ?? [];
    if (dto.examCode === 'KCET') {
      const unsupported = reservations.filter(value => !KCET_SUPPORTED_HORIZONTAL.has(value));
      if (unsupported.length > 0) {
        throw new DomainException(
          'UNSUPPORTED_FILTER',
          `KCET horizontal reservation data is available only for Rural Quota and Kannada Medium; unsupported: ${unsupported.join(', ')}.`,
          HttpStatus.BAD_REQUEST,
        );
      }
      if (reservations.length > 1) {
        throw new DomainException('VALIDATION_ERROR', 'Select at most one KCET horizontal reservation.', HttpStatus.BAD_REQUEST);
      }
    } else if (reservations.length > 0 && dto.examCode !== 'NEET') {
      throw new DomainException(
        'UNSUPPORTED_FILTER',
        `Horizontal reservation filters are not currently supported for ${dto.examCode}.`,
        HttpStatus.BAD_REQUEST,
      );
    }

    if (!['nirf', 'fee_asc', 'placement_desc', 'rank_fit'].includes(dto.sortBy)) {
      throw new DomainException('UNSUPPORTED_SORT', 'Sorting by admission probability is unavailable because probabilities are not currently estimated.', HttpStatus.BAD_REQUEST);
    }
    if (dto.filters?.minProbabilityPercent !== undefined) {
      throw new DomainException('UNSUPPORTED_FILTER', 'Probability filtering is unavailable because admission probabilities are not currently estimated.', HttpStatus.BAD_REQUEST);
    }
    const allowed = allowedCategoriesForExam(dto.examCode);
    if (allowed) {
      if (!dto.category) {
        throw new DomainException('VALIDATION_ERROR', `Category is required for ${dto.examCode}.`, HttpStatus.BAD_REQUEST);
      }
      const matchedCategory = allowed.find(category => category.toUpperCase() === dto.category!.trim().toUpperCase());
      if (!matchedCategory) {
        throw new DomainException(
          'VALIDATION_ERROR',
          `"${dto.category}" is not a valid category for ${dto.examCode}. Allowed: ${allowed.join(', ')}.`,
          HttpStatus.BAD_REQUEST,
        );
      }
      dto.category = matchedCategory;
    }

    if (dto.examCode === 'COMEDK') {
      if (!dto.category) throw new DomainException('VALIDATION_ERROR', 'Select the COMEDK source seat type.', HttpStatus.BAD_REQUEST);
      if (dto.cutoffRound === undefined || dto.cutoffYear === undefined) throw new DomainException('VALIDATION_ERROR', 'Select both a cutoff year and counselling round for COMEDK.', HttpStatus.BAD_REQUEST);
    }

    if (dto.examCode === 'NEET') this.validateNeetSeat(dto);

    if (dto.examCode === 'KCET') {
      if (dto.cutoffRound === undefined || dto.cutoffYear === undefined) throw new DomainException('VALIDATION_ERROR', 'Select both a cutoff year and counselling round for KCET.', HttpStatus.BAD_REQUEST);
      if (!dto.discipline) {
        throw new DomainException('VALIDATION_ERROR', 'Discipline is required for KCET.', HttpStatus.BAD_REQUEST);
      }
      const option = resolveDisciplineOption(dto.discipline);
      if (!option) {
        throw new DomainException('VALIDATION_ERROR', `"${dto.discipline}" is not a recognized KCET discipline.`, HttpStatus.BAD_REQUEST);
      }
      if (option.disciplineValue === 'Engineering' && (!dto.courseSelections || dto.courseSelections.length === 0)) {
        throw new DomainException('VALIDATION_ERROR', 'Select at least one preferred course for Engineering.', HttpStatus.BAD_REQUEST);
      }
    } else {
      if (!dto.courseSelections || dto.courseSelections.length === 0) {
        throw new DomainException('VALIDATION_ERROR', 'Select at least one preferred course.', HttpStatus.BAD_REQUEST);
      }
    }
  }

  /**
   * A NEET request names one KEA seat list: seat type (quota), the category
   * column that list publishes, an optional Rural / Kannada medium reservation
   * (Government seats only) and the region (Kalyana Karnataka columns exist
   * only for Government seats and private GMP seats).
   */
  private validateNeetSeat(dto: PredictCollegesDto): void {
    if (!dto.counsellingAuthority?.trim() || !dto.quota?.trim()) {
      throw new DomainException('VALIDATION_ERROR', 'Select the counselling authority and quota for NEET so cutoffs are compared only within the same counselling pool.', HttpStatus.BAD_REQUEST);
    }
    const quota = Object.keys(NEET_SEAT_TYPE_CATEGORIES).find(q => q.toUpperCase() === dto.quota!.trim().toUpperCase());
    if (!quota) {
      throw new DomainException('VALIDATION_ERROR', `"${dto.quota}" is not a KEA NEET seat type. Allowed: ${Object.keys(NEET_SEAT_TYPE_CATEGORIES).join(', ')}.`, HttpStatus.BAD_REQUEST);
    }
    dto.quota = quota;
    const allowed = NEET_SEAT_TYPE_CATEGORIES[quota];
    if (!allowed.includes(dto.category!)) {
      throw new DomainException('VALIDATION_ERROR', `"${dto.category}" is not a category of KEA ${quota} seats. Allowed: ${allowed.join(', ')}.`, HttpStatus.BAD_REQUEST);
    }
    const reservations = dto.horizontalReservations ?? [];
    if (reservations.length > 0 && quota !== 'Government') {
      throw new DomainException('UNSUPPORTED_FILTER', `KEA publishes Rural / Kannada medium columns only for Government seats, not ${quota} seats.`, HttpStatus.BAD_REQUEST);
    }
    const unsupported = reservations.filter(value => !NEET_HORIZONTAL_RESERVATIONS.includes(value));
    if (unsupported.length > 0) {
      throw new DomainException('UNSUPPORTED_FILTER', `NEET horizontal reservation data is available only for ${NEET_HORIZONTAL_RESERVATIONS.join(' and ')}; unsupported: ${unsupported.join(', ')}.`, HttpStatus.BAD_REQUEST);
    }
    if (reservations.length > 1) {
      throw new DomainException('VALIDATION_ERROR', 'Select at most one NEET horizontal reservation.', HttpStatus.BAD_REQUEST);
    }
    if (dto.region !== undefined && dto.region !== null && dto.region !== '') {
      const region = NEET_REGIONS.find(r => r.toUpperCase() === dto.region!.trim().toUpperCase());
      if (!region) {
        throw new DomainException('VALIDATION_ERROR', `"${dto.region}" is not a KEA region. Allowed: ${NEET_REGIONS.join(', ')}.`, HttpStatus.BAD_REQUEST);
      }
      if (region === 'Kalyana Karnataka' && !(NEET_KALYANA_KARNATAKA_SEAT_CATEGORIES[quota] ?? []).includes(dto.category!)) {
        throw new DomainException('VALIDATION_ERROR', `KEA publishes no Kalyana Karnataka column for ${quota} ${dto.category} seats.`, HttpStatus.BAD_REQUEST);
      }
      dto.region = region;
    }
  }

  // ── Data fetch (cached) ──────────────────────────────────────────────────

  private async getCollegesForExam(examCode: SupportedExam): Promise<CollegeDocument[]> {
    const cached = this.examCollegeCache.get(examCode);
    if (cached && Date.now() - cached.fetchedAt < CACHE_TTL_MS) return cached.colleges;

    const colleges = await this.collegeRepo.findByExamAndDiscipline(examCode);
    this.examCollegeCache.set(examCode, { fetchedAt: Date.now(), colleges });
    return colleges;
  }

  /**
   * In a location search, include matching exam/course colleges even if the
   * selected seat type, cutoff year or counselling round has no verified row.
   * These entries are discovery results and are explicitly marked evidence-free.
   */
  private async buildLocationDiscoveryResults(
    dto: PredictCollegesDto,
    cutoffResults: RankedCollegeResult[],
    scholarshipsCount: number,
  ): Promise<RankedCollegeResult[]> {
    if (!dto.filters?.district?.trim()) return [];

    const examColleges = await this.getCollegesForExam(dto.examCode);
    const disciplineValue = dto.examCode === 'KCET'
      ? resolveDisciplineOption(dto.discipline!)?.disciplineValue ?? 'Engineering'
      : dto.examCode === 'NEET' ? 'Medical' : 'Engineering';
    const pairs = this.matchCourses(examColleges, dto.examCode, disciplineValue, dto.discipline, dto.courseSelections ?? []);
    const existingCutoffBranches = new Set(cutoffResults.map(result => `${result.collegeId}|${result.courseId}`));
    const optionSet = courseOptionsForExam(dto.examCode);
    const coursesByCollege = new Map<string, { college: CollegeDocument; courses: Course[] }>();

    for (const { college, course } of pairs) {
      if (college.isVerified === false || college.status === 'archived') continue;
      // District selection is district-only; address text can mention an
      // unrelated district and must not widen the selected region.
      if (dto.filters?.district && !districtMatches(college.district, dto.filters.district)) continue;
      if (dto.filters?.course && !courseMatchesSelection(course, [dto.filters.course], optionSet)) continue;
      const entry = coursesByCollege.get(college.id) ?? { college, courses: [] };
      if (!existingCutoffBranches.has(`${college.id}|${course.courseId}`) &&
        !entry.courses.some(existing => existing.courseId === course.courseId)) entry.courses.push(course);
      coursesByCollege.set(college.id, entry);
    }

    return [...coursesByCollege.values()].flatMap(({ college, courses }) => courses.map(course => ({
        collegeId: college.id,
        collegeName: college.name,
        collegeImage: college.bannerImage,
        nirfRank: college.accreditation?.nirfRank ?? null,
        naacGrade: college.accreditation?.naac ?? null,
        aicteApproved: college.aicteApproved ?? null,
        discipline: course.discipline || 'Engineering',
        courseId: course.courseId,
        courseName: course.name,
        probabilityPercent: null,
        probabilityLevel: 'Cutoff data unavailable',
        previousYearCutoff: null,
        expectedClosingRank: null,
        feePerYear: course.feePerYear ?? college.feeBreakdown?.totalAnnualFee ?? null,
        placementAverage: [...(college.placementSummary ?? [])].sort((a: any, b: any) => b.year - a.year)[0]?.averagePackage ?? null,
        city: college.city ?? '',
        district: college.district,
        address: college.contact?.address,
        aliases: college.aliasNames ?? [],
        collegeType: college.collegeType,
        hostelAvailable: Boolean(college.hostelInfo?.boysHostel || college.hostelInfo?.girlsHostel),
        scholarshipsCount,
        rationale: { trendingClosingRank: 0, studentRank: dto.rank, confidenceLevel: 'no verified cutoff data', horizontalReservationBonus: 0 },
        dataStatus: 'unavailable' as const,
        evidenceStatus: 'unavailable' as const,
        historicalCutoffs: [],
      })));
  }

  /** Counts database-backed exam colleges and matching course colleges in the selected district. */
  private async getLocationMatchCounts(dto: PredictCollegesDto): Promise<{ locationCollegeCount?: number; districtCollegeCount?: number; locationCourseCollegeCount?: number }> {
    if (!dto.filters?.district?.trim()) return {};
    const districtCollegeCount = await this.locationService.countActiveCollegesInDistrict(dto.filters.district);
    const examColleges = (await this.getCollegesForExam(dto.examCode))
      .filter(college => college.isVerified !== false && college.status !== 'archived')
      .filter(college => !dto.filters?.district || districtMatches(college.district, dto.filters.district));
    const discipline = dto.examCode === 'KCET'
      ? resolveDisciplineOption(dto.discipline ?? 'Engineering')?.disciplineValue ?? 'Engineering'
      : 'Engineering';
    const matchingCourses = this.matchCourses(examColleges, dto.examCode, discipline, dto.discipline, dto.courseSelections ?? []);
    return {
      locationCollegeCount: new Set(examColleges.map(college => college.id)).size,
      districtCollegeCount,
      locationCourseCollegeCount: new Set(matchingCourses.map(({ college }) => college.id)).size,
    };
  }

  // ── Course matching ──────────────────────────────────────────────────────

  private matchCourses(
    colleges: CollegeDocument[],
    examCode: SupportedExam,
    disciplineValue: string,
    disciplineLabel: string | undefined,
    courseSelections: string[],
  ): MatchedPair[] {
    const pairs: MatchedPair[] = [];
    const isKcetNonEngineering = examCode === 'KCET' && disciplineValue !== 'Engineering';
    const optionSet = courseOptionsForExam(examCode);

    for (const college of colleges) {
      for (const course of college.courses) {
        if (!course.examsAccepted?.includes(examCode)) continue;

        if (examCode === 'KCET') {
          if (!courseMatchesDiscipline(course, disciplineValue)) continue;
          if (!isKcetNonEngineering && !courseMatchesSelection(course, courseSelections, optionSet)) continue;
        } else if (!courseMatchesSelection(course, courseSelections, optionSet)) {
          continue;
        }

        pairs.push({ college, course });
      }
    }
    return pairs;
  }

  // ── Filtering ─────────────────────────────────────────────────────────────

  private applyFilters(results: RankedCollegeResult[], filters?: PredictorFiltersDto, examCode: SupportedExam = 'KCET'): RankedCollegeResult[] {
    if (!filters) return results;
    return results.filter(r => {
      if (filters.collegeType) {
        const targetType = filters.collegeType.trim().toLowerCase();
        const collegeType = (r.collegeType ?? '').trim().toLowerCase();
        if (targetType && targetType !== 'all' && collegeType !== targetType) return false;
      }

      if (filters.district && !districtMatches(r.district, filters.district)) {
        return false;
      }

      if (filters.course) {
        const matchesCourse = courseMatchesSelection(
          { name: r.courseName, degreeType: '', discipline: r.discipline },
          [filters.course],
          courseOptionsForExam(examCode),
        );
        if (!matchesCourse) return false;
      }

      if (filters.search) {
        const q = filters.search.trim().toLowerCase();
        const collegeName = (r.collegeName ?? '').trim().toLocaleLowerCase();
        const courseName = (r.courseName ?? '').trim().toLocaleLowerCase();
        const discipline = (r.discipline ?? '').trim().toLocaleLowerCase();
        const aliases = (r.aliases ?? []).map(alias => alias.trim().toLocaleLowerCase());
        const matchesSearch = collegeName.includes(q) || aliases.some(alias => alias.includes(q)) ||
          courseName.includes(q) || discipline.includes(q);
        if (!matchesSearch) return false;
      }

      if (filters.minFee !== undefined && (r.feePerYear ?? 0) < filters.minFee) return false;
      if (filters.maxFee !== undefined && (r.feePerYear ?? Infinity) > filters.maxFee) return false;
      if (filters.hostelRequired && !r.hostelAvailable) return false;
      if (filters.minPlacementAverage !== undefined && (r.placementAverage ?? 0) < filters.minPlacementAverage) return false;
      if (filters.maxNirfRank !== undefined && (r.nirfRank ?? Infinity) > filters.maxNirfRank) return false;
      return true;
    });
  }

  // ── Sorting ───────────────────────────────────────────────────────────────

  private sortResults(results: RankedCollegeResult[], sortBy: string): RankedCollegeResult[] {
    const getNirf = (r: number | null | undefined) => (typeof r === 'number' && !isNaN(r) && r > 0 ? r : 999999);
    const getFee = (f: number | null | undefined) => (typeof f === 'number' && !isNaN(f) && f > 0 ? f : 999999999);
    const getPlacement = (p: number | null | undefined) => (typeof p === 'number' && !isNaN(p) ? p : 0);
    return [...results].sort((a, b) => {
      if (sortBy === 'rank_fit') {
        return this.compareHistoricalRankFit(a, b);
      }

      if (sortBy === 'fee_asc') {
        const feeDiff = getFee(a.feePerYear) - getFee(b.feePerYear);
        if (feeDiff !== 0) return feeDiff;
        const nirfDiff = getNirf(a.nirfRank) - getNirf(b.nirfRank);
        if (nirfDiff !== 0) return nirfDiff;
        return (a.collegeName || '').localeCompare(b.collegeName || '');
      }

      if (sortBy === 'placement_desc') {
        const placeDiff = getPlacement(b.placementAverage) - getPlacement(a.placementAverage);
        if (placeDiff !== 0) return placeDiff;
        const nirfDiff = getNirf(a.nirfRank) - getNirf(b.nirfRank);
        if (nirfDiff !== 0) return nirfDiff;
        return (a.collegeName || '').localeCompare(b.collegeName || '');
      }

      // Default / 'nirf': NIRF Rank ascending (best NIRF first)
      const nirfDiff = getNirf(a.nirfRank) - getNirf(b.nirfRank);
      if (nirfDiff !== 0) return nirfDiff;
      return (a.collegeName || '').localeCompare(b.collegeName || '');
    });
  }

  /**
   * Default order ("Best rank fit"): the strongest admission chances first.
   * 1. Admission probability, as the result card shows it: the share of comparable years (latest round in each) whose
   *    closing rank the student's rank cleared, known only with at least two years; unknown sorts after every known value.
   * 2. Rank fit in the compared list: a closing rank the student clears comes before one they do not; among those
   *    cleared, the smallest closing-rank difference (the tightest seat still within reach) first; among those not
   *    cleared, the one closest to clearing first. A lower closing rank is never better by itself.
   * 3. More comparable years of evidence, then more matching branches, then name.
   * The evidence is the exact-comparable history already attached to each branch (exam, category, quota, round, year).
   */
  private compareHistoricalRankFit(a: RankedCollegeResult, b: RankedCollegeResult): number {
    const fit = this.compareBranchFit(this.historicalRankFit(a), this.historicalRankFit(b));
    if (fit !== 0) return fit;
    const branchesA = a.branches?.length ?? 1;
    const branchesB = b.branches?.length ?? 1;
    if (branchesA !== branchesB) return branchesB - branchesA;
    return (a.collegeName || '').localeCompare(b.collegeName || '');
  }

  private compareBranchFit(a: BranchFit, b: BranchFit): number {
    if ((a.probability === null) !== (b.probability === null)) return a.probability === null ? 1 : -1;
    if (a.probability !== null && b.probability !== null && a.probability !== b.probability) return b.probability - a.probability;
    if ((a.margin === null) !== (b.margin === null)) return a.margin === null ? 1 : -1;
    if (a.margin !== null && b.margin !== null && a.margin !== b.margin) {
      const clearedA = a.margin >= 0, clearedB = b.margin >= 0;
      if (clearedA !== clearedB) return clearedA ? -1 : 1;
      return Math.abs(a.margin) - Math.abs(b.margin);
    }
    return b.years - a.years;
  }

  /** The best branch of a college (or the single branch result) by the default order. */
  private historicalRankFit(result: RankedCollegeResult): BranchFit {
    const evidence = result.branches?.length
      ? result.branches.map(branch => ({
        rank: branch.studentRank ?? result.rationale.studentRank,
        cutoffs: branch.historicalCutoffs,
        currentCutoff: branch.previousYearCutoff,
      }))
      : [{ rank: result.rationale.studentRank, cutoffs: result.historicalCutoffs, currentCutoff: result.previousYearCutoff }];
    const fits = evidence.map((branch): BranchFit => {
      const byYear = new Map<number, { closingRank: number; round: number }>();
      for (const cutoff of branch.cutoffs) {
        const current = byYear.get(cutoff.year);
        if (current === undefined || cutoff.round > current.round) {
          byYear.set(cutoff.year, { closingRank: cutoff.closingRank, round: cutoff.round });
        }
      }
      const yearlyCutoffs = [...byYear.values()];
      const hasCutoff = branch.currentCutoff !== null && branch.currentCutoff !== undefined;
      return {
        // Same rule as the card's "Admission Probability" column (ResultCard admissionFit): two comparable years needed.
        probability: hasCutoff && yearlyCutoffs.length >= 2
          ? yearlyCutoffs.filter(item => branch.rank <= item.closingRank).length / yearlyCutoffs.length : null,
        years: yearlyCutoffs.length,
        margin: hasCutoff ? (branch.currentCutoff as number) - branch.rank : null,
      };
    }).sort((x, y) => this.compareBranchFit(x, y));
    return fits[0] ?? { probability: null, years: 0, margin: null };
  }

  // ── Smart insights (deterministic, rule-based) ───────────────────────────

  private buildInsights(results: RankedCollegeResult[]): string[] {
    const insights: string[] = [];

    if (results.length === 0) {
      insights.push('No colleges currently match your selections — try widening your course preferences or removing filters.');
      return insights;
    }

    const supported = results.filter(r => r.dataStatus === 'complete').length;
    if (supported > 0) insights.push(`${supported} options have verified historical cutoff evidence. These comparisons are not admission probabilities.`);
    const unavailable = results.filter(r => r.evidenceStatus === 'unavailable').length;
    if (unavailable > 0) insights.push(`${unavailable} colleges match the location and course filters, but verified cutoff data is unavailable for the selected filters.`);

    const withRoi = results
      .filter(r => r.feePerYear && r.placementAverage)
      .map(r => ({ r, roiScore: r.placementAverage! / (r.feePerYear! / 100000) }))
      .sort((a, b) => b.roiScore - a.roiScore);
    if (withRoi.length > 0) {
      insights.push(`${withRoi[0].r.collegeName} offers strong ROI among your matches (placement-to-fee ratio).`);
    }

    return insights;
  }
}
