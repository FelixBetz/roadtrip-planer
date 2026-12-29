/**
 * „Was fehlt noch?“: Lücken in der Planung, die unterwegs stören würden. Jede Lücke zeigt auf den Ort,
 * an dem man sie behebt, und hat einen festen Schlüssel, damit man sie ausblenden kann.
 */
import { fmtDuration, type TripPlan } from './plan.js';
import type { Stop } from './types.js';

/** Ab dieser reinen Fahrzeit gilt ein Tag als sehr lang (8 h) */
export const LONG_DAY_SECONDS = 8 * 3600;

export type GapKind = 'no-lodging' | 'no-coords' | 'no-price' | 'ztl-plate' | 'long-day' | 'booking' | 'booking-shifted';

export interface Gap {
    key: string;
    kind: GapKind;
    /** Ort, zu dem ein Tipp springt */
    stopId: number;
    text: string;
}

export function findGaps(stops: Stop[], plan: TripPlan): Gap[] {
    const last = stops[stops.length - 1];
    const gaps: Gap[] = [];
    const seen = new Set<string>();
    const add = (g: Gap) => {
        if (!seen.has(g.key)) gaps.push(g);
        seen.add(g.key);
    };
    for (const day of plan.days) {
        if (day.type !== 'drive') continue;
        const s = day.to;
        if (s !== last) {
            const hasLodging = !!(s.lodging_name || s.lodging_address);
            if (!hasLodging) {
                add({ key: `no-lodging:${s.id}`, kind: 'no-lodging', stopId: s.id, text: `Keine Unterkunft in ${s.name} (Tag ${day.dayNumber})` });
            } else {
                if (s.lodging_address && (s.lodging_lat === null || s.lodging_lon === null)) {
                    add({ key: `no-coords:${s.id}`, kind: 'no-coords', stopId: s.id, text: `Adresse der Unterkunft in ${s.name} ist nicht auf der Karte` });
                }
                if (!s.lodging_price) {
                    add({ key: `no-price:${s.id}`, kind: 'no-price', stopId: s.id, text: `Kein Preis für die Unterkunft in ${s.name}` });
                }
                if (s.lodging_ztl && !s.lodging_ztl_reported) {
                    add({ key: `ztl-plate:${s.id}`, kind: 'ztl-plate', stopId: s.id, text: `Kennzeichen noch nicht ans Hotel in ${s.name} gemeldet (ZTL)` });
                }
            }
        }
        if (day.duration > LONG_DAY_SECONDS) {
            add({
                key: `long-day:${day.from.id}:${s.id}`, kind: 'long-day', stopId: s.id,
                text: `Tag ${day.dayNumber}: ${fmtDuration(day.duration)} Fahrt (${day.from.name} → ${s.name})`,
            });
        }
    }
    return gaps;
}
