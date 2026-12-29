// Run with: npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
    bookingDate, shiftedBookings, openBookings, nextPlannedDate, parseBooking, dayChoices, bookingsByDay,
    bookingCid, bookingSuggestions, bookingGaps, bookingsToRestore, restoreBody, tripDays, bookingDay, groupByDay,
} from './bookings.js';
import { lodgingEntries } from './lodgingEntries.js';
import type { Booking, Stop, StopKind } from './types.js';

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

function booking(stopId: number, extra: Partial<Booking> = {}): Booking {
    return {
        id: nextId++, trip_id: 1, stop_id: stopId, day_offset: 0, planned_date: '',
        title: 'Uffizien', kind: 'museum', start_time: '', end_time: '', people: 0, price_cents: 0,
        booking_ref: '', url: '', notes: '', status: 'idea', address: '', lat: null, lon: null,
        created_by: null, updated_at: '',
        ...extra,
    };
}

// Ulm (Start) → Verona (Zwischenziel) → Florenz (2 Ruhetage) → Rom
const ulm = stop('Ulm', 'stage');
const verona = stop('Verona', 'poi');
const florenz = stop('Florenz', 'stage', { rest_days: 2 });
const rom = stop('Rom', 'stage');
const stops = [ulm, verona, florenz, rom];
const START = '2026-07-13';

test('Etappenziel: Ankunftstag und Ruhetage über day_offset', () => {
    assert.equal(bookingDate(stops, START, booking(florenz.id)), '2026-07-13');
    assert.equal(bookingDate(stops, START, booking(florenz.id, { day_offset: 1 })), '2026-07-14');
    assert.equal(bookingDate(stops, START, booking(florenz.id, { day_offset: 2 })), '2026-07-15');
    assert.equal(bookingDate(stops, START, booking(rom.id)), '2026-07-16');
});

test('Zwischenziel liegt am Fahrtag, der Startort am ersten Tag', () => {
    assert.equal(bookingDate(stops, START, booking(verona.id)), '2026-07-13');
    assert.equal(bookingDate(stops, START, booking(ulm.id)), '2026-07-13');
});

test('kein Datum ohne Startdatum, für unbekannte Orte und für Ruhetage, die es nicht mehr gibt', () => {
    assert.equal(bookingDate(stops, '', booking(florenz.id)), null);
    assert.equal(bookingDate(stops, START, booking(9999)), null);
    assert.equal(bookingDate(stops, START, booking(florenz.id, { day_offset: 3 })), null);
    assert.equal(bookingDate(stops, START, booking(verona.id, { day_offset: 1 })), null);
});

test('Verschiebe-Warnung nur für gebuchte Buchungen mit anderem Datum', () => {
    const fine = booking(florenz.id, { day_offset: 1, status: 'booked', planned_date: '2026-07-14' });
    const moved = booking(florenz.id, { day_offset: 1, status: 'booked', planned_date: '2026-07-15' });
    const idea = booking(florenz.id, { day_offset: 1, status: 'idea', planned_date: '2026-07-15' });
    const noDate = booking(florenz.id, { status: 'booked', planned_date: '' });
    const gone = booking(florenz.id, { day_offset: 5, status: 'booked', planned_date: '2026-07-18' });

    assert.deepEqual(shiftedBookings([fine, moved, idea, noDate, gone], stops, START), [
        { booking: moved, planned: '2026-07-15', actual: '2026-07-14' },
        { booking: gone, planned: '2026-07-18', actual: null },
    ]);
});

test('ohne Startdatum keine Verschiebe-Warnung', () => {
    const b = booking(florenz.id, { status: 'booked', planned_date: '2026-07-15' });
    assert.deepEqual(shiftedBookings([b], stops, ''), []);
});

test('offene Buchungen: Idee und noch buchen', () => {
    const a = booking(florenz.id, { status: 'idea' });
    const b = booking(rom.id, { status: 'to_book' });
    const c = booking(rom.id, { status: 'booked' });
    assert.deepEqual(openBookings([a, b, c]), [a, b]);
});

