// Run with: npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
    checkUpload, ticketPath, ticketRestores, parseTicketPath, lodgingTicketPath, parseLodgingTicketPath, lodgingTicketRestores, filesBase, filesOf, blobName, contentDisposition, orphanBlobs, uploadError,
    MAX_FILE_BYTES, MAX_FILES_PER_BOOKING, MAX_TRIP_BYTES, MAX_OWNER_BYTES,
} from './tickets.js';

const MB = 1024 * 1024;
const empty = { bookingFiles: 0, tripBytes: 0, ownerBytes: 0 };

test('erlaubt sind PDF, PNG und JPEG bis 10 MB', () => {
    assert.equal(checkUpload({ mime: 'application/pdf', size: 2 * MB }, empty), null);
    assert.equal(checkUpload({ mime: 'image/jpeg', size: MAX_FILE_BYTES }, empty), null);
    assert.equal(checkUpload({ mime: 'image/png', size: 1 }, empty), null);
    assert.match(checkUpload({ mime: 'image/heic', size: MB }, empty)!, /PDF, JPG oder PNG/);
    assert.match(checkUpload({ mime: 'text/html', size: MB }, empty)!, /PDF, JPG oder PNG/);
    assert.match(checkUpload({ mime: 'image/png', size: MAX_FILE_BYTES + 1 }, empty)!, /höchstens 10 MB/);
    assert.match(checkUpload({ mime: 'image/png', size: 0 }, empty)!, /leer/);
});

test('Kontingente: 5 Dateien je Buchung, 100 MB je Reise, 200 MB je Besitzer', () => {
    const f = { mime: 'application/pdf', size: 5 * MB };
    assert.match(checkUpload(f, { ...empty, bookingFiles: MAX_FILES_PER_BOOKING })!, /5 Tickets/);
    assert.equal(checkUpload(f, { ...empty, tripBytes: MAX_TRIP_BYTES - 5 * MB }), null);
    assert.match(checkUpload(f, { ...empty, tripBytes: MAX_TRIP_BYTES - 5 * MB + 1 })!, /Reise.*100 MB/);
    assert.match(checkUpload(f, { ...empty, ownerBytes: MAX_OWNER_BYTES - 1 })!, /200 MB/);
});

test('Pfad: Reise, Buchung, Zufallsteil und sicherer Name; nur dieses Muster wird angenommen', () => {
    const uuid = '3f1c2b9a-0d4e-4c7b-9a51-2e6f8d0b7c11';
    const p = ticketPath(7, 42, uuid, 'Uffizien Ticket (2).PDF');
    assert.equal(p, `trips/7/bookings/42/${uuid}-Uffizien-Ticket-2.pdf`);
    assert.deepEqual(parseTicketPath(p), { tripId: 7, bookingId: 42 });
    assert.equal(parseTicketPath(`trips/7/bookings/42/../../8/x.pdf`), null);
    assert.equal(parseTicketPath(`trips/7/bookings/42/kein-uuid.pdf`), null);
    assert.equal(parseTicketPath(`other/7/bookings/42/${uuid}-a.pdf`), null);
    assert.equal(parseTicketPath(`trips/7/bookings/42/${uuid}-a.pdf/x`), null);
});

test('sichere Namen für den Pfad und für Content-Disposition', () => {
    assert.equal(blobName('../../etc/passwd'), 'passwd');
    assert.equal(blobName('Fähre Livorno→Olbia.jpeg'), 'Fahre-Livorno-Olbia.jpeg');
    assert.equal(blobName('   '), 'ticket');
    assert.equal(blobName('a'.repeat(200) + '.pdf').length, 84);
    assert.equal(contentDisposition('Fähre "Olbia".pdf'), `inline; filename="Fahre _Olbia_.pdf"; filename*=UTF-8''F%C3%A4hre%20%22Olbia%22.pdf`);
    assert.equal(contentDisposition('a\r\nSet-Cookie: x.pdf'), `inline; filename="a__Set-Cookie_ x.pdf"; filename*=UTF-8''a%0D%0ASet-Cookie%3A%20x.pdf`);
});

test('Aufräumen: nur Blobs ohne Zeile, die älter als 24 Stunden sind', () => {
    const now = new Date('2026-12-30T12:00:00Z');
    const h = (n: number) => new Date(now.getTime() - n * 3600_000);
    const blobs = [
        { pathname: 'trips/1/bookings/1/a.pdf', uploadedAt: h(48) }, // hat Zeile
        { pathname: 'trips/1/bookings/1/b.pdf', uploadedAt: h(48) }, // verwaist, alt
        { pathname: 'trips/1/bookings/1/c.pdf', uploadedAt: h(2) },  // verwaist, jung (Rückgängig, laufender Upload)
        { pathname: 'other/x.pdf', uploadedAt: h(100) },              // nicht von uns
    ];
    assert.deepEqual(orphanBlobs(blobs, new Set(['trips/1/bookings/1/a.pdf']), now), ['trips/1/bookings/1/b.pdf']);
});

