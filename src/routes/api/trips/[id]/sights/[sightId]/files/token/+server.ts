import { json, error } from '@sveltejs/kit';
import { randomUUID } from 'node:crypto';
import { generateClientTokenFromReadWriteToken } from '@vercel/blob/client';
import { requireTrip } from '$lib/server/trip.js';
import { blobToken, blobFailure } from '$lib/server/blob.js';
import { requireSight } from '$lib/server/sightFiles.js';
import { getTicketUsage } from '$lib/db.js';
import { checkUpload, sightTicketPath, filesLimit, MAX_FILE_BYTES, UPLOAD_TOKEN_MS } from '$lib/tickets.js';
import type { RequestHandler } from './$types.js';

/** Upload-Erlaubnis für ein Bild zu einer Sehenswürdigkeit (wie bei Buchungen). Body: { filename, mime, size }. */
export const POST: RequestHandler = async ({ locals, params, request }) => {
    const token = blobToken();
    const trip = await requireTrip(locals.user, params.id);
    const sight = await requireSight(trip.id, params.sightId);
    let body: Record<string, unknown>;
    try { body = await request.json(); } catch { error(400, 'Invalid JSON'); }
    const mime = String(body.mime ?? '');
    const size = Number(body.size);
    const problem = checkUpload({ mime, size }, await getTicketUsage(trip.id, { sightId: sight.id }), ...filesLimit({ sightId: sight.id }));
    if (problem) error(400, problem);

    const pathname = sightTicketPath(trip.id, sight.id, randomUUID(), String(body.filename ?? 'bild'));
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
