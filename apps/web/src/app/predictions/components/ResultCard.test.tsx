import React from 'react';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { ResultCard } from './ResultCard';
import type { RankedCollegeResult } from '../types';

vi.mock('next/link', () => ({ default: ({ children, ...props }: React.AnchorHTMLAttributes<HTMLAnchorElement>) => <a {...props}>{children}</a> }));

const result: RankedCollegeResult = {
  collegeId: 'college-1', collegeName: 'Example Engineering College', collegeImage: 'https://example.com/banner.jpg',
  nirfRank: 42, naacGrade: 'A+', aicteApproved: true,
  discipline: 'Engineering', courseId: 'CSE', courseName: 'Computer Science and Engineering',
  probabilityPercent: null, probabilityLevel: 'Historical rank fit',
  previousYearCutoff: 12000, expectedClosingRank: null, feePerYear: null, placementAverage: null,
  city: 'Mysuru', collegeType: 'Private', hostelAvailable: false, scholarshipsCount: 0,
  rationale: { trendingClosingRank: 0, studentRank: 10000, confidenceLevel: 'low', horizontalReservationBonus: 0 },
  historicalCutoffs: [
    { year: 2023, round: 3, category: 'SCG', openingRank: 1000, closingRank: 13000, source: 'official' },
    { year: 2024, round: 3, category: 'SCG', openingRank: 1200, closingRank: 12000, source: 'official' },
  ],
};

