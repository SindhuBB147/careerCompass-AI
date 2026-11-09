'use client';

import Link from 'next/link';
import { Fragment, useState } from 'react';
import type { RankedCollegeResult } from '../types';
import type { ExamCode } from '../constants';
import { collegeImageSrc, onCollegeImageError } from '../../../lib/college-image';
import styles from '../prediction.module.css';

interface Props {
  result: RankedCollegeResult;
  examCode: ExamCode;
  selected: boolean;
  onToggleCompare: (collegeId: string) => void;
  compareDisabled: boolean;
}

type BranchEntry = NonNullable<RankedCollegeResult['branches']>[number];
type FitTier = 'high' | 'moderate' | 'low' | 'unavailable';

const TIER_LABEL: Record<FitTier, string> = { high: 'High', moderate: 'Moderate', low: 'Low', unavailable: 'Insufficient data' };
const TIER_CLASS: Record<FitTier, string> = { high: styles.tierHigh, moderate: styles.tierModerate, low: styles.tierLow, unavailable: styles.tierUnavailable };

/** Years with verified evidence for this branch, one (the latest round) per year. */
function comparableCutoffs(branch: BranchEntry) {
  const byYear = new Map<number, (typeof branch.historicalCutoffs)[number]>();
  for (const cutoff of branch.historicalCutoffs) {
    const current = byYear.get(cutoff.year);
    if (!current || cutoff.round > current.round) byYear.set(cutoff.year, cutoff);
  }
  return Array.from(byYear.values()).sort((a, b) => b.year - a.year);
}

/**
 * "Admission Probability" here is the share of comparable years the
 * student's rank would have cleared this branch's closing rank — a real,
 * computed ratio from verified cutoff records. This system has no modeled
 * admission-probability estimate, so that is what the column shows; the
 * disclaimer under the table keeps it from reading as a statistical claim.
 */
function admissionFit(branch: BranchEntry, fallbackRank: number): { percent: number | null; tier: FitTier; comparable: ReturnType<typeof comparableCutoffs> } {
  const comparable = comparableCutoffs(branch);
  if (branch.previousYearCutoff === null || comparable.length < 2) return { percent: null, tier: 'unavailable', comparable };
  const rank = branch.studentRank ?? fallbackRank;
  const fits = comparable.filter(cutoff => rank <= cutoff.closingRank).length;
  const rate = fits / comparable.length;
  const tier: FitTier = rate >= 0.75 ? 'high' : rate > 0 ? 'moderate' : 'low';
  return { percent: Math.round(rate * 100), tier, comparable };
}

