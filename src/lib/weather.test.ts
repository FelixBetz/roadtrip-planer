// Run with: npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildPlan } from './plan.js';
import { testTrip } from './testTrip.js';
import { fmtWeather, openMeteoUrl, parseOpenMeteo, placeKey, uniquePlaces, weatherAsks, weatherByDay, weatherLabel, weatherTitle } from './weather.js';

// Ulm → Bozen (Fahrtag 1, Ruhetag 2) → Verona (Zwischenziel) → Bologna (Fahrtag 3)
const { trip, stops, route } = testTrip('2026-05-05');
const plan = buildPlan(stops, route, trip.start_date);

test('each day asks for the weather at its destination or rest place', () => {
    const asks = weatherAsks(plan, '2026-05-01');
    assert.deepEqual(asks.map((a) => [a.dayNumber, a.date, a.name]), [
        [1, '2026-05-05', 'Bozen'], [2, '2026-05-06', 'Bozen'], [3, '2026-05-07', 'Bologna'],
    ]);
    assert.equal(asks[0].key, '46.50,11.35');
    assert.deepEqual(uniquePlaces(asks), ['46.50,11.35', '44.49,11.34']);
});

test('only days from today up to 15 days ahead are asked', () => {
    assert.deepEqual(weatherAsks(plan, '2026-05-06').map((a) => a.dayNumber), [2, 3]);
    assert.deepEqual(weatherAsks(plan, '2026-04-20').map((a) => a.dayNumber), [1]); // bis 5. Mai (heute + 15)
    assert.deepEqual(weatherAsks(plan, '2026-04-19'), []);
    assert.deepEqual(weatherAsks(buildPlan(stops, route, ''), '2026-05-01'), []);
});

const daily = (time: string[], extra: Record<string, unknown[]> = {}) => ({
    daily: {
        time, weather_code: time.map(() => 61), temperature_2m_max: time.map(() => 18.4),
        temperature_2m_min: time.map(() => 10.6), precipitation_probability_max: time.map(() => 70), ...extra,
    },
});

test('Open-Meteo answers for one or several places are read', () => {
    const one = parseOpenMeteo(daily(['2026-05-05']), 1);
    assert.deepEqual(one, [{ '2026-05-05': { code: 61, max: 18, min: 11, rain: 70 } }]);
    const two = parseOpenMeteo([daily(['2026-05-05']), daily(['2026-05-07'], { precipitation_probability_max: [null] })], 2);
    assert.equal(two.length, 2);
    assert.equal(two[1]['2026-05-07'].rain, null);
});

test('missing or broken values are skipped, not shown as 0°', () => {
    const w = parseOpenMeteo(daily(['2026-05-05', '2026-05-06'], { temperature_2m_max: [null, 20] }), 1)[0];
    assert.deepEqual(Object.keys(w), ['2026-05-06']);
    assert.deepEqual(parseOpenMeteo(null, 2), [{}, {}]);
    assert.deepEqual(parseOpenMeteo({ error: true, reason: 'x' }, 1), [{}]);
});

test('the answer is spread over the days', () => {
    const asks = weatherAsks(plan, '2026-05-01');
    const places = {
        [placeKey(46.4983, 11.3548)]: { '2026-05-05': { code: 0, max: 24, min: 12, rain: 0 }, '2026-05-06': { code: 3, max: 20, min: 11, rain: 30 } },
    };
    const w = weatherByDay(asks, places);
    assert.deepEqual([...w.keys()], [1, 2]);
    assert.equal(w.get(2)!.code, 3);
});

test('weather reads briefly, rain only from 20 %', () => {
    assert.equal(fmtWeather({ code: 0, max: 24, min: 14, rain: 10 }), '☀️ 24° / 14°');
    assert.equal(fmtWeather({ code: 63, max: 18, min: 11, rain: 70 }), '🌧️ 18° / 11° · 💧 70 %');
    assert.equal(weatherLabel(95).text, 'Gewitter');
    assert.equal(weatherLabel(81).text, 'Regenschauer');
    assert.equal(weatherTitle({ code: 63, max: 18, min: 11, rain: 70 }, 'Bologna'),
        'Bologna: Regen, 11 bis 18 °C, Regenwahrscheinlichkeit 70 % (Vorhersage: Open-Meteo)');
});

test('one Open-Meteo request asks for all places', () => {
    const u = new URL(openMeteoUrl(['46.50,11.35', '44.49,11.34']));
    assert.equal(u.host, 'api.open-meteo.com');
    assert.equal(u.searchParams.get('latitude'), '46.50,44.49');
    assert.equal(u.searchParams.get('longitude'), '11.35,11.34');
    assert.equal(u.searchParams.get('forecast_days'), '16');
});
