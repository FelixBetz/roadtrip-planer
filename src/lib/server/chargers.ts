/**
 * Ladestationen für E-Autos entlang einer Route über Open Charge Map.
 * Kostenloser API-Key: https://openchargemap.org (Konto anlegen → My Apps)
 * API: https://openchargemap.org/site/develop/api
 */
import { env } from '$env/dynamic/private';
import type { Charger } from '$lib/types.js';

const OCM = 'https://api.openchargemap.io/v3/poi';

/** So viele Punkte der Route gehen höchstens in die Abfrage (die Adresse darf nicht beliebig lang werden) */
const MAX_POINTS = 300;
const MAX_RESULTS = 1000;

export class ChargerError extends Error {
    constructor(message: string, readonly status = 502) { super(message); }
}

export const chargersAvailable = () => Boolean(env.OCM_API_KEY?.trim());

// Gleiche Abfrage innerhalb einer Stunde nicht nochmal stellen (spart Kontingent, Karte lädt schneller)
const cache = new Map<string, { at: number; data: Charger[] }>();
const CACHE_MS = 60 * 60_000;

/** points = Route als [lat, lon]-Punkte, distanceKm = Abstand zur Route, minKw = Mindestleistung */
export async function chargersAlongRoute(
    points: [number, number][], distanceKm: number, minKw: number,
): Promise<Charger[]> {
    const key = env.OCM_API_KEY?.trim();
    if (!key) throw new ChargerError('Für Ladestationen fehlt der Open-Charge-Map-Key (OCM_API_KEY).', 501);

    const line = encodePolyline(thin(points, MAX_POINTS));
    const cacheKey = `${line}|${distanceKm}|${minKw}`;
    const hit = cache.get(cacheKey);
    if (hit && Date.now() - hit.at < CACHE_MS) return hit.data;

    const params = new URLSearchParams({
        output: 'json',
        polyline: line,
        distance: String(distanceKm),
        distanceunit: 'km',
        maxresults: String(MAX_RESULTS),
        compact: 'false', // mit Betreiber- und Steckernamen
        verbose: 'false',
    });
    if (minKw > 0) params.set('minpowerkw', String(minKw));

    const res = await fetch(`${OCM}?${params}`, {
        headers: { 'X-API-Key': key, Accept: 'application/json', 'User-Agent': 'roadtrip-planer' },
    });
    if (!res.ok) {
        const body = await res.text().catch(() => '');
        console.warn(`Open Charge Map: ${res.status} ${body.slice(0, 200)}`);
        throw new ChargerError(
            res.status === 401 || res.status === 403
                ? 'Open Charge Map lehnt den Key ab. Ist OCM_API_KEY richtig eingetragen?'
                : `Open Charge Map nicht erreichbar (${res.status}).`,
        );
    }
    const json = await res.json().catch(() => null);
    if (!Array.isArray(json)) throw new ChargerError('Open Charge Map: unerwartete Antwort.');

    const data = json.map(toCharger).filter((c): c is Charger => c !== null);
    cache.set(cacheKey, { at: Date.now(), data });
    if (cache.size > 100) cache.delete(cache.keys().next().value!);
    return data;
}

function toCharger(p: any): Charger | null {
    const a = p?.AddressInfo;
    const lat = Number(a?.Latitude), lon = Number(a?.Longitude);
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;
    const conns: any[] = Array.isArray(p.Connections) ? p.Connections : [];
    const kws = conns.map((c) => Number(c?.PowerKW)).filter((k) => Number.isFinite(k) && k > 0);
    const types = [...new Set(conns.map((c) => c?.ConnectionType?.Title).filter((t): t is string => typeof t === 'string'))];
    const status = p.StatusType?.IsOperational;
    return {
        id: Number(p.ID),
        name: String(a?.Title ?? 'Ladestation'),
        lat, lon,
        address: [a?.AddressLine1, [a?.Postcode, a?.Town].filter(Boolean).join(' ')].filter(Boolean).join(', '),
        operator: typeof p.OperatorInfo?.Title === 'string' && !/unknown/i.test(p.OperatorInfo.Title) ? p.OperatorInfo.Title : null,
        maxKw: kws.length ? Math.max(...kws) : null,
        connectors: types,
        points: Number.isFinite(Number(p.NumberOfPoints)) && p.NumberOfPoints > 0 ? Number(p.NumberOfPoints) : null,
        cost: typeof p.UsageCost === 'string' && p.UsageCost.trim() ? p.UsageCost.trim() : null,
        operational: typeof status === 'boolean' ? status : null,
    };
}

/** Gleichmäßig ausdünnen, Anfang und Ende bleiben */
function thin(pts: [number, number][], max: number): [number, number][] {
    if (pts.length <= max) return pts;
    const out: [number, number][] = [];
    for (let i = 0; i < max; i++) out.push(pts[Math.round((i * (pts.length - 1)) / (max - 1))]);
    return out;
}

/** Google Encoded Polyline (Genauigkeit 5), wie Open Charge Map sie erwartet */
export function encodePolyline(pts: [number, number][]): string {
    let out = '', pLat = 0, pLon = 0;
    const enc = (v: number) => {
        let n = v < 0 ? ~(v << 1) : v << 1;
        let s = '';
        while (n >= 0x20) { s += String.fromCharCode((0x20 | (n & 0x1f)) + 63); n >>= 5; }
        return s + String.fromCharCode(n + 63);
    };
    for (const [lat, lon] of pts) {
        const la = Math.round(lat * 1e5), lo = Math.round(lon * 1e5);
        out += enc(la - pLat) + enc(lo - pLon);
        pLat = la; pLon = lo;
    }
    return out;
}