test('planned_date wird beim Buchen gesetzt und bleibt danach', () => {
    // neu als gebucht angelegt: berechnetes Datum
    assert.equal(nextPlannedDate(null, 'booked', undefined, '2026-07-14'), '2026-07-14');
    // von Idee auf gebucht: berechnetes Datum
    assert.equal(nextPlannedDate({ status: 'idea', planned_date: '' }, 'booked', undefined, '2026-07-14'), '2026-07-14');
    // bleibt gebucht: altes Datum bleibt, auch wenn der Plan sich verschoben hat
    assert.equal(nextPlannedDate({ status: 'booked', planned_date: '2026-07-14' }, 'booked', undefined, '2026-07-15'), '2026-07-14');
    // „Datum übernehmen“: ausdrücklich gesetzt
    assert.equal(nextPlannedDate({ status: 'booked', planned_date: '2026-07-14' }, 'booked', '2026-07-15', '2026-07-15'), '2026-07-15');
    // nicht gebucht: kein Datum
    assert.equal(nextPlannedDate(null, 'idea', undefined, '2026-07-14'), '');
    assert.equal(nextPlannedDate({ status: 'booked', planned_date: '2026-07-14' }, 'to_book', undefined, '2026-07-14'), '');
    // ohne Startdatum
    assert.equal(nextPlannedDate(null, 'booked', undefined, null), '');
});

test('parseBooking: Pflichtfelder beim Anlegen, Grenzen und unbekannte Werte', () => {
    assert.deepEqual(parseBooking({ title: '  ', stop_id: 1 }, false), { error: 'Bitte einen Namen eingeben.' });
    assert.deepEqual(parseBooking({ title: 'X' }, false), { error: 'Bitte einen Ort wählen.' });

    const b = parseBooking({
        title: 'Uffizien'.repeat(50), stop_id: 3, day_offset: 99, kind: 'zoo', status: 'gebucht',
        start_time: '9:00', end_time: '11:30', people: 500, price_cents: 1250.4, url: 'uffizi.it',
        address: 'Piazzale degli Uffizi', lat: 43.77, lon: 11.25, booking_ref: 'AB12',
    }, false);
    assert.ok(!('error' in b));
    assert.equal(b.title!.length, 200);
    assert.equal(b.stop_id, 3);
    assert.equal(b.day_offset, 30);
    assert.equal(b.kind, 'other');
    assert.equal(b.status, 'idea');
    assert.equal(b.start_time, '');
    assert.equal(b.end_time, '11:30');
    assert.equal(b.people, 99);
    assert.equal(b.price_cents, 1250);
    assert.equal(b.url, 'https://uffizi.it');
    assert.equal(b.lat, 43.77);
    assert.equal(b.lon, 11.25);
    assert.equal(b.booking_ref, 'AB12');
});

test('parseBooking beim Ändern: nur übergebene Felder', () => {
    assert.deepEqual(parseBooking({ status: 'booked' }, true), { status: 'booked' });
    assert.deepEqual(parseBooking({ price_cents: -5 }, true), { price_cents: 0 });
    assert.deepEqual(parseBooking({ lat: 'x', lon: 1 }, true), { lat: null, lon: null });
    assert.deepEqual(parseBooking({ planned_date: '2026-7-1' }, true), { planned_date: '' });
    assert.deepEqual(parseBooking({ planned_date: '2026-07-01' }, true), { planned_date: '2026-07-01' });
    assert.deepEqual(parseBooking({ title: '' }, true), { error: 'Bitte einen Namen eingeben.' });
});

test('Tagauswahl: Etappenziel mit Ruhetagen, Zwischenziel, Startort', () => {
    assert.deepEqual(dayChoices(stops, START, florenz.id), [
        { offset: 0, label: 'Ankunftstag · Mo., 13.07.' },
        { offset: 1, label: 'Erkundungstag 1 · Di., 14.07.' },
        { offset: 2, label: 'Erkundungstag 2 · Mi., 15.07.' },
    ]);
    assert.deepEqual(dayChoices(stops, '', verona.id), [{ offset: 0, label: 'am Fahrtag (Tag 1)' }]);
    assert.deepEqual(dayChoices(stops, '', ulm.id), [{ offset: 0, label: 'Abfahrtstag (Tag 1)' }]);
    assert.deepEqual(dayChoices(stops, '', florenz.id).map((c) => c.label), ['Ankunftstag (Tag 1)', 'Erkundungstag 1 (Tag 2)', 'Erkundungstag 2 (Tag 3)']);
});

