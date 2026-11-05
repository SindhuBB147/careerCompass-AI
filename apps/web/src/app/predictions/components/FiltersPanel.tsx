'use client';

import { useState } from 'react';
import { ChevronDown, Filter, RotateCcw, Search, SlidersHorizontal } from 'lucide-react';
import { COLLEGE_TYPES, KCET_ENGINEERING_COURSES, COMEDK_COURSES, NEET_COURSES, type ExamCode } from '../constants';
import type { PredictorFilters } from '../types';
import styles from '../prediction.module.css';

export type PredictionSortOption = 'nirf' | 'fee_asc' | 'placement_desc' | 'rank_fit';

interface Props {
  examCode: ExamCode;
  preferredCourseSelections?: string[];
  filters: PredictorFilters;
  onChange: (filters: PredictorFilters) => void;
  sortBy: PredictionSortOption;
  onSortByChange: (sortBy: PredictionSortOption) => void;
}

export function FiltersPanel({ examCode, preferredCourseSelections = [], filters, onChange, sortBy, onSortByChange }: Props) {
  const [showAdvanced, setShowAdvanced] = useState(false);
  const activeFilterEntries = Object.entries(filters).filter(([, value]) => value !== undefined && value !== '' && value !== false);
  const activeFilterCount = activeFilterEntries.length;
  const setFilter = <K extends keyof PredictorFilters>(key: K, value: PredictorFilters[K]) => {
    const next = { ...filters, [key]: value };
    if (value === undefined || value === '') delete next[key];
    if (Object.keys(next).every(filterKey => next[filterKey as keyof PredictorFilters] === filters[filterKey as keyof PredictorFilters])) return;
    onChange(next);
  };
  const clearCourse = () => setFilter('course', undefined);
  const clearAll = () => {
    onChange({});
    onSortByChange('rank_fit');
    setShowAdvanced(false);
  };
  const hasActiveFilters = activeFilterCount > 0 || sortBy !== 'rank_fit';
  const allCourses = examCode === 'COMEDK' ? COMEDK_COURSES : examCode === 'NEET' ? NEET_COURSES : KCET_ENGINEERING_COURSES;
  const availableCourses = preferredCourseSelections.length
    ? allCourses.filter(course => preferredCourseSelections.includes(course))
    : allCourses;
  const displayedCourse = filters.course ?? (preferredCourseSelections.length === 1 ? preferredCourseSelections[0] : '');
  const hasTooShortText = Boolean(filters.search?.trim() && filters.search.trim().length < 2);

  return (
    <section className={`card-editorial ${styles.filtersPanel}`} aria-label="Search and filter colleges" style={{ padding: '14px 16px', display: 'grid', gap: '10px' }}>
      <div className={styles.filtersPrimary}>
        <div className={styles.filterSearch} style={{ display: 'flex', alignItems: 'center', gap: '7px', color: 'var(--text-primary)', fontSize: '13px', fontWeight: 600 }}>
          <Filter size={15} style={{ color: 'var(--accent-blue)', flex: '0 0 auto' }} />
          Search colleges and courses
          {activeFilterCount > 0 && <span style={{ color: 'var(--text-muted)', fontWeight: 400 }}>({activeFilterCount})</span>}
        </div>
        <div className={styles.filterSearch} style={{ position: 'relative' }}>
          <Search size={14} style={{ position: 'absolute', left: '10px', top: '50%', transform: 'translateY(-50%)', color: 'var(--text-muted)' }} />
          <input aria-label="Search colleges or courses" type="search" value={filters.search ?? ''} onChange={event => setFilter('search', event.target.value || undefined)} className="input-editorial" placeholder="Search college or course" style={{ paddingLeft: '32px', fontSize: '14px' }} />
        </div>
        <button type="button" onClick={() => setShowAdvanced(open => !open)} aria-expanded={showAdvanced} aria-controls="prediction-advanced-filters" className="btn-editorial-secondary" style={{ padding: '8px 10px', fontSize: '13px', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: '5px' }}>
          <SlidersHorizontal size={14} />
          {showAdvanced ? 'Fewer filters' : 'More Filters'}
          <ChevronDown size={13} style={{ transform: showAdvanced ? 'rotate(180deg)' : undefined }} />
        </button>
      </div>

      <div className={styles.filterSort}>
        <label style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '12px', color: 'var(--text-muted)' }}>
          Sort
          <select value={sortBy} onChange={event => onSortByChange(event.target.value as PredictionSortOption)} className="input-editorial" aria-label="Sort Order" style={{ minWidth: 0, maxWidth: '100%', fontSize: '13px' }}>
            <option value="rank_fit">Best historical rank fit</option>
            <option value="nirf">{examCode === 'COMEDK' ? 'Historical rank fit' : 'NIRF rank'}</option>
            <option value="fee_asc">Lowest annual fee</option>
            <option value="placement_desc">Highest placement average</option>
          </select>
        </label>
        <button type="button" onClick={clearAll} disabled={!hasActiveFilters} className="btn-editorial-secondary" style={{ padding: '7px 10px', fontSize: '12px', opacity: hasActiveFilters ? 1 : 0.5 }}>
          <RotateCcw size={13} style={{ verticalAlign: 'middle', marginRight: '5px' }} />Reset
        </button>
      </div>

      {(activeFilterEntries.length > 0 || sortBy !== 'rank_fit') && <div className={styles.activeFilters} aria-label="Active filters">
        {activeFilterEntries.map(([key, value]) => <button key={key} type="button" onClick={() => {
          const next = { ...filters };
          delete next[key as keyof PredictorFilters];
          onChange(next);
        }} aria-label={'Remove ' + key + ' filter: ' + String(value)} className={styles.filterChip}>
          {(key === 'district' ? 'District' : key === 'course' ? 'Branch' : key) + ': ' + String(value) + ' ×'}
        </button>)}
        {filters.course && <button type="button" onClick={clearCourse} className={styles.textAction}>Clear course</button>}
        <button type="button" onClick={clearAll} className={styles.textAction}>Clear all filters</button>
      </div>}

      {hasTooShortText && <div role="status" style={{ fontSize: '12px', color: 'var(--text-muted)' }}>Type at least 2 characters to search college or course names.</div>}

      {showAdvanced && <div id="prediction-advanced-filters" className={styles.filtersSecondary} style={{ paddingTop: '10px', borderTop: '1px solid var(--border-color)' }}>
        <div>
          <label htmlFor="prediction-course-filter" className={styles.fieldLabel}>Course / branch</label>
          <select id="prediction-course-filter" value={displayedCourse} onChange={event => setFilter('course', event.target.value || undefined)} className="input-editorial">
            <option value="">All preferred courses</option>
            {availableCourses.map(course => <option key={course} value={course}>{course}</option>)}
          </select>
        </div>
        <div>
          <label htmlFor="prediction-college-type" className={styles.fieldLabel}>College type</label>
          <select id="prediction-college-type" value={filters.collegeType ?? ''} onChange={event => setFilter('collegeType', event.target.value || undefined)} className="input-editorial">
            <option value="">All types</option>
            {COLLEGE_TYPES.map(type => <option key={type} value={type}>{type}</option>)}
          </select>
        </div>
        <label className={styles.checkboxLabel}><input type="checkbox" checked={Boolean(filters.hostelRequired)} onChange={event => setFilter('hostelRequired', event.target.checked || undefined)} /> Hostel available</label>
        <div>
          <label htmlFor="prediction-max-fee" className={styles.fieldLabel}>Max annual fee (₹)</label>
          <input id="prediction-max-fee" type="number" value={filters.maxFee ?? ''} onChange={event => setFilter('maxFee', event.target.value ? Number(event.target.value) : undefined)} className="input-editorial" placeholder="e.g. 200000" />
        </div>
        <div>
          <label htmlFor="prediction-max-nirf" className={styles.fieldLabel}>Max NIRF rank</label>
          <input id="prediction-max-nirf" type="number" value={filters.maxNirfRank ?? ''} onChange={event => setFilter('maxNirfRank', event.target.value ? Number(event.target.value) : undefined)} className="input-editorial" placeholder="e.g. 100" />
        </div>
        <div>
          <label htmlFor="prediction-min-placement" className={styles.fieldLabel}>Min placement avg (LPA)</label>
          <input id="prediction-min-placement" type="number" value={filters.minPlacementAverage ?? ''} onChange={event => setFilter('minPlacementAverage', event.target.value ? Number(event.target.value) : undefined)} className="input-editorial" placeholder="e.g. 8" />
        </div>
      </div>}
    </section>
  );
}
