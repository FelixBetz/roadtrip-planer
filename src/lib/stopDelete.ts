/**
 * Rückfrage vor dem Löschen eines Orts in der Planung. Gezogene Wegpunkte gehen ohne Rückfrage.
 */
import type { Ask } from './confirm.svelte.js';
import type { BookingCounts } from './bookingCounts.js';
import type { Stop } from './types.js';

export function stopDeleteAsk(
    s: Pick<Stop, 'kind' | 'name' | 'notes' | 'lodging_name'>,
    c: BookingCounts,
): Ask | null {
    if (s.kind === 'via') return null;
    const parts = [
        s.lodging_name && `Unterkunft „${s.lodging_name}“`,
        s.notes && 'Notizen',
        c.bookings && `${c.bookings} ${c.bookings === 1 ? 'Buchung' : 'Buchungen'}`,
    ].filter(Boolean);
    const withText = parts.length ? `Mit ${parts.join(', ').replace(/, ([^,]*)$/, ' und $1')}. ` : '';
    return {
        title: `„${s.name || 'Ort'}“ löschen?`,
        text: `${withText}Du kannst es danach rückgängig machen.`,
        ok: 'Löschen',
    };
}
