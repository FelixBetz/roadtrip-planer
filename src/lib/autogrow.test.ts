// Run with: npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { oneLine } from './autogrow.js';

test('oneLine: line breaks (e.g. pasted) become one space', () => {
    assert.equal(oneLine('Uffizien\nFührung'), 'Uffizien Führung');
    assert.equal(oneLine('A\r\n\r\nB'), 'A B');
});

test('oneLine: text without breaks stays as it is', () => {
    assert.equal(oneLine('Hotel Panorama Verona mit Frühstück'), 'Hotel Panorama Verona mit Frühstück');
    assert.equal(oneLine(''), '');
});
