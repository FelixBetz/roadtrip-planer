// Run with: npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { bookingFacts, lodgingFacts, linkText } from './bookingFacts.js';
import type { Booking, Stop } from './types.js';

function booking(extra: Partial<Booking> = {}): Booking {
    return {
        id: 1, trip_id: 1, stop_id: 2, day_offset: 0, planned_date: '',
        title: 'Uffizien', kind: 'museum', start_time: '', end_time: '', people: 0, price_cents: 0,
        booking_ref: '', url: '', notes: '', status: 'idea', address: '', lat: null, lon: null,
        created_by: null, updated_at: '',
        ...extra,
    };
}

function stop(extra: Partial<Stop> = {}): Stop {
    return {
        id: 2, trip_id: 1, position: 1, kind: 'stage', name: 'Florenz', lat: 0, lon: 0, notes: '',
        rest_days: 0, rest_notes: '', visit_minutes: 0,
        lodging_name: 'Hotel Roma', lodging_address: '', lodging_url: '', lodging_checkin: '', lodging_checkout: '',
        lodging_price: 0, lodging_booking_ref: '', lodging_phone: '', lodging_lat: null, lodging_lon: null,
        parking_kind: '', parking_price: 0, parking_address: '', parking_lat: null, parking_lon: null, parking_notes: '',
        lodging_ztl: false, lodging_ztl_reported: false,
        ...extra,
    };
}

const plain = (f: { label: string; value: string }[]) => f.map((x) => [x.label, x.value]);

test('Buchung: leere Felder fallen weg', () => {
    assert.deepEqual(plain(bookingFacts(booking(), 'Tag 2 · Di., 14.07. · Florenz', 'Florenz')), [
        ['Status', 'Idee'],
        ['Art', '🏛️ Museum'],
        ['Tag', 'Tag 2 · Di., 14.07. · Florenz'],
        ['Ort', 'Florenz'],
    ]);
});

test('Buchung: alle Felder mit Art der Anzeige', () => {
    const f = bookingFacts(booking({
        status: 'booked', start_time: '09:30', end_time: '11:00', address: 'Piazzale degli Uffizi 6', people: 2,
        price_cents: 5000, booking_ref: 'AB12', url: 'https://www.uffizi.it/tickets', notes: 'Ausweis mitnehmen',
    }), '', 'Florenz');
    assert.deepEqual(f.map((x) => [x.label, x.value, x.kind ?? '']), [
        ['Status', 'gebucht', ''],
        ['Art', '🏛️ Museum', ''],
        ['Uhrzeit', '09:30–11:00', ''],
        ['Ort', 'Florenz', ''],
        ['Adresse', 'Piazzale degli Uffizi 6', 'address'],
        ['Personen', '2', ''],
        ['Preis', '50,00 €', ''],
        ['Buchungsnummer', 'AB12', 'ref'],
        ['Link', 'https://www.uffizi.it/tickets', 'link'],
        ['Notiz', 'Ausweis mitnehmen', 'text'],
    ]);
});

test('Unterkunft: Nächte immer, sonst nur Eingetragenes', () => {
    assert.deepEqual(plain(lodgingFacts(stop({ rest_days: 1 }))), [['Nächte', '2']]);
});

test('Unterkunft: alle Felder, Parken und ZTL getrennt', () => {
    const f = lodgingFacts(stop({
        lodging_address: 'Via Roma 1', lodging_checkin: '15:00', lodging_checkout: '10:00', lodging_price: 240,
        lodging_booking_ref: 'X9', lodging_phone: '+39 055 123', lodging_url: 'https://hotel.example/b',
        parking_kind: 'hotel', parking_price: 20, lodging_ztl: true,
    }));
    assert.deepEqual(f.map((x) => [x.label, x.kind ?? '']), [
        ['Adresse', 'address'], ['Nächte', ''], ['Check-in', ''], ['Check-out', ''], ['Preis', ''],
        ['Buchungsnummer', 'ref'], ['Telefon', 'phone'], ['Link', 'link'], ['Parken', ''], ['ZTL', ''],
    ]);
    const v = Object.fromEntries(f.map((x) => [x.label, x.value]));
    assert.equal(v['Check-in'], 'ab 15:00');
    assert.equal(v['Check-out'], 'bis 10:00');
    assert.equal(v['Preis'], '240,00 € für 1 Nacht');
    assert.equal(v['Parken'], 'am Hotel, 20 €/Nacht');
    assert.equal(v['ZTL'], 'Kennzeichen noch nicht ans Hotel gemeldet');
});

test('Link kurz als Host', () => {
    assert.equal(linkText('https://www.uffizi.it/tickets?x=1'), 'uffizi.it');
    assert.equal(linkText('kein link'), 'kein link');
});
