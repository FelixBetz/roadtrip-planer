// Run with: npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { berlinDate, morningMessage, eveningMessage, parseSubscription, vapidKeyBytes, isExpired, testMessage, shouldAsk, parseLaterAt, ASK_AGAIN_DAYS, berlinInstant, dueReminders, bookingHash } from './push.js';
import { testTrip } from './testTrip.js';
import type { Booking } from './types.js';

let nextId = 100;
function booking(stopId: number, extra: Partial<Booking> = {}): Booking {
    return {
        id: nextId++, trip_id: 7, stop_id: stopId, day_offset: 0, planned_date: '',
        title: 'Uffizien', kind: 'museum', start_time: '', end_time: '', people: 0, price_cents: 0,
        booking_ref: '', url: '', notes: '', status: 'booked', address: '', lat: null, lon: null,
        created_by: null, updated_at: '',
        ...extra,
    };
}

// Ulm → Bozen (5.5., Hotel Laurin, 1 Ruhetag am 6.5.) → Verona (Zwischenziel) → Bologna (7.5.)
const base = () => ({ ...testTrip(), bookings: [] as Booking[], ticketBookingIds: null as Set<number> | null });

test('the day is the date in Germany, also around midnight and in summer', () => {
    assert.equal(berlinDate(new Date('2027-01-01T22:30:00Z')), '2027-01-01');
    assert.equal(berlinDate(new Date('2027-01-01T23:30:00Z')), '2027-01-02');
    assert.equal(berlinDate(new Date('2027-07-01T22:30:00Z')), '2027-07-02');
});

test('morning: route, driving time, lodging with check-in and the bookings of the day', () => {
    const t = base();
    t.bookings = [
        booking(12, { title: 'Ötzi-Museum', start_time: '17:30' }),
        booking(12, { title: 'Weinprobe', start_time: '16:00', kind: 'tour' }),
        booking(12, { title: 'Nur eine Idee', status: 'idea' }),
    ];
    const m = morningMessage(t, '2026-05-05')!;
    assert.equal(m.title, 'Italien 2026 · Tag 1');
    assert.equal(m.url, '/trip/7/today');
    assert.deepEqual(m.body.split('\n'), [
        'Ulm → Bozen · 320 km · 4:10 h Fahrt',
        'Unterkunft: Hotel Laurin, Check-in ab 15:00',
        '16:00 Weinprobe',
        '17:30 Ötzi-Museum',
    ]);
});

test('morning: a day with stopovers names them, a rest day says where', () => {
    const t = base();
    assert.deepEqual(morningMessage(t, '2026-05-07')!.body.split('\n'), ['Bozen → Bologna über Verona · 290 km · 2:53 h Fahrt']);
    t.bookings = [booking(12, { day_offset: 1, title: 'Seiser Alm', status: 'to_book' })];
    assert.deepEqual(morningMessage(t, '2026-05-06')!.body.split('\n'), ['Erkundungstag in Bozen', 'Seiser Alm (noch buchen)']);
});

test('morning: nothing outside the trip, without a start date or without a route', () => {
    const t = base();
    assert.equal(morningMessage(t, '2026-05-04'), null);
    assert.equal(morningMessage(t, '2026-05-08'), null);
    assert.equal(morningMessage({ ...t, trip: { ...t.trip, start_date: '' } }, '2026-05-05'), null);
    assert.deepEqual(morningMessage({ ...t, route: null }, '2026-05-05')!.body.split('\n')[0], 'Ulm → Bozen');
});

