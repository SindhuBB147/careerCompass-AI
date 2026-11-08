'use client';

import Link from 'next/link';
import { Info, Scale } from 'lucide-react';
import type { CollegeComparisonBlock, CollegePredictionsBlock, ExamOverviewBlock } from './types';
import { FIT_HELP, FIT_TEXT, formatInr, formatRank } from './format';
import type { BlockActions } from './ResultBlocks';

function FitBadge({ fit }: { fit: CollegePredictionsBlock['rows'][number]['bestFit'] }) {
  return <span className="cc-fit" data-fit={fit} title={FIT_HELP[fit]}>{FIT_TEXT[fit]}</span>;
}

export function CollegePredictionsCard({ block, actions }: { block: CollegePredictionsBlock; actions: BlockActions }) {
  const top = block.rows.slice(0, 3).map(r => r.collegeName);
  return (
    <section className="cc-card" aria-label={`College predictions for ${block.exam} rank ${formatRank(block.rank)}`}>
      <header className="cc-card-head">
        <div>
          <p className="cc-card-eyebrow">College prediction · verified cutoffs</p>
          <h3 className="cc-card-title">
            {block.exam} rank {formatRank(block.rank)} · {block.category}{block.horizontalReservation ? ` (${block.horizontalReservation})` : ''}
          </h3>
          <p className="cc-card-sub">
            {block.branches.join(', ')}{block.location ? ` · ${block.location}` : ''} · compared with {block.year} Round {block.round} closing ranks
          </p>
        </div>
        <span className="cc-card-stat"><strong>{block.totalMatches}</strong> in range</span>
      </header>

      {block.rows.length === 0 ? (
        <p className="cc-card-empty">No college had a verified closing rank near your rank for these branches.</p>
      ) : (
        <div className="cc-table-wrap">
          <table className="cc-table">
            <thead>
              <tr>
                <th scope="col">College</th>
                <th scope="col">Branch</th>
                <th scope="col" className="cc-num">Closing rank</th>
                <th scope="col">Fit</th>
                <th scope="col" className="cc-num cc-hide-sm">Fee / year</th>
              </tr>
            </thead>
            <tbody>
              {block.rows.map(row => row.branches.map((branch, i) => (
                <tr key={`${row.collegeId}-${branch.courseName}`} data-first={i === 0}>
                  {i === 0 && (
                    <th scope="row" rowSpan={row.branches.length} className="cc-college-cell">
                      <Link href={`/colleges/${row.collegeId}`} className="cc-college-link">{row.collegeName}</Link>
                      <span className="cc-college-meta">
                        {[row.city, row.collegeType, row.nirfRank ? `NIRF #${row.nirfRank}` : null].filter(Boolean).join(' · ')}
                      </span>
                    </th>
                  )}
                  <td>{branch.courseName}</td>
                  <td className="cc-num">{formatRank(branch.closingRank)}</td>
                  <td><FitBadge fit={branch.fit} /></td>
                  {i === 0 && <td rowSpan={row.branches.length} className="cc-num cc-hide-sm">{row.feePerYear ? formatInr(row.feePerYear) : '—'}</td>}
                </tr>
              )))}
            </tbody>
          </table>
        </div>
      )}

      <p className="cc-card-note"><Info size={14} aria-hidden="true" /> {block.probabilityNote}</p>
      <footer className="cc-card-foot">
        <span className="cc-source">Source: {block.source}</span>
        <div className="cc-card-actions">
          {top.length >= 2 && (
            <button type="button" className="cc-chip-btn" onClick={() => actions.ask(`Compare ${top.join(', ')}`)}>
              <Scale size={14} aria-hidden="true" /> Compare top {top.length}
            </button>
          )}
          <Link href="/predictions" className="cc-chip-btn">Open College Prediction</Link>
        </div>
      </footer>
    </section>
  );
}

export function ComparisonCard({ block }: { block: CollegeComparisonBlock }) {
  return (
    <section className="cc-card" aria-label="College comparison">
      <header className="cc-card-head">
        <div>
          <p className="cc-card-eyebrow">College comparison</p>
          <h3 className="cc-card-title">{block.colleges.map(c => c.collegeName).join(' vs ')}</h3>
        </div>
      </header>
      <div className="cc-table-wrap">
        <table className="cc-table cc-compare">
          <thead>
            <tr>
              <th scope="col"><span className="cc-sr-only">Attribute</span></th>
              {block.colleges.map(c => (
                <th key={c.collegeId} scope="col">
                  <Link href={`/colleges/${c.slug ?? c.collegeId}`} className="cc-college-link">{c.collegeName}</Link>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {block.rows.map(row => (
              <tr key={row.label}>
                <th scope="row">{row.label}</th>
                {row.cells.map((cell, i) => (
                  <td key={i} data-verified={cell.verified}>{cell.value}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {block.highlights.length > 0 && (
        <ul className="cc-highlights">
          {block.highlights.map(h => <li key={h}>{h.replace(/\*\*/g, '')}</li>)}
        </ul>
      )}
      <footer className="cc-card-foot">
        <span className="cc-source">Source: {block.source}. “Not on file” means CareerCompass has no verified value.</span>
        <Link href={`/colleges/compare?ids=${block.colleges.map(c => c.collegeId).join(',')}`} className="cc-chip-btn">Open full comparison</Link>
      </footer>
    </section>
  );
}

export function ExamOverviewCard({ block }: { block: ExamOverviewBlock }) {
  return (
    <section className="cc-card" aria-label="KCET and COMEDK comparison">
      <header className="cc-card-head">
        <div>
          <p className="cc-card-eyebrow">Exam comparison · verified data coverage</p>
          <h3 className="cc-card-title">{block.rows.map(r => r.exam).join(' vs ')}</h3>
        </div>
      </header>
      <div className="cc-table-wrap">
        <table className="cc-table">
          <thead>
            <tr>
              <th scope="col">Exam</th>
              <th scope="col">Cutoff years</th>
              <th scope="col">Rounds</th>
              <th scope="col" className="cc-num">Colleges</th>
              <th scope="col">Categories / seat types</th>
              <th scope="col" className="cc-num">Your options</th>
            </tr>
          </thead>
          <tbody>
            {block.rows.map(r => (
              <tr key={r.exam}>
                <th scope="row">{r.exam}</th>
                <td>{r.years}</td>
                <td>{r.rounds}</td>
                <td className="cc-num">{r.colleges}</td>
                <td>{r.categories}</td>
                <td className="cc-num">{r.studentRank ? `${r.inRange ?? '—'} (rank ${formatRank(r.studentRank)})` : 'Add rank'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <footer className="cc-card-foot"><span className="cc-source">Source: {block.source}</span></footer>
    </section>
  );
}
