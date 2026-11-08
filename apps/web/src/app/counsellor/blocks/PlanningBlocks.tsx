'use client';

import Link from 'next/link';
import { CalendarClock, CheckCircle2, CircleDashed, ExternalLink, Map as MapIcon, XCircle } from 'lucide-react';
import type { CareerOptionsBlock, CostEstimateBlock, RoadmapBlock, ScholarshipsBlock } from './types';
import { formatDate, formatInr } from './format';
import type { BlockActions } from './ResultBlocks';

/** Only http(s) links from the scholarship record are rendered as links. */
function safeUrl(url: string | null): string | null {
  if (!url) return null;
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:' ? parsed.toString() : null;
  } catch {
    return null;
  }
}

export function ScholarshipsCard({ block }: { block: ScholarshipsBlock }) {
  return (
    <section className="cc-card" aria-label="Matching scholarships">
      <header className="cc-card-head">
        <div>
          <p className="cc-card-eyebrow">Scholarships · checked against your profile</p>
          <h3 className="cc-card-title">{block.items.length ? `${block.items.length} scholarship${block.items.length === 1 ? '' : 's'} to look at` : 'No open match right now'}</h3>
        </div>
      </header>
      {block.missingProfile.length > 0 && (
        <p className="cc-card-note">Add your {block.missingProfile.join(', ')} to your profile to confirm income- and category-based eligibility.</p>
      )}
      <ul className="cc-scholarships">
        {block.items.map(item => {
          const url = safeUrl(item.applyUrl);
          const urgent = item.daysLeft !== null && item.daysLeft <= 14;
          return (
            <li key={item.id} className="cc-scholarship">
              <div className="cc-scholarship-top">
                <Link href={`/scholarships/${item.slug ?? item.id}`} className="cc-college-link">{item.name}</Link>
                <span className="cc-tag">{item.verdict}</span>
              </div>
              <p className="cc-scholarship-meta">{item.provider} · <strong>{item.award}</strong></p>
              <p className="cc-scholarship-deadline" data-urgent={urgent}>
                <CalendarClock size={14} aria-hidden="true" /> Deadline {formatDate(item.deadline)}
                {item.daysLeft !== null && item.daysLeft >= 0 && ` · ${item.daysLeft} day${item.daysLeft === 1 ? '' : 's'} left`}
              </p>
              <ul className="cc-checks">
                {item.passed.map(r => <li key={`p-${r}`} data-state="pass"><CheckCircle2 size={13} aria-hidden="true" /> {r}</li>)}
                {item.failed.map(r => <li key={`f-${r}`} data-state="fail"><XCircle size={13} aria-hidden="true" /> {r}</li>)}
                {item.unknown.map(r => <li key={`u-${r}`} data-state="unknown"><CircleDashed size={13} aria-hidden="true" /> {r}</li>)}
              </ul>
              {(item.incomeLimit || item.categories.length > 0) && (
                <p className="cc-scholarship-meta">
                  {item.incomeLimit ? `Family income up to ${formatInr(item.incomeLimit)}` : ''}
                  {item.incomeLimit && item.categories.length ? ' · ' : ''}
                  {item.categories.length ? `Categories: ${item.categories.join(', ')}` : ''}
                </p>
              )}
              {item.documents.length > 0 && (
                <details className="cc-details">
                  <summary>Documents required ({item.documents.length})</summary>
                  <ul>{item.documents.map(d => <li key={d}>{d}</li>)}</ul>
                </details>
              )}
              {url && (
                <a href={url} target="_blank" rel="noopener noreferrer" className="cc-chip-btn">
                  Official application <ExternalLink size={13} aria-hidden="true" />
                </a>
              )}
            </li>
          );
        })}
      </ul>
      <footer className="cc-card-foot">
        <span className="cc-source">Source: {block.source}. Confirm dates on the official portal before applying.</span>
        <Link href="/scholarships" className="cc-chip-btn">All scholarships</Link>
      </footer>
    </section>
  );
}