export function ResultCard({ result, examCode, selected, onToggleCompare, compareDisabled }: Props) {
  const [expandedBranch, setExpandedBranch] = useState<string | null>(null);
  const branches: BranchEntry[] = result.branches?.length ? result.branches : [{
    courseId: result.courseId,
    courseName: result.courseName,
    studentRank: result.rationale.studentRank,
    probabilityPercent: result.probabilityPercent,
    probabilityLevel: result.probabilityLevel,
    previousYearCutoff: result.previousYearCutoff,
    dataStatus: result.dataStatus,
    historicalCutoffs: result.historicalCutoffs,
  }];
  const location = [result.city, result.district].filter((value, index, all): value is string => Boolean(value) && all.indexOf(value) === index).join(' · ') || 'Location unavailable';

  return (
    <article className={`card-editorial ${styles.resultCard}`}>
      {/* ── College Header: Banner Image with NIRF Badge ── */}
      <div className={styles.resultCardBanner}>
        <img
          src={collegeImageSrc(result.collegeImage)}
          onError={onCollegeImageError}
          alt=""
          loading="lazy"
          decoding="async"
          className={styles.resultCardBannerImg}
        />
        <div className={styles.resultCardBannerOverlay} />
        <div className={styles.resultCardNirfBadgeWrap}>
          <span className={result.nirfRank ? styles.nirfBadgeRanked : styles.nirfBadgeUnranked}>
            {result.nirfRank ? `NIRF #${result.nirfRank}` : 'Unranked'}
          </span>
        </div>
      </div>

      {/* ── College Identity ── */}
      <div className={styles.resultCardBody}>
        <div className={styles.resultHeading}>
          <div className={styles.resultIdentity}>
            <h3 className={`font-serif ${styles.resultCollegeName}`}>{result.collegeName}</h3>
            <div className={styles.resultLocation}>
              <span className={styles.locationPin} aria-hidden="true">📍</span>
              {location}
            </div>
            {(result.collegeType || result.naacGrade || result.aicteApproved) && (
              <div className={styles.resultTags}>
                {result.collegeType && <span className="colleges-badge colleges-badge-light">{result.collegeType}</span>}
                {result.naacGrade && <span className="colleges-badge colleges-badge-light" title={result.naacGrade}>NAAC {result.naacGrade}</span>}
                {result.aicteApproved === true && <span className="colleges-badge colleges-badge-light">AICTE Approved</span>}
              </div>
            )}
          </div>
          <label className={styles.compareControl}>
            <input type="checkbox" checked={selected} disabled={compareDisabled && !selected} onChange={() => onToggleCompare(result.collegeId)} />
            Compare
          </label>
        </div>

        {result.evidenceStatus === 'unavailable' && <p role="status" className={styles.noEvidence}>
          College found at this location; verified cutoff evidence is unavailable for the selected filters.
        </p>}

        {/* ── Branch-wise Prediction Table ── */}
        <div className={styles.branchTableWrap}>
          <div className={styles.branchTableHeader}>
            <span className={styles.branchTableTitle}>Branch-wise Predictions</span>
            <span className={styles.branchCount}>{branches.length} branch{branches.length === 1 ? '' : 'es'}</span>
          </div>
          <table className={styles.branchTable}>
            <thead>
              <tr>
                <th scope="col">Branch</th>
                <th scope="col">Closing Rank</th>
                <th scope="col">Admission Probability</th>
                <th scope="col" aria-hidden="true" />
              </tr>
            </thead>
            <tbody>
              {branches.map(branch => {
                const fit = admissionFit(branch, result.rationale.studentRank);
                const isExpanded = expandedBranch === branch.courseId;
                const canExpand = branch.historicalCutoffs.length > 0;
                return (
                  <Fragment key={branch.courseId}>
                    <tr className={styles.branchRow}>
                      <td className={styles.branchNameCell}>{branch.courseName}</td>
                      <td className={styles.closingRankCell}>
                        {branch.previousYearCutoff == null
                          ? <span className={styles.rankUnavailable}>—</span>
                          : <span className={styles.rankValue}>#{branch.previousYearCutoff.toLocaleString('en-IN')}</span>}
                      </td>
                      <td>
                        <span className={`${styles.probabilityPill} ${TIER_CLASS[fit.tier]}`}>
                          {fit.percent == null ? TIER_LABEL.unavailable : `${fit.percent}% ${TIER_LABEL[fit.tier]}`}
                        </span>
                      </td>
                      <td className={styles.branchExpandCell}>
                        {canExpand && <button
                          type="button"
                          className={styles.branchExpandBtn}
                          aria-expanded={isExpanded}
                          onClick={() => setExpandedBranch(isExpanded ? null : branch.courseId)}
                        >
                          {isExpanded ? 'Hide' : 'Details'}
                        </button>}
                      </td>
                    </tr>
                    {isExpanded && <tr className={styles.branchDetailRow}>
                      <td colSpan={4}>
                        <div className={styles.branchDetailInner}>
                          {fit.percent != null && <p className={styles.branchDetailSummary}>
                            Cleared the closing rank in <strong>{fit.comparable.filter(c => (branch.studentRank ?? result.rationale.studentRank) <= c.closingRank).length}</strong> of <strong>{fit.comparable.length}</strong> comparable years.
                          </p>}
                          <ul className={styles.branchDetailList}>
                            {branch.historicalCutoffs.map(cutoff => <li key={[cutoff.year, cutoff.round, cutoff.phase ?? '', cutoff.category, cutoff.sourceBranchCode ?? '', cutoff.closingRank].join(':')}>
                              <span>{cutoff.year} · Round {cutoff.round}{cutoff.phase ? ` · Phase ${cutoff.phase}` : ''}</span>
                              <span>{examCode === 'COMEDK' ? 'Seat type' : 'Category'}: {cutoff.category}</span>
                              <span>Closing #{cutoff.closingRank.toLocaleString('en-IN')}</span>
                            </li>)}
                          </ul>
                        </div>
                      </td>
                    </tr>}
                  </Fragment>
                );
              })}
            </tbody>
          </table>
          <p className={styles.probabilityNote}>* Admission probability reflects how often your rank cleared this branch&apos;s historical closing rank — a comparison, not a guarantee.</p>
        </div>

        {/* ── Card Footer ── */}
        <div className={styles.resultFooter}>
          <div className={styles.resultSummary}>
            {result.feePerYear !== null && <span>₹{result.feePerYear.toLocaleString('en-IN')}/yr</span>}
            {result.placementAverage !== null && <span>{result.placementAverage} LPA avg package</span>}
          </div>
          <Link href={'/colleges/' + result.collegeId} className="btn-editorial-secondary">View college profile →</Link>
        </div>
      </div>
    </article>
  );
}
