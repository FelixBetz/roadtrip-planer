/**
 * Route einer Reise als GPX 1.1 fürs Navi: ein Track mit einem Segment je Fahrtag und
 * Wegpunkte für Etappen- und Zwischenziele (Etappenziel mit Unterkunft: an der Unterkunft).
 */
import { buildPlan, type DriveDay } from './plan.js';
import { routePoint, parkingText } from './lodging.js';
import type { RouteData, Stop, Trip } from './types.js';

export function xmlEscape(s: string): string {
    return s.replace(/[<>&"']/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&apos;' })[c]!);
}

const coord = (lat: number, lon: number) => `lat="${lat.toFixed(6)}" lon="${lon.toFixed(6)}"`;

function wpt(s: Stop): string {
    const p = routePoint(s);
    const lodging = [s.lodging_name, s.lodging_address].filter(Boolean).join(', ');
    const desc = [lodging, s.kind === 'stage' ? parkingText(s) : '', s.notes].filter(Boolean).join('\n');
    return `<wpt ${coord(p.lat, p.lon)}><name>${xmlEscape(s.name)}</name>${desc ? `<desc>${xmlEscape(desc)}</desc>` : ''}</wpt>`;
}

function trkseg(day: DriveDay, route: RouteData): string {
    const pts: [number, number][] = [];
    for (const i of day.legIndices) {
        for (const c of route.legs[i].coords) {
            const last = pts[pts.length - 1];
            if (!last || last[0] !== c[0] || last[1] !== c[1]) pts.push(c);
        }
    }
    return `<trkseg>\n${pts.map(([lat, lon]) => `<trkpt ${coord(lat, lon)}/>`).join('\n')}\n</trkseg>`;
}

/** Ganze Reise oder mit `dayNumber` nur dieser Fahrtag (Nummer wie in der Tagesübersicht). */
export function buildGpx(trip: Trip, stops: Stop[], route: RouteData | null, dayNumber?: number): string {
    const plan = buildPlan(stops, route, trip.start_date);
    let drives = plan.days.filter((d): d is DriveDay => d.type === 'drive');
    if (dayNumber !== undefined) drives = drives.filter((d) => d.dayNumber === dayNumber);

    const shown = new Set<number>();
    const points: Stop[] = [];
    for (const d of drives) {
        for (const s of [d.from, ...d.pois.map((p) => p.stop), d.to]) {
            if (!shown.has(s.id)) { shown.add(s.id); points.push(s); }
        }
    }
    if (!drives.length && dayNumber === undefined) points.push(...stops.filter((s) => s.kind !== 'via'));

    const name = dayNumber !== undefined && drives[0]
        ? `${trip.name} – Tag ${dayNumber}: ${drives[0].from.name} → ${drives[0].to.name}`
        : trip.name;
    const hasTrack = route && route.legs.length === stops.length - 1 && drives.length;
    return [
        '<?xml version="1.0" encoding="UTF-8"?>',
        '<gpx version="1.1" creator="roadtrip-planer" xmlns="http://www.topografix.com/GPX/1/1">',
        `<metadata><name>${xmlEscape(name)}</name></metadata>`,
        ...points.map(wpt),
        ...(hasTrack ? [`<trk><name>${xmlEscape(name)}</name>`, ...drives.map((d) => trkseg(d, route)), '</trk>'] : []),
        '</gpx>',
        '',
    ].join('\n');
}
