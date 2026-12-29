// Run with: npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { binarize, cropBox, ticketName, upscale } from './mailTickets.js';

test('Ausschnitt: Ecken plus Rand, innerhalb des Bilds', () => {
    const pts = [{ x: 20, y: 20 }, { x: 120, y: 20 }, { x: 120, y: 120 }, { x: 20, y: 120 }];
    assert.deepEqual(cropBox(pts, 200, 200, 0.1), { x: 10, y: 10, w: 120, h: 120 });
    assert.deepEqual(cropBox(pts, 125, 200, 0.1), { x: 10, y: 10, w: 115, h: 120 });
    // schräg fotografiert: die äußersten Ecken zählen
    assert.deepEqual(cropBox([{ x: 5, y: 2 }, { x: 50, y: 10 }, { x: 45, y: 60 }, { x: 0, y: 50 }], 100, 100, 0), { x: 0, y: 2, w: 50, h: 58 });
});

test('Vergrößerung in ganzen Faktoren, nie kleiner', () => {
    assert.equal(upscale(145, 145), 5);
    assert.equal(upscale(1000, 400), 1);
    assert.equal(upscale(0, 0), 720);
});

test('Dateiname mit Buchungsnummer und Nummer', () => {
    assert.equal(ticketName('MCE-4829173', 2), 'MCE-4829173 Ticket 2.png');
    assert.equal(ticketName('', 1), 'Ticket 1.png');
    assert.equal(ticketName('A/B:1', 1), 'A-B-1 Ticket 1.png');
});

test('Schwarz-weiß: Schwelle zwischen dunkelstem und hellstem Pixel', () => {
    // JPEG-Grau: 40 (dunkel), 90, 200, 230 (hell) -> Schwelle 135
    const px = new Uint8ClampedArray([40, 40, 40, 255, 90, 90, 90, 255, 200, 200, 200, 255, 230, 230, 230, 128]);
    binarize(px);
    assert.deepEqual([...px], [0, 0, 0, 255, 0, 0, 0, 255, 255, 255, 255, 255, 255, 255, 255, 255]);
});
