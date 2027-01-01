// Run with: npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildPlan } from './plan.js';
import { testTrip } from './testTrip.js';
import {
    detailHours, fmtHour, fmtWeather, hourAt, hourTitle, openMeteoUrl, parseOpenMeteo, placeKey, uniquePlaces,
    weatherAsks, weatherByDay, weatherLabel, weatherTitle, type HourWeather,
} from './weather.js';

// Ulm → Bozen (Fahrtag 1, Ruhetag 2) → Verona (Zwischenziel, 2 h) → Bologna (Fahrtag 3)
const { trip, stops, route } = testTrip('2026-05-05');
const plan = buildPlan(stops, route, trip.start_date);

test('each day asks for its start, stops on the way and destination, a rest day for its place', () => {
    const asks = weatherAsks(plan, '2026-05-01');
    assert.deepEqual(asks.map((a) => [a.dayNumber, a.date, a.places.map((p) => `${p.role}:${p.name}`)]), [
        [1, '2026-05-05', ['start:Ulm', 'ziel:Bozen']],
        [2, '2026-05-06', ['ort:Bozen']],
        [3, '2026-05-07', ['start:Bozen', 'poi:Verona', 'ziel:Bologna']],
    ]);
    assert.equal(asks[1].places[0].key, '46.50,11.35');
    assert.deepEqual(uniquePlaces(asks), ['48.40,9.99', '46.50,11.35', '45.44,10.99', '44.49,11.34']);
    assert.ok(asks.every((a) => a.places.every((p) => p.at === null)), 'ohne Abfahrt keine Uhrzeit');
});

test('with a departure time every place gets the time you are there', () => {
    const s = stops.map((x) => (x.name === 'Bozen' ? { ...x, depart_time: '09:00', break_minutes: 30 } : x));
    const day = weatherAsks(buildPlan(s, route, trip.start_date), '2026-05-01').find((a) => a.dayNumber === 3)!;
    // 09:00 + 1:30 h bis Verona; Ziel: + 2 h Aufenthalt + 1:23 h + 30 min Pause, auf 5 min gerundet
    assert.deepEqual(day.places.map((p) => p.at), [540, 630, 865]);
});

test('only days from today up to 15 days ahead are asked', () => {
    assert.deepEqual(weatherAsks(plan, '2026-05-06').map((a) => a.dayNumber), [2, 3]);
    assert.deepEqual(weatherAsks(plan, '2026-04-20').map((a) => a.dayNumber), [1]); // bis 5. Mai (heute + 15)
    assert.deepEqual(weatherAsks(plan, '2026-04-19'), []);
    assert.deepEqual(weatherAsks(buildPlan(stops, route, ''), '2026-05-01'), []);
});

const answer = (dates: string[], extra: Record<string, unknown[]> = {}) => ({
    daily: {
        time: dates, weather_code: dates.map(() => 61), temperature_2m_max: dates.map(() => 18.4),
        temperature_2m_min: dates.map(() => 10.6), precipitation_probability_max: dates.map(() => 70), ...extra,
    },
    hourly: {
        time: dates.flatMap((d) => [`${d}T09:00`, `${d}T12:00`]),
        weather_code: dates.flatMap(() => [2, 80]), temperature_2m: dates.flatMap(() => [12.2, 16.6]),
        precipitation_probability: dates.flatMap(() => [10, null]),
    },
});

test('Open-Meteo answers for one or several places are read, days and hours', () => {
    const [one] = parseOpenMeteo(answer(['2026-05-05']), 1);
    assert.deepEqual(one.days, { '2026-05-05': { code: 61, max: 18, min: 11, rain: 70 } });
    assert.deepEqual(one.hours['2026-05-05'], [
        { hour: 9, code: 2, temp: 12, rain: 10 }, { hour: 12, code: 80, temp: 17, rain: null },
    ]);
    const two = parseOpenMeteo([answer(['2026-05-05']), answer(['2026-05-07'], { precipitation_probability_max: [null] })], 2);
    assert.equal(two.length, 2);
    assert.equal(two[1].days['2026-05-07'].rain, null);
});

