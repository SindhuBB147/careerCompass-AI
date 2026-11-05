import React from 'react';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { ResultCard } from './ResultCard';
import type { RankedCollegeResult } from '../types';

vi.mock('next/link', () => ({ default: ({ children, ...props }: React.AnchorHTMLAttributes<HTMLAnchorElement>) => <a {...props}>{children}</a> }));

const result: RankedCollegeResult = {
  collegeId: 'college-1', collegeName: 'Example Engineering College', nirfRank: null,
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

describe('Prediction ResultCard college detail tabs', () => {
  const common = { result, selected: false, onToggleCompare: vi.fn(), compareDisabled: false };

  it('keeps the college card compact and displays branch rank fit without an invented percentage', async () => {
    render(<ResultCard {...common} examCode="KCET" />);
    expect(screen.getByRole('heading', { name: result.collegeName })).toBeInTheDocument();
    expect(screen.getByText('1 relevant branch')).toBeInTheDocument();
    await userEvent.click(screen.getByText('College details · 1 branch'));
    await userEvent.click(screen.getByRole('tab', { name: 'Branch Predictions' }));
    expect(screen.getByText('Within historical closing rank')).toBeInTheDocument();
    expect(screen.getByText('Probability unavailable')).toBeInTheDocument();
    expect(screen.getByText(/Historical fit rate: 100% \(2 of 2 comparable years\)/)).toBeInTheDocument();
    expect(screen.queryByText(/admission probability/i)).not.toBeInTheDocument();
  });

  it('separates multi-year cutoff history from the branch view', async () => {
    render(<ResultCard {...common} examCode="KCET" />);
    await userEvent.click(screen.getByText('College details · 1 branch'));
    await userEvent.click(screen.getByRole('tab', { name: 'Cutoff History' }));
    expect(screen.getByText(/Strong historical rank fit: 2 of 2 years \(100% historical fit rate\) · Probability unavailable/)).toBeInTheDocument();
    expect(screen.getByText('2023 · Round 3')).toBeInTheDocument();
    expect(screen.getByText('2024 · Round 3')).toBeInTheDocument();
    expect(screen.getAllByText('Closing #12,000')).toHaveLength(2);
  });

  it('labels COMEDK category as seat type and retains navigation and compare controls', async () => {
    render(<ResultCard {...common} examCode="COMEDK" result={{ ...result, historicalCutoffs: [{ year: 2024, round: 3, phase: 1, category: 'GM', closingRank: 12000 }] }} />);
    expect(screen.getByRole('link', { name: 'View college profile →' })).toHaveAttribute('href', '/colleges/college-1');
    expect(screen.getByRole('checkbox', { name: 'Compare' })).toBeInTheDocument();
    await userEvent.click(screen.getByText('College details · 1 branch'));
    await userEvent.click(screen.getByRole('tab', { name: 'Cutoff History' }));
    expect(screen.getByText('Seat type: GM')).toBeInTheDocument();
    expect(screen.getByText('2024 · Round 3 · Phase 1')).toBeInTheDocument();
  });

  it('renders each unique branch as its own responsive card in a single college group', async () => {
    render(<ResultCard {...common} examCode="KCET" result={{
      ...result,
      branches: [
        { courseId: 'CSE', courseName: 'Computer Science and Engineering', openingRank: 100, previousYearCutoff: 150, studentRank: 150, probabilityPercent: null, probabilityLevel: 'Historical rank fit', historicalCutoffs: [] },
        { courseId: 'ISE', courseName: 'Information Science and Engineering', openingRank: null, previousYearCutoff: 500, studentRank: 150, probabilityPercent: null, probabilityLevel: 'Historical rank fit', historicalCutoffs: [] },
      ],
    }} />);
    await userEvent.click(screen.getByText('College details · 2 branches'));
    await userEvent.click(screen.getByRole('tab', { name: 'Branch Predictions' }));
    expect(screen.getByRole('heading', { name: 'Computer Science and Engineering' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Information Science and Engineering' })).toBeInTheDocument();
    expect(screen.getAllByText('Probability unavailable')).toHaveLength(2);
  });
});
