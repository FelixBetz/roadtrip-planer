// Run with: npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { attachment } from './download.js';

test('the file name is the trip name, with an ASCII fallback for old clients', () => {
    assert.equal(attachment('Italien 2026', 'gpx'), `attachment; filename="Italien 2026.gpx"; filename*=UTF-8''Italien%202026.gpx`);
    assert.equal(attachment('Süd/Tirol "neu"', 'ics'), `attachment; filename="Sd-Tirol neu.ics"; filename*=UTF-8''S%C3%BCd-Tirol%20neu.ics`);
    assert.equal(attachment('  ', 'ics'), `attachment; filename="Reise.ics"; filename*=UTF-8''Reise.ics`);
});
