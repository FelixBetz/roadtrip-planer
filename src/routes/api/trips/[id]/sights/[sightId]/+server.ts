import { json, error } from '@sveltejs/kit';
import { updateSight, deleteSight } from '$lib/db.js';
import { requireTrip } from '$lib/server/trip.js';
import { parseSight } from '$lib/sights.js';
import type { RequestHandler } from './$types.js';

const GONE = 'Diese Sehenswürdigkeit wurde inzwischen von jemand anderem gelöscht.';

function sightId(param: string): number {
    const id = parseInt(param, 10);
    if (isNaN(id)) error(404, GONE);
    return id;
}

/** Abhaken, umbenennen oder verlegen (nur die übergebenen Felder) */
export const PATCH: RequestHandler = async ({ locals, params, request }) => {
    const trip = await requireTrip(locals.user, params.id);
    const id = sightId(params.sightId);
    let body: Record<string, unknown>;
    try { body = await request.json(); } catch { error(400, 'Invalid JSON'); }
    const d = parseSight(body ?? {}, true);
    if ('error' in d) error(400, d.error);
    const sight = await updateSight(trip.id, id, d, locals.user!.id);
    if (!sight) error(404, GONE);
    return json(sight);
};

export const DELETE: RequestHandler = async ({ locals, params }) => {
    const trip = await requireTrip(locals.user, params.id);
    if (!(await deleteSight(trip.id, sightId(params.sightId), locals.user!.id))) error(404, GONE);
    return new Response(null, { status: 204 });
};
