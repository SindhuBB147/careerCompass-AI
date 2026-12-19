'use client';

import React, { Suspense, useEffect, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useAdminAuth } from '../../../../contexts/AdminAuthContext';
import { cutoffRecordsApi, type CutoffRecord, type RecordFacets, type RecordFilters } from '../../../../lib/cutoff-pdf-import-api';
import { AdminPagination } from '../../../../components/admin/AdminPagination';

function RecordsContent() {
  const { adminToken } = useAdminAuth();
  const params = useSearchParams();
  const [filters, setFilters] = useState<RecordFilters>({
    examCode: params.get('examCode') ?? 'KCET',
    year: params.get('year') ? Number(params.get('year')) : '',
    round: params.get('round') ? Number(params.get('round')) : '',
    importId: params.get('importId') ?? undefined,
    page: 1,
    limit: 50,
  });
  const [facets, setFacets] = useState<RecordFacets | null>(null);
  const [data, setData] = useState<{ results: CutoffRecord[]; total: number; totalPages: number } | null>(null);
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    if (!adminToken) return;
    cutoffRecordsApi.facets(adminToken, { examCode: filters.examCode, year: filters.year, round: filters.round, collegeId: filters.collegeId })
      .then(setFacets).catch(() => setFacets(null));
  }, [adminToken, filters.examCode, filters.year, filters.round, filters.collegeId]);

  useEffect(() => {
    if (!adminToken) return;
    setIsLoading(true);
    cutoffRecordsApi.list(adminToken, filters)
      .then(r => setData(r))
      .catch(() => setData(null))
      .finally(() => setIsLoading(false));
  }, [adminToken, filters]);

  const set = (patch: Partial<RecordFilters>) => setFilters(f => ({ ...f, ...patch, page: patch.page ?? 1 }));

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '18px' }}>
      <div className="admin-page-header">
        <div>
          <p style={{ margin: 0, fontSize: '12px' }}><Link href="/admin/cutoffs">← Cutoff Management</Link></p>
          <h1 className="font-serif admin-page-title">Round-wise cutoff records</h1>
          <p className="admin-page-subtitle">Every stored record is kept per exam, year, round and quota — rounds and seat types are never merged.</p>
        </div>
      </div>

      <div className="card-editorial" style={{ padding: '16px', display: 'flex', flexWrap: 'wrap', gap: '8px' }}>
        <select className="input-editorial" aria-label="Exam" value={filters.examCode ?? ''} onChange={e => set({ examCode: e.target.value, year: '', round: '', collegeId: undefined, courseId: undefined, category: undefined, quota: undefined })} style={{ maxWidth: '120px' }}>
          {(facets?.exams ?? ['KCET', 'COMEDK', 'NEET']).map(x => <option key={x} value={x}>{x}</option>)}
        </select>
        <select className="input-editorial" aria-label="Year" value={filters.year ?? ''} onChange={e => set({ year: e.target.value ? Number(e.target.value) : '', round: '' })} style={{ maxWidth: '110px' }}>
          <option value="">All years</option>
          {facets?.years.map(y => <option key={y} value={y}>{y}</option>)}
        </select>
        <select className="input-editorial" aria-label="Round" value={filters.round ?? ''} onChange={e => set({ round: e.target.value ? Number(e.target.value) : '' })} style={{ maxWidth: '120px' }}>
          <option value="">All rounds</option>
          {facets?.rounds.map(r => <option key={r} value={r}>Round {r}</option>)}
        </select>
        <select className="input-editorial" aria-label="Quota" value={filters.quota ?? ''} onChange={e => set({ quota: e.target.value || undefined })} style={{ maxWidth: '190px' }}>
          <option value="">All quotas</option>
          {facets?.quotas.map(q => <option key={q ?? '__none__'} value={q ?? '__none__'}>{q ?? 'Quota not recorded'}</option>)}
        </select>
        <select className="input-editorial" aria-label="College" value={filters.collegeId ?? ''} onChange={e => set({ collegeId: e.target.value || undefined, courseId: undefined })} style={{ maxWidth: '260px' }}>
          <option value="">All colleges ({facets?.colleges.length ?? 0})</option>
          {facets?.colleges.map(c => <option key={c.id} value={c.id}>{c.name}{c.code ? ` (${c.code})` : ''}</option>)}
        </select>
        <select className="input-editorial" aria-label="Branch" value={filters.courseId ?? ''} disabled={!filters.collegeId} onChange={e => set({ courseId: e.target.value || undefined })} style={{ maxWidth: '240px' }}>
          <option value="">{filters.collegeId ? 'All branches' : 'Pick a college for branches'}</option>
          {facets?.courses.map(c => <option key={c.id} value={c.id}>{c.name} · {c.id}</option>)}
        </select>
        <select className="input-editorial" aria-label="Category" value={filters.category ?? ''} onChange={e => set({ category: e.target.value || undefined })} style={{ maxWidth: '120px' }}>
          <option value="">All categories</option>
          {facets?.categories.map(c => <option key={c} value={c}>{c}</option>)}
        </select>
        <input className="input-editorial" aria-label="Search" placeholder="Search branch / KEA code" value={filters.search ?? ''} onChange={e => set({ search: e.target.value || undefined })} style={{ maxWidth: '200px' }} />
        {filters.importId && (
          <button className="admin-table-action-btn" onClick={() => set({ importId: undefined })}>Only import {filters.importId} ✕</button>
        )}
      </div>

      <div className="card-editorial" style={{ padding: '16px' }}>
        <p style={{ marginTop: 0, fontSize: '12px', color: 'var(--text-muted)' }}>{isLoading ? 'Loading…' : `${(data?.total ?? 0).toLocaleString()} record(s)`}</p>
        <div className="admin-table-wrap">
          <table className="admin-table" style={{ fontSize: '12px' }}>
            <thead>
              <tr><th>Exam</th><th>Year</th><th>Round</th><th>Quota</th><th>College</th><th>Branch</th><th>Category</th><th>Closing rank</th><th>Source</th><th>Status</th></tr>
            </thead>
            <tbody>
              {(data?.results ?? []).map(r => (
                <tr key={r._id}>
                  <td>{r.examCode}</td>
                  <td>{r.year}</td>
                  <td>{r.round}</td>
                  <td>{r.quota ?? <span style={{ color: 'var(--text-muted)' }}>not recorded</span>}</td>
                  <td style={{ maxWidth: '220px' }}>{r.collegeName ?? r.collegeId}{r.metadata?.keaCollegeCode ? <div style={{ color: 'var(--text-muted)' }}>KEA {r.metadata.keaCollegeCode}</div> : null}</td>
                  <td style={{ maxWidth: '240px' }}>{r.courseName ?? r.courseId}<div style={{ color: 'var(--text-muted)' }}>{r.courseId}{r.metadata?.keaCourseCode ? ` · KEA ${r.metadata.keaCourseCode}` : ''}</div></td>
                  <td><strong>{r.category}</strong></td>
                  <td style={{ fontVariantNumeric: 'tabular-nums' }}>{r.metadata?.rankText ?? r.closingRank}</td>
                  <td style={{ maxWidth: '200px' }}>{r.metadata?.sourceFile ?? r.source}{r.metadata?.sourcePage ? `, p${r.metadata.sourcePage}` : ''}{r.metadata?.importId ? <div style={{ color: 'var(--text-muted)' }}><Link href={`/admin/cutoffs/pdf-import/${r.metadata.importId}`}>{r.metadata.importId}</Link></div> : null}</td>
                  <td><span className={`admin-status-badge ${r.status === 'verified' ? 'admin-status-success' : 'admin-status-neutral'}`}>{r.status}</span></td>
                </tr>
              ))}
              {!isLoading && !data?.results.length && <tr><td colSpan={10} style={{ textAlign: 'center', color: 'var(--text-muted)' }}>No records match these filters.</td></tr>}
            </tbody>
          </table>
        </div>
        <AdminPagination page={filters.page ?? 1} totalPages={data?.totalPages ?? 1} onChange={p => setFilters(f => ({ ...f, page: p }))} />
      </div>
    </div>
  );
}

export default function CutoffRecordsPage() {
  return (
    <Suspense fallback={<div className="admin-loading">Loading records…</div>}>
      <RecordsContent />
    </Suspense>
  );
}
