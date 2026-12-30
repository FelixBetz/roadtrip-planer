// Run with: npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildIcs, icsEscape, foldLine } from './ics.js';
import { testTrip } from './testTrip.js';
import type { Booking } from './types.js';

const NOW = new Date('2026-12-29T14:00:00Z');
/** Gefaltete Zeilen wieder zusammensetzen und in Termine zerlegen */
function events(ics: string): Record<string, string>[] {
    const lines = ics.replace(/\r\n /g, '').split('\r\n');
    const out: Record<string, string>[] = [];
    let cur: Record<string, string> | null = null;
    for (const l of lines) {
        if (l === 'BEGIN:VEVENT') cur = {};
        else if (l === 'END:VEVENT') { out.push(cur!); cur = null; }
        else if (cur) { const i = l.indexOf(':'); cur[l.slice(0, i)] = l.slice(i + 1); }
    }
    return out;
}

test('a calendar with CRLF line ends, no line longer than 75 octets', () => {
    const { trip, stops, route } = testTrip();
    const ics = buildIcs(trip, stops, route, NOW)!;
    assert.ok(ics.startsWith('BEGIN:VCALENDAR\r\nVERSION:2.0\r\nPRODID:-//roadtrip-planer//DE\r\n'));
    assert.ok(ics.endsWith('END:VCALENDAR\r\n'));
    assert.doesNotMatch(ics.replace(/\r\n/g, ''), /\n/);
    for (const l of ics.split('\r\n')) assert.ok(Buffer.byteLength(l) <= 75, l);
});

test('all-day events for driving and rest days, timed check-in and check-out', () => {
    const { trip, stops, route } = testTrip();
    const ev = events(buildIcs(trip, stops, route, NOW)!);
    assert.deepEqual(ev.map((e) => e.SUMMARY), [
        'Tag 1: Ulm → Bozen\\, 320 km\\, 4:10 h',
        'Check-in Hotel Laurin',
        'Tag 2: Erkundungstag in Bozen',
        'Check-out Hotel Laurin',
        'Tag 3: Bozen → Bologna\\, 290 km\\, 2:53 h',
    ]);
    assert.equal(ev[0]['DTSTART;VALUE=DATE'], '20260505');
    assert.equal(ev[0]['DTEND;VALUE=DATE'], '20260506');
    assert.equal(ev[0].LOCATION, 'Laurinstraße 4\\, 39100 Bozen');
    assert.equal(ev[1].DTSTART, '20260505T150000'); // Ortszeit ohne Zeitzone (floating)
    assert.equal(ev[1].DTEND, '20260505T153000');
    assert.equal(ev[2]['DTSTART;VALUE=DATE'], '20260506');
    assert.equal(ev[2].DESCRIPTION, 'Seiser Alm');
    assert.equal(ev[3].DTSTART, '20260507T100000');
    assert.equal(ev[4]['DTSTART;VALUE=DATE'], '20260507');
    assert.equal(ev[4].LOCATION, 'Bologna');
    assert.equal(ev[4].DESCRIPTION, 'Zwischenziel: Verona (2:00 h Aufenthalt) – Arena\\; Tickets <online> & vorab');
});

test('stable UIDs, so importing again updates instead of duplicating', () => {
    const { trip, stops, route } = testTrip();
    const a = events(buildIcs(trip, stops, route, NOW)!).map((e) => e.UID);
    const b = events(buildIcs(trip, stops, route, new Date('2027-01-02T08:00:00Z'))!).map((e) => e.UID);
    assert.deepEqual(a, b);
    assert.equal(new Set(a).size, a.length);
    assert.deepEqual(a, [
        '7-12-drive@roadtrip-planer', '7-12-checkin@roadtrip-planer', '7-12-rest1@roadtrip-planer',
        '7-12-checkout@roadtrip-planer', '7-14-drive@roadtrip-planer',
    ]);
});

test('without a start date there is no calendar', () => {
    const { trip, stops, route } = testTrip('');
    assert.equal(buildIcs(trip, stops, route, NOW), null);
});

test('escaping and folding follow RFC 5545', () => {
    assert.equal(icsEscape('a,b;c\\d\ne'), 'a\\,b\\;c\\\\d\\ne');
    const long = 'DESCRIPTION:' + 'ä'.repeat(50);
    const folded = foldLine(long);
    for (const l of folded.split('\r\n')) assert.ok(Buffer.byteLength(l) <= 75);
    assert.equal(folded.replace(/\r\n /g, ''), long); // kein Zeichen zerschnitten
});

function booking(id: number, extra: Partial<Booking>): Booking {
    return {
        id, trip_id: 7, stop_id: 12, day_offset: 1, planned_date: '', title: 'Seilbahn', kind: 'tour',
        start_time: '', end_time: '', people: 0, price_cents: 0, booking_ref: '', url: '', notes: '',
        status: 'booked', address: '', lat: null, lon: null, created_by: null, updated_at: '',
        ...extra,
    };
}

