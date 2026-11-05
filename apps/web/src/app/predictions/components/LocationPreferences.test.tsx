import React from 'react';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { LocationPreferences } from './LocationPreferences';
import type { PredictorFilters } from '../types';
import { apiClient } from '../../../lib/api-client';

vi.mock('../../../lib/api-client', () => ({ apiClient: { get: vi.fn() } }));

const availableDistricts = [
  { value: 'Bengaluru Urban', label: 'Bengaluru Urban', aliases: ['Bangalore Urban', 'Bengaluru Urban'] },
  { value: 'Bagalkot', label: 'Bagalkot', aliases: ['Bagalkot', 'Bagalkote'] },
  { value: 'Mysuru', label: 'Mysuru', aliases: ['Mysuru', 'Mysore'] },
];

function Harness({ initial = { search: 'BMS', course: 'Computer Science & IT' } }: { initial?: PredictorFilters }) {
  const [filters, setFilters] = React.useState<PredictorFilters>(initial);
  return <><LocationPreferences filters={filters} onChange={setFilters} /><output data-testid="current-filters">{JSON.stringify(filters)}</output></>;
}

describe('Prediction district preferences', () => {
  beforeEach(() => {
    vi.mocked(apiClient.get).mockReset();
    vi.mocked(apiClient.get).mockResolvedValue(availableDistricts as never);
  });

  it('loads live district options from the prediction API and exposes no city or PIN controls', async () => {
    render(<Harness />);
    await waitFor(() => expect(screen.getByRole('combobox', { name: 'District' })).toBeEnabled());
    expect(apiClient.get).toHaveBeenCalledWith('/predictions/districts', undefined, expect.any(AbortSignal));
    await userEvent.click(screen.getByRole('combobox', { name: 'District' }));
    expect(screen.getAllByRole('option')).toHaveLength(3);
    expect(screen.queryByLabelText(/City|PIN/i)).not.toBeInTheDocument();
    expect(screen.queryByRole('combobox', { name: /City/i })).not.toBeInTheDocument();
  });

  it('searches live options by partial name and API-provided aliases', async () => {
    const user = userEvent.setup();
    render(<Harness />);
    const district = await screen.findByRole('combobox', { name: 'District' });
    await user.type(district, 'Bangalore');
    expect(await screen.findByRole('option', { name: 'Bengaluru Urban' })).toBeInTheDocument();
    expect(screen.queryByRole('option', { name: 'Mysuru' })).not.toBeInTheDocument();
  });

  it('selects one district and preserves unrelated prediction filters', async () => {
    const user = userEvent.setup();
    render(<Harness />);
    const district = await screen.findByRole('combobox', { name: 'District' });
    await user.click(district);
    await user.click(await screen.findByRole('option', { name: 'Mysuru' }));
    expect(JSON.parse(screen.getByTestId('current-filters').textContent ?? '{}')).toMatchObject({
      search: 'BMS', course: 'Computer Science & IT', district: 'Mysuru',
    });
  });

  it('clears only the district selection', async () => {
    const user = userEvent.setup();
    render(<Harness initial={{ search: 'BMS', district: 'Bagalkot', course: 'Computer Science & IT' }} />);
    await screen.findByRole('combobox', { name: 'District' });
    await user.click(screen.getByRole('button', { name: 'Clear district' }));
    expect(JSON.parse(screen.getByTestId('current-filters').textContent ?? '{}')).toEqual({ search: 'BMS', course: 'Computer Science & IT' });
  });

  it('refreshes options from the API when the page regains focus', async () => {
    vi.mocked(apiClient.get)
      .mockResolvedValueOnce(availableDistricts as never)
      .mockResolvedValueOnce([...availableDistricts, { value: 'New District', label: 'New District', aliases: ['New District'] }] as never);
    const user = userEvent.setup();
    render(<Harness />);
    const district = await screen.findByRole('combobox', { name: 'District' });
    await user.click(district);
    window.dispatchEvent(new Event('focus'));
    await waitFor(() => expect(apiClient.get).toHaveBeenCalledTimes(2));
    expect(await screen.findByRole('option', { name: 'New District' })).toBeInTheDocument();
  });

  it('shows a retryable error when dynamic district discovery fails', async () => {
    vi.mocked(apiClient.get).mockRejectedValueOnce(new Error('offline'));
    render(<Harness />);
    expect(await screen.findByRole('alert')).toHaveTextContent('Districts could not be loaded');
    expect(screen.getByRole('button', { name: 'Retry' })).toBeInTheDocument();
  });
});
