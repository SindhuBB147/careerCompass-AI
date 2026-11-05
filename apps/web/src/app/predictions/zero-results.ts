import type { ExamCode } from './constants';
import type { PredictCollegesRequest, PredictCollegesResponse, PredictorFilters } from './types';

export function describeEmptyResults(
  examCode: ExamCode,
  request: PredictCollegesRequest,
  filters: PredictorFilters,
  diagnostics?: PredictCollegesResponse['filterDiagnostics'],
): string {
  const district = filters.district?.trim();
  if (district && diagnostics?.districtCollegeCount === 0) {
    return `No active colleges are recorded in ${district}.`;
  }
  if (district && diagnostics?.districtCollegeCount && diagnostics.locationCollegeCount === 0) {
    return `${diagnostics.districtCollegeCount} active college${diagnostics.districtCollegeCount === 1 ? '' : 's'} exist in ${district}, but none supports ${examCode}.`;
  }
  if (district && diagnostics?.locationCollegeCount && diagnostics.locationCollegeCount > 0 && diagnostics.locationCourseCollegeCount === 0) {
    return `${diagnostics.locationCollegeCount} ${examCode} college${diagnostics.locationCollegeCount === 1 ? '' : 's'} exist in ${district}, but none matches the selected discipline and preferred branches.`;
  }
  if (filters.search && diagnostics?.afterAdditionalFilters === 0) {
    return `No college or branch matched “${filters.search}” with the current examination, branch preferences, and other filters.`;
  }
  if (diagnostics?.sourceCutoffRecords === 0) {
    return `No verified ${examCode} cutoff records are available for ${request.category ?? 'the selected category'}${request.cutoffYear ? `, ${request.cutoffYear}` : ''}${request.cutoffRound ? ` Round ${request.cutoffRound}` : ''}. No prediction was inferred.`;
  }
  if (diagnostics?.afterPreferredCourse === 0) {
    return 'Verified cutoff records exist for this examination and category/year/round, but none match the selected preferred branches.';
  }
  if (diagnostics?.afterAdditionalFilters === 0) {
    return 'Matching cutoff records exist, but the selected branch, college type, or other filters removed them.';
  }
  if (district && diagnostics?.afterLocation === 0) {
    return `Colleges exist in ${district}, but none matches the selected verified cutoff filters.`;
  }
  return 'No college matches this combination of examination, category or seat type, cutoff year, round, branch, and filters.';
}
