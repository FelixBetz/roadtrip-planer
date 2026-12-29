import { error } from '@sveltejs/kit';
import { requireTrip, loadTripState } from '$lib/server/trip.js';
import { buildGpx } from '$lib/gpx.js';
import { attachment } from '$lib/download.js';
import type { RequestHandler } from './$types.js';

/** Route der Reise fürs Navi; mit ?tag=<n> nur dieser Fahrtag. */
export const GET: RequestHandler = async ({ locals, params, url }) => {
    const trip = await requireTrip(locals.user, params.id);
    const { stops, route } = await loadTripState(trip);
    if (stops.length < 2) error(400, 'Die Reise hat noch keine Route: mindestens zwei Orte eintragen.');
    const tag = url.searchParams.get('tag');
    const day = tag ? parseInt(tag, 10) : undefined;
    if (tag && !(day! > 0)) error(400, 'Ungültiger Tag');
    return new Response(buildGpx(trip, stops, route, day), {
        headers: {
            'Content-Type': 'application/gpx+xml; charset=utf-8',
            'Content-Disposition': attachment(day ? `${trip.name} Tag ${day}` : trip.name, 'gpx'),
            'Cache-Control': 'no-store',
        },
    });
};
