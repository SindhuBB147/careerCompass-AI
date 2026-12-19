'use client';

import { useEffect, useRef, useState } from 'react';
import { ChevronDown, Filter } from 'lucide-react';
import { COLLEGE_TYPES, type ExamCode } from '../constants';
import type { PredictorFilters } from '../types';
import styles from '../prediction.module.css';

export type PredictionSortOption = 'nirf' | 'fee_asc' | 'placement_desc' | 'rank_fit';

interface Props {
  examCode: ExamCode;
  filters: PredictorFilters;
  onChange: (filters: PredictorFilters) => void;
  sortBy: PredictionSortOption;
  onSortByChange: (sortBy: PredictionSortOption) => void;
}

export function FiltersPanel({ examCode, filters, onChange, sortBy, onSortByChange }: Props) {
  const [expanded, setExpanded] = useState(false);
  const [draft, setDraft] = useState<PredictorFilters>(filters);
  // Apply/Clear write draft back through onChange, which flows back here as a new
  // `filters` prop. This flag tells the sync effect below to skip that round-trip so
  // it doesn't clobber edits made after the click but before the parent re-renders;
  // any other prop change (district edit, exam switch, the zero-results "clear"
  // shortcuts) still re-syncs the draft from the source of truth.
  const appliedByUsRef = useRef(false);

  useEffect(() => {
    if (appliedByUsRef.current) {
      appliedByUsRef.current = false;
      return;
    }
    setDraft(filters);
  }, [filters]);

  const setDraftFilter = <K extends keyof PredictorFilters>(key: K, value: PredictorFilters[K]) => {
    setDraft(current => {
      const next = { ...current, [key]: value };
      if (value === undefined || value === '') delete next[key];
      return next;
    });
  };

  const applyFilters = () => {
    appliedByUsRef.current = true;
    onChange(draft);
  };

  const clearAll = () => {
    appliedByUsRef.current = true;
    setDraft({});
    onChange({});
  };

  const appliedActiveCount = Object.values(filters).filter(value => value !== undefined && value !== '' && value !== false).length;
  const activeDraftEntries = Object.entries(draft).filter(([, value]) => value !== undefined && value !== '' && value !== false);
  const hasActiveFilters = activeDraftEntries.length > 0;
  const isDirty = JSON.stringify(draft) !== JSON.stringify(filters);

  return (
    <section className={`card-editorial ${styles.filtersPanel}`} aria-label="Filter college prediction results">
      <div className={styles.filtersTopBar}>
        <button type="button" onClick={() => setExpanded(open => !open)} aria-expanded={expanded} aria-controls="prediction-filters-body" className={styles.filtersToggle}>
          <Filter size={14} />
          Filters
          {appliedActiveCount > 0 && <span className={styles.filterCount}>({appliedActiveCount})</span>}
          <ChevronDown size={14} style={{ transform: expanded ? 'rotate(180deg)' : undefined, transition: 'transform 0.2s ease' }} />
        </button>
        <label className={styles.sortControl}>
          Sort By
          <select value={sortBy} onChange={event => onSortByChange(event.target.value as PredictionSortOption)} className="input-editorial" aria-label="Sort By">
            <option value="rank_fit">Best Rank Fit – Low Closing Rank Difference / Highest Admission Probability</option>
            <option value="nirf">{examCode === 'COMEDK' ? 'Historical rank fit' : 'NIRF rank'}</option>
            <option value="fee_asc">Lowest annual fee</option>
            <option value="placement_desc">Highest placement average</option>
          </select>
        </label>
      </div>

      <div id="prediction-filters-body" className={`${styles.filtersBody} ${expanded ? styles.filtersBodyExpanded : ''}`}>
        <div className={styles.filtersBodyInner}>
          <div className={styles.filterSectionBody}>
            <div>
              <label htmlFor="prediction-college-type" className={styles.fieldLabel}>College Type</label>
              <select id="prediction-college-type" value={draft.collegeType ?? ''} onChange={event => setDraftFilter('collegeType', event.target.value || undefined)} className="input-editorial">
                <option value="">All types</option>
                {COLLEGE_TYPES.map(type => <option key={type} value={type}>{type}</option>)}
              </select>
            </div>
            <div>
              <label htmlFor="prediction-max-fee" className={styles.fieldLabel}>Maximum Annual Fee (₹)</label>
              <input id="prediction-max-fee" type="number" value={draft.maxFee ?? ''} onChange={event => setDraftFilter('maxFee', event.target.value ? Number(event.target.value) : undefined)} className="input-editorial" placeholder="e.g. 200000" />
            </div>
            <div>
              <label htmlFor="prediction-min-placement" className={styles.fieldLabel}>Minimum Placement Average (LPA)</label>
              <input id="prediction-min-placement" type="number" value={draft.minPlacementAverage ?? ''} onChange={event => setDraftFilter('minPlacementAverage', event.target.value ? Number(event.target.value) : undefined)} className="input-editorial" placeholder="e.g. 8" />
            </div>
            <div>
              <label htmlFor="prediction-max-nirf" className={styles.fieldLabel}>Maximum NIRF Rank</label>
              <input id="prediction-max-nirf" type="number" value={draft.maxNirfRank ?? ''} onChange={event => setDraftFilter('maxNirfRank', event.target.value ? Number(event.target.value) : undefined)} className="input-editorial" placeholder="e.g. 100" />
            </div>
          </div>

          <div className={styles.filtersFooter}>
            <button type="button" onClick={clearAll} disabled={!hasActiveFilters} className={styles.textAction} style={{ opacity: hasActiveFilters ? 1 : 0.5 }}>
              Clear All
            </button>
            <button type="button" onClick={applyFilters} disabled={!isDirty} className="btn-editorial-primary" style={{ padding: '8px 16px', fontSize: '13px', opacity: isDirty ? 1 : 0.6 }}>
              Apply Filters
            </button>
          </div>
        </div>
      </div>
    </section>
  );
}
