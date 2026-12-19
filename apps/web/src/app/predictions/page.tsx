'use client';

import { useEffect, useRef, useState } from 'react';
import { apiClient, ApiError } from '../../lib/api-client';
import { useDebouncedValue } from '../../hooks/useDebouncedValue';
import { PredictorForm } from './components/PredictorForm';
import { ResultCard } from './components/ResultCard';
import { FiltersPanel, type PredictionSortOption } from './components/FiltersPanel';
import { InsightsPanel } from './components/InsightsPanel';
import { CompareDrawer } from './components/CompareDrawer';
import type { PredictCollegesRequest, PredictCollegesResponse, PredictorFilters, RankedCollegeResult } from './types';
import { ReportDownloadButton } from '../../components/ui/ReportDownloadButton';
import type { ExamCode } from './constants';
import { KCET_ENGINEERING_COURSES, COMEDK_COURSES, NEET_COURSES } from './constants';
import { describeEmptyResults } from './zero-results';
import styles from './prediction.module.css';

const MAX_COMPARE = 4;
const compareKey = (result: RankedCollegeResult) => result.collegeId;
const coursesForExam = (exam: ExamCode) => exam === 'KCET' ? KCET_ENGINEERING_COURSES : exam === 'COMEDK' ? COMEDK_COURSES : NEET_COURSES;

function pageItems(current: number, total: number): Array<number | 'ellipsis'> {
  if (total <= 7) return Array.from({ length: total }, (_, index) => index + 1);
  const pages = new Set([1, total, current, current - 1, current + 1]);
  const visible = Array.from(pages).filter(page => page >= 1 && page <= total).sort((a, b) => a - b);
  return visible.flatMap((page, index) => index > 0 && page - visible[index - 1] > 1
    ? ['ellipsis' as const, page]
    : [page]);
}

