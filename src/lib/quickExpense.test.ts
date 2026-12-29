// Run with: npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { lastSplit, QUICK_TITLES } from './quickExpense.js';
import type { Expense } from './costs.js';

const ex = (id: number, x: Partial<Expense>): Expense => ({
    id, kind: 'expense', title: 't', amount_cents: 1000, date: '2026-12-29', paid_by: 1, split_mode: 'equal',
    shares: [{ person_id: 1, value: 1 }, { person_id: 2, value: 1 }], ...x,
});
const members = [1, 2, 3];

test('without earlier expenses nothing is suggested', () => {
    assert.equal(lastSplit([], members), null);
    assert.equal(lastSplit([ex(1, { kind: 'transfer' })], members), null);
});

test('payer and participants come from the newest expense, transfers are skipped', () => {
    const s = lastSplit([ex(5, { paid_by: 2, shares: [{ person_id: 2, value: 1 }, { person_id: 3, value: 1 }] }), ex(3, {}), ex(9, { kind: 'transfer', paid_by: 3 })], members);
    assert.deepEqual(s, { paid_by: 2, split_mode: 'equal', in: [2, 3], pct: null });
});

test('a percent split is taken over, fixed amounts become an equal split of the same people', () => {
    const p = lastSplit([ex(4, { split_mode: 'percent', shares: [{ person_id: 1, value: 7000 }, { person_id: 2, value: 3000 }] })], members);
    assert.deepEqual(p, { paid_by: 1, split_mode: 'percent', in: [1, 2], pct: new Map([[1, 7000], [2, 3000]]) });
    const a = lastSplit([ex(4, { split_mode: 'amounts', amount_cents: 1000, shares: [{ person_id: 1, value: 400 }, { person_id: 3, value: 600 }] })], members);
    assert.deepEqual(a, { paid_by: 1, split_mode: 'equal', in: [1, 3], pct: null });
});

test('people who left the trip are not suggested', () => {
    const s = lastSplit([ex(2, { paid_by: 4, shares: [{ person_id: 4, value: 1 }, { person_id: 1, value: 1 }] })], members);
    assert.deepEqual(s, { paid_by: null, split_mode: 'equal', in: [1], pct: null });
    // Prozent passen ohne die Ausgeschiedenen nicht mehr: dann gleich aufteilen
    const p = lastSplit([ex(2, { split_mode: 'percent', shares: [{ person_id: 4, value: 5000 }, { person_id: 1, value: 5000 }] })], members);
    assert.deepEqual(p, { paid_by: 1, split_mode: 'equal', in: [1], pct: null });
    assert.equal(lastSplit([ex(2, { paid_by: 4, shares: [{ person_id: 4, value: 1 }] })], members), null);
});

test('quick titles are short and unique', () => {
    assert.ok(QUICK_TITLES.length >= 4);
    assert.equal(new Set(QUICK_TITLES.map((q) => q.title)).size, QUICK_TITLES.length);
});
