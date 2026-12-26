// Run with: npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { routePoint, lodgingCoord, distanceKm } from './lodging.js';

const town = { kind: 'stage' as const, lat: 46.4983, lon: 11.3548, lodging_lat: null, lodging_lon: null };

test('without lodging coordinates the route uses the place itself', () => {
    assert.deepEqual(routePoint(town), { lat: 46.4983, lon: 11.3548 });
});

test('with lodging coordinates the route ends and starts at the lodging', () => {
    assert.deepEqual(routePoint({ ...town, lodging_lat: 46.51, lodging_lon: 11.33 }), { lat: 46.51, lon: 11.33 });
});

test('lodging coordinates only count for stage stops', () => {
    assert.deepEqual(routePoint({ ...town, kind: 'poi', lodging_lat: 46.51, lodging_lon: 11.33 }), { lat: 46.4983, lon: 11.3548 });
});

test('lodgingCoord accepts a valid pair and rejects everything else', () => {
    assert.deepEqual(lodgingCoord(46.51, 11.33), { lat: 46.51, lon: 11.33 });
    assert.equal(lodgingCoord(null, null), null);
    assert.equal(lodgingCoord(91, 11), null);
    assert.equal(lodgingCoord(46, 181), null);
    assert.equal(lodgingCoord('46', 11), null);
    assert.equal(lodgingCoord(46, undefined), null);
});

test('distanceKm Ulm to Bozen is about 250 km as the crow flies', () => {
    const d = distanceKm({ lat: 48.4011, lon: 9.9876 }, { lat: 46.4983, lon: 11.3548 });
    assert.ok(d > 220 && d < 250, `got ${d}`);
});
