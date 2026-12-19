'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useAdminAuth } from '../../../../contexts/AdminAuthContext';
import { ApiError } from '../../../../lib/api-client';
import { cutoffPdfImportApi, formatImportStatus, IMPORT_STATUS_TONE, type CutoffPdfImport } from '../../../../lib/cutoff-pdf-import-api';
import { FileDropInput } from '../../../../components/admin/FileDropInput';

export default function CutoffPdfImportPage() {
  const { adminToken } = useAdminAuth();
  const router = useRouter();
  const [file, setFile] = useState<File | null>(null);
  const [expected, setExpected] = useState<{ examCode: string; year: string; round: string; quota: string }>({ examCode: '', year: '', round: '', quota: '' });
  const [isUploading, setIsUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [imports, setImports] = useState<CutoffPdfImport[]>([]);
  const [isLoading, setIsLoading] = useState(true);

  const load = () => {
    if (!adminToken) return;
    setIsLoading(true);
    cutoffPdfImportApi.list(adminToken)
      .then(res => setImports(res.imports))
      .catch(() => setImports([]))
      .finally(() => setIsLoading(false));
  };
  useEffect(load, [adminToken]);

  const handleFile = (f: File) => {
    setError(null);
    if (!f.name.toLowerCase().endsWith('.pdf')) { setFile(null); setError('Upload the official cutoff list as a .pdf file.'); return; }
    if (f.size > 25 * 1024 * 1024) { setFile(null); setError('The PDF exceeds the 25 MB limit.'); return; }
    setFile(f);
  };

  const handleUpload = async () => {
    if (!adminToken || !file) return;
    setIsUploading(true);
    setError(null);
    try {
      const result = await cutoffPdfImportApi.upload(adminToken, file, {
        examCode: expected.examCode || undefined,
        year: expected.year ? Number(expected.year) : undefined,
        round: expected.round ? Number(expected.round) : undefined,
        quota: expected.quota || undefined,
      });
      router.push(`/admin/cutoffs/pdf-import/${result.importId}`);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Upload failed.');
      setIsUploading(false);
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
      <div className="admin-page-header">
        <div>
          <p style={{ margin: 0, fontSize: '12px' }}><Link href="/admin/cutoffs">← Cutoff Management</Link></p>
          <h1 className="font-serif admin-page-title">Import official cutoff PDF</h1>
          <p className="admin-page-subtitle">
            Upload a round-wise cutoff PDF published by KEA (KCET / UGNEET) or COMEDK. Exam, year, round and quota are read from the PDF itself;
            every row is matched by official college code and verified branch mapping, previewed, and imported only after you confirm.
            The original file is kept for audit.
          </p>
        </div>
      </div>

      <div className="card-editorial" style={{ padding: '20px', display: 'flex', flexDirection: 'column', gap: '14px' }}>
        <FileDropInput
          accept="application/pdf,.pdf"
          label="Choose or drop the official cutoff PDF"
          hint="Text-based PDFs are read directly; scanned pages are OCR'd only when the server has an OCR engine. Max 25 MB."
          selectedFileName={file?.name ?? null}
          onFileSelected={handleFile}
        />
        <details>
          <summary style={{ cursor: 'pointer', fontSize: '13px' }}>Optional: what you expect this PDF to be</summary>
          <p style={{ fontSize: '12px', color: 'var(--text-muted)' }}>
            These values are only used if the PDF does not print them. If the PDF states a different value, the import is blocked until you check it.
          </p>
          <div className="admin-form-grid">
            <div className="admin-form-group">
              <label className="admin-form-label" htmlFor="pdf-exam">Exam</label>
              <select id="pdf-exam" className="input-editorial" value={expected.examCode} onChange={e => setExpected({ ...expected, examCode: e.target.value })}>
                <option value="">Read from PDF</option>
                <option value="KCET">KCET</option>
                <option value="COMEDK">COMEDK</option>
                <option value="NEET">NEET</option>
              </select>
            </div>
            <div className="admin-form-group">
              <label className="admin-form-label" htmlFor="pdf-year">Year</label>
              <input id="pdf-year" className="input-editorial" inputMode="numeric" placeholder="Read from PDF" value={expected.year} onChange={e => setExpected({ ...expected, year: e.target.value.replace(/\D/g, '').slice(0, 4) })} />
            </div>
            <div className="admin-form-group">
              <label className="admin-form-label" htmlFor="pdf-round">Round</label>
              <input id="pdf-round" className="input-editorial" inputMode="numeric" placeholder="Read from PDF" value={expected.round} onChange={e => setExpected({ ...expected, round: e.target.value.replace(/\D/g, '').slice(0, 1) })} />
            </div>
            <div className="admin-form-group">
              <label className="admin-form-label" htmlFor="pdf-quota">Quota / seat type</label>
              <input id="pdf-quota" className="input-editorial" placeholder="Read from PDF" value={expected.quota} onChange={e => setExpected({ ...expected, quota: e.target.value })} />
            </div>
          </div>
        </details>
        {error && <div className="admin-inline-message" data-tone="error">{error}</div>}
        {isUploading && <div className="admin-inline-message" data-tone="info">Extracting tables and matching colleges… large PDFs take a few seconds.</div>}
        <button className="btn-editorial-primary" style={{ alignSelf: 'flex-start' }} disabled={!file || isUploading} onClick={handleUpload}>
          {isUploading ? 'Reading PDF…' : 'Upload and preview'}
        </button>
      </div>

      <div className="card-editorial" style={{ padding: '20px' }}>
        <h2 className="admin-chart-title" style={{ marginTop: 0 }}>PDF imports</h2>
        {isLoading ? <div className="admin-loading">Loading imports…</div> : imports.length === 0 ? (
          <p style={{ color: 'var(--text-muted)', fontSize: '13px' }}>No PDF has been uploaded yet.</p>
        ) : (
          <div className="admin-table-wrap">
            <table className="admin-table">
              <thead>
                <tr>
                  <th>Uploaded</th><th>File</th><th>Exam · Year · Round</th><th>Quota</th><th>Status</th>
                  <th>Valid</th><th>Needs review</th><th>Duplicates</th><th>Imported</th><th></th>
                </tr>
              </thead>
              <tbody>
                {imports.map(imp => {
                  const s = imp.summary ?? {};
                  const review = (s.unmatched_college ?? 0) + (s.unmatched_branch ?? 0) + (s.unmatched_category ?? 0) + (s.suspicious ?? 0);
                  return (
                    <tr key={imp.importId}>
                      <td style={{ whiteSpace: 'nowrap' }}>{new Date(imp.createdAt).toLocaleString()}</td>
                      <td style={{ maxWidth: '220px', overflow: 'hidden', textOverflow: 'ellipsis' }} title={imp.file.originalName}>{imp.file.originalName}</td>
                      <td>{imp.effective ? `${imp.effective.examCode} · ${imp.effective.year} · Round ${imp.effective.round}` : '—'}</td>
                      <td>{imp.effective?.quota ?? '—'}</td>
                      <td><span className={`admin-status-badge ${IMPORT_STATUS_TONE[imp.status]}`}>{formatImportStatus(imp.status)}</span></td>
                      <td>{s.valid ?? 0}</td>
                      <td>{review}</td>
                      <td>{s.duplicate ?? 0}</td>
                      <td>{s.outcome_inserted ?? 0}</td>
                      <td><Link className="admin-table-action-btn" href={`/admin/cutoffs/pdf-import/${imp.importId}`}>Open</Link></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
