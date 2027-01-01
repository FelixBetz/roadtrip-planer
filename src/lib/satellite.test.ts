// Run with: npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { satelliteSource, esriAttribution, POWERED_BY_ESRI, ESRI_FALLBACK_DATA } from './satellite.js';

test('without an API key the satellite view falls back to Sentinel-2', () => {
    for (const k of [undefined, null, '', '   ']) {
        const s = satelliteSource(k);
        assert.equal(s.provider, 'sentinel');
        assert.match(s.url, /^https:\/\/tiles\.maps\.eox\.at\/.+\/\{z\}\/\{y\}\/\{x\}\.jpg$/);
        assert.equal(s.labelsUrl, null);
        assert.match(s.attribution, /EOxCloudless/);
    }
});

test('with an API key Esri World Imagery is used, the key goes into every request', () => {
    const s = satelliteSource(' AAPK+a/b ');
    assert.equal(s.provider, 'esri');
    assert.equal(s.url, 'https://ibasemaps-api.arcgis.com/arcgis/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}?token=AAPK%2Ba%2Fb');
    assert.match(s.labelsUrl!, /\/arcgis\/imagery\/labels\/static\/tile\/\{z\}\/\{y\}\/\{x\}\?token=AAPK%2Ba%2Fb$/);
    assert.equal(s.attributionUrls.length, 2);
    for (const u of s.attributionUrls) assert.match(u, /token=AAPK%2Ba%2Fb/);
    assert.ok(s.attribution.startsWith(POWERED_BY_ESRI));
});

test('Esri attribution: Powered by Esri plus the data sources, escaped and without duplicates', () => {
    assert.equal(esriAttribution([]), `${POWERED_BY_ESRI} | ${ESRI_FALLBACK_DATA}`);
    assert.equal(esriAttribution([' ', null]), `${POWERED_BY_ESRI} | ${ESRI_FALLBACK_DATA}`);
    assert.equal(esriAttribution(['Source: Esri, Maxar', 'Esri <x>', 'Source: Esri, Maxar']), `${POWERED_BY_ESRI} | Source: Esri, Maxar | Esri &lt;x&gt;`);
});
