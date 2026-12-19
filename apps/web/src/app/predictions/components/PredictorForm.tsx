'use client';

import { useEffect, useRef, useState } from 'react';
import { apiClient } from '../../../lib/api-client';
import { MultiSelectChips } from './MultiSelectChips';
import { LocationPreferences } from './LocationPreferences';
import {
  EXAM_OPTIONS, ExamCode, KCET_DISCIPLINES, KCET_ENGINEERING_COURSES, KCET_CATEGORIES,
  KCET_HORIZONTAL_RESERVATIONS, COMEDK_COURSES, COMEDK_SEAT_TYPES, NEET_COURSES, NEET_CATEGORY_OPTIONS,
  NEET_COUNSELLING_AUTHORITIES, NEET_QUOTAS, NEET_HORIZONTAL_RESERVATIONS, NEET_REGIONS, neetHasKalyanaKarnatakaColumn, NEET_COURSE_STREAM, KCET_CATEGORY_CODES, kcetCodeForQuota, KCET_DISCIPLINE_STREAM,
} from '../constants';
import type { PredictCollegesRequest, PredictorFilters } from '../types';
import styles from '../prediction.module.css';

interface Props {
  onSubmit: (request: PredictCollegesRequest) => void;
  onExamChange?: (examCode: ExamCode) => void;
  locationFilters?: PredictorFilters;
  onLocationFiltersChange?: (filters: PredictorFilters) => void;
}

/** A verified cutoff list (one year + round + quota + stream) available for comparison. */
interface CutoffList { year: number; round: number; quota: string | null; stream?: string; records: number; colleges: number; categories: string[]; sourceFiles: string[] }
/** The verified lists an exam has in the cutoff database, as served by /cutoffs/coverage. */
interface Coverage { status: 'loading' | 'ready' | 'error'; lists: CutoffList[] }
const COVERAGE_EXAMS: ExamCode[] = ['KCET', 'COMEDK', 'NEET'];
const newestFirst = (values: number[]) => Array.from(new Set(values)).sort((a, b) => b - a);

