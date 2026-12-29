// Run with: npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { googleMapsUrl, adacUrl, lodgingNavUrl, navUrl } from './gmaps.js';
import type { Stop } from './types.js';

const stop = (id: number, lat: number, lon: number, extra: Partial<Stop> = {}) =>
    ({ id, kind: 'stage', name: `S${id}`, lat, lon, lodging_lat: null, lodging_lon: null, ...extra }) as Stop;

test('links use the lodging instead of the town centre when it has coordinates', () => {
    const day = [stop(1, 48.4, 9.98), stop(2, 46.5, 11.35, { lodging_lat: 46.51, lodging_lon: 11.33 })];
    const g = new URL(googleMapsUrl(day));
    assert.equal(g.searchParams.get('destination'), '46.510000,11.330000');
    assert.match(adacUrl(day), /46\.51000_11\.33000_2_0/);
});

test('links stay as before without lodging coordinates', () => {
    const day = [stop(1, 48.4, 9.98), stop(2, 46.5, 11.35)];
    assert.equal(new URL(googleMapsUrl(day)).searchParams.get('destination'), '46.500000,11.350000');
});

test('navigation to the lodging: from the current location to its address', () => {
    const u = new URL(lodgingNavUrl(stop(2, 46.5, 11.35, { lodging_lat: 46.51, lodging_lon: 11.33, lodging_address: 'Hauptstraße 5, 79098 Freiburg' }))!);
    assert.equal(u.origin + u.pathname, 'https://www.google.com/maps/dir/');
    assert.equal(u.searchParams.get('destination'), 'Hauptstraße 5, 79098 Freiburg');
    assert.equal(u.searchParams.get('origin'), null);
    assert.equal(u.searchParams.get('travelmode'), 'driving');
});

test('navigation to the lodging: coordinates without address, nothing without either', () => {
    const u = new URL(lodgingNavUrl(stop(2, 46.5, 11.35, { lodging_lat: 46.51, lodging_lon: 11.33, lodging_address: '  ' }))!);
    assert.equal(u.searchParams.get('destination'), '46.510000,11.330000');
    assert.equal(lodgingNavUrl(stop(2, 46.5, 11.35, { lodging_address: '' })), null);
});
test('navigation to a booking: own address, else its coordinates, else nothing', () => {
    assert.equal(new URL(navUrl('Piazzale degli Uffizi 6, Firenze', 43.77, 11.25)!).searchParams.get('destination'), 'Piazzale degli Uffizi 6, Firenze');
    assert.equal(new URL(navUrl('', 43.77, 11.25)!).searchParams.get('destination'), '43.770000,11.250000');
    assert.equal(navUrl(' ', null, null), null);
});

test('with a parking place, navigation goes to the parking, by address or coordinates', () => {
    const lodging = { lodging_lat: 46.51, lodging_lon: 11.33, lodging_address: 'Laurinstraße 4, Bozen' };
    const byAddress = new URL(lodgingNavUrl(stop(2, 46.5, 11.35, { ...lodging, parking_address: 'Garage Mayr, Bozen', parking_lat: 46.49, parking_lon: 11.36 }))!);
    assert.equal(byAddress.searchParams.get('destination'), 'Garage Mayr, Bozen');
    const byCoords = new URL(lodgingNavUrl(stop(2, 46.5, 11.35, { ...lodging, parking_address: '', parking_lat: 46.49, parking_lon: 11.36 }))!);
    assert.equal(byCoords.searchParams.get('destination'), '46.490000,11.360000');
    const noParking = new URL(lodgingNavUrl(stop(2, 46.5, 11.35, { ...lodging, parking_address: '', parking_lat: null, parking_lon: null }))!);
    assert.equal(noParking.searchParams.get('destination'), 'Laurinstraße 4, Bozen');
});
