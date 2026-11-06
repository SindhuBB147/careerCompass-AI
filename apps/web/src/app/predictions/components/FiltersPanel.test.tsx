import React from 'react';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { FiltersPanel, type PredictionSortOption } from './FiltersPanel';
import type { PredictorFilters } from '../types';
import type { ExamCode } from '../constants';

function Harness({ examCode = 'COMEDK' as const }: { examCode?: ExamCode }) {
  const [filters, setFilters] = React.useState<PredictorFilters>({});
  const [sortBy, setSortBy] = React.useState<PredictionSortOption>('rank_fit');
  return <>
    <div data-testid="applied-state">{JSON.stringify({ ...filters, sortBy })}</div>
    <FiltersPanel examCode={examCode} filters={filters} onChange={setFilters} sortBy={sortBy} onSortByChange={setSortBy} />
  </>;
}

describe('Prediction FiltersPanel', () => {
  it('has no search bar and starts collapsed with no section headings', () => {
    render(<Harness />);
    expect(screen.queryByRole('searchbox')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^filters/i })).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByText('College & Course')).not.toBeInTheDocument();
    expect(screen.queryByText('Other Preferences')).not.toBeInTheDocument();
  });

  it('expands to show exactly the four allowed fields, with course, cutoff and hostel removed', async () => {
    const user = userEvent.setup();
    render(<Harness />);
    await user.click(screen.getByRole('button', { name: /^filters/i }));
    expect(screen.getByRole('combobox', { name: /college type/i })).toBeInTheDocument();
    expect(screen.getByRole('spinbutton', { name: /maximum annual fee/i })).toBeInTheDocument();
    expect(screen.getByRole('spinbutton', { name: /minimum placement average/i })).toBeInTheDocument();
    expect(screen.getByRole('spinbutton', { name: /maximum nirf rank/i })).toBeInTheDocument();

    expect(screen.queryByRole('combobox', { name: /course \/ branch/i })).not.toBeInTheDocument();
    expect(screen.queryByLabelText(/cutoff year/i)).not.toBeInTheDocument();
    expect(screen.queryByLabelText(/counselling round/i)).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Hostel available')).not.toBeInTheDocument();
  });

  it('Sort By applies immediately, independent of the expand/collapse state', async () => {
    const user = userEvent.setup();
    render(<Harness />);
    await user.selectOptions(screen.getByRole('combobox', { name: /sort by/i }), 'fee_asc');
    expect(screen.getByTestId('applied-state')).toHaveTextContent('"sortBy":"fee_asc"');
  });

  it('only applies filter edits once Apply Filters is clicked', async () => {
    const user = userEvent.setup();
    render(<Harness />);
    await user.click(screen.getByRole('button', { name: /^filters/i }));
    await user.selectOptions(screen.getByRole('combobox', { name: /college type/i }), 'Autonomous');
    await user.type(screen.getByRole('spinbutton', { name: /maximum annual fee/i }), '200000');
    expect(screen.getByTestId('applied-state')).not.toHaveTextContent('Autonomous');
    await user.click(screen.getByRole('button', { name: /apply filters/i }));
    const applied = JSON.parse(screen.getByTestId('applied-state').textContent ?? '{}');
    expect(applied).toMatchObject({ collegeType: 'Autonomous', maxFee: 200000 });
  });

  it('clear all resets the four fields', async () => {
    const user = userEvent.setup();
    render(<Harness />);
    await user.click(screen.getByRole('button', { name: /^filters/i }));
    await user.selectOptions(screen.getByRole('combobox', { name: /college type/i }), 'Government');
    await user.click(screen.getByRole('button', { name: /apply filters/i }));
    expect(JSON.parse(screen.getByTestId('applied-state').textContent ?? '{}')).toMatchObject({ collegeType: 'Government' });
    await user.click(screen.getByRole('button', { name: /clear all/i }));
    expect(JSON.parse(screen.getByTestId('applied-state').textContent ?? '{}').collegeType).toBeUndefined();
  });
});
