export type NeetPortfolio = 'SAFE' | 'TARGET' | 'DREAM' | 'OUTSIDE_HISTORICAL_RANGE' | 'INSUFFICIENT_DATA';

export const NEET_PORTFOLIO_THRESHOLDS = Object.freeze({ safeMaxRankToClosingRankRatio: 0.8, targetMaxRankToClosingRankRatio: 1, dreamMaxRankToClosingRankRatio: 1.2 });

export function assessNeetRank(studentRank: number, closingRank: number | null | undefined, thresholds = NEET_PORTFOLIO_THRESHOLDS) {
  if (!Number.isInteger(studentRank) || studentRank < 1) throw new Error('Student rank must be a positive integer');
  if (closingRank == null || !Number.isFinite(closingRank) || closingRank < 1) {
    return { eligibilityStatus: 'INSUFFICIENT_DATA' as const, portfolioClassification: 'INSUFFICIENT_DATA' as const, rankMargin: null };
  }
  const ratio = studentRank / closingRank;
  const portfolioClassification: NeetPortfolio = ratio <= thresholds.safeMaxRankToClosingRankRatio ? 'SAFE'
    : ratio <= thresholds.targetMaxRankToClosingRankRatio ? 'TARGET'
      : ratio <= thresholds.dreamMaxRankToClosingRankRatio ? 'DREAM' : 'OUTSIDE_HISTORICAL_RANGE';
  return {
    eligibilityStatus: studentRank <= closingRank ? 'HISTORICALLY_ELIGIBLE' as const : 'HISTORICALLY_NOT_ELIGIBLE' as const,
    portfolioClassification,
    rankMargin: closingRank - studentRank,
  };
}

export function normalizeNeetRound(label: string): { round: number; sourceRoundLabel: string } {
  const normalized = label.trim().toLowerCase();
  if (normalized === 'round 1') return { round: 1, sourceRoundLabel: label.trim() };
  if (normalized === 'round 2 final') return { round: 2, sourceRoundLabel: label.trim() };
  throw new Error(`Unsupported source round: ${label}`);
}

export function normalizeNeetCollegeName(value: string): string {
  return value.trim().replace(/\s+/g, ' ').replace(/\s+,/g, ',');
}

export function matchesNeetDimensions(row: { category: string; counsellingAuthority?: string | null; quota?: string | null }, selection: { category: string; counsellingAuthority: string; quota: string }): boolean {
  return row.category.trim().toUpperCase() === selection.category.trim().toUpperCase() &&
    row.counsellingAuthority?.trim().toUpperCase() === selection.counsellingAuthority.trim().toUpperCase() &&
    row.quota?.trim().toUpperCase() === selection.quota.trim().toUpperCase();
}

export interface NeetHistoryRecord {
  year: number; round: number; closingRank: number; collegeCode: string; course: string;
  category: string; counsellingAuthority: string; quota: string;
}

export function analyzeNeetCutoffHistory(records: NeetHistoryRecord[]) {
  const sorted = [...records].sort((a, b) => a.year - b.year || a.round - b.round);
  const years = [...new Set(sorted.map(record => record.year))].sort((a, b) => a - b);
  const latest = sorted.at(-1) ?? null;
  const comparableKey = (record: NeetHistoryRecord) => [record.collegeCode, record.course, record.round, record.category, record.counsellingAuthority, record.quota].join('|');
  const groups = new Map<string, NeetHistoryRecord[]>();
  for (const record of sorted) groups.set(comparableKey(record), [...(groups.get(comparableKey(record)) ?? []), record]);
  const missingYears = years.length > 1 ? Array.from({ length: years.at(-1)! - years[0] - 1 }, (_, index) => years[0] + index + 1).filter(year => !years.includes(year)) : [];
  return {
    records: sorted,
    yearsAvailable: years,
    missingYears,
    latest,
    insufficientData: years.length < 2,
    comparisons: [...groups.values()].map(group => ({
      collegeCode: group[0].collegeCode,
      course: group[0].course,
      round: group[0].round,
      category: group[0].category,
      counsellingAuthority: group[0].counsellingAuthority,
      quota: group[0].quota,
      yearCount: new Set(group.map(record => record.year)).size,
      ranks: group.map(record => ({ year: record.year, round: record.round, closingRank: record.closingRank })),
      fluctuation: group.length > 1 ? Math.max(...group.map(record => record.closingRank)) - Math.min(...group.map(record => record.closingRank)) : null,
    })),
  };
}