test('missing or broken values are skipped, not shown as 0°', () => {
    const w = parseOpenMeteo(answer(['2026-05-05', '2026-05-06'], { temperature_2m_max: [null, 20] }), 1)[0];
    assert.deepEqual(Object.keys(w.days), ['2026-05-06']);
    assert.deepEqual(parseOpenMeteo(null, 2), [{ days: {}, hours: {} }, { days: {}, hours: {} }]);
    assert.deepEqual(parseOpenMeteo({ error: true, reason: 'x' }, 1), [{ days: {}, hours: {} }]);
});

test('the answer is spread over the days and places', () => {
    const asks = weatherAsks(plan, '2026-05-01');
    const bozen = placeKey(46.4983, 11.3548);
    const places = {
        [bozen]: {
            days: { '2026-05-05': { code: 0, max: 24, min: 12, rain: 0 }, '2026-05-06': { code: 3, max: 20, min: 11, rain: 30 } },
            hours: { '2026-05-06': [{ hour: 9, code: 3, temp: 14, rain: 20 }] },
        },
    };
    const w = weatherByDay(asks, places);
    assert.deepEqual([...w.keys()], [1, 2]); // für den 7. Mai gibt es nichts
    assert.equal(w.get(2)!.main!.code, 3);
    assert.equal(w.get(2)!.places[0].hours.length, 1);
    assert.equal(w.get(1)!.main!.max, 24);
});

const hours: HourWeather[] = Array.from({ length: 24 }, (_, h) => ({ hour: h, code: 0, temp: h, rain: null }));

test('the hour you are there is picked and added to the hour view', () => {
    assert.equal(hourAt(hours, 10 * 60 + 40)!.hour, 11);
    assert.equal(hourAt(hours, 10 * 60 + 20)!.hour, 10);
    assert.equal(hourAt(hours, null), null);
    assert.equal(hourAt(hours, 24 * 60 + 30), null); // nächster Tag
    assert.deepEqual(detailHours(hours, null).map((h) => h.hour), [6, 9, 12, 15, 18, 21]);
    assert.deepEqual(detailHours(hours, 10 * 60 + 40).map((h) => h.hour), [6, 9, 11, 12, 15, 18, 21]);
    assert.deepEqual(detailHours(hours, 12 * 60).map((h) => h.hour), [6, 9, 12, 15, 18, 21]);
});

test('weather reads briefly, rain only from 20 %', () => {
    assert.equal(fmtWeather({ code: 0, max: 24, min: 14, rain: 10 }), '☀️ 24° / 14°');
    assert.equal(fmtWeather({ code: 63, max: 18, min: 11, rain: 70 }), '🌧️ 18° / 11° · 💧 70 %');
    assert.equal(fmtHour({ hour: 11, code: 2, temp: 9, rain: 40 }), '⛅ 9° · 💧 40 %');
    assert.equal(weatherLabel(95).text, 'Gewitter');
    assert.equal(weatherLabel(81).text, 'Regenschauer');
    assert.equal(weatherTitle({ code: 63, max: 18, min: 11, rain: 70 }, 'Bologna'),
        'Bologna: Regen, 11 bis 18 °C, Regenwahrscheinlichkeit 70 % (Vorhersage: Open-Meteo)');
    assert.equal(hourTitle({ hour: 11, code: 2, temp: 9, rain: 10 }, 'Verona'),
        'Verona um 11 Uhr: teils bewölkt, 9 °C, Regenwahrscheinlichkeit 10 % (Vorhersage: Open-Meteo)');
});

test('one Open-Meteo request asks for all places, days and hours', () => {
    const u = new URL(openMeteoUrl(['46.50,11.35', '44.49,11.34']));
    assert.equal(u.host, 'api.open-meteo.com');
    assert.equal(u.searchParams.get('latitude'), '46.50,44.49');
    assert.equal(u.searchParams.get('longitude'), '11.35,11.34');
    assert.equal(u.searchParams.get('forecast_days'), '16');
    assert.match(u.searchParams.get('hourly')!, /temperature_2m/);
});
