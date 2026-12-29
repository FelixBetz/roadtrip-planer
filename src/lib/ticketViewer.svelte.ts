/**
 * Welche Tickets die Ansicht gerade zeigt. Geöffnet von „Ticket öffnen“ (Buchungen, Tage, Heute),
 * angezeigt vom Layout der Reise. Die Ansicht legt einen Eintrag im Verlauf an: „Zurück“ schließt sie.
 */
import { pushState } from '$app/navigation';
import { page } from '$app/state';
import type { BookingFile } from './types.js';

export const viewer = $state({ tripId: 0, files: [] as BookingFile[], index: 0, title: '' });

export function openTickets(tripId: number, files: BookingFile[], index = 0, title = '') {
    if (!files.length) return;
    viewer.tripId = tripId;
    viewer.files = files;
    viewer.index = index;
    viewer.title = title;
    // aus einem Popup heraus bleibt dessen Eintrag erhalten (EditSheet)
    pushState('', { ...page.state, ticketView: true });
}
