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

export interface LatLon { lat: number; lon: number }

/** Koordinaten der Unterkunft aus einer Eingabe; null, wenn keine gültigen da sind */
export function lodgingCoord(lat: unknown, lon: unknown): LatLon | null {
    if (typeof lat !== 'number' || typeof lon !== 'number') return null;
    if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) return null;
    return { lat, lon };
}

/**
 * Punkt, den die Route für einen Ort ansteuert: bei einem Etappenziel mit Unterkunftskoordinaten
 * die Unterkunft (Ankunft und Abfahrt am nächsten Tag), sonst der Ort selbst.
 */
export function routePoint(s: { kind: string; lat: number; lon: number; lodging_lat?: number | null; lodging_lon?: number | null }): LatLon {
    const c = s.kind === 'stage' ? lodgingCoord(s.lodging_lat, s.lodging_lon) : null;
    return c ?? { lat: s.lat, lon: s.lon };
}

/** Luftlinie in km */
export function distanceKm(a: LatLon, b: LatLon): number {
    const r = Math.PI / 180;
    const dLat = (b.lat - a.lat) * r, dLon = (b.lon - a.lon) * r;
    const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(dLon / 2) ** 2;
    return 2 * 6371 * Math.asin(Math.sqrt(h));
}

/** Ab dieser Entfernung zum Etappenziel wird vor dem Übernehmen einer Adresse nachgefragt */
export const LODGING_WARN_KM = 30;

export function addressUrl(a: string): string {
    return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(a)}`;
}
