import { json, error } from '@sveltejs/kit';
import { updateNote, deleteNote } from '$lib/db.js';
import { requireTrip } from '$lib/server/trip.js';
import { parseNote } from '$lib/notes.js';
import type { RequestHandler } from './$types.js';

const GONE = 'Diese Notiz wurde inzwischen von jemand anderem gelöscht.';

function noteId(param: string): number {
    const id = parseInt(param, 10);
    if (isNaN(id)) error(404, GONE);
    return id;
}

/** Felder einer Notiz ändern (nur die übergebenen) */
export const PATCH: RequestHandler = async ({ locals, params, request }) => {
    const trip = await requireTrip(locals.user, params.id);
    const id = noteId(params.noteId);
    let body: Record<string, unknown>;
    try { body = await request.json(); } catch { error(400, 'Invalid JSON'); }
    const d = parseNote(body ?? {}, true);
    if ('error' in d) error(400, d.error);
    const note = await updateNote(trip.id, id, d, locals.user!.id);
    if (!note) error(404, GONE);
    return json(note);
};

export const DELETE: RequestHandler = async ({ locals, params }) => {
    const trip = await requireTrip(locals.user, params.id);
    if (!(await deleteNote(trip.id, noteId(params.noteId), locals.user!.id))) error(404, GONE);
    return new Response(null, { status: 204 });
};
