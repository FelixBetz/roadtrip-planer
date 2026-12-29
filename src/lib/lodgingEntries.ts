/**
 * Unterkünfte auf der Buchungsseite. Gespeichert bleiben sie am Etappenziel (trip_stops), weil Route,
 * Navigieren, Parken, ZTL und Nächte daran hängen; hier wird nur bestimmt, an welchem Reisetag sie
 * stehen und wie sie in der Planung als kurze Zeile erscheinen.
 */
import { buildPlan } from './plan.js';
import { nights } from './lodging.js';
import type { GapKind } from './gaps.js';
import type { Stop } from './types.js';
import { lodgingTicketRestores } from './tickets.js';

export interface LodgingEntry {
    stop: Stop;
    /** Ankunftstag (1-basiert) */
    dayNumber: number;
    nights: number;
    /** Name oder Adresse eingetragen */
    filled: boolean;
}

export const hasLodging = (s: Pick<Stop, 'lodging_name' | 'lodging_address'>) =>
    !!(s.lodging_name.trim() || s.lodging_address.trim());

/** Jedes Etappenziel mit Übernachtung (nicht Start, nicht Ziel der Reise), am Tag der Ankunft */
export function lodgingEntries(stops: Stop[]): LodgingEntry[] {
    const last = stops[stops.length - 1];
    return buildPlan(stops, null, '').days.flatMap((d) =>
        d.type === 'drive' && d.to.kind === 'stage' && d.to !== last
            ? [{ stop: d.to, dayNumber: d.dayNumber, nights: nights(d.to), filled: hasLodging(d.to) }]
            : [],
    );
}

/** „Hotel Roma, 2 Nächte“ für die Planung; leer ohne Unterkunft */
export function lodgingLine(s: Stop): string {
    const what = s.lodging_name.trim() || s.lodging_address.trim();
    if (!what) return '';
    const n = nights(s);
    return `${what}, ${n} ${n === 1 ? 'Nacht' : 'Nächte'}`;
}

/** Eintrag der Unterkunft auf der Buchungsseite (gefiltert auf den Ort, aufgeklappt) */
export const lodgingHref = (tripId: number, stopId: number) => `/trip/${tripId}/bookings?stop=${stopId}#lodging-${stopId}`;

const LODGING_GAPS: GapKind[] = ['no-lodging', 'no-coords', 'no-price', 'ztl-plate'];

/** Lücken, die man an der Unterkunft behebt (also auf der Buchungsseite) */
export const isLodgingGap = (k: GapKind) => LODGING_GAPS.includes(k);

/**
 * Nach „Rückgängig“ beim Löschen eines Orts: die Bestätigungen seiner Unterkunft an den
 * wiederhergestellten Ort (wie bookingsToRestore). beforeIds und afterIds sind die Orts-ids vor dem
 * Löschen und nach dem Wiederherstellen, an gleicher Stelle; stillThere = Orte, die noch da waren.
 */
export function lodgingFilesToRestore(
    beforeIds: number[], afterIds: number[], files: { stop_id?: number | null; blob_path: string; filename: string }[], stillThere: Set<number>,
): { to: number; list: { pathname: string; filename: string }[] }[] {
    return beforeIds.flatMap((id, i) => {
        const to = afterIds[i];
        if (stillThere.has(id) || to === undefined) return [];
        const list = lodgingTicketRestores(files, id);
        return list.length ? [{ to, list }] : [];
    });
}
