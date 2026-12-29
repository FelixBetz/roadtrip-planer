// Run with: npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildIcs, icsEscape, foldLine } from './ics.js';
import { testTrip } from './testTrip.js';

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
