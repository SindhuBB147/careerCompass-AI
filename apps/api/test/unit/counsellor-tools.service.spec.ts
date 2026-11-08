import { CounsellorToolsService, ToolContext, fitForRank } from '../../src/modules/counsellor/services/counsellor-tools.service';
import { DomainException } from '../../src/common/filters/domain.exception';

function rankedCollege(id: string, name: string, branches: Array<[string, number | null]>, extra: Record<string, unknown> = {}) {
  return {
    collegeId: id, collegeName: name, city: 'Bengaluru', district: 'Bengaluru Urban', collegeType: 'Private', nirfRank: null,
    feePerYear: 100000, placementAverage: 8, courseName: branches[0][0], previousYearCutoff: branches[0][1],
    branches: branches.map(([courseName, previousYearCutoff]) => ({ courseName, previousYearCutoff, historicalCutoffs: [] })),
    ...extra,
  };
}

describe('CounsellorToolsService', () => {
  let predictionEngine: any;
  let collegeRepo: any;
  let cutoffService: any;
  let scholarshipService: any;
  let financialDashboard: any;
  let roadmapGenerator: any;
  let careerCatalog: any;
  let tools: CounsellorToolsService;

  const ctx = (query: string, overrides: Partial<ToolContext> = {}): ToolContext => ({
    userId: 'u1', query, previousUserMessages: [], previousBlocks: [], profile: {}, user: { examProfiles: [] }, ...overrides,
  });

  beforeEach(() => {
    predictionEngine = { predictColleges: jest.fn() };
    collegeRepo = { findMentionedInText: jest.fn().mockResolvedValue([]), findByIds: jest.fn().mockResolvedValue([]) };
    cutoffService = {
      getVerifiedCoverage: jest.fn().mockResolvedValue([
        { year: 2023, round: 3, records: 8000, colleges: 200 },
        { year: 2023, round: 2, records: 10000, colleges: 210 },
        { year: 2023, round: 1, records: 10700, colleges: 220 },
      ]),
      findCollegeCutoffsForContext: jest.fn().mockResolvedValue([]),
    };
    scholarshipService = { getRecommended: jest.fn().mockResolvedValue([]) };
    financialDashboard = { getDashboard: jest.fn() };
    roadmapGenerator = { getOrGenerate: jest.fn(), resolveDefaultCareerId: jest.fn().mockResolvedValue(null) };
    careerCatalog = {
      listSummaries: jest.fn().mockResolvedValue([
        { careerId: 'software-engineer', name: 'Software Engineer', category: 'engineering_tech', description: 'Builds software.', tags: ['coding'] },
        { careerId: 'data-scientist', name: 'Data Scientist', category: 'engineering_tech', description: 'Works with data.', tags: ['data'] },
        { careerId: 'medical-careers', name: 'Medical Careers', category: 'medical_health', description: 'Healthcare paths.', tags: ['mbbs'] },
      ]),
    };
    tools = new CounsellorToolsService(predictionEngine, collegeRepo, cutoffService, scholarshipService, financialDashboard, roadmapGenerator, careerCatalog);
  });

  it('labels rank fit without inventing probabilities', () => {
    expect(fitForRank(5000, 7000)).toEqual({ fit: 'safer', margin: 2000 });
    expect(fitForRank(5000, 5200)).toEqual({ fit: 'target', margin: 200 });
    expect(fitForRank(5000, 4600)).toEqual({ fit: 'reach', margin: -400 });
    expect(fitForRank(5000, 3000).fit).toBe('outside');
    expect(fitForRank(5000, null)).toEqual({ fit: 'no-data', margin: null });
  });

  describe('college prediction', () => {
    it('calls College Prediction with the stated exam, rank, branch and the latest verified round', async () => {
      predictionEngine.predictColleges.mockResolvedValue({
        results: [
          rankedCollege('c1', 'Alpha College', [['Computer Science & Engineering', 5600]]),
          rankedCollege('c2', 'Beta Institute', [['Computer Science & Engineering', 9000]]),
          rankedCollege('c3', 'Gamma University', [['Computer Science & Engineering', 4700]]),
          rankedCollege('c4', 'Too Hard College', [['Computer Science & Engineering', 900]]),
        ],
      });

      const result = await tools.run(ctx('I got 5000 rank in KCET. Suggest colleges for CSE.'));

      expect(result.intent).toBe('college_prediction');
      const dto = predictionEngine.predictColleges.mock.calls[0][0];
      expect(dto).toMatchObject({
        examCode: 'KCET', rank: 5000, category: 'GM', cutoffYear: 2023, cutoffRound: 3, discipline: 'Engineering',
        courseSelections: ['Computer Science & Engineering (CSE)'], sortBy: 'rank_fit',
      });
      const block: any = result.blocks.find(b => b.type === 'college_predictions');
      expect(block.rows.map((r: any) => [r.collegeName, r.bestFit])).toEqual([
        ['Alpha College', 'target'], ['Beta Institute', 'safer'], ['Gamma University', 'reach'],
      ]);
      expect(block.totalMatches).toBe(2);
      expect(block.probabilityNote).toMatch(/one year isn't enough evidence for a percentage/);
      expect(result.summary).toMatch(/General Merit \(GM\)/); // assumed category is disclosed
      expect(result.contextItems[0]).toMatchObject({ type: 'tool_summary' });
      expect(result.contextItems.some(i => i.type === 'tool_result')).toBe(true);
      expect(result.followUps[0]).toMatch(/Compare the top 3 colleges/);
    });

    it('asks only for what is missing and never calls the predictor without a rank', async () => {
      const result = await tools.run(ctx('Which colleges can I get for CSE?'));
      expect(predictionEngine.predictColleges).not.toHaveBeenCalled();
      const request: any = result.blocks.find(b => b.type === 'profile_request');
      expect(request.fields).toEqual(['exam', 'rank', 'category']);
      expect(request.known).toMatchObject({ branches: 'CSE' });
      expect(result.summary).toMatch(/I won't guess a rank/);
    });

    it('uses the profile rank and filters by the preferred location', async () => {
      predictionEngine.predictColleges.mockResolvedValue({
        results: [
          rankedCollege('c1', 'City College', [['Computer Science & Engineering', 6000]]),
          rankedCollege('c2', 'Mysuru College', [['Computer Science & Engineering', 6000]], { city: 'Mysuru', district: 'Mysuru' }),
        ],
      });
      const result = await tools.run(ctx('Suggest colleges in Mysore', { profile: { exam: 'KCET', rank: 5500, category: '2A', preferredCourses: ['CSE'] } }));
      expect(predictionEngine.predictColleges.mock.calls[0][0]).toMatchObject({ rank: 5500, category: '2A' });
      const block: any = result.blocks.find(b => b.type === 'college_predictions');
      expect(block.rows.map((r: any) => r.collegeName)).toEqual(['Mysuru College']);
      expect(block.location).toBe('Mysuru');
    });

    it('falls back to an earlier round when the latest has no rows for the category', async () => {
      predictionEngine.predictColleges
        .mockRejectedValueOnce(new DomainException('INSUFFICIENT_DATA', 'No verified KCET cutoff evidence is available for 2AR', 422))
        .mockResolvedValueOnce({ results: [rankedCollege('c1', 'Alpha', [['Computer Science & Engineering', 6000]])] });
      const result = await tools.run(ctx('KCET rank 5000, 2AR, CSE colleges'));
      expect(predictionEngine.predictColleges.mock.calls.map((c: any[]) => c[0].cutoffRound)).toEqual([3, 2]);
      expect(predictionEngine.predictColleges.mock.calls[0][0]).toMatchObject({ category: '2A', horizontalReservations: ['Rural Quota'] });
      expect((result.blocks[0] as any).round).toBe(2);
    });

    it('continues a prediction when a follow-up only changes the branch', async () => {
      predictionEngine.predictColleges.mockResolvedValue({ results: [] });
      const previousBlocks: any = [[{ type: 'college_predictions', rows: [] }]];
      const result = await tools.run(ctx('what about ECE?', { previousUserMessages: ['I got 5000 rank in KCET'], previousBlocks }));
      expect(result.intent).toBe('college_prediction');
      expect(predictionEngine.predictColleges.mock.calls[0][0]).toMatchObject({
        rank: 5000, courseSelections: ['Electronics & Communication Engineering (ECE)'],
      });
    });

    it('turns a module failure into a notice instead of failing the answer', async () => {
      predictionEngine.predictColleges.mockRejectedValue(new Error('mongo down'));
      const result = await tools.run(ctx('KCET rank 5000 colleges'));
      expect(result.blocks[0]).toMatchObject({ type: 'notice', tone: 'warning' });
      expect(result.summary).toBeUndefined();
    });
  });

  it('suggests alternative branches with the predictor when the rank is known', async () => {
    predictionEngine.predictColleges.mockResolvedValue({ results: [] });
    await tools.run(ctx('Suggest alternative courses if I cannot get CSE', { profile: { exam: 'KCET', rank: 20000 } }));
    const labels = predictionEngine.predictColleges.mock.calls[0][0].courseSelections;
    expect(labels).toEqual(expect.arrayContaining(['Information Science & Engineering (ISE)', 'Artificial Intelligence & Machine Learning (AI & ML)']));
    expect(labels).not.toContain('Computer Science & Engineering (CSE)');
  });

  describe('college comparison', () => {
    const college = (id: string, name: string, extra: Record<string, unknown> = {}) => ({
      _id: id, name, slug: name.toLowerCase().replace(/\s/g, '-'), city: 'Bengaluru', collegeType: 'Private',
      accreditation: {}, feeBreakdown: { tuitionFee: 200000 }, hostelInfo: {}, courses: [{ name: 'Computer Science Engineering', feePerYear: 210000 }],
      placementSummary: [{ year: 2024, averagePackage: 9, highestPackage: 40, topRecruiters: ['A', 'B'] }], ...extra,
    });

    it('compares the colleges from the previous answer when asked to "compare these"', async () => {
      collegeRepo.findByIds.mockResolvedValue([
        college('c1', 'Alpha', { accreditation: { nirfRank: 120 } }),
        college('c2', 'Beta', { feeBreakdown: { tuitionFee: 150000 }, courses: [] }),
        college('c3', 'Gamma', { placementSummary: [] }),
      ]);
      const previousBlocks: any = [[{ type: 'college_predictions', rows: [{ collegeId: 'c1' }, { collegeId: 'c2' }, { collegeId: 'c3' }, { collegeId: 'c4' }] }]];
      const result = await tools.run(ctx('Compare these three colleges', { previousBlocks }));
      expect(collegeRepo.findByIds).toHaveBeenCalledWith(['c1', 'c2', 'c3']);
      const block: any = result.blocks.find(b => b.type === 'college_comparison');
      expect(block.colleges.map((c: any) => c.collegeName)).toEqual(['Alpha', 'Beta', 'Gamma']);
      const nirf = block.rows.find((r: any) => r.label === 'NIRF rank');
      expect(nirf.cells.map((c: any) => c.value)).toEqual(['#120', 'Not on file', 'Not on file']);
      const placements = block.rows.find((r: any) => r.label === 'Placements (latest)');
      expect(placements.cells[2]).toEqual({ value: 'Not on file', verified: false });
      expect(block.highlights.join(' ')).toMatch(/Lowest fee:.*Beta/);
    });

    it('asks which colleges to compare when none are named or shown', async () => {
      const result = await tools.run(ctx('Compare colleges for me'));
      expect(result.blocks[0]).toMatchObject({ type: 'profile_request', fields: ['college'] });
    });
  });

  it('builds a cost estimate that marks verified and estimated lines', async () => {
    collegeRepo.findMentionedInText.mockResolvedValue([{ _id: 'c1', name: 'Alpha', courses: [{ courseId: 'cse', name: 'Computer Science Engineering', feePerYear: 200000 }] }]);
    financialDashboard.getDashboard.mockResolvedValue({
      feeBreakdown: { durationYears: 4, totalProgramCost: 1200000, yearly: [{ year: 1, total: 300000, lineItems: [
        { label: 'Tuition', amount: 200000, source: 'db' }, { label: 'Books', amount: 100000, source: 'estimated' },
      ] }] },
      scholarshipSavings: { totalEstimatedSavings: 50000 }, netFinancialBurden: 1150000, loanAmountNeeded: 400000, estimatedEmi: 5000,
    });
    const result = await tools.run(ctx('Can I afford Alpha with a budget of 2 lakh?', { profile: { hostelRequired: false } }));
    expect(financialDashboard.getDashboard).toHaveBeenCalledWith('u1', { collegeId: 'c1', courseId: 'cse', hostelRequired: false });
    const block: any = result.blocks.find(b => b.type === 'cost_estimate');
    expect(block.firstYear).toEqual([
      { label: 'Tuition', amount: 200000, source: 'verified' }, { label: 'Books', amount: 100000, source: 'estimated' },
    ]);
    expect(block).toMatchObject({ budgetMax: 200000, withinBudget: false });
    expect(result.summary).toMatch(/is below/);
  });

  it('generates and saves a roadmap for the named career', async () => {
    roadmapGenerator.getOrGenerate.mockResolvedValue({
      careerName: 'Software Engineer', analytics: { completionPercent: 0 },
      phases: [{ label: 'Year 1', order: 1, milestones: [{ title: 'Learn DSA', category: 'skill', estimatedWeeks: 8, status: 'not_started', skills: ['Arrays'], certifications: [], projects: [{ title: 'CLI app' }] }] }],
    });
    const result = await tools.run(ctx('Create a roadmap for becoming a software engineer'));
    expect(roadmapGenerator.getOrGenerate).toHaveBeenCalledWith('u1', 'software-engineer');
    expect(result.blocks[0]).toMatchObject({ type: 'roadmap', careerName: 'Software Engineer', saved: true, totalMilestones: 1 });
  });

  it('compares KCET and COMEDK using only ranks stated for each exam', async () => {
    predictionEngine.predictColleges.mockResolvedValue({ results: [rankedCollege('c1', 'Alpha', [['Computer Science & Engineering', 6000]])] });
    const result = await tools.run(ctx('Compare KCET and COMEDK admission options', { previousUserMessages: ['My KCET rank is 5000'] }));
    expect(result.intent).toBe('exam_comparison');
    const block: any = result.blocks.find(b => b.type === 'exam_overview');
    expect(block.rows.find((r: any) => r.exam === 'KCET')).toMatchObject({ studentRank: 5000, inRange: 1 });
    expect(block.rows.find((r: any) => r.exam === 'COMEDK').studentRank).toBeUndefined();
    expect(predictionEngine.predictColleges).toHaveBeenCalledTimes(1);
  });

  it('offers to save a newly stated rank to the profile, but never saves it itself', async () => {
    predictionEngine.predictColleges.mockResolvedValue({ results: [] });
    const result = await tools.run(ctx('I got 5000 rank in KCET', { profile: { exam: 'KCET', rank: 9000 } }));
    const update: any = result.blocks.find(b => b.type === 'profile_update');
    expect(update.updates).toMatchObject({ exam: 'KCET', rank: 5000 });
  });

  it('lists scholarships with eligibility, deadline and only the official link on file', async () => {
    scholarshipService.getRecommended.mockResolvedValue([{
      tierLabel: 'Recommended',
      eligibility: { verdict: 'eligible', reasons: { passed: ['Category matches'], failed: [], unknown: [] } },
      scholarship: {
        _id: 's1', name: 'SSP Post-Matric', provider: 'government', providerName: 'Govt of Karnataka', applicationDeadline: new Date(Date.now() + 5 * 86_400_000),
        awardAmount: { type: 'fixed', value: 20000 }, eligibility: { maxIncome: 250000, categories: ['SC'] }, documents: ['Income certificate'],
        links: { applyLink: 'https://ssp.karnataka.gov.in' },
      },
    }]);
    const result = await tools.run(ctx('Which scholarships am I eligible for?', { user: { examProfiles: [] } }));
    const block: any = result.blocks.find(b => b.type === 'scholarships');
    expect(block.items[0]).toMatchObject({ name: 'SSP Post-Matric', award: '₹20,000', incomeLimit: 250000, applyUrl: 'https://ssp.karnataka.gov.in', daysLeft: 5, verdict: 'Eligible' });
    expect(block.missingProfile).toEqual(['family income', 'category', 'home state']);
  });
});
