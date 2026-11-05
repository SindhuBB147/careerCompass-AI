import { describe, expect, it } from 'vitest';
import { describeEmptyResults } from './zero-results';
import type { PredictCollegesRequest, PredictCollegesResponse } from './types';

const request: PredictCollegesRequest = {
  examCode: 'KCET', rank: 5000, category: 'GM', cutoffYear: 2023, cutoffRound: 3,
  courseSelections: ['Computer Science & Engineering (CSE)'],
};
const diagnostics = (overrides: Partial<NonNullable<PredictCollegesResponse['filterDiagnostics']>> = {}): NonNullable<PredictCollegesResponse['filterDiagnostics']> => ({
  sourceCutoffRecords: 0, afterPreferredCourse: 0, afterAdditionalFilters: 0, afterLocation: 0,
  afterRankAssessment: 0, afterUniqueCollegeGrouping: 0, returnedOnPage: 0,
  rankComparisonExcludesRecords: false, districtCollegeCount: 0, ...overrides,
});

describe('prediction zero-result explanation', () => {
  it('distinguishes an empty district from colleges that do not support the selected examination', () => {
    expect(describeEmptyResults('COMEDK', { ...request, examCode: 'COMEDK' }, { district: 'Bagalkot' }, diagnostics({ districtCollegeCount: 0 }))).toMatch(/No active colleges are recorded/);
    expect(describeEmptyResults('COMEDK', { ...request, examCode: 'COMEDK' }, { district: 'Bagalkot' }, diagnostics({ districtCollegeCount: 5, locationCollegeCount: 0 }))).toMatch(/5 active colleges exist.*none supports COMEDK/);
  });

  it('distinguishes colleges in the district from no matching preferred branch', () => {
    expect(describeEmptyResults('KCET', request, { district: 'Bengaluru Urban' }, diagnostics({ districtCollegeCount: 14, locationCollegeCount: 14, locationCourseCollegeCount: 0 }))).toMatch(/14 KCET colleges exist.*none matches/);
  });

  it('reports an unsupported exact cutoff combination', () => {
    expect(describeEmptyResults('KCET', request, {}, diagnostics())).toMatch(/KCET cutoff records.*GM, 2023 Round 3/);
  });

  it('reports search text as the cause when it removes all candidates', () => {
    expect(describeEmptyResults('COMEDK', { ...request, examCode: 'COMEDK' }, { search: 'No Such College' }, diagnostics({ afterAdditionalFilters: 0 }))).toMatch(/No college or branch matched “No Such College”/);
  });
});
