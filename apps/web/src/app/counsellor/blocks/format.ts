import type { FitLabel } from './types';

export function formatRank(n: number | null | undefined): string {
  return n === null || n === undefined ? '—' : n.toLocaleString('en-IN');
}

/** ₹2.2 L for lakhs, ₹85,000 below that. */
export function formatInr(n: number | null | undefined): string {
  if (n === null || n === undefined || !Number.isFinite(n)) return '—';
  if (Math.abs(n) >= 100000) {
    const lakh = n / 100000;
    return `₹${lakh.toFixed(Number.isInteger(lakh) ? 0 : 2)} L`;
  }
  return `₹${Math.round(n).toLocaleString('en-IN')}`;
}

export function formatDate(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '—' : d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
}

export const FIT_TEXT: Record<FitLabel, string> = {
  target: 'Target',
  safer: 'Safer',
  reach: 'Reach',
  outside: 'Outside range',
  'no-data': 'No data',
};

export const FIT_HELP: Record<FitLabel, string> = {
  target: 'Your rank is within 15% of the historical closing rank',
  safer: 'Your rank is comfortably inside the historical closing rank',
  reach: 'Your rank is up to 15% beyond the historical closing rank',
  outside: 'Your rank is more than 15% beyond the historical closing rank',
  'no-data': 'No verified closing rank for this combination',
};
