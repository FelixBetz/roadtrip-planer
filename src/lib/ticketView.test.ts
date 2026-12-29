// Run with: npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { clampZoom, zoomStep, swipe, stepIndex, renderSize, downloadName, MAX_CANVAS_PIXELS } from './ticketView.js';

test('Zoom bleibt zwischen 1 und 5, Knöpfe in festen Stufen', () => {
    assert.equal(clampZoom(0.2), 1);
    assert.equal(clampZoom(9), 5);
    assert.equal(clampZoom(NaN), 1);
    assert.equal(zoomStep(1, +1), 1.5);
    assert.equal(zoomStep(1.5, +1), 2);
    assert.equal(zoomStep(1.7, +1), 2);
    assert.equal(zoomStep(2, -1), 1.5);
    assert.equal(zoomStep(1, -1), 1);
    assert.equal(zoomStep(5, +1), 5);
});

test('Wischen: nur deutlich waagrecht und weit genug; links = nächstes Ticket', () => {
    assert.equal(swipe(-120, 10), 1);
    assert.equal(swipe(120, -20), -1);
    assert.equal(swipe(-40, 0), 0);      // zu kurz
    assert.equal(swipe(-120, 100), 0);   // eher senkrecht (Scrollen)
});

test('Blättern zwischen Tickets ohne Überlauf', () => {
    assert.equal(stepIndex(0, 3, 1), 1);
    assert.equal(stepIndex(2, 3, 1), 2);
    assert.equal(stepIndex(0, 3, -1), 0);
});

test('Seite scharf rendern: Breite des Fensters mal Zoom, mal Pixeldichte, aber nicht zu groß', () => {
    // A4 hochkant 595 x 842 pt, 390 px breit, Zoom 1, DPR 3
    const r = renderSize(595, 842, 390, 1, 3);
    assert.equal(r.cssWidth, 390);
    assert.equal(Math.round(r.cssHeight), 552);
    assert.equal(Math.round(r.scale * 595), 1170); // 390 * 3 Pixel breit
    // stark gezoomt: Leinwand wird begrenzt, Anzeige bleibt groß
    const big = renderSize(595, 842, 390, 5, 3);
    assert.equal(big.cssWidth, 1950);
    assert.ok(595 * big.scale * 842 * big.scale <= MAX_CANVAS_PIXELS + 1);
});

test('Dateiname zum Teilen und Herunterladen mit passender Endung', () => {
    assert.equal(downloadName('Uffizien Ticket', 'application/pdf'), 'Uffizien Ticket.pdf');
    assert.equal(downloadName('foto.JPG', 'image/jpeg'), 'foto.JPG');
    assert.equal(downloadName('', 'image/png'), 'Ticket.png');
    assert.equal(downloadName('a/b\\c:d.pdf', 'application/pdf'), 'a_b_c_d.pdf');
    // Steuerzeichen (z.B. Zeilenumbruch aus einem Mail-Betreff) und Punkte am Anfang nicht im Dateinamen
    assert.equal(downloadName('Hotel\nBestätigung\u0000', 'application/pdf'), 'Hotel Bestätigung.pdf');
    assert.equal(downloadName('..hidden', 'image/png'), 'hidden.png');
});
