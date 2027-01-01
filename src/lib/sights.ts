/**
 * Sehenswürdigkeiten je Ort (Etappenziel, Zwischenziel, Start): Prüfen der Eingaben (Server),
 * Reihenfolge und Anzeige. Sie liegen nur auf der Karte und zum Abhaken da, die Route bleibt, wie sie ist.
 */
import type { GeocodeResult, Sight, Stop } from './types.js';
import { lodgingCoord, distanceKm, type LatLon } from './lodging.js';

export const MAX_SIGHTS_PER_STOP = 100;
export const MAX_SIGHT_TITLE = 200;
export const MAX_SIGHT_ADDRESS = 300;
export const MAX_SIGHT_NOTES = 5_000;

export interface SightInput {
    stop_id?: number;
    title?: string;
    address?: string;
    lat?: number;
    lon?: number;
    done?: boolean;
    notes?: string;
}

/** Eingaben einer Sehenswürdigkeit; partial = nur die übergebenen Felder (Ändern) */
export function parseSight(body: Record<string, unknown>, partial: boolean): SightInput | { error: string } {
    const has = (k: string) => k in body && body[k] !== undefined;
    const out: SightInput = {};
    if (!partial) {
        const id = Number(body.stop_id);
        if (!Number.isInteger(id) || id <= 0) return { error: 'Ort fehlt.' };
        out.stop_id = id;
    }
    if (has('title') || !partial) {
        const t = typeof body.title === 'string' ? body.title.trim().slice(0, MAX_SIGHT_TITLE) : '';
        if (!t) return { error: 'Bitte einen Namen eingeben.' };
        out.title = t;
    }
    if (has('address')) out.address = typeof body.address === 'string' ? body.address.trim().slice(0, MAX_SIGHT_ADDRESS) : '';
    if (has('lat') || has('lon') || !partial) {
        const c = lodgingCoord(body.lat, body.lon);
        if (!c) return { error: 'Ungültiger Punkt auf der Karte.' };
        out.lat = c.lat;
        out.lon = c.lon;
    }
    if (has('done')) out.done = body.done === true;
    if (has('notes')) out.notes = typeof body.notes === 'string' ? body.notes.slice(0, MAX_SIGHT_NOTES) : '';
    return out;
}

/** Sehenswürdigkeiten eines Orts: offene zuerst, sonst in der Reihenfolge des Anlegens */
export function sightsOf(sights: Sight[], stopId: number): Sight[] {
    return sights.filter((s) => s.stop_id === stopId).sort((a, b) => Number(a.done) - Number(b.done) || a.id - b.id);
}

/** „2 von 5 angeschaut“, ohne Einträge leer */
export function sightsProgress(list: Sight[]): string {
    if (!list.length) return '';
    const done = list.filter((s) => s.done).length;
    return done === list.length ? `alle ${list.length} angeschaut` : `${done} von ${list.length} angeschaut`;
}

/** Name aus einem Suchtreffer: der Name des Treffers, sonst der erste Teil der Adresse */
export function sightTitle(r: GeocodeResult): string {
    return (r.name || r.label.split(',')[0] || r.label).trim().slice(0, MAX_SIGHT_TITLE);
}

/** Nach dem Löschen wieder anlegen (Rückgängig) */
export const restoreSightBody = (s: Sight) => ({ stop_id: s.stop_id, title: s.title, address: s.address, lat: s.lat, lon: s.lon, done: s.done, notes: s.notes });

/**
 * Ausgangspunkt für die Entfernung: die Unterkunft eines Etappenziels, wenn sie Koordinaten hat
 * (von dort läuft man los), sonst der Punkt des Orts.
 */
export function sightOrigin(s: Pick<Stop, 'kind' | 'name' | 'lat' | 'lon' | 'lodging_lat' | 'lodging_lon' | 'lodging_name'>): { at: LatLon; label: string } {
    const lodging = s.kind === 'stage' ? lodgingCoord(s.lodging_lat, s.lodging_lon) : null;
    if (lodging) return { at: lodging, label: s.lodging_name?.trim() || 'Unterkunft' };
    return { at: { lat: s.lat, lon: s.lon }, label: s.name || 'Ort' };
}

/** Luftlinie kurz: „350 m“, „1,2 km“, „14 km“ */
export function fmtDistance(km: number): string {
    if (km < 1) return `${Math.max(10, Math.round(km * 100) * 10)} m`;
    return `${(km < 10 ? Math.round(km * 10) / 10 : Math.round(km)).toLocaleString('de-DE')} km`;
}

/** Entfernung eines Punkts vom Ausgangspunkt des Orts, als kurzer Text */
export const distanceFrom = (origin: LatLon, p: LatLon) => fmtDistance(distanceKm(origin, p));