test('Buchungen je Tag nach Uhrzeit, ohne Uhrzeit zuletzt; ohne passenden Tag extra', () => {
    const late = booking(florenz.id, { day_offset: 1, start_time: '18:00', title: 'Konzert' });
    const early = booking(florenz.id, { day_offset: 1, start_time: '09:30', title: 'Uffizien' });
    const any = booking(florenz.id, { day_offset: 1, title: 'Eis' });
    const ferry = booking(verona.id, { title: 'Arena' });
    const lost = booking(florenz.id, { day_offset: 7 });
    const r = bookingsByDay([late, any, early, ferry, lost], stops);
    assert.deepEqual(r.byDay.get(2), [early, late, any]);
    assert.deepEqual(r.byDay.get(1), [ferry]);
    assert.deepEqual(r.orphans, [lost]);
});

test('Kostenvorschläge: nur gebuchte mit Preis, feste client_id, nicht doppelt', () => {
    const a = booking(florenz.id, { status: 'booked', price_cents: 4000, title: 'Uffizien' });
    const b = booking(florenz.id, { status: 'to_book', price_cents: 1000 });
    const c = booking(rom.id, { status: 'booked', price_cents: 0 });
    const d = booking(rom.id, { status: 'booked', price_cents: 2500, title: 'Vatikan' });
    assert.match(bookingCid(a.id), /^[0-9a-f-]{36}$/);
    assert.notEqual(bookingCid(5), '00000000-0000-4000-8000-000000000005'); // nicht wie bei Unterkünften
    const r = bookingSuggestions([a, b, c, d], stops, [{ client_id: bookingCid(d.id) }], [], new Set());
    assert.deepEqual(r.visible, [{ bookingId: a.id, cid: bookingCid(a.id), title: 'Uffizien, Florenz', amountCents: 4000 }]);
    assert.deepEqual(bookingSuggestions([a], stops, [], [bookingCid(a.id)], new Set()).visible, []);
    assert.deepEqual(bookingSuggestions([a], stops, [], [], new Set([a.id])).hidden.length, 1);
});

test('„Was fehlt noch?“: offene und verschobene Buchungen', () => {
    const open = booking(florenz.id, { status: 'to_book', title: 'Uffizien' });
    const moved = booking(florenz.id, { day_offset: 1, status: 'booked', planned_date: '2026-07-15', title: 'Fähre' });
    const g = bookingGaps([open, moved], stops, START);
    assert.deepEqual(g.map((x) => [x.kind, x.stopId, x.text]), [
        ['booking', florenz.id, 'Uffizien in Florenz: noch buchen'],
        ['booking-shifted', florenz.id, 'Fähre am 15.07. gebucht, laut Plan am 14.07. in Florenz'],
    ]);
    const gone = booking(florenz.id, { day_offset: 6, status: 'booked', planned_date: '2026-07-15', title: 'Fähre' });
    assert.equal(bookingGaps([gone], stops, START)[0].text, 'Fähre am 15.07. gebucht, den Tag gibt es laut Plan nicht mehr');
});

test('Rückgängig: Buchungen gelöschter Orte kommen an den wiederhergestellten Ort', () => {
    const a = booking(florenz.id, { status: 'booked', planned_date: '2026-07-14', day_offset: 1 });
    const b = booking(rom.id);
    // vorher: Ulm, Florenz, Rom; Florenz gelöscht, beim Rückgängig neu als 77
    const r = bookingsToRestore([ulm.id, florenz.id, rom.id], [ulm.id, 77, rom.id], [a, b], new Set([ulm.id, rom.id]));
    // from: alte id, damit die Tickets der Buchung mit zurückkommen
    assert.deepEqual(r, [{ from: a.id, body: { ...restoreBody(a), stop_id: 77 } }]);
    assert.equal(restoreBody(a).planned_date, '2026-07-14');
    assert.equal('id' in restoreBody(a), false);
});

