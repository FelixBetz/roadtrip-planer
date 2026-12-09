/** Eingaben für die Unterkunftsfelder prüfen (Server) und anzeigen (Client). */

/** Nur http(s)-Links, sonst leer. Ohne Schema wird https:// ergänzt. */
export function url(v: unknown): string {
    if (typeof v !== 'string') return '';
    const s = v.trim().slice(0, 1000);
    if (!s) return '';
    const withScheme = /^[a-z][a-z0-9+.-]*:/i.test(s) ? s : `https://${s}`;
    return /^https?:\/\//i.test(withScheme) ? withScheme : '';
}

/** Uhrzeit "HH:MM" oder leer */
export function time(v: unknown): string {
    return typeof v === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(v) ? v : '';
}

/** Preis in €, 0 … 1 000 000, zwei Nachkommastellen */
export function price(v: unknown): number {
    const n = Number(v);
    return Number.isFinite(n) && n > 0 ? Math.min(1_000_000, Math.round(n * 100) / 100) : 0;
}

/** Nächte am Etappenziel: Ankunftsnacht + eine je Erkundungstag */
export function nights(s: { rest_days?: number | null }): number {
    return 1 + Math.max(0, s.rest_days || 0);
}

export function addressUrl(a: string): string {
    return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(a)}`;
}
