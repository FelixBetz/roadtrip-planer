// Run with: npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fromGeoJson } from './geocode.js';

const feature = (properties: Record<string, unknown>, coordinates = [12.446347, 43.9393622]) =>
    ({ type: 'Feature', properties, geometry: { type: 'Point', coordinates } });

// Photon-Antwort auf "Piazza Grande 47, San Marino" (gekürzt)
const SAN_MARINO = {
    type: 'FeatureCollection',
    features: [
        feature({ type: 'house', housenumber: '47', street: 'Piazza Grande', district: 'Casetta', city: 'Borgo Maggiore', country: 'San Marino', postcode: '47893' }),
        feature({ type: 'street', name: 'Piazza Grande', district: 'Casetta', city: 'Borgo Maggiore', country: 'San Marino' }, [12.4467028, 43.9393932]),
    ],
};

test('Photon-Haus ohne Namen zeigt Straße und Hausnummer', () => {
    const [house, street] = fromGeoJson(SAN_MARINO);
    assert.deepEqual(house, { name: 'Piazza Grande 47', label: 'Piazza Grande 47, Borgo Maggiore, San Marino', lat: 43.9393622, lon: 12.446347 });
    assert.equal(street.name, 'Piazza Grande');
    assert.equal(street.label, 'Piazza Grande, Borgo Maggiore, San Marino');
});

test('Photon-POI mit Adresse behält den Namen vorne', () => {
    const [r] = fromGeoJson({ features: [feature({ name: 'Hotel Rosa', street: 'Via Roma', housenumber: '3', city: 'Rimini', state: 'Emilia-Romagna', country: 'Italien' })] });
    assert.equal(r.name, 'Hotel Rosa');
    assert.equal(r.label, 'Hotel Rosa, Via Roma 3, Rimini, Emilia-Romagna, Italien');
});

test('Photon-Ort: Stadt nicht doppelt', () => {
    const [r] = fromGeoJson({ features: [feature({ name: 'Bozen', city: 'Bozen', state: 'Trentino-Südtirol', country: 'Italien' })] });
    assert.equal(r.label, 'Bozen, Trentino-Südtirol, Italien');
});

test('Pelias-Label wird übernommen', () => {
    const [r] = fromGeoJson({ features: [feature({ name: 'Piazza Grande 47', label: 'Piazza Grande 47, Borgo Maggiore, San Marino', street: 'Piazza Grande', housenumber: '47' })] });
    assert.equal(r.label, 'Piazza Grande 47, Borgo Maggiore, San Marino');
});

test('Kartenklick (ohne Straße) benennt nach dem Ort', () => {
    const [r] = fromGeoJson(SAN_MARINO, false);
    assert.equal(r.name, 'Borgo Maggiore');
    assert.equal(r.label, 'Borgo Maggiore, San Marino');
});

test('leere Antwort', () => {
    assert.deepEqual(fromGeoJson({}), []);
    assert.deepEqual(fromGeoJson(null), []);
});
