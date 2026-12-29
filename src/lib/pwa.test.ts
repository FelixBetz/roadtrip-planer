// Run with: npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { classify, isCacheablePage, isCompleteData, refreshesAfterWrite, isPersonal, TICKETS_CACHE, ticketUrl, staleTickets } from './pwa.js';

const u = (path: string) => new URL(path, 'https://app.example');
const ORIGIN = 'https://app.example';

test('requests are sorted into what the service worker does with them', () => {
    assert.equal(classify('GET', 'navigate', u('/trip/5'), ORIGIN), 'page');
    assert.equal(classify('GET', 'cors', u('/trip/5/__data.json?x-sveltekit-invalidated=01'), ORIGIN), 'data');
    assert.equal(classify('GET', 'no-cors', u('https://tile.openstreetmap.org/12/2177/1420.png'), ORIGIN), 'tile');
    assert.equal(classify('PATCH', 'cors', u('/api/trips/5/stops/7'), ORIGIN), 'write');
    assert.equal(classify('POST', 'navigate', u('/logout'), ORIGIN), 'write');
    // API reads, polling and the version check always go to the network
    assert.equal(classify('GET', 'cors', u('/api/trips/5?v=12'), ORIGIN), null);
    assert.equal(classify('GET', 'cors', u('/_app/version.json'), ORIGIN), null);
    // Downloads (Kalender, GPX) immer frisch, nie als Seite aufheben
    assert.equal(classify('GET', 'navigate', u('/trip/5/export/calendar.ics'), ORIGIN), null);
    assert.equal(classify('GET', 'navigate', u('/trip/5/export/route.gpx'), ORIGIN), null);
    assert.equal(classify('GET', 'cors', u('https://api.example/x'), ORIGIN), null);
});

test('only real pages of a logged-in user are kept', () => {
    const ok = { ok: true, status: 200, redirected: false };
    assert.equal(isCacheablePage(ok, '/trip/5'), true);
    assert.equal(isCacheablePage({ ...ok, redirected: true }, '/trip/5'), false); // e.g. sent to /login
    assert.equal(isCacheablePage({ ...ok, ok: false, status: 500 }, '/trip/5'), false);
    assert.equal(isCacheablePage(ok, '/login'), false);
    assert.equal(isCacheablePage(ok, '/register'), false);
});

test('page data is kept only with the page itself, never a redirect or a partial reload', () => {
    assert.equal(isCompleteData('{"type":"data","nodes":[null,{"type":"data","data":[{}],"uses":{}}]}'), true);
    // switching pages: the layout is unchanged ("skip"), the page comes along; fine to replay later
    assert.equal(isCompleteData('{"type":"data","nodes":[{"type":"skip"},{"type":"data","data":[{}]}]}'), true);
    // reloading the same page after a change: only parts come along
    assert.equal(isCompleteData('{"type":"data","nodes":[{"type":"data","data":[{}]},{"type":"skip"}]}'), false);
    assert.equal(isCompleteData('{"type":"redirect","location":"/login"}'), false);
    assert.equal(isCompleteData('{"type":"data","nodes":[null,{"type":"error","error":{}}]}'), false);
    assert.equal(isCompleteData('not json'), false);
});

test('a saved change refreshes the stored pages of that trip and the trip list', () => {
    assert.equal(refreshesAfterWrite('/api/trips/5/stops/7', '/trip/5'), true);
    assert.equal(refreshesAfterWrite('/api/trips/5/stops/7', '/trip/5/summary/__data.json'), true);
    assert.equal(refreshesAfterWrite('/trip/5/costs', '/trip/5/costs'), true);
    assert.equal(refreshesAfterWrite('/api/trips/5', '/'), true);
    assert.equal(refreshesAfterWrite('/api/trips/5', '/trip/51'), false);
    assert.equal(refreshesAfterWrite('/api/trips/5', '/trip/6'), false);
    assert.equal(refreshesAfterWrite('/api/geocode', '/trip/5'), false);
});

test('every cache except the app files holds personal data', () => {
    assert.equal(isPersonal('pages-123'), true);
    assert.equal(isPersonal('tiles-v1'), true);
    assert.equal(isPersonal('app-123'), false);
});

test('Tickets: eigener Cache, der beim Abmelden mit geleert wird; nur die Adresse eines Tickets', () => {
    assert.equal(classify('GET', 'navigate', u('/api/trips/5/files/12'), ORIGIN), 'ticket');
    assert.equal(classify('GET', 'cors', u('/api/trips/5/files/12'), ORIGIN), 'ticket');
    assert.equal(classify('DELETE', 'cors', u('/api/trips/5/files/12'), ORIGIN), 'write');
    assert.equal(classify('GET', 'cors', u('/api/trips/5/files/12/x'), ORIGIN), null);
    assert.equal(isPersonal(TICKETS_CACHE), true);
    assert.equal(ticketUrl(5, 12), '/api/trips/5/files/12');
});

test('Tickets einer Reise, die es nicht mehr gibt, fliegen aus dem Cache', () => {
    const cached = ['https://app.example/api/trips/5/files/1', 'https://app.example/api/trips/5/files/2', 'https://app.example/api/trips/6/files/3'];
    assert.deepEqual(staleTickets(cached, 5, [2, 4]), ['https://app.example/api/trips/5/files/1']);
});
