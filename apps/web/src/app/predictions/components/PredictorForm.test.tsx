import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { PredictorForm } from './PredictorForm';
import { apiClient } from '../../../lib/api-client';

vi.mock('../../../lib/api-client', () => ({ apiClient: { get: vi.fn() } }));

describe('Prediction student form', () => {
  beforeEach(() => {
    vi.mocked(apiClient.get).mockReset();
    vi.mocked(apiClient.get).mockResolvedValue([] as never);
  });

  it('uses a compact searchable branch picker and keeps optional reservations collapsed', async () => {
    const user = userEvent.setup();
    render(<PredictorForm onSubmit={vi.fn()} />);

    expect(screen.getByLabelText('Examination')).toHaveValue('KCET');
    expect(screen.getAllByRole('option').filter(option => ['KCET', 'COMEDK', 'NEET'].includes((option as HTMLOptionElement).value))).toHaveLength(3);
    expect(screen.getByLabelText('Discipline')).toHaveValue('Engineering');
    expect(screen.getByLabelText('KCET Rank')).toBeInTheDocument();
    expect(screen.getByLabelText('Category')).toBeInTheDocument();
    expect(screen.getByLabelText('Cutoff year')).toHaveValue('2023');
    expect(screen.getByLabelText('Counselling round')).toHaveValue('3');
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
    expect(screen.queryByText('Rural Quota')).not.toBeInTheDocument();
    expect(screen.getByRole('combobox', { name: 'District' })).toBeVisible();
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
    expect(screen.getByLabelText('Quota')).toHaveValue('General pool – MBBS-GOVT row');
    await user.type(screen.getByLabelText('NEET All India Rank (AIR)'), '1500');
    await user.selectOptions(screen.getByLabelText('Category'), 'GM');
    await user.click(screen.getByRole('button', { name: /search and select branches/i }));
    await user.type(screen.getByLabelText('Search branches'), 'MBBS');
    await user.click(screen.getByLabelText('MBBS'));
    fireEvent.submit(document.getElementById('prediction-student-form')!);
    expect(onSubmit).toHaveBeenCalledWith(expect.objectContaining({
      examCode: 'NEET', rank: 1500, category: 'GM', courseSelections: ['MBBS'],
      counsellingAuthority: 'KEA', quota: 'General pool – MBBS-GOVT row',
    }));
    expect(onSubmit.mock.calls[0][0].cutoffYear).toBeUndefined();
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
