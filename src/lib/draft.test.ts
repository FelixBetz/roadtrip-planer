// Run with: npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { changedFields, hasChanges } from './draft.js';

test('changedFields: nothing changed gives an empty object', () => {
    const o = { title: 'Uffizien', price_cents: 2000, lat: null };
    assert.deepEqual(changedFields(o, { ...o }), {});
    assert.equal(hasChanges(o, { ...o }), false);
});

test('changedFields: only the fields that differ', () => {
    const o = { title: 'Uffizien', price_cents: 2000, notes: '' };
    assert.deepEqual(changedFields(o, { ...o, notes: 'Eingang B', price_cents: 2500 }), { notes: 'Eingang B', price_cents: 2500 });
});

test('changedFields: null and empty text are different values', () => {
    assert.deepEqual(changedFields({ lat: 1 as number | null }, { lat: null }), { lat: null });
    assert.deepEqual(changedFields({ address: '' }, { address: '' }), {});
});

test('changedFields: changed back to the start value is no change', () => {
    const o = { title: 'A' };
    const d = { ...o, title: 'B' };
    d.title = 'A';
    assert.equal(hasChanges(o, d), false);
});

test('changedFields: arrays and objects compare by content', () => {
    const o = { shares: [{ person_id: 1, value: 50 }] };
    assert.deepEqual(changedFields(o, { shares: [{ person_id: 1, value: 50 }] }), {});
    assert.deepEqual(changedFields(o, { shares: [{ person_id: 1, value: 60 }] }), { shares: [{ person_id: 1, value: 60 }] });
});

test('changedFields: only the keys of the draft count (extra keys of the original are ignored)', () => {
    assert.deepEqual(changedFields({ a: 1, b: 2 }, { a: 1 } as { a: number; b: number }), {});
});
