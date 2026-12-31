/**
 * Zwischenstände einer Reise: die Planung (Einstellungen der Reise und alle Orte mit Unterkunft und Parken)
 * von Hand sichern und später dorthin zurückkehren. Kosten, Buchungen und Notizen gehören nicht dazu.
 * Hier nur die Regeln (ohne Datenbank und Browser, damit testbar).
 */
import type { Booking, BookingFile, NewStop, ParkingKind, Stop, StopKind, Trip } from './types.js';

export interface SnapshotTrip {
    name: string;
    description: string;
    start_date: string;
    avoid_highways: boolean;
    avoid_tolls: boolean;
}

export type SnapshotStop = NewStop & { id: number };

export interface SnapshotData {
    v: 1;
    trip: SnapshotTrip;
    stops: SnapshotStop[];
}

/** Ein Zwischenstand, wie ihn die Seite bekommt */
export interface Snapshot {
    id: number;
    name: string;
    auto: boolean;
    created_at: string;
    created_by_name: string | null;
    data: SnapshotData;
}

/** Felder eines Orts mit ihrem Wert, falls ein älterer Zwischenstand das Feld noch nicht kennt */
const STOP_DEFAULTS: Omit<NewStop, 'lat' | 'lon'> = {
    kind: 'stage', name: '', notes: '', rest_days: 0, rest_notes: '', visit_minutes: 0,
    lodging_name: '', lodging_address: '', lodging_url: '', lodging_checkin: '', lodging_checkout: '', lodging_price: 0,
    lodging_booking_ref: '', lodging_phone: '', lodging_lat: null, lodging_lon: null,
    parking_kind: '', parking_price: 0, parking_address: '', parking_lat: null, parking_lon: null, parking_notes: '',
    lodging_ztl: false, lodging_ztl_reported: false,
};
const KINDS: StopKind[] = ['stage', 'poi', 'via'];
const PARKING: ParkingKind[] = ['', 'hotel', 'public', 'none'];

export function makeSnapshot(trip: Trip, stops: Stop[]): SnapshotData {
    return {
        v: 1,
        trip: {
            name: trip.name, description: trip.description, start_date: trip.start_date ?? '',
            avoid_highways: Boolean(trip.avoid_highways), avoid_tolls: Boolean(trip.avoid_tolls),
        },
        stops: stops.map((s) => {
            const out: Record<string, unknown> = { id: s.id, lat: s.lat, lon: s.lon };
            for (const k of Object.keys(STOP_DEFAULTS)) out[k] = s[k as keyof Stop];
            return out as SnapshotStop;
        }),
    };
}

/** Gespeicherten Zwischenstand lesen; null, wenn er nicht brauchbar ist */
export function parseSnapshot(raw: unknown): SnapshotData | null {
    const x = raw as { trip?: Record<string, unknown>; stops?: unknown } | null;
    if (!x || typeof x !== 'object' || !x.trip || typeof x.trip !== 'object' || !Array.isArray(x.stops)) return null;
    const t = x.trip;
    const stops: SnapshotStop[] = [];
    for (const r of x.stops as Record<string, unknown>[]) {
        const lat = r?.lat, lon = r?.lon;
        if (!Number.isInteger(r?.id) || typeof lat !== 'number' || typeof lon !== 'number') return null;
        const s: Record<string, unknown> = { id: r.id, lat, lon };
        for (const [k, def] of Object.entries(STOP_DEFAULTS)) {
            const v = r[k];
            s[k] = def === null ? (typeof v === 'number' ? v : null) : typeof v === typeof def ? v : def;
        }
        if (!KINDS.includes(s.kind as StopKind)) s.kind = 'stage';
        if (!PARKING.includes(s.parking_kind as ParkingKind)) s.parking_kind = '';
        stops.push(s as SnapshotStop);
    }
    return {
        v: 1,
        trip: {
            name: typeof t.name === 'string' && t.name ? t.name : 'Reise',
            description: typeof t.description === 'string' ? t.description : '',
            start_date: typeof t.start_date === 'string' && /^(\d{4}-\d{2}-\d{2})?$/.test(t.start_date) ? t.start_date : '',
            avoid_highways: t.avoid_highways === true,
            avoid_tolls: t.avoid_tolls === true,
        },
        stops,
    };
}

/**
 * Ortsliste zum Wiederherstellen: Orte, die es noch gibt, behalten ihre id (und damit ihre Buchungen und
 * Bestätigungen); gelöschte kommen als neue Orte zurück, mit restore_id = alte id (siehe allowedRestoreIds).
 */
export function restoreList(data: SnapshotData, currentIds: Set<number>): (NewStop & { id: number | null; restore_id: number | null })[] {
    return data.stops.map((s) => (currentIds.has(s.id) ? { ...s, restore_id: null } : { ...s, id: null, restore_id: s.id }));
}

/** Was beim Wiederherstellen wegfällt: Orte, die es im Zwischenstand nicht gab, mit ihren Buchungen und Dateien */
export function restoreImpact(data: SnapshotData, stops: Stop[], bookings: Booking[], files: BookingFile[]) {
    const kept = new Set(data.stops.map((s) => s.id));
    const gone = stops.filter((s) => !kept.has(s.id));
    const goneIds = new Set(gone.map((s) => s.id));
    const goneBookings = new Set(bookings.filter((b) => goneIds.has(b.stop_id)).map((b) => b.id));
    const current = new Set(stops.map((s) => s.id));
    return {
        removed: gone.map((s) => s.name || 'Ort'),
        bookings: goneBookings.size,
        files: files.filter((f) => (f.stop_id !== null && goneIds.has(f.stop_id)) || (f.booking_id !== null && goneBookings.has(f.booking_id))).length,
        /** Orte, die seitdem gelöscht wurden und zurückkommen */
        returning: data.stops.filter((s) => !current.has(s.id)).length,
    };
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

export function snapshotSummary(data: SnapshotData): string {
    const visible = data.stops.filter((s) => s.kind !== 'via');
    const stages = data.stops.filter((s) => s.kind === 'stage');
    const rest = stages.reduce((n, s) => n + s.rest_days, 0);
    return [
        plural(visible.length, 'Ort', 'Orte'),
        plural(stages.length, 'Etappenziel', 'Etappenziele'),
        rest ? plural(rest, 'Erkundungstag', 'Erkundungstage') : '',
    ].filter(Boolean).join(', ');
}

export function defaultSnapshotName(d: Date): string {
    const p = (n: number) => String(n).padStart(2, '0');
    return `Stand ${p(d.getDate())}.${p(d.getMonth() + 1)}.${d.getFullYear()}, ${p(d.getHours())}:${p(d.getMinutes())}`;
}

/** Zeit aus der Datenbank (NOW()::TEXT, z.B. „2026-12-31 12:09:00.123456+00“) als Date; null, wenn unlesbar */
export function dbTime(text: string): Date | null {
    const iso = text.trim().replace(' ', 'T').replace(/\.(\d{3})\d*/, '.$1').replace(/([+-]\d{2})$/, '$1:00');
    const d = new Date(iso);
    return isNaN(d.getTime()) ? null : d;
}

/** ids automatischer Zwischenstände (vor dem Wiederherstellen) über die neuesten keep hinaus */
export function autoToPrune(list: { id: number; auto: boolean; created_at: string }[], keep: number): number[] {
    return list
        .filter((s) => s.auto)
        .sort((a, b) => b.created_at.localeCompare(a.created_at) || b.id - a.id)
        .slice(keep)
        .map((s) => s.id);
}
