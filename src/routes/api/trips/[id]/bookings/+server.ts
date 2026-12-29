import { json, error } from '@sveltejs/kit';
import { getBookings, createBooking, getAllStops } from '$lib/db.js';
import { requireTrip } from '$lib/server/trip.js';
import { parseBooking, nextPlannedDate, bookingDate } from '$lib/bookings.js';
import type { RequestHandler } from './$types.js';

const MAX_BOOKINGS = 500;

/** Alle Buchungen der Reise */
export const GET: RequestHandler = async ({ locals, params }) => {
    const trip = await requireTrip(locals.user, params.id);
    return json(await getBookings(trip.id));
};

/**
 * Neue Buchung. Pflicht sind title und stop_id, alles andere ist optional.
 * Wird sie gleich als gebucht angelegt, merkt sie sich das Datum laut Plan (planned_date).
 */
export const POST: RequestHandler = async ({ locals, params, request }) => {
    const trip = await requireTrip(locals.user, params.id);
    let body: Record<string, unknown>;
    try { body = await request.json(); } catch { error(400, 'Invalid JSON'); }
    const d = parseBooking(body ?? {}, false);
    if ('error' in d) error(400, d.error);
    if ((await getBookings(trip.id)).length >= MAX_BOOKINGS) error(400, `Maximal ${MAX_BOOKINGS} Buchungen pro Reise.`);

    const status = d.status ?? 'idea';
    const where = { stop_id: d.stop_id!, day_offset: d.day_offset ?? 0 };
    const computed = status === 'booked' ? bookingDate(await getAllStops(trip.id), trip.start_date, where) : null;
    const booking = await createBooking(trip.id, {
        ...where,
        planned_date: nextPlannedDate(null, status, d.planned_date, computed),
        title: d.title!,
        kind: d.kind ?? 'other',
        start_time: d.start_time ?? '',
        end_time: d.end_time ?? '',
        people: d.people ?? 0,
        price_cents: d.price_cents ?? 0,
        booking_ref: d.booking_ref ?? '',
        url: d.url ?? '',
        notes: d.notes ?? '',
        status,
        address: d.address ?? '',
        lat: d.lat ?? null,
        lon: d.lon ?? null,
    }, locals.user!.id);
    if (!booking) error(404, 'Dieser Ort wurde inzwischen von jemand anderem gelöscht.');
    return json(booking, { status: 201 });
};
