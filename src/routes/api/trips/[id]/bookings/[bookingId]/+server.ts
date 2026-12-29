import { json, error } from '@sveltejs/kit';
import { getBooking, updateBooking, deleteBooking, getAllStops } from '$lib/db.js';
import { requireTrip } from '$lib/server/trip.js';
import { parseBooking, nextPlannedDate, bookingDate } from '$lib/bookings.js';
import type { RequestHandler } from './$types.js';

function bookingId(param: string): number {
    const id = parseInt(param, 10);
    if (isNaN(id)) error(404, 'Buchung nicht gefunden');
    return id;
}

const GONE = 'Diese Buchung wurde inzwischen von jemand anderem gelöscht.';

/**
 * Felder einer Buchung ändern (nur die übergebenen). planned_date folgt dem Status: beim Buchen
 * und beim Verlegen auf einen anderen Ort oder Tag gilt das Datum laut Plan; „Datum übernehmen“
 * schickt planned_date ausdrücklich.
 */
export const PATCH: RequestHandler = async ({ locals, params, request }) => {
    const trip = await requireTrip(locals.user, params.id);
    const id = bookingId(params.bookingId);
    let body: Record<string, unknown>;
    try { body = await request.json(); } catch { error(400, 'Invalid JSON'); }
    const d = parseBooking(body ?? {}, true);
    if ('error' in d) error(400, d.error);

    const touchesDate = d.status !== undefined || d.planned_date !== undefined
        || d.stop_id !== undefined || d.day_offset !== undefined;
    if (touchesDate) {
        const prev = await getBooking(trip.id, id);
        if (!prev) error(404, GONE);
        const where = { stop_id: d.stop_id ?? prev.stop_id, day_offset: d.day_offset ?? prev.day_offset };
        const moved = where.stop_id !== prev.stop_id || where.day_offset !== prev.day_offset;
        const status = d.status ?? prev.status;
        const computed = status === 'booked' ? bookingDate(await getAllStops(trip.id), trip.start_date, where) : null;
        d.planned_date = nextPlannedDate(moved ? null : prev, status, d.planned_date || undefined, computed);
    }

    const booking = await updateBooking(trip.id, id, d, locals.user!.id);
    if (!booking) error(404, d.stop_id !== undefined ? 'Buchung oder Ort gibt es nicht mehr.' : GONE);
    return json(booking);
};

export const DELETE: RequestHandler = async ({ locals, params }) => {
    const trip = await requireTrip(locals.user, params.id);
    const id = bookingId(params.bookingId);
    if (!(await deleteBooking(trip.id, id, locals.user!.id))) error(404, GONE);
    return new Response(null, { status: 204 });
};
