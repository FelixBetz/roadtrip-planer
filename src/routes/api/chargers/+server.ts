import { json, error } from '@sveltejs/kit';
import { chargersAlongRoute, ChargerError } from '$lib/server/chargers.js';
import type { RequestHandler } from './$types.js';

/** Ladestationen entlang einer Route. Body: { points: [lat, lon][], distanceKm?, minKw? } */
export const POST: RequestHandler = async ({ request }) => {
    let body: Record<string, unknown>;
    try { body = await request.json(); } catch { error(400, 'Invalid JSON'); }

    const raw = Array.isArray(body.points) ? body.points : [];
    const points = raw
        .filter((p): p is [number, number] => Array.isArray(p) && Number.isFinite(p[0]) && Number.isFinite(p[1]))
        .slice(0, 20000);
    if (points.length < 2) error(400, 'Route fehlt.');
    const distanceKm = Math.min(10, Math.max(0.5, Number(body.distanceKm) || 2));
    const minKw = Math.min(400, Math.max(0, Number(body.minKw) || 0));

    try {
        return json(await chargersAlongRoute(points, distanceKm, minKw));
    } catch (e) {
        if (e instanceof ChargerError) error(e.status, e.message);
        throw e;
    }
};
