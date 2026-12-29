// Run with: npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { routePoint, lodgingCoord, distanceKm, parkingKind, parkingText } from './lodging.js';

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

test('a parking place with coordinates comes first: the day ends there, not at the lodging in the ZTL', () => {
    const p = { ...town, lodging_lat: 46.51, lodging_lon: 11.33, parking_lat: 46.495, parking_lon: 11.36 };
    assert.deepEqual(routePoint(p), { lat: 46.495, lon: 11.36 });
    assert.deepEqual(routePoint({ ...p, kind: 'poi' }), { lat: 46.4983, lon: 11.3548 });
});

test('parking kind accepts only known values, price per night is like a lodging price', () => {
    assert.equal(parkingKind('hotel'), 'hotel');
    assert.equal(parkingKind('public'), 'public');
    assert.equal(parkingKind('none'), 'none');
    assert.equal(parkingKind('garage'), '');
    assert.equal(parkingKind(undefined), '');
});

test('the parking line says kind, price, address and ZTL state in one short text', () => {
    const base = { parking_kind: '' as const, parking_price: 0, parking_address: '', parking_notes: '', lodging_ztl: false, lodging_ztl_reported: false };
    assert.equal(parkingText(base), '');
    assert.equal(parkingText({ ...base, parking_kind: 'hotel', parking_price: 15 }), 'Parken: am Hotel, 15 €/Nacht');
    assert.equal(parkingText({ ...base, parking_kind: 'public', parking_address: 'Garage Mayr, Bozen', parking_notes: 'Ticket an der Rezeption' }),
        'Parken: öffentlich in der Nähe, Garage Mayr, Bozen (Ticket an der Rezeption)');
    assert.equal(parkingText({ ...base, parking_kind: 'none' }), 'Parken: kein Parkplatz');
    assert.equal(parkingText({ ...base, lodging_ztl: true }), 'ZTL: Kennzeichen noch nicht ans Hotel gemeldet');
    assert.equal(parkingText({ ...base, parking_kind: 'hotel', lodging_ztl: true, lodging_ztl_reported: true }),
        'Parken: am Hotel\nZTL: Kennzeichen ans Hotel gemeldet');
});
