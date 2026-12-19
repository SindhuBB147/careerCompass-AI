import { apiClient, ApiError } from './api-client';

export type ImportRowStatus = 'valid' | 'unmatched_college' | 'unmatched_branch' | 'unmatched_category' | 'duplicate' | 'suspicious';
export type ImportRowDecision = 'pending' | 'approved' | 'excluded';

export interface DetectedField<T> { value: T | null; evidence: { page: number; text: string } | null }

export interface CutoffPdfImport {
  _id: string;
  importId: string;
  status: 'extracting' | 'preview' | 'importing' | 'imported' | 'partially_imported' | 'failed' | 'discarded';
  file: { originalName: string; storedPath: string; sha256: string; sizeBytes: number; pageCount?: number };
  detected?: {
    examCode: DetectedField<string>; year: DetectedField<number>; round: DetectedField<number>; quota: DetectedField<string>;
    counsellingAuthority: DetectedField<string>; stream: DetectedField<string>; roundLabel: string | null; allotmentType: string | null;
    seatTypeText: string | null; academicYear: string | null; title: string | null; generatedOn: string | null;
  } | null;
  effective: { examCode: string; year: number; round: number; quota: string | null; counsellingAuthority: string | null; stream: string | null; roundLabel: string | null } | null;
  blockers: string[];
  warnings: string[];
  extraction?: {
    method: string; ocrEngine?: string; scannedPages: number[]; pageCount: number; tables: number; courseRows: number; cells: number;
    rankCells: number; emptyCells: number; tablesSpanningPages: Array<{ collegeCode: string | null; fromPage: number; toPage: number }>;
    headerLayouts: string[][]; parserWarnings: string[]; durationMs: number;
  } | null;
  summary: Record<string, number>;
  error: string | null;
  previousImportOfSameFile: { importId: string; status: string; createdAt: string } | null;
  uploadedBy: string;
  confirmations: Array<{ by: string; at: string; imported: number; skippedDuplicates: number; failed: number; cutoffImportLogId: string }>;
  createdAt: string;
  importedAt: string | null;
}

export interface CutoffPdfImportRow {
  _id: string;
  rowKey: string;
  page: number;
  source: {
    collegeCode: string | null; collegeHeading: string | null; courseName: string; courseNameLines: string[]; category: string;
    rawValue: string; wrapped: boolean; seatType: string | null; tableContinued: boolean; pageEnd: number;
  };
  rank: number | null;
  rankText: string | null;
  mapping: {
    collegeId?: string | null; collegeName?: string | null; collegeMethod?: string | null; collegeNameScore?: number | null;
    courseId?: string | null; courseName?: string | null; branchCode?: string | null; branchMethod?: string | null;
    categoryValid?: boolean; candidates?: Array<{ id: string; name: string; reason: string }>;
  };
  status: ImportRowStatus;
  issues: Array<{ code: string; message: string }>;
  duplicate: { kind: 'existing_identical' | 'existing_conflict' | 'in_source'; cutoffId?: string; existingRank?: number; otherRowKeys?: string[] } | null;
  decision: ImportRowDecision;
  outcome: 'not_imported' | 'inserted' | 'skipped_duplicate' | 'failed';
  cutoffId: string | null;
  outcomeMessage: string | null;
}

export interface ReviewGroups {
  colleges: Array<{ collegeCode: string; heading: string; rows: number; pages: number[]; issue?: { code: string; message: string }; candidates: Array<{ id: string; name: string; reason: string }> }>;
  branches: Array<{
    collegeCode: string; courseName: string; courseNameKey: string; collegeId: string; collegeName: string; branchCode: string | null; officialCourseId: string | null;
    collegeCourses: Array<{ courseId: string; name: string; degreeType?: string }>;
    rows: number; pages: number[]; issue?: { code: string; message: string }; candidates: Array<{ id: string; name: string; reason: string }>;
  }>;
  categories: Array<{ category: string; rows: number; issue?: { code: string; message: string } }>;
  issues: Array<{ code: string; rows: number }>;
}