test('evening: what is still open for tomorrow', () => {
    const t = base();
    t.stops[1] = { ...t.stops[1], lodging_ztl: true };
    const open = booking(12, { title: 'Weinprobe', status: 'to_book', start_time: '10:00' });
    const noTicket = booking(12, { title: 'Ötzi-Museum', start_time: '14:00' });
    const withTicket = booking(12, { title: 'Seilbahn' });
    const dinner = booking(12, { title: 'Abendessen', kind: 'restaurant' });
    t.bookings = [open, noTicket, withTicket, dinner];
    t.ticketBookingIds = new Set([withTicket.id]);
    const m = eveningMessage(t, '2026-05-05')!;
    assert.equal(m.title, 'Italien 2026 · morgen noch offen');
    assert.equal(m.url, '/trip/7/today');
    assert.deepEqual(m.body.split('\n'), [
        'Kennzeichen ans Hotel in Bozen melden (ZTL)',
        'Weinprobe: noch buchen',
        'Ötzi-Museum: kein Ticket hinterlegt',
    ]);
});

test('evening: missing lodging and a booking whose day has moved', () => {
    const t = base();
    t.stops[1] = { ...t.stops[1], lodging_name: '', lodging_address: '' };
    t.bookings = [booking(12, { title: 'Ötzi-Museum', planned_date: '2026-05-04' })];
    assert.deepEqual(eveningMessage(t, '2026-05-05')!.body.split('\n'), [
        'Keine Unterkunft in Bozen',
        'Ötzi-Museum am 04.05. gebucht, laut Plan am 05.05.',
    ]);
});

test('evening: no message when nothing is open; the last stop needs no lodging', () => {
    const t = base();
    assert.equal(eveningMessage(t, '2026-05-05'), null);
    assert.equal(eveningMessage(t, '2026-05-07'), null);
    assert.equal(eveningMessage(t, '2026-05-09'), null);
    // ohne Blob-Speicher gibt es keine Tickets, also auch keinen Hinweis darauf
    t.bookings = [booking(12, { title: 'Ötzi-Museum' })];
    assert.equal(eveningMessage(t, '2026-05-05'), null);
});

test('test message', () => {
    assert.deepEqual(testMessage(), { title: 'Roadtrip-Planer', body: 'Testnachricht: Benachrichtigungen auf diesem Gerät funktionieren.', url: '/account', tag: 'test' });
});

test('a subscription needs an https endpoint and both keys', () => {
    const sub = { endpoint: 'https://push.example/abc', keys: { p256dh: 'BPk', auth: 'xyz' } };
    assert.deepEqual(parseSubscription(sub), { endpoint: 'https://push.example/abc', p256dh: 'BPk', auth: 'xyz' });
    assert.equal(parseSubscription({ ...sub, endpoint: 'http://push.example/abc' }), null);
    assert.equal(parseSubscription({ endpoint: sub.endpoint, keys: { p256dh: 'BPk' } }), null);
    assert.equal(parseSubscription(null), null);
    assert.equal(parseSubscription({ ...sub, endpoint: 'https://x/' + 'a'.repeat(2000) }), null);
});

test('the public key is decoded from base64url', () => {
    assert.deepEqual([...vapidKeyBytes('AQID_-8')], [1, 2, 3, 255, 239]);
});

test('404 and 410 mean the subscription is gone', () => {
    assert.equal(isExpired(404), true);
    assert.equal(isExpired(410), true);
    assert.equal(isExpired(500), false);
    assert.equal(isExpired(undefined), false);
});

test('the app asks only where push works, nothing is set up yet and not too soon after „Später“', () => {
    const now = new Date('2027-01-02T08:00:00Z').getTime();
    const ok = { supported: true, ios: false, standalone: false, permission: 'default' as const, subscribed: false, laterAt: null, now };
    assert.equal(shouldAsk(ok), true);
    assert.equal(shouldAsk({ ...ok, supported: false }), false);
    assert.equal(shouldAsk({ ...ok, subscribed: true }), false);
    assert.equal(shouldAsk({ ...ok, permission: 'denied' }), false);
    // erlaubt, aber kein Abo (z.B. nach dem Ausschalten in einem anderen Konto): wieder fragen
    assert.equal(shouldAsk({ ...ok, permission: 'granted' }), true);
    // am iPhone nur in der installierten App
    assert.equal(shouldAsk({ ...ok, ios: true }), false);
    assert.equal(shouldAsk({ ...ok, ios: true, standalone: true }), true);
    // „Später“: frühestens nach ASK_AGAIN_DAYS wieder
    assert.equal(shouldAsk({ ...ok, laterAt: now - (ASK_AGAIN_DAYS * 24 - 1) * 3600_000 }), false);
    assert.equal(shouldAsk({ ...ok, laterAt: now - ASK_AGAIN_DAYS * 24 * 3600_000 }), true);
    assert.equal(parseLaterAt('kaputt'), null);
    assert.equal(parseLaterAt(String(now)), now);
    assert.equal(parseLaterAt(null), null);
});

