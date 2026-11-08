import { CounsellorProfileService, detectDocumentDetails } from '../../src/modules/counsellor/services/counsellor-profile.service';

describe('CounsellorProfileService', () => {
  let userRepo: any;
  let service: CounsellorProfileService;
  const baseUser = () => ({
    _id: 'u1',
    examProfiles: [{ examCode: 'JEE', rank: 100, year: 2026 }, { examCode: 'KCET', rank: 5000, year: 2026 }],
    categoryReservation: { reservationCategory: '2A', horizontalReservations: ['Rural Quota'] },
    preferences: { preferredCourses: ['CSE'], preferredCities: ['Bengaluru'], budgetMax: 200000, hostelRequired: true },
    aiPersonalization: { interestAreas: ['coding'], careerGoal: 'Software Engineer' },
    familyIncomeAnnual: 300000,
  });

  beforeEach(() => {
    userRepo = {
      findById: jest.fn().mockResolvedValue(baseUser()),
      updateProfile: jest.fn().mockResolvedValue({}),
      updateExamProfile: jest.fn().mockResolvedValue({}),
      addExamProfileIfNotExists: jest.fn().mockResolvedValue({}),
    };
    service = new CounsellorProfileService(userRepo);
  });

  it('reads the counsellor view from existing profile fields, skipping unsupported exams', async () => {
    const profile = await service.getProfile('u1');
    expect(profile).toMatchObject({
      exam: 'KCET', rank: 5000, examYear: 2026, category: '2A', horizontalReservations: ['Rural Quota'],
      preferredBranches: ['CSE'], preferredLocations: ['Bengaluru'], budgetMax: 200000, hostelRequired: true,
      familyIncomeAnnual: 300000, interests: ['coding'], careerGoal: 'Software Engineer', missing: [], memoryEnabled: true,
    });
  });

  it('lists what is missing for a new student', async () => {
    userRepo.findById.mockResolvedValue({ _id: 'u2', examProfiles: [], preferences: {}, aiPersonalization: {} });
    const profile = await service.getProfile('u2');
    expect(profile.missing).toEqual(['exam', 'rank', 'category', 'branches', 'location', 'budget', 'interests']);
  });

  it('adds a new exam profile and writes preferences with $set paths', async () => {
    await service.updateProfile('u1', { exam: 'COMEDK', rank: 7800, category: 'KKR', preferredBranches: ['CSE', 'ECE'], budgetMax: 250000 });
    expect(userRepo.addExamProfileIfNotExists).toHaveBeenCalledWith('u1', expect.objectContaining({ examCode: 'COMEDK', rank: 7800, categoryUsed: 'KKR' }));
    expect(userRepo.updateProfile).toHaveBeenCalledWith('u1', {
      'preferences.preferredExam': 'COMEDK',
      'preferences.preferredCourses': ['CSE', 'ECE'],
      'preferences.budgetMax': 250000,
    });
  });

  it('updates the rank of an existing exam profile and the KCET category', async () => {
    await service.updateProfile('u1', { exam: 'KCET', rank: 4200, category: '3B' });
    expect(userRepo.updateExamProfile).toHaveBeenCalledWith('u1', 'KCET', { rank: 4200 });
    expect(userRepo.updateProfile).toHaveBeenCalledWith('u1', expect.objectContaining({ 'categoryReservation.reservationCategory': '3B' }));
  });

  it('refuses a rank without an exam for a student with no exam profile', async () => {
    userRepo.findById.mockResolvedValue({ _id: 'u2', examProfiles: [], preferences: {} });
    await expect(service.updateProfile('u2', { rank: 100 })).rejects.toThrow(/Choose the exam/);
  });

  it('maps the profile to tool slots, keeping COMEDK KKR seat type', () => {
    expect(service.toProfileSlots({ examProfiles: [{ examCode: 'COMEDK', rank: 3000, categoryUsed: 'KKR' }], preferences: {} }))
      .toMatchObject({ exam: 'COMEDK', rank: 3000, category: 'KKR' });
    expect(service.toProfileSlots(null)).toEqual({});
  });
});

describe('detectDocumentDetails', () => {
  it('finds exam, rank and category next to their labels on a rank card', () => {
    const text = 'KARNATAKA EXAMINATIONS AUTHORITY\nUGCET-2026 (KCET) RANK CARD\nName: A Student\nEngineering Rank : 12,345\nCategory Claimed: 2AG\nRegistration 2026';
    expect(detectDocumentDetails(text)).toEqual({ exam: 'KCET', rank: 12345, category: '2A' });
  });

  it('returns nothing from an unrelated document', () => {
    expect(detectDocumentDetails('Physics 88\nChemistry 91\nMathematics 95')).toEqual({});
  });
});
