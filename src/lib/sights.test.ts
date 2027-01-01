import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseSight, sightsOf, sightsProgress, sightTitle, restoreSightBody, fmtDistance, sightOrigin, distanceFrom } from './sights.js';
import type { Sight } from './types.js';

const sight = (id: number, stop_id: number, done = false): Sight => ({
    id, trip_id: 1, stop_id, title: `S${id}`, address: '', lat: 43.77, lon: 11.25, done, notes: '', created_by: 1, updated_at: '',
});

test('parseSight: neu braucht Ort, Namen und Punkt', () => {
    assert.deepEqual(parseSight({ stop_id: 5, title: ' Uffizien ', lat: 43.77, lon: 11.25 }, false),
        { stop_id: 5, title: 'Uffizien', lat: 43.77, lon: 11.25 });
    assert.ok('error' in parseSight({ title: 'x', lat: 1, lon: 2 }, false));
    assert.ok('error' in parseSight({ stop_id: 5, title: '  ', lat: 1, lon: 2 }, false));
    assert.ok('error' in parseSight({ stop_id: 5, title: 'x' }, false));
    assert.ok('error' in parseSight({ stop_id: 5, title: 'x', lat: null, lon: null }, false));
    assert.ok('error' in parseSight({ stop_id: 5, title: 'x', lat: 91, lon: 2 }, false));
});

test('parseSight: Ändern nimmt nur die übergebenen Felder', () => {
    assert.deepEqual(parseSight({ done: true }, true), { done: true });
    assert.deepEqual(parseSight({ done: 'ja' }, true), { done: false });
    assert.deepEqual(parseSight({ title: 'Dom' }, true), { title: 'Dom' });
    assert.ok('error' in parseSight({ title: '' }, true));
    assert.deepEqual(parseSight({ address: 'x'.repeat(400) }, true), { address: 'x'.repeat(300) });
});

test('sightsOf: nur der Ort, offene zuerst, sonst nach Anlegen', () => {
    const all = [sight(3, 1, true), sight(1, 1), sight(2, 2), sight(4, 1)];
    assert.deepEqual(sightsOf(all, 1).map((s) => s.id), [1, 4, 3]);
    assert.deepEqual(sightsOf(all, 9), []);
});

test('sightsProgress', () => {
    assert.equal(sightsProgress([]), '');
    assert.equal(sightsProgress([sight(1, 1, true), sight(2, 1)]), '1 von 2 angeschaut');
    assert.equal(sightsProgress([sight(1, 1, true)]), 'alle 1 angeschaut');
});

test('sightTitle: Name des Treffers, sonst erster Teil der Adresse', () => {
    assert.equal(sightTitle({ name: 'Galleria degli Uffizi', label: 'Galleria degli Uffizi, Firenze', lat: 0, lon: 0 }), 'Galleria degli Uffizi');
    assert.equal(sightTitle({ name: '', label: 'Piazza del Duomo, Firenze', lat: 0, lon: 0 }), 'Piazza del Duomo');
});

test('restoreSightBody: alles zum Wiederanlegen', () => {
    const s = { ...sight(1, 7, true), address: 'Via X' };
    assert.deepEqual(restoreSightBody(s), { stop_id: 7, title: 'S1', address: 'Via X', lat: 43.77, lon: 11.25, done: true, notes: '' });
    assert.ok(!('error' in parseSight(restoreSightBody(s), false)));
});

test('fmtDistance: Meter unter 1 km, darüber km', () => {
    assert.equal(fmtDistance(0.349), '350 m');
    assert.equal(fmtDistance(0.001), '10 m');
    assert.equal(fmtDistance(1.24), '1,2 km');
    assert.equal(fmtDistance(14.6), '15 km');
});

test('sightOrigin: Unterkunft mit Koordinaten, sonst der Ort', () => {
    const base = { kind: 'stage' as const, name: 'Bozen', lat: 46.5, lon: 11.35, lodging_lat: null, lodging_lon: null, lodging_name: '' };
    assert.deepEqual(sightOrigin(base), { at: { lat: 46.5, lon: 11.35 }, label: 'Bozen' });
    assert.deepEqual(sightOrigin({ ...base, lodging_lat: 46.49, lodging_lon: 11.353, lodging_name: 'Hotel Laurin' }),
        { at: { lat: 46.49, lon: 11.353 }, label: 'Hotel Laurin' });
    assert.equal(sightOrigin({ ...base, lodging_lat: 46.49, lodging_lon: 11.353 }).label, 'Unterkunft');
    assert.equal(sightOrigin({ ...base, kind: 'poi', lodging_lat: 46.49, lodging_lon: 11.353 }).label, 'Bozen');
});

test('distanceFrom: Luftlinie als Text', () => {
    assert.equal(distanceFrom({ lat: 46.4983, lon: 11.3548 }, { lat: 46.4995, lon: 11.349 }), '460 m');
});
