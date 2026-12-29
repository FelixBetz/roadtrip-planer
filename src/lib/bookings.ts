/**
 * Buchungen (Museen, Führungen, Fähren …): an welchem Tag sie liegen, ob sich dieser Tag seit dem
 * Buchen verschoben hat, welche noch offen sind, und Prüfen der Eingaben (Server).
 * Daten als ISO-Text „JJJJ-MM-TT“.
 */
import { buildPlan, fmtDate, type TripPlan } from './plan.js';
import { addDays } from './today.js';
import { url, time, lodgingCoord } from './lodging.js';
import type { Gap } from './gaps.js';
import type { LodgingEntry } from './lodgingEntries.js';
import type { Expense } from './costs.js';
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

/** Reisetag (1-basiert) einer Buchung laut aktuellem Plan; null, wenn es ihren Tag nicht (mehr) gibt */
export function bookingDay(stops: Stop[], b: Pick<Booking, 'stop_id' | 'day_offset'>): number | null {
    return dayNumber(buildPlan(stops, null, ''), stops, b.stop_id, b.day_offset);
}

export interface DayPlace {
    stop_id: number;
    day_offset: number;
    name: string;
    role: 'Ziel' | 'Zwischenziel' | 'Start' | 'Erkundungstag';
}

export interface TripDay {
    dayNumber: number;
    /** ISO, null ohne Startdatum */
    date: string | null;
    label: string;
    /** Ort des Tages, z.B. „Florenz (Erkundungstag)“ */
    where: string;
    /** Orte des Tages, der übliche zuerst (Ziel des Fahrtags bzw. Ort des Erkundungstags) */
    places: DayPlace[];
}

/**
 * Die Reisetage zum Anlegen einer Buchung über das Datum. Gespeichert wird weiter Ort und
 * day_offset; an einem Fahrtag sind Ziel, Zwischenziele und (am ersten Tag) der Start wählbar.
 */
export function tripDays(stops: Stop[], startDate: string): TripDay[] {
    const plan = buildPlan(stops, null, '');
    const dated = ISO.test(startDate);
    return plan.days.map((d) => {
        const date = dated ? addDays(startDate, d.dayNumber - 1) : null;
        const places: DayPlace[] = d.type === 'drive'
            ? [
                { stop_id: d.to.id, day_offset: 0, name: d.to.name, role: 'Ziel' },
                ...d.pois.map((p): DayPlace => ({ stop_id: p.stop.id, day_offset: 0, name: p.stop.name, role: 'Zwischenziel' })),
                ...(d.from.id === stops[0]?.id ? [{ stop_id: d.from.id, day_offset: 0, name: d.from.name, role: 'Start' as const }] : []),
            ]
            : [{ stop_id: d.at.id, day_offset: d.restIndex, name: d.at.name, role: 'Erkundungstag' }];
        const where = d.type === 'drive' ? d.to.name : `${d.at.name} (Erkundungstag)`;
        const when = date ? ` · ${fmtDate(new Date(date + 'T00:00:00'))}` : '';
        return { dayNumber: d.dayNumber, date, label: `Tag ${d.dayNumber}${when} · ${where}`, where, places };
    });
}

export interface DayGroup {
    day: TripDay | null;
    /** Unterkunft, an der man an diesem Tag ankommt (nur wenn übergeben) */
    lodging: LodgingEntry | null;
    bookings: Booking[];
}

/**
 * Buchungen je Reisetag für die Buchungsseite, nach Uhrzeit; ohne Tag im Plan als letzte Gruppe (day = null).
 * Mit lodging erscheinen auch Tage, an denen nur eine Unterkunft liegt.
 */
