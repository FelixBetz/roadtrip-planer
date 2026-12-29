// Run with: npm test
// Die Testmails in testdata/ sind erfunden (Namen, Codes, Adressen, QR-Inhalte).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
    cleanSubject, htmlToText, findDates, pickDate, findTimes, findPeople, findPrice, findBookingRef,
    findUrl, extractBooking, parseMail, MAX_EML_BYTES,
} from './mailImport.js';

const eml = (name: string) => readFileSync(new URL(`./testdata/${name}`, import.meta.url));
// Reise 3. bis 10. Januar 2027
const TRIP = ['2027-01-03', '2027-01-04', '2027-01-05', '2027-01-06', '2027-01-07', '2027-01-08', '2027-01-09', '2027-01-10'];

test('Betreff: Weiterleitungs- und Antwort-Präfixe und allgemeine Bestätigungswörter weg', () => {
    assert.equal(cleanSubject('WG: Conferma prenotazione - Museo Civico di Esempio'), 'Museo Civico di Esempio');
    assert.equal(cleanSubject('AW: Re: Ihre Buchungsbestätigung: Fähre Livorno – Olbia'), 'Fähre Livorno – Olbia');
    assert.equal(cleanSubject('Fwd: FW: Booking confirmation'), 'Booking confirmation');
    assert.equal(cleanSubject('Abendessen bei Mario'), 'Abendessen bei Mario');
});

test('HTML nur als Text: ohne Skripte, Styles und Tags, Entities aufgelöst, Links gesammelt', () => {
    const r = htmlToText('<style>p{}</style><script>alert(1)</script><p>Punto d&#39;incontro:&nbsp;Kasse</p><p>A&amp;B <a href="https://x.example/booking/1">hier</a></p><img src="https://x.example/t.png">');
    assert.equal(r.text, "Punto d'incontro: Kasse\nA&B hier");
    assert.deepEqual(r.urls, ['https://x.example/booking/1']);
});

test('Datum in vielen Schreibweisen; Tag vor Monat bevorzugt, außer nur die andere Lesart liegt in der Reise', () => {
    assert.deepEqual(findDates('Data: mar 05/01/2027').map((d) => [d.iso, d.alt]), [['2027-01-05', '2027-05-01']]);
    assert.deepEqual(findDates('Freitag, 8. Januar 2027 um 21:30').map((d) => d.iso), ['2027-01-08']);
    assert.deepEqual(findDates('on January 8, 2027 and 9 Jan 2027').map((d) => d.iso), ['2027-01-08', '2027-01-09']);
    assert.deepEqual(findDates('le 7 janvier 2027 / 6 de enero de 2027 / 4 gennaio 2027').map((d) => d.iso), ['2027-01-07', '2027-01-06', '2027-01-04']);
    assert.deepEqual(findDates('2027-01-06 und 31.12.26').map((d) => d.iso), ['2027-01-06', '2026-12-31']);
    assert.deepEqual(pickDate(findDates('05/01/2027'), TRIP), { date: '2027-01-05', hint: '' });
    // nur die amerikanische Lesart passt (Reise im Mai)
    assert.deepEqual(pickDate(findDates('05/01/2027'), ['2027-04-30', '2027-05-01']), { date: '2027-05-01', hint: '' });
    assert.match(pickDate(findDates('20.03.2027'), TRIP).hint, /20\.03\.2027.*außerhalb/);
    assert.deepEqual(pickDate([], TRIP), { date: null, hint: '' });
});

test('Uhrzeiten: sortiert, ohne Datumsteile, auch 21h30 und 7:30 PM', () => {
    assert.deepEqual(findTimes('Orario 10:30, Visita 11:15, am 05.01.2027'), ['10:30', '11:15']);
    assert.deepEqual(findTimes('um 21:30 Uhr, Ankunft 07:00 Uhr'), ['07:00', '21:30']);
    assert.deepEqual(findTimes('à 21h30 / doors 7:30 PM'), ['19:30', '21:30']);
    assert.deepEqual(findTimes('Tel. 055 12.34'), []);
});