export function CostEstimateCard({ block }: { block: CostEstimateBlock }) {
  const firstYearTotal = block.firstYear.reduce((n, l) => n + l.amount, 0);
  return (
    <section className="cc-card" aria-label={`Cost estimate for ${block.collegeName}`}>
      <header className="cc-card-head">
        <div>
          <p className="cc-card-eyebrow">Education cost estimate</p>
          <h3 className="cc-card-title">{block.courseName}</h3>
          <p className="cc-card-sub">{block.collegeName} · {block.durationYears} years · {block.hostelIncluded ? 'with hostel' : 'without hostel'}</p>
        </div>
        {block.withinBudget !== undefined && (
          <span className="cc-tag" data-tone={block.withinBudget ? 'good' : 'warn'}>
            {block.withinBudget ? 'Within budget' : 'Above budget'}
          </span>
        )}
      </header>
      <div className="cc-table-wrap">
        <table className="cc-table">
          <caption className="cc-caption">First year</caption>
          <tbody>
            {block.firstYear.map(line => (
              <tr key={line.label}>
                <th scope="row">{line.label}</th>
                <td><span className="cc-source-tag" data-source={line.source}>{line.source === 'verified' ? 'Reported fee' : 'Estimated'}</span></td>
                <td className="cc-num">{formatInr(line.amount)}</td>
              </tr>
            ))}
            <tr className="cc-total">
              <th scope="row">First-year total</th><td /><td className="cc-num">{formatInr(firstYearTotal)}</td>
            </tr>
          </tbody>
        </table>
      </div>
      <dl className="cc-metrics">
        <div><dt>Full program</dt><dd>{formatInr(block.totalProgramCost)}</dd></div>
        <div><dt>Possible scholarships</dt><dd>{block.scholarshipSavings ? `− ${formatInr(block.scholarshipSavings)}` : '—'}</dd></div>
        <div><dt>Net cost</dt><dd>{formatInr(block.netCost)}</dd></div>
        <div><dt>Loan needed</dt><dd>{block.loanAmountNeeded ? formatInr(block.loanAmountNeeded) : '—'}{block.estimatedEmi ? <small> · EMI ≈ {formatInr(block.estimatedEmi)}/mo</small> : null}</dd></div>
      </dl>
      {block.budgetMax !== undefined && (
        <p className="cc-card-note">Your budget: {formatInr(block.budgetMax)} per year.</p>
      )}
      <footer className="cc-card-foot">
        <span className="cc-source">Source: {block.source}</span>
        <Link href={`/financial-planner?collegeId=${block.collegeId}`} className="cc-chip-btn">Open Financial Planner</Link>
      </footer>
    </section>
  );
}

const CATEGORY_LABEL: Record<string, string> = {
  academic: 'Academics', skill: 'Skill', certification: 'Certification', internship: 'Internship', project: 'Project',
  placement: 'Placement', higher_studies: 'Higher studies', soft_skill: 'Soft skill', hackathon: 'Hackathon', competitive_programming: 'Competitive programming',
};

export function RoadmapCard({ block }: { block: RoadmapBlock }) {
  return (
    <section className="cc-card" aria-label={`Career roadmap for ${block.careerName}`}>
      <header className="cc-card-head">
        <div>
          <p className="cc-card-eyebrow">Career roadmap {block.saved ? '· saved to your Roadmap' : ''}</p>
          <h3 className="cc-card-title">{block.careerName}</h3>
          <p className="cc-card-sub">{block.totalMilestones} milestones · {block.completionPercent}% complete</p>
        </div>
      </header>
      <ol className="cc-timeline">
        {block.phases.map(phase => (
          <li key={phase.label} className="cc-timeline-phase">
            <span className="cc-timeline-dot" aria-hidden="true" />
            <h4 className="cc-timeline-label">{phase.label}</h4>
            <ul className="cc-milestones">
              {phase.milestones.map(m => (
                <li key={m.title} className="cc-milestone" data-status={m.status}>
                  <div className="cc-milestone-top">
                    <span className="cc-milestone-title">{m.title}</span>
                    <span className="cc-milestone-meta">{CATEGORY_LABEL[m.category] ?? m.category} · ~{m.estimatedWeeks} wk</span>
                  </div>
                  {(m.skills.length > 0 || m.certifications.length > 0 || m.projects.length > 0) && (
                    <p className="cc-milestone-detail">
                      {m.skills.length > 0 && <span>Skills: {m.skills.join(', ')}</span>}
                      {m.certifications.length > 0 && <span>Certifications: {m.certifications.join(', ')}</span>}
                      {m.projects.length > 0 && <span>Projects: {m.projects.join(', ')}</span>}
                    </p>
                  )}
                </li>
              ))}
              {phase.moreCount > 0 && <li className="cc-milestone-more">+{phase.moreCount} more on your Roadmap page</li>}
            </ul>
          </li>
        ))}
      </ol>
      <footer className="cc-card-foot">
        <span className="cc-source">Timelines are suggestions; adjust them to your semester workload.</span>
        <Link href="/roadmap" className="cc-chip-btn"><MapIcon size={14} aria-hidden="true" /> Open my roadmap</Link>
      </footer>
    </section>
  );
}

export function CareerOptionsCard({ block, actions }: { block: CareerOptionsBlock; actions: BlockActions }) {
  return (
    <section className="cc-card" aria-label="Career options">
      <header className="cc-card-head">
        <div>
          <p className="cc-card-eyebrow">Career options</p>
          <h3 className="cc-card-title">{block.basis}</h3>
        </div>
      </header>
      <ul className="cc-careers">
        {block.careers.map(c => (
          <li key={c.careerId} className="cc-career">
            <span className="cc-career-name">{c.name}</span>
            <p className="cc-career-desc">{c.description}</p>
            {c.tags.length > 0 && <p className="cc-career-tags">{c.tags.join(' · ')}</p>}
            <button type="button" className="cc-chip-btn" onClick={() => actions.ask(`Build a career roadmap for ${c.name}`)}>
              Build roadmap
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}
