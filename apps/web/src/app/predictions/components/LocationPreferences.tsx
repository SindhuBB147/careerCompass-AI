'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { apiClient } from '../../../lib/api-client';
import type { PredictorFilters } from '../types';
import styles from '../prediction.module.css';

interface DistrictOption {
  value: string;
  label: string;
  aliases: string[];
}

interface Props {
  filters: PredictorFilters;
  onChange: (filters: PredictorFilters) => void;
}

const normalize = (value: string) => value.normalize('NFKD').replace(/[\u0300-\u036f]/g, '')
  .toLocaleLowerCase().replace(/[^a-z0-9]+/g, ' ').trim().replace(/\s+/g, ' ');

export function LocationPreferences({ filters, onChange }: Props) {
  const [districts, setDistricts] = useState<DistrictOption[]>([]);
  const [query, setQuery] = useState(filters.district ?? '');
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const filtersRef = useRef(filters);
  const onChangeRef = useRef(onChange);
  const retryRef = useRef<() => void>(() => undefined);

  filtersRef.current = filters;
  onChangeRef.current = onChange;

  useEffect(() => {
    let disposed = false;
    let controller: AbortController | null = null;
    let hasLoaded = false;

    const loadDistricts = async () => {
      controller?.abort();
      const requestController = new AbortController();
      controller = requestController;
      if (hasLoaded) setRefreshing(true);
      else setLoading(true);
      try {
        const response = await apiClient.get<DistrictOption[]>('/predictions/districts', undefined, requestController.signal);
        if (disposed || requestController.signal.aborted) return;
        const unique = new Map<string, DistrictOption>();
        response.forEach(option => {
          if (!option || typeof option.value !== 'string' || !option.value.trim()) return;
          const key = normalize(option.value);
          if (!unique.has(key)) unique.set(key, {
            value: option.value.trim().replace(/\s+/g, ' '),
            label: (option.label || option.value).trim().replace(/\s+/g, ' '),
            aliases: Array.isArray(option.aliases) ? option.aliases.filter(alias => typeof alias === 'string') : [],
          });
        });
        const nextDistricts = Array.from(unique.values()).sort((left, right) => left.label.localeCompare(right.label));
        setDistricts(nextDistricts);
        setError(null);
        hasLoaded = true;

        const selected = filtersRef.current.district;
        if (selected && !nextDistricts.some(option => [option.value, option.label, ...option.aliases].some(alias => normalize(alias) === normalize(selected)))) {
          const nextFilters = { ...filtersRef.current };
          delete nextFilters.district;
          onChangeRef.current(nextFilters);
          setQuery('');
          setError('The selected district is no longer available and was cleared.');
        }
      } catch {
        if (disposed || requestController.signal.aborted) return;
        if (!hasLoaded) setDistricts([]);
        setError('Districts could not be loaded. Check your connection and try again.');
      } finally {
        if (!disposed && !requestController.signal.aborted) {
          setLoading(false);
          setRefreshing(false);
        }
      }
    };

    retryRef.current = () => { void loadDistricts(); };
    void loadDistricts();
    const refreshInterval = window.setInterval(() => void loadDistricts(), 5 * 60 * 1000);
    window.addEventListener('focus', loadDistricts);
    return () => {
      disposed = true;
      controller?.abort();
      window.clearInterval(refreshInterval);
      window.removeEventListener('focus', loadDistricts);
    };
  }, []);

  useEffect(() => {
    setQuery(filters.district ?? '');
  }, [filters.district]);

  const matchingDistricts = useMemo(() => {
    const search = normalize(query);
    if (!search) return districts;
    return districts.filter(option => [option.label, option.value, ...option.aliases].some(value => normalize(value).includes(search)));
  }, [districts, query]);

  const selectDistrict = (district?: string) => {
    const next = { ...filters };
    if (district) next.district = district;
    else delete next.district;
    onChange(next);
    setQuery(district ?? '');
    setOpen(false);
  };

  return (
    <section className={`card-editorial ${styles.locationPanel}`} aria-labelledby="prediction-location-title" style={{ padding: '14px 16px', display: 'grid', gap: '10px' }}>
      <div>
        <h3 id="prediction-location-title" className="font-serif" style={{ fontSize: '17px', margin: 0 }}>Location</h3>
      </div>
      <div style={{ minWidth: 0, position: 'relative' }}>
        <label htmlFor="prediction-district" style={{ display: 'block', fontSize: '12px', fontWeight: 600, marginBottom: '4px' }}>District</label>
        <input
          id="prediction-district"
          type="search"
          role="combobox"
          aria-label="District"
          aria-autocomplete="list"
          aria-expanded={open}
          aria-controls="prediction-district-options"
          aria-busy={loading || refreshing}
          value={query}
          onChange={event => { setQuery(event.target.value); setOpen(true); }}
          onFocus={() => setOpen(true)}
          onBlur={() => window.setTimeout(() => setOpen(false), 120)}
          className="input-editorial"
          placeholder={loading ? 'Loading districts…' : 'Search districts'}
          autoComplete="off"
          disabled={loading && districts.length === 0}
        />
        {filters.district && <button type="button" className={styles.textAction} onClick={() => selectDistrict()} aria-label="Clear district">Clear</button>}
        {loading && <div role="status" style={{ marginTop: '4px', color: 'var(--text-muted)', fontSize: '11px' }}>Loading districts…</div>}
        {error && <div role="alert" style={{ marginTop: '4px', color: '#B3261E', fontSize: '11px' }}>{error}
          {!loading && <button type="button" className={styles.textAction} onClick={() => retryRef.current()}>Retry</button>}
        </div>}
        {refreshing && <div role="status" style={{ marginTop: '4px', color: 'var(--text-muted)', fontSize: '11px' }}>Refreshing district options…</div>}
        {open && !loading && <div id="prediction-district-options" role="listbox" aria-label="Available districts" className={styles.districtOptions}>
          {matchingDistricts.length ? matchingDistricts.map(district => <button
            key={district.value} type="button" role="option" aria-selected={filters.district === district.value}
            onMouseDown={event => event.preventDefault()} onClick={() => selectDistrict(district.value)}
          >{district.label}</button>) : <div role="status">No matching district.</div>}
        </div>}
      </div>
    </section>
  );
}
