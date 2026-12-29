// Run with: npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { estimateTolls, tollsForLegs, inBox, fmtEuro, SPECIAL_ROADS } from './tolls.js';
import type { RouteData } from './types.js';

type Tolls = NonNullable<RouteData['tolls']>;
const km = (n: number) => n * 1000;

/** Neuere Route: der Server liefert Autobahn-km (motorways) und erkannte Sondermautstrecken mit */
const server = (t: Partial<Tolls>): Tolls => ({ lines: [], distance: 0, sections: [], motorways: [], ...t });

test('ohne Mautinfos gibt es keine Schätzung', () => {
    assert.equal(estimateTolls(undefined), null);
    assert.equal(estimateTolls(server({})), null);
});

test('Italien: Streckenmaut je km, summiert je Etappe', () => {
    const est = estimateTolls(server({
        sections: [
            { country: 'IT', distance: km(60), leg: 1 },
            { country: 'IT', distance: km(40), leg: 1 },
            { country: 'IT', distance: km(200), leg: 2 },
        ],
    }))!;
    assert.deepEqual(est.items.map((i) => [i.leg, i.label, i.euro]), [
        [1, '100 km Mautstrecke', 7.2],
        [2, '200 km Mautstrecke', 14.4],
    ]);
    assert.equal(est.total, 21.6);
    assert.equal(est.incomplete, false);
});

test('Österreich: Vignette nur einmal pro Reise, auf der ersten Etappe mit Autobahn', () => {
    const est = estimateTolls(server({
        motorways: [
            { country: 'AT', leg: 0, distance: km(30) },
            { country: 'AT', leg: 5, distance: km(30) },
        ],
    }))!;
    assert.equal(est.items.length, 1);
    assert.equal(est.items[0].label, 'Vignette Österreich (10 Tage)');
    assert.equal(est.items[0].leg, 0);
    assert.equal(est.total, 12.8);
});

test('unter 1 km Autobahn braucht es keine Vignette', () => {
    assert.equal(estimateTolls(server({ motorways: [{ country: 'AT', leg: 0, distance: 500 }] })), null);
});

test('Brennerautobahn: Pauschale je Fahrt, ohne Vignette wenn sonst keine Autobahn in Österreich', () => {
    const est = estimateTolls(server({
        sections: [
            { country: 'AT', distance: km(35), leg: 0, road: 'Brennerautobahn A13' },
            { country: 'AT', distance: km(35), leg: 3, road: 'Brennerautobahn A13' },
        ],
    }))!;
    assert.deepEqual(est.items.map((i) => [i.label, i.euro]), [
        ['Brennerautobahn A13', 12.5],
        ['Brennerautobahn A13', 12.5],
    ]);
    assert.equal(est.total, 25);
});

test('Timmelsjoch: Rückfahrt kostet nur die Differenz zum Hin-und-zurück-Preis', () => {
    const est = estimateTolls(server({
        sections: [
            { country: 'AT', distance: km(10), leg: 0, road: 'Timmelsjoch-Hochalpenstraße' },
            { country: 'IT', distance: km(10), leg: 0, road: 'Timmelsjoch-Hochalpenstraße' },
            { country: 'IT', distance: km(10), leg: 4, road: 'Timmelsjoch-Hochalpenstraße' },
        ],
    }))!;
    // gleiche Etappe in zwei Ländern = eine Fahrt
    assert.deepEqual(est.items.map((i) => [i.leg, i.euro]), [[0, 20], [4, 8]]);
    assert.equal(est.total, 28);
});

test('ältere Route ohne Server-Infos: Mautabschnitt in Österreich gilt als Brenner, dazu die Vignette', () => {
    const est = estimateTolls({ lines: [], distance: km(35), sections: [{ country: 'AT', distance: km(35), leg: 0 }] })!;
    assert.deepEqual(est.items.map((i) => [i.label, i.euro]).sort(), [
        ['Sondermaut (vermutlich Brenner)', 12.5],
        ['Vignette Österreich (10 Tage)', 12.8],
    ]);
    assert.equal(est.total, 25.3);
});

test('ältere Route: Sondermautstrecke wird an der Lage erkannt', () => {
    const brenner = SPECIAL_ROADS.find((r) => r.name === 'Brennerautobahn A13')!;
    const [s, w, n, e] = brenner.box;
    const est = estimateTolls({
        lines: [], distance: km(35),
        sections: [{ country: 'AT', distance: km(35), leg: 0, at: [(s + n) / 2, (w + e) / 2] }],
    })!;
    assert.deepEqual(est.items.map((i) => i.label), ['Brennerautobahn A13']);
});

test('Sondermautstrecke in Österreich ohne bekannten Preis macht die Schätzung unvollständig', () => {
    const est = estimateTolls(server({ sections: [{ country: 'AT', distance: km(14), leg: 0, part: 1 }, { country: 'AT', distance: km(2), leg: 0, part: 1 }] }))!;
    assert.equal(est.items.length, 1); // gleiche part-Nummer = eine Strecke
    assert.equal(est.items[0].euro, null);
    assert.equal(est.incomplete, true);
    assert.equal(est.total, 0);
});

test('Vignettenland ohne Preis (Slowenien) und Land ohne Tarif (Spanien) sind unvollständig', () => {
    const est = estimateTolls(server({
        sections: [{ country: 'ES', distance: km(50), leg: 0 }],
        motorways: [{ country: 'SI', leg: 1, distance: km(20) }],
    }))!;
    assert.deepEqual(est.items.map((i) => [i.country, i.euro, i.calc]), [
        ['ES', null, 'kein Preis hinterlegt'],
        ['SI', null, 'kein Preis hinterlegt'],
    ]);
    assert.equal(est.incomplete, true);
});

test('Deutschland ist mautfrei, kurze Stücke unter 1 km fallen weg', () => {
    const est = estimateTolls(server({ sections: [{ country: 'DE', distance: km(20), leg: 0 }, { country: 'IT', distance: 400, leg: 0 }] }))!;
    assert.deepEqual(est.items.map((i) => [i.country, i.euro, i.calc]), [['DE', 0, 'mautfrei']]);
});

test('tollsForLegs zählt nur die Posten der gewählten Etappen', () => {
    const est = estimateTolls(server({
        sections: [{ country: 'IT', distance: km(100), leg: 1 }, { country: 'IT', distance: km(100), leg: 2 }],
        motorways: [{ country: 'AT', leg: 0, distance: km(30) }],
    }));
    const day = tollsForLegs(est, [1])!;
    assert.equal(day.items.length, 1);
    assert.equal(day.total, 7.2);
    assert.equal(tollsForLegs(est, [7]), null);
    assert.equal(tollsForLegs(null, [0]), null);
});

test('inBox prüft, ob ein Punkt im Rechteck liegt', () => {
    assert.equal(inBox([47.1, 11.4], [46.99, 11.25, 47.28, 11.56]), true);
    assert.equal(inBox([48.4, 9.99], [46.99, 11.25, 47.28, 11.56]), false);
});

test('fmtEuro: Einzelposten mit Cent, Summen gerundet', () => {
    assert.equal(fmtEuro(12.8, true).replace(/\s/g, ' '), '12,80 €');
    assert.equal(fmtEuro(119.5).replace(/\s/g, ' '), '120 €');
});
