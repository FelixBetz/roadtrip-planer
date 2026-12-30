import { json, error } from '@sveltejs/kit';
import { env } from '$env/dynamic/private';
import { cronAuthorized } from '$lib/cron.js';
import { berlinDate, morningMessage } from '$lib/push.js';
import { notifyTrips } from '$lib/server/push.js';
import type { RequestHandler } from './$types.js';

/**
 * Morgens (Vercel Cron, siehe vercel.json, ca. 7-8 Uhr deutscher Zeit): Tagesüberblick an alle
 * Mitglieder einer heute laufenden Reise, die ihn eingeschaltet haben. Schutz wie /api/cron/tickets.
 */
export const GET: RequestHandler = async ({ request }) => {
    if (!cronAuthorized(request.headers.get('authorization'), env.CRON_SECRET)) error(401, 'unauthorized');
    return json(await notifyTrips('morning_summary', berlinDate(new Date()), morningMessage));
};