describe('Prediction ResultCard', () => {
  const common = { result, selected: false, onToggleCompare: vi.fn(), compareDisabled: false };

  it('shows the header: name, location, NIRF rank, college type and accreditation tags — no Opening Rank anywhere', () => {
    render(<ResultCard {...common} examCode="KCET" />);
    expect(screen.getByRole('heading', { name: result.collegeName })).toBeInTheDocument();
    expect(screen.getByText('Mysuru')).toBeInTheDocument();
    expect(screen.getByText('NIRF #42')).toBeInTheDocument();
    expect(screen.getByText('Private')).toBeInTheDocument();
    expect(screen.getByText('NAAC A+')).toBeInTheDocument();
    expect(screen.getByText('AICTE Approved')).toBeInTheDocument();
    expect(screen.queryByText(/opening rank/i)).not.toBeInTheDocument();
  });

  it('uses a compact header — one small thumbnail beside the name, NIRF badge, tags and Compare together — instead of a full-width banner', () => {
    const { container } = render(<ResultCard {...common} examCode="KCET" />);
    const images = container.querySelectorAll('img');
    expect(images).toHaveLength(1);
    expect(images[0]).toHaveAttribute('src', result.collegeImage);
    const header = container.querySelector('header');
    expect(header).not.toBeNull();
    expect(header).toContainElement(images[0]);
    expect(header).toContainElement(screen.getByRole('heading', { name: result.collegeName }));
    expect(header).toContainElement(screen.getByText('NIRF #42'));
    expect(header).toContainElement(screen.getByText('Mysuru'));
    expect(header).toContainElement(screen.getByText('AICTE Approved'));
    expect(header).toContainElement(screen.getByRole('checkbox', { name: 'Compare' }));
    expect(header).not.toContainElement(screen.getByRole('table'));
  });

  it('falls back to the placeholder thumbnail when the college has no image', () => {
    const { container } = render(<ResultCard {...common} examCode="KCET" result={{ ...result, collegeImage: undefined }} />);
    expect(container.querySelector('header img')).toHaveAttribute('src', '/images/college-placeholder.svg');
  });

  it('shows Unranked when NIRF rank is missing, and omits accreditation tags that are unavailable', () => {
    render(<ResultCard {...common} examCode="KCET" result={{ ...result, nirfRank: null, naacGrade: null, aicteApproved: null }} />);
    expect(screen.getByText('Unranked')).toBeInTheDocument();
    expect(screen.queryByText(/NAAC/)).not.toBeInTheDocument();
    expect(screen.queryByText('AICTE Approved')).not.toBeInTheDocument();
  });

  it('renders exactly the Branch / Closing Rank / Admission Probability columns, with a real computed percentage', () => {
    render(<ResultCard {...common} examCode="KCET" />);
    expect(screen.getByRole('columnheader', { name: 'Branch' })).toBeInTheDocument();
    expect(screen.getByRole('columnheader', { name: 'Closing Rank' })).toBeInTheDocument();
    expect(screen.getByRole('columnheader', { name: 'Admission Probability' })).toBeInTheDocument();
    expect(screen.queryByRole('columnheader', { name: /opening rank/i })).not.toBeInTheDocument();
    expect(screen.getByText('Computer Science and Engineering')).toBeInTheDocument();
    expect(screen.getByText('#12,000')).toBeInTheDocument();
    // rank 10000 clears both 13000 and 12000 closing ranks -> 2/2 -> 100% High.
    expect(screen.getByText('100% High')).toBeInTheDocument();
    expect(screen.getByText(/not a guarantee/i)).toBeInTheDocument();
  });

  it('shows an Insufficient data pill instead of a fabricated percentage when there is less than 2 years of evidence', () => {
    render(<ResultCard {...common} examCode="KCET" result={{ ...result, historicalCutoffs: [result.historicalCutoffs[0]] }} />);
    expect(screen.getByText('Insufficient data')).toBeInTheDocument();
    expect(screen.queryByText(/%/)).not.toBeInTheDocument();
  });

  it('keeps branch details collapsed by default and reveals them, without Opening Rank, on expand', async () => {
    const user = userEvent.setup();
    render(<ResultCard {...common} examCode="KCET" />);
    expect(screen.queryByText('2023 · Round 3')).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Details' }));
    expect(screen.getByText('2023 · Round 3')).toBeInTheDocument();
    expect(screen.getByText('2024 · Round 3')).toBeInTheDocument();
    expect(screen.getByText('Closing #12,000')).toBeInTheDocument();
    expect(screen.queryByText(/opening/i)).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Hide' }));
    expect(screen.queryByText('2023 · Round 3')).not.toBeInTheDocument();
  });

  it('does not offer an expand control when a branch has no historical cutoff evidence', () => {
    render(<ResultCard {...common} examCode="KCET" result={{ ...result, historicalCutoffs: [] }} />);
    expect(screen.queryByRole('button', { name: 'Details' })).not.toBeInTheDocument();
  });

  it('labels COMEDK category as seat type in the expanded detail', async () => {
    const user = userEvent.setup();
    render(<ResultCard {...common} examCode="COMEDK" result={{ ...result, historicalCutoffs: [...result.historicalCutoffs, { year: 2024, round: 3, phase: 1, category: 'GM', closingRank: 12000 }] }} />);
    await user.click(screen.getByRole('button', { name: 'Details' }));
    expect(screen.getByText('Seat type: GM')).toBeInTheDocument();
  });

  it('renders every branch as a row in one card — never a duplicate card per branch', () => {
    render(<ResultCard {...common} examCode="KCET" result={{
      ...result,
      branches: [
        { courseId: 'CSE', courseName: 'Computer Science and Engineering', previousYearCutoff: 13000, studentRank: 10000, probabilityPercent: null, probabilityLevel: 'Historical rank fit', historicalCutoffs: result.historicalCutoffs },
        { courseId: 'ISE', courseName: 'Information Science and Engineering', previousYearCutoff: null, studentRank: 10000, probabilityPercent: null, probabilityLevel: 'Historical rank fit', historicalCutoffs: [] },
      ],
    }} />);
    expect(screen.getAllByRole('heading', { name: result.collegeName })).toHaveLength(1);
    expect(screen.getByText('Computer Science and Engineering')).toBeInTheDocument();
    expect(screen.getByText('Information Science and Engineering')).toBeInTheDocument();
    expect(screen.getByText('2 branches')).toBeInTheDocument();
    // ISE has no cutoff evidence at all -> "Data unavailable" closing rank, Insufficient data pill.
    expect(screen.getAllByText('Data unavailable')).toHaveLength(1);
  });

  it('retains navigation and compare controls', () => {
    render(<ResultCard {...common} examCode="KCET" />);
    expect(screen.getByRole('link', { name: 'View college profile →' })).toHaveAttribute('href', '/colleges/college-1');
    expect(screen.getByRole('checkbox', { name: 'Compare' })).toBeInTheDocument();
  });
});
