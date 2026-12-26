import {
  detectIntent, extractBranches, extractBudget, extractCategory, extractExam, extractLocation, extractRank, extractSlots,
  locationMatches, resolveSlots, requestedCount, statedExamRanks, wantsComparisonOfPrevious,
} from '../../src/modules/counsellor/services/counsellor-slots.util';

describe('counsellor slot extraction', () => {
  describe('extractRank', () => {
    it.each([
      ['I got 5000 rank in KCET. Suggest colleges for CSE.', 5000],
      ['my rank is 12,345', 12345],
      ['KCET rank: 5k', 5000],
      ['I got 7800 in COMEDK', 7800],
      ['rank around 15000 in kcet', 15000],
      ['5000th rank', 5000],
    ])('reads the rank from "%s"', (text, rank) => {
      expect(extractRank(text)).toBe(rank);
    });

    it.each([
      'What was the KCET 2023 cutoff for RVCE?',
      'My budget is 200000 per year',
      'Fees under 2 lakh',
      'I scored 92% in PUC',
    ])('never mistakes years, fees or marks for a rank: "%s"', text => {
      expect(extractRank(text)).toBeUndefined();
    });
  });

  it('detects the exam', () => {
    expect(extractExam('comedk options')).toBe('COMEDK');
    expect(extractExam('NEET counselling')).toBe('NEET');
    expect(extractExam('my KCET rank')).toBe('KCET');
    expect(extractExam('colleges in Bengaluru')).toBeUndefined();
    expect(extractExam('Compare KCET and COMEDK admission options')).toBeUndefined();
  });

  describe('extractCategory', () => {
    it('maps cutoff-list codes to predictor categories and horizontal reservations', () => {
      expect(extractCategory('I am 2AG')).toEqual({ category: '2A', horizontal: undefined });
      expect(extractCategory('category GMR')).toEqual({ category: 'GM', horizontal: 'Rural Quota' });
      expect(extractCategory('3BK seat')).toEqual({ category: '3B', horizontal: 'Kannada Medium' });
      expect(extractCategory('SCG')).toEqual({ category: 'SC', horizontal: undefined });
    });

    it('reads plain words and profile labels', () => {
      expect(extractCategory('I belong to SC category')).toEqual({ category: 'SC' });
      expect(extractCategory('category 3B')).toEqual({ category: '3B' });
      expect(extractCategory('cat 1 student')).toEqual({ category: 'Cat-1' });
      expect(extractCategory('general merit')).toEqual({ category: 'GM' });
      expect(extractCategory('KKR seat type')).toEqual({ category: 'KKR' });
    });

    it('does not guess from unrelated words or OBC', () => {
      expect(extractCategory('St. Joseph Engineering College')).toBeUndefined();
      expect(extractCategory('I am OBC')).toBeUndefined();
    });
  });

  describe('extractBranches', () => {
    it('finds branches without double counting overlapping names', () => {
      expect(extractBranches('Electrical and Electronics Engineering').map(b => b.short)).toEqual(['EEE']);
      expect(extractBranches('CSE or ECE').map(b => b.short)).toEqual(['CSE', 'ECE']);
      expect(extractBranches('AI & ML').map(b => b.short)).toEqual(['AI & ML']);
    });

    it('ignores common two-letter words in lower case', () => {
      expect(extractBranches('suggest me colleges, my rank is 5000')).toEqual([]);
      expect(extractBranches('my rank is 5000, what about ISE?').map(b => b.short)).toEqual(['ISE']);
    });

    it('carries the COMEDK predictor label', () => {
      expect(extractBranches('CSE')[0].comedkLabel).toBe('Computer Science & IT');
    });
  });

  it('reads budgets in lakh and ignores small numbers', () => {
    expect(extractBudget('my budget is 2 lakh')).toBe(200000);
    expect(extractBudget('under ₹1.5L per year')).toBe(150000);
    expect(extractBudget('colleges under 5000 rank')).toBeUndefined();
  });

  it('normalises locations and matches messy district values', () => {
    expect(extractLocation('colleges in Bangalore')).toBe('Bengaluru');
    expect(locationMatches('Bengaluru', null, 'Bengaluru Urban')).toBe(true);
    expect(locationMatches('Mysuru', 'Mysore')).toBe(true);
    expect(locationMatches('Mysuru', 'Bengaluru')).toBe(false);
  });

  describe('detectIntent', () => {
    const intent = (q: string) => detectIntent(q, extractSlots(q));
    it.each([
      ['I got 5000 rank in KCET. Suggest colleges for CSE.', 'college_prediction'],
      ['What are my admission chances?', 'college_prediction'],
      ['Which colleges are safer choices?', 'college_prediction'],
      ['Compare these three colleges.', 'college_comparison'],
      ['RVCE vs BMSCE', 'college_comparison'],
      ['Which scholarships am I eligible for?', 'scholarships'],
      ['Can I afford this college?', 'cost_estimate'],
      ['Suggest alternative courses if I cannot get CSE.', 'alternative_branches'],
      ['Create a roadmap for becoming a software engineer.', 'roadmap'],
      ['Compare KCET and COMEDK admission options.', 'exam_comparison'],
      ['Suggest career options based on my interests', 'career_options'],
      ['What is the difference between CSE and ISE?', 'general'],
      ['Explain ECE vs EEE branches', 'general'],
      ['How do I prepare for interviews?', 'general'],
      ['What was the KCET closing rank for CSE at RV College of Engineering for GM?', 'general'],
      ['What is the cutoff for BMSCE ISE?', 'general'],
      ['I am a KCET student. Explain how I can choose an engineering college based on my rank, branch preference and placement opportunities.', 'general'],
    ])('"%s" → %s', (q, expected) => {
      expect(intent(q)).toBe(expected);
    });
  });

  it('collects exam–rank pairs stated together, newest first', () => {
    expect(statedExamRanks(['My KCET rank is 9000', 'I got 3000 in COMEDK', 'actually my KCET rank is 8000']))
      .toEqual([{ exam: 'KCET', rank: 8000 }, { exam: 'COMEDK', rank: 3000 }]);
  });

  it('spots follow-ups that refer to earlier results', () => {
    expect(wantsComparisonOfPrevious('Compare these three colleges')).toBe(true);
    expect(wantsComparisonOfPrevious('compare the top 2')).toBe(true);
    expect(wantsComparisonOfPrevious('Compare RVCE and BMSCE')).toBe(false);
    expect(requestedCount('compare the top two', 3)).toBe(2);
    expect(requestedCount('compare these colleges', 3)).toBe(3);
  });

  describe('resolveSlots', () => {
    it('reuses facts from earlier messages instead of asking again', () => {
      const slots = resolveSlots('What about ECE?', ['I got 5000 rank in KCET, category 2A. Suggest colleges for CSE.'], undefined, undefined);
      expect(slots).toMatchObject({ exam: 'KCET', rank: 5000, category: '2A' });
      expect(slots.branches.map(b => b.short)).toEqual(['ECE']);
      expect(slots.sources).toMatchObject({ rank: 'conversation', branches: 'message' });
    });

    it('falls back to the saved profile, then lets the message override it', () => {
      const profile = { exam: 'KCET', rank: 9000, category: 'GM', preferredCourses: ['CSE'], preferredLocations: ['Bangalore'] };
      expect(resolveSlots('Suggest colleges', [], undefined, profile)).toMatchObject({ exam: 'KCET', rank: 9000, location: 'Bengaluru' });
      expect(resolveSlots('My rank is 4000', [], undefined, profile).rank).toBe(4000);
    });

    it('does not pair the profile rank with a different exam named in chat', () => {
      const slots = resolveSlots('COMEDK colleges for CSE', [], undefined, { exam: 'KCET', rank: 9000 });
      expect(slots.exam).toBe('COMEDK');
      expect(slots.rank).toBeUndefined();
    });

    it('does not reuse a KCET rank stated earlier for a COMEDK question', () => {
      const slots = resolveSlots('Suggest COMEDK colleges', ['My KCET rank is 5000'], undefined, undefined);
      expect(slots.exam).toBe('COMEDK');
      expect(slots.rank).toBeUndefined();
      // A rank stated without an exam still pairs with the exam named now.
      expect(resolveSlots('Suggest COMEDK colleges', ['my rank is 5000'], undefined, undefined).rank).toBe(5000);
    });

    it('ignores a message that names two exams when deciding the exam', () => {
      const slots = resolveSlots('Suggest alternatives if I cannot get CSE', ['My KCET rank is 5000', 'Compare KCET and COMEDK'], undefined, undefined);
      expect(slots).toMatchObject({ exam: 'KCET', rank: 5000 });
    });

    it('uses remembered memory slots between message and profile', () => {
      const slots = resolveSlots('suggest colleges', [], { examCode: 'COMEDK', discipline: 'Mechanical', city: 'Mysore' }, { exam: 'KCET', rank: 100 });
      expect(slots.exam).toBe('COMEDK');
      expect(slots.branches.map(b => b.short)).toEqual(['Mechanical']);
      expect(slots.location).toBe('Mysuru');
    });
  });
});
