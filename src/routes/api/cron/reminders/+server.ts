import { json, error } from '@sveltejs/kit';
import { env } from '$env/dynamic/private';
import { cronAuthorized } from '$lib/cron.js';
import { notifyReminders } from '$lib/server/push.js';
import type { RequestHandler } from './$types.js';

/**
 * Erinnerung vor Buchungen. Aufgerufen alle 5 Minuten (REMINDER_WINDOW_MIN) von der crontab auf dem
 * eigenen Server, nicht von Vercel Cron (der Hobby-Tarif erlaubt nur einmal am Tag); deshalb nicht in
 * vercel.json. Schutz wie /api/cron/tickets.
 */
export const GET: RequestHandler = async ({ request }) => {
    if (!cronAuthorized(request.headers.get('authorization'), env.CRON_SECRET)) error(401, 'unauthorized');
    return json(await notifyReminders(Date.now()));
};
