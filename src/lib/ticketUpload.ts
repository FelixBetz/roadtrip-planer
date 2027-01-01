/**
 * Upload of one ticket: the server hands out a short token for exactly one path, the file goes
 * straight from the device to the private store, then the server registers it after a check.
 * Throws an Error with a German message for the user.
 */
import { put } from '@vercel/blob/client';
import type { BookingFile } from './types.js';
import { checkUpload, uploadError, filesBase, filesLimit, type TicketTarget } from './tickets.js';

async function message(res: Response, fallback: string): Promise<string> {
    return (await res.json().catch(() => null))?.message ?? fallback;
}

/** target: Buchungs-ID oder Ziel (Buchung bzw. Unterkunft eines Orts) */
export async function uploadTicket(tripId: number, target: number | TicketTarget, file: Blob, filename: string, mime: string, existing: number): Promise<BookingFile> {
    // same check as on the server (without the trip quotas), so nothing goes up for nothing
    const to = typeof target === 'number' ? { bookingId: target } : target;
    const problem = checkUpload({ mime, size: file.size }, { bookingFiles: existing, tripBytes: 0, ownerBytes: 0 }, ...filesLimit(to));
    if (problem) throw new Error(problem);
    const base = filesBase(tripId, to);
    let t: Response;
    try {
        t = await fetch(`${base}/token`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ filename, mime, size: file.size }),
        });
    } catch {
        throw new Error('Das Ticket wurde nicht hochgeladen: keine Verbindung.');
    }
    if (!t.ok) throw new Error(await message(t, 'Das Ticket wurde nicht hochgeladen.'));
    const { pathname, token } = (await t.json()) as { pathname: string; token: string };
    try {
        await put(pathname, file, { access: 'private', token, contentType: mime });
    } catch (err) {
        throw new Error(uploadError(err instanceof Error ? err.message : ''));
    }
    let done: Response;
    try {
        done = await fetch(base, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ pathname, filename }),
        });
    } catch {
        throw new Error('Das Ticket wurde nicht gespeichert: keine Verbindung.');
    }
    if (!done.ok) throw new Error(await message(done, 'Das Ticket wurde nicht gespeichert.'));
    return (await done.json()) as BookingFile;
}
