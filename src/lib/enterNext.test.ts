// Run with: npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isEntryField, nextField, keyHint } from './enterNext.js';

test('isEntryField: text-like inputs, selects and textareas count', () => {
    for (const t of ['text', 'number', 'url', 'date', 'time', 'email', 'search', 'tel', '']) assert.equal(isEntryField('input', t), true, t);
    assert.equal(isEntryField('select', ''), true);
    assert.equal(isEntryField('textarea', ''), true);
});

test('isEntryField: checkboxes, files and buttons are skipped', () => {
    for (const t of ['checkbox', 'radio', 'file', 'button', 'submit', 'reset', 'hidden', 'range', 'color', 'image']) assert.equal(isEntryField('input', t), false, t);
    assert.equal(isEntryField('button', ''), false);
});

test('nextField: the next usable field after the current one', () => {
    const f = [{ usable: true }, { usable: false }, { usable: true }, { usable: true }];
    assert.equal(nextField(f, 0), 2);
    assert.equal(nextField(f, 2), 3);
});

test('nextField: none after the last usable field', () => {
    assert.equal(nextField([{ usable: true }, { usable: false }], 0), -1);
    assert.equal(nextField([{ usable: true }], 0), -1);
});

test('keyHint: next while a field follows, else done, go where Enter submits; enter in notes', () => {
    assert.equal(keyHint({ multiline: false, hasNext: true, submits: false }), 'next');
    assert.equal(keyHint({ multiline: false, hasNext: false, submits: false }), 'done');
    assert.equal(keyHint({ multiline: false, hasNext: false, submits: true }), 'go');
    assert.equal(keyHint({ multiline: true, hasNext: true, submits: false }), 'enter');
});
