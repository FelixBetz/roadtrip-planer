// Run with: npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseNote, parseItems, sortNotes, itemsProgress, preview, setItemDone, resetItems, linkParts, shortUrl, MAX_ITEMS } from './notes.js';
import type { TripNote } from './types.js';

const note = (id: number, pinned = false): TripNote => ({
    id, trip_id: 1, title: `N${id}`, body: '', items: [], pinned,
    created_by: 1, updated_by: 1, updated_by_name: 'felix', updated_at: '',
});

test('a new note needs a title, the rest is optional', () => {
    assert.deepEqual(parseNote({}, false), { error: 'Bitte einen Titel eingeben.' });
    assert.deepEqual(parseNote({ title: '   ' }, false), { error: 'Bitte einen Titel eingeben.' });
    assert.deepEqual(parseNote({ title: ' Packliste ' }, false), { title: 'Packliste' });
});

test('changing a note only takes the fields that were sent', () => {
    assert.deepEqual(parseNote({ pinned: true }, true), { pinned: true });
    assert.deepEqual(parseNote({ body: 'ZTL Florenz 7:30–20:00' }, true), { body: 'ZTL Florenz 7:30–20:00' });
    assert.deepEqual(parseNote({ title: '' }, true), { error: 'Bitte einen Titel eingeben.' });
});

test('checklist items drop empty lines and keep their ids', () => {
    const items = parseItems([
        { id: 'a1', text: ' Pässe ', done: true },
        { id: 'a2', text: '   ' },
        { id: 'a1', text: 'Ladekabel' },
        { text: 'Warnweste', done: 'yes' },
        'kaputt',
    ]);
    assert.equal(items.length, 3);
    assert.deepEqual(items[0], { id: 'a1', text: 'Pässe', done: true });
    assert.notEqual(items[1].id, 'a1'); // doppelte Kennung bekommt eine neue
    assert.equal(items[2].done, false);
    assert.equal(parseItems('x').length, 0);
    assert.equal(parseItems(Array.from({ length: MAX_ITEMS + 5 }, (_, i) => ({ text: `P${i}` }))).length, MAX_ITEMS);
});

test('pinned notes come first, otherwise in the order they were made', () => {
    assert.deepEqual(sortNotes([note(3), note(1), note(2, true), note(4, true)]).map((n) => n.id), [2, 4, 1, 3]);
});

test('progress of the checklist', () => {
    const items = [{ id: 'a', text: 'A', done: true }, { id: 'b', text: 'B', done: false }];
    assert.equal(itemsProgress([]), '');
    assert.equal(itemsProgress(items), '1 von 2 erledigt');
    assert.equal(itemsProgress(setItemDone(items, 'b', true)), 'alle 2 erledigt');
    assert.equal(itemsProgress(resetItems(items)), '0 von 2 erledigt');
});

test('preview shows the first non-empty line, shortened', () => {
    assert.equal(preview('\n  Notruf 112\nPolizei 113'), 'Notruf 112');
    assert.equal(preview('x'.repeat(100), 10), 'xxxxxxxxx…');
    assert.equal(preview(''), '');
});

test('links and phone numbers in a note can be tapped', () => {
    assert.deepEqual(linkParts('Notruf 112, ADAC +49 89 20 20 4000.'), [
        { text: 'Notruf 112, ADAC ' },
        { text: '+49 89 20 20 4000', href: 'tel:+498920204000', label: '+49 89 20 20 4000', kind: 'tel' },
        { text: '.' },
    ]);
    assert.deepEqual(linkParts('ZTL: https://www.comune.fi.it/ztl.'), [
        { text: 'ZTL: ' },
        { text: 'https://www.comune.fi.it/ztl', href: 'https://www.comune.fi.it/ztl', label: 'comune.fi.it/…', kind: 'web' },
        { text: '.' },
    ]);
    assert.deepEqual(linkParts('7:30 bis 20:00, ab 14.07.2027'), [{ text: '7:30 bis 20:00, ab 14.07.2027' }]);
    assert.deepEqual(linkParts(''), []);
});

test('a link written as [Name](address) shows only the name', () => {
    assert.deepEqual(linkParts('Infos: [ZTL Florenz](https://www.comune.fi.it/ztl?x=1) lesen'), [
        { text: 'Infos: ' },
        { text: '[ZTL Florenz](https://www.comune.fi.it/ztl?x=1)', href: 'https://www.comune.fi.it/ztl?x=1', label: 'ZTL Florenz', kind: 'web' },
        { text: ' lesen' },
    ]);
    assert.equal(shortUrl('https://adac.de'), 'adac.de');
    assert.equal(shortUrl('https://adac.de/'), 'adac.de');
});
