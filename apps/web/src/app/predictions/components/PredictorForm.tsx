'use client';

import { useState } from 'react';
import { MultiSelectChips } from './MultiSelectChips';
import { LocationPreferences } from './LocationPreferences';
import {
  EXAM_OPTIONS, ExamCode, KCET_DISCIPLINES, KCET_ENGINEERING_COURSES, KCET_CATEGORIES,
  KCET_HORIZONTAL_RESERVATIONS, COMEDK_COURSES, COMEDK_SEAT_TYPES, NEET_COURSES, NEET_CATEGORIES,
  NEET_COUNSELLING_AUTHORITIES, NEET_QUOTAS,
} from '../constants';
import type { PredictCollegesRequest, PredictorFilters } from '../types';
import styles from '../prediction.module.css';

interface Props {
  onSubmit: (request: PredictCollegesRequest) => void;
  onExamChange?: (examCode: ExamCode) => void;
  locationFilters?: PredictorFilters;
  onLocationFiltersChange?: (filters: PredictorFilters) => void;
}

export function PredictorForm({ onSubmit, onExamChange, locationFilters = {}, onLocationFiltersChange = () => undefined }: Props) {
  const [examCode, setExamCode] = useState<ExamCode>('KCET');
  const [rank, setRank] = useState<number | ''>('');
  const [category, setCategory] = useState('');
  const [discipline, setDiscipline] = useState('Engineering');
  const [courseSelections, setCourseSelections] = useState<string[]>([]);
  const [horizontalReservations, setHorizontalReservations] = useState<string[]>([]);
  const [branchSearch, setBranchSearch] = useState('');
  const [showBranchPicker, setShowBranchPicker] = useState(false);
  const [cutoffRound, setCutoffRound] = useState(3);
  const [cutoffYear, setCutoffYear] = useState(2023);
  const [kcetRound, setKcetRound] = useState(3);
  const [formError, setFormError] = useState<string | null>(null);
  // The "select a course" error used to stay on screen after a course was picked.
  const visibleFormError = formError === 'Select at least one preferred course.' && courseSelections.length > 0 ? null : formError;
  const [examChangeNotice, setExamChangeNotice] = useState('');

  const handleExamChange = (next: ExamCode) => {
    if (next === examCode) return;
    // Clear values tied to the previous exam. Location and result filters
    // remain owned by the page and retain their current selections.
    setCategory('');
    setRank('');
    setDiscipline('Engineering');
    setCourseSelections([]);
    setBranchSearch('');
    setShowBranchPicker(false);
    if (next !== 'KCET') setHorizontalReservations([]);
    setCutoffRound(3);
    setKcetRound(3);
    setCutoffYear(next === 'COMEDK' ? 2024 : 2023);
    setFormError(null);
    setExamChangeNotice('Exam changed. Enter the rank and choose course preferences for ' + next + '.');
    setExamCode(next);
    onExamChange?.(next);
  };

  const showKcetCourses = examCode === 'KCET' && discipline === 'Engineering';
  const courseOptions = examCode === 'KCET' ? KCET_ENGINEERING_COURSES : examCode === 'COMEDK' ? COMEDK_COURSES : NEET_COURSES;
  const categoryOptions = examCode === 'KCET' ? KCET_CATEGORIES : examCode === 'COMEDK' ? COMEDK_SEAT_TYPES : NEET_CATEGORIES;
  const comedkRoundOptions = category === 'KKR' ? [2] : category === 'GM' ? [3] : [];
  const filteredCourseOptions = courseOptions.filter(course => course.toLocaleLowerCase().includes(branchSearch.trim().toLocaleLowerCase()));

  const handleSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    setFormError(null);
    setExamChangeNotice('');
    if (!rank || rank < 1) { setFormError('Enter a valid rank.'); return; }
    if (!category) { setFormError('Select your reservation category or seat type.'); return; }
    if (examCode === 'KCET' && !discipline) { setFormError('Select a discipline.'); return; }
    if (examCode === 'KCET' && discipline === 'Engineering' && courseSelections.length === 0) {
      setFormError('Select at least one preferred course.'); return;
    }
    if (examCode !== 'KCET' && courseSelections.length === 0) {
      setFormError('Select at least one preferred course.'); return;
    }

    onSubmit({
      examCode,
      rank: Number(rank),
      category: categoryOptions ? category : undefined,
      discipline: examCode === 'KCET' ? discipline : undefined,
      courseSelections: examCode === 'KCET' && discipline !== 'Engineering' ? undefined : courseSelections,
      horizontalReservations: horizontalReservations.length > 0 ? horizontalReservations : undefined,
      counsellingAuthority: examCode === 'NEET' ? NEET_COUNSELLING_AUTHORITIES[0].value : undefined,
      quota: examCode === 'NEET' ? NEET_QUOTAS[0].value : undefined,
      cutoffYear: examCode === 'COMEDK' ? 2024 : examCode === 'KCET' ? cutoffYear : undefined,
      cutoffRound: examCode === 'COMEDK' ? cutoffRound : examCode === 'KCET' ? kcetRound : undefined,
    });
  };

  // The backend accepts at most one KCET horizontal reservation, so this
  // enforces single-select through the shared multi-select chip control
  // (MultiSelectChips.toggle appends the newly clicked option last, or
  // empties the array when the sole active chip is clicked again).
  const handleHorizontalReservationChange = (next: string[]) => setHorizontalReservations(next.slice(-1));

  return (
    <form id="prediction-student-form" onSubmit={handleSubmit} className={`card-editorial ${styles.studentForm}`} style={{ padding: '16px' }}>
      <div className={styles.formGrid}>
        <h2 className={`font-serif ${styles.fieldFull}`} style={{ fontSize: '18px', margin: 0 }}>Student details</h2>

        <div className={styles.field}>
          <label htmlFor="prediction-exam" style={{ display: 'block', fontSize: '12px', marginBottom: '4px', fontWeight: 600 }}>Examination</label>
          <select id="prediction-exam" aria-label="Examination" value={examCode} onChange={event => handleExamChange(event.target.value as ExamCode)} className="input-editorial">
            {EXAM_OPTIONS.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}
          </select>
        </div>

        <div className={styles.field}>
          {examCode === 'KCET' ? <>
            <label htmlFor="prediction-discipline" style={{ display: 'block', fontSize: '12px', marginBottom: '4px', fontWeight: 600 }}>Discipline</label>
            <select id="prediction-discipline" aria-label="Discipline" value={discipline} onChange={event => { setDiscipline(event.target.value); setCourseSelections([]); }} className="input-editorial">
              {KCET_DISCIPLINES.map(option => <option key={option} value={option}>{option}</option>)}
            </select>
          </> : <>
            <label style={{ display: 'block', fontSize: '12px', marginBottom: '4px', fontWeight: 600 }}>Discipline</label>
            <input className="input-editorial" value="Not applicable" disabled aria-label="Discipline" />
          </>}
        </div>

        <div className={styles.field}>
          <label htmlFor="prediction-rank" style={{ display: 'block', fontSize: '12px', marginBottom: '4px', fontWeight: 600 }}>{examCode === 'NEET' ? 'NEET All India Rank (AIR)' : examCode + ' Rank'}</label>
          <input id="prediction-rank" aria-label={examCode === 'NEET' ? 'NEET All India Rank (AIR)' : examCode + ' Rank'} type="number" min={1} value={rank} onChange={event => setRank(event.target.value ? Number(event.target.value) : '')} className="input-editorial" placeholder="e.g. 4500" />
        </div>

        <div className={styles.field}>
          <label htmlFor="prediction-category" style={{ display: 'block', fontSize: '12px', marginBottom: '4px', fontWeight: 600 }}>{examCode === 'COMEDK' ? 'Seat type' : 'Category'}</label>
          <select id="prediction-category" aria-label={examCode === 'COMEDK' ? 'COMEDK Seat Type' : 'Category'} value={category} onChange={event => { const value = event.target.value; setCategory(value); if (examCode === 'COMEDK') setCutoffRound(value === 'KKR' ? 2 : 3); }} className="input-editorial">
            <option value="">Select {examCode === 'COMEDK' ? 'seat type' : 'category'}</option>
            {categoryOptions.map(option => <option key={option} value={option}>{option}</option>)}
          </select>
        </div>

        <div className={styles.fieldFull} style={{ position: 'relative' }}>
          {(showKcetCourses || examCode !== 'KCET') ? <>
            <label style={{ display: 'block', fontSize: '12px', marginBottom: '4px', fontWeight: 600 }}>Preferred courses / branches</label>
            <button type="button" className="input-editorial" aria-expanded={showBranchPicker} aria-controls="prediction-branch-options" onClick={() => setShowBranchPicker(value => !value)} style={{ width: '100%', padding: '9px 12px', textAlign: 'left', cursor: 'pointer' }}>
              {courseSelections.length ? courseSelections.length + ' branch' + (courseSelections.length === 1 ? '' : 'es') + ' selected' : 'Search and select branches'}
            </button>
            {courseSelections.length > 0 && <div className={styles.selectedBranches} aria-label="Selected branches">
              {courseSelections.slice(0, 3).map(course => <span key={course} className={styles.selectedBranch}>{course}<button type="button" aria-label={'Remove ' + course} onClick={() => setCourseSelections(current => current.filter(value => value !== course))}>×</button></span>)}
              {courseSelections.length > 3 && <span className={styles.selectedBranch}>+{courseSelections.length - 3} more</span>}
              <button type="button" className={styles.clearBranches} onClick={() => setCourseSelections([])}>Clear</button>
            </div>}
            {showBranchPicker && <div id="prediction-branch-options" className={styles.branchPicker}>
              <input aria-label="Search branches" className="input-editorial" value={branchSearch} onChange={event => setBranchSearch(event.target.value)} placeholder="Search branches…" style={{ width: '100%', padding: '8px 10px', fontSize: '13px' }} />
              <div role="group" aria-label="Preferred branches" className={styles.branchOptions}>
                {filteredCourseOptions.map(course => <label key={course} className={styles.branchOption}>
                  <input type="checkbox" checked={courseSelections.includes(course)} onChange={event => setCourseSelections(current => event.target.checked ? [...current, course] : current.filter(value => value !== course))} />
                  {course}
                </label>)}
                {filteredCourseOptions.length === 0 && <div style={{ padding: '8px 4px', color: 'var(--text-muted)', fontSize: '12px' }}>No matching branches.</div>}
              </div>
              <button type="button" onClick={() => { setBranchSearch(''); setShowBranchPicker(false); }} className="btn-editorial-secondary" style={{ width: '100%', padding: '6px', fontSize: '12px', marginTop: '6px' }}>Done</button>
            </div>}
          </> : <div aria-hidden="true" className={styles.branchPlaceholder} />}
        </div>

        <div className={styles.fieldFull}>
          {examCode === 'COMEDK' ? <div className={styles.formGrid}>
            <div className={styles.field}>
              <label style={{ display: 'block', fontSize: '12px', marginBottom: '4px', fontWeight: 600 }}>Cutoff year</label>
              <select value={2024} disabled className="input-editorial" aria-label="Cutoff year"><option value={2024}>2024</option></select>
            </div>
            <div className={styles.field}>
              <label style={{ display: 'block', fontSize: '12px', marginBottom: '4px', fontWeight: 600 }}>Counselling round</label>
              <select aria-label="Counselling round" value={category ? cutoffRound : ''} disabled={!category} onChange={event => setCutoffRound(Number(event.target.value))} className="input-editorial">
                {category ? comedkRoundOptions.map(round => <option key={round} value={round}>{round === 2 ? '2024 Round 2 Phase 1' : '2024 Round 3'}</option>) : <option value="">Select seat type first</option>}
              </select>
            </div>
            <p className={styles.fieldFull} style={{ margin: 0, color: 'var(--text-muted)', fontSize: '12px' }}>
              {category === 'KKR' ? 'Using verified COMEDK 2024 Round 2 Phase 1 KKR cutoff data.' : category === 'GM' ? 'Using verified COMEDK 2024 Round 3 GM cutoff data.' : 'Select a seat type to see available verified 2024 cutoff data.'}
            </p>
          </div> : examCode === 'KCET' ? <div className={styles.formGrid}>
            <div className={styles.field}>
              <label style={{ display: 'block', fontSize: '12px', marginBottom: '4px', fontWeight: 600 }}>Cutoff year</label>
              <select value={cutoffYear} onChange={event => setCutoffYear(Number(event.target.value))} className="input-editorial" aria-label="Cutoff year">{[2025, 2024, 2023].map(year => <option key={year} value={year}>{year}</option>)}</select>
            </div>
            <div className={styles.field}>
              <label style={{ display: 'block', fontSize: '12px', marginBottom: '4px', fontWeight: 600 }}>Counselling round</label>
              <select aria-label="Counselling round" value={kcetRound} onChange={event => setKcetRound(Number(event.target.value))} className="input-editorial">{[1, 2, 3].map(round => <option key={round} value={round}>Round {round}</option>)}</select>
            </div>
            <p className={styles.fieldFull} style={{ color: 'var(--text-muted)', fontSize: '11px', margin: 0 }}>Verified KEA records; category and round matched exactly.</p>
          </div> : <div className={styles.formGrid}>
            <div className={styles.field}>
              <label htmlFor="prediction-neet-authority" style={{ display: 'block', fontSize: '12px', marginBottom: '4px', fontWeight: 600 }}>Counselling authority</label>
              <select id="prediction-neet-authority" aria-label="Counselling authority" value={NEET_COUNSELLING_AUTHORITIES[0].value} disabled className="input-editorial">
                <option value={NEET_COUNSELLING_AUTHORITIES[0].value}>{NEET_COUNSELLING_AUTHORITIES[0].label}</option>
              </select>
            </div>
            <div className={styles.field}>
              <label htmlFor="prediction-neet-quota" style={{ display: 'block', fontSize: '12px', marginBottom: '4px', fontWeight: 600 }}>Quota</label>
              <select id="prediction-neet-quota" aria-label="Quota" value={NEET_QUOTAS[0].value} disabled className="input-editorial">
                <option value={NEET_QUOTAS[0].value}>{NEET_QUOTAS[0].label}</option>
              </select>
            </div>
            <p className={styles.fieldFull} style={{ margin: 0, color: 'var(--text-muted)', fontSize: '12px' }}>Cutoffs are compared only within this counselling authority and quota pool, so results stay apples-to-apples.</p>
          </div>}
        </div>

        <details className={styles.fieldFull} open={horizontalReservations.length > 0}>
          <summary style={{ cursor: 'pointer', fontSize: '13px', fontWeight: 600, borderTop: '1px solid var(--border-color)', paddingTop: '8px' }}>More Options</summary>
          <div style={{ marginTop: '10px', display: 'grid', gap: '14px' }}>
            {examCode === 'KCET' && <div>
              <label style={{ display: 'block', fontSize: '12px', marginBottom: '4px', fontWeight: 600 }}>Horizontal reservation <span style={{ color: 'var(--text-muted)', fontWeight: 400 }}>(optional, choose one)</span></label>
              <MultiSelectChips options={KCET_HORIZONTAL_RESERVATIONS} selected={horizontalReservations} onChange={handleHorizontalReservationChange} maxHeight="100px" />
            </div>}
            <LocationPreferences filters={locationFilters} onChange={onLocationFiltersChange} />
          </div>
        </details>

        {examChangeNotice && <div role="status" className={styles.fieldFull} style={{ color: 'var(--text-muted)', fontSize: '12px' }}>{examChangeNotice}</div>}
        {visibleFormError && <div role="alert" className={styles.fieldFull} style={{ color: '#B3261E', fontSize: '13px' }}>{visibleFormError}</div>}
      </div>
    </form>
  );
}