export interface ImportReport {
  importId: string;
  generatedAt: string;
  status: string;
  source: Record<string, any>;
  detected: Record<string, any>;
  effective: CutoffPdfImport['effective'];
  blockers: string[];
  warnings: string[];
  extraction: Record<string, any> | null;
  counts: {
    extracted: number; matched: number; imported: number; needsReview: number; duplicates: number; duplicatesAlreadyStored: number;
    duplicatesConflicting: number; duplicatesInSource: number; invalid: number; skipped: number; skippedNoAllotment: number; excludedByAdmin: number; failed: number;
  };
  review: {
    unmatchedColleges: Array<{ collegeCode: string; heading: string; rows: number; pages: number[]; reason?: string }>;
    unmatchedBranches: Array<{ collegeCode: string; college: string; courseName: string; keaCode: string | null; rows: number; pages: number[]; reason?: string }>;
    unmatchedCategories: Array<{ category: string; rows: number }>;
    issueCounts: Array<{ code: string; rows: number }>;
  };
  confirmations: CutoffPdfImport['confirmations'];
}

export interface RowFilters {
  status?: ImportRowStatus | '';
  collegeCode?: string;
  category?: string;
  page?: number | '';
  decision?: ImportRowDecision | '';
  outcome?: string;
  issue?: string;
  search?: string;
  offset?: number;
  limit?: number;
}

function qs(params: Record<string, unknown>): string {
  const entries = Object.entries(params).filter(([, v]) => v !== undefined && v !== null && v !== '');
  return entries.length ? `?${new URLSearchParams(entries.map(([k, v]) => [k, String(v)])).toString()}` : '';
}

const base = '/admin/cutoffs/pdf-imports';

export const cutoffPdfImportApi = {
  upload: (token: string, file: File, expected: { examCode?: string; year?: number; round?: number; quota?: string } = {}) => {
    const form = new FormData();
    form.append('file', file);
    Object.entries(expected).forEach(([k, v]) => { if (v !== undefined && v !== '' && v !== null) form.append(k, String(v)); });
    return apiClient.postForm<CutoffPdfImport>(base, form, token);
  },
  list: (token: string) => apiClient.get<{ imports: CutoffPdfImport[] }>(base, token),
  get: (token: string, importId: string) => apiClient.get<CutoffPdfImport>(`${base}/${importId}`, token),
  rows: (token: string, importId: string, filters: RowFilters) =>
    apiClient.get<{ rows: CutoffPdfImportRow[]; total: number; offset: number; limit: number }>(`${base}/${importId}/rows${qs(filters as Record<string, unknown>)}`, token),
  groups: (token: string, importId: string) => apiClient.get<ReviewGroups>(`${base}/${importId}/review-groups`, token),
  revalidate: (token: string, importId: string) => apiClient.post<{ summary: Record<string, number> }>(`${base}/${importId}/revalidate`, {}, token),
  resolveCollege: (token: string, importId: string, collegeCode: string, collegeId: string, note?: string) =>
    apiClient.post<{ summary: Record<string, number> }>(`${base}/${importId}/resolve-college`, { collegeCode, collegeId, note }, token),
  resolveBranch: (token: string, importId: string, body: { collegeCode: string; courseName: string; courseId?: string; useOfficialCode?: boolean; note?: string }) =>
    apiClient.post<{ summary: Record<string, number> }>(`${base}/${importId}/resolve-branch`, body, token),
  resolveOfficialBranches: (token: string, importId: string) =>
    apiClient.post<{ applied: number; skipped: Array<{ collegeCode: string; courseName: string; reason: string }>; summary: Record<string, number> }>(`${base}/${importId}/resolve-branches/official-codes`, {}, token),
  decide: (token: string, importId: string, body: { decision: ImportRowDecision; rowIds?: string[]; status?: ImportRowStatus; issue?: string; note?: string }) =>
    apiClient.post<{ modified: number; summary: Record<string, number> }>(`${base}/${importId}/decisions`, body, token),
  confirm: (token: string, importId: string) =>
    apiClient.post<{ importId: string; cutoffImportLogId: string; inserted: number; failed: number; conflictsQueued: number; skippedDuplicates: number; report: ImportReport }>(`${base}/${importId}/confirm`, {}, token),
  discard: (token: string, importId: string) => apiClient.post<{ importId: string; status: string }>(`${base}/${importId}/discard`, {}, token),
  report: (token: string, importId: string) => apiClient.get<ImportReport>(`${base}/${importId}/report`, token),
};

