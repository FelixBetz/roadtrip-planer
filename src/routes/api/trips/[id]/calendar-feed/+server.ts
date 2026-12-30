import { json } from '@sveltejs/kit';
import { requireTrip } from '$lib/server/trip.js';
import { googleSubscribeUrl, hashToken, newToken } from '$lib/security.js';
import { createCalendarFeed, deleteCalendarFeed, getCalendarFeed } from '$lib/server/accounts.js';
import type { RequestHandler } from './$types.js';

/** Abo-Status für die Oberfläche, mit Link zum Kopieren (fehlt bei Abos, die vor dem 2026-12-30 entstanden). */
async function feedState(tripId: number, userId: number, origin: string) {
    const f = await getCalendarFeed(tripId, userId);
    if (!f) return null;
    const url = f.token ? `${origin}/cal/${f.token}.ics` : null;
    return { with_refs: f.with_refs, created_at: f.created_at, last_fetch: f.last_fetch, url, google: url && googleSubscribeUrl(url) };
}

/** Eigenes Kalender-Abo zu dieser Reise: Einstellungen, letzter Abruf und der Link. */
export const GET: RequestHandler = async ({ locals, params, url }) => {
    const trip = await requireTrip(locals.user, params.id);
    return json(await feedState(trip.id, locals.user!.id, url.origin));
};

/** Neuer geheimer Link; ein älterer dieser Person hört sofort auf zu liefern. */
export const POST: RequestHandler = async ({ locals, params, request, url }) => {
    const trip = await requireTrip(locals.user, params.id);
    const body = await request.json().catch(() => ({}));
    const withRefs = body?.with_refs === true;
    const token = newToken();
    await createCalendarFeed(trip.id, locals.user!.id, token, hashToken(token), withRefs);
    return json(await feedState(trip.id, locals.user!.id, url.origin));
};

/** Abo abschalten: der Link liefert danach nichts mehr. */
export const DELETE: RequestHandler = async ({ locals, params }) => {
    const trip = await requireTrip(locals.user, params.id);
    await deleteCalendarFeed(trip.id, locals.user!.id);
    return json(null);
};
