import { json, error } from '@sveltejs/kit';
import { env } from '$env/dynamic/private';
import { cronAuthorized } from '$lib/cron.js';
import { berlinDate, eveningMessage } from '$lib/push.js';
import { addDays } from '$lib/today.js';
import { notifyTrips } from '$lib/server/push.js';
import type { RequestHandler } from './$types.js';

/**
 * Abends (Vercel Cron, siehe vercel.json, ca. 18-19 Uhr deutscher Zeit): was für morgen noch offen ist;
 * ist nichts offen, gibt es keine Nachricht. Schutz wie /api/cron/tickets.
 */
export const GET: RequestHandler = async ({ request }) => {
    if (!cronAuthorized(request.headers.get('authorization'), env.CRON_SECRET)) error(401, 'unauthorized');
    return json(await notifyTrips('evening_open', addDays(berlinDate(new Date()), 1), eveningMessage));
};
