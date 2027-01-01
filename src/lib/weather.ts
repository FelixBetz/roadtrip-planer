/**
 * Wettervorhersage je Reisetag über Open-Meteo (kostenlos, ohne Schlüssel, nur nicht-kommerziell).
 * Fahrtag: Start, Zwischenziele und Etappenziel; Erkundungstag: der Ort. Je Ort Tageswerte und Stundenwerte.
 * Open-Meteo sagt 16 Tage voraus (heute + 15); für Tage weiter weg gibt es nichts.
 * API: https://open-meteo.com/en/docs (Daten CC BY 4.0, Quelle nennen)
 */
import { arrivalMinutes, clockMinutes, type PlanDay, type TripPlan } from './plan.js';
import { addDays, localIso } from './today.js';

/** So viele Tage (heute eingeschlossen) liefert Open-Meteo höchstens */
export const FORECAST_DAYS = 16;
/** Höchstens so viele Orte in einer Abfrage */
export const MAX_PLACES = 30;
/** Uhrzeiten in der Stundenansicht eines Tags */
export const DETAIL_HOURS = [6, 9, 12, 15, 18, 21];

export interface DayWeather {
    /** WMO-Wettercode */
    code: number;
    max: number;
    min: number;
    /** höchste Regenwahrscheinlichkeit am Tag in %, null = unbekannt */
    rain: number | null;
}

export interface HourWeather {
    /** volle Stunde, Ortszeit (0–23) */
    hour: number;
    code: number;
    temp: number;
    /** Regenwahrscheinlichkeit in %, null = unbekannt */
    rain: number | null;
}

/** Vorhersage eines Orts, je Datum „JJJJ-MM-TT“ (Ortszeit) */
export interface PlaceWeather {
    days: Record<string, DayWeather>;
    hours: Record<string, HourWeather[]>;
}

/** Orte auf 2 Nachkommastellen (ca. 1 km): gleicher Schlüssel für Abfrage und Zwischenspeicher */
export const placeKey = (lat: number, lon: number) => `${lat.toFixed(2)},${lon.toFixed(2)}`;

/** Wo das Wetter eines Tags im Kopf gilt: Ziel des Fahrtags bzw. Ort des Erkundungstags */
export const weatherPlace = (d: PlanDay) => (d.type === 'drive' ? d.to : d.at);

export type PlaceRole = 'start' | 'poi' | 'ziel' | 'ort';

export interface DayPlace {
    stopId: number;
    name: string;
    key: string;
    role: PlaceRole;
    /** voraussichtlich dort (Minuten ab Mitternacht), nur mit eingetragener Abfahrt */
    at: number | null;
}

export interface WeatherAsk {
    dayNumber: number;
    date: string;
    places: DayPlace[];
}

/** Die Orte eines Tags mit der ungefähren Uhrzeit, zu der man dort ist */
export function dayPlaces(d: PlanDay): DayPlace[] {
    const place = (s: { id: number; name: string; lat: number; lon: number }, role: PlaceRole, at: number | null): DayPlace[] =>
        Number.isFinite(s.lat) && Number.isFinite(s.lon) ? [{ stopId: s.id, name: s.name, key: placeKey(s.lat, s.lon), role, at }] : [];
    if (d.type === 'rest') return place(d.at, 'ort', null);
    const departAt = clockMinutes(d.departTime);
    let visits = 0;
    const pois = d.pois.flatMap((p) => {
        // ohne Pausen: wann die unterwegs liegen, weiß der Plan nicht
        const at = departAt === null ? null : arrivalMinutes(departAt, p.fromDayStartDuration, visits, 0);
        visits += p.stop.visit_minutes || 0;
        return place(p.stop, 'poi', at);
    });
    return [...place(d.from, 'start', departAt), ...pois, ...place(d.to, 'ziel', d.arrival)];
}

/** Reisetage im Vorhersagezeitraum ab heute (lokales Datum des Geräts) */
export function weatherAsks(plan: TripPlan, today: string): WeatherAsk[] {
    const last = addDays(today, FORECAST_DAYS - 1);
    return plan.days.flatMap((d) => {
        if (!d.date) return [];
        const date = localIso(d.date);
        if (date < today || date > last) return [];
        const places = dayPlaces(d);
        return places.length ? [{ dayNumber: d.dayNumber, date, places }] : [];
    });
}

/** Die verschiedenen Orte der Abfragen, höchstens MAX_PLACES (die ersten Tage zuerst) */
export const uniquePlaces = (asks: WeatherAsk[]) =>
    [...new Set(asks.flatMap((a) => a.places.map((p) => p.key)))].slice(0, MAX_PLACES);

/** Adresse der Abfrage bei Open-Meteo für Orte als „lat,lon“ (placeKey) */
export function openMeteoUrl(keys: string[]): string {
    const coords = keys.map((k) => k.split(','));
    const params = new URLSearchParams({
        latitude: coords.map((c) => c[0]).join(','),
        longitude: coords.map((c) => c[1]).join(','),
        daily: 'weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max',
        hourly: 'weather_code,temperature_2m,precipitation_probability',
        timezone: 'auto',
        forecast_days: String(FORECAST_DAYS),
    });
    return `https://api.open-meteo.com/v1/forecast?${params}`;
}

export interface PlaceForecast {
    place: DayPlace;
    day: DayWeather | null;
    hours: HourWeather[];
}

