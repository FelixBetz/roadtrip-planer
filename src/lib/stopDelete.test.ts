// Run with: npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { stopDeleteAsk } from './stopDelete.js';

const none = { bookings: 0, open: 0, hotels: 0, total: 0 };
const s = (extra: object = {}) => ({ kind: 'poi', name: 'Pisa', notes: '', lodging_name: '', ...extra }) as const;

test('a plain stop asks by name and says it can be undone', () => {
    const a = stopDeleteAsk(s(), none)!;
    assert.equal(a.title, '„Pisa“ löschen?');
    assert.equal(a.text, 'Du kannst es danach rückgängig machen.');
    assert.equal(a.ok, 'Löschen');
});

test('the question names what goes with the stop', () => {
    const a = stopDeleteAsk(s({ kind: 'stage', name: 'Bozen', notes: 'Altstadt', lodging_name: 'Laurin' }), { bookings: 2, open: 0, hotels: 1, total: 3 })!;
    assert.equal(a.title, '„Bozen“ löschen?');
    assert.equal(a.text, 'Mit Unterkunft „Laurin“, Notizen und 2 Buchungen. Du kannst es danach rückgängig machen.');
});

test('one booking is singular; a stop without name is called Ort', () => {
    const a = stopDeleteAsk(s({ name: '' }), { bookings: 1, open: 1, hotels: 0, total: 1 })!;
    assert.equal(a.title, '„Ort“ löschen?');
    assert.equal(a.text, 'Mit 1 Buchung. Du kannst es danach rückgängig machen.');
});

test('dragged waypoints are deleted without asking', () => {
    assert.equal(stopDeleteAsk(s({ kind: 'via' }), none), null);
});
