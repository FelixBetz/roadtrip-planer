import { error } from '@sveltejs/kit';
import { requireTrip, loadTripState } from '$lib/server/trip.js';
import { buildIcs } from '$lib/ics.js';
import { attachment } from '$lib/download.js';
import type { RequestHandler } from './$types.js';

/** Fahr- und Erkundungstage, Check-in und Check-out und gebuchte Buchungen als Kalenderdatei zum Importieren. */
export const GET: RequestHandler = async ({ locals, params }) => {
    const trip = await requireTrip(locals.user, params.id);
    const { stops, route, bookings } = await loadTripState(trip);
    if (stops.length < 2) error(400, 'Die Reise hat noch keine Fahrtage: mindestens zwei Orte eintragen.');
    const ics = buildIcs(trip, stops, route, new Date(), bookings);
    if (!ics) error(400, 'Für den Kalender braucht die Reise ein Startdatum (in der Planung eintragen).');
    return new Response(ics, {
        headers: {
            'Content-Type': 'text/calendar; charset=utf-8',
            'Content-Disposition': attachment(trip.name, 'ics'),
            'Cache-Control': 'no-store',
        },
    });
};
