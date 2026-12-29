// Run with: npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { bookingCounts, bookingCountLabel } from './bookingCounts.js';
import { lodgingEntries } from './lodgingEntries.js';
import type { Booking, BookingStatus, Stop, StopKind } from './types.js';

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

function booking(stopId: number, status: BookingStatus): Booking {
    return {
        id: nextId++, trip_id: 1, stop_id: stopId, day_offset: 0, planned_date: '',
        title: 'Uffizien', kind: 'museum', start_time: '', end_time: '', people: 0, price_cents: 0,
        booking_ref: '', url: '', notes: '', status, address: '', lat: null, lon: null,
        created_by: null, updated_at: '',
    };
}

// Ulm (Start) → Florenz (Hotel) → Siena (Unterkunft fehlt) → Pisa (Adresse) → Rom (Ziel)
const ulm = stop('Ulm', 'stage');
const florenz = stop('Florenz', 'stage', { lodging_name: 'Hotel Roma' });
const siena = stop('Siena', 'stage');
const pisa = stop('Pisa', 'stage', { lodging_address: 'Via Roma 1' });
const rom = stop('Rom', 'stage', { lodging_name: 'am Ziel, keine Übernachtung' });
const lodging = lodgingEntries([ulm, florenz, siena, pisa, rom]);
const bookings = [booking(florenz.id, 'booked'), booking(florenz.id, 'idea'), booking(rom.id, 'to_book')];

test('Hotels zählen mit, fehlende Unterkünfte nicht', () => {
    assert.deepEqual(bookingCounts(bookings, lodging), { bookings: 3, open: 2, hotels: 2, total: 5 });
});

test('Filter auf einen Ort zählt nur dessen Buchungen und Hotel', () => {
    assert.deepEqual(bookingCounts(bookings, lodging, florenz.id), { bookings: 2, open: 1, hotels: 1, total: 3 });
    assert.deepEqual(bookingCounts(bookings, lodging, siena.id), { bookings: 0, open: 0, hotels: 0, total: 0 });
    assert.deepEqual(bookingCounts(bookings, lodging, pisa.id), { bookings: 0, open: 0, hotels: 1, total: 1 });
});

test('Text getrennt nach Buchungen und Hotels', () => {
    assert.equal(bookingCountLabel(bookingCounts(bookings, lodging)), '3 Buchungen · 2 Hotels');
    assert.equal(bookingCountLabel(bookingCounts(bookings, lodging, florenz.id)), '2 Buchungen · 1 Hotel');
    assert.equal(bookingCountLabel(bookingCounts(bookings, lodging, pisa.id)), '1 Hotel');
    assert.equal(bookingCountLabel(bookingCounts([bookings[2]], [], null)), '1 Buchung');
    assert.equal(bookingCountLabel(bookingCounts([], [])), '');
});
