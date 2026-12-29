import { error } from '@sveltejs/kit';
import { get, del } from '@vercel/blob';
import { requireTrip } from '$lib/server/trip.js';
import { blobToken, blobFailure } from '$lib/server/blob.js';
import { getBookingFile, deleteBookingFile } from '$lib/db.js';
import { contentDisposition, TICKET_TYPES } from '$lib/tickets.js';
import type { RequestHandler } from './$types.js';

const fileId = (p: string) => {
    const n = parseInt(p, 10);
    if (!Number.isInteger(n)) error(404, 'Ticket nicht gefunden');
    return n;
};

/** Ticket ansehen: nur für Mitglieder der Reise, aus dem privaten Speicher durchgereicht (keine Blob-URL nach außen) */
export const GET: RequestHandler = async ({ locals, params }) => {
    const token = blobToken();
    const trip = await requireTrip(locals.user, params.id);
    const file = await getBookingFile(trip.id, fileId(params.fileId));
    if (!file) error(404, 'Ticket nicht gefunden');
    let blob;
    try {
        blob = await get(file.blob_path, { access: 'private', token });
    } catch (e) {
        blobFailure(e);
    }
    if (!blob || blob.statusCode !== 200) error(404, 'Die Datei ist nicht mehr im Speicher.');
    const mime = (TICKET_TYPES as readonly string[]).includes(file.mime) ? file.mime : 'application/octet-stream';
    return new Response(blob.stream, {
        headers: {
            'Content-Type': mime,
            'Content-Length': String(blob.blob.size),
            'Content-Disposition': contentDisposition(file.filename),
            'X-Content-Type-Options': 'nosniff',
            'Content-Security-Policy': "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; sandbox",
            // privat: nur der Browser dieses Nutzers (und der Service Worker für offline) darf es aufheben
            'Cache-Control': 'private, max-age=31536000, immutable',
        },
    });
};

/** Ticket löschen: Zeile und Datei im Speicher */
export const DELETE: RequestHandler = async ({ locals, params }) => {
    const token = blobToken();
    const trip = await requireTrip(locals.user, params.id);
    const path = await deleteBookingFile(trip.id, fileId(params.fileId), locals.user!.id);
    if (!path) error(404, 'Dieses Ticket wurde inzwischen gelöscht.');
    // Bleibt der Blob hier liegen (Netz), räumt ihn der tägliche Lauf auf
    await del(path, { token }).catch((e) => console.error('tickets delete failed', path, e));
    return new Response(null, { status: 204 });
};
