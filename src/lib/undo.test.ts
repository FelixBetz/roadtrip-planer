// Run with: npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { restoreStops, restorePayload, parseRestore } from './undo.js';
import type { Expense } from './costs.js';

const s = (id: number | null, name: string, extra: object = {}) =>
    ({ id, name, kind: 'stage', lat: 1, lon: 2, notes: '', lodging_lat: null, lodging_lon: null, ...extra });

test('undo puts the old order back; deleted places come back with all their data', () => {
    const before = [s(1, 'Ulm'), s(2, 'Bozen', { notes: 'Altstadt', lodging_name: 'Laurin', lodging_lat: 46.5, lodging_lon: 11.35 }), s(3, 'Rom')];
    const list = restoreStops(before, new Set([1, 3]));
    assert.deepEqual(list.map((x) => [x.id, x.name]), [[1, 'Ulm'], [null, 'Bozen'], [3, 'Rom']]);
    assert.equal(list[1].notes, 'Altstadt');
    assert.equal(list[1].lodging_lat, 46.5);
});

test('a deleted expense is restored with split and client ID', () => {
    const e: Expense = {
        id: 9, kind: 'expense', title: 'Hotel', amount_cents: 24000, date: '2026-12-29', paid_by: 1, split_mode: 'percent',
        shares: [{ person_id: 1, value: 6000 }, { person_id: 2, value: 4000 }], client_id: '00000000-0000-4000-8000-000000000002',
    };
    const back = parseRestore(restorePayload(e), new Set([1, 2]));
    assert.ok(!('error' in back));
    assert.deepEqual({ ...back, id: 9 }, e);
});

test('a restore with unknown people or nonsense is refused', () => {
    const e = { kind: 'expense', title: 'x', amount_cents: 100, date: '', paid_by: 3, split_mode: 'equal', shares: [{ person_id: 3, value: 1 }] };
    assert.ok('error' in parseRestore(JSON.stringify(e), new Set([1, 2])));
    assert.ok('error' in parseRestore('{"kind":"x"}', new Set([1])));
    assert.ok('error' in parseRestore('not json', new Set([1])));
});
