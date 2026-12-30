import { json, error } from '@sveltejs/kit';
import { setNoteItemDone } from '$lib/db.js';
import { requireTrip } from '$lib/server/trip.js';
import type { RequestHandler } from './$types.js';

/** Einen Punkt abhaken oder freigeben: { done: true | false }. Die übrigen Punkte bleiben unberührt. */
export const PATCH: RequestHandler = async ({ locals, params, request }) => {
    const trip = await requireTrip(locals.user, params.id);
    const id = parseInt(params.noteId, 10);
    if (isNaN(id) || !/^[A-Za-z0-9_-]{1,40}$/.test(params.itemId)) error(404, 'Punkt nicht gefunden');
    let body: Record<string, unknown>;
    try { body = await request.json(); } catch { error(400, 'Invalid JSON'); }
    if (typeof body?.done !== 'boolean') error(400, 'done fehlt');
    const note = await setNoteItemDone(trip.id, id, params.itemId, body.done, locals.user!.id);
    if (!note) error(404, 'Diese Notiz oder dieser Punkt wurde inzwischen von jemand anderem gelöscht.');
    return json(note);
};
