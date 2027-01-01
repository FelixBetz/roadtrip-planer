/**
 * Wettervorhersage von Open-Meteo für mehrere Orte in einer Abfrage, eine Stunde zwischengespeichert.
 * Kein Schlüssel nötig; die freie API ist nur für nicht-kommerzielle Nutzung (bis 10.000 Abfragen am Tag).
 * Nutzungsbedingungen: https://open-meteo.com/en/terms
 */
import { FORECAST_DAYS, parseOpenMeteo, type PlaceWeather } from '$lib/weather.js';

const API = 'https://api.open-meteo.com/v1/forecast';
const CACHE_MS = 60 * 60_000;
const cache = new Map<string, { at: number; data: PlaceWeather }>();

export class WeatherError extends Error {
    constructor(message: string, readonly status = 502) { super(message); }
}

/** keys = Orte als „lat,lon“ (placeKey); Ergebnis je Schlüssel */
export async function forecast(keys: string[], fetcher: typeof fetch = fetch): Promise<Record<string, PlaceWeather>> {
    const out: Record<string, PlaceWeather> = {};
    const now = Date.now();
    const missing: string[] = [];
    for (const k of keys) {
        const hit = cache.get(k);
        if (hit && now - hit.at < CACHE_MS) out[k] = hit.data;
        else missing.push(k);
    }
    if (!missing.length) return out;

    const coords = missing.map((k) => k.split(','));
    const params = new URLSearchParams({
        latitude: coords.map((c) => c[0]).join(','),
        longitude: coords.map((c) => c[1]).join(','),
        daily: 'weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max',
        timezone: 'auto',
        forecast_days: String(FORECAST_DAYS),
    });
    let res: Response;
    try {
        res = await fetcher(`${API}?${params}`, { headers: { Accept: 'application/json', 'User-Agent': 'roadtrip-planer' } });
    } catch {
        throw new WeatherError('Open-Meteo nicht erreichbar.');
    }
    if (!res.ok) {
        console.warn(`Open-Meteo: ${res.status} ${(await res.text().catch(() => '')).slice(0, 200)}`);
        throw new WeatherError(res.status === 429 ? 'Open-Meteo: Tageskontingent erreicht.' : `Open-Meteo nicht erreichbar (${res.status}).`);
    }
    const places = parseOpenMeteo(await res.json().catch(() => null), missing.length);
    missing.forEach((k, i) => {
        out[k] = places[i];
        cache.set(k, { at: now, data: places[i] });
    });
    return out;
}

/** Nur für Tests */
export const clearWeatherCache = () => cache.clear();
