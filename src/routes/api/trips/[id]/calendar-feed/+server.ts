import { json } from '@sveltejs/kit';
import { requireTrip } from '$lib/server/trip.js';
import { googleSubscribeUrl, hashToken, newToken } from '$lib/security.js';
import { createCalendarFeed, deleteCalendarFeed, getCalendarFeed } from '$lib/server/accounts.js';
import type { RequestHandler } from './$types.js';

/** Eigenes Kalender-Abo zu dieser Reise: ob es eins gibt (den Link selbst zeigt nur POST, einmal). */
export const GET: RequestHandler = async ({ locals, params }) => {
    const trip = await requireTrip(locals.user, params.id);
    return json(await getCalendarFeed(trip.id, locals.user!.id));
};

/** Neuer geheimer Link; ein älterer dieser Person hört sofort auf zu liefern. */
export const POST: RequestHandler = async ({ locals, params, request, url }) => {
    const trip = await requireTrip(locals.user, params.id);
    const body = await request.json().catch(() => ({}));
    const withRefs = body?.with_refs === true;
    const token = newToken();
    await createCalendarFeed(trip.id, locals.user!.id, hashToken(token), withRefs);
    const feedUrl = `${url.origin}/cal/${token}.ics`;
    return json({ url: feedUrl, google: googleSubscribeUrl(feedUrl), feed: await getCalendarFeed(trip.id, locals.user!.id) });
};

/** Abo abschalten: der Link liefert danach nichts mehr. */
export const DELETE: RequestHandler = async ({ locals, params }) => {
    const trip = await requireTrip(locals.user, params.id);
    await deleteCalendarFeed(trip.id, locals.user!.id);
    return json(null);
};
