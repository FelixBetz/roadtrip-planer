// Run with: npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { nextSheet, stepSheet, snapSheet } from './sheet.js';

test('a tap goes one step up and from the top back to small', () => {
    assert.deepEqual(['peek', 'half', 'full'].map((s) => nextSheet(s as 'peek')), ['half', 'full', 'peek']);
});

test('arrow keys go up and down and stop at the ends', () => {
    assert.equal(stepSheet('half', 1), 'full');
    assert.equal(stepSheet('full', 1), 'full');
    assert.equal(stepSheet('half', -1), 'peek');
    assert.equal(stepSheet('peek', -1), 'peek');
});

test('after dragging, the sheet snaps to the nearest step', () => {
    assert.equal(snapSheet(0.1), 'peek');
    assert.equal(snapSheet(0.45), 'half');
    assert.equal(snapSheet(0.9), 'full');
});
