/**
 * Im Browser: nach „Rückgängig“ die Tickets einer gelöschten Buchung an die neu angelegte melden.
 * Liefert die eingetragenen Tickets; was nicht mehr geht (Blob schon aufgeräumt), fehlt einfach.
 */
import type { BookingFile } from './types.js';

export async function restoreTickets(tripId: number, bookingId: number, list: { pathname: string; filename: string }[]): Promise<{ added: BookingFile[]; lost: number }> {
    const added: BookingFile[] = [];
    for (const t of list) {
        try {
            const res = await fetch(`/api/trips/${tripId}/bookings/${bookingId}/files`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(t),
            });
            if (res.ok) added.push((await res.json()) as BookingFile);
        } catch {
            // keine Verbindung: zählt als verloren
        }
    }
    return { added, lost: list.length - added.length };
}
