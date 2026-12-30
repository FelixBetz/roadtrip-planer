// Run with: npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { berlinDate, morningMessage, eveningMessage, parseSubscription, vapidKeyBytes, isExpired, testMessage, shouldAsk, parseLaterAt, ASK_AGAIN_DAYS } from './push.js';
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
