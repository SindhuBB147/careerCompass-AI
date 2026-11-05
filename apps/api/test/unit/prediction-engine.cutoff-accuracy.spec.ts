import { PredictionEngineService } from '../../src/modules/predictions/services/prediction-engine.service';
import { PredictCollegesDto } from '../../src/modules/predictions/dto/predict-colleges.dto';

describe('PredictionEngineService exact cutoff evidence', () => {
  let engine: PredictionEngineService;
  let collegeRepo: any;
  let cutoffService: any;

  const dto: PredictCollegesDto = {
    examCode: 'KCET', rank: 1200, category: 'GM', discipline: 'Engineering',
    courseSelections: ['Computer Science & Engineering (CSE)'], cutoffYear: 2023, cutoffRound: 3,
    sortBy: 'nirf', page: 1, limit: 20,
  };
  const row = (overrides: any = {}) => ({
    collegeId: 'college-1', courseId: 'CSE', courseName: 'Computer Science & Engineering',
    category: 'GM', year: 2023, round: 3, closingRank: 1200, source: 'official', ...overrides,
  });
  const college = { id: 'college-1', name: 'Verified College', city: 'Bengaluru', district: 'Bengaluru Urban',
    courses: [], collegeType: 'Private', isVerified: true };

  beforeEach(() => {
    collegeRepo = { findByIds: jest.fn().mockResolvedValue([college]) };
    cutoffService = {
      countVerifiedCutoffs: jest.fn().mockResolvedValue(100),
      findVerifiedCutoffs: jest.fn().mockResolvedValue([row()]),
    };
    const scholarships = { countMatchingForProfile: jest.fn().mockResolvedValue(0) };
    const locations = { countActiveCollegesInDistrict: jest.fn().mockResolvedValue(1) };
    engine = new PredictionEngineService(collegeRepo, cutoffService, scholarships as any, locations as any);
  });

  it('uses the selected KEA code, year and round, and treats an equal rank as a historical fit', async () => {
    const result = await engine.predictColleges(dto);
    expect(cutoffService.findVerifiedCutoffs).toHaveBeenCalledWith('KCET', { category: 'GM', round: 3 });
    expect(result.results[0]).toMatchObject({ collegeName: 'Verified College', courseName: 'Computer Science & Engineering', probabilityPercent: null, probabilityLevel: 'Historical rank fit' });
  });

  it('maps only the selected category and does not substitute GM evidence', async () => {
    cutoffService.findVerifiedCutoffs.mockResolvedValue([row({ category: 'GM' })]);
    await expect(engine.predictColleges({ ...dto, category: 'SC' })).rejects.toThrow(/No verified KCET cutoff evidence is available for SCG/);
    expect(cutoffService.findVerifiedCutoffs).toHaveBeenCalledWith('KCET', { category: 'SCG', round: 3 });
  });

  it('includes cutoff-mapped branches even when catalog courses omit KCET from examsAccepted', async () => {
    const result = await engine.predictColleges(dto);
    expect(collegeRepo.findByIds).toHaveBeenCalledWith(['college-1']);
    expect(result.results.map(item => item.courseId)).toEqual(['CSE']);
  });

  it('labels a numerically worse rank outside the historical closing rank', async () => {
    const result = await engine.predictColleges({ ...dto, rank: 1201 });
    expect(result.results[0].probabilityLevel).toBe('Outside historical closing rank');
  });
});
