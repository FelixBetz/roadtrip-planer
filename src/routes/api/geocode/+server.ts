import { json, error } from '@sveltejs/kit';
import { geocode, RoutingError } from '$lib/server/routing.js';
import { lodgingCoord } from '$lib/lodging.js';
import type { RequestHandler } from './$types.js';

export const GET: RequestHandler = async ({ url }) => {
    const q = url.searchParams.get('q')?.trim() ?? '';
    if (q.length < 2) return json([]);
    try {
        // ?lat=&lon= bevorzugt Treffer in der Nähe (Adresse der Unterkunft)
        const near = lodgingCoord(Number(url.searchParams.get('lat') ?? NaN), Number(url.searchParams.get('lon') ?? NaN)) ?? undefined;
        return json(await geocode(q.slice(0, 200), near));
    } catch (e) {
        error(502, e instanceof RoutingError ? e.message : 'Ortssuche nicht erreichbar.');
    }
};
