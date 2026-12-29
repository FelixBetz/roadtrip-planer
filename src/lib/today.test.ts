// Run with: npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { addDays, localIso, tripRange, isRunning, runningTripId, todayInPlan } from './today.js';
import { buildPlan } from './plan.js';
import type { Stop } from './types.js';

const stop = (id: number, kind: Stop['kind'], rest_days = 0) => ({ id, name: `S${id}`, kind, rest_days, visit_minutes: 0 }) as Stop;
// Ulm → Bozen (1 Ruhetag) → Verona (Zwischenziel) → Rom → Ulm: 3 Fahrtage + 1 Ruhetag
const stops = [stop(1, 'stage'), stop(2, 'stage', 1), stop(3, 'poi'), stop(4, 'stage'), stop(5, 'stage')];

test('dates are counted in whole days, across month and year ends', () => {
    assert.equal(addDays('2026-12-30', 3), '2027-01-02');
    assert.equal(addDays('2027-03-28', 1), '2027-03-29'); // Zeitumstellung
    assert.equal(localIso(new Date(2026, 0, 5, 23, 30)), '2026-01-05');
});

test('a trip runs from its first to its last day', () => {
    const r = tripRange(stops, '2026-12-28');
    assert.deepEqual(r, { first: '2026-12-28', last: '2026-12-31' });
    assert.equal(isRunning(r, '2026-12-27'), false);
    assert.equal(isRunning(r, '2026-12-28'), true);
    assert.equal(isRunning(r, '2026-12-31'), true);
    assert.equal(isRunning(r, '2027-01-01'), false);
    assert.equal(tripRange(stops, ''), null);
    assert.equal(tripRange([stop(1, 'stage')], '2026-12-28'), null);
});

test('the start page picks the running trip, the earliest if several', () => {
    const ranges = [
        { id: 7, first: '2026-12-20', last: '2026-12-24' },
        { id: 8, first: '2026-12-29', last: '2027-01-03' },
        { id: 9, first: '2026-12-28', last: '2026-12-30' },
    ];
    assert.equal(runningTripId(ranges, '2026-12-29'), 9);
    assert.equal(runningTripId(ranges, '2026-12-25'), null);
});

test('today and tomorrow are found in the plan', () => {
    const plan = buildPlan(stops, null, '2026-12-28');
    const t = todayInPlan(plan, '2026-12-29');
    assert.equal(t?.today.type, 'rest');
    assert.equal(t?.tomorrow?.type, 'drive');
    const last = todayInPlan(plan, '2026-12-31');
    assert.equal(last?.today.type, 'drive');
    assert.equal(last?.tomorrow, null);
    assert.equal(todayInPlan(plan, '2027-01-01'), null);
});
