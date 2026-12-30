// Run with: npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { installOffer, isIosSafari, INSTALL_ASK_AGAIN_DAYS } from './install.js';

const IPHONE_SAFARI = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.2 Mobile/15E148 Safari/604.1';
const IPHONE_CHROME = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/131.0 Mobile/15E148 Safari/604.1';
const IPHONE_INSTAGRAM = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Instagram 360.0';
const ANDROID = 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36';
const IPAD_DESKTOP = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.2 Safari/605.1.15';

test('Safari on iPhone and iPad is recognised, other iOS browsers and Android are not', () => {
    assert.equal(isIosSafari(IPHONE_SAFARI, 5), true);
    assert.equal(isIosSafari(IPAD_DESKTOP, 5), true); // iPad gibt sich als Mac aus, hat aber Touch
    assert.equal(isIosSafari(IPAD_DESKTOP, 0), false); // echter Mac
    assert.equal(isIosSafari(IPHONE_CHROME, 5), false);
    assert.equal(isIosSafari(IPHONE_INSTAGRAM, 5), false);
    assert.equal(isIosSafari(ANDROID, 5), false);
});

test('the install offer: prompt where the browser can install, instructions in iOS Safari', () => {
    const now = Date.parse('2027-01-02T08:00:00Z');
    const base = { standalone: false, canPrompt: false, iosSafari: false, laterAt: null, now };
    assert.equal(installOffer(base), null);
    assert.equal(installOffer({ ...base, canPrompt: true }), 'prompt');
    assert.equal(installOffer({ ...base, iosSafari: true }), 'ios');
    // schon installiert: nie
    assert.equal(installOffer({ ...base, canPrompt: true, standalone: true }), null);
    assert.equal(installOffer({ ...base, iosSafari: true, standalone: true }), null);
    // „Später“: frühestens nach INSTALL_ASK_AGAIN_DAYS wieder
    const day = 24 * 3600_000;
    assert.equal(installOffer({ ...base, canPrompt: true, laterAt: now - INSTALL_ASK_AGAIN_DAYS * day + 1 }), null);
    assert.equal(installOffer({ ...base, canPrompt: true, laterAt: now - INSTALL_ASK_AGAIN_DAYS * day }), 'prompt');
});
