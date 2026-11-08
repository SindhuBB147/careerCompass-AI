import {
  ContextAggregatorService,
  detectBranchInQuery,
  detectCategoryInQuery,
  detectExamInQuery,
} from '../../src/modules/counsellor/services/context-aggregator.service';
import { normalizeForMention } from '../../src/modules/colleges/repositories/college.repository';

describe('counsellor query slot detection', () => {
  it('detects exam, category and branch the way students type them', () => {
    const q = 'What was the KCET closing rank for CSE at RV College of Engineering for GM?';
    expect(detectExamInQuery(q)).toBe('KCET');
    expect(detectCategoryInQuery(q)).toBe('GM');
    expect(detectBranchInQuery(q)?.label).toBe('Computer Science');
    expect(detectExamInQuery('COMEDK cutoff for ECE at BMSCE')).toBe('COMEDK');
    expect(detectCategoryInQuery('2AG rank for ISE')).toBe('2AG');
    expect(detectCategoryInQuery('KKR seat in COMEDK')).toBe('KKR');
    expect(detectBranchInQuery('electronics and communication cutoff')?.label).toBe('Electronics & Communication');
  });

  it('does not read "St." in a college name as the ST category', () => {
    expect(detectCategoryInQuery("cutoff at St. Joseph's Engineering College")).toBeNull();
    expect(detectCategoryInQuery('ST category closing rank')).toBe('STG');
  });

  it('normalises punctuation so "R.V." matches "RV"', () => {
    expect(normalizeForMention('R.V. College of Engineering')).toBe('rv college of engineering');
    expect(normalizeForMention('SDM College of Engineering & Technology')).toBe('sdm college of engineering and technology');
  });
});

describe('ContextAggregatorService — verified cutoffs for named colleges', () => {
  const rvce = { _id: 'c-rvce', name: 'R.V. College of Engineering', city: 'Bengaluru', courses: [], placementSummary: [{ year: 2025, averagePackage: 15.24, highestPackage: 67 }] };
  let collegeRepo: any;
  let cutoffService: any;
  let service: ContextAggregatorService;

  beforeEach(() => {
    collegeRepo = { search: jest.fn().mockResolvedValue({ results: [] }), findMentionedInText: jest.fn().mockResolvedValue([rvce]) };
    cutoffService = { getTrend: jest.fn().mockResolvedValue([]), findCollegeCutoffsForContext: jest.fn() };
    const userRepo = { findById: jest.fn().mockResolvedValue(null) };
    service = new ContextAggregatorService(
      userRepo as any, collegeRepo, cutoffService, { getPrediction: jest.fn() } as any, { getMatched: jest.fn() } as any,
      { getDashboard: jest.fn() } as any, { getOrGenerate: jest.fn() } as any,
      { listForUser: jest.fn().mockResolvedValue({ notifications: [] }) } as any, { listRecentForUser: jest.fn().mockResolvedValue([]) } as any,
    );
  });

  it('uses the college named in a natural-language question and grounds it in verified rows', async () => {
    cutoffService.findCollegeCutoffsForContext.mockResolvedValue([
      { courseName: 'Computer Science Engineering', year: 2023, round: 1, closingRank: 242, metadata: { sourceFile: 'ENGG_CUTOFF_2023_GENenglish.pdf' } },
      { courseName: 'Computer Science Engineering', year: 2023, round: 2, closingRank: 260 },
    ]);
    const { structuredContext } = await service.gather('u1', 'What was the KCET closing rank for CSE at RV College of Engineering for GM?');

    expect(collegeRepo.search).not.toHaveBeenCalled();
    const call = cutoffService.findCollegeCutoffsForContext.mock.calls[0];
    expect(call[0]).toBe('c-rvce');
    expect(call[1]).toMatchObject({ examCode: 'KCET', category: 'GM' });
    expect(call[1].coursePattern.test('Computer Science Engineering')).toBe(true);
    const cutoff = structuredContext.find(i => i.type === 'cutoff');
    expect(cutoff?.title).toBe('Verified KCET GM Computer Science closing ranks at R.V. College of Engineering');
    expect(cutoff?.content).toContain('Computer Science Engineering (2023): R1 242, R2 260');
    expect(cutoff?.content).toContain('ENGG_CUTOFF_2023_GENenglish.pdf');
    // Placement text uses the average package the data actually has, not "undefined".
    const college = structuredContext.find(i => i.type === 'college');
    expect(college?.content).toContain('average package ₹15.24 LPA');
    expect(college?.content).not.toContain('undefined');
  });

  it('adds an explicit "no verified record" item instead of nothing when rows are missing', async () => {
    cutoffService.findCollegeCutoffsForContext.mockResolvedValue([]);
    const { structuredContext } = await service.gather('u1', 'COMEDK KKR cutoff for civil at RVCE');
    const cutoff = structuredContext.find(i => i.type === 'cutoff_missing');
    expect(cutoff?.title).toBe('No verified COMEDK KKR Civil cutoff at R.V. College of Engineering');
    expect(structuredContext.some(i => i.type === 'cutoff')).toBe(false);
  });

  it('falls back to the existing whole-query search when no college is named', async () => {
    collegeRepo.findMentionedInText.mockResolvedValue([]);
    await service.gather('u1', 'Which college is best for CSE?');
    expect(collegeRepo.search).toHaveBeenCalled();
    expect(cutoffService.findCollegeCutoffsForContext).not.toHaveBeenCalled();
  });
});
