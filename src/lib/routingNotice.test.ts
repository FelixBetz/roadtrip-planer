// Run with: npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isQuotaError, nextUtcMidnight, quotaNotice, OUTAGE_NOTICE } from './routingNotice.js';

test('only a used-up daily quota counts as quota error, not a key problem or the minute limit', () => {
    assert.equal(isQuotaError(403, '{"error":"Quota exceeded"}'), true);
    assert.equal(isQuotaError(429, 'Daily quota reached'), true);
    assert.equal(isQuotaError(403, '{"error":"Access to this API has been disallowed"}'), false);
    assert.equal(isQuotaError(429, 'Rate limit exceeded'), false);
    assert.equal(isQuotaError(500, 'quota'), false);
});

test('the quota resets at the next midnight UTC', () => {
    assert.equal(nextUtcMidnight(new Date('2026-12-29T13:20:00Z')).toISOString(), '2026-12-30T00:00:00.000Z');
    assert.equal(nextUtcMidnight(new Date('2026-12-29T23:59:59Z')).toISOString(), '2026-12-30T00:00:00.000Z');
});

test('the reset time is shown in German time, winter and summer', () => {
    assert.match(quotaNotice(new Date('2026-12-30T00:00:00Z')), /^Routing-Kontingent für heute aufgebraucht, ab 1 Uhr wieder\./);
    assert.match(quotaNotice(new Date('2026-07-15T00:00:00Z')), /ab 2 Uhr wieder\./);
});

test('both notices say that a fallback service is used', () => {
    assert.match(quotaNotice(new Date('2026-12-30T00:00:00Z')), /Ersatzdienst/);
    assert.match(OUTAGE_NOTICE, /^Routing gerade nicht erreichbar, Ersatzdienst wird genutzt/);
});
