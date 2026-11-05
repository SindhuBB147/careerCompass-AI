import React from 'react';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { FiltersPanel, type PredictionSortOption } from './FiltersPanel';
import type { PredictorFilters } from '../types';

function Harness({ examCode = 'COMEDK' as const, preferredCourseSelections = [] }: { examCode?: 'KCET' | 'COMEDK' | 'NEET'; preferredCourseSelections?: string[] }) {
  const [filters, setFilters] = React.useState<PredictorFilters>({});
  const [sortBy, setSortBy] = React.useState<PredictionSortOption>('rank_fit');
  return <FiltersPanel examCode={examCode} preferredCourseSelections={preferredCourseSelections} filters={filters} onChange={setFilters} sortBy={sortBy} onSortByChange={setSortBy} />;
}

describe('Prediction FiltersPanel', () => {
  it('keeps college search and sorting separate from secondary filters', async () => {
    const user = userEvent.setup();
    render(<Harness />);
    await user.type(screen.getByRole('searchbox', { name: /search colleges or courses/i }), 'BMS');
    await user.click(screen.getByRole('button', { name: /more filters/i }));
    await user.selectOptions(screen.getByRole('combobox', { name: /course \/ branch/i }), 'Computer Science & IT');
    await user.selectOptions(screen.getByRole('combobox', { name: /college type/i }), 'Autonomous');
    await user.click(screen.getByLabelText('Hostel available'));
    await user.selectOptions(screen.getByRole('combobox', { name: /sort/i }), 'fee_asc');
    expect(screen.getByLabelText('Active filters')).toHaveTextContent('Branch: Computer Science & IT');
    expect(screen.getByRole('combobox', { name: /sort/i })).toHaveValue('fee_asc');
  });

  it('offers removable active filter chips and clear all resets sorting', async () => {
    const user = userEvent.setup();
    render(<Harness />);
    await user.type(screen.getByRole('searchbox', { name: /search colleges or courses/i }), 'BMS');
    await user.selectOptions(screen.getByRole('combobox', { name: /sort/i }), 'fee_asc');
    await user.click(screen.getByRole('button', { name: 'Remove search filter: BMS' }));
    expect(screen.getByRole('searchbox', { name: /search colleges or courses/i })).toHaveValue('');
    await user.click(screen.getByRole('button', { name: /reset/i }));
    expect(screen.getByRole('combobox', { name: /sort/i })).toHaveValue('rank_fit');
    expect(screen.queryByLabelText('Active filters')).not.toBeInTheDocument();
  });

  it('uses examination-specific branch filters and preserves a single preferred course', async () => {
    const user = userEvent.setup();
    render(<Harness preferredCourseSelections={['Mechanical / Manufacturing / Automation']} />);
    await user.click(screen.getByRole('button', { name: /more filters/i }));
    expect(screen.getByRole('combobox', { name: /course \/ branch/i })).toHaveValue('Mechanical / Manufacturing / Automation');
    expect(screen.queryByRole('option', { name: 'B.Sc Nursing' })).not.toBeInTheDocument();
    expect(screen.getByRole('option', { name: 'Historical rank fit' })).toBeInTheDocument();
    expect(screen.getByRole('option', { name: 'Best historical rank fit' })).toBeInTheDocument();
  });
});