export function groupByDay(bookings: Booking[], stops: Stop[], startDate: string, lodging: LodgingEntry[] = []): DayGroup[] {
    const days = tripDays(stops, startDate);
    const { byDay, orphans } = bookingsByDay(bookings, stops);
    const stay = new Map(lodging.map((l) => [l.dayNumber, l]));
    const out: DayGroup[] = days
        .filter((d) => byDay.has(d.dayNumber) || stay.has(d.dayNumber))
        .map((d) => ({ day: d, lodging: stay.get(d.dayNumber) ?? null, bookings: byDay.get(d.dayNumber) ?? [] }));
    if (orphans.length) out.push({ day: null, lodging: null, bookings: [...orphans].sort(byTime) });
    return out;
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

// -- Anzeige ---------------------------------------------------------

export const BOOKING_KIND_ICON: Record<BookingKind, string> = {
    museum: '🏛️',
    tour: '🚶',
    event: '🎫',
    ferry: '⛴️',
    restaurant: '🍽️',
    other: '📌',
};

/** Welche Tage man für eine Buchung an diesem Ort wählen kann; mit Startdatum mit Datum, sonst mit Tagnummer */
export function dayChoices(stops: Stop[], startDate: string, stopId: number): { offset: number; label: string }[] {
    const plan = buildPlan(stops, null, '');
    const s = stops.find((x) => x.id === stopId);
    if (!s) return [];
    const label = (name: string, offset: number) => {
        const n = dayNumber(plan, stops, stopId, offset);
        if (n === null) return name;
        if (!ISO.test(startDate)) return `${name} (Tag ${n})`;
        return `${name} · ${fmtDate(new Date(addDays(startDate, n - 1) + 'T00:00:00'))}`;
    };
    if (stops[0]?.id === stopId) return [{ offset: 0, label: label('Abfahrtstag', 0) }];
    if (s.kind !== 'stage') return [{ offset: 0, label: label('am Fahrtag', 0) }];
    const out = [{ offset: 0, label: label('Ankunftstag', 0) }];
    // am letzten Ziel gibt es keine Ruhetage
    if (stops[stops.length - 1]?.id !== stopId) {
        for (let r = 1; r <= Math.max(0, s.rest_days || 0); r++) out.push({ offset: r, label: label(`Erkundungstag ${r}`, r) });
    }
    return out;
}

const byTime = (a: Booking, b: Booking) =>
    (a.start_time || '99:99').localeCompare(b.start_time || '99:99') || a.title.localeCompare(b.title, 'de');

/** Buchungen je Reisetag (dayNumber), nach Uhrzeit; orphans = für ihren Tag gibt es keinen Reisetag mehr */
export function bookingsByDay(bookings: Booking[], stops: Stop[]): { byDay: Map<number, Booking[]>; orphans: Booking[] } {
    const plan = buildPlan(stops, null, '');
    const byDay = new Map<number, Booking[]>();
    const orphans: Booking[] = [];
    for (const b of bookings) {
        const n = dayNumber(plan, stops, b.stop_id, b.day_offset);
        if (n === null) orphans.push(b);
        else byDay.set(n, [...(byDay.get(n) ?? []), b]);
    }
    for (const list of byDay.values()) list.sort(byTime);
    return { byDay, orphans };
}

/** „15.07.“ aus „2026-07-15“ */
export const shortDate = (iso: string) => `${iso.slice(8, 10)}.${iso.slice(5, 7)}.`;

const stopName = (stops: Stop[], id: number) => stops.find((s) => s.id === id)?.name ?? '';

/** Für „Was fehlt noch?“: offene Buchungen und solche, deren Tag sich seit dem Buchen verschoben hat */
export function bookingGaps(bookings: Booking[], stops: Stop[], startDate: string): Gap[] {
    const open: Gap[] = openBookings(bookings).map((b) => ({
        key: `booking:${b.id}`, kind: 'booking', stopId: b.stop_id,
        text: `${b.title} in ${stopName(stops, b.stop_id)}: ${b.status === 'idea' ? 'nur Idee' : 'noch buchen'}`,
    }));
    const moved: Gap[] = shiftedBookings(bookings, stops, startDate).map(({ booking: b, planned, actual }) => ({
        key: `booking-shifted:${b.id}:${planned}`, kind: 'booking-shifted', stopId: b.stop_id,
        text: actual
            ? `${b.title} am ${shortDate(planned)} gebucht, laut Plan am ${shortDate(actual)} in ${stopName(stops, b.stop_id)}`
            : `${b.title} am ${shortDate(planned)} gebucht, den Tag gibt es laut Plan nicht mehr`,
    }));
    return [...open, ...moved];
}

// -- Kosten ----------------------------------------------------------

/**
 * Feste UUID je Buchung (wie lodgingCid, aber mit „9000“, damit sie nie mit einer Unterkunft
 * zusammenfällt): der Server legt die Ausgabe nur einmal an.
 */
export const bookingCid = (bookingId: number) => `00000000-0000-4000-9000-${bookingId.toString(16).padStart(12, '0')}`;

export interface BookingSuggestion {
    bookingId: number;
    cid: string;
    title: string;
    amountCents: number;
}

/** Gebuchte Buchungen mit Preis als Vorschlag für die Kosten, solange sie nicht übernommen sind */
export function bookingSuggestions(
    bookings: Booking[],
    stops: Stop[],
    expenses: Pick<Expense, 'client_id'>[],
    pendingCids: string[],
    hidden: Set<number>,
): { visible: BookingSuggestion[]; hidden: BookingSuggestion[] } {
    const taken = new Set([...expenses.map((e) => e.client_id), ...pendingCids]);
    const all = bookings
        .filter((b) => b.status === 'booked' && b.price_cents > 0 && !taken.has(bookingCid(b.id)))
        .map((b) => {
            const place = stopName(stops, b.stop_id);
            return { bookingId: b.id, cid: bookingCid(b.id), title: (place ? `${b.title}, ${place}` : b.title).slice(0, 120), amountCents: b.price_cents };
        });
    return { visible: all.filter((x) => !hidden.has(x.bookingId)), hidden: all.filter((x) => hidden.has(x.bookingId)) };
}

// -- Rückgängig ------------------------------------------------------

/** Felder zum neu Anlegen (POST) einer Buchung, mit Datum beim Buchen, damit die Warnung stimmt */
export function restoreBody(b: Booking): BookingInput {
    return {
        stop_id: b.stop_id, day_offset: b.day_offset, planned_date: b.planned_date, title: b.title, kind: b.kind,
        start_time: b.start_time, end_time: b.end_time, people: b.people, price_cents: b.price_cents,
        booking_ref: b.booking_ref, url: b.url, notes: b.notes, status: b.status, address: b.address, lat: b.lat, lon: b.lon,
    };
}

/**
 * Nach „Rückgängig“ beim Löschen eines Orts: die Buchungen, die mit ihm gelöscht wurden, an den
 * wiederhergestellten Ort. beforeIds und afterIds sind die Orts-ids vor dem Löschen und nach dem
 * Wiederherstellen, an gleicher Stelle; stillThere = Orte, die beim Rückgängig noch da waren.
 * from ist die alte id der Buchung (für ihre Tickets).
 */
export function bookingsToRestore(
    beforeIds: number[], afterIds: number[], bookings: Booking[], stillThere: Set<number>,
): { from: number; body: BookingInput }[] {
    return bookings.flatMap((b) => {
        if (stillThere.has(b.stop_id)) return [];
        const i = beforeIds.indexOf(b.stop_id);
        const to = i >= 0 ? afterIds[i] : undefined;
        return to === undefined ? [] : [{ from: b.id, body: { ...restoreBody(b), stop_id: to } }];
    });
}
