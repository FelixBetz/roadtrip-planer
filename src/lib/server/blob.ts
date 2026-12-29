/**
 * Zugang zum privaten Blob-Speicher für Tickets. Ohne BLOB_READ_WRITE_TOKEN gibt es keine Tickets,
 * der Rest der App läuft normal.
 */
import { env } from '$env/dynamic/private';
import { error } from '@sveltejs/kit';
import { BlobError } from '@vercel/blob';
import { uploadError, STORE_SUSPENDED_STATUS } from '$lib/tickets.js';

export const ticketsEnabled = () => !!env.BLOB_READ_WRITE_TOKEN;

/** Token für @vercel/blob; ohne Token 503 mit Hinweis */
export function blobToken(): string {
    const t = env.BLOB_READ_WRITE_TOKEN;
    if (!t) error(503, 'Tickets sind auf diesem Server nicht eingerichtet.');
    return t;
}

/** Fehler von Vercel Blob als verständliche Meldung (z.B. Speicher gesperrt) */
export function blobFailure(e: unknown): never {
    if (e instanceof BlobError) {
        console.error('tickets blob error', e.message);
        error(/suspended/i.test(e.message) ? STORE_SUSPENDED_STATUS : 502, uploadError(e.message));
    }
    throw e;
}