export function PredictorForm({ onSubmit, onExamChange, locationFilters = {}, onLocationFiltersChange = () => undefined }: Props) {
  const [examCode, setExamCode] = useState<ExamCode>('KCET');
  const [rank, setRank] = useState<number | ''>('');
  const [category, setCategory] = useState('');
  const [discipline, setDiscipline] = useState('Engineering');
  const [courseSelections, setCourseSelections] = useState<string[]>([]);
  const [horizontalReservations, setHorizontalReservations] = useState<string[]>([]);
  const [branchSearch, setBranchSearch] = useState('');
  const [showBranchPicker, setShowBranchPicker] = useState(false);
  const branchPickerRef = useRef<HTMLDivElement>(null);
  const [cutoffRound, setCutoffRound] = useState(0);
  const [cutoffYear, setCutoffYear] = useState(0);
  const [kcetRound, setKcetRound] = useState(0);
  const [kcetQuota, setKcetQuota] = useState('');
  const [neetQuota, setNeetQuota] = useState(NEET_QUOTAS[0].value);
  const [neetRegion, setNeetRegion] = useState(NEET_REGIONS[0].value);
  // '' compares NEET ranks against every available year (the latest round in each).
  const [neetYear, setNeetYear] = useState('');
  const [coverage, setCoverage] = useState<Record<ExamCode, Coverage>>({
    KCET: { status: 'loading', lists: [] }, COMEDK: { status: 'loading', lists: [] }, NEET: { status: 'loading', lists: [] },
  });
  const [coverageAttempt, setCoverageAttempt] = useState(0);
  const [kcetListTouched, setKcetListTouched] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  // The "select a course" error used to stay on screen after a course was picked.
  const visibleFormError = formError === 'Select at least one preferred course.' && courseSelections.length > 0 ? null : formError;
  const [examChangeNotice, setExamChangeNotice] = useState('');

  // Cutoff years, rounds and quotas come only from the verified lists in the cutoff database, so a newly imported
  // year shows up here without a code change. Nothing is offered when they cannot be loaded: there is no fixed list.
  useEffect(() => {
    let alive = true;
    for (const exam of COVERAGE_EXAMS) {
      setCoverage(current => ({ ...current, [exam]: { status: 'loading', lists: current[exam].lists } }));
      apiClient.get<{ lists?: CutoffList[] }>(`/cutoffs/coverage?examCode=${exam}`)
        .then(res => { if (alive) setCoverage(current => ({ ...current, [exam]: { status: 'ready', lists: Array.isArray(res?.lists) ? res.lists : [] } })); })
        .catch(() => { if (alive) setCoverage(current => ({ ...current, [exam]: { status: 'error', lists: [] } })); });
    }
    return () => { alive = false; };
  }, [coverageAttempt]);

  // Each discipline compares only against its own stream's lists (engineering
  // lists for Engineering, pharmacy lists for B-Pharma …).
  const disciplineStream = KCET_DISCIPLINE_STREAM[discipline] ?? discipline;
  const kcetLists = coverage.KCET.lists.filter(list => (list.stream ?? 'Engineering') === disciplineStream);
  const kcetYears = newestFirst(kcetLists.map(list => list.year));

  useEffect(() => {
    if (examCode !== 'KCET' || kcetLists.length === 0) return;
    // A year or round the discipline has no list for is never kept.
    if (kcetListTouched && kcetLists.some(list => list.year === cutoffYear && list.round === kcetRound)) return;
    const newest = kcetLists[0];
    setCutoffYear(newest.year);
    setKcetRound(newest.round);
    setKcetQuota(newest.quota ?? '');
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [examCode, coverage.KCET, disciplineStream, kcetListTouched]);

  const kcetRounds = Array.from(new Set(kcetLists.filter(list => list.year === cutoffYear).map(list => list.round))).sort((a, b) => a - b);
  const kcetQuotas = kcetLists.filter(list => list.year === cutoffYear && list.round === kcetRound);
  const selectedKcetList = kcetQuotas.find(list => (list.quota ?? '') === kcetQuota) ?? null;

  const chooseKcetList = (year: number, round?: number) => {
    setKcetListTouched(true);
    setCutoffYear(year);
    const rounds = kcetLists.filter(list => list.year === year).map(list => list.round);
    const nextRound = round ?? (rounds.includes(kcetRound) ? kcetRound : rounds.sort((a, b) => b - a)[0] ?? kcetRound);
    setKcetRound(nextRound);
    const quotas = kcetLists.filter(list => list.year === year && list.round === nextRound);
    if (quotas.length && !quotas.some(list => (list.quota ?? '') === kcetQuota)) setKcetQuota(quotas[0].quota ?? '');
  };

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
    setHorizontalReservations([]);
    setNeetRegion(NEET_REGIONS[0].value);
    // The newest year and round with verified data for the new exam are chosen from the cutoff database.
    setCutoffRound(0);
    setKcetRound(0);
    setCutoffYear(0);
    setNeetYear('');
    setKcetListTouched(false);
    setFormError(null);
    setExamChangeNotice('Exam changed. Enter the rank and choose course preferences for ' + next + '.');
    setExamCode(next);
    onExamChange?.(next);
  };

  // Bring the whole picker, down to its Done button, into view when it opens: in the sticky Student Details panel it
  // would otherwise open below the visible area, under the sticky Find Colleges button.
  useEffect(() => {
    if (!showBranchPicker) return;
    const frame = requestAnimationFrame(() => branchPickerRef.current?.scrollIntoView?.({ block: 'nearest' }));
    return () => cancelAnimationFrame(frame);
  }, [showBranchPicker]);

  const showKcetCourses = examCode === 'KCET' && discipline === 'Engineering';
  const courseOptions = examCode === 'KCET' ? KCET_ENGINEERING_COURSES : examCode === 'COMEDK' ? COMEDK_COURSES : NEET_COURSES;
  // Only offer KCET categories the selected list actually publishes (for
  // example SC-A…SC-C exist only in KEA's 2026 lists, plain SC only before).
  const kcetCategoryOptions = selectedKcetList
    ? KCET_CATEGORIES.filter(option => selectedKcetList.categories.includes(kcetCodeForQuota(KCET_CATEGORY_CODES[option], selectedKcetList.quota)))
    : KCET_CATEGORIES;
  // A NEET seat type publishes its own categories (Government: GM, SC …; Private: GMP, OPN; NRI; Others: OTH).
  const neetCategoryOptions = NEET_CATEGORY_OPTIONS[neetQuota] ?? [];
  const categoryOptions = examCode === 'KCET' ? kcetCategoryOptions : examCode === 'COMEDK' ? COMEDK_SEAT_TYPES : neetCategoryOptions.map(option => option.value);
  const categoryLabel = (value: string) => (examCode === 'NEET' ? neetCategoryOptions.find(option => option.value === value)?.label : undefined) ?? value;
  // Rural / Kannada medium columns exist only for NEET Government seats; Kalyana Karnataka columns for Government and private GMP seats.
  const showHorizontalReservations = examCode === 'KCET' || (examCode === 'NEET' && neetQuota === 'Government');
  const neetRegionAvailable = neetHasKalyanaKarnatakaColumn(neetQuota, category);
  const handleNeetQuotaChange = (next: string) => {
    setNeetQuota(next);
    const options = NEET_CATEGORY_OPTIONS[next] ?? [];
    setCategory(current => options.length === 1 ? options[0].value : options.some(option => option.value === current) ? current : '');
    if (next !== 'Government') setHorizontalReservations([]);
  };
  useEffect(() => {
    if (examCode === 'KCET' && category && !kcetCategoryOptions.includes(category)) setCategory('');
  }, [examCode, category, kcetCategoryOptions]);
  // COMEDK: the years in the database, and the rounds of the chosen year whose list publishes the chosen seat type.
  const comedkLists = coverage.COMEDK.lists;
  const comedkYears = newestFirst(comedkLists.map(list => list.year));
  const comedkRoundOptions = Array.from(new Set(comedkLists
    .filter(list => list.year === cutoffYear && (!category || list.categories.includes(category)))
    .map(list => list.round))).sort((a, b) => a - b);
  const comedkSelectedList = comedkLists.find(list => list.year === cutoffYear && list.round === cutoffRound && list.categories.includes(category)) ?? null;
  useEffect(() => {
    if (examCode !== 'COMEDK' || comedkYears.length === 0) return;
    if (!comedkYears.includes(cutoffYear)) { setCutoffYear(comedkYears[0]); return; }
    if (comedkRoundOptions.length && !comedkRoundOptions.includes(cutoffRound)) setCutoffRound(comedkRoundOptions[comedkRoundOptions.length - 1]);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [examCode, coverage.COMEDK, cutoffYear, cutoffRound, category]);

  // NEET: the years available for the streams of the chosen courses (MBBS → Medical, BDS → Dental, BAMS … → AYUSH).
  const neetStreams = courseSelections.map(course => NEET_COURSE_STREAM[course]).filter((stream): stream is string => Boolean(stream));
  const neetYears = newestFirst(coverage.NEET.lists.filter(list => !courseSelections.length || neetStreams.includes(list.stream ?? '')).map(list => list.year));
  useEffect(() => {
    if (neetYear && coverage.NEET.status === 'ready' && !neetYears.includes(Number(neetYear))) setNeetYear('');
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [neetYear, coverage.NEET, courseSelections]);

  const examCoverage = coverage[examCode];
  const noCutoffListsMessage = examCode === 'KCET'
    ? `No verified KCET cutoff data is available for ${discipline} yet.`
    : examCode === 'COMEDK' ? 'No verified COMEDK cutoff data is available yet.'
      : 'No verified KEA NEET cutoff data is available for the selected courses.';
  const coverageNotice = examCoverage.status === 'loading' ? <p role="status" className={styles.fieldFull} style={{ margin: 0, color: 'var(--text-muted)', fontSize: '12px' }}>Loading the years with verified cutoff data…</p>
    : examCoverage.status === 'error' ? <p role="alert" className={styles.fieldFull} style={{ margin: 0, color: '#B3261E', fontSize: '12px' }}>
      The years with verified cutoff data could not be loaded from the server. <button type="button" className={styles.textAction} onClick={() => setCoverageAttempt(value => value + 1)}>Retry</button>
    </p> : null;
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
    // KCET and COMEDK compare against one exact year and round; never submit one the database has no list for.
    if (examCode !== 'NEET' || neetYear) {
      if (examCoverage.status === 'loading') { setFormError('The years with verified cutoff data are still loading.'); return; }
      if (examCoverage.status === 'error') { setFormError('The years with verified cutoff data could not be loaded, so there is nothing to compare against. Retry loading them.'); return; }
    }
    if (examCode === 'KCET' && !kcetLists.some(list => list.year === cutoffYear && list.round === kcetRound)) { setFormError(noCutoffListsMessage); return; }
    if (examCode === 'COMEDK' && !comedkSelectedList) {
      setFormError(comedkYears.length ? `No verified COMEDK cutoff data for seat type ${category} in ${cutoffYear}.` : noCutoffListsMessage); return;
    }

    onSubmit({
      examCode,
      rank: Number(rank),
      category: categoryOptions ? category : undefined,
      discipline: examCode === 'KCET' ? discipline : undefined,
      courseSelections: examCode === 'KCET' && discipline !== 'Engineering' ? undefined : courseSelections,
      horizontalReservations: showHorizontalReservations && horizontalReservations.length > 0 ? horizontalReservations : undefined,
      counsellingAuthority: examCode === 'NEET' ? NEET_COUNSELLING_AUTHORITIES[0].value : undefined,
      quota: examCode === 'NEET' ? neetQuota : examCode === 'KCET' && selectedKcetList?.quota ? selectedKcetList.quota : undefined,
      region: examCode === 'NEET' && neetRegionAvailable && neetRegion === 'Kalyana Karnataka' ? neetRegion : undefined,
      cutoffYear: examCode === 'NEET' ? (neetYear ? Number(neetYear) : undefined) : cutoffYear,
      cutoffRound: examCode === 'COMEDK' ? cutoffRound : examCode === 'KCET' ? kcetRound : undefined,
    });
  };

  // The backend accepts at most one KCET / NEET horizontal reservation, so this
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
            <select id="prediction-discipline" aria-label="Discipline" value={discipline} onChange={event => { setDiscipline(event.target.value); setCourseSelections([]); setKcetListTouched(false); }} className="input-editorial">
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
          <select id="prediction-category" aria-label={examCode === 'COMEDK' ? 'COMEDK Seat Type' : 'Category'} value={category} onChange={event => setCategory(event.target.value)} className="input-editorial">
            <option value="">Select {examCode === 'COMEDK' ? 'seat type' : 'category'}</option>
            {categoryOptions.map(option => <option key={option} value={option}>{categoryLabel(option)}</option>)}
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
            {showBranchPicker && <div id="prediction-branch-options" ref={branchPickerRef} className={styles.branchPicker}>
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
              <select value={comedkYears.includes(cutoffYear) ? cutoffYear : ''} disabled={comedkYears.length === 0} onChange={event => setCutoffYear(Number(event.target.value))} className="input-editorial" aria-label="Cutoff year">
                {comedkYears.length ? comedkYears.map(year => <option key={year} value={year}>{year}</option>) : <option value="">{examCoverage.status === 'loading' ? 'Loading…' : 'No verified years'}</option>}
              </select>
            </div>
            <div className={styles.field}>
              <label style={{ display: 'block', fontSize: '12px', marginBottom: '4px', fontWeight: 600 }}>Counselling round</label>
              <select aria-label="Counselling round" value={category && comedkRoundOptions.includes(cutoffRound) ? cutoffRound : ''} disabled={!category || comedkRoundOptions.length === 0} onChange={event => setCutoffRound(Number(event.target.value))} className="input-editorial">
                {!category ? <option value="">Select seat type first</option>
                  : comedkRoundOptions.length ? comedkRoundOptions.map(round => <option key={round} value={round}>{cutoffYear} Round {round}</option>)
                    : <option value="">No verified round for {category}</option>}
              </select>
            </div>
            {coverageNotice}
            {examCoverage.status === 'ready' && <p className={styles.fieldFull} style={{ margin: 0, color: 'var(--text-muted)', fontSize: '12px' }}>
              {!comedkYears.length ? noCutoffListsMessage
                : !category ? `Select a seat type to see its verified ${comedkYears.join(', ')} cutoff rounds.`
                  : comedkSelectedList ? `Using verified COMEDK ${comedkSelectedList.year} Round ${comedkSelectedList.round} ${category} cutoff data (${comedkSelectedList.records.toLocaleString('en-IN')} records).`
                    : `No verified COMEDK cutoff data for seat type ${category} in ${cutoffYear}.`}
            </p>}
          </div> : examCode === 'KCET' ? <div className={styles.formGrid}>
            <div className={styles.field}>
              <label style={{ display: 'block', fontSize: '12px', marginBottom: '4px', fontWeight: 600 }}>Cutoff year</label>
              <select value={kcetYears.includes(cutoffYear) ? cutoffYear : ''} disabled={kcetYears.length === 0} onChange={event => chooseKcetList(Number(event.target.value))} className="input-editorial" aria-label="Cutoff year">
                {kcetYears.length ? kcetYears.map(year => <option key={year} value={year}>{year}</option>) : <option value="">{examCoverage.status === 'loading' ? 'Loading…' : 'No verified years'}</option>}
              </select>
            </div>
            <div className={styles.field}>
              <label style={{ display: 'block', fontSize: '12px', marginBottom: '4px', fontWeight: 600 }}>Counselling round</label>
              <select aria-label="Counselling round" value={kcetRounds.includes(kcetRound) ? kcetRound : ''} disabled={kcetRounds.length === 0} onChange={event => chooseKcetList(cutoffYear, Number(event.target.value))} className="input-editorial">
                {kcetRounds.length ? kcetRounds.map(round => <option key={round} value={round}>Round {round}</option>) : <option value="">—</option>}
              </select>
            </div>
            {coverageNotice}
            {kcetLists.length > 0 && <div className={styles.fieldFull}>
              <label htmlFor="prediction-kcet-quota" style={{ display: 'block', fontSize: '12px', marginBottom: '4px', fontWeight: 600 }}>Quota / seat type</label>
              <select id="prediction-kcet-quota" aria-label="Quota / seat type" value={kcetQuota} onChange={event => { setKcetListTouched(true); setKcetQuota(event.target.value); }} className="input-editorial">
                {kcetQuotas.map(list => <option key={list.quota ?? 'none'} value={list.quota ?? ''}>{list.quota ?? 'Not recorded in this KEA list'}</option>)}
              </select>
            </div>}
            {examCoverage.status === 'ready' && <p className={styles.fieldFull} style={{ color: kcetLists.length ? 'var(--text-muted)' : '#B3261E', fontSize: '11px', margin: 0 }} role={kcetLists.length ? undefined : 'alert'}>
              {!kcetLists.length ? noCutoffListsMessage
                : selectedKcetList
                  ? `Compared only against verified KEA ${selectedKcetList.year} Round ${selectedKcetList.round}${selectedKcetList.quota ? ` · ${selectedKcetList.quota}` : ''} cutoffs (${selectedKcetList.records.toLocaleString('en-IN')} records, ${selectedKcetList.colleges} colleges); category, round and quota matched exactly.`
                  : 'Verified KEA records; category and round matched exactly.'}
            </p>}
          </div> : <div className={styles.formGrid}>
            <div className={styles.field}>
              <label htmlFor="prediction-neet-authority" style={{ display: 'block', fontSize: '12px', marginBottom: '4px', fontWeight: 600 }}>Counselling authority</label>
              <select id="prediction-neet-authority" aria-label="Counselling authority" value={NEET_COUNSELLING_AUTHORITIES[0].value} disabled className="input-editorial">
                <option value={NEET_COUNSELLING_AUTHORITIES[0].value}>{NEET_COUNSELLING_AUTHORITIES[0].label}</option>
              </select>
            </div>
            <div className={styles.field}>
              <label htmlFor="prediction-neet-quota" style={{ display: 'block', fontSize: '12px', marginBottom: '4px', fontWeight: 600 }}>Quota</label>
              <select id="prediction-neet-quota" aria-label="Quota" value={neetQuota} onChange={event => handleNeetQuotaChange(event.target.value)} className="input-editorial">
                {NEET_QUOTAS.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}
              </select>
            </div>
            <div className={styles.field}>
              <label htmlFor="prediction-neet-region" style={{ display: 'block', fontSize: '12px', marginBottom: '4px', fontWeight: 600 }}>Seat region</label>
              <select id="prediction-neet-region" aria-label="Seat region" value={neetRegionAvailable ? neetRegion : NEET_REGIONS[0].value} disabled={!neetRegionAvailable} onChange={event => setNeetRegion(event.target.value)} className="input-editorial">
                {NEET_REGIONS.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}
              </select>
            </div>
            <div className={styles.field}>
              <label htmlFor="prediction-neet-year" style={{ display: 'block', fontSize: '12px', marginBottom: '4px', fontWeight: 600 }}>Cutoff year</label>
              <select id="prediction-neet-year" aria-label="Cutoff year" value={neetYear} onChange={event => setNeetYear(event.target.value)} className="input-editorial">
                <option value="">All years{neetYears.length ? ` (${neetYears[neetYears.length - 1]}–${neetYears[0]})` : ''}</option>
                {neetYears.map(year => <option key={year} value={year}>{year}</option>)}
              </select>
            </div>
            {neetYear ? coverageNotice : null}
            {coverage.NEET.status === 'ready' && courseSelections.length > 0 && neetYears.length === 0 && <p role="alert" className={styles.fieldFull} style={{ margin: 0, color: '#B3261E', fontSize: '12px' }}>{noCutoffListsMessage}</p>}
            <p className={styles.fieldFull} style={{ margin: 0, color: 'var(--text-muted)', fontSize: '12px' }}>Cutoffs are compared only against the KEA list for this quota, category, seat region{neetYear ? ` and ${neetYear}` : ''}, so results stay apples-to-apples.{!neetRegionAvailable && category ? ' KEA publishes no Kalyana Karnataka list for these seats.' : ''}</p>
          </div>}
        </div>

        <details className={styles.fieldFull} open={horizontalReservations.length > 0}>
          <summary style={{ cursor: 'pointer', fontSize: '13px', fontWeight: 600, borderTop: '1px solid var(--border-color)', paddingTop: '8px' }}>More Options</summary>
          <div style={{ marginTop: '10px', display: 'grid', gap: '14px' }}>
            {showHorizontalReservations && <div>
              <label style={{ display: 'block', fontSize: '12px', marginBottom: '4px', fontWeight: 600 }}>Horizontal reservation <span style={{ color: 'var(--text-muted)', fontWeight: 400 }}>(optional, choose one)</span></label>
              <MultiSelectChips options={examCode === 'NEET' ? NEET_HORIZONTAL_RESERVATIONS : KCET_HORIZONTAL_RESERVATIONS} selected={horizontalReservations} onChange={handleHorizontalReservationChange} maxHeight="100px" />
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