export interface DayForecast {
    /** Tageswerte am Ziel bzw. Ort des Erkundungstags */
    main: DayWeather | null;
    places: PlaceForecast[];
}

/** Vorhersage je Ort auf die Tage verteilen (nur Tage, für die es etwas gibt) */
export function weatherByDay(asks: WeatherAsk[], places: Record<string, PlaceWeather>): Map<number, DayForecast> {
    const out = new Map<number, DayForecast>();
    for (const a of asks) {
        const list = a.places.map((p) => ({
            place: p,
            day: places[p.key]?.days?.[a.date] ?? null,
            hours: places[p.key]?.hours?.[a.date] ?? [],
        }));
        if (!list.some((p) => p.day || p.hours.length)) continue;
        const main = list.find((p) => p.place.role === 'ziel' || p.place.role === 'ort')?.day ?? null;
        out.set(a.dayNumber, { main, places: list });
    }
    return out;
}

const num = (v: unknown): number | null => (v == null || !Number.isFinite(Number(v)) ? null : Number(v));

/** Eine Antwort von Open-Meteo (ein Ort als Objekt, mehrere als Liste) in PlaceWeather je Ort */
export function parseOpenMeteo(json: unknown, count: number): PlaceWeather[] {
    const list = Array.isArray(json) ? json : [json];
    const out: PlaceWeather[] = [];
    for (let i = 0; i < count; i++) {
        const item = list[i] as { daily?: Record<string, unknown[]>; hourly?: Record<string, unknown[]> } | undefined;
        const place: PlaceWeather = { days: {}, hours: {} };

        const daily = item?.daily;
        (Array.isArray(daily?.time) ? daily.time : []).forEach((t, j) => {
            const code = num(daily?.weather_code?.[j]);
            const max = num(daily?.temperature_2m_max?.[j]);
            const min = num(daily?.temperature_2m_min?.[j]);
            if (typeof t !== 'string' || code === null || max === null || min === null) return;
            const rain = num(daily?.precipitation_probability_max?.[j]);
            place.days[t] = { code, max: Math.round(max), min: Math.round(min), rain: rain === null ? null : Math.round(rain) };
        });

        const hourly = item?.hourly;
        (Array.isArray(hourly?.time) ? hourly.time : []).forEach((t, j) => {
            const m = typeof t === 'string' ? /^(\d{4}-\d{2}-\d{2})T(\d{2}):/.exec(t) : null;
            const code = num(hourly?.weather_code?.[j]);
            const temp = num(hourly?.temperature_2m?.[j]);
            if (!m || code === null || temp === null) return;
            const rain = num(hourly?.precipitation_probability?.[j]);
            (place.hours[m[1]] ??= []).push({ hour: Number(m[2]), code, temp: Math.round(temp), rain: rain === null ? null : Math.round(rain) });
        });
        out.push(place);
    }
    return out;
}

/** Stundenwert zur Uhrzeit (Minuten ab Mitternacht, auf die volle Stunde gerundet); null = nicht am selben Tag */
export function hourAt(hours: HourWeather[], minutes: number | null): HourWeather | null {
    if (minutes === null) return null;
    const h = Math.round(minutes / 60);
    return h > 23 ? null : hours.find((x) => x.hour === h) ?? null;
}

/** Die Stunden der Stundenansicht; die Uhrzeit, zu der man dort ist, kommt dazu, falls sie nicht schon dabei ist */
export function detailHours(hours: HourWeather[], minutes: number | null): HourWeather[] {
    const at = hourAt(hours, minutes);
    const wanted = new Set(DETAIL_HOURS);
    if (at) wanted.add(at.hour);
    return hours.filter((x) => wanted.has(x.hour));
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

const rainText = (rain: number | null) => (rain !== null && rain >= 20 ? ` · 💧 ${rain} %` : '');

/** „☀️ 24° / 14°“ und, ab 20 %, „· 💧 40 %“ */
export function fmtWeather(w: DayWeather): string {
    return `${weatherLabel(w.code).icon} ${w.max}° / ${w.min}°${rainText(w.rain)}`;
}

/** „⛅ 9°“ und, ab 20 %, „· 💧 40 %“ */
export function fmtHour(w: HourWeather): string {
    return `${weatherLabel(w.code).icon} ${w.temp}°${rainText(w.rain)}`;
}

/** Tooltip/Vorlesetext: „Bologna: Regen, 11 bis 18 °C, Regenwahrscheinlichkeit 70 % (Open-Meteo)“ */
export function weatherTitle(w: DayWeather, name: string): string {
    const rain = w.rain !== null ? `, Regenwahrscheinlichkeit ${w.rain} %` : '';
    return `${name}: ${weatherLabel(w.code).text}, ${w.min} bis ${w.max} °C${rain} (Vorhersage: Open-Meteo)`;
}

/** „Verona um 11 Uhr: teils bewölkt, 9 °C, Regenwahrscheinlichkeit 10 %“ */
export function hourTitle(w: HourWeather, name: string): string {
    const rain = w.rain !== null ? `, Regenwahrscheinlichkeit ${w.rain} %` : '';
    return `${name} um ${w.hour} Uhr: ${weatherLabel(w.code).text}, ${w.temp} °C${rain} (Vorhersage: Open-Meteo)`;
}
