// Run with: npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { findGaps, LONG_DAY_SECONDS } from './gaps.js';
import { buildPlan } from './plan.js';
import type { RouteData, Stop, StopKind } from './types.js';

let nextId = 1;
function stop(name: string, kind: StopKind = 'stage', extra: Partial<Stop> = {}): Stop {
    const id = nextId++;
    return {
        id, trip_id: 1, position: id, kind, name, lat: 0, lon: 0, notes: '',
        rest_days: 0, rest_notes: '', visit_minutes: 0,
        lodging_name: '', lodging_address: '', lodging_url: '', lodging_checkin: '', lodging_checkout: '',
        lodging_price: 0, lodging_booking_ref: '', lodging_phone: '', lodging_lat: null, lodging_lon: null,
        parking_kind: '', parking_price: 0, parking_address: '', parking_lat: null, parking_lon: null, parking_notes: '',
        lodging_ztl: false, lodging_ztl_reported: false,
        ...extra,
    };
}
function route(legs: [number, number][]): RouteData {
    return {
        key: 'k', provider: 'ors',
        legs: legs.map(([distance, duration]) => ({ coords: [], distance, duration })),
        distance: legs.reduce((a, l) => a + l[0], 0),
        duration: legs.reduce((a, l) => a + l[1], 0),
    };
}
const full = { lodging_name: 'Hotel', lodging_address: 'Weg 1', lodging_lat: 1, lodging_lon: 2, lodging_price: 100 };

test('every night away needs a lodging; start and final destination do not', () => {
    const stops = [stop('Ulm'), stop('Bozen'), stop('Verona', 'poi'), stop('Rom', 'stage', full), stop('Ulm')];
    const gaps = findGaps(stops, buildPlan(stops, null, ''));
    assert.deepEqual(gaps.map((g) => [g.kind, g.stopId]), [['no-lodging', stops[1].id]]);
    assert.match(gaps[0].text, /Bozen/);
});

test('an address the map cannot show and a missing price are reported', () => {
    const stops = [stop('Ulm'), stop('Bozen', 'stage', { ...full, lodging_lat: null, lodging_lon: null }), stop('Rom', 'stage', { ...full, lodging_price: 0 }), stop('Ulm')];
    const gaps = findGaps(stops, buildPlan(stops, null, ''));
    assert.deepEqual(gaps.map((g) => g.kind), ['no-coords', 'no-price']);
});

test('a very long driving day is reported and points to where the day ends', () => {
    const stops = [stop('Ulm'), stop('Rom', 'stage', full), stop('Ulm')];
    const plan = buildPlan(stops, route([[900_000, LONG_DAY_SECONDS + 60], [100_000, 3600]]), '');
    const gaps = findGaps(stops, plan);
    assert.deepEqual(gaps.map((g) => [g.kind, g.stopId]), [['long-day', stops[1].id]]);
    assert.equal(gaps[0].text, 'Tag 1: 8:01 h Fahrt (Ulm → Rom)');
});

test('each gap has its own stable key, so it can be hidden', () => {
    const stops = [stop('Ulm'), stop('A'), stop('B'), stop('Ulm')];
    const keys = findGaps(stops, buildPlan(stops, null, '')).map((g) => g.key);
    assert.equal(new Set(keys).size, keys.length);
    assert.deepEqual(keys, findGaps(stops, buildPlan(stops, null, '')).map((g) => g.key));
});

test('a lodging in a ZTL needs the number plate reported to the hotel', () => {
    const stops = [stop('Ulm'), stop('Florenz', 'stage', { ...full, lodging_ztl: true }), stop('Rom', 'stage', { ...full, lodging_ztl: true, lodging_ztl_reported: true }), stop('Ulm')];
    const gaps = findGaps(stops, buildPlan(stops, null, ''));
    assert.deepEqual(gaps.map((g) => [g.kind, g.stopId]), [['ztl-plate', stops[1].id]]);
    assert.equal(gaps[0].key, `ztl-plate:${stops[1].id}`);
    assert.match(gaps[0].text, /Kennzeichen.*Florenz/);
});
