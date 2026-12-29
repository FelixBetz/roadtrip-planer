// Run with: npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { revealNeeded } from './reveal.js';

// viewport 0..800, bottom bar 64 px: the free area is 0..736
const view = { top: 0, bottom: 800, reserveBottom: 64 };

test('an entry that is fully visible does not scroll', () => {
    assert.equal(revealNeeded({ top: 100, bottom: 500 }, view), false);
    assert.equal(revealNeeded({ top: 0, bottom: 736 }, view), false);
});

test('an entry that runs below the visible area or under the bottom bar scrolls', () => {
    assert.equal(revealNeeded({ top: 600, bottom: 900 }, view), true);
    assert.equal(revealNeeded({ top: 600, bottom: 760 }, view), true);
});

test('an entry whose head is above the visible area scrolls', () => {
    assert.equal(revealNeeded({ top: -40, bottom: 300 }, view), true);
});

test('an entry taller than the screen scrolls unless its head is already at the top', () => {
    assert.equal(revealNeeded({ top: 300, bottom: 1500 }, view), true);
    assert.equal(revealNeeded({ top: 8, bottom: 1500 }, view), false);
});
