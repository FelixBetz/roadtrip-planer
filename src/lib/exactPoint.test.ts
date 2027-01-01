import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pointMove } from './exactPoint.js';

const verona = { lat: 45.4384, lon: 10.9916 };

test('pointMove: Meter in der Nähe', () => {
    const r = pointMove(verona, { lat: 45.4414, lon: 10.9916 });
    assert.equal(r.text, 'ca. 330 m vom bisherigen Punkt');
    assert.equal(r.far, false);
});

test('pointMove: gleicher Punkt', () => {
    assert.equal(pointMove(verona, verona).text, 'fast genau am bisherigen Punkt');
});

test('pointMove: Kilometer mit Komma, weit weg markiert', () => {
    assert.equal(pointMove(verona, { lat: 45.4834, lon: 10.9916 }).text, 'ca. 5,0 km vom bisherigen Punkt');
    const far = pointMove(verona, { lat: 45.9, lon: 10.9916 });
    assert.equal(far.far, true);
    assert.match(far.text, /^ca\. 51 km/);
});
