// Run with: npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { tripNavItems, keyboardLikelyOpen, opensKeyboard } from './tripNav.js';

test('the bar links planning, days, bookings, notes and costs of the trip and marks the current page', () => {
    const items = tripNavItems(5, '/trip/5/costs', false);
    assert.deepEqual(items.map((i) => [i.label, i.href, i.active]), [
        ['Planung', '/trip/5', false],
        ['Tage', '/trip/5/summary', false],
        ['Buchungen', '/trip/5/bookings', false],
        ['Notizen', '/trip/5/notes', false],
        ['Kosten', '/trip/5/costs', true],
    ]);
    assert.equal(tripNavItems(5, '/trip/5', false)[0].active, true);
});

test('while the trip is running, "Heute" comes first', () => {
    const items = tripNavItems(5, '/trip/5/today', true);
    assert.deepEqual(items.map((i) => i.label), ['Heute', 'Planung', 'Tage', 'Buchungen', 'Notizen', 'Kosten']);
    assert.equal(items[0].href, '/trip/5/today');
    assert.equal(items[0].active, true);
});

test('the on-screen keyboard is assumed open when the visible area shrinks a lot', () => {
    assert.equal(keyboardLikelyOpen(812, 812), false);
    assert.equal(keyboardLikelyOpen(812, 760), false); // Adressleiste ein-/ausgeblendet
    assert.equal(keyboardLikelyOpen(812, 480), true);
});

test('text fields open the keyboard, buttons and checkboxes do not', () => {
    const el = (tag: string, type = '') => ({ tagName: tag, type, isContentEditable: false });
    assert.equal(opensKeyboard(el('INPUT', 'text')), true);
    assert.equal(opensKeyboard(el('INPUT', 'number')), true);
    assert.equal(opensKeyboard(el('TEXTAREA')), true);
    assert.equal(opensKeyboard(el('INPUT', 'checkbox')), false);
    assert.equal(opensKeyboard(el('INPUT', 'date')), false);
    assert.equal(opensKeyboard(el('BUTTON')), false);
    assert.equal(opensKeyboard(null), false);
});
