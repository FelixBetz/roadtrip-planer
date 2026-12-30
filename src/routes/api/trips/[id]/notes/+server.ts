import { json, error } from '@sveltejs/kit';
import { getNotes, createNote, countNotes, notesReady } from '$lib/db.js';
import { requireTrip } from '$lib/server/trip.js';
import { parseNote, MAX_NOTES } from '$lib/notes.js';
import type { RequestHandler } from './$types.js';

const NOT_READY = 'Notizen sind auf diesem Server noch nicht eingerichtet (npm run setup-db).';

/** Alle Notizen der Reise */
export const GET: RequestHandler = async ({ locals, params }) => {
    const trip = await requireTrip(locals.user, params.id);
    return json(await getNotes(trip.id));
};

/** Neue Notiz. Pflicht ist nur title. */
export const POST: RequestHandler = async ({ locals, params, request }) => {
    const trip = await requireTrip(locals.user, params.id);
    if (!(await notesReady())) error(503, NOT_READY);
    let body: Record<string, unknown>;
    try { body = await request.json(); } catch { error(400, 'Invalid JSON'); }
    const d = parseNote(body ?? {}, false);
    if ('error' in d) error(400, d.error);
    if ((await countNotes(trip.id)) >= MAX_NOTES) error(400, `Maximal ${MAX_NOTES} Notizen pro Reise.`);
    const note = await createNote(trip.id, {
        title: d.title!, kind: d.kind ?? 'text', body: d.body ?? '', items: d.items ?? [], pinned: d.pinned ?? false,
    }, locals.user!.id);
    return json(note, { status: 201 });
};
