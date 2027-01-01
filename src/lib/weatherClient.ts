/**
 * Holt die Vorhersage für die Reisetage von /api/weather. Die letzte Antwort bleibt im Gerät, damit das
 * Wetter auch ohne Netz (Funkloch, Ausland) noch da ist, solange sie nicht älter als einen Tag ist.
 */
import { uniquePlaces, weatherByDay, type DayWeather, type PlaceWeather, type WeatherAsk } from './weather.js';

const STORE = 'roadtrip-weather';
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

export async function loadWeather(asks: WeatherAsk[]): Promise<Map<number, DayWeather>> {
    const keys = uniquePlaces(asks);
    if (!keys.length) return new Map();
    try {
        const res = await fetch(`/api/weather?at=${encodeURIComponent(keys.join(';'))}`);
        if (!res.ok) throw new Error(String(res.status));
        const { places } = (await res.json()) as { places: Record<string, PlaceWeather> };
        try {
            const old = kept()?.places ?? {};
            localStorage.setItem(STORE, JSON.stringify({ at: Date.now(), places: { ...old, ...places } }));
        } catch { /* Speicher voll oder gesperrt: dann eben ohne */ }
        return weatherByDay(asks, places);
    } catch {
        return weatherByDay(asks, kept()?.places ?? {});
    }
}
