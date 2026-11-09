import { analyzeNeetCutoffHistory, assessNeetRank, matchesNeetDimensions, normalizeNeetRound } from '../../../src/modules/predictions/utils/neet-assessment.util';

describe('NEET historical assessment', () => {
  it('classifies rank boundary values with configured portfolio thresholds', () => {
    expect(assessNeetRank(800, 1000).portfolioClassification).toBe('SAFE');
    expect(assessNeetRank(1000, 1000)).toEqual({ eligibilityStatus: 'HISTORICALLY_ELIGIBLE', portfolioClassification: 'TARGET', rankMargin: 0 });
    expect(assessNeetRank(1201, 1000).portfolioClassification).toBe('OUTSIDE_HISTORICAL_RANGE');
    expect(assessNeetRank(1100, 1000)).toEqual({ eligibilityStatus: 'HISTORICALLY_NOT_ELIGIBLE', portfolioClassification: 'DREAM', rankMargin: -100 });
  });

  it('returns insufficient data without creating a replacement rank', () => {
    expect(assessNeetRank(100, null)).toEqual({ eligibilityStatus: 'INSUFFICIENT_DATA', portfolioClassification: 'INSUFFICIENT_DATA', rankMargin: null });
  });

  it('matches category, authority, and quota as an exact comparable key', () => {
    const selection = { category: 'GM', counsellingAuthority: 'KEA', quota: 'General pool' };
    expect(matchesNeetDimensions({ category: 'gm', counsellingAuthority: 'kea', quota: 'General pool' }, selection)).toBe(true);
    expect(matchesNeetDimensions({ category: 'GM', counsellingAuthority: 'MCC', quota: 'General pool' }, selection)).toBe(false);
    expect(matchesNeetDimensions({ category: 'GM', counsellingAuthority: 'KEA', quota: 'AIQ' }, selection)).toBe(false);
    expect(matchesNeetDimensions({ category: 'SC', counsellingAuthority: 'KEA', quota: 'General pool' }, selection)).toBe(false);
  });

  it('preserves the published round label while mapping the common round key', () => {
    expect(normalizeNeetRound('Round 2 Final')).toEqual({ round: 2, sourceRoundLabel: 'Round 2 Final' });
    expect(() => normalizeNeetRound('Stray Vacancy')).toThrow('Unsupported source round');
  });

  it('keeps authority/quota histories separate and reports missing years', () => {
    const analysis = analyzeNeetCutoffHistory([
      { collegeCode: 'M001', course: 'MBBS', year: 2024, round: 1, closingRank: 2000, category: 'GM', counsellingAuthority: 'KEA', quota: 'General' },
      { collegeCode: 'M001', course: 'MBBS', year: 2026, round: 1, closingRank: 2500, category: 'GM', counsellingAuthority: 'KEA', quota: 'General' },
      { collegeCode: 'M001', course: 'MBBS', year: 2026, round: 1, closingRank: 5000, category: 'GM', counsellingAuthority: 'MCC', quota: 'AIQ' },
    ]);
    expect(analysis.missingYears).toEqual([2025]);
    expect(analysis.comparisons).toHaveLength(2);
    expect(analysis.comparisons.find(item => item.counsellingAuthority === 'KEA')?.fluctuation).toBe(500);
    expect(analysis.insufficientData).toBe(false);
  });
});
