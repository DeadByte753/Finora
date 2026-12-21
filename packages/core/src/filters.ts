import { EXPENSE_CATEGORIES, INCOME_CATEGORIES, type TxKind } from './types.ts';

/** Transaction filters shared by the web query string and the mobile Activity tab. */
export interface TransactionFilters {
  q: string;
  kind: TxKind | null;
  category: string | null;
  walletId: string | null;
  /** Inclusive YYYY-MM-DD bounds. */
  from: string | null;
  to: string | null;
}

export const NO_FILTERS: TransactionFilters = { q: '', kind: null, category: null, walletId: null, from: null, to: null };

const ALL_CATEGORIES: readonly string[] = [...EXPENSE_CATEGORIES, ...INCOME_CATEGORIES];

/** True for a real calendar date written as YYYY-MM-DD. */
export function isIsoDate(s: string | null | undefined): s is string {
  if (!s || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const [y, m, d] = s.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

/** Cleans untrusted input (URL params, text boxes): drops unknown values and swaps reversed dates. */
export function normalizeFilters(raw: Partial<Record<keyof TransactionFilters, string | null | undefined>>, walletIds?: readonly string[]): TransactionFilters {
  const kind = raw.kind === 'income' || raw.kind === 'expense' ? raw.kind : null;
  const category = raw.category && ALL_CATEGORIES.includes(raw.category) ? raw.category : null;
  const walletId = raw.walletId && (!walletIds || walletIds.includes(raw.walletId)) ? raw.walletId : null;
  let from = isIsoDate(raw.from) ? raw.from : null;
  let to = isIsoDate(raw.to) ? raw.to : null;
  if (from && to && from > to) [from, to] = [to, from];
  return { q: (raw.q ?? '').trim().slice(0, 80), kind, category, walletId, from, to };
}

export function hasFilters(f: TransactionFilters): boolean {
  return Boolean(f.q || f.kind || f.category || f.walletId || f.from || f.to);
}

/**
 * PostgREST `or(...)` expression matching the text against title or note, or null for an empty search.
 * The text is quoted so commas and parentheses can't break the filter, and LIKE wildcards are escaped.
 */
export function textSearchFilter(q: string): string | null {
  const text = q.trim();
  if (!text) return null;
  const like = `%${text.replace(/[\\%_]/g, '\\$&')}%`;
  const quoted = `"${like.replace(/[\\"]/g, '\\$&')}"`;
  return `title.ilike.${quoted},note.ilike.${quoted}`;
}