export default function PredictionsPage() {
  const [baseRequest, setBaseRequest] = useState<PredictCollegesRequest | null>(null);
  const [selectedExam, setSelectedExam] = useState<ExamCode>('KCET');
  const [filters, setFilters] = useState<PredictorFilters>({});
  const [sortBy, setSortBy] = useState<PredictionSortOption>('rank_fit');
  const [page, setPage] = useState(1);
  const [retryToken, setRetryToken] = useState(0);
  const [response, setResponse] = useState<PredictCollegesResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [compareIds, setCompareIds] = useState<string[]>([]);
  const [showCompare, setShowCompare] = useState(false);
  const requestSequenceRef = useRef(0);
  const debouncedFilters = useDebouncedValue(filters, 450);
  const filtersPending = JSON.stringify(filters) !== JSON.stringify(debouncedFilters);
  const examChangePending = Boolean(baseRequest && selectedExam !== baseRequest.examCode);

  useEffect(() => {
    if (!baseRequest) return;
    if (filtersPending) {
      setLoading(true);
      setError(null);
      return;
    }

    const controller = new AbortController();
    const sequence = ++requestSequenceRef.current;
    setLoading(true);
    setError(null);
    apiClient.post<PredictCollegesResponse>('/predictions/colleges', {
      ...baseRequest,
      filters: Object.keys(debouncedFilters).length ? debouncedFilters : undefined,
      sortBy,
      page,
      limit: 4,
    }, undefined, undefined, controller.signal)
      .then(result => {
        if (!controller.signal.aborted && sequence === requestSequenceRef.current) setResponse(result);
      })
      .catch(err => {
        if (controller.signal.aborted || sequence !== requestSequenceRef.current) return;
        setResponse(null);
        setError(err instanceof ApiError ? err.message : 'Something went wrong computing your predictions. Please try again.');
      })
      .finally(() => {
        if (!controller.signal.aborted && sequence === requestSequenceRef.current) setLoading(false);
      });
    return () => controller.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [baseRequest, debouncedFilters, filtersPending, sortBy, page, retryToken]);

  const handleExamChange = (exam: ExamCode) => {
    setPage(1);
    setSelectedExam(exam);
    const allowedCourses = coursesForExam(exam);
    setFilters(current => {
      if (!current.course || allowedCourses.includes(current.course)) return current;
      const next = { ...current };
      delete next.course;
      return next;
    });
  };

  const handlePredict = (request: PredictCollegesRequest) => {
    setPage(1);
    setSelectedExam(request.examCode);
    setLoading(true);
    setError(null);
    // Keep the previous response in memory during the request. The results
    // area shows its loading state while the fixed page grid stays in place.
    setBaseRequest(request);
  };

  const updateFilters = (next: PredictorFilters) => {
    setPage(1);
    if (baseRequest) setLoading(true);
    setFilters(next);
  };

  const updateSort = (next: PredictionSortOption) => {
    setPage(1);
    if (baseRequest) setLoading(true);
    setSortBy(next);
  };

  const updatePage = (next: number) => {
    if (baseRequest) setLoading(true);
    setPage(next);
  };

  const toggleCompare = (collegeId: string) => {
    setCompareIds(previous => previous.includes(collegeId)
      ? previous.filter(id => id !== collegeId)
      : previous.length < MAX_COMPARE ? [...previous, collegeId] : previous);
  };

  const compareResults = (response?.results ?? []).filter(result => compareIds.includes(compareKey(result)));
  const displayResults = response?.results ?? [];
  const selectedLocation = filters.district || 'All districts';

  return (
    <main className={`section-padding container-editorial ${styles.pageRoot}`} style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
      <header className={styles.pageHeader} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '12px', borderBottom: '1px solid var(--border-color)', paddingBottom: '12px' }}>
        <div style={{ minWidth: 0 }}>
          <span style={{ fontSize: '12px', textTransform: 'uppercase', letterSpacing: '0.12em', color: 'var(--accent-blue)', fontWeight: 600 }}>KCET · COMEDK · NEET</span>
          <h1 className="text-section-title font-serif" style={{ margin: '4px 0', fontSize: 'clamp(24px, 4cqi, 34px)' }}>College Prediction</h1>
          <p className="text-body" style={{ maxWidth: '640px', margin: 0, fontSize: '14px' }}>Compare your rank with verified historical counselling data.</p>
        </div>
        <ReportDownloadButton reportType="admission_prediction" tooltip="Download Report" size="md" />
      </header>

      <div className={styles.mainGrid}>
        <section className={styles.studentColumn} aria-label="Student and location preferences">
          <PredictorForm onSubmit={handlePredict} onExamChange={handleExamChange} locationFilters={filters} onLocationFiltersChange={updateFilters} />
          <div className={styles.formActions}>
            <button type="submit" form="prediction-student-form" className="btn-editorial-primary" disabled={loading} style={{ width: '100%' }}>
              {loading ? 'Finding colleges…' : 'Find Colleges →'}
            </button>
          </div>
        </section>

        <section className={styles.resultsColumn} aria-label="College search and results">
          <FiltersPanel
            examCode={selectedExam}
            filters={filters}
            onChange={updateFilters}
            sortBy={sortBy}
            onSortByChange={updateSort}
          />

          {!baseRequest && !loading && <div className="card-editorial" style={{ padding: '18px', color: 'var(--text-muted)', fontSize: '13px' }}>
            Enter your student details and select <strong>Find Colleges</strong> to view supported results.
          </div>}

          {examChangePending && !loading && <div role="status" className="card-editorial" style={{ padding: '14px', color: 'var(--text-muted)', fontSize: '13px' }}>Update the exam details and choose Find Colleges to view {selectedExam} results.</div>}

          {loading && <div className="card-editorial" role="status" aria-live="polite" style={{ padding: '24px 16px', textAlign: 'center', color: 'var(--text-muted)' }}>
            Finding colleges using the selected examination and filters…
          </div>}

          {error && <div className="card-editorial" role="alert" style={{ padding: '16px', color: '#B3261E' }}>{error}</div>}

          {response && !loading && !examChangePending && <>
            <div className={styles.resultsSummary} aria-live="polite">
              <div>
                <strong>{response.totalResults} college{response.totalResults === 1 ? '' : 's'}</strong>
                <span> · {baseRequest?.examCode ?? selectedExam} · {selectedLocation} · {baseRequest?.category ?? 'All categories'}</span>
              </div>
              {compareIds.length > 0 && <button type="button" onClick={() => setShowCompare(true)} className="btn-editorial-secondary" style={{ padding: '7px 12px', fontSize: '12px' }}>Compare ({compareIds.length})</button>}
            </div>
            {response.cutoffBasis && <p role="note" style={{ fontSize: '12px', color: 'var(--text-muted)', margin: 0 }}>
              Compared against {response.cutoffBasis.examCode} {response.cutoffBasis.year ?? 'all years'}{response.cutoffBasis.round ? ` Round ${response.cutoffBasis.round}` : ', all rounds'} · {response.cutoffBasis.quota ?? 'quota not recorded'} · {response.cutoffBasis.category} closing ranks
              ({response.cutoffBasis.records.toLocaleString('en-IN')} verified record{response.cutoffBasis.records === 1 ? '' : 's'}{response.cutoffBasis.sourceFiles.length ? `; source: ${response.cutoffBasis.sourceFiles.slice(0, 3).join(', ')}${response.cutoffBasis.sourceFiles.length > 3 ? ` and ${response.cutoffBasis.sourceFiles.length - 3} more` : ''}` : ''}).
            </p>}
            {response.cutoffBasis && response.cutoffBasis.records === 0 && <div role="alert" className="card-editorial" style={{ padding: '12px 14px', fontSize: '13px', color: '#B3261E' }}>
              No verified {response.cutoffBasis.examCode} cutoff data matches {response.cutoffBasis.year ?? 'any year'}{response.cutoffBasis.round ? ` Round ${response.cutoffBasis.round}` : ''} · {response.cutoffBasis.quota ?? 'this quota'} · {response.cutoffBasis.category} for the selected courses. No other year is substituted: choose another year, seat type or category.
            </div>}
            {response.insights.length > 0 && <InsightsPanel insights={response.insights} />}
            {displayResults.length === 0 ? <div className="card-editorial" style={{ padding: '18px', display: 'grid', gap: '10px' }}>
              <h2 className="font-serif" style={{ fontSize: '17px', margin: 0 }}>No matching colleges</h2>
              <p style={{ fontSize: '13px', lineHeight: 1.5, margin: 0, color: 'var(--text-muted)' }}>{describeEmptyResults(baseRequest?.examCode ?? selectedExam, baseRequest!, filters, response.filterDiagnostics)}</p>
              {(filters.district || filters.course || Object.keys(filters).length > 0) && <div className={styles.filterTools}>
                {filters.district && <button type="button" onClick={() => setFilters(current => { const next = { ...current }; delete next.district; return next; })} className="btn-editorial-secondary" style={{ padding: '6px 10px', fontSize: '12px' }}>Clear district</button>}
                {filters.course && <button type="button" onClick={() => setFilters(current => { const next = { ...current }; delete next.course; return next; })} className="btn-editorial-secondary" style={{ padding: '6px 10px', fontSize: '12px' }}>Clear course</button>}
                <button type="button" onClick={() => { setFilters({}); setSortBy('rank_fit'); setPage(1); }} className="btn-editorial-secondary" style={{ padding: '6px 10px', fontSize: '12px' }}>Clear all filters</button>
              </div>}
            </div> : displayResults.map(result => <ResultCard key={result.collegeId} result={result} examCode={baseRequest?.examCode ?? 'KCET'} selected={compareIds.includes(result.collegeId)} onToggleCompare={toggleCompare} compareDisabled={compareIds.length >= MAX_COMPARE} />)}

            {response.totalPages > 1 && <nav aria-label="Prediction results pages" className={styles.pagination}>
              <button type="button" onClick={() => updatePage(Math.max(1, page - 1))} disabled={page <= 1} className="btn-editorial-secondary">← Previous</button>
              <div className={styles.pageNumbers}>
                {pageItems(response.page, response.totalPages).map((item, index) => item === 'ellipsis'
                  ? <span key={`ellipsis-${index}`} aria-hidden="true">…</span>
                  : <button key={item} type="button" onClick={() => updatePage(item)} aria-label={`Page ${item}`} aria-current={item === response.page ? 'page' : undefined} className={item === response.page ? styles.currentPage : styles.pageNumber}>{item}</button>)}
              </div>
              <button type="button" onClick={() => updatePage(Math.min(response.totalPages, page + 1))} disabled={page >= response.totalPages} className="btn-editorial-secondary">Next →</button>
              <span className={styles.paginationTotal}>{response.totalResults} colleges · {response.totalPages} pages</span>
            </nav>}
          </>}
        </section>
      </div>

      {showCompare && <CompareDrawer selected={compareResults} onClose={() => setShowCompare(false)} onRemove={id => setCompareIds(previous => previous.filter(collegeId => collegeId !== id))} />}
    </main>
  );
}
