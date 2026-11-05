'use client';

import Link from 'next/link';
import { useState } from 'react';
import type { RankedCollegeResult } from '../types';
import type { ExamCode } from '../constants';
import styles from '../prediction.module.css';

interface Props {
  result: RankedCollegeResult;
  examCode: ExamCode;
  selected: boolean;
  onToggleCompare: (collegeId: string) => void;
  compareDisabled: boolean;
}

type CollegeTab = 'Overview' | 'Branch Predictions' | 'Cutoff History';
type BranchEntry = NonNullable<RankedCollegeResult['branches']>[number];

function comparableCutoffs(branch: BranchEntry) {
  const byYear = new Map<number, (typeof branch.historicalCutoffs)[number]>();
  for (const cutoff of branch.historicalCutoffs) {
    const current = byYear.get(cutoff.year);
    if (!current || cutoff.round > current.round) byYear.set(cutoff.year, cutoff);
  }
  return Array.from(byYear.values());
}

function historicalFit(branch: BranchEntry, fallbackRank: number) {
  const cutoffs = comparableCutoffs(branch);
  const rank = branch.studentRank ?? fallbackRank;
  const fits = cutoffs.filter(cutoff => rank <= cutoff.closingRank).length;
  const rate = cutoffs.length ? fits / cutoffs.length : -1;
  const label = cutoffs.length < 2 ? 'Insufficient historical evidence'
    : rate >= 0.75 ? 'Strong historical rank fit'
      : rate > 0 ? 'Moderate historical rank fit' : 'Lower historical rank fit';
  return { cutoffs, fits, rate, label };
}

