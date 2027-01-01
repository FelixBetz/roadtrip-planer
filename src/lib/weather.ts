/**
 * Wettervorhersage je Reisetag über Open-Meteo (kostenlos, ohne Schlüssel, nur nicht-kommerziell).
 * Fahrtag: Wetter am Etappenziel, Erkundungstag: am Ort. Open-Meteo sagt 16 Tage voraus (heute + 15);
 * für Tage weiter weg gibt es nichts.
 * API: https://open-meteo.com/en/docs (Daten CC BY 4.0, Quelle nennen)
 */
import type { PlanDay, TripPlan } from './plan.js';
import { addDays, localIso } from './today.js';

/** So viele Tage (heute eingeschlossen) liefert Open-Meteo höchstens */
export const FORECAST_DAYS = 16;
/** Höchstens so viele Orte in einer Abfrage */
export const MAX_PLACES = 30;

export interface DayWeather {
    /** WMO-Wettercode */
    code: number;
    max: number;
    min: number;
    /** höchste Regenwahrscheinlichkeit am Tag in %, null = unbekannt */
    rain: number | null;
}

/** Vorhersage eines Orts: Datum „JJJJ-MM-TT“ (Ortszeit) → Wetter */
export type PlaceWeather = Record<string, DayWeather>;

/** Orte auf 2 Nachkommastellen (ca. 1 km): gleicher Schlüssel für Client, Server und Cache */
export const placeKey = (lat: number, lon: number) => `${lat.toFixed(2)},${lon.toFixed(2)}`;

/** Wo das Wetter eines Tags gilt: Ziel des Fahrtags bzw. Ort des Erkundungstags */
export const weatherPlace = (d: PlanDay) => (d.type === 'drive' ? d.to : d.at);

export interface WeatherAsk {
    dayNumber: number;
    date: string;
    key: string;
    name: string;
}

/** Reisetage im Vorhersagezeitraum ab heute (lokales Datum des Geräts) */
export function weatherAsks(plan: TripPlan, today: string): WeatherAsk[] {
    const last = addDays(today, FORECAST_DAYS - 1);
    return plan.days.flatMap((d) => {
        if (!d.date) return [];
        const date = localIso(d.date);
        if (date < today || date > last) return [];
        const s = weatherPlace(d);
        if (!Number.isFinite(s.lat) || !Number.isFinite(s.lon)) return [];
        return [{ dayNumber: d.dayNumber, date, key: placeKey(s.lat, s.lon), name: s.name }];
    });
}

/** Die verschiedenen Orte der Abfragen, höchstens MAX_PLACES (die ersten Tage zuerst) */
export const uniquePlaces = (asks: WeatherAsk[]) => [...new Set(asks.map((a) => a.key))].slice(0, MAX_PLACES);

/** Adresse der Abfrage bei Open-Meteo für Orte als „lat,lon“ (placeKey) */
export function openMeteoUrl(keys: string[]): string {
    const coords = keys.map((k) => k.split(','));
    const params = new URLSearchParams({
        latitude: coords.map((c) => c[0]).join(','),
        longitude: coords.map((c) => c[1]).join(','),
        daily: 'weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max',
        timezone: 'auto',
        forecast_days: String(FORECAST_DAYS),
    });
    return `https://api.open-meteo.com/v1/forecast?${params}`;
}

/** Vorhersage je Ort auf die Tage verteilen */
export function weatherByDay(asks: WeatherAsk[], places: Record<string, PlaceWeather>): Map<number, DayWeather> {
    const out = new Map<number, DayWeather>();
    for (const a of asks) {
        const w = places[a.key]?.[a.date];
        if (w) out.set(a.dayNumber, w);
    }
    return out;
}

/** Eine Antwort von Open-Meteo (ein Ort als Objekt, mehrere als Liste) in PlaceWeather je Ort */
export function parseOpenMeteo(json: unknown, count: number): PlaceWeather[] {
    const list = Array.isArray(json) ? json : [json];
    const out: PlaceWeather[] = [];
    for (let i = 0; i < count; i++) {
        const daily = (list[i] as { daily?: Record<string, unknown[]> } | undefined)?.daily;
        const place: PlaceWeather = {};
        const time = Array.isArray(daily?.time) ? daily.time : [];
        time.forEach((t, j) => {
            const code = Number(daily?.weather_code?.[j]);
            const max = Number(daily?.temperature_2m_max?.[j]);
            const min = Number(daily?.temperature_2m_min?.[j]);
            const rainRaw = daily?.precipitation_probability_max?.[j];
            if (typeof t !== 'string' || daily?.weather_code?.[j] == null || !Number.isFinite(code)) return;
            if (daily?.temperature_2m_max?.[j] == null || daily?.temperature_2m_min?.[j] == null) return;
            if (!Number.isFinite(max) || !Number.isFinite(min)) return;
            const rain = rainRaw == null || !Number.isFinite(Number(rainRaw)) ? null : Math.round(Number(rainRaw));
            place[t] = { code, max: Math.round(max), min: Math.round(min), rain };
        });
        out.push(place);
    }
    return out;
}

// -- Anzeige ------------------------------------------------------

/** WMO-Code → Symbol und Wort (https://open-meteo.com/en/docs, „WMO Weather interpretation codes“) */
export function weatherLabel(code: number): { icon: string; text: string } {
    if (code === 0) return { icon: '☀️', text: 'sonnig' };
    if (code === 1) return { icon: '🌤️', text: 'überwiegend sonnig' };
    if (code === 2) return { icon: '⛅', text: 'teils bewölkt' };
    if (code === 3) return { icon: '☁️', text: 'bewölkt' };
    if (code === 45 || code === 48) return { icon: '🌫️', text: 'Nebel' };
    if (code >= 51 && code <= 57) return { icon: '🌦️', text: 'Nieselregen' };
    if ((code >= 61 && code <= 67) || (code >= 80 && code <= 82)) return { icon: '🌧️', text: code >= 80 ? 'Regenschauer' : 'Regen' };
    if ((code >= 71 && code <= 77) || code === 85 || code === 86) return { icon: '🌨️', text: 'Schnee' };
    if (code >= 95) return { icon: '⛈️', text: 'Gewitter' };
    return { icon: '🌡️', text: 'Wetter' };
}

/** „☀️ 24° / 14°“ und, ab 20 %, „· 💧 40 %“ */
export function fmtWeather(w: DayWeather): string {
    const rain = w.rain !== null && w.rain >= 20 ? ` · 💧 ${w.rain} %` : '';
    return `${weatherLabel(w.code).icon} ${w.max}° / ${w.min}°${rain}`;
}

/** Tooltip/Vorlesetext: „Bologna: Regen, 11 bis 18 °C, Regenwahrscheinlichkeit 70 % (Open-Meteo)“ */
export function weatherTitle(w: DayWeather, name: string): string {
    const rain = w.rain !== null ? `, Regenwahrscheinlichkeit ${w.rain} %` : '';
    return `${name}: ${weatherLabel(w.code).text}, ${w.min} bis ${w.max} °C${rain} (Vorhersage: Open-Meteo)`;
}
