import { json, error } from '@sveltejs/kit';
import { getSights, createSight, countSights, sightsReady } from '$lib/db.js';
import { requireTrip } from '$lib/server/trip.js';
import { parseSight, MAX_SIGHTS_PER_STOP } from '$lib/sights.js';
import type { RequestHandler } from './$types.js';

const NOT_READY = 'Sehenswürdigkeiten sind auf diesem Server noch nicht eingerichtet (npm run setup-db).';

/** Alle Sehenswürdigkeiten der Reise */
export const GET: RequestHandler = async ({ locals, params }) => {
    const trip = await requireTrip(locals.user, params.id);
    return json(await getSights(trip.id));
};

/** Neue Sehenswürdigkeit an einem Ort. Pflicht: stop_id, title, lat, lon. */
export const POST: RequestHandler = async ({ locals, params, request }) => {
    const trip = await requireTrip(locals.user, params.id);
    if (!(await sightsReady())) error(503, NOT_READY);
    let body: Record<string, unknown>;
    try { body = await request.json(); } catch { error(400, 'Invalid JSON'); }
    const d = parseSight(body ?? {}, false);
    if ('error' in d) error(400, d.error);
    if ((await countSights(trip.id, d.stop_id!)) >= MAX_SIGHTS_PER_STOP) error(400, `Maximal ${MAX_SIGHTS_PER_STOP} Sehenswürdigkeiten pro Ort.`);
    const sight = await createSight(trip.id, {
        stop_id: d.stop_id!, title: d.title!, address: d.address ?? '', lat: d.lat!, lon: d.lon!, done: d.done ?? false, notes: d.notes ?? '',
    }, locals.user!.id);
    if (!sight) error(404, 'Diesen Ort gibt es nicht mehr.');
    return json(sight, { status: 201 });
};
