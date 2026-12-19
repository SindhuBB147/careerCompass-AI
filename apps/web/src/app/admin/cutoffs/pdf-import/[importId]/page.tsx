'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useAdminAuth } from '../../../../../contexts/AdminAuthContext';
import { apiClient, ApiError } from '../../../../../lib/api-client';
import {
  cutoffPdfImportApi, downloadAuthenticated, formatImportStatus, importFileUrls, IMPORT_STATUS_TONE, STATUS_META,
  type CutoffPdfImport, type CutoffPdfImportRow, type ImportReport, type ImportRowStatus, type ReviewGroups, type RowFilters,
} from '../../../../../lib/cutoff-pdf-import-api';
import { StatCard } from '../../../../../components/admin/StatCard';

const STATUS_ORDER: ImportRowStatus[] = ['valid', 'unmatched_college', 'unmatched_branch', 'unmatched_category', 'duplicate', 'suspicious'];
const PAGE_SIZE = 100;

function Evidence({ label, value, evidence }: { label: string; value: React.ReactNode; evidence?: { page: number; text: string } | null }) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '2px', minWidth: '150px' }}>
      <span style={{ fontSize: '11px', textTransform: 'uppercase', letterSpacing: '0.04em', color: 'var(--text-muted)' }}>{label}</span>
      <strong style={{ fontSize: '15px' }}>{value ?? '—'}</strong>
      {evidence && <span style={{ fontSize: '11px', color: 'var(--text-muted)' }} title={evidence.text}>p{evidence.page}: “{evidence.text.length > 70 ? `${evidence.text.slice(0, 70)}…` : evidence.text}”</span>}
    </div>
  );
}

function CollegePicker({ token, code, onPick }: { token: string; code: string; onPick: (id: string, name: string) => void }) {
  const [q, setQ] = useState('');
  const [results, setResults] = useState<Array<{ _id: string; collegeId?: string; name: string; city?: string }>>([]);
  useEffect(() => {
    if (q.trim().length < 3) { setResults([]); return; }
    const ctrl = new AbortController();
    const t = setTimeout(() => {
      apiClient.get<{ results: Array<{ _id: string; collegeId?: string; name: string; city?: string }> }>(`/colleges?q=${encodeURIComponent(q.trim())}&limit=8&discipline=Engineering`, token, ctrl.signal)
        .then(r => setResults(r.results ?? []))
        .catch(() => undefined);
    }, 250);
    return () => { clearTimeout(t); ctrl.abort(); };
  }, [q, token]);
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '4px', minWidth: '260px' }}>
      <input className="input-editorial" placeholder="Search CareerCompass colleges…" value={q} onChange={e => setQ(e.target.value)} aria-label={`Search colleges for ${code}`} style={{ fontSize: '12px' }} />
      {results.map(c => (
        <button key={c._id} type="button" className="admin-table-action-btn" style={{ textAlign: 'left' }} onClick={() => onPick(c._id, c.name)}>
          Map to {c.name}{c.collegeId ? ` (${c.collegeId})` : ''}{c.city ? ` · ${c.city}` : ''}
        </button>
      ))}
    </div>
  );
}

