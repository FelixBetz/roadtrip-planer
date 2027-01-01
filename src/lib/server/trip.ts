import { error } from '@sveltejs/kit';
import { getTrip, getTripRoute, setTripRoute, isTripMember, getAllStops, getBookings, getBookingFiles, lodgingFilesReady, getNotes, notesReady, getSights, sightsReady, sightExtrasReady } from '$lib/db.js';
import { ticketsEnabled } from './blob.js';
import { computeRoute, routeKey, RoutingError, type RouteOptions } from './routing.js';
import type { Booking, BookingFile, RouteData, Sight, Stop, Trip, TripNote, User } from '$lib/types.js';
import { routePoint } from '$lib/lodging.js';

/** Lädt die Reise und prüft, dass der eingeloggte Nutzer sie besitzt oder sie mit ihm geteilt ist. */
export async function requireTrip(user: User | null, idParam: string): Promise<Trip> {
    if (!user) error(401, 'Nicht angemeldet');
    const id = parseInt(idParam, 10);
    if (isNaN(id)) error(404, 'Reise nicht gefunden');
    const trip = await getTrip(id);
    if (!trip) error(404, 'Reise nicht gefunden');
    if (trip.user_id !== user.id && !(await isTripMember(trip.id, user.id))) error(403, 'Nicht berechtigt');
    return trip;
}

export function routeOptions(trip: Trip): RouteOptions {
    return { avoidHighways: Boolean(trip.avoid_highways), avoidTolls: Boolean(trip.avoid_tolls) };
}

export interface RouteState {
    route: RouteData | null;
    routeError: string | null;
}

/**
 * Liefert die zu den Stopps passende Route. Ist die gespeicherte Route veraltet
 * (Stopps oder Optionen geändert), wird neu berechnet und gespeichert.
 */
export async function ensureRoute(trip: Trip, stops: Stop[]): Promise<RouteState> {
    if (stops.length < 2) {
        return { route: null, routeError: null };
    }
    const opts = routeOptions(trip);
    // Etappenziele mit Unterkunftskoordinaten werden an der Unterkunft angefahren
    const points = stops.map(routePoint);
    const cached = await getTripRoute(trip.id);
    if (cached && cached.key === routeKey(points, opts)) {
        return { route: cached, routeError: null };
    }
    try {
        const route = await computeRoute(points, opts);
        await setTripRoute(trip.id, route);
        return { route, routeError: null };
    } catch (e) {
        const msg = e instanceof RoutingError ? e.message : 'Routing-Dienst nicht erreichbar.';
        console.error('Routing failed:', e);
        return { route: null, routeError: msg };
    }
}

/**
 * Kompletter aktueller Stand einer Reise (für Seitenaufruf, Abgleich und Konflikte), mit Buchungen
 * und ihren Tickets: so sind sie auf allen Seiten der Reise da und offline lesbar wie der Rest.
 * Ohne Blob-Speicher (kein BLOB_READ_WRITE_TOKEN) ist ticketsOn false und es gibt keine Tickets.
 * lodgingFilesOn: Bestätigungen für Unterkünfte gehen (Blob-Speicher und Datenbank mit setup-db).
 * notes: allgemeine Notizen der Reise; notesOn: die Datenbank hat schon die Tabelle (setup-db).
 * sights: Sehenswürdigkeiten je Ort; sightsOn: die Datenbank hat schon die Tabelle (setup-db);
 * sightExtrasOn: auch Notiz und Bilder (Bilder zusätzlich nur mit ticketsOn).
 */
export async function loadTripState(trip: Trip): Promise<{ trip: Trip; stops: Stop[]; bookings: Booking[]; tickets: BookingFile[]; ticketsOn: boolean; lodgingFilesOn: boolean; notes: TripNote[]; notesOn: boolean; sights: Sight[]; sightsOn: boolean; sightExtrasOn: boolean } & RouteState> {
    const ticketsOn = ticketsEnabled();
    const [stops, bookings, tickets, notes, notesOn, sights, sightsOn] = await Promise.all([
        getAllStops(trip.id), getBookings(trip.id), ticketsOn ? getBookingFiles(trip.id) : Promise.resolve([]),
        getNotes(trip.id), notesReady(), getSights(trip.id), sightsReady(),
    ]);
    const sightExtrasOn = sightsOn && (await sightExtrasReady());
    const lodgingFilesOn = ticketsOn && (await lodgingFilesReady());
    return { trip, stops, bookings, tickets, ticketsOn, lodgingFilesOn, notes, notesOn, sights, sightsOn, sightExtrasOn, ...(await ensureRoute(trip, stops)) };
}
