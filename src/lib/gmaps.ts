/**
 * Link, der einen Fahrtag oder die ganze Reise in Google Maps (Web oder App) als Navigation öffnet.
 * https://developers.google.com/maps/documentation/urls/get-started#directions-action
 */
import type { Stop } from './types.js';

/** Mehr Zwischenziele nimmt Google Maps per Link nicht an */
const MAX_WAYPOINTS = 9;

/** Was bei zu vielen Stopps zuerst drin bleibt: Etappenziele, dann Sehenswürdigkeiten, dann Wegpunkte */
const RANK: Record<Stop['kind'], number> = { stage: 0, poi: 1, via: 2 };

const pos = (s: Stop) => `${s.lat.toFixed(6)},${s.lon.toFixed(6)}`;

/** stops = alle Stopps der Strecke in Reihenfolge, vom Start bis zum Ziel */
export function googleMapsUrl(stops: Stop[]): string {
    const from = stops[0], to = stops[stops.length - 1];
    let mid = stops.slice(1, -1);
    if (mid.length > MAX_WAYPOINTS) {
        const keep = new Set<Stop>();
        for (const rank of [0, 1, 2]) {
            const tier = mid.filter((s) => RANK[s.kind] === rank);
            const free = MAX_WAYPOINTS - keep.size;
            if (tier.length <= free) { tier.forEach((s) => keep.add(s)); continue; }
            // passt nicht mehr ganz: gleichmäßig über die Strecke verteilt auswählen
            for (let i = 0; i < free; i++) keep.add(tier[Math.floor(((i + 0.5) * tier.length) / free)]);
            break;
        }
        mid = mid.filter((s) => keep.has(s));
    }
    const p = new URLSearchParams({ api: '1', origin: pos(from), destination: pos(to), travelmode: 'driving' });
    if (mid.length) p.set('waypoints', mid.map(pos).join('|'));
    return `https://www.google.com/maps/dir/?${p}`;
}
