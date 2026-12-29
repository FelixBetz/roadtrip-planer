/**
 * Buchungen (Museen, Führungen, Fähren …): an welchem Tag sie liegen, ob sich dieser Tag seit dem
 * Buchen verschoben hat, welche noch offen sind, und Prüfen der Eingaben (Server).
 * Daten als ISO-Text „JJJJ-MM-TT“.
 */
import { buildPlan, type TripPlan } from './plan.js';
import { addDays } from './today.js';
import { url, time, lodgingCoord } from './lodging.js';
import type { Booking, BookingKind, BookingStatus, Stop } from './types.js';

export const BOOKING_KINDS: BookingKind[] = ['museum', 'tour', 'event', 'ferry', 'restaurant', 'other'];
export const BOOKING_STATUSES: BookingStatus[] = ['idea', 'to_book', 'booked'];

export const BOOKING_KIND_LABEL: Record<BookingKind, string> = {
    museum: 'Museum',
    tour: 'Führung',
    event: 'Event',
    ferry: 'Fähre',
    restaurant: 'Restaurant',
    other: 'Sonstiges',
};

export const BOOKING_STATUS_LABEL: Record<BookingStatus, string> = {
    idea: 'Idee',
    to_book: 'noch buchen',
    booked: 'gebucht',
};

const ISO = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Nummer des Reisetags (1-basiert) für einen Ort und day_offset; null, wenn es den Tag nicht gibt.
 * Etappenziel: 0 = Ankunft, 1..n = Ruhetag n. Zwischenziel: nur 0 (der Fahrtag). Startort: 0 = erster Tag.
 */
function dayNumber(plan: TripPlan, stops: Stop[], stopId: number, offset: number): number | null {
    if (stops[0]?.id === stopId) return offset === 0 && plan.days.length ? 1 : null;
    for (const d of plan.days) {
        if (d.type === 'drive') {
            if (offset === 0 && (d.to.id === stopId || d.pois.some((p) => p.stop.id === stopId))) return d.dayNumber;
        } else if (offset > 0 && d.at.id === stopId && d.restIndex === offset) {
            return d.dayNumber;
        }
    }
    return null;
}

/** Datum einer Buchung laut aktuellem Plan; null ohne Startdatum oder wenn es den Tag nicht (mehr) gibt */
export function bookingDate(stops: Stop[], startDate: string, b: Pick<Booking, 'stop_id' | 'day_offset'>): string | null {
    if (!ISO.test(startDate)) return null;
    const n = dayNumber(buildPlan(stops, null, ''), stops, b.stop_id, b.day_offset);
    return n === null ? null : addDays(startDate, n - 1);
}

export interface ShiftedBooking {
    booking: Booking;
    planned: string;
    /** Datum laut Plan; null = den Tag gibt es nicht mehr (z.B. weniger Ruhetage) */
    actual: string | null;
}

/** Gebuchte Buchungen, deren Tag laut Plan nicht mehr zum Datum beim Buchen passt */
export function shiftedBookings(bookings: Booking[], stops: Stop[], startDate: string): ShiftedBooking[] {
    if (!ISO.test(startDate)) return [];
    return bookings.flatMap((b) => {
        if (b.status !== 'booked' || !b.planned_date) return [];
        const actual = bookingDate(stops, startDate, b);
        return actual === b.planned_date ? [] : [{ booking: b, planned: b.planned_date, actual }];
    });
}

/** Für „Was fehlt noch?“: Buchungen, die nur Idee sind oder noch gebucht werden müssen */
export function openBookings(bookings: Booking[]): Booking[] {
    return bookings.filter((b) => b.status === 'idea' || b.status === 'to_book');
}

/**
 * planned_date nach einer Änderung. Wird eine Buchung gebucht, gilt das Datum laut Plan;
 * bleibt sie gebucht, bleibt ihr Datum („Datum übernehmen“ setzt es ausdrücklich).
 * Nicht gebucht hat sie kein Datum.
 */
export function nextPlannedDate(
    prev: Pick<Booking, 'status' | 'planned_date'> | null,
    status: BookingStatus,
    explicit: string | undefined,
    computed: string | null,
): string {
    if (status !== 'booked') return '';
    if (explicit) return explicit;
    if (prev?.status === 'booked' && prev.planned_date) return prev.planned_date;
    return computed ?? '';
}

/** Felder, die beim Anlegen und Ändern übernommen werden */
export type BookingInput = Partial<Pick<Booking,
    'stop_id' | 'day_offset' | 'planned_date' | 'title' | 'kind' | 'start_time' | 'end_time' | 'people'
    | 'price_cents' | 'booking_ref' | 'url' | 'notes' | 'status' | 'address' | 'lat' | 'lon'>>;

const MAX_CENTS = 100_000_000; // 1 Mio. €

function int(v: unknown, min: number, max: number): number {
    const n = Math.round(Number(v));
    return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : min;
}

/**
 * Eingaben einer Buchung prüfen und begrenzen. partial = Ändern: nur übergebene Felder.
 * Anlegen braucht Name und Ort. Ob der Ort zur Reise gehört, prüft die Datenbank.
 */
export function parseBooking(body: Record<string, unknown>, partial: boolean): BookingInput | { error: string } {
    const has = (k: string) => k in body && body[k] !== undefined;
    const out: BookingInput = {};

    if (has('title') || !partial) {
        const t = typeof body.title === 'string' ? body.title.trim().slice(0, 200) : '';
        if (!t) return { error: 'Bitte einen Namen eingeben.' };
        out.title = t;
    }
    if (has('stop_id') || !partial) {
        if (!Number.isInteger(body.stop_id)) return { error: 'Bitte einen Ort wählen.' };
        out.stop_id = body.stop_id as number;
    }
    if (has('day_offset')) out.day_offset = int(body.day_offset, 0, 30);
    if (has('kind')) out.kind = BOOKING_KINDS.includes(body.kind as BookingKind) ? (body.kind as BookingKind) : 'other';
    if (has('status')) out.status = BOOKING_STATUSES.includes(body.status as BookingStatus) ? (body.status as BookingStatus) : 'idea';
    if (has('start_time')) out.start_time = time(body.start_time);
    if (has('end_time')) out.end_time = time(body.end_time);
    if (has('people')) out.people = int(body.people, 0, 99);
    if (has('price_cents')) out.price_cents = int(body.price_cents, 0, MAX_CENTS);
    if (has('booking_ref')) out.booking_ref = typeof body.booking_ref === 'string' ? body.booking_ref.trim().slice(0, 100) : '';
    if (has('url')) out.url = url(body.url);
    if (has('notes')) out.notes = typeof body.notes === 'string' ? body.notes.slice(0, 5000) : '';
    if (has('address')) out.address = typeof body.address === 'string' ? body.address.trim().slice(0, 500) : '';
    if (has('planned_date')) out.planned_date = typeof body.planned_date === 'string' && ISO.test(body.planned_date) ? body.planned_date : '';
    // Koordinaten gehören zur eigenen Adresse; ungültige werden verworfen
    if (has('lat') || has('lon')) {
        const c = lodgingCoord(body.lat, body.lon);
        out.lat = c?.lat ?? null;
        out.lon = c?.lon ?? null;
    }
    return out;
}