export default function CutoffPdfImportDetailPage() {
  const { importId } = useParams<{ importId: string }>();
  const { adminToken } = useAdminAuth();
  const [imp, setImp] = useState<CutoffPdfImport | null>(null);
  const [tab, setTab] = useState<'preview' | 'review' | 'report'>('preview');
  const [filters, setFilters] = useState<RowFilters>({ status: '', offset: 0, limit: PAGE_SIZE });
  const [rows, setRows] = useState<CutoffPdfImportRow[]>([]);
  const [total, setTotal] = useState(0);
  const [groups, setGroups] = useState<ReviewGroups | null>(null);
  const [report, setReport] = useState<ImportReport | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState<{ tone: 'success' | 'error' | 'info'; text: string } | null>(null);
  const [branchChoice, setBranchChoice] = useState<Record<string, string>>({});

  const loadImport = useCallback(() => {
    if (!adminToken || !importId) return;
    cutoffPdfImportApi.get(adminToken, importId).then(setImp).catch(err => setMessage({ tone: 'error', text: err instanceof ApiError ? err.message : 'Could not load import.' }));
  }, [adminToken, importId]);

  const loadRows = useCallback(() => {
    if (!adminToken || !importId) return;
    cutoffPdfImportApi.rows(adminToken, importId, filters).then(r => { setRows(r.rows); setTotal(r.total); }).catch(() => { setRows([]); setTotal(0); });
  }, [adminToken, importId, filters]);

  const loadGroups = useCallback(() => {
    if (!adminToken || !importId) return;
    cutoffPdfImportApi.groups(adminToken, importId).then(setGroups).catch(() => setGroups(null));
  }, [adminToken, importId]);

  const loadReport = useCallback(() => {
    if (!adminToken || !importId) return;
    cutoffPdfImportApi.report(adminToken, importId).then(setReport).catch(() => setReport(null));
  }, [adminToken, importId]);

  useEffect(loadImport, [loadImport]);
  useEffect(() => { if (tab === 'preview') loadRows(); }, [tab, loadRows]);
  useEffect(() => { if (tab === 'review') loadGroups(); if (tab === 'report') loadReport(); }, [tab, loadGroups, loadReport]);

  const refreshAll = () => { loadImport(); loadRows(); if (tab === 'review') loadGroups(); if (tab === 'report') loadReport(); };

  const run = async (label: string, fn: () => Promise<unknown>, success?: string) => {
    setBusy(label);
    setMessage(null);
    try {
      await fn();
      if (success) setMessage({ tone: 'success', text: success });
      refreshAll();
    } catch (err) {
      setMessage({ tone: 'error', text: err instanceof ApiError ? err.message : `${label} failed.` });
    } finally {
      setBusy(null);
    }
  };

  const summary = imp?.summary ?? {};
  const locked = !imp || ['discarded', 'failed', 'importing', 'extracting'].includes(imp.status);
  const categories = useMemo(() => imp?.extraction?.headerLayouts?.[0] ?? [], [imp]);
  const d = imp?.detected;

  const handleConfirm = () => {
    if (!adminToken || !imp?.effective) return;
    const ready = summary.readyToImport ?? 0;
    const e = imp.effective;
    const ok = window.confirm(
      `Import ${ready.toLocaleString()} validated row(s) as ${e.examCode} ${e.year} Round ${e.round}${e.quota ? ` · ${e.quota}` : ''}?\n\n` +
      'Only confirmed, validated rows are written. Rows that need review stay in this import, nothing is overwritten, and other years and rounds are untouched.',
    );
    if (!ok) return;
    run('Import', async () => {
      const res = await cutoffPdfImportApi.confirm(adminToken, imp.importId);
      setReport(res.report);
      setTab('report');
      setMessage({ tone: 'success', text: `Imported ${res.inserted.toLocaleString()} record(s)${res.failed ? `, ${res.failed} failed` : ''}${res.conflictsQueued ? `, ${res.conflictsQueued} conflict(s) queued` : ''}. ${res.skippedDuplicates} already-stored duplicate(s) skipped.` });
    });
  };

  if (!imp) {
    return <div className="admin-loading">{message?.text ?? 'Loading import…'}</div>;
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '18px' }}>
      <div className="admin-page-header" style={{ alignItems: 'flex-start' }}>
        <div>
          <p style={{ margin: 0, fontSize: '12px' }}><Link href="/admin/cutoffs/pdf-import">← PDF imports</Link></p>
          <h1 className="font-serif admin-page-title" style={{ wordBreak: 'break-word' }}>{imp.file.originalName}</h1>
          <p className="admin-page-subtitle">
            <span className={`admin-status-badge ${IMPORT_STATUS_TONE[imp.status]}`}>{formatImportStatus(imp.status)}</span>
            {' '}Import {imp.importId} · uploaded {new Date(imp.createdAt).toLocaleString()} · SHA-256 {imp.file.sha256.slice(0, 16)}…
          </p>
        </div>
        <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
          <button className="btn-editorial-secondary" onClick={() => adminToken && downloadAuthenticated(adminToken, importFileUrls.pdf(imp.importId), imp.file.originalName, true).catch(err => setMessage({ tone: 'error', text: err.message }))}>Original PDF</button>
          {!locked && (
            <button className="btn-editorial-secondary" disabled={!!busy} title="Re-match every row against current colleges, courses and verified aliases, and re-check duplicates"
              onClick={() => adminToken && run('Re-run matching', () => cutoffPdfImportApi.revalidate(adminToken, imp.importId), 'Matching and duplicate checks re-run.')}>
              {busy === 'Re-run matching' ? 'Re-matching…' : 'Re-run matching'}
            </button>
          )}
          {!locked && imp.status === 'preview' && (
            <button className="btn-editorial-secondary" disabled={!!busy} onClick={() => window.confirm('Discard this import? Nothing from it has been imported; the file and rows stay for audit.') && adminToken && run('Discard', () => cutoffPdfImportApi.discard(adminToken, imp.importId), 'Import discarded.')}>Discard</button>
          )}
          {!locked && (
            <button className="btn-editorial-primary" disabled={!!busy || imp.blockers.length > 0 || !(summary.readyToImport > 0)} onClick={handleConfirm}>
              {busy === 'Import' ? 'Importing…' : `Confirm import (${(summary.readyToImport ?? 0).toLocaleString()} rows)`}
            </button>
          )}
        </div>
      </div>

      {message && <div className="admin-inline-message" data-tone={message.tone}>{message.text}</div>}
      {imp.error && <div className="admin-inline-message" data-tone="error">{imp.error}</div>}
      {imp.blockers.map(b => <div key={b} className="admin-inline-message" data-tone="error">Blocked: {b}</div>)}
      {imp.warnings.map(w => <div key={w} className="admin-inline-message" data-tone="info">{w}</div>)}

      <div className="card-editorial" style={{ padding: '18px', display: 'flex', flexDirection: 'column', gap: '14px' }}>
        <h2 className="admin-chart-title" style={{ margin: 0 }}>Read from the PDF</h2>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '22px' }}>
          <Evidence label="Exam" value={imp.effective?.examCode} evidence={d?.examCode?.evidence} />
          <Evidence label="Year" value={imp.effective?.year} evidence={d?.year?.evidence} />
          <Evidence label="Round" value={imp.effective ? `Round ${imp.effective.round}${d?.roundLabel ? ` (${d.roundLabel})` : ''}` : null} evidence={d?.round?.evidence} />
          <Evidence label="Quota / seat type" value={imp.effective?.quota} evidence={d?.quota?.evidence} />
          <Evidence label="Authority" value={imp.effective?.counsellingAuthority} evidence={d?.counsellingAuthority?.evidence} />
          <Evidence label="Stream" value={imp.effective?.stream} evidence={d?.stream?.evidence} />
          <Evidence label="Allotment" value={d?.allotmentType} />
          <Evidence label="Generated on" value={d?.generatedOn} />
        </div>
        {imp.extraction && (
          <p style={{ margin: 0, fontSize: '12px', color: 'var(--text-secondary)' }}>
            {imp.extraction.method === 'text-layer' ? 'Text layer (no OCR needed)' : `OCR (${imp.extraction.ocrEngine ?? 'engine'}) on pages ${imp.extraction.scannedPages.join(', ')}`}
            {' · '}{imp.extraction.pageCount} pages · {imp.extraction.tables} college tables · {imp.extraction.courseRows.toLocaleString()} course rows
            {' · '}{imp.extraction.rankCells.toLocaleString()} published ranks · {imp.extraction.emptyCells.toLocaleString()} “--” cells (no allotment, skipped)
            {' · '}{imp.extraction.tablesSpanningPages.length} table(s) continued across pages · {imp.extraction.headerLayouts?.[0]?.length ?? 0} category columns
            {' · '}read in {(imp.extraction.durationMs / 1000).toFixed(1)}s
          </p>
        )}
      </div>

      <div className="admin-kpi-grid">
        {STATUS_ORDER.map(s => (
          <button key={s} type="button" onClick={() => { setTab('preview'); setFilters({ ...filters, status: s, offset: 0 }); }} style={{ all: 'unset', cursor: 'pointer' }} title={STATUS_META[s].hint}>
            <StatCard label={STATUS_META[s].label} value={(summary[s] ?? 0).toLocaleString()} trend={s === 'duplicate' ? `${summary.duplicateExisting ?? 0} stored · ${summary.duplicateConflict ?? 0} conflict · ${summary.duplicateInSource ?? 0} in PDF` : undefined} />
          </button>
        ))}
        <StatCard label="Ready to import" value={(summary.readyToImport ?? 0).toLocaleString()} />
        <StatCard label="Imported" value={(summary.outcome_inserted ?? 0).toLocaleString()} trend={summary.outcome_failed ? `${summary.outcome_failed} failed` : undefined} />
      </div>

      <div className="admin-tabs">
        <button className="admin-tab" data-active={tab === 'preview'} onClick={() => setTab('preview')}>Preview rows</button>
        <button className="admin-tab" data-active={tab === 'review'} onClick={() => setTab('review')}>Review mappings</button>
        <button className="admin-tab" data-active={tab === 'report'} onClick={() => setTab('report')}>Import report</button>
      </div>

      {tab === 'preview' && (
        <div className="card-editorial" style={{ padding: '16px', display: 'flex', flexDirection: 'column', gap: '12px' }}>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', alignItems: 'flex-end' }}>
            <select className="input-editorial" aria-label="Status" value={filters.status ?? ''} onChange={e => setFilters({ ...filters, status: e.target.value as ImportRowStatus | '', offset: 0 })} style={{ maxWidth: '200px' }}>
              <option value="">All statuses</option>
              {STATUS_ORDER.map(s => <option key={s} value={s}>{STATUS_META[s].label} ({summary[s] ?? 0})</option>)}
            </select>
            <input className="input-editorial" aria-label="College code" placeholder="College code (E001)" value={filters.collegeCode ?? ''} onChange={e => setFilters({ ...filters, collegeCode: e.target.value.toUpperCase(), offset: 0 })} style={{ maxWidth: '150px' }} />
            <select className="input-editorial" aria-label="Category" value={filters.category ?? ''} onChange={e => setFilters({ ...filters, category: e.target.value, offset: 0 })} style={{ maxWidth: '130px' }}>
              <option value="">All categories</option>
              {categories.map(c => <option key={c} value={c}>{c}</option>)}
            </select>
            <input className="input-editorial" aria-label="PDF page" placeholder="Page" inputMode="numeric" value={filters.page ?? ''} onChange={e => setFilters({ ...filters, page: e.target.value ? Number(e.target.value.replace(/\D/g, '')) : '', offset: 0 })} style={{ maxWidth: '80px' }} />
            <select className="input-editorial" aria-label="Decision" value={filters.decision ?? ''} onChange={e => setFilters({ ...filters, decision: e.target.value as RowFilters['decision'], offset: 0 })} style={{ maxWidth: '140px' }}>
              <option value="">Any decision</option><option value="pending">Pending</option><option value="approved">Approved</option><option value="excluded">Excluded</option>
            </select>
            <input className="input-editorial" aria-label="Search" placeholder="Search course or college" value={filters.search ?? ''} onChange={e => setFilters({ ...filters, search: e.target.value, offset: 0 })} style={{ maxWidth: '220px' }} />
            {!locked && (filters.status === 'suspicious' || filters.status === 'duplicate') && (
              <>
                <button className="admin-table-action-btn" disabled={!!busy} onClick={() => window.confirm(`Approve every ${STATUS_META[filters.status as ImportRowStatus].label.toLowerCase()} row${filters.status === 'duplicate' ? ' that repeats inside the PDF' : ''}? Approve only after checking the values against the PDF.`) && adminToken && run('Approve', () => cutoffPdfImportApi.decide(adminToken, imp.importId, { decision: 'approved', status: filters.status as ImportRowStatus }), 'Rows approved.')}>Approve all shown status</button>
                <button className="admin-table-action-btn" disabled={!!busy} onClick={() => adminToken && run('Exclude', () => cutoffPdfImportApi.decide(adminToken, imp.importId, { decision: 'excluded', status: filters.status as ImportRowStatus }), 'Rows excluded.')}>Exclude all shown status</button>
              </>
            )}
          </div>
          <p style={{ margin: 0, fontSize: '12px', color: 'var(--text-muted)' }}>{total.toLocaleString()} row(s){filters.status ? ` — ${STATUS_META[filters.status as ImportRowStatus].hint}` : ''}</p>
          <div className="admin-table-wrap">
            <table className="admin-table" style={{ fontSize: '12px' }}>
              <thead>
                <tr>
                  <th>Page</th><th>College (printed → matched)</th><th>Course (printed → matched)</th><th>Category</th><th>Rank</th><th>Status</th><th>Why</th><th>Decision</th><th></th>
                </tr>
              </thead>
              <tbody>
                {rows.map(r => {
                  const canApprove = r.status === 'suspicious' || (r.status === 'duplicate' && r.duplicate?.kind === 'in_source');
                  return (
                    <tr key={r._id}>
                      <td>{r.page}{r.source.pageEnd !== r.page ? `–${r.source.pageEnd}` : ''}</td>
                      <td style={{ maxWidth: '240px' }}>
                        <strong>{r.source.collegeCode}</strong> <span title={r.source.collegeHeading ?? ''}>{(r.source.collegeHeading ?? '').slice(0, 48)}{(r.source.collegeHeading ?? '').length > 48 ? '…' : ''}</span>
                        <div style={{ color: r.mapping.collegeName ? 'var(--text-secondary)' : 'var(--text-muted)' }}>→ {r.mapping.collegeName ?? 'not matched'}{r.mapping.collegeMethod ? ` · ${r.mapping.collegeMethod.replace(/_/g, ' ')}` : ''}</div>
                      </td>
                      <td style={{ maxWidth: '260px' }}>
                        {r.source.courseName}
                        <div style={{ color: r.mapping.courseId ? 'var(--text-secondary)' : 'var(--text-muted)' }}>→ {r.mapping.courseId ? `${r.mapping.courseName} (${r.mapping.courseId})` : 'not matched'}{r.mapping.branchCode ? ` · KEA ${r.mapping.branchCode}` : ''}</div>
                      </td>
                      <td><strong>{r.source.category}</strong></td>
                      <td style={{ fontVariantNumeric: 'tabular-nums' }}>{r.source.rawValue}</td>
                      <td>
                        <span className={`admin-status-badge ${STATUS_META[r.status].tone}`}>{STATUS_META[r.status].label}</span>
                        {r.outcome !== 'not_imported' && <div style={{ marginTop: '2px' }}><span className={`admin-status-badge ${r.outcome === 'inserted' ? 'admin-status-success' : 'admin-status-danger'}`}>{r.outcome.replace('_', ' ')}</span></div>}
                      </td>
                      <td style={{ maxWidth: '280px', color: 'var(--text-secondary)' }}>{r.issues.length ? r.issues.map(i => i.message).join(' ') : '—'}{r.outcomeMessage ? ` ${r.outcomeMessage}` : ''}</td>
                      <td>{r.decision}</td>
                      <td style={{ whiteSpace: 'nowrap' }}>
                        {!locked && r.outcome === 'not_imported' && canApprove && r.decision !== 'approved' && (
                          <button className="admin-table-action-btn" disabled={!!busy} onClick={() => adminToken && run('Approve', () => cutoffPdfImportApi.decide(adminToken, imp.importId, { decision: 'approved', rowIds: [r._id] }))}>Approve</button>
                        )}
                        {!locked && r.outcome === 'not_imported' && r.decision !== 'excluded' && (
                          <button className="admin-table-action-btn" disabled={!!busy} onClick={() => adminToken && run('Exclude', () => cutoffPdfImportApi.decide(adminToken, imp.importId, { decision: 'excluded', rowIds: [r._id] }))}>Exclude</button>
                        )}
                        {!locked && r.outcome === 'not_imported' && r.decision !== 'pending' && (
                          <button className="admin-table-action-btn" disabled={!!busy} onClick={() => adminToken && run('Reset', () => cutoffPdfImportApi.decide(adminToken, imp.importId, { decision: 'pending', rowIds: [r._id] }))}>Reset</button>
                        )}
                      </td>
                    </tr>
                  );
                })}
                {rows.length === 0 && <tr><td colSpan={9} style={{ textAlign: 'center', color: 'var(--text-muted)' }}>No rows match these filters.</td></tr>}
              </tbody>
            </table>
          </div>
          <div style={{ display: 'flex', gap: '8px', alignItems: 'center', fontSize: '12px' }}>
            <button className="admin-table-action-btn" disabled={(filters.offset ?? 0) === 0} onClick={() => setFilters({ ...filters, offset: Math.max(0, (filters.offset ?? 0) - PAGE_SIZE) })}>‹ Previous</button>
            <span>{total ? `${(filters.offset ?? 0) + 1}–${Math.min(total, (filters.offset ?? 0) + PAGE_SIZE)} of ${total.toLocaleString()}` : '0'}</span>
            <button className="admin-table-action-btn" disabled={(filters.offset ?? 0) + PAGE_SIZE >= total} onClick={() => setFilters({ ...filters, offset: (filters.offset ?? 0) + PAGE_SIZE })}>Next ›</button>
          </div>
        </div>
      )}

      {tab === 'review' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
          {!groups ? <div className="admin-loading">Loading review groups…</div> : (
            <>
              <div className="card-editorial" style={{ padding: '16px' }}>
                <h2 className="admin-chart-title" style={{ marginTop: 0 }}>Unmatched colleges ({groups.colleges.length} codes)</h2>
                <p style={{ fontSize: '12px', color: 'var(--text-muted)', marginTop: 0 }}>
                  Colleges are matched by official code (primary, alternate, or a code earlier verified imports used) and the printed name must agree.
                  Confirming a mapping is saved as a verified alias and reused by later imports. Colleges are never created here.
                </p>
                {groups.colleges.length === 0 ? <p style={{ fontSize: '13px' }}>Every college code is matched.</p> : (
                  <div className="admin-table-wrap">
                    <table className="admin-table" style={{ fontSize: '12px' }}>
                      <thead><tr><th>Code</th><th>Printed in PDF</th><th>Rows</th><th>Pages</th><th>Reason</th><th>Map to</th></tr></thead>
                      <tbody>
                        {groups.colleges.map(c => (
                          <tr key={c.collegeCode}>
                            <td><strong>{c.collegeCode}</strong></td>
                            <td style={{ maxWidth: '280px' }}>{c.heading}</td>
                            <td>{c.rows}</td>
                            <td>{c.pages.join(', ')}</td>
                            <td style={{ maxWidth: '260px', color: 'var(--text-secondary)' }}>{c.issue?.message}</td>
                            <td>
                              {!locked && c.candidates.map(cand => (
                                <button key={cand.id} className="admin-table-action-btn" style={{ display: 'block', marginBottom: '4px', textAlign: 'left' }} disabled={!!busy}
                                  onClick={() => window.confirm(`Confirm that ${c.collegeCode} “${c.heading.slice(0, 80)}” is ${cand.name}?`) && adminToken && run('Map college', () => cutoffPdfImportApi.resolveCollege(adminToken, imp.importId, c.collegeCode, cand.id), `${c.collegeCode} mapped to ${cand.name}.`)}>
                                  Confirm: {cand.name}
                                </button>
                              ))}
                              {!locked && adminToken && (
                                <CollegePicker token={adminToken} code={c.collegeCode} onPick={(id, name) => window.confirm(`Map ${c.collegeCode} “${c.heading.slice(0, 80)}” to ${name}?`) && run('Map college', () => cutoffPdfImportApi.resolveCollege(adminToken, imp.importId, c.collegeCode, id), `${c.collegeCode} mapped to ${name}.`)} />
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>

              <div className="card-editorial" style={{ padding: '16px' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '12px', flexWrap: 'wrap' }}>
                  <h2 className="admin-chart-title" style={{ margin: 0 }}>Unmatched branches ({groups.branches.length} college × course groups)</h2>
                  {!locked && groups.branches.some(b => b.branchCode && b.issue?.code === 'branch_not_found') && (
                    <button className="admin-table-action-btn" disabled={!!busy}
                      onClick={() => window.confirm('Key every unmatched branch that has a verified KEA course code — and no existing course for that code at its college — by its official KEA course ID (e.g. E075-EC)? Branches without a verified code are left for manual mapping.') && adminToken && run('Map branches', async () => {
                        const res = await cutoffPdfImportApi.resolveOfficialBranches(adminToken, imp.importId);
                        setMessage({ tone: 'success', text: `${res.applied} branch group(s) keyed by official KEA course ID; ${res.skipped.length} skipped.` });
                      })}>
                      Key all verified-code branches by official KEA ID ({groups.branches.filter(b => b.branchCode && b.issue?.code === 'branch_not_found').length})
                    </button>
                  )}
                </div>
                <p style={{ fontSize: '12px', color: 'var(--text-muted)' }}>
                  The 2026 KEA PDF prints course names only. A name maps to an official KEA course code only through the verified alias table, then to the college&apos;s
                  own course for that code. Pick the existing course, or — when the college has no course record for a verified KEA code — key it by the official KEA course ID.
                </p>
                {groups.branches.length === 0 ? <p style={{ fontSize: '13px' }}>Every branch is matched.</p> : (
                  <div className="admin-table-wrap">
                    <table className="admin-table" style={{ fontSize: '12px' }}>
                      <thead><tr><th>College</th><th>Course printed in PDF</th><th>KEA code</th><th>Rows</th><th>Reason</th><th>Map to</th></tr></thead>
                      <tbody>
                        {groups.branches.map(b => {
                          const key = `${b.collegeCode}|${b.courseName}`;
                          return (
                            <tr key={key}>
                              <td style={{ maxWidth: '200px' }}><strong>{b.collegeCode}</strong> {b.collegeName}</td>
                              <td style={{ maxWidth: '240px' }}>{b.courseName}</td>
                              <td>{b.branchCode ?? '—'}</td>
                              <td>{b.rows}</td>
                              <td style={{ maxWidth: '260px', color: 'var(--text-secondary)' }}>{b.issue?.message}</td>
                              <td style={{ minWidth: '240px' }}>
                                {!locked && (
                                  <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                                    <div style={{ display: 'flex', gap: '4px' }}>
                                      <select className="input-editorial" style={{ fontSize: '12px' }} aria-label={`Course for ${b.courseName}`} value={branchChoice[key] ?? ''} onChange={e => setBranchChoice({ ...branchChoice, [key]: e.target.value })}>
                                        <option value="">Choose existing course…</option>
                                        {b.collegeCourses.map(c => <option key={c.courseId} value={c.courseId}>{c.name}{c.degreeType ? ` (${c.degreeType})` : ''} · {c.courseId}</option>)}
                                      </select>
                                      <button className="admin-table-action-btn" disabled={!!busy || !branchChoice[key]}
                                        onClick={() => adminToken && run('Map branch', () => cutoffPdfImportApi.resolveBranch(adminToken, imp.importId, { collegeCode: b.collegeCode, courseName: b.courseName, courseId: branchChoice[key] }), 'Branch mapped.')}>Map</button>
                                    </div>
                                    {b.officialCourseId && b.issue?.code === 'branch_not_found' && (
                                      <button className="admin-table-action-btn" disabled={!!busy} style={{ textAlign: 'left' }}
                                        onClick={() => adminToken && run('Map branch', () => cutoffPdfImportApi.resolveBranch(adminToken, imp.importId, { collegeCode: b.collegeCode, courseName: b.courseName, useOfficialCode: true }), `Keyed by ${b.officialCourseId}.`)}>
                                        Use official KEA ID {b.officialCourseId}
                                      </button>
                                    )}
                                  </div>
                                )}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>

              <div className="card-editorial" style={{ padding: '16px' }}>
                <h2 className="admin-chart-title" style={{ marginTop: 0 }}>Unmatched categories</h2>
                {groups.categories.length === 0
                  ? <p style={{ fontSize: '13px', margin: 0 }}>Every printed category column is a valid {imp.effective?.examCode} counselling category for {imp.effective?.year}.</p>
                  : groups.categories.map(c => <p key={c.category} style={{ fontSize: '13px' }}><strong>{c.category}</strong> — {c.rows} rows. {c.issue?.message}</p>)}
              </div>

              <div className="card-editorial" style={{ padding: '16px' }}>
                <h2 className="admin-chart-title" style={{ marginTop: 0 }}>Open issues by type</h2>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px' }}>
                  {groups.issues.map(i => (
                    <button key={i.code} className="admin-table-action-btn" onClick={() => { setFilters({ status: '', issue: i.code, offset: 0, limit: PAGE_SIZE }); setTab('preview'); }}>
                      {i.code.replace(/_/g, ' ')} · {i.rows}
                    </button>
                  ))}
                </div>
              </div>
            </>
          )}
        </div>
      )}

      {tab === 'report' && (
        <div className="card-editorial" style={{ padding: '16px', display: 'flex', flexDirection: 'column', gap: '12px' }}>
          <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
            <button className="btn-editorial-secondary" onClick={() => adminToken && downloadAuthenticated(adminToken, importFileUrls.json(imp.importId), `${imp.importId}-report.json`).catch(err => setMessage({ tone: 'error', text: err.message }))}>Download report (JSON)</button>
            <button className="btn-editorial-secondary" onClick={() => adminToken && downloadAuthenticated(adminToken, importFileUrls.csv(imp.importId), `${imp.importId}-rows.csv`).catch(err => setMessage({ tone: 'error', text: err.message }))}>Download all rows (CSV)</button>
            <Link className="btn-editorial-secondary" href={`/admin/cutoffs/records?importId=${imp.importId}${imp.effective ? `&examCode=${imp.effective.examCode}&year=${imp.effective.year}&round=${imp.effective.round}` : ''}`}>View imported records</Link>
          </div>
          {!report ? <div className="admin-loading">Building report…</div> : (
            <>
              <div className="admin-kpi-grid">
                <StatCard label="Extracted" value={report.counts.extracted.toLocaleString()} trend="published rank cells" />
                <StatCard label="Matched" value={report.counts.matched.toLocaleString()} />
                <StatCard label="Imported" value={report.counts.imported.toLocaleString()} />
                <StatCard label="Needs review" value={report.counts.needsReview.toLocaleString()} />
                <StatCard label="Duplicates" value={report.counts.duplicates.toLocaleString()} trend={`${report.counts.duplicatesAlreadyStored} stored · ${report.counts.duplicatesConflicting} conflict · ${report.counts.duplicatesInSource} in PDF`} />
                <StatCard label="Invalid" value={report.counts.invalid.toLocaleString()} />
                <StatCard label="Skipped" value={report.counts.skipped.toLocaleString()} trend={`${report.counts.skippedNoAllotment.toLocaleString()} “--” · ${report.counts.excludedByAdmin} excluded`} />
                <StatCard label="Failed" value={report.counts.failed.toLocaleString()} />
              </div>
              <table className="admin-table" style={{ fontSize: '12px' }}>
                <tbody>
                  <tr><th>Source file</th><td>{report.source.fileName} ({(report.source.sizeBytes / 1024).toFixed(0)} KB, {report.source.pageCount} pages)</td></tr>
                  <tr><th>Stored at</th><td>{report.source.storedAt}</td></tr>
                  <tr><th>SHA-256</th><td style={{ wordBreak: 'break-all' }}>{report.source.sha256}</td></tr>
                  <tr><th>Title</th><td>{report.source.title}</td></tr>
                  <tr><th>Exam · year · round · quota</th><td>{report.effective ? `${report.effective.examCode} · ${report.effective.year} · Round ${report.effective.round} · ${report.effective.quota ?? '—'}` : '—'}</td></tr>
                  <tr><th>Extraction</th><td>{report.source.extractionMethod}{report.source.ocrUsed ? ' (OCR used)' : ' (no OCR)'}; {report.extraction?.tables} tables, {report.extraction?.courseRows} course rows</td></tr>
                  <tr><th>Confirmations</th><td>{report.confirmations?.length ? report.confirmations.map(c => `${new Date(c.at).toLocaleString()}: ${c.imported} imported, ${c.skippedDuplicates} duplicates skipped, ${c.failed} failed (${c.cutoffImportLogId})`).join('; ') : 'Not imported yet'}</td></tr>
                </tbody>
              </table>
              <p style={{ fontSize: '12px', color: 'var(--text-muted)', margin: 0 }}>
                Left for review: {report.review.unmatchedColleges.length} college code(s), {report.review.unmatchedBranches.length} branch group(s), {report.review.unmatchedCategories.length} category column(s).
                Download the CSV for the full row-by-row audit.
              </p>
            </>
          )}
        </div>
      )}
    </div>
  );
}
