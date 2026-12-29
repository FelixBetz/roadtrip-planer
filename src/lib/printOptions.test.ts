// Run with: npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { defaultPrint, parsePrint, nothingChosen, dayChosen, printTarget } from './printOptions.js';

test('the page you print from decides what is ticked at first', () => {
    const s = defaultPrint('summary');
    assert.equal(s.days, true);
    assert.equal(s.balance, false);
    assert.equal(s.expenses, false);
    assert.equal(s.notes, true);
    const c = defaultPrint('costs');
    assert.deepEqual([c.days, c.balance, c.expenses], [false, true, true]);
});

test('a saved choice is read back; broken or foreign data falls back to the defaults', () => {
    const saved = JSON.stringify({ ...defaultPrint('summary'), notes: false, expenses: true, evil: 1 });
    const p = parsePrint(saved, 'summary');
    assert.equal(p.notes, false);
    assert.equal(p.expenses, true);
    assert.ok(!('evil' in p));
    assert.deepEqual(parsePrint('kaputt', 'costs'), defaultPrint('costs'));
    assert.deepEqual(parsePrint(null, 'costs'), defaultPrint('costs'));
    assert.equal(parsePrint('{"notes":"ja"}', 'summary').notes, true);
});

test('printing needs at least one part', () => {
    assert.equal(nothingChosen({ ...defaultPrint('summary'), days: false }), true);
    assert.equal(nothingChosen({ ...defaultPrint('summary'), days: false, expenses: true }), false);
});

test('a range of days, empty ends meaning open', () => {
    const o = { ...defaultPrint('summary'), from: 3, to: 5 };
    assert.deepEqual([2, 3, 5, 6].map((d) => dayChosen(o, d)), [false, true, true, false]);
    assert.equal(dayChosen(defaultPrint('summary'), 99), true);
    assert.equal(dayChosen({ ...defaultPrint('summary'), from: 4, to: null }, 10), true);
});

test('days are printed from the summary, costs alone from the costs page', () => {
    assert.equal(printTarget({ ...defaultPrint('costs'), days: true }), 'summary');
    assert.equal(printTarget(defaultPrint('costs')), 'costs');
});