test('booked bookings as events: with times, only a start (one hour), all day', () => {
    const { trip, stops, route } = testTrip();
    const ev = events(buildIcs(trip, stops, route, NOW, [
        booking(1, { title: 'Ötzi-Museum', start_time: '10:00', end_time: '11:30', address: 'Museumstraße 43, Bozen',
            booking_ref: 'OTZ-1', people: 2, url: 'https://iceman.it/tickets', notes: 'Audioguide' }),
        booking(2, { title: 'Abendessen', day_offset: 0, start_time: '19:30' }),
        booking(3, { title: 'Seiser Alm', day_offset: 1 }),
    ])!).filter((e) => e.UID.includes('booking'));
    assert.deepEqual(ev.map((e) => e.UID), ['7-booking-1@roadtrip-planer', '7-booking-2@roadtrip-planer', '7-booking-3@roadtrip-planer']);
    assert.equal(ev[0].SUMMARY, 'Ötzi-Museum');
    assert.equal(ev[0].DTSTART, '20260506T100000');
    assert.equal(ev[0].DTEND, '20260506T113000');
    assert.equal(ev[0].LOCATION, 'Museumstraße 43\\, Bozen');
    assert.equal(ev[0].DESCRIPTION, 'Buchungsnummer: OTZ-1\\n2 Personen\\nhttps://iceman.it/tickets\\nAudioguide');
    assert.equal(ev[0].URL, 'https://iceman.it/tickets');
    assert.equal(ev[1].DTSTART, '20260505T193000');
    assert.equal(ev[1].DTEND, '20260505T203000');
    assert.equal(ev[1].LOCATION, 'Bozen');
    assert.equal(ev[1].URL, undefined);
    assert.equal(ev[2]['DTSTART;VALUE=DATE'], '20260506');
    assert.equal(ev[2]['DTEND;VALUE=DATE'], '20260507');
});

test('bookings that are not booked or whose day is gone are left out', () => {
    const { trip, stops, route } = testTrip();
    const ev = events(buildIcs(trip, stops, route, NOW, [
        booking(1, { status: 'idea' }),
        booking(2, { status: 'to_book' }),
        booking(3, { day_offset: 4 }),
        booking(4, { stop_id: 99 }),
    ])!);
    assert.equal(ev.filter((e) => e.UID.includes('booking')).length, 0);
});

test('a late booking without end does not run past midnight', () => {
    const { trip, stops, route } = testTrip();
    const [e] = events(buildIcs(trip, stops, route, NOW, [booking(1, { start_time: '23:30' })])!).filter((x) => x.UID.includes('booking'));
    assert.equal(e.DTEND, '20260506T235900');
});

test('parking and ZTL state are in the day and check-in descriptions', () => {
    const { trip, stops, route } = testTrip();
    stops[1] = { ...stops[1], parking_kind: 'public', parking_price: 18, lodging_ztl: true };
    const ev = events(buildIcs(trip, stops, route, NOW)!);
    assert.match(ev[0].DESCRIPTION, /Parken: öffentlich in der Nähe\\, 18 €\/Nacht\\nZTL: Kennzeichen noch nicht ans Hotel gemeldet/);
    assert.match(ev[1].DESCRIPTION, /Parken: öffentlich/);
});

test('calendar feed without refs: no booking numbers or booking links, refresh hint in the header', () => {
    const { trip, stops, route } = testTrip();
    const bozen = stops.find((s) => s.name === 'Bozen')!;
    Object.assign(bozen, { lodging_booking_ref: 'HL-77', lodging_phone: '+39 0471 311000' });
    const list = [booking(1, { title: 'Ötzi-Museum', start_time: '10:00', booking_ref: 'OTZ-1', url: 'https://iceman.it/t/abc', notes: 'Audioguide' })];
    const ics = buildIcs(trip, stops, route, NOW, list, { refs: false, refreshHours: 4 })!;
    assert.doesNotMatch(ics, /OTZ-1|HL-77|iceman/);
    assert.match(ics, /\r\nREFRESH-INTERVAL;VALUE=DURATION:PT4H\r\nX-PUBLISHED-TTL:PT4H\r\n/);
    const ev = events(ics);
    assert.equal(ev.find((e) => e.SUMMARY === 'Ötzi-Museum')!.DESCRIPTION, 'Audioguide');
    assert.equal(ev.find((e) => e.SUMMARY === 'Check-in Hotel Laurin')!.DESCRIPTION, 'Telefon: +39 0471 311000');
    // mit refs (wie beim Download) sind sie dabei
    assert.match(buildIcs(trip, stops, route, NOW, list, { refs: true })!, /HL-77/);
    assert.doesNotMatch(buildIcs(trip, stops, route, NOW, list)!, /REFRESH-INTERVAL/);
});

test('calendar feed with a time zone: timed events carry TZID, the calendar a VTIMEZONE', () => {
    // Google reads floating times in a subscribed calendar as UTC: 09:00 showed as 10:00 in Germany
    const { trip, stops, route } = testTrip();
    const list = [booking(1, { start_time: '09:00' })];
    const ics = buildIcs(trip, stops, route, NOW, list, { timeZone: 'Europe/Berlin' })!;
    assert.match(ics, /\r\nX-WR-TIMEZONE:Europe\/Berlin\r\n/);
    assert.match(ics, /\r\nBEGIN:VTIMEZONE\r\nTZID:Europe\/Berlin\r\n[\s\S]*TZOFFSETTO:\+0200[\s\S]*TZOFFSETTO:\+0100[\s\S]*END:VTIMEZONE\r\n/);
    const ev = events(ics);
    const b = ev.find((e) => e.UID.includes('booking'))!;
    assert.equal(b['DTSTART;TZID=Europe/Berlin'], '20260506T090000');
    assert.equal(b['DTEND;TZID=Europe/Berlin'], '20260506T100000');
    assert.equal(ev[1]['DTSTART;TZID=Europe/Berlin'], '20260505T150000');
    assert.equal(ev[2]['DTSTART;VALUE=DATE'], '20260506'); // all-day stays a date
    // the download stays floating
    assert.doesNotMatch(buildIcs(trip, stops, route, NOW, list)!, /TZID|VTIMEZONE/);
});
