/**
 * Links, die einen Fahrtag oder die ganze Reise in einem anderen Routenplaner öffnen:
 * Google Maps (Navigation) und ADAC Maps (genaue Mautkosten).
 * https://developers.google.com/maps/documentation/urls/get-started#directions-action
 */
import type { Stop } from './types.js';
import { routePoint, lodgingCoord } from './lodging.js';

/** Mehr Zwischenziele nimmt Google Maps per Link nicht an */
const MAX_WAYPOINTS = 9;

/** Was bei zu vielen Stopps zuerst drin bleibt: Etappenziele, dann Sehenswürdigkeiten, dann Wegpunkte */
const RANK: Record<Stop['kind'], number> = { stage: 0, poi: 1, via: 2 };

/** Wie die Route: bei einer Unterkunft mit Koordinaten zur Unterkunft statt in die Ortsmitte */
const pos = (s: Stop) => { const p = routePoint(s); return `${p.lat.toFixed(6)},${p.lon.toFixed(6)}`; };

/** Zwischenziele (ohne Start und Ziel) auf höchstens max Stück ausdünnen, Reihenfolge bleibt */
function pickWaypoints(stops: Stop[], max: number): Stop[] {
    const mid = stops.slice(1, -1);
    if (mid.length <= max) return mid;
    const keep = new Set<Stop>();
    for (const rank of [0, 1, 2]) {
        const tier = mid.filter((s) => RANK[s.kind] === rank);
        const free = max - keep.size;
        if (tier.length <= free) { tier.forEach((s) => keep.add(s)); continue; }
        // passt nicht mehr ganz: gleichmäßig über die Strecke verteilt auswählen
        for (let i = 0; i < free; i++) keep.add(tier[Math.floor(((i + 0.5) * tier.length) / free)]);
        break;
    }
    return mid.filter((s) => keep.has(s));
}

/** stops = alle Stopps der Strecke in Reihenfolge, vom Start bis zum Ziel */
export function googleMapsUrl(stops: Stop[]): string {
    const from = stops[0], to = stops[stops.length - 1];
    const mid = pickWaypoints(stops, MAX_WAYPOINTS);
    const p = new URLSearchParams({ api: '1', origin: pos(from), destination: pos(to), travelmode: 'driving' });
    if (mid.length) p.set('waypoints', mid.map(pos).join('|'));
    return `https://www.google.com/maps/dir/?${p}`;
}

/**
 * Navigation vom aktuellen Standort zur Unterkunft (ohne origin nimmt Google den Standort).
 * Ziel ist die Adresse, weil Google damit die Hausnummer meist genauer trifft; sonst die Koordinaten.
 */
export function lodgingNavUrl(s: Stop): string | null {
    // Mit eigenem Parkplatz (z.B. vor der ZTL) dorthin, sonst zur Unterkunft
    if (s.parking_address?.trim() || lodgingCoord(s.parking_lat, s.parking_lon)) return navUrl(s.parking_address, s.parking_lat, s.parking_lon);
    return navUrl(s.lodging_address, s.lodging_lat, s.lodging_lon);
}

/** Navigation vom aktuellen Standort zu einer Adresse (bevorzugt) oder zu Koordinaten, z.B. einer Buchung */
export function navUrl(address: string | null | undefined, lat: number | null, lon: number | null): string | null {
    const c = lodgingCoord(lat, lon);
    const destination = address?.trim() || (c && `${c.lat.toFixed(6)},${c.lon.toFixed(6)}`);
    if (!destination) return null;
    return `https://www.google.com/maps/dir/?${new URLSearchParams({ api: '1', destination, travelmode: 'driving' })}`;
}

/**
 * ADAC-Routenplaner mit Start, Zwischenzielen und Ziel, z.B. zum Prüfen der Mautkosten.
 * Format wie in der Adresszeile von maps.adac.de: places=lat_lon_2_0,lat_lon_2_0,…
 */
export function adacUrl(stops: Stop[]): string {
    const all = [stops[0], ...pickWaypoints(stops, MAX_WAYPOINTS), stops[stops.length - 1]];
    const places = all.map((s) => { const p = routePoint(s); return `${p.lat.toFixed(5)}_${p.lon.toFixed(5)}_2_0`; }).join(',');
    return `https://maps.adac.de/route?places=${places}&vehicle-type=car`;
}
