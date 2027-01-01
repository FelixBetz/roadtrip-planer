/**
 * Holt die Vorhersage für die Reisetage direkt im Browser von Open-Meteo (CORS erlaubt). Nicht über den
 * eigenen Server: Open-Meteo zählt die freien Abfragen je IP, und die Server-IPs bei Vercel teilen sich viele. Die letzte Antwort bleibt im Gerät, damit das
 * Wetter auch ohne Netz (Funkloch, Ausland) noch da ist, solange sie nicht älter als einen Tag ist.
 */
import { openMeteoUrl, parseOpenMeteo, uniquePlaces, weatherByDay, type DayForecast, type PlaceWeather, type WeatherAsk } from './weather.js';

const STORE = 'roadtrip-weather-2'; // mit Stundenwerten
const KEEP_MS = 24 * 60 * 60_000;

interface Kept { at: number; places: Record<string, PlaceWeather> }

function kept(): Kept | null {
    try {
        const k = JSON.parse(localStorage.getItem(STORE) ?? 'null') as Kept | null;
        return k && Date.now() - k.at < KEEP_MS ? k : null;
    } catch {
        return null;
    }
}

export async function loadWeather(asks: WeatherAsk[]): Promise<Map<number, DayForecast>> {
    const keys = uniquePlaces(asks);
    if (!keys.length) return new Map();
    try {
        const k = kept();
        // dieselben Orte innerhalb einer Stunde nicht nochmal abfragen
        if (k && Date.now() - k.at < 60 * 60_000 && keys.every((x) => k.places[x])) return weatherByDay(asks, k.places);
        const res = await fetch(openMeteoUrl(keys));
        if (!res.ok) throw new Error(String(res.status));
        const list = parseOpenMeteo(await res.json(), keys.length);
        const places = Object.fromEntries(keys.map((x, i) => [x, list[i]]));
        try {
            const old = kept()?.places ?? {};
            localStorage.setItem(STORE, JSON.stringify({ at: Date.now(), places: { ...old, ...places } }));
        } catch { /* Speicher voll oder gesperrt: dann eben ohne */ }
        return weatherByDay(asks, places);
    } catch {
        return weatherByDay(asks, kept()?.places ?? {});
    }
}
