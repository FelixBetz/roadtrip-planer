import { json, error } from '@sveltejs/kit';
import { head, del, BlobNotFoundError } from '@vercel/blob';
import { requireTrip } from '$lib/server/trip.js';
import { blobToken, blobFailure } from '$lib/server/blob.js';
import { requireLodgingStop } from '$lib/server/lodgingFiles.js';
import { addLodgingFile, getTicketUsage, isBlobPathUsed } from '$lib/db.js';
import { checkUpload, parseLodgingTicketPath } from '$lib/tickets.js';
import type { RequestHandler } from './$types.js';

/**
 * Hochgeladene Bestätigung einer Unterkunft eintragen. Body: { pathname, filename }.
 * Wie bei Buchungen: der Server prüft den Blob im Speicher (head). Ein Pfad eines anderen Orts derselben
 * Reise wird nur angenommen, wenn ihn keine Datei mehr verwendet (Rückgängig nach Löschen des Orts).
 */
export const POST: RequestHandler = async ({ locals, params, request }) => {
    const token = blobToken();
    const trip = await requireTrip(locals.user, params.id);
    const stop = await requireLodgingStop(trip.id, params.stopId);
    let body: Record<string, unknown>;
    try { body = await request.json(); } catch { error(400, 'Invalid JSON'); }
    const pathname = String(body.pathname ?? '');
    const where = parseLodgingTicketPath(pathname);
    if (!where || where.tripId !== trip.id) error(400, 'Ungültiger Pfad.');
    if (await isBlobPathUsed(pathname)) error(409, 'Diese Datei ist schon eingetragen.');
    const fresh = where.stopId === stop.id;

    let meta;
    try {
        meta = await head(pathname, { token });
    } catch (e) {
        if (e instanceof BlobNotFoundError) error(404, 'Die Datei ist nicht (mehr) im Speicher.');
        blobFailure(e);
    }
    const problem = checkUpload({ mime: meta.contentType, size: meta.size }, await getTicketUsage(trip.id, { stopId: stop.id }));
    if (problem) {
        if (fresh) await del(pathname, { token }).catch(() => undefined);
        error(400, problem);
    }
    const filename = (typeof body.filename === 'string' ? body.filename : '').replace(/[\r\n\\/]/g, ' ').trim().slice(0, 150) || 'Bestätigung';
    const file = await addLodgingFile(trip.id, stop.id, { blob_path: pathname, filename, mime: meta.contentType, size_bytes: meta.size }, locals.user!.id);
    if (!file) error(409, 'Die Datei konnte nicht eingetragen werden. Bitte die Seite neu laden.');
    return json(file, { status: 201 });
};
