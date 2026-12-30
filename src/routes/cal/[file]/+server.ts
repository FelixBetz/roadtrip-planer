import { error } from '@sveltejs/kit';
import { getTrip } from '$lib/db.js';
import { loadTripState } from '$lib/server/trip.js';
import { findCalendarFeed } from '$lib/server/accounts.js';
import { calendarFeedToken, hashToken } from '$lib/security.js';
import { buildIcs } from '$lib/ics.js';
import type { RequestHandler } from './$types.js';

/**
 * Kalender-Abo ohne Anmeldung: Google Kalender & Co. holen diese Adresse selbst ab, der geheime Token
 * im Pfad ersetzt das Login. Unbekannter, abgeschalteter oder neu erzeugter Link: 404, ohne zu verraten, warum.
 */
export const GET: RequestHandler = async ({ params }) => {
    const token = calendarFeedToken(params.file);
    const feed = token ? await findCalendarFeed(hashToken(token)) : null;
    const trip = feed ? await getTrip(feed.trip_id) : null;
    if (!feed || !trip) error(404, 'Kalender nicht gefunden');
    const { stops, route, bookings } = await loadTripState(trip);
    // Ohne Startdatum oder Orte ein leerer Kalender statt eines Fehlers: das Abo bleibt bestehen und
    // füllt sich, sobald die Reise geplant ist.
    const ics = (stops.length >= 2 && buildIcs(trip, stops, route, new Date(), bookings, { refs: feed.with_refs, refreshHours: 4, timeZone: 'Europe/Berlin' }))
        || `BEGIN:VCALENDAR\r\nVERSION:2.0\r\nPRODID:-//roadtrip-planer//DE\r\nCALSCALE:GREGORIAN\r\nMETHOD:PUBLISH\r\nEND:VCALENDAR\r\n`;
    return new Response(ics, {
        headers: {
            'Content-Type': 'text/calendar; charset=utf-8',
            'Cache-Control': 'no-store',
            'X-Robots-Tag': 'noindex',
            'Referrer-Policy': 'no-referrer',
        },
    });
};