export function ResultCard({ result, examCode, selected, onToggleCompare, compareDisabled }: Props) {
  const [activeTab, setActiveTab] = useState<CollegeTab>('Overview');
  const branches = result.branches ?? [];
  const detailBranches: BranchEntry[] = branches.length ? branches : [{
    courseId: result.courseId,
    courseName: result.courseName,
    openingRank: result.historicalCutoffs.at(-1)?.openingRank ?? null,
    studentRank: result.rationale.studentRank,
    probabilityPercent: result.probabilityPercent,
    probabilityLevel: result.probabilityLevel,
    previousYearCutoff: result.previousYearCutoff,
    dataStatus: result.dataStatus,
    historicalCutoffs: result.historicalCutoffs,
  }];
  const location = [result.city, result.district].filter((value, index, all): value is string => Boolean(value) && all.indexOf(value) === index).join(' · ') || 'Location unavailable';
  const bestFit = detailBranches.map(branch => historicalFit(branch, result.rationale.studentRank))
    .sort((a, b) => b.rate - a.rate || b.cutoffs.length - a.cutoffs.length)[0];

  function renderHistory(branch: BranchEntry) {
    const { cutoffs: comparable, fits, rate, label } = historicalFit(branch, result.rationale.studentRank);

    return (
      <div className={styles.historyBlock} key={branch.courseId}>
        <h4>{branch.courseName}</h4>
        {comparable.length > 0 && <p className={styles.historyFit}>
          {label}: {fits} of {comparable.length} years{comparable.length >= 2 ? ` (${Math.round(rate * 100)}% historical fit rate)` : ''} · Probability unavailable
        </p>}
        {branch.historicalCutoffs.length > 0 ? <ul className={styles.historyList}>
          {branch.historicalCutoffs.map(cutoff => <li key={[cutoff.year, cutoff.round, cutoff.phase ?? '', cutoff.category, cutoff.sourceBranchCode ?? '', cutoff.openingRank ?? '', cutoff.closingRank].join(':')}>
            <span>{cutoff.year} · Round {cutoff.round}{cutoff.phase ? ` · Phase ${cutoff.phase}` : ''}</span>
            <span>{examCode === 'COMEDK' ? 'Seat type' : 'Category'}: {cutoff.category}</span>
            <span>Opening {cutoff.openingRank == null ? '—' : `#${cutoff.openingRank.toLocaleString('en-IN')}`}</span>
            <span>Closing #{cutoff.closingRank.toLocaleString('en-IN')}</span>
          </li>)}
        </ul> : <p className={styles.noHistory}>No verified cutoff history is available for this branch and filter combination.</p>}
      </div>
    );
  }

  return (
    <article className={'card-editorial ' + styles.resultCard}>
      <div className={styles.resultHeading}>
        <div className={styles.resultIdentity}>
          <div className={styles.resultMeta}><span>{examCode}</span><span>{result.collegeType}</span></div>
          <h3 className="font-serif">{result.collegeName}</h3>
          <div className={styles.resultLocation}>{location}</div>
        </div>
        <label className={styles.compareControl}>
          <input type="checkbox" checked={selected} disabled={compareDisabled && !selected} onChange={() => onToggleCompare(result.collegeId)} />
          Compare
        </label>
      </div>

      <div className={styles.resultFooter}>
        <div className={styles.resultSummary}>
          <strong>{bestFit?.label ?? 'Insufficient historical evidence'}</strong>
          <span>{branches.length || 1} relevant branch{(branches.length || 1) === 1 ? '' : 'es'}</span>
          {bestFit && bestFit.cutoffs.length > 0 && <span>{bestFit.fits} of {bestFit.cutoffs.length} comparable years</span>}
          {result.previousYearCutoff !== null && <span>Closing #{result.previousYearCutoff.toLocaleString('en-IN')}</span>}
        </div>
        <Link href={'/colleges/' + result.collegeId} className="btn-editorial-secondary">View college profile →</Link>
      </div>

      {result.evidenceStatus === 'unavailable' && <p role="status" className={styles.noEvidence}>
        College found at this location; verified cutoff evidence is unavailable for the selected filters.
      </p>}

      {(branches.length > 0 || result.historicalCutoffs.length > 0) && <details className={styles.collegeDetails}>
        <summary>College details · {branches.length || 1} branch{(branches.length || 1) === 1 ? '' : 'es'}</summary>
        <div className={styles.collegeTabs} role="tablist" aria-label={`${result.collegeName} details`}>
          {(['Overview', 'Branch Predictions', 'Cutoff History'] as const).map(tab => <button
            type="button" role="tab" aria-selected={activeTab === tab} className={activeTab === tab ? styles.activeCollegeTab : styles.collegeTab}
            key={tab} onClick={() => setActiveTab(tab)}>{tab}
          </button>)}
        </div>

        {activeTab === 'Overview' && <div className={styles.overviewGrid} role="tabpanel">
          <div><span>Location</span><strong>{location}</strong></div>
          <div><span>College type</span><strong>{result.collegeType || 'Not provided'}</strong></div>
          <div><span>Relevant branches</span><strong>{branches.length || 1}</strong></div>
          <div><span>Evidence</span><strong>{result.evidenceStatus === 'verified-cutoff' ? 'Verified cutoff records' : 'No matching cutoff records'}</strong></div>
          <p>This college offers {branches.length || 1} of your selected {examCode} branch preferences. Historical rank fit compares your rank with matching cutoff records; it is not an admission guarantee.</p>
        </div>}

        {activeTab === 'Branch Predictions' && <div className={styles.branchCards} role="tabpanel">
          {detailBranches.map(branch => {
            const rank = branch.studentRank ?? result.rationale.studentRank;
            const fit = branch.previousYearCutoff === null ? 'No matching cutoff evidence' : rank <= branch.previousYearCutoff ? 'Within historical closing rank' : 'Outside historical closing rank';
            return <section className={styles.branchCard} key={branch.courseId}>
              <h4>{branch.courseName}</h4>
              <dl>
                <div><dt>Student rank</dt><dd>#{rank.toLocaleString('en-IN')}</dd></div>
                <div><dt>Opening rank</dt><dd>{branch.openingRank == null ? '—' : `#${branch.openingRank.toLocaleString('en-IN')}`}</dd></div>
                <div><dt>Closing rank</dt><dd>{branch.previousYearCutoff == null ? '—' : `#${branch.previousYearCutoff.toLocaleString('en-IN')}`}</dd></div>
              </dl>
              <p>{fit}</p>
              {historicalFit(branch, rank).cutoffs.length >= 2 && <p className={styles.historyFit}>
                Historical fit rate: {Math.round(historicalFit(branch, rank).rate * 100)}% ({historicalFit(branch, rank).fits} of {historicalFit(branch, rank).cutoffs.length} comparable years)
              </p>}
              <span className={styles.probabilityUnavailable}>Probability unavailable</span>
            </section>;
          })}
        </div>}

        {activeTab === 'Cutoff History' && <div className={styles.historyCards} role="tabpanel">
          {detailBranches.map(renderHistory)}
        </div>}
      </details>}
    </article>
  );
}
