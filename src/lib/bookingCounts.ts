/**
 * Wie viele Buchungen eine Reise (oder ein Ort) hat: Buchungen wie Museen und Fähren und dazu die
 * Hotels, also jedes Etappenziel mit eingetragener Unterkunft. „Unterkunft fehlt“ zählt nicht.
 */
import type { Booking } from './types.js';
import type { LodgingEntry } from './lodgingEntries.js';

export interface BookingCounts {
    bookings: number;
    /** Buchungen mit Status Idee oder noch buchen */
    open: number;
    hotels: number;
    /** Buchungen und Hotels zusammen (für ein Badge) */
    total: number;
}

/** stopId: nur dieser Ort (Filter ?stop=); null = ganze Reise */
export function bookingCounts(bookings: Booking[], lodging: LodgingEntry[], stopId: number | null = null): BookingCounts {
    const own = bookings.filter((b) => stopId === null || b.stop_id === stopId);
    const hotels = lodging.filter((l) => l.filled && (stopId === null || l.stop.id === stopId)).length;
    return {
        bookings: own.length,
        open: own.filter((b) => b.status !== 'booked').length,
        hotels,
        total: own.length + hotels,
    };
}

/** „3 Buchungen · 2 Hotels“; Teile mit 0 fallen weg, ganz ohne: leer */
export function bookingCountLabel(c: BookingCounts): string {
    return [
        c.bookings && `${c.bookings} ${c.bookings === 1 ? 'Buchung' : 'Buchungen'}`,
        c.hotels && `${c.hotels} ${c.hotels === 1 ? 'Hotel' : 'Hotels'}`,
    ].filter(Boolean).join(' · ');
}
