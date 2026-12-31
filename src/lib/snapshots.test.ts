// Run with: npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeSnapshot, parseSnapshot, restoreList, restoreImpact, snapshotSummary, defaultSnapshotName, autoToPrune, dbTime } from './snapshots.js';
import type { Booking, BookingFile, Stop, Trip } from './types.js';

const trip = { id: 7, name: 'Italien', description: 'Winter', start_date: '2027-01-02', avoid_highways: 0, avoid_tolls: 1 } as Trip;
const stop = (id: number, name: string, extra: Partial<Stop> = {}): Stop => ({
    id, trip_id: 7, position: id, kind: 'stage', name, lat: 45, lon: 11, notes: '', rest_days: 0, rest_notes: '', visit_minutes: 0,
    lodging_name: '', lodging_address: '', lodging_url: '', lodging_checkin: '', lodging_checkout: '', lodging_price: 0,
    lodging_booking_ref: '', lodging_phone: '', lodging_lat: null, lodging_lon: null, parking_kind: '', parking_price: 0,
    parking_address: '', parking_lat: null, parking_lon: null, parking_notes: '', lodging_ztl: false, lodging_ztl_reported: false,
    ...extra,
});

test('a snapshot keeps the trip settings and every field of every place, in order', () => {
    const snap = makeSnapshot(trip, [stop(1, 'Ulm'), stop(2, 'Bozen', { rest_days: 2, lodging_name: 'Laurin', lodging_lat: 46.5, lodging_lon: 11.35 })]);
    assert.deepEqual(snap.trip, { name: 'Italien', description: 'Winter', start_date: '2027-01-02', avoid_highways: false, avoid_tolls: true });
    assert.deepEqual(snap.stops.map((s) => [s.id, s.name]), [[1, 'Ulm'], [2, 'Bozen']]);
    assert.equal(snap.stops[1].lodging_name, 'Laurin');
    assert.equal(snap.stops[1].rest_days, 2);
    assert.ok(!('trip_id' in snap.stops[0]) && !('position' in snap.stops[0]));
});

test('reading a snapshot back gives the same data; fields added later get their defaults', () => {
    const snap = makeSnapshot(trip, [stop(1, 'Ulm', { notes: 'Münster' })]);
    assert.deepEqual(parseSnapshot(JSON.parse(JSON.stringify(snap))), snap);
    const old = { v: 1, trip: snap.trip, stops: [{ id: 1, name: 'Ulm', kind: 'stage', lat: 45, lon: 11 }] };
    const back = parseSnapshot(old)!;
    assert.equal(back.stops[0].lodging_ztl, false);
    assert.equal(back.stops[0].parking_kind, '');
    assert.equal(back.stops[0].lodging_lat, null);
});

test('a broken snapshot is refused', () => {
    assert.equal(parseSnapshot(null), null);
    assert.equal(parseSnapshot({ v: 1, trip: {}, stops: 'x' }), null);
    assert.equal(parseSnapshot({ v: 1, trip: { name: 'x' }, stops: [{ id: 1, lat: 'a', lon: 2 }] }), null);
});

test('restoring keeps the ids of places that still exist and brings deleted ones back as new', () => {
    const snap = makeSnapshot(trip, [stop(1, 'Ulm'), stop(2, 'Bozen'), stop(3, 'Rom')]);
    const list = restoreList(snap, new Set([1, 3, 9]));
    assert.deepEqual(list.map((s) => [s.id, s.restore_id, s.name]), [[1, null, 'Ulm'], [null, 2, 'Bozen'], [3, null, 'Rom']]);
});

test('the warning names places that would go and counts what hangs on them', () => {
    const snap = makeSnapshot(trip, [stop(1, 'Ulm'), stop(2, 'Bozen')]);
    const now = [stop(1, 'Ulm'), stop(5, 'Siena'), stop(6, 'Pisa')];
    const bookings = [{ id: 1, stop_id: 5 }, { id: 2, stop_id: 5 }, { id: 3, stop_id: 1 }] as Booking[];
    const files = [{ id: 1, stop_id: 6, booking_id: null }, { id: 2, stop_id: null, booking_id: 1 }, { id: 3, stop_id: null, booking_id: 3 }] as BookingFile[];
    const impact = restoreImpact(snap, now, bookings, files);
    assert.deepEqual(impact.removed, ['Siena', 'Pisa']);
    assert.equal(impact.bookings, 2);
    assert.equal(impact.files, 2);
    assert.equal(impact.returning, 1);
});

test('the summary counts places and stages', () => {
    const snap = makeSnapshot(trip, [stop(1, 'Ulm'), stop(2, 'Gardasee', { kind: 'poi' }), stop(3, 'Rom', { rest_days: 3 })]);
    assert.equal(snapshotSummary(snap), '3 Orte, 2 Etappenziele, 3 Erkundungstage');
    assert.equal(snapshotSummary(makeSnapshot(trip, [stop(1, 'Ulm')])), '1 Ort, 1 Etappenziel');
});

test('a snapshot without a name is called after its time', () => {
    assert.equal(defaultSnapshotName(new Date(2026, 11, 31, 9, 5)), 'Stand 31.12.2026, 09:05');
});

test('only the newest automatic snapshots are kept', () => {
    const list = [1, 2, 3, 4, 5, 6, 7].map((id) => ({ id, auto: id !== 4, created_at: `2026-12-31 1${id}:00` }));
    assert.deepEqual(autoToPrune(list, 3).sort(), [1, 2, 3]);
    assert.deepEqual(autoToPrune(list.slice(0, 2), 3), []);
});

test('times from the database are read with their time zone', () => {
    assert.equal(dbTime('2026-12-31 12:09:00.123456+00')?.toISOString(), '2026-12-31T12:09:00.123Z');
    assert.equal(dbTime('2026-12-31 13:09:00+01')?.toISOString(), '2026-12-31T12:09:00.000Z');
    assert.equal(dbTime('gestern'), null);
});
