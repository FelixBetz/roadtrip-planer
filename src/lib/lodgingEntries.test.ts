// Run with: npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { lodgingEntries, hasLodging, lodgingLine, lodgingHref, isLodgingGap, lodgingFilesToRestore } from './lodgingEntries.js';
import type { Stop, StopKind } from './types.js';

let nextId = 1;
function stop(name: string, kind: StopKind, extra: Partial<Stop> = {}): Stop {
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

// Ulm (Start) → Verona (Zwischenziel) → Florenz (2 Ruhetage, Hotel) → Siena (ohne Hotel) → Rom (Ziel)
const ulm = stop('Ulm', 'stage');
const verona = stop('Verona', 'poi');
const florenz = stop('Florenz', 'stage', { rest_days: 2, lodging_name: 'Hotel Roma', lodging_checkin: '15:00' });
const siena = stop('Siena', 'stage');
const rom = stop('Rom', 'stage');
const stops = [ulm, verona, florenz, siena, rom];

test('eine Unterkunft je Etappenziel mit Übernachtung, am Ankunftstag', () => {
    const e = lodgingEntries(stops);
    assert.deepEqual(e.map((x) => [x.stop.name, x.dayNumber, x.nights, x.filled]), [
        ['Florenz', 1, 3, true],
        ['Siena', 4, 1, false],
    ]);
});

test('Start, Ziel und Zwischenziele haben keine Unterkunft', () => {
    const names = lodgingEntries(stops).map((x) => x.stop.name);
    for (const n of ['Ulm', 'Verona', 'Rom']) assert.ok(!names.includes(n));
    assert.deepEqual(lodgingEntries([ulm]), []);
    assert.deepEqual(lodgingEntries([]), []);
});

test('Unterkunft gilt als eingetragen mit Name oder Adresse', () => {
    assert.equal(hasLodging(siena), false);
    assert.equal(hasLodging({ ...siena, lodging_address: 'Via Roma 1' }), true);
    assert.equal(hasLodging({ ...siena, lodging_name: '  ' }), false);
});

test('Kurzzeile für die Planung', () => {
    assert.equal(lodgingLine(florenz), 'Hotel Roma, 3 Nächte');
    assert.equal(lodgingLine({ ...siena, lodging_address: 'Via Roma 1, Siena' }), 'Via Roma 1, Siena, 1 Nacht');
    assert.equal(lodgingLine(siena), '');
});

test('Link zum Eintrag auf der Buchungsseite', () => {
    assert.equal(lodgingHref(7, 42), '/trip/7/bookings?stop=42#lodging-42');
});

test('Lücken der Unterkunft führen zur Buchungsseite, andere nicht', () => {
    for (const k of ['no-lodging', 'no-coords', 'no-price', 'ztl-plate'] as const) assert.ok(isLodgingGap(k));
    for (const k of ['long-day', 'booking', 'booking-shifted'] as const) assert.ok(!isLodgingGap(k));
});

test('Rückgängig beim Löschen eines Orts: Bestätigungen gehen an den wiederhergestellten Ort', () => {
    const f = (id: number, stop_id: number | null, booking_id: number | null = null) => ({ id, stop_id, booking_id, blob_path: `p${id}`, filename: `T${id}.pdf` });
    const files = [f(1, 21), f(2, 22), f(3, 21), f(4, null, 9)];
    // vorher 20, 21, 22; 21 wurde gelöscht und kommt als 30 zurück, 22 war noch da
    const out = lodgingFilesToRestore([20, 21, 22], [20, 30, 22], files, new Set([20, 22]));
    assert.deepEqual(out, [{ to: 30, list: [{ pathname: 'p1', filename: 'T1.pdf' }, { pathname: 'p3', filename: 'T3.pdf' }] }]);
    assert.deepEqual(lodgingFilesToRestore([20, 21], [20], files, new Set([20])), []);
});
