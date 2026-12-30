// Run with: npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { extractTitle, isPrivateAddress, looksLikeUrl } from './linkTitle.js';

test('the page title comes from og:title, else from <title>', () => {
    assert.equal(extractTitle('<head><title>Fahrplan &amp; Preise | Toremar</title></head>'), 'Fahrplan & Preise | Toremar');
    assert.equal(extractTitle('<meta content="Vignette kaufen" property="og:title"><title>ASFINAG</title>'), 'Vignette kaufen');
    assert.equal(extractTitle("<meta property='og:title' content='Caf&#233; Roma'>"), 'Café Roma');
    assert.equal(extractTitle('<title>\n  ZTL   Firenze\n</title>'), 'ZTL Firenze');
    assert.equal(extractTitle('<p>kein Titel</p>'), '');
});

test('addresses inside the own or a private network are never fetched', () => {
    for (const h of ['localhost', '127.0.0.1', '10.1.2.3', '192.168.0.1', '172.20.0.1', '169.254.169.254', '[::1]', 'fd00::1', '::ffff:127.0.0.1', 'router.local'])
        assert.equal(isPrivateAddress(h), true, h);
    for (const h of ['www.toremar.it', '8.8.8.8', '172.32.0.1', '2a00:1450:4001::200e'])
        assert.equal(isPrivateAddress(h), false, h);
});

test('a name that is just an address is recognised', () => {
    assert.equal(looksLikeUrl('https://www.toremar.it/de/fahrplan'), true);
    assert.equal(looksLikeUrl('shop.asfinag.at'), true);
    assert.equal(looksLikeUrl('Fährplan Elba'), false);
});