test('Berlin wall time to an instant, in winter, in summer and across the switch', () => {
    assert.equal(new Date(berlinInstant('2027-01-02', '15:00')).toISOString(), '2027-01-02T14:00:00.000Z');
    assert.equal(new Date(berlinInstant('2027-07-02', '15:00')).toISOString(), '2027-07-02T13:00:00.000Z');
    assert.equal(new Date(berlinInstant('2027-03-28', '12:00')).toISOString(), '2027-03-28T10:00:00.000Z');
    assert.equal(new Date(berlinInstant('2027-10-31', '00:30')).toISOString(), '2027-10-30T22:30:00.000Z');
});

test('reminders: two hours before booked bookings with a time, once per cron window', () => {
    const t = base();
    const museum = booking(12, { title: 'Ötzi-Museum', start_time: '17:30', address: 'Museumstraße 43, Bozen' });
    const dinner = booking(12, { title: 'Abendessen', kind: 'restaurant', start_time: '17:30' });
    const open = booking(12, { title: 'Weinprobe', start_time: '17:30', status: 'to_book' });
    const noTime = booking(12, { title: 'Seilbahn' });
    t.bookings = [museum, dinner, open, noTime];
    t.ticketBookingIds = new Set([museum.id, dinner.id]);
    const at = (iso: string) => dueReminders(t, Date.parse(iso));
    // 17:30 MESZ am 5.5. = 15:30 UTC, Erinnerung um 13:30 UTC: der Lauf in [13:30, 13:35) schickt sie
    assert.equal(at('2026-05-05T13:29:00Z').length, 0);
    const due = at('2026-05-05T13:32:00Z');
    assert.deepEqual(due, [
        { title: 'In 2 Stunden: Ötzi-Museum', body: '17:30 Uhr · Museumstraße 43, Bozen\nTicket öffnen', url: `/trip/7/bookings#ticket-${museum.id}`, tag: `booking-${museum.id}` },
        { title: 'In 2 Stunden: Abendessen', body: '17:30 Uhr · Bozen', url: `/trip/7/bookings#booking-${dinner.id}`, tag: `booking-${dinner.id}` },
    ]);
    assert.equal(at('2026-05-05T13:30:00Z').length, 2);
    assert.equal(at('2026-05-05T13:35:00Z').length, 0);
});

test('reminders follow the booked date, and nothing without a start date', () => {
    const t = base();
    const moved = booking(12, { title: 'Ötzi-Museum', start_time: '10:00', planned_date: '2026-05-06' });
    t.bookings = [moved];
    assert.equal(dueReminders(t, Date.parse('2026-05-05T06:00:00Z')).length, 0);
    assert.equal(dueReminders(t, Date.parse('2026-05-06T06:00:00Z')).length, 1);
    assert.equal(dueReminders({ ...t, trip: { ...t.trip, start_date: '' }, bookings: [{ ...moved, planned_date: '' }] }, Date.parse('2026-05-06T06:00:00Z')).length, 0);
});

test('the bookings page opens a booking or its ticket from the address', () => {
    assert.deepEqual(bookingHash('#booking-12'), { id: 12, ticket: false });
    assert.deepEqual(bookingHash('#ticket-12'), { id: 12, ticket: true });
    assert.equal(bookingHash('#lodging-12'), null);
    assert.equal(bookingHash(''), null);
});
