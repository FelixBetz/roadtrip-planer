// Run with: npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildGpx, xmlEscape } from './gpx.js';
import { testTrip, stop } from './testTrip.js';

const count = (s: string, re: RegExp) => (s.match(re) ?? []).length;

test('the route is one track with one segment per driving day', () => {
    const { trip, stops, route } = testTrip();
    const gpx = buildGpx(trip, stops, route);
    assert.match(gpx, /^<\?xml version="1.0" encoding="UTF-8"\?>\n<gpx version="1.1" creator="roadtrip-planer" xmlns="http:\/\/www.topografix.com\/GPX\/1\/1">/);
    assert.equal(count(gpx, /<trk>/g), 1);
    assert.equal(count(gpx, /<trkseg>/g), 2);
    // Tag 2 (Bozen → Verona → Bologna): zwei Abschnitte, der gemeinsame Punkt in Verona nur einmal
    const day2 = gpx.split('<trkseg>')[2];
    assert.equal(count(day2, /<trkpt /g), 3);
    assert.match(gpx, /<trkpt lat="46.499000" lon="11.353000"\/>/);
});

test('waypoints for stage and intermediate stops, lodging coordinates for a stage with lodging, no via points', () => {
    const { trip, stops, route } = testTrip();
    const gpx = buildGpx(trip, [...stops.slice(0, 3), stop(99, 'Umweg', 'via', 45, 11), stops[3]], {
        ...route, legs: [...route.legs.slice(0, 2), { coords: [], distance: 0, duration: 0 }, route.legs[2]],
    });
    assert.equal(count(gpx, /<wpt /g), 4);
    assert.doesNotMatch(gpx, /Umweg/);
    assert.match(gpx, /<wpt lat="46.499000" lon="11.353000"><name>Bozen<\/name><desc>Hotel Laurin, Laurinstraße 4, 39100 Bozen\nParken im Hof<\/desc><\/wpt>/);
});

test('text is escaped for XML', () => {
    assert.equal(xmlEscape(`a < b & "c" 'd' >`), 'a &lt; b &amp; &quot;c&quot; &apos;d&apos; &gt;');
    const { trip, stops, route } = testTrip();
    const gpx = buildGpx({ ...trip, name: 'Rom & Co <2026>' }, stops, route);
    assert.match(gpx, /<name>Rom &amp; Co &lt;2026&gt;<\/name>/);
    assert.match(gpx, /Arena; Tickets &lt;online&gt; &amp; vorab/);
});

test('a single driving day: only its track and its stops', () => {
    const { trip, stops, route } = testTrip();
    const gpx = buildGpx(trip, stops, route, 3); // Tag 3 = zweiter Fahrtag (Tag 2 ist Ruhetag)
    assert.equal(count(gpx, /<trkseg>/g), 1);
    assert.deepEqual([...gpx.matchAll(/<wpt [^>]*><name>([^<]*)/g)].map((m) => m[1]), ['Bozen', 'Verona', 'Bologna']);
    assert.match(gpx, /<trk><name>Italien 2026 – Tag 3: Bozen → Bologna<\/name>/);
});

test('without a route there are waypoints but no track', () => {
    const { trip, stops } = testTrip();
    const gpx = buildGpx(trip, stops, null);
    assert.equal(count(gpx, /<wpt /g), 4);
    assert.doesNotMatch(gpx, /<trk>/);
});
