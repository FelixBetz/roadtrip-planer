import { json, error } from '@sveltejs/kit';
import { deleteSnapshot, getAllStops, getSnapshots, getTrip, pruneAutoSnapshots, restoreSnapshot, VersionConflictError } from '$lib/db.js';
import { requireTrip, loadTripState } from '$lib/server/trip.js';
import { makeSnapshot } from '$lib/snapshots.js';
import type { RequestHandler } from './$types.js';

/** So viele automatische Zwischenstände (vor dem Wiederherstellen) bleiben je Reise */
const KEEP_AUTO = 5;

function snapshotId(param: string): number {
    const id = Number(param);
    if (!Number.isInteger(id) || id <= 0) error(404, 'Zwischenstand nicht gefunden');
    return id;
}

async function readBody(request: Request): Promise<Record<string, unknown>> {
    try { return ((await request.json()) ?? {}) as Record<string, unknown>; } catch { error(400, 'Invalid JSON'); }
}

/**
 * Planung auf diesen Zwischenstand zurücksetzen. Body: { baseVersion: stops_version, before: Name für den
 * automatisch gesicherten jetzigen Stand }. Hat inzwischen jemand die Ortsliste geändert, kommt 409 mit dem
 * aktuellen Stand, damit die Warnung neu berechnet werden kann.
 */
export const POST: RequestHandler = async ({ locals, params, request }) => {
    const trip = await requireTrip(locals.user, params.id);
    const id = snapshotId(params.snapshotId);
    const body = await readBody(request);
    if (typeof body.baseVersion !== 'number') error(400, '{ baseVersion } erwartet');
    const snap = (await getSnapshots(trip.id)).find((s) => s.id === id);
    if (!snap) error(404, 'Zwischenstand nicht gefunden');
    const beforeName = typeof body.before === 'string' && body.before.trim() ? body.before.trim().slice(0, 80) : 'Vor dem Wiederherstellen';
    try {
        await restoreSnapshot(trip.id, body.baseVersion, snap.data, { name: beforeName, data: makeSnapshot(trip, await getAllStops(trip.id)) }, locals.user!.id);
    } catch (e) {
        if (e instanceof VersionConflictError) {
            return json({ conflict: true, ...(await loadTripState((await getTrip(trip.id))!)) }, { status: 409 });
        }
        throw e;
    }
    await pruneAutoSnapshots(trip.id, KEEP_AUTO);
    return json({ ...(await loadTripState((await getTrip(trip.id))!)), snapshots: await getSnapshots(trip.id) });
};

export const DELETE: RequestHandler = async ({ locals, params }) => {
    const trip = await requireTrip(locals.user, params.id);
    if (!(await deleteSnapshot(trip.id, snapshotId(params.snapshotId)))) error(404, 'Zwischenstand nicht gefunden');
    return json({ ready: true, snapshots: await getSnapshots(trip.id) });
};
