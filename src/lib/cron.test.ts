// Run with: npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cronAuthorized } from './cron.js';

test('Cron: nur mit gesetztem Geheimnis und genau passendem Bearer-Token', () => {
    assert.equal(cronAuthorized('Bearer s3cret-long', 's3cret-long'), true);
    assert.equal(cronAuthorized('Bearer s3cret-lonG', 's3cret-long'), false);
    assert.equal(cronAuthorized('Bearer s3cret', 's3cret-long'), false);
    assert.equal(cronAuthorized('s3cret-long', 's3cret-long'), false);
    assert.equal(cronAuthorized(null, 's3cret-long'), false);
    // ohne Geheimnis nie offen, auch nicht mit leerem Token
    assert.equal(cronAuthorized('Bearer ', ''), false);
    assert.equal(cronAuthorized('Bearer undefined', undefined), false);
    assert.equal(cronAuthorized(null, undefined), false);
});
