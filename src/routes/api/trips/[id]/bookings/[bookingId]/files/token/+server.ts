import { json, error } from '@sveltejs/kit';
import { randomUUID } from 'node:crypto';
import { generateClientTokenFromReadWriteToken } from '@vercel/blob/client';
import { requireTrip } from '$lib/server/trip.js';
import { blobToken, blobFailure } from '$lib/server/blob.js';
import { getBooking, getTicketUsage } from '$lib/db.js';
import { checkUpload, ticketPath, MAX_FILE_BYTES, UPLOAD_TOKEN_MS } from '$lib/tickets.js';
import type { RequestHandler } from './$types.js';

/**
 * Erlaubnis für einen Upload direkt vom Gerät in den privaten Speicher (Vercel-Funktionen nehmen
 * keine 10 MB an). Der Server legt Pfad, Typ und Höchstgröße fest; das Token gilt nur dafür und kurz.
 * Body: { filename, mime, size }. Eingetragen wird das Ticket erst danach (POST …/files).
 */
export const POST: RequestHandler = async ({ locals, params, request }) => {
    const token = blobToken();
    const trip = await requireTrip(locals.user, params.id);
    const bookingId = parseInt(params.bookingId, 10);
    const booking = Number.isInteger(bookingId) ? await getBooking(trip.id, bookingId) : null;
    if (!booking) error(404, 'Diese Buchung gibt es nicht mehr.');
    let body: Record<string, unknown>;
    try { body = await request.json(); } catch { error(400, 'Invalid JSON'); }
    const mime = String(body.mime ?? '');
    const size = Number(body.size);
    const problem = checkUpload({ mime, size }, await getTicketUsage(trip.id, { bookingId: booking.id }));
    if (problem) error(400, problem);

    const pathname = ticketPath(trip.id, booking.id, randomUUID(), String(body.filename ?? 'ticket'));
    try {
        const clientToken = await generateClientTokenFromReadWriteToken({
            token, pathname,
            allowedContentTypes: [mime],
            maximumSizeInBytes: MAX_FILE_BYTES,
            validUntil: Date.now() + UPLOAD_TOKEN_MS,
            addRandomSuffix: false,
            allowOverwrite: false,
        });
        return json({ pathname, token: clientToken });
    } catch (e) {
        blobFailure(e);
    }
};
