import { json, error } from '@sveltejs/kit';
import { head, del, BlobNotFoundError } from '@vercel/blob';
import { requireTrip } from '$lib/server/trip.js';
import { blobToken, blobFailure } from '$lib/server/blob.js';
import { addBookingFile, getBooking, getTicketUsage, isBlobPathUsed } from '$lib/db.js';
import { checkUpload, parseTicketPath } from '$lib/tickets.js';
import type { RequestHandler } from './$types.js';

/**
 * Hochgeladenes Ticket eintragen. Body: { pathname, filename }.
 * Der Server prüft im Speicher (head), dass der Blob da ist, unter dem Pfad dieser Reise liegt und
 * Typ und Größe passen. Ein Pfad einer anderen Buchung derselben Reise wird nur angenommen, wenn ihn
 * kein Ticket mehr verwendet: so stellt „Rückgängig“ die Tickets einer gelöschten Buchung wieder her,
 * solange der Aufräumlauf den Blob noch nicht gelöscht hat.
 */
export const POST: RequestHandler = async ({ locals, params, request }) => {
    const token = blobToken();
    const trip = await requireTrip(locals.user, params.id);
    const bookingId = parseInt(params.bookingId, 10);
    const booking = Number.isInteger(bookingId) ? await getBooking(trip.id, bookingId) : null;
    if (!booking) error(404, 'Diese Buchung gibt es nicht mehr.');
    let body: Record<string, unknown>;
    try { body = await request.json(); } catch { error(400, 'Invalid JSON'); }
    const pathname = String(body.pathname ?? '');
    const where = parseTicketPath(pathname);
    if (!where || where.tripId !== trip.id) error(400, 'Ungültiger Pfad.');
    if (await isBlobPathUsed(pathname)) error(409, 'Dieses Ticket ist schon eingetragen.');
    const fresh = where.bookingId === booking.id;

    let meta;
    try {
        meta = await head(pathname, { token });
    } catch (e) {
        if (e instanceof BlobNotFoundError) error(404, 'Die Datei ist nicht (mehr) im Speicher.');
        blobFailure(e);
    }
    const problem = checkUpload({ mime: meta.contentType, size: meta.size }, await getTicketUsage(trip.id, { bookingId: booking.id }));
    if (problem) {
        // frisch hochgeladen, aber nicht erlaubt (z.B. Kontingent inzwischen voll): gleich wieder weg
        if (fresh) await del(pathname, { token }).catch(() => undefined);
        error(400, problem);
    }
    const filename = (typeof body.filename === 'string' ? body.filename : '').replace(/[\r\n\\/]/g, ' ').trim().slice(0, 150) || 'Ticket';
    const file = await addBookingFile(trip.id, booking.id, { blob_path: pathname, filename, mime: meta.contentType, size_bytes: meta.size }, locals.user!.id);
    if (!file) error(409, 'Das Ticket konnte nicht eingetragen werden. Bitte die Seite neu laden.');
    return json(file, { status: 201 });
};
