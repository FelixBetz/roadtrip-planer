// Run with: npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseNote, parseItems, sortNotes, itemsProgress, preview, setItemDone, resetItems, linkParts, shortUrl, telHref, linkHref, noteSummary, singleLink, MAX_ITEMS } from './notes.js';
import type { TripNote } from './types.js';

const note = (id: number, pinned = false): TripNote => ({
    id, trip_id: 1, title: `N${id}`, kind: 'text', body: '', items: [], pinned,
    created_by: 1, updated_by: 1, updated_by_name: 'felix', updated_at: '',
});

test('a new note needs a title, the rest is optional', () => {
    assert.deepEqual(parseNote({}, false), { error: 'Bitte einen Titel eingeben.' });
    assert.deepEqual(parseNote({ title: '   ' }, false), { error: 'Bitte einen Titel eingeben.' });
    assert.deepEqual(parseNote({ title: ' Packliste ' }, false), { title: 'Packliste', kind: 'text' });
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

test('a note has a kind; unknown kinds become text', () => {
    assert.deepEqual(parseNote({ title: 'Notfall', kind: 'contacts' }, false), { title: 'Notfall', kind: 'contacts' });
    assert.deepEqual(parseNote({ title: 'X', kind: 'bogus' }, false), { title: 'X', kind: 'text' });
    assert.deepEqual(parseNote({ title: 'X' }, false), { title: 'X', kind: 'text' });
    assert.deepEqual(parseNote({ kind: 'links' }, true), { kind: 'links' });
});

test('links and contacts keep their address or number; without a name the address is the name', () => {
    assert.deepEqual(parseItems([
        { id: 'a', text: 'ADAC', value: ' +49 89 22 22 22 ' },
        { id: 'b', text: '', value: 'aferry.de' },
        { id: 'c', text: 'ohne', value: '' },
    ]), [
        { id: 'a', text: 'ADAC', done: false, value: '+49 89 22 22 22' },
        { id: 'b', text: 'aferry.de', done: false, value: 'aferry.de' },
        { id: 'c', text: 'ohne', done: false },
    ]);
    assert.equal(telHref('+49 (0)89 22-22 22'), 'tel:+49089222222');
    assert.equal(linkHref('aferry.de/fahrplan'), 'https://aferry.de/fahrplan');
    assert.equal(linkHref('javascript:alert(1)'), '');
});

test('a link note with exactly one address opens directly from the list', () => {
    const n = (kind: TripNote['kind'], items: TripNote['items']) => ({ ...note(1), kind, items });
    const fahre = { id: 'a', text: 'Fähre', done: false, value: 'www.toremar.it/de' };
    assert.equal(singleLink(n('links', [fahre])), 'https://www.toremar.it/de');
    assert.equal(singleLink(n('links', [fahre, { ...fahre, id: 'b' }])), '');
    assert.equal(singleLink(n('links', [{ ...fahre, value: '' }])), '');
    assert.equal(singleLink(n('contacts', [fahre])), '');
});

test('the list line says what is in a note', () => {
    const n = (kind: TripNote['kind'], items: TripNote['items'], body = '') => ({ ...note(1), kind, items, body });
    const two = [{ id: 'a', text: 'A', done: true }, { id: 'b', text: 'B', done: false }];
    assert.equal(noteSummary(n('checklist', two)), '1 von 2 erledigt');
    assert.equal(noteSummary(n('links', two)), '2 Links');
    assert.equal(noteSummary(n('links', [{ id: 'a', text: 'Fähre', done: false, value: 'www.toremar.it/de' }])), 'toremar.it/…');
    assert.equal(noteSummary(n('contacts', two.slice(0, 1), 'Im Notfall zuerst 112')), '1 Kontakt · Im Notfall zuerst 112');
    assert.equal(noteSummary(n('text', [], 'ZTL Florenz')), 'ZTL Florenz');
});
