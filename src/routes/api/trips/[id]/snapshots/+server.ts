import { json, error } from '@sveltejs/kit';
import { countSnapshots, createSnapshot, getAllStops, getSnapshots, snapshotsReady } from '$lib/db.js';
import { requireTrip } from '$lib/server/trip.js';
import { defaultSnapshotName, makeSnapshot } from '$lib/snapshots.js';
import type { RequestHandler } from './$types.js';

const MAX_SNAPSHOTS = 30;

/** Zwischenstände der Reise; ready: false, solange die Datenbank die Tabelle noch nicht hat (setup-db) */
export const GET: RequestHandler = async ({ locals, params }) => {
    const trip = await requireTrip(locals.user, params.id);
    if (!(await snapshotsReady())) return json({ ready: false, snapshots: [] });
    return json({ ready: true, snapshots: await getSnapshots(trip.id) });
};

/** Jetzigen Stand der Planung sichern. Body: { name?, fallback? } (fallback: Name mit der Uhrzeit des Geräts) */
export const POST: RequestHandler = async ({ locals, params, request }) => {
    const trip = await requireTrip(locals.user, params.id);
    if (!(await snapshotsReady())) error(503, 'Zwischenstände sind noch nicht eingerichtet.');
    let body: Record<string, unknown> = {};
    try { body = await request.json(); } catch { /* leer = Name aus der Uhrzeit */ }
    if ((await countSnapshots(trip.id)) >= MAX_SNAPSHOTS) error(400, `Höchstens ${MAX_SNAPSHOTS} Zwischenstände pro Reise; lösch erst einen alten.`);
    const name = (typeof body.name === 'string' ? body.name.trim().slice(0, 80) : '')
        || (typeof body.fallback === 'string' && body.fallback.trim() ? body.fallback.trim().slice(0, 80) : defaultSnapshotName(new Date()));
    await createSnapshot(trip.id, name, makeSnapshot(trip, await getAllStops(trip.id)), locals.user!.id);
    return json({ ready: true, snapshots: await getSnapshots(trip.id) });
};
