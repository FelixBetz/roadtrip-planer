import { json, error } from '@sveltejs/kit';
import { env } from '$env/dynamic/private';
import { list, del } from '@vercel/blob';
import { getAllBlobPaths } from '$lib/db.js';
import { orphanBlobs } from '$lib/tickets.js';
import { cronAuthorized } from '$lib/cron.js';
import type { RequestHandler } from './$types.js';

/**
 * Täglicher Aufräumlauf (Vercel Cron, siehe vercel.json): Tickets ohne Zeile in trip_booking_files
 * löschen, z.B. nach dem Löschen einer Buchung, eines Orts, einer Reise oder eines Kontos.
 * Erst nach 24 Stunden, damit „Rückgängig“ und laufende Uploads sie noch finden.
 * Vercel schickt „Authorization: Bearer <CRON_SECRET>“; ohne CRON_SECRET immer 401.
 * Der Pfad ist in hooks.server.ts ohne Login erreichbar (/api/cron/).
 */
export const GET: RequestHandler = async ({ request }) => {
    if (!cronAuthorized(request.headers.get('authorization'), env.CRON_SECRET)) error(401, 'unauthorized');
    const token = env.BLOB_READ_WRITE_TOKEN;
    if (!token) return json({ deleted: 0, note: 'no blob store' });

    const known = await getAllBlobPaths();
    const now = new Date();
    let cursor: string | undefined;
    let deleted = 0;
    do {
        const page = await list({ prefix: 'trips/', cursor, limit: 1000, token });
        const gone = orphanBlobs(page.blobs, known, now);
        if (gone.length) await del(gone, { token });
        deleted += gone.length;
        cursor = page.hasMore ? page.cursor : undefined;
    } while (cursor);
    console.log('tickets cleanup deleted', deleted);
    return json({ deleted });
};