/** Fetches an authenticated file (report CSV/JSON or the original PDF) and saves or opens it. */
export async function downloadAuthenticated(token: string, path: string, fallbackName: string, open = false): Promise<void> {
  const res = await fetch(`/api/v1${path}`, { headers: { Authorization: `Bearer ${token}` } });
  if (!res.ok) {
    let message = `Download failed (${res.status})`;
    try { message = (await res.json())?.error?.message ?? message; } catch { /* not JSON */ }
    throw new ApiError(message, undefined, res.status);
  }
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const disposition = res.headers.get('Content-Disposition') ?? '';
  const name = disposition.match(/filename="([^"]+)"/)?.[1] ?? fallbackName;
  if (open) {
    window.open(url, '_blank', 'noopener');
  } else {
    const a = document.createElement('a');
    a.href = url;
    a.download = name;
    document.body.appendChild(a);
    a.click();
    a.remove();
  }
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

export const importFileUrls = {
  csv: (importId: string) => `${base}/${importId}/report?format=csv`,
  json: (importId: string) => `${base}/${importId}/report?format=json`,
  pdf: (importId: string) => `${base}/${importId}/file`,
};

// ── Round-wise records ─────────────────────────────────────────────────────
export interface CutoffRecord {
  _id: string;
  collegeId: string;
  collegeName: string | null;
  courseId: string;
  courseName?: string;
  branch?: string;
  examCode: string;
  year: number;
  round: number;
  category: string;
  quota?: string | null;
  counsellingAuthority?: string | null;
  closingRank: number;
  status: string;
  source: string;
  metadata?: Record<string, any>;
  createdAt?: string;
}

export interface RecordFilters {
  examCode?: string; year?: number | ''; round?: number | ''; collegeId?: string; courseId?: string; category?: string; quota?: string;
  status?: string; importId?: string; search?: string; page?: number; limit?: number;
}

export interface RecordFacets {
  exams: string[]; years: number[]; rounds: number[]; quotas: Array<string | null>; categories: string[];
  colleges: Array<{ id: string; name: string; code: string | null }>; courses: Array<{ id: string; name: string }>;
}

export const cutoffRecordsApi = {
  list: (token: string, filters: RecordFilters) =>
    apiClient.get<{ results: CutoffRecord[]; total: number; page: number; limit: number; totalPages: number }>(`/admin/cutoffs/records${qs(filters as Record<string, unknown>)}`, token),
  facets: (token: string, filters: Pick<RecordFilters, 'examCode' | 'year' | 'round' | 'collegeId'>) =>
    apiClient.get<RecordFacets>(`/admin/cutoffs/records/facets${qs(filters as Record<string, unknown>)}`, token),
};

export const STATUS_META: Record<ImportRowStatus, { label: string; tone: string; hint: string }> = {
  valid: { label: 'Valid', tone: 'admin-status-success', hint: 'Mapped by official code; imported on confirm.' },
  unmatched_college: { label: 'Unmatched college', tone: 'admin-status-danger', hint: 'College code not found, or its name disagrees with CareerCompass.' },
  unmatched_branch: { label: 'Unmatched branch', tone: 'admin-status-danger', hint: 'Course is not a verified course of the matched college.' },
  unmatched_category: { label: 'Unmatched category', tone: 'admin-status-danger', hint: 'Column is not a category this exam publishes.' },
  duplicate: { label: 'Duplicate', tone: 'admin-status-warning', hint: 'Same exam, year, round, college, branch, category and quota already exists or repeats in the PDF.' },
  suspicious: { label: 'Suspicious / unreadable', tone: 'admin-status-warning', hint: 'Value or row layout needs a check against the PDF.' },
};

export const IMPORT_STATUS_TONE: Record<CutoffPdfImport['status'], string> = {
  extracting: 'admin-status-info',
  preview: 'admin-status-warning',
  importing: 'admin-status-info',
  imported: 'admin-status-success',
  partially_imported: 'admin-status-warning',
  failed: 'admin-status-danger',
  discarded: 'admin-status-neutral',
};

export function formatImportStatus(status: CutoffPdfImport['status']): string {
  return status === 'partially_imported' ? 'Partially imported' : status.charAt(0).toUpperCase() + status.slice(1);
}
