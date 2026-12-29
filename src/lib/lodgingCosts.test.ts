// Run with: npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { lodgingCid, lodgingSuggestions, plannedPriceDiffers } from './lodgingCosts.js';
import type { Stop } from './types.js';
import type { Expense } from './costs.js';

const stop = (id: number, name: string, extra: Partial<Stop> = {}) =>
    ({ id, name, kind: 'stage', lodging_name: '', lodging_price: 0, ...extra }) as Stop;
const expense = (id: number, client_id: string | null, amount_cents = 24000) =>
    ({ id, client_id, title: 'x', amount_cents, date: '', paid_by: 1, split_mode: 'equal', kind: 'expense', shares: [] }) as Expense;

const stops = [
    stop(1, 'Ulm'),
    stop(2, 'Bologna', { lodging_name: 'Hotel Due Torri', lodging_price: 240 }),
    stop(3, 'Rom', { lodging_price: 310.5 }),
    stop(4, 'Verona', { kind: 'poi', lodging_price: 99 }),
    stop(5, 'Neapel', { lodging_name: 'Ohne Preis' }),
];

test('every lodging with a price is offered once, with a fixed ID per stop', () => {
    assert.match(lodgingCid(2), /^[0-9a-f-]{36}$/);
    assert.notEqual(lodgingCid(2), lodgingCid(3));
    const s = lodgingSuggestions(stops, [], [], new Set());
    assert.deepEqual(s.visible.map((x) => [x.stopId, x.title, x.amountCents]), [
        [2, 'Hotel Due Torri, Bologna', 24000],
        [3, 'Unterkunft Rom', 31050],
    ]);
});

test('a lodging already taken over (saved or waiting for the network) is not offered again', () => {
    const s = lodgingSuggestions(stops, [expense(7, lodgingCid(2))], [lodgingCid(3)], new Set());
    assert.deepEqual(s.visible, []);
});

test('after the expense is deleted the suggestion comes back', () => {
    const s = lodgingSuggestions(stops, [expense(7, null)], [], new Set());
    assert.equal(s.visible.length, 2);
});

test('hidden suggestions are kept apart so they can be shown again', () => {
    const s = lodgingSuggestions(stops, [], [], new Set([2]));
    assert.deepEqual(s.visible.map((x) => x.stopId), [3]);
    assert.deepEqual(s.hidden.map((x) => x.stopId), [2]);
});

test('a later price change in the planning is pointed out, not applied', () => {
    assert.equal(plannedPriceDiffers(expense(7, lodgingCid(2), 24000), stops), null);
    assert.equal(plannedPriceDiffers(expense(7, lodgingCid(2), 20000), stops), 24000);
    assert.equal(plannedPriceDiffers(expense(7, null, 20000), stops), null);
    assert.equal(plannedPriceDiffers(expense(7, lodgingCid(99), 20000), stops), null);
});
