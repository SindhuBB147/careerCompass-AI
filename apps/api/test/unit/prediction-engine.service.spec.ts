import { PredictionEngineService } from '../../src/modules/predictions/services/prediction-engine.service';
import { PredictCollegesDto } from '../../src/modules/predictions/dto/predict-colleges.dto';
import { DomainException } from '../../src/common/filters/domain.exception';

function makeCourse(overrides: any = {}) {
  return {
    courseId: 'CSE', name: 'Computer Science & Engineering', degreeType: 'B.E.',
    durationYears: 4, intake: 100, examsAccepted: ['KCET', 'COMEDK'],
    feePerYear: 200000, eligibility: '', cutoffRankSummary: 1000, discipline: 'Engineering',
    ...overrides,
  };
}

function makeCollege(overrides: any = {}) {
  return {
    id: overrides.id ?? 'col-1',
    name: overrides.name ?? 'Test College',
    bannerImage: 'https://example.com/img.jpg',
    accreditation: { nirfRank: overrides.nirfRank },
    city: overrides.city ?? 'Bengaluru',
    district: overrides.district,
    contact: overrides.contact,
    collegeType: overrides.collegeType ?? 'Autonomous',
    feeBreakdown: { totalAnnualFee: 200000 },
    hostelInfo: { boysHostel: true, girlsHostel: true },
    placementSummary: [{ year: 2024, averagePackage: 10, medianPackage: 8, highestPackage: 20, placementPercentage: 90 }],
    courses: overrides.courses ?? [makeCourse()],
  };
}

