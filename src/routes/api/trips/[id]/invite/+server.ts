import { json, error } from '@sveltejs/kit';
import { requireTrip } from '$lib/server/trip.js';
import { hashToken, inviteExpiresAt, newToken } from '$lib/security.js';
import { createInvite, getInvite, revokeInvites } from '$lib/server/accounts.js';
import type { RequestHandler } from './$types.js';

/** Einladungslinks verwaltet nur der Besitzer. */
async function ownTrip(user: App.Locals['user'], id: string) {
    const trip = await requireTrip(user, id);
    if (trip.user_id !== user!.id) error(403, 'Nur der Besitzer kann einladen.');
    return trip;
}

/** Ob ein Link gilt und bis wann (den Link selbst kennt nur, wer ihn erzeugt hat). */
export const GET: RequestHandler = async ({ locals, params }) => {
    const trip = await ownTrip(locals.user, params.id);
    return json(await getInvite(trip.id));
};

/** Neuer Link (7 Tage, mehrfach nutzbar); ein älterer gilt danach nicht mehr. */
export const POST: RequestHandler = async ({ locals, params, url }) => {
    const trip = await ownTrip(locals.user, params.id);
    const token = newToken();
    const expires = inviteExpiresAt(new Date());
    await createInvite(trip.id, hashToken(token), locals.user!.id, expires);
    return json({ url: `${url.origin}/invite/${token}`, expires_at: expires.toISOString() });
};

export const DELETE: RequestHandler = async ({ locals, params }) => {
    const trip = await ownTrip(locals.user, params.id);
    await revokeInvites(trip.id);
    return json(null);
};
