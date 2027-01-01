import { json, error } from '@sveltejs/kit';
import { updateStop, dayTimesReady, type StopUpdate } from '$lib/db.js';
import { requireTrip } from '$lib/server/trip.js';
import { url, time, price, lodgingCoord, parkingKind } from '$lib/lodging.js';
import type { StopKind } from '$lib/types.js';
import type { RequestHandler } from './$types.js';

/** Texte/Erkundungstage eines Stopps ändern. Die Route rechnet erst der nächste Abruf neu (bei neuen Unterkunftskoordinaten). */
export const PATCH: RequestHandler = async ({ locals, params, request }) => {
    const trip = await requireTrip(locals.user, params.id);
    const stopId = parseInt(params.stopId, 10);
    if (isNaN(stopId)) error(404, 'Stopp nicht gefunden');
    let body: Record<string, unknown>;
    try { body = await request.json(); } catch { error(400, 'Invalid JSON'); }

    const data: StopUpdate = {};
    if (typeof body.name === 'string') data.name = body.name.slice(0, 120);
    if (body.kind === 'stage' || body.kind === 'poi' || body.kind === 'via') data.kind = body.kind as StopKind;
    if (typeof body.notes === 'string') data.notes = body.notes.slice(0, 5000);
    if (typeof body.rest_notes === 'string') data.rest_notes = body.rest_notes.slice(0, 5000);
    if (typeof body.lodging_name === 'string') data.lodging_name = body.lodging_name.slice(0, 200);
    if (typeof body.lodging_address === 'string') data.lodging_address = body.lodging_address.slice(0, 500);
    if (typeof body.lodging_url === 'string') data.lodging_url = url(body.lodging_url);
    if (typeof body.lodging_checkin === 'string') data.lodging_checkin = time(body.lodging_checkin);
    if (typeof body.lodging_checkout === 'string') data.lodging_checkout = time(body.lodging_checkout);
    if (body.lodging_price !== undefined) data.lodging_price = price(body.lodging_price);
    if (typeof body.lodging_booking_ref === 'string') data.lodging_booking_ref = body.lodging_booking_ref.slice(0, 100);
    if (typeof body.lodging_phone === 'string') data.lodging_phone = body.lodging_phone.slice(0, 50);
    // Koordinaten gehören zur Adresse. Kommt nur eine Adresse, verwirft updateStop sie, wenn die Adresse sich ändert.
    if ('lodging_lat' in body) {
        const c = lodgingCoord(body.lodging_lat, body.lodging_lon);
        data.lodging_lat = c?.lat ?? null;
        data.lodging_lon = c?.lon ?? null;
    }
    if (body.parking_kind !== undefined) data.parking_kind = parkingKind(body.parking_kind);
    if (body.parking_price !== undefined) data.parking_price = price(body.parking_price);
    if (typeof body.parking_address === 'string') data.parking_address = body.parking_address.slice(0, 500);
    if (typeof body.parking_notes === 'string') data.parking_notes = body.parking_notes.slice(0, 1000);
    if ('parking_lat' in body) {
        const c = lodgingCoord(body.parking_lat, body.parking_lon);
        data.parking_lat = c?.lat ?? null;
        data.parking_lon = c?.lon ?? null;
    }
    if (typeof body.lodging_ztl === 'boolean') data.lodging_ztl = body.lodging_ztl;
    if (typeof body.lodging_ztl_reported === 'boolean') data.lodging_ztl_reported = body.lodging_ztl_reported;
    if (body.rest_days !== undefined) data.rest_days = Math.min(30, Math.max(0, Math.round(Number(body.rest_days)) || 0));
    if (body.visit_minutes !== undefined) data.visit_minutes = Math.min(1440, Math.max(0, Math.round(Number(body.visit_minutes)) || 0));
    if (typeof body.depart_time === 'string') data.depart_time = time(body.depart_time);
    if (body.break_minutes !== undefined) data.break_minutes = Math.min(1440, Math.max(0, Math.round(Number(body.break_minutes)) || 0));
    if (('depart_time' in data || 'break_minutes' in data) && !(await dayTimesReady())) {
        error(503, 'Abfahrt und Pausen gehen erst nach einem Update der Datenbank.');
    }

    const stop = await updateStop(trip.id, stopId, data, locals.user!.id);
    if (!stop) error(404, 'Dieser Ort wurde inzwischen von jemand anderem gelöscht.');
    return json(stop);
};