describe('PredictionEngineService', () => {
  let collegeRepo: any;
  let cutoffService: any;
  let scholarshipService: any;
  let locationService: any;
  let engine: PredictionEngineService;
  let kcetColleges: any[];
  let kcetSourceRows: any[];

  const baseDto: PredictCollegesDto = {
    examCode: 'KCET', rank: 1000, category: 'GM', discipline: 'Engineering',
    courseSelections: ['Computer Science & Engineering (CSE)'],
    cutoffYear: 2023, cutoffRound: 3,
    sortBy: 'nirf', page: 1, limit: 20,
  };

  beforeEach(() => {
    kcetColleges = [makeCollege()];
    kcetSourceRows = [{ collegeId: 'col-1', courseId: 'CSE', courseName: 'Computer Science & Engineering', category: 'GM', year: 2023, round: 3, closingRank: 1000, source: 'official' }];
    collegeRepo = {
      findByExamAndDiscipline: jest.fn().mockResolvedValue([]),
      findByIds: jest.fn(async (ids: string[]) => kcetColleges.filter(college => ids.includes(college.id))),
    };
    cutoffService = {
      getTrend: jest.fn(),
      findVerifiedCutoffs: jest.fn(async (examCode: string, filters: { category?: string; year?: number; round?: number }) => examCode === 'KCET'
        ? kcetSourceRows.filter(row => row.category === filters.category && (filters.year === undefined || row.year === filters.year) && row.round === filters.round)
        : []),
      countVerifiedCutoffs: jest.fn().mockResolvedValue(100),
    };
    scholarshipService = { countMatchingForProfile: jest.fn().mockResolvedValue(2) };
    locationService = { countActiveCollegesInDistrict: jest.fn().mockResolvedValue(1) };
    engine = new PredictionEngineService(collegeRepo, cutoffService, scholarshipService, locationService);
  });

  function kcetRowsFor(colleges: any[], closingRank: number | ((college: any) => number) = 1000, category = 'GM') {
    return colleges.flatMap(college => (college.courses ?? []).map((course: any) => ({
      collegeId: college.id, courseId: course.courseId, courseName: course.name, category,
      year: 2023, round: 3, closingRank: typeof closingRank === 'function' ? closingRank(college) : closingRank, source: 'official',
    })));
  }

  describe('validation', () => {
    it('returns an explicit limitation when the exam has no verified cutoffs', async () => {
      cutoffService.countVerifiedCutoffs.mockResolvedValue(0);
      await expect(engine.predictColleges(baseDto)).rejects.toThrow(/No verified KCET cutoff records are available/);
      expect(collegeRepo.findByExamAndDiscipline).not.toHaveBeenCalled();
    });

    it('throws when KCET category is missing', async () => {
      collegeRepo.findByExamAndDiscipline.mockResolvedValue([]);
      const dto = { ...baseDto, category: undefined };
      await expect(engine.predictColleges(dto)).rejects.toThrow(DomainException);
    });

    it('throws when category is invalid for the exam', async () => {
      const dto = { ...baseDto, category: 'OBC' };
      await expect(engine.predictColleges(dto)).rejects.toThrow(/not a valid category for KCET/);
    });

    it('accepts the displayed Cat-1 label and queries the KEA 1G cutoff code', async () => {
      kcetSourceRows = kcetRowsFor(kcetColleges, 30000, '1G');
      await engine.predictColleges({ ...baseDto, category: 'Cat-1' });
      expect(cutoffService.findVerifiedCutoffs).toHaveBeenCalledWith('KCET', { category: '1G', round: 3 });
    });

    it('throws when KCET discipline is missing', async () => {
      const dto = { ...baseDto, discipline: undefined };
      await expect(engine.predictColleges(dto)).rejects.toThrow(/Discipline is required/);
    });

    it('throws when KCET discipline is unrecognized', async () => {
      const dto = { ...baseDto, discipline: 'Astrology' };
      await expect(engine.predictColleges(dto)).rejects.toThrow(/not a recognized KCET discipline/);
    });

    it('throws when Engineering discipline has no course selections', async () => {
      const dto = { ...baseDto, courseSelections: [] };
      await expect(engine.predictColleges(dto)).rejects.toThrow(/Select at least one preferred course/);
    });

    it('throws when COMEDK/NEET have no course selections', async () => {
      const dto = { ...baseDto, examCode: 'COMEDK' as const, discipline: undefined, category: 'GM', courseSelections: [] };
      await expect(engine.predictColleges(dto)).rejects.toThrow(/Select at least one preferred course/);
    });

    it('keeps NEET course and category prediction behavior supported', async () => {
      const neetCollege = makeCollege({
        courses: [makeCourse({ courseId: 'MBBS', name: 'MBBS', degreeType: 'MBBS', discipline: 'Medicine', examsAccepted: ['NEET'] })],
      });
      collegeRepo.findByExamAndDiscipline.mockResolvedValue([neetCollege]);
      cutoffService.findVerifiedCutoffs.mockResolvedValue([
        { collegeId: 'col-1', courseId: 'MBBS', year: 2023, round: 1, category: 'GM', counsellingAuthority: 'KEA', quota: 'General pool – MBBS-GOVT row', closingRank: 2000 },
        { collegeId: 'col-1', courseId: 'MBBS', year: 2024, round: 1, category: 'GM', counsellingAuthority: 'KEA', quota: 'General pool – MBBS-GOVT row', closingRank: 1800 },
      ]);
      const result = await engine.predictColleges({
        examCode: 'NEET', rank: 1500, category: 'GM', counsellingAuthority: 'KEA', quota: 'General pool – MBBS-GOVT row', courseSelections: ['MBBS'],
        sortBy: 'nirf', page: 1, limit: 20,
      });
      expect(collegeRepo.findByExamAndDiscipline).toHaveBeenCalledWith('NEET');
      // A single bulk query per request, not one getTrend() round trip per matched college+course.
      expect(cutoffService.findVerifiedCutoffs).toHaveBeenCalledWith('NEET', { category: 'GM' });
      expect(cutoffService.getTrend).not.toHaveBeenCalled();
      expect(result.results).toHaveLength(1);
      expect(result.results[0]).toMatchObject({
        collegeId: 'col-1', courseId: 'MBBS', courseName: 'MBBS',
        eligibilityStatus: 'HISTORICALLY_ELIGIBLE', portfolioClassification: 'TARGET', rankMargin: 300,
        dataAvailability: { yearsAvailable: [2023, 2024], comparableRecords: true },
      });
    });

    it('applies optional NEET cutoff year and counselling round to branch evidence', async () => {
      const neetCollege = makeCollege({
        courses: [makeCourse({ courseId: 'MBBS', name: 'MBBS', degreeType: 'MBBS', discipline: 'Medicine', examsAccepted: ['NEET'] })],
      });
      collegeRepo.findByExamAndDiscipline.mockResolvedValue([neetCollege]);
      cutoffService.findVerifiedCutoffs.mockResolvedValue([
        { collegeId: 'col-1', courseId: 'MBBS', year: 2023, round: 1, category: 'GM', counsellingAuthority: 'KEA', quota: 'General pool – MBBS-GOVT row', openingRank: 500, closingRank: 2000 },
        { collegeId: 'col-1', courseId: 'MBBS', year: 2024, round: 1, category: 'GM', counsellingAuthority: 'KEA', quota: 'General pool – MBBS-GOVT row', openingRank: 450, closingRank: 1800 },
        { collegeId: 'col-1', courseId: 'MBBS', year: 2023, round: 2, category: 'GM', counsellingAuthority: 'KEA', quota: 'General pool – MBBS-GOVT row', openingRank: 300, closingRank: 1000 },
        { collegeId: 'col-1', courseId: 'MBBS', year: 2023, round: 1, category: 'SC', counsellingAuthority: 'KEA', quota: 'General pool – MBBS-GOVT row', openingRank: 1000, closingRank: 5000 },
      ]);

      const result = await engine.predictColleges({
        examCode: 'NEET', rank: 1500, category: 'GM', counsellingAuthority: 'KEA', quota: 'General pool – MBBS-GOVT row', courseSelections: ['MBBS'],
        cutoffYear: 2023, cutoffRound: 1, sortBy: 'rank_fit', page: 1, limit: 20,
      });

      expect(result.results[0].previousYearCutoff).toBe(2000);
      expect(result.results[0].historicalCutoffs).toEqual([
        expect.objectContaining({ year: 2023, round: 1, category: 'GM', closingRank: 2000 }),
      ]);
    });

    it('discovers a NEET college in the selected district when its selected category has no cutoff evidence', async () => {
      const neetCollege = makeCollege({
        district: 'Mysuru',
        courses: [makeCourse({ courseId: 'MBBS', name: 'MBBS', degreeType: 'MBBS', discipline: 'Medicine', examsAccepted: ['NEET'] })],
      });
      collegeRepo.findByExamAndDiscipline.mockResolvedValue([neetCollege]);
      cutoffService.countVerifiedCutoffs.mockResolvedValue(0);
      const result = await engine.predictColleges({
        examCode: 'NEET', rank: 1500, category: 'GM', counsellingAuthority: 'KEA', quota: 'General pool – MBBS-GOVT row', courseSelections: ['MBBS'],
        filters: { district: 'Mysuru' }, sortBy: 'nirf', page: 1, limit: 20,
      });
      expect(result.results).toHaveLength(1);
      expect(result.results[0]).toMatchObject({ collegeId: 'col-1', evidenceStatus: 'unavailable', dataStatus: 'unavailable', historicalCutoffs: [] });
      expect(result.filterDiagnostics?.locationCollegeCount).toBe(1);
      expect(result.filterDiagnostics?.sourceCutoffRecords).toBe(0);
    });

    it('rejects an examination code outside the supported prediction set', async () => {
      const dto = {
        examCode: 'UNSUPPORTED' as any,
        rank: 5000,
        category: 'GM',
        courseSelections: ['Computer Science & Engineering (CSE)'],
        sortBy: 'nirf' as const,
        page: 1,
        limit: 20,
      };
      await expect(engine.predictColleges(dto)).rejects.toThrow(/College Prediction supports KCET, COMEDK, and NEET/);
    });
  });

  it('sorts colleges by branch-specific historical rank-fit rate, then by evidence depth', async () => {
    const stronger = makeCollege({ id: 'stronger', name: 'Stronger Fit College' });
    const weaker = makeCollege({ id: 'weaker', name: 'Weaker Fit College' });
    kcetColleges = [weaker, stronger];
    const rows = (collegeId: string, closings: number[]) => closings.map((closingRank, index) => ({
      collegeId, courseId: 'CSE', courseName: 'Computer Science & Engineering', category: 'GM',
      year: 2022 + index, round: 3, closingRank, source: 'official',
    }));
    kcetSourceRows = [...rows('stronger', [1100, 1300, 1500]), ...rows('weaker', [900, 1100, 1500])];

    const result = await engine.predictColleges({ ...baseDto, cutoffYear: 2024, sortBy: 'rank_fit' });

    expect(result.results.map(item => item.collegeId)).toEqual(['stronger', 'weaker']);
    expect(result.results.every(item => item.probabilityPercent === null)).toBe(true);
  });

  describe('COMEDK verified-source path', () => {
    const comedkDto: PredictCollegesDto = {
      examCode: 'COMEDK', rank: 1000, category: 'GM', cutoffYear: 2024, cutoffRound: 3,
      courseSelections: ['Computer Science & IT'], sortBy: 'nirf', page: 1, limit: 20,
    };

    beforeEach(() => {
      collegeRepo.findByIds.mockResolvedValue([makeCollege()]);
      cutoffService.findVerifiedCutoffs.mockResolvedValue([{
        collegeId: 'col-1', courseId: 'CS', courseName: 'Computer Science & Engineering', category: 'GM',
        year: 2024, round: 3, closingRank: 1200, source: 'official',
        metadata: { sourceUrl: 'https://www.comedk.org/example.pdf', comedkCollegeCode: 'E027', comedkBranchCode: 'CS' },
      }]);
    });

    it('uses verified COMEDK cutoffs and keeps the official source evidence', async () => {
      const result = await engine.predictColleges(comedkDto);
      expect(cutoffService.findVerifiedCutoffs).toHaveBeenCalledWith('COMEDK', { category: 'GM', round: 3 });
      expect(collegeRepo.findByIds).toHaveBeenCalledWith(['col-1']);
      expect(collegeRepo.findByExamAndDiscipline).not.toHaveBeenCalled();
      expect(cutoffService.getTrend).not.toHaveBeenCalled();
      expect(result.results).toHaveLength(1);
      expect(result.results[0]).toMatchObject({ courseId: 'CS', probabilityPercent: null, previousYearCutoff: 1200 });
      expect(result.results[0].historicalCutoffs[0]).toMatchObject({
        year: 2024, round: 3, category: 'GM', closingRank: 1200,
        sourceUrl: 'https://www.comedk.org/example.pdf', sourceCollegeCode: 'E027', sourceBranchCode: 'CS',
      });
    });

    it('shows same-seat-type, same-round and same-phase history while keeping the selected year cutoff', async () => {
      cutoffService.findVerifiedCutoffs.mockResolvedValue([
        { collegeId: 'col-1', courseId: 'CS', courseName: 'Computer Science & Engineering', category: 'GM', year: 2023, round: 3, closingRank: 1500, metadata: { sourcePhase: 1, comedkBranchCode: 'CS' } },
        { collegeId: 'col-1', courseId: 'CS', courseName: 'Computer Science & Engineering', category: 'GM', year: 2024, round: 3, closingRank: 1200, metadata: { sourcePhase: 1, comedkBranchCode: 'CS' } },
        { collegeId: 'col-1', courseId: 'CS', courseName: 'Computer Science & Engineering', category: 'GM', year: 2023, round: 3, closingRank: 50, metadata: { sourcePhase: 2, comedkBranchCode: 'CS' } },
        { collegeId: 'col-1', courseId: 'CS', courseName: 'Computer Science & Engineering', category: 'KKR', year: 2023, round: 3, closingRank: 5, metadata: { sourcePhase: 1, comedkBranchCode: 'CS' } },
      ]);
      const result = await engine.predictColleges(comedkDto);
      expect(result.results[0].previousYearCutoff).toBe(1200);
      expect(result.results[0].historicalCutoffs.map(row => [row.year, row.round, row.phase, row.category, row.closingRank])).toEqual([
        [2023, 3, 1, 'GM', 1500], [2024, 3, 1, 'GM', 1200],
      ]);
    });

    it('never mixes COMEDK categories, years, or rounds even if a repository returns extra rows', async () => {
      cutoffService.findVerifiedCutoffs.mockResolvedValue([
        { collegeId: 'col-1', courseId: 'CS', courseName: 'Computer Science & Engineering', category: 'GM', year: 2024, round: 3, closingRank: 1200, metadata: { comedkBranchCode: 'CS' } },
        { collegeId: 'col-1', courseId: 'CS', courseName: 'Computer Science & Engineering', category: 'KKR', year: 2024, round: 3, closingRank: 90, metadata: { comedkBranchCode: 'CS' } },
        { collegeId: 'col-1', courseId: 'CS', courseName: 'Computer Science & Engineering', category: 'GM', year: 2024, round: 2, closingRank: 800, metadata: { comedkBranchCode: 'CS' } },
      ]);
      const result = await engine.predictColleges(comedkDto);
      expect(result.results[0].historicalCutoffs).toHaveLength(1);
      expect(result.results[0].historicalCutoffs[0]).toMatchObject({ category: 'GM', year: 2024, round: 3, closingRank: 1200 });
      expect(result.results[0].probabilityLevel).toBe('Historical rank fit');
    });

    it('returns one college card after selected course matching and retains only the chosen branch evidence', async () => {
      cutoffService.findVerifiedCutoffs.mockResolvedValue([
        { collegeId: 'col-1', courseId: 'CS', courseName: 'Computer Science & Engineering', category: 'GM', year: 2024, round: 3, closingRank: 1200, metadata: { comedkBranchCode: 'CS' } },
        { collegeId: 'col-1', courseId: 'IS', courseName: 'Information Science & Engineering', category: 'GM', year: 2024, round: 3, closingRank: 5000, metadata: { comedkBranchCode: 'IS' } },
      ]);
      const result = await engine.predictColleges({ ...comedkDto, rank: 1000, courseSelections: ['Computer Science & IT'] });
      expect(result.totalResults).toBe(1);
      expect(result.results[0].collegeId).toBe('col-1');
      expect(result.results[0].courseId).toBe('IS');
      expect(result.results[0].historicalCutoffs).toHaveLength(1);
      expect(result.results[0].historicalCutoffs[0].sourceBranchCode).toBe('IS');
      expect(result.results[0].branches).toHaveLength(2);
      expect(result.results[0].branches?.find((branch) => branch.courseId === 'CS')?.previousYearCutoff).toBe(1200);
      expect(result.results[0].branches?.find((branch) => branch.courseId === 'IS')?.previousYearCutoff).toBe(5000);
      expect(result.results[0].branches?.every((branch) => branch.probabilityPercent === null)).toBe(true);
    });

    it('matches Bagalkot location alias while preserving course, seat type, year and round filters', async () => {
      collegeRepo.findByIds.mockResolvedValue([makeCollege({ city: 'Bagalkote', district: 'Bagalkote' })]);
      cutoffService.findVerifiedCutoffs.mockResolvedValue([{
        collegeId: 'col-1', courseId: 'CS', courseName: 'Computer Science & Engineering', category: 'KKR', year: 2024, round: 2,
        closingRank: 5000, metadata: { sourcePhase: 1, comedkBranchCode: 'CS' },
      }]);
      const result = await engine.predictColleges({ ...comedkDto, category: 'KKR', cutoffRound: 2, filters: { district: 'Bagalkot', course: 'Computer Science' } });
      expect(result.totalResults).toBe(1);
      expect(result.results[0].city).toBe('Bagalkote');
      expect(cutoffService.findVerifiedCutoffs).toHaveBeenCalledWith('COMEDK', { category: 'KKR', round: 2 });
    });

    it('does not match a selected district from unrelated postal address text', async () => {
      collegeRepo.findByIds.mockResolvedValue([makeCollege({
        city: 'Bengaluru', district: 'Bengaluru Urban', contact: { address: 'Bagalkot Road, Bengaluru' },
      })]);
      cutoffService.findVerifiedCutoffs.mockResolvedValue([{
        collegeId: 'col-1', courseId: 'CS', courseName: 'Computer Science & Engineering', category: 'GM', year: 2024, round: 3,
        closingRank: 5000,
      }]);

      const result = await engine.predictColleges({ ...comedkDto, filters: { district: 'Bagalkot' } });
      expect(result.totalResults).toBe(0);
    });

    it('shows a real COMEDK district/course college with an explicit missing-cutoff status', async () => {
      const college = makeCollege({ id: 'mysuru-college', city: 'Mysuru', district: 'Mysuru', contact: { address: 'Mysore Road, Mysuru' } });
      collegeRepo.findByExamAndDiscipline.mockResolvedValue([college]);
      collegeRepo.findByIds.mockResolvedValue([]);
      cutoffService.findVerifiedCutoffs.mockResolvedValue([]);
      const result = await engine.predictColleges({ ...comedkDto, filters: { district: 'Mysuru' } });
      expect(result.totalResults).toBe(1);
      expect(result.results[0]).toMatchObject({
        collegeId: 'mysuru-college', evidenceStatus: 'unavailable', dataStatus: 'unavailable',
        probabilityPercent: null, previousYearCutoff: null, historicalCutoffs: [],
      });
    });

    it('explains the exact COMEDK Mechanical + GM + 2024 Round 3 + Bagalkot empty result by filter stage', async () => {
      locationService.countActiveCollegesInDistrict.mockResolvedValue(0);
      collegeRepo.findByIds.mockResolvedValue([makeCollege({ id: 'mapped-bengaluru', city: 'Bengaluru' })]);
      cutoffService.findVerifiedCutoffs.mockResolvedValue([
        { collegeId: 'mapped-bengaluru', courseId: 'ME', courseName: 'Mechanical Engineering', category: 'GM', year: 2024, round: 3, closingRank: 10449, metadata: { comedkCollegeCode: 'E095', comedkBranchCode: 'ME' } },
      ]);
      const result = await engine.predictColleges({
        ...comedkDto,
        rank: 10000,
        category: 'GM',
        cutoffYear: 2024,
        cutoffRound: 3,
        courseSelections: ['Mechanical / Manufacturing / Automation'],
        filters: { district: 'Bagalkot' },
        page: 1,
        limit: 10,
      });

      expect(cutoffService.findVerifiedCutoffs).toHaveBeenCalledWith('COMEDK', { category: 'GM', round: 3 });
      expect(result.totalResults).toBe(0);
      expect(result.filterDiagnostics).toEqual({
        sourceCutoffRecords: 1,
        afterPreferredCourse: 1,
        afterAdditionalFilters: 1,
        afterLocation: 0,
        afterRankAssessment: 0,
        afterUniqueCollegeGrouping: 0,
        returnedOnPage: 0,
        rankComparisonExcludesRecords: false,
        locationCollegeCount: 0,
        districtCollegeCount: 0,
        locationCourseCollegeCount: 0,
      });
    });

    it('combines search, course, type, location, hostel and advanced filters without widening matches', async () => {
      collegeRepo.findByIds.mockResolvedValue([makeCollege({
        name: 'Bagalkote Computer College', city: 'Bagalkote', district: 'Bagalkote', collegeType: 'Autonomous',
        nirfRank: 5, placementSummary: [{ year: 2024, averagePackage: 12 }], feeBreakdown: { totalAnnualFee: 200000 },
      })]);
      cutoffService.findVerifiedCutoffs.mockResolvedValue([{
        collegeId: 'col-1', courseId: 'CS', courseName: 'Computer Science & Engineering', category: 'GM', year: 2024, round: 3,
        closingRank: 5000, metadata: { comedkBranchCode: 'CS' },
      }]);
      const result = await engine.predictColleges({ ...comedkDto, rank: 2500, filters: {
        search: 'Bagalkote Computer', course: 'Computer Science & IT', collegeType: 'Autonomous',
        district: 'Bagalkot', hostelRequired: true, maxFee: 250000, maxNirfRank: 10, minPlacementAverage: 10,
      } });
      expect(result.totalResults).toBe(1);
      expect(result.results[0].collegeId).toBe('col-1');
    });

    it('compares weaker ranks to the historical closing rank without hiding the evidence', async () => {
      const result = await engine.predictColleges({ ...comedkDto, rank: 9000 });
      expect(result.results[0].probabilityLevel).toBe('Outside historical closing rank');
      expect(result.results[0].probabilityPercent).toBeNull();
    });

    it('returns insufficient data for a COMEDK seat type that has no imported records', async () => {
      cutoffService.findVerifiedCutoffs.mockResolvedValue([]);
      await expect(engine.predictColleges({ ...comedkDto, category: 'KKR' })).rejects.toThrow(/No verified COMEDK cutoff evidence/);
      expect(collegeRepo.findByExamAndDiscipline).not.toHaveBeenCalled();
    });

    it('rejects KCET-only reservation categories on COMEDK', async () => {
      await expect(engine.predictColleges({ ...comedkDto, category: 'SC' })).rejects.toThrow(/not a valid category for COMEDK/);
      expect(cutoffService.findVerifiedCutoffs).not.toHaveBeenCalled();
    });

    it('preserves district filters on COMEDK source rows', async () => {
      collegeRepo.findByIds.mockResolvedValue([makeCollege({ district: 'Bengaluru Urban' })]);
      const result = await engine.predictColleges({ ...comedkDto, filters: { district: 'BANGALORE URBAN' } });
      expect(result.totalResults).toBe(1);
      const empty = await engine.predictColleges({ ...comedkDto, filters: { district: 'Mysuru' } });
      expect(empty.totalResults).toBe(0);
      expect(empty.insights[0]).toMatch(/No COMEDK college matches/);

      collegeRepo.findByIds.mockResolvedValue([makeCollege({ district: 'Dakshin Kannada' })]);
      const alias = await engine.predictColleges({ ...comedkDto, filters: { district: 'Dakshina Kannada' } });
      expect(alias.totalResults).toBe(1);
    });

    it('filters exclusively by the stored district and ignores postal address text', async () => {
      collegeRepo.findByIds.mockResolvedValue([makeCollege({ city: 'Bengaluru', district: 'Bengaluru Urban', contact: { address: 'Sarjapur Road, Bengaluru - 560034' } })]);
      cutoffService.findVerifiedCutoffs.mockResolvedValue([{
        collegeId: 'col-1', courseId: 'CS', courseName: 'Computer Science & Engineering', category: 'GM', year: 2024, round: 3, closingRank: 5000,
      }]);

      const districtOnly = await engine.predictColleges({ ...comedkDto, filters: { district: 'Bangalore Urban' } });
      expect(districtOnly.totalResults).toBe(1);
      const unrelatedDistrict = await engine.predictColleges({ ...comedkDto, filters: { district: 'Bengaluru Rural' } });
      expect(unrelatedDistrict.totalResults).toBe(0);
      const postalText = await engine.predictColleges({ ...comedkDto, filters: { district: 'Bangalore -560034' } });
      expect(postalText.totalResults).toBe(0);
    });
  });

  it('uses active district records for KCET discovery without presenting it as cutoff evidence', async () => {
    const college = makeCollege({ id: 'mysuru-kcet', city: 'Mysuru', district: 'Mysuru', contact: { address: 'Mysore Road, Mysuru - 570001' } });
    collegeRepo.findByExamAndDiscipline.mockResolvedValue([college]);
    kcetSourceRows = [];
    const result = await engine.predictColleges({ ...baseDto, filters: { district: 'Mysuru' } });
    expect(result.totalResults).toBe(1);
    expect(result.results[0]).toMatchObject({ evidenceStatus: 'unavailable', dataStatus: 'unavailable', historicalCutoffs: [] });
    expect(cutoffService.findVerifiedCutoffs).toHaveBeenCalledWith('KCET', { category: 'GM', round: 3 });
    expect(result.results[0].evidenceStatus).toBe('unavailable');
  });

  it('keeps a preferred branch with no cutoff evidence when another branch at that college has evidence', async () => {
    const college = makeCollege({
      id: 'mixed-evidence', district: 'Mysuru',
      courses: [
        makeCourse({ courseId: 'CSE', name: 'Computer Science & Engineering' }),
        makeCourse({ courseId: 'ISE', name: 'Information Science & Engineering' }),
      ],
    });
    collegeRepo.findByExamAndDiscipline.mockResolvedValue([college]);
    kcetColleges = [college];
    kcetSourceRows = [{ collegeId: college.id, courseId: 'CSE', courseName: 'Computer Science & Engineering', category: 'GM', year: 2023, round: 3, closingRank: 1200, source: 'official' }];

    const result = await engine.predictColleges({
      ...baseDto,
      courseSelections: ['Computer Science & Engineering (CSE)', 'Information Science & Engineering (ISE)'],
      filters: { district: 'Mysuru' },
    });

    expect(result.results).toHaveLength(1);
    expect(result.results[0].branches?.map(branch => branch.courseId).sort()).toEqual(['CSE', 'ISE']);
    expect(result.results[0].branches?.find(branch => branch.courseId === 'ISE')).toMatchObject({
      dataStatus: 'unavailable', previousYearCutoff: null, historicalCutoffs: [],
    });
  });

  it('does not infer a district from city or Bangalore PIN text in addresses', async () => {
    const college = makeCollege({ id: 'bangalore-kcet', city: 'Bengaluru', district: 'Bengaluru Urban', contact: { address: 'Bengaluru - 560034' } });
    collegeRepo.findByExamAndDiscipline.mockResolvedValue([college]);
    kcetSourceRows = [];
    locationService.countActiveCollegesInDistrict.mockResolvedValueOnce(1).mockResolvedValueOnce(0);

    const alias = await engine.predictColleges({ ...baseDto, filters: { district: 'Bangalore Urban' } });
    expect(alias.totalResults).toBe(1);
    expect(alias.results[0].evidenceStatus).toBe('unavailable');
    const pin = await engine.predictColleges({ ...baseDto, filters: { district: 'Bangalore -560034' } });
    expect(pin.totalResults).toBe(0);
    expect(pin.filterDiagnostics?.locationCollegeCount).toBe(0);
  });

  it.each([
    ['GM', 'GM', 12000],
    ['SC', 'SCG', 22000],
    ['ST', 'STG', 32000],
    ['Cat-1', '1G', 42000],
    ['2A', '2AG', 52000],
    ['2B', '2BG', 62000],
    ['3A', '3AG', 72000],
    ['3B', '3BG', 82000],
  ])('uses exact selected KCET evidence and exposes comparable same-round history for %s', async (selectedCategory, sourceCategory, closingRank) => {
    kcetSourceRows = [
      ...kcetRowsFor(kcetColleges, closingRank, sourceCategory),
      ...kcetRowsFor(kcetColleges, 1, 'DIFFERENT-CATEGORY'),
      ...kcetRowsFor(kcetColleges, closingRank + 2000, sourceCategory).map(row => ({ ...row, year: 2024 })),
    ];

    const result = await engine.predictColleges({ ...baseDto, category: selectedCategory, rank: closingRank - 1 });
    expect(result.results[0].previousYearCutoff).toBe(closingRank);
    expect(result.results[0].historicalCutoffs).toHaveLength(2);
    expect(result.results[0].historicalCutoffs).toEqual(expect.arrayContaining([
      expect.objectContaining({ year: 2023, round: 3, category: sourceCategory, closingRank }),
      expect.objectContaining({ year: 2024, round: 3, category: sourceCategory, closingRank: closingRank + 2000 }),
    ]));
    expect(cutoffService.findVerifiedCutoffs).toHaveBeenCalledWith('KCET', { category: sourceCategory, round: 3 });
    expect(result.results[0].probabilityLevel).toBe('Historical rank fit');
    expect(result.results[0].probabilityPercent).toBeNull();
  });

  it('returns one KCET college with four isolated branch cutoff comparisons', async () => {
    const college = makeCollege({ id: 'kcet-four-branches' });
    kcetColleges = [college];
    const branches = [
      ['CSE', 'Computer Science & Engineering', 150],
      ['ISE', 'Information Science & Engineering', 200],
      ['ECE', 'Electronics & Communication Engineering', 300],
      ['ME', 'Mechanical Engineering', 100],
    ] as const;
    college.courses = branches.map(([courseId, name]) => makeCourse({ courseId, name }));
    kcetSourceRows = branches.map(([courseId, courseName, closingRank]) => ({
      collegeId: college.id, courseId, courseName, category: 'GM', year: 2023, round: 3,
      closingRank, source: 'official', metadata: { openingRank: closingRank - 50 },
    }));

    const result = await engine.predictColleges({
      ...baseDto,
      rank: 200,
      courseSelections: [
        'Computer Science & Engineering (CSE)',
        'Information Science & Engineering (ISE)',
        'Electronics & Communication Engineering (ECE)',
        'Mechanical Engineering',
      ],
    });

    expect(result.results).toHaveLength(1);
    expect(result.totalResults).toBe(1);
    expect(result.results[0].collegeId).toBe(college.id);
    expect(result.results[0].branches).toHaveLength(4);
    expect(result.results[0].branches?.map(branch => [branch.courseId, branch.previousYearCutoff, branch.openingRank, branch.probabilityPercent])).toEqual([
      ['ECE', 300, 250, null], ['ISE', 200, 150, null], ['CSE', 150, 100, null], ['ME', 100, 50, null],
    ]);
    expect(result.results[0].branches?.find(branch => branch.courseId === 'ISE')?.probabilityLevel).toBe('Historical rank fit');
    expect(result.results[0].branches?.find(branch => branch.courseId === 'ECE')?.probabilityLevel).toBe('Historical rank fit');
    expect(result.results[0].branches?.find(branch => branch.courseId === 'CSE')?.probabilityLevel).toBe('Outside historical closing rank');
    expect(result.results[0].branches?.find(branch => branch.courseId === 'ME')?.probabilityLevel).toBe('Outside historical closing rank');
  });

  it('does not mix KCET branch evidence across categories, years, or rounds while grouping', async () => {
    const college = makeCollege({ id: 'kcet-isolation' });
    kcetColleges = [college];
    const valid = { collegeId: college.id, courseId: 'CSE', courseName: 'Computer Science & Engineering', category: 'GM', year: 2023, round: 3, closingRank: 1200, source: 'official' };
    kcetSourceRows = [valid];
    cutoffService.findVerifiedCutoffs.mockResolvedValue([
      valid,
      { ...valid, courseId: 'ISE', courseName: 'Information Science & Engineering', category: 'SCG', closingRank: 1 },
      { ...valid, courseId: 'ECE', courseName: 'Electronics & Communication Engineering', year: 2024 },
      { ...valid, courseId: 'ME', courseName: 'Mechanical Engineering', round: 2 },
    ]);

    const result = await engine.predictColleges({
      ...baseDto,
      courseSelections: ['Computer Science & Engineering (CSE)', 'Information Science & Engineering (ISE)', 'Electronics & Communication Engineering (ECE)', 'Mechanical Engineering'],
    });
    expect(result.totalResults).toBe(1);
    expect(result.results[0].branches?.map(branch => branch.courseId)).toEqual(['CSE']);
    expect(result.results[0].branches?.[0].historicalCutoffs[0]).toMatchObject({ category: 'GM', year: 2023, round: 3, closingRank: 1200 });
  });

  it('exposes comparable KCET history for one branch while keeping the selected prediction year exact', async () => {
    const college = makeCollege({ id: 'kcet-history' });
    kcetColleges = [college];
    kcetSourceRows = [
      { collegeId: college.id, courseId: 'CSE', courseName: 'Computer Science & Engineering', category: 'GM', year: 2022, round: 3, closingRank: 1400, source: 'official' },
      { collegeId: college.id, courseId: 'CSE', courseName: 'Computer Science & Engineering', category: 'GM', year: 2023, round: 3, closingRank: 1200, source: 'official' },
      { collegeId: college.id, courseId: 'CSE', courseName: 'Computer Science & Engineering', category: 'GM', year: 2022, round: 2, closingRank: 9000, source: 'official' },
      { collegeId: college.id, courseId: 'CSE', courseName: 'Computer Science & Engineering', category: 'SCG', year: 2022, round: 3, closingRank: 10, source: 'official' },
      { collegeId: college.id, courseId: 'ISE', courseName: 'Information Science & Engineering', category: 'GM', year: 2022, round: 3, closingRank: 1, source: 'official' },
    ];

    const result = await engine.predictColleges({ ...baseDto, rank: 1300 });
    expect(result.results).toHaveLength(1);
    expect(result.results[0].previousYearCutoff).toBe(1200);
    expect(result.results[0].probabilityLevel).toBe('Outside historical closing rank');
    expect(result.results[0].historicalCutoffs.map(row => [row.year, row.round, row.category, row.closingRank])).toEqual([
      [2022, 3, 'GM', 1400], [2023, 3, 'GM', 1200],
    ]);
    expect(result.results[0].branches?.[0].historicalCutoffs).toHaveLength(2);
  });

  it('does not substitute GM evidence when the selected KCET category has no records', async () => {
    collegeRepo.findByExamAndDiscipline.mockResolvedValue([makeCollege()]);
    kcetSourceRows = kcetRowsFor(kcetColleges, 12000, 'GM');
    await expect(engine.predictColleges({ ...baseDto, category: 'SC' })).rejects.toThrow(/No verified KCET cutoff evidence is available for SCG/);
    expect(cutoffService.findVerifiedCutoffs).toHaveBeenCalledWith('KCET', { category: 'SCG', round: 3 });
  });

  describe('ranking order', () => {
    it('changes historical-fit ordering when the student rank changes', async () => {
      const colleges = [
        makeCollege({ id: 'variable', name: 'Variable historical fit' }),
        makeCollege({ id: 'consistent', name: 'Consistent historical fit' }),
      ];
      kcetColleges = colleges;
      kcetSourceRows = [
        { collegeId: 'variable', courseId: 'CSE', courseName: 'Computer Science & Engineering', category: 'GM', year: 2023, round: 3, closingRank: 100, source: 'official' },
        { collegeId: 'variable', courseId: 'CSE', courseName: 'Computer Science & Engineering', category: 'GM', year: 2024, round: 3, closingRank: 500, source: 'official' },
        { collegeId: 'consistent', courseId: 'CSE', courseName: 'Computer Science & Engineering', category: 'GM', year: 2023, round: 3, closingRank: 300, source: 'official' },
        { collegeId: 'consistent', courseId: 'CSE', courseName: 'Computer Science & Engineering', category: 'GM', year: 2024, round: 3, closingRank: 300, source: 'official' },
      ];

      const rank200 = await engine.predictColleges({ ...baseDto, rank: 200, sortBy: 'rank_fit' });
      const rank400 = await engine.predictColleges({ ...baseDto, rank: 400, sortBy: 'rank_fit' });

      expect(rank200.results[0].collegeId).toBe('consistent');
      expect(rank400.results[0].collegeId).toBe('variable');
    });

    it('sorts primarily by NIRF ascending, with unranked colleges last', async () => {
      const colleges = [
        makeCollege({ id: 'c-unranked', name: 'Unranked College', nirfRank: undefined }),
        makeCollege({ id: 'c-100', name: 'Rank 100 College', nirfRank: 100 }),
        makeCollege({ id: 'c-50', name: 'Rank 50 College', nirfRank: 50 }),
      ];
      kcetColleges = colleges;
      kcetSourceRows = kcetRowsFor(colleges, 1000);

      const result = await engine.predictColleges(baseDto);

      expect(result.results.map(r => r.collegeName)).toEqual([
        'Rank 50 College', 'Rank 100 College', 'Unranked College',
      ]);
    });

    it('uses college name as the deterministic tie-break when probabilities are unavailable', async () => {
      const colleges = [
        makeCollege({ id: 'c-a', name: 'College A (far rank)', nirfRank: 50 }),
        makeCollege({ id: 'c-b', name: 'College B (close rank)', nirfRank: 50 }),
      ];
      kcetColleges = colleges;
      kcetSourceRows = kcetRowsFor(colleges, college => college.id === 'c-a' ? 200 : 5000);

      const result = await engine.predictColleges(baseDto);
      // Student rank 1000: College B's cutoff (5000) is far more favorable than College A's (200).
      expect(result.results[0].collegeName).toBe('College A (far rank)');
    });

    it('rejects probability sorting while the API returns no probabilities', async () => {
      const dto = { ...baseDto, sortBy: 'probability' } as any;
      await expect(engine.predictColleges(dto)).rejects.toThrow();
    });
  });

  describe('historical evidence display', () => {
    it('uses supported horizontal reservation cutoff evidence without adding a probability bonus', async () => {
      const college = makeCollege({ id: 'c-1', nirfRank: 50 });
      kcetColleges = [college];
      kcetSourceRows = [...kcetRowsFor([college], 2000), ...kcetRowsFor([college], 2200, 'GMR')];

      const withoutBonus = await engine.predictColleges(baseDto);
      const withBonus = await engine.predictColleges({
        ...baseDto,
        horizontalReservations: ['Rural Quota'],
      });

      expect(withoutBonus.results[0].probabilityPercent).toBeNull();
      expect(withBonus.results[0].probabilityPercent).toBeNull();
      expect(withBonus.results[0].rationale.horizontalReservationBonus).toBe(0);
      expect(cutoffService.findVerifiedCutoffs).toHaveBeenLastCalledWith('KCET', { category: 'GMR', round: 3 });
    });

    it('does not apply a bonus when there is no cutoff data (trendingClosingRank = 0)', async () => {
      const college = makeCollege({ id: 'c-1', nirfRank: 50 });
      kcetColleges = [college];
      kcetSourceRows = [];

      await expect(engine.predictColleges({ ...baseDto, horizontalReservations: ['Rural Quota'] })).rejects.toThrow(/No verified KCET cutoff evidence is available for GMR/);
    });

    it('uses only the selected KCET year and round while retaining the exact observed cutoff evidence', async () => {
      const college = makeCollege({ id: 'c-1', nirfRank: 50 });
      kcetColleges = [college];
      kcetSourceRows = [...kcetRowsFor([college], 42000), ...kcetRowsFor([college], 38000).map(row => ({ ...row, year: 2024 }))];

      const result = await engine.predictColleges({ ...baseDto, rank: 33000 });
      expect(result.results[0].dataStatus).toBe('complete');
      expect(result.results[0].probabilityLevel).toBe('Historical rank fit');
      expect(result.results[0].probabilityPercent).toBeNull();
      expect(result.results[0].historicalCutoffs[0]).toMatchObject({ year: 2023, round: 3, source: 'official' });
    });

    it.each([
      ['Rural Quota', 'GMR'],
      ['Kannada Medium', 'GMK'],
    ])('uses the official KEA cutoff category for %s', async (reservation, category) => {
      kcetSourceRows = kcetRowsFor(kcetColleges, 2000, category);
      await engine.predictColleges({ ...baseDto, horizontalReservations: [reservation] });
      expect(cutoffService.findVerifiedCutoffs).toHaveBeenCalledWith('KCET', { category, round: 3 });
    });

    it('rejects horizontal reservation filters that have no matching imported category', async () => {
      await expect(engine.predictColleges({ ...baseDto, horizontalReservations: ['PwD'] }))
        .rejects.toThrow(/unsupported: PwD/);
    });
  });

  describe('filters', () => {
    it('filters by collegeType', async () => {
      const colleges = [
        makeCollege({ id: 'c-gov', name: 'Gov College', collegeType: 'Government', nirfRank: 50 }),
        makeCollege({ id: 'c-priv', name: 'Private College', collegeType: 'Private', nirfRank: 60 }),
      ];
      kcetColleges = colleges;
      kcetSourceRows = kcetRowsFor(colleges, 1000);

      const result = await engine.predictColleges({ ...baseDto, filters: { collegeType: 'Government' } });
      expect(result.results.map(r => r.collegeName)).toEqual(['Gov College']);
    });

    it('filters by maxNirfRank', async () => {
      const colleges = [
        makeCollege({ id: 'c-50', name: 'Rank 50', nirfRank: 50 }),
        makeCollege({ id: 'c-300', name: 'Rank 300', nirfRank: 300 }),
      ];
      kcetColleges = colleges;
      kcetSourceRows = kcetRowsFor(colleges, 1000);

      const result = await engine.predictColleges({ ...baseDto, filters: { maxNirfRank: 100 } });
      expect(result.results.map(r => r.collegeName)).toEqual(['Rank 50']);
    });

    it('filters by minProbabilityPercent', async () => {
      const colleges = [
        makeCollege({ id: 'c-a', name: 'Strong Match', nirfRank: 50 }),
        makeCollege({ id: 'c-b', name: 'Weak Match', nirfRank: 60 }),
      ];
      kcetColleges = colleges;
      kcetSourceRows = kcetRowsFor(colleges, college => college.id === 'c-a' ? 2000 : 50);

      await expect(engine.predictColleges({ ...baseDto, filters: { minProbabilityPercent: 50 } }))
        .rejects.toThrow(/Probability filtering is unavailable/);
    });
  });

  describe('pagination', () => {
    it('paginates the sorted, filtered result set', async () => {
      const colleges = Array.from({ length: 5 }, (_, i) => makeCollege({ id: `c-${i}`, name: `College ${i}`, nirfRank: i + 1 }));
      kcetColleges = colleges;
      kcetSourceRows = kcetRowsFor(colleges, 1000);

      const result = await engine.predictColleges({ ...baseDto, limit: 2, page: 2 });
      expect(result.totalResults).toBe(5);
      expect(result.totalPages).toBe(3);
      expect(result.results.map(r => r.collegeName)).toEqual(['College 2', 'College 3']);
    });
  });

  describe('empty match handling', () => {
    it('returns an empty result set with a guiding insight when nothing matches', async () => {
      kcetSourceRows = [{ ...kcetSourceRows[0], courseName: 'Civil Engineering' }];

      const result = await engine.predictColleges(baseDto); // asks for CSE, college only has Civil
      expect(result.results).toEqual([]);
      expect(result.insights[0]).toMatch(/No KCET college matches/);
    });
  });

  describe('KCET non-Engineering discipline', () => {
    it('matches purely by discipline, ignoring courseSelections', async () => {
      const pharmacyCollege = makeCollege({
        id: 'c-pharma', name: 'Pharmacy College', nirfRank: 200,
        courses: [makeCourse({ courseId: 'BPHARM', name: 'Bachelor of Pharmacy', degreeType: 'B.Pharm', discipline: 'Pharmacy', examsAccepted: ['KCET'] })],
      });
      kcetColleges = [pharmacyCollege];
      kcetSourceRows = [{ collegeId: 'c-pharma', courseId: 'BPHARM', courseName: 'Bachelor of Pharmacy', category: 'GM', year: 2023, round: 3, closingRank: 25000, source: 'official' }];

      const result = await engine.predictColleges({
        ...baseDto, discipline: 'B-Pharma', courseSelections: undefined, rank: 20000,
      });

      expect(result.results).toHaveLength(1);
      expect(result.results[0].collegeName).toBe('Pharmacy College');
    });
  });

  describe('scholarships field', () => {
    it('attaches the student-level scholarship count to every result', async () => {
      const colleges = [makeCollege({ id: 'c-1', nirfRank: 50 })];
      kcetColleges = colleges;
      kcetSourceRows = kcetRowsFor(colleges, 1000);
      scholarshipService.countMatchingForProfile.mockResolvedValue(3);

      const result = await engine.predictColleges(baseDto);
      expect(result.results[0].scholarshipsCount).toBe(3);
    });
  });
});