test('Reisetage zum Anlegen über das Datum: Ort des Tages zuerst, am Fahrtag auch Zwischenziel und Start', () => {
    const days = tripDays(stops, START);
    assert.deepEqual(days.map((d) => d.label), [
        'Tag 1 · Mo., 13.07. · Florenz',
        'Tag 2 · Di., 14.07. · Florenz (Erkundungstag)',
        'Tag 3 · Mi., 15.07. · Florenz (Erkundungstag)',
        'Tag 4 · Do., 16.07. · Rom',
    ]);
    assert.deepEqual(days[0].places.map((p) => [p.name, p.stop_id, p.day_offset, p.role]), [
        ['Florenz', florenz.id, 0, 'Ziel'],
        ['Verona', verona.id, 0, 'Zwischenziel'],
        ['Ulm', ulm.id, 0, 'Start'],
    ]);
    assert.deepEqual(days[2].places.map((p) => [p.stop_id, p.day_offset]), [[florenz.id, 2]]);
    assert.equal(days[0].date, '2026-07-13');
    // jeder Ort führt zurück auf genau diesen Tag
    for (const d of days) for (const p of d.places) assert.equal(bookingDay(stops, booking(p.stop_id, { day_offset: p.day_offset })), d.dayNumber);
});

test('Reisetage ohne Startdatum: nur mit Tagnummer', () => {
    assert.deepEqual(tripDays(stops, '').map((d) => [d.label, d.date]), [
        ['Tag 1 · Florenz', null], ['Tag 2 · Florenz (Erkundungstag)', null], ['Tag 3 · Florenz (Erkundungstag)', null], ['Tag 4 · Rom', null],
    ]);
    assert.deepEqual(tripDays([ulm], START), []);
});

test('Reisetag: Ort für die Kopfzeile der Buchungsseite', () => {
    assert.deepEqual(tripDays(stops, START).map((d) => d.where), ['Florenz', 'Florenz (Erkundungstag)', 'Florenz (Erkundungstag)', 'Rom']);
});

test('Buchungsseite: nach Reisetag gruppiert und nach Uhrzeit; ohne Tag im Plan zuletzt', () => {
    const a = booking(florenz.id, { day_offset: 1, start_time: '15:00', title: 'B' });
    const b = booking(florenz.id, { day_offset: 1, start_time: '09:00', title: 'A' });
    const c = booking(verona.id, { title: 'Arena' });
    const gone = booking(florenz.id, { day_offset: 7, title: 'weg' });
    const g = groupByDay([a, gone, c, b], stops, START);
    assert.deepEqual(g.map((x) => [x.day?.dayNumber ?? null, x.bookings.map((y) => y.title)]), [
        [1, ['Arena']], [2, ['A', 'B']], [null, ['weg']],
    ]);
});

test('Buchungsseite: Unterkunft am Ankunftstag, auch an Tagen ohne Buchung', () => {
    const withHotel = stops.map((s) => (s.id === florenz.id ? { ...s, lodging_name: 'Hotel Roma' } : s));
    const arena = booking(verona.id, { title: 'Arena' });
    const tour = booking(florenz.id, { day_offset: 2, title: 'Führung' });
    const g = groupByDay([tour, arena], withHotel, START, lodgingEntries(withHotel));
    assert.deepEqual(g.map((x) => [x.day?.dayNumber ?? null, x.lodging?.stop.name ?? null, x.bookings.map((y) => y.title)]), [
        [1, 'Florenz', ['Arena']], [3, null, ['Führung']],
    ]);
    // nur die Unterkunft, keine Buchungen: der Tag erscheint trotzdem
    assert.deepEqual(groupByDay([], withHotel, START, lodgingEntries(withHotel)).map((x) => [x.day?.dayNumber, x.bookings.length]), [[1, 0]]);
    // ohne Unterkünfte wie bisher
    assert.deepEqual(groupByDay([], withHotel, START), []);
});
