import React from 'react';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { PredictorForm } from './PredictorForm';
import { apiClient } from '../../../lib/api-client';

vi.mock('../../../lib/api-client', () => ({ apiClient: { get: vi.fn() } }));

/** The verified lists /cutoffs/coverage serves, per exam (as the cutoff database groups them). */
const list = (year: number, round: number, stream: string, categories: string[], quota: string | null = 'Rest of Karnataka') =>
  ({ year, round, quota, stream, records: 120, colleges: 12, categories, sourceFiles: [`${year}-r${round}.pdf`] });
const KEA = ['GM', 'SCG', 'STG', '1G', '2AG', '2BG', '3AG', '3BG'];
let coverageLists: Record<string, unknown[] | 'fail'>;
const mockCoverage = () => vi.mocked(apiClient.get).mockImplementation((async (url: string) => {
  const lists = coverageLists[new URL(url, 'http://test').searchParams.get('examCode') ?? ''];
  if (lists === 'fail') throw new Error('Cannot GET /cutoffs/coverage');
  return { lists: lists ?? [] };
}) as never);

describe('Prediction student form', () => {
  beforeEach(() => {
    vi.mocked(apiClient.get).mockReset();
    coverageLists = {
      KCET: [list(2026, 2, 'Engineering', KEA), list(2026, 1, 'Engineering', KEA), list(2025, 3, 'Engineering', KEA), list(2023, 3, 'Engineering', KEA, null), list(2026, 1, 'Nursing', KEA)],
      COMEDK: [list(2024, 3, 'Engineering', ['GM'], null), list(2024, 2, 'Engineering', ['GM', 'KKR'], null), list(2024, 1, 'Engineering', ['GM', 'KKR'], null)],
      NEET: [list(2026, 1, 'Medical', ['GM'], 'Government'), list(2024, 2, 'Medical', ['GM'], 'Government'), list(2023, 3, 'AYUSH', ['GM'], 'Government')],
    };
    mockCoverage();
  });

  it('uses a compact searchable branch picker and keeps optional reservations collapsed', async () => {
    const user = userEvent.setup();
    render(<PredictorForm onSubmit={vi.fn()} />);

    expect(screen.getByLabelText('Examination')).toHaveValue('KCET');
    expect(screen.getAllByRole('option').filter(option => ['KCET', 'COMEDK', 'NEET'].includes((option as HTMLOptionElement).value))).toHaveLength(3);
    expect(screen.getByLabelText('Discipline')).toHaveValue('Engineering');
    expect(screen.getByLabelText('KCET Rank')).toBeInTheDocument();
    expect(screen.getByLabelText('Category')).toBeInTheDocument();
    // The newest verified list in the database is chosen.
    expect(await screen.findByDisplayValue('2026')).toBe(screen.getByLabelText('Cutoff year'));
    expect(screen.getByLabelText('Counselling round')).toHaveValue('2');
    expect(screen.queryByText('Rural Quota')).not.toBeVisible();

    await user.click(screen.getByRole('button', { name: /search and select branches/i }));
    await user.type(screen.getByLabelText('Search branches'), 'Computer Science');
    await user.click(screen.getByLabelText('Computer Science & Engineering (CSE)'));
    await user.click(screen.getByRole('button', { name: 'Done' }));
    expect(screen.getByText('Computer Science & Engineering (CSE)')).toBeVisible();

    await user.click(screen.getByText('More Options'));
    expect(screen.getByRole('button', { name: /Rural Quota/i })).toBeVisible();
    expect(screen.getByText('Location')).toBeVisible();
    expect(screen.getByRole('combobox', { name: 'District' })).toBeVisible();
  });

  it('offers Location under More Options for every exam, collapsed by default', async () => {
    const user = userEvent.setup();
    render(<PredictorForm onSubmit={vi.fn()} />);
    await user.selectOptions(screen.getByLabelText('Examination'), 'NEET');
    expect(screen.queryByRole('combobox', { name: 'District' })).not.toBeVisible();
    await user.click(screen.getByText('More Options'));
    expect(screen.getByRole('combobox', { name: 'District' })).toBeVisible();
    // KEA publishes Rural / Kannada medium columns only for NEET Government seats.
    expect(screen.getByRole('button', { name: /Rural Quota/i })).toBeVisible();
    await user.selectOptions(screen.getByLabelText('Quota'), 'Private');
    expect(screen.queryByText('Rural Quota')).not.toBeInTheDocument();
  });

  it('clears the exam-specific rank with an explanation and updates dependent fields', async () => {
    const user = userEvent.setup();
    const onExamChange = vi.fn();
    render(<PredictorForm onSubmit={vi.fn()} onExamChange={onExamChange} />);
    await user.type(screen.getByLabelText('KCET Rank'), '4500');
    await user.selectOptions(screen.getByLabelText('Examination'), 'COMEDK');
    expect(screen.getByLabelText('COMEDK Rank')).toHaveValue(null);
    expect(screen.getByRole('status')).toHaveTextContent('Enter the rank and choose course preferences for COMEDK');
    expect(screen.getByLabelText('COMEDK Seat Type')).toBeInTheDocument();
    expect(screen.getByLabelText('Cutoff year')).toHaveValue('2024');
    expect(onExamChange).toHaveBeenCalledWith('COMEDK');
  });

  it('submits supported NEET course and category fields, plus the required counselling authority and quota, without engineering cutoff values', async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn();
    render(<PredictorForm onSubmit={onSubmit} />);
    await user.selectOptions(screen.getByLabelText('Examination'), 'NEET');
    expect(screen.getByLabelText('Counselling authority')).toHaveValue('KEA');
    expect(screen.getByLabelText('Quota')).toHaveValue('Government');
    await user.type(screen.getByLabelText('NEET All India Rank (AIR)'), '1500');
    await user.selectOptions(screen.getByLabelText('Category'), 'GM');
    await user.click(screen.getByRole('button', { name: /search and select branches/i }));
    await user.type(screen.getByLabelText('Search branches'), 'MBBS');
    await user.click(screen.getByLabelText('MBBS'));
    fireEvent.submit(document.getElementById('prediction-student-form')!);
    expect(onSubmit).toHaveBeenCalledWith(expect.objectContaining({
      examCode: 'NEET', rank: 1500, category: 'GM', courseSelections: ['MBBS'],
      counsellingAuthority: 'KEA', quota: 'Government',
    }));
    expect(onSubmit.mock.calls[0][0].cutoffYear).toBeUndefined();
  });

  it('lets a NEET student choose the KEA seat type the cutoffs were published for', async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn();
    render(<PredictorForm onSubmit={onSubmit} />);
    await user.selectOptions(screen.getByLabelText('Examination'), 'NEET');
    const quota = screen.getByLabelText('Quota');
    expect(quota).toBeEnabled();
    expect(Array.from((quota as HTMLSelectElement).options).map(o => o.value)).toEqual(['Government', 'Private', 'Management', 'NRI']);
    await user.selectOptions(quota, 'Private');
    await user.type(screen.getByLabelText('NEET All India Rank (AIR)'), '90000');
    // Private seats publish their own KEA categories.
    expect(Array.from((screen.getByLabelText('Category') as HTMLSelectElement).options).map(o => o.value)).toEqual(['', 'GMP', 'OPN']);
    await user.selectOptions(screen.getByLabelText('Category'), 'OPN');
    await user.click(screen.getByRole('button', { name: /search and select branches/i }));
    await user.type(screen.getByLabelText('Search branches'), 'BDS');
    await user.click(screen.getByLabelText('BDS'));
    fireEvent.submit(document.getElementById('prediction-student-form')!);
    expect(onSubmit).toHaveBeenCalledWith(expect.objectContaining({ examCode: 'NEET', quota: 'Private', category: 'OPN', counsellingAuthority: 'KEA', courseSelections: ['BDS'] }));
    expect(onSubmit.mock.calls[0][0].region).toBeUndefined();
  });

  it('sends the NEET seat region and reservation only for seats KEA publishes them for', async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn();
    render(<PredictorForm onSubmit={onSubmit} />);
    await user.selectOptions(screen.getByLabelText('Examination'), 'NEET');
    await user.type(screen.getByLabelText('NEET All India Rank (AIR)'), '40000');
    await user.selectOptions(screen.getByLabelText('Category'), 'SC');
    await user.selectOptions(screen.getByLabelText('Seat region'), 'Kalyana Karnataka');
    await user.click(screen.getByText('More Options'));
    await user.click(screen.getByRole('button', { name: /Rural Quota/i }));
    await user.click(screen.getByRole('button', { name: /search and select branches/i }));
    await user.click(screen.getByLabelText('MBBS'));
    fireEvent.submit(document.getElementById('prediction-student-form')!);
    expect(onSubmit).toHaveBeenLastCalledWith(expect.objectContaining({ quota: 'Government', category: 'SC', region: 'Kalyana Karnataka', horizontalReservations: ['Rural Quota'] }));

    // NRI seats have one list: its category is chosen for the student, and there is no regional or rural list.
    await user.selectOptions(screen.getByLabelText('Quota'), 'NRI');
    expect(screen.getByLabelText('Category')).toHaveValue('NRI');
    expect(screen.getByLabelText('Seat region')).toBeDisabled();
    fireEvent.submit(document.getElementById('prediction-student-form')!);
    const nri = onSubmit.mock.calls.at(-1)![0];
    expect([nri.quota, nri.category, nri.region, nri.horizontalReservations]).toEqual(['NRI', 'NRI', undefined, undefined]);

    // Private GMP seats have a Kalyana Karnataka list (GMPH); OPN seats do not.
    await user.selectOptions(screen.getByLabelText('Quota'), 'Private');
    await user.selectOptions(screen.getByLabelText('Category'), 'GMP');
    expect(screen.getByLabelText('Seat region')).toBeEnabled();
    await user.selectOptions(screen.getByLabelText('Category'), 'OPN');
    expect(screen.getByLabelText('Seat region')).toBeDisabled();
  });

  it('offers exactly the cutoff years the database has for the exam and discipline, and submits the chosen one', async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn();
    render(<PredictorForm onSubmit={onSubmit} />);
    const year = await screen.findByDisplayValue('2026');
    const years = () => Array.from((screen.getByLabelText('Cutoff year') as HTMLSelectElement).options).map(o => o.value);
    expect(years()).toEqual(['2026', '2025', '2023']);
    await user.selectOptions(year, '2023');
    expect(screen.getByLabelText('Counselling round')).toHaveValue('3');
    await user.type(screen.getByLabelText('KCET Rank'), '4500');
    await user.selectOptions(screen.getByLabelText('Category'), 'GM');
    await user.click(screen.getByRole('button', { name: /search and select branches/i }));
    await user.click(screen.getByLabelText('Computer Science & Engineering (CSE)'));
    fireEvent.submit(document.getElementById('prediction-student-form')!);
    expect(onSubmit).toHaveBeenLastCalledWith(expect.objectContaining({ cutoffYear: 2023, cutoffRound: 3 }));

    // Another discipline shows only its own stream's years.
    await user.selectOptions(screen.getByLabelText('Discipline'), 'B.Sc Nursing');
    expect(years()).toEqual(['2026']);
    // A discipline with no verified lists offers no year and says so; nothing is submitted.
    await user.selectOptions(screen.getByLabelText('Discipline'), 'BNYS');
    expect(screen.getByLabelText('Cutoff year')).toBeDisabled();
    expect(screen.getByText('No verified KCET cutoff data is available for BNYS yet.')).toBeInTheDocument();
    onSubmit.mockClear();
    fireEvent.submit(document.getElementById('prediction-student-form')!);
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it('shows no fixed years when the cutoff catalogue cannot be loaded, and can retry', async () => {
    coverageLists.KCET = 'fail';
    const user = userEvent.setup();
    const onSubmit = vi.fn();
    render(<PredictorForm onSubmit={onSubmit} />);
    expect(await screen.findByText(/could not be loaded from the server/)).toBeInTheDocument();
    expect(screen.getByLabelText('Cutoff year')).toBeDisabled();
    expect(Array.from((screen.getByLabelText('Cutoff year') as HTMLSelectElement).options).map(o => o.value)).toEqual(['']);
    await user.type(screen.getByLabelText('KCET Rank'), '4500');
    await user.selectOptions(screen.getByLabelText('Category'), 'GM');
    await user.click(screen.getByRole('button', { name: /search and select branches/i }));
    await user.click(screen.getByLabelText('Computer Science & Engineering (CSE)'));
    fireEvent.submit(document.getElementById('prediction-student-form')!);
    expect(onSubmit).not.toHaveBeenCalled();
    expect(screen.getAllByRole('alert').map(alert => alert.textContent).join(' ')).toContain('there is nothing to compare against');
    coverageLists.KCET = [list(2026, 2, 'Engineering', KEA)];
    await user.click(within(screen.getByText(/could not be loaded from the server/)).getByRole('button', { name: 'Retry' }));
    expect(await screen.findByDisplayValue('2026')).toBe(screen.getByLabelText('Cutoff year'));
  });

  it('takes COMEDK years and rounds from the database for the chosen seat type', async () => {
    const user = userEvent.setup();
    render(<PredictorForm onSubmit={vi.fn()} />);
    await user.selectOptions(screen.getByLabelText('Examination'), 'COMEDK');
    await user.selectOptions(screen.getByLabelText('COMEDK Seat Type'), 'KKR');
    const rounds = () => Array.from((screen.getByLabelText('Counselling round') as HTMLSelectElement).options).map(o => o.value);
    expect(rounds()).toEqual(['1', '2']);
    expect(screen.getByLabelText('Counselling round')).toHaveValue('2');
    await user.selectOptions(screen.getByLabelText('COMEDK Seat Type'), 'GM');
    expect(rounds()).toEqual(['1', '2', '3']);
  });

  it('offers NEET years for the chosen courses, all years by default', async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn();
    render(<PredictorForm onSubmit={onSubmit} />);
    await user.selectOptions(screen.getByLabelText('Examination'), 'NEET');
    await user.type(screen.getByLabelText('NEET All India Rank (AIR)'), '20000');
    await user.selectOptions(screen.getByLabelText('Category'), 'GM');
    await user.click(screen.getByRole('button', { name: /search and select branches/i }));
    await user.click(screen.getByLabelText('MBBS'));
    const years = () => Array.from((screen.getByLabelText('Cutoff year') as HTMLSelectElement).options).map(o => o.value);
    await waitFor(() => expect(years()).toEqual(['', '2026', '2024']));
    await user.selectOptions(screen.getByLabelText('Cutoff year'), '2024');
    fireEvent.submit(document.getElementById('prediction-student-form')!);
    expect(onSubmit).toHaveBeenLastCalledWith(expect.objectContaining({ examCode: 'NEET', cutoffYear: 2024 }));
  });

  it('limits KCET horizontal reservation to a single active choice, matching the backend', async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn();
    render(<PredictorForm onSubmit={onSubmit} />);
    await user.click(screen.getByText('More Options'));
    await user.click(screen.getByRole('button', { name: /rural quota/i }));
    await user.click(screen.getByRole('button', { name: /kannada medium/i }));
    expect(screen.getByRole('button', { name: /✓ Kannada Medium/i })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /✓ Rural Quota/i })).not.toBeInTheDocument();

    await user.type(screen.getByLabelText('KCET Rank'), '4500');
    await user.selectOptions(screen.getByLabelText('Category'), 'GM');
    await user.click(screen.getByRole('button', { name: /search and select branches/i }));
    await user.type(screen.getByLabelText('Search branches'), 'Computer Science');
    await user.click(screen.getByLabelText('Computer Science & Engineering (CSE)'));
    fireEvent.submit(document.getElementById('prediction-student-form')!);
    expect(onSubmit).toHaveBeenCalledWith(expect.objectContaining({ horizontalReservations: ['Kannada Medium'] }));
  });
});
