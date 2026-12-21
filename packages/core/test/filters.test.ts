import { test } from 'node:test';
import assert from 'node:assert/strict';
import { hasFilters, isIsoDate, normalizeFilters, textSearchFilter } from '../src/filters.ts';

test('isIsoDate rejects impossible dates', () => {
  assert.equal(isIsoDate('2026-02-28'), true);
  assert.equal(isIsoDate('2026-02-30'), false);
  assert.equal(isIsoDate('26-02-28'), false);
  assert.equal(isIsoDate(undefined), false);
});

test('normalizeFilters drops unknown values and swaps reversed dates', () => {
  const f = normalizeFilters({ q: '  coffee ', kind: 'bogus', category: 'Food', walletId: 'zzz', from: '2026-12-31', to: '2026-12-01' }, ['a', 'b']);
  assert.deepEqual(f, { q: 'coffee', kind: null, category: 'Food', walletId: null, from: '2026-12-01', to: '2026-12-31' });
  assert.equal(hasFilters(f), true);
  assert.equal(hasFilters(normalizeFilters({})), false);
});

test('textSearchFilter quotes text and escapes wildcards', () => {
  assert.equal(textSearchFilter('   '), null);
  assert.equal(textSearchFilter('lunch'), 'title.ilike."%lunch%",note.ilike."%lunch%"');
  // comma, parenthesis and quote stay inside the quoted value
  assert.match(textSearchFilter('a,b)"')!, /^title\.ilike\."%a,b\)\\"%",/);
  // a literal % becomes \% for LIKE, then \\% inside the quoted value
  assert.match(textSearchFilter('100%')!, /"%100\\\\%%"/);
});