test('verständliche Meldungen für Fehler von Vercel Blob (nach dem Text, Klassennamen gehen beim Bündeln verloren)', () => {
    assert.match(uploadError('Vercel Blob: This store has been suspended.'), /gesperrt/);
    assert.match(uploadError('Vercel Blob: File is too large, 12000000 > 10485760.'), /10 MB/);
    assert.match(uploadError('Vercel Blob: Content type mismatch, image/heic is not allowed.'), /PDF, JPG oder PNG/);
    assert.match(uploadError('Vercel Blob: Client token has expired.'), /zu lange/);
    assert.match(uploadError('Failed to fetch'), /nicht hochgeladen/);
});

test('Rückgängig: die Tickets der alten Buchung werden an die neue gemeldet, mit Pfad und Name', () => {
    const f = (id: number, booking_id: number) => ({ id, booking_id, blob_path: `trips/1/bookings/${booking_id}/x${id}.pdf`, filename: `T${id}.pdf`, mime: 'application/pdf', size_bytes: 1, created_at: '' });
    assert.deepEqual(ticketRestores([f(1, 5), f(2, 6), f(3, 5)], 5), [
        { pathname: 'trips/1/bookings/5/x1.pdf', filename: 'T1.pdf' },
        { pathname: 'trips/1/bookings/5/x3.pdf', filename: 'T3.pdf' },
    ]);
});

test('Pfad einer Hotel-Bestätigung: Reise, Ort, Zufallsteil und sicherer Name', () => {
    const uuid = '3f1c2b9a-0d4e-4c7b-9a51-2e6f8d0b7c11';
    const p = lodgingTicketPath(7, 12, uuid, 'Bestätigung Hotel.pdf');
    assert.equal(p, `trips/7/lodging/12/${uuid}-Bestatigung-Hotel.pdf`);
    assert.deepEqual(parseLodgingTicketPath(p), { tripId: 7, stopId: 12 });
    // Buchungs- und Hotelpfade werden nicht verwechselt
    assert.equal(parseTicketPath(p), null);
    assert.equal(parseLodgingTicketPath(ticketPath(7, 12, uuid, 'a.pdf')), null);
    assert.equal(parseLodgingTicketPath(`trips/7/lodging/12/../../8/x.pdf`), null);
});

test('Rückgängig: die Bestätigungen des alten Orts, ohne die Tickets von Buchungen', () => {
    const f = (id: number, extra: { booking_id: number | null; stop_id: number | null }) => ({ id, ...extra, blob_path: `p${id}`, filename: `T${id}.pdf` });
    const files = [f(1, { booking_id: null, stop_id: 12 }), f(2, { booking_id: 12, stop_id: null }), f(3, { booking_id: null, stop_id: 13 })];
    assert.deepEqual(lodgingTicketRestores(files, 12), [{ pathname: 'p1', filename: 'T1.pdf' }]);
    assert.deepEqual(ticketRestores(files, 12), [{ pathname: 'p2', filename: 'T2.pdf' }]);
});

test('Upload-Ziel: Buchung oder Unterkunft eines Orts', () => {
    assert.equal(filesBase(7, { bookingId: 3 }), '/api/trips/7/bookings/3/files');
    assert.equal(filesBase(7, { stopId: 12 }), '/api/trips/7/stops/12/files');
    const files = [{ id: 1, booking_id: 12, stop_id: null }, { id: 2, booking_id: null, stop_id: 12 }];
    assert.deepEqual(filesOf(files, { stopId: 12 }).map((f) => f.id), [2]);
    assert.deepEqual(filesOf(files, { bookingId: 12 }).map((f) => f.id), [1]);
});

test('Bilder zu Sehenswürdigkeiten: eigener Pfad, eigene Grenze, eigenes Ziel', async () => {
    const { sightTicketPath, parseSightTicketPath, filesLimit, MAX_FILES_PER_SIGHT } = await import('./tickets.js');
    const uuid = '123e4567-e89b-12d3-a456-426614174000';
    const p = sightTicketPath(7, 42, uuid, 'Screenshot 2027-01-01 Uffizien.png');
    assert.equal(p, `trips/7/sights/42/${uuid}-Screenshot-2027-01-01-Uffizien.png`);
    assert.deepEqual(parseSightTicketPath(p), { tripId: 7, sightId: 42 });
    assert.equal(parseSightTicketPath(`trips/7/lodging/42/${uuid}-a.png`), null);
    assert.equal(parseTicketPath(p), null);
    assert.equal(filesBase(7, { sightId: 42 }), '/api/trips/7/sights/42/files');
    const files = [
        { id: 1, booking_id: 3, stop_id: null, sight_id: null },
        { id: 2, booking_id: null, stop_id: 42, sight_id: null },
        { id: 3, booking_id: null, stop_id: null, sight_id: 42 },
    ];
    assert.deepEqual(filesOf(files, { sightId: 42 }).map((f) => f.id), [3]);
    assert.deepEqual(filesOf(files, { stopId: 42 }).map((f) => f.id), [2]);
    const [max, per] = filesLimit({ sightId: 42 });
    assert.equal(max, MAX_FILES_PER_SIGHT);
    const empty = { bookingFiles: 0, tripBytes: 0, ownerBytes: 0 };
    assert.equal(checkUpload({ mime: 'image/png', size: 1 }, { ...empty, bookingFiles: 5 }, max, per), null);
    assert.match(checkUpload({ mime: 'image/png', size: 1 }, { ...empty, bookingFiles: max }, max, per)!, /10 Dateien je Sehenswürdigkeit/);
});