test('Personen, Preis und Buchungsnummer nur, wenn eindeutig', () => {
    assert.equal(findPeople('Full price: 2'), 2);
    assert.equal(findPeople('Intero: 2\nRidotto: 1'), 3);
    assert.equal(findPeople('2 Personen, 1 PKW'), 2);
    assert.equal(findPeople('3 Tickets'), 3);
    assert.equal(findPeople('Zimmer 204'), 0);
    assert.equal(findPrice('Gesamtpreis: 189,50 €'), 18950);
    assert.equal(findPrice('Total: EUR 45.00'), 4500);
    assert.equal(findPrice('Totale 30,00'), 0); // ohne Währung
    assert.equal(findPrice('Total: 10,00 € ... Total: 12,00 €'), 0); // zwei verschiedene
    assert.equal(findBookingRef('Codice prenotazione: MCE-4829173'), 'MCE-4829173');
    assert.equal(findBookingRef('Buchungsnummer: FX7Q2K9'), 'FX7Q2K9');
    assert.equal(findBookingRef('Booking reference #AB12CD'), 'AB12CD');
    assert.equal(findBookingRef('Ihre Bestellung ABC-1234567 ist da'), 'ABC-1234567');
    assert.equal(findBookingRef('Buchungsnummer: siehe unten'), '');
});

test('Link: der erste, der nach Buchung aussieht, nie Abmelden oder Datenschutz', () => {
    assert.equal(findUrl(['https://x.example/unsubscribe', 'https://x.example/booking/1']), 'https://x.example/booking/1');
    assert.equal(findUrl(['https://x.example/datenschutz', 'https://x.example/']), '');
    assert.equal(findUrl(['http://x.example/booking/1']), '');
});

test('Testmail Museum (nur HTML, zwei QR-Bilder inline, externe Logos)', async () => {
    const m = await parseMail(eml('museum-it.eml'));
    const d = extractBooking(m, TRIP);
    assert.equal(d.title, 'Museo Civico di Esempio');
    assert.equal(d.kind, 'museum');
    assert.equal(d.booking_ref, 'MCE-4829173');
    assert.equal(d.date, '2027-01-05');
    assert.equal(d.start_time, '10:30');
    assert.equal(d.people, 2);
    assert.equal(d.price_cents, 0);
    assert.equal(d.url, 'https://tickets.esempio-museo.example/booking/4829173');
    assert.match(d.notes, /Weitere Uhrzeiten in der Mail: 11:15/);
    assert.match(d.notes, /Punto d'incontro: biglietteria/);
    // nur die eingebetteten Bilder, keine externen
    assert.deepEqual(m.files.map((f) => [f.mime, f.source]), [['image/jpeg', 'inline'], ['image/jpeg', 'inline']]);
    assert.ok(!m.text.includes('alert'));
});

test('Testmail Fähre (Text, PDF-Anhang, deutsches Datum, Preis, Adresse)', async () => {
    const m = await parseMail(eml('ferry-de.eml'));
    const d = extractBooking(m, TRIP);
    assert.equal(d.title, 'Fähre Livorno – Olbia');
    assert.equal(d.kind, 'ferry');
    assert.equal(d.booking_ref, 'FX7Q2K9');
    assert.equal(d.date, '2027-01-08');
    assert.equal(d.start_time, '21:30'); // Uhrzeit in der Zeile des Datums (Abfahrt), nicht die früheste
    assert.match(d.notes, /Weitere Uhrzeiten in der Mail: 07:00/);
    assert.equal(d.people, 2);
    assert.equal(d.price_cents, 18950);
    assert.equal(d.address, 'Porto di Livorno, Varco Valessini, 57123 Livorno');
    assert.equal(d.url, 'https://www.faehre.example/meine-buchung?ref=FX7Q2K9');
    assert.match(d.notes, /Treffpunkt: Check-in/);
    assert.deepEqual(m.files.map((f) => [f.name, f.mime, f.source]), [
        ['Ticket FX7Q2K9.pdf', 'application/pdf', 'attachment'],
        ['logo.png', 'image/png', 'attachment'],
    ]);
});

test('zu große Mails werden abgelehnt', async () => {
    await assert.rejects(parseMail(new Uint8Array(MAX_EML_BYTES + 1)), /15 MB/);
});
