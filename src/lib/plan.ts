/**
 * Leitet aus Stopps + berechneter Route die Tagesplanung ab:
 * Fahrtage (Start → nächstes Etappenziel, inkl. Zwischenziele) und Ruhetage.
 */
import type { RouteData, Stop } from './types.js';

export interface PoiInfo {
    stop: Stop;
    /** Strecke/Fahrzeit vom vorherigen sichtbaren Halt (Etappenstart oder vorheriges Zwischenziel) */
    fromPrevDistance: number;
    fromPrevDuration: number;
    /** kumuliert ab Tagesstart */
    fromDayStartDistance: number;
    fromDayStartDuration: number;
}

export interface DriveDay {
    type: 'drive';
    dayNumber: number;
    date: Date | null;
    stageNumber: number;
    from: Stop;
    to: Stop;
    pois: PoiInfo[];
    /** Rest vom letzten Zwischenziel bis zum Etappenziel */
    lastLegDistance: number;
    lastLegDuration: number;
    distance: number;
    duration: number;      // reine Fahrzeit
    visitMinutes: number;  // Summe geplanter Aufenthalte an Zwischenzielen
    /** Indizes in route.legs, die zu diesem Tag gehören */
    legIndices: number[];
    colorIndex: number;
    /** Abfahrt am Start des Tags, „08:30“ oder '' (nicht eingetragen) */
    departTime: string;
    /** ungefähre Pausen unterwegs in Minuten */
    breakMinutes: number;
    /** voraussichtliche Ankunft in Minuten ab Mitternacht des Fahrtags (über 1440 = nächster Tag); null ohne Abfahrt oder Route */
    arrival: number | null;
}

export interface RestDay {
    type: 'rest';
    dayNumber: number;
    date: Date | null;
    at: Stop;
    restIndex: number; // 1 = erster Ruhetag an diesem Ort
    restCount: number;
    colorIndex: number; // Farbe des Fahrtags, der hier endete
}

export type PlanDay = DriveDay | RestDay;

export interface TripPlan {
    days: PlanDay[];
    driveDays: number;
    restDays: number;
    distance: number;
    duration: number;
    /** legColor[i] = colorIndex des Fahrtags, zu dem route.legs[i] gehört */
    legColor: number[];
}

export function buildPlan(stops: Stop[], route: RouteData | null, startDate: string): TripPlan {
    const days: PlanDay[] = [];
    const legColor: number[] = [];
    const legs = route && route.legs.length === stops.length - 1 ? route.legs : null;
    const legDist = (i: number) => legs?.[i]?.distance ?? 0;
    const legDur = (i: number) => legs?.[i]?.duration ?? 0;

    const start = startDate ? new Date(startDate + 'T00:00:00') : null;
    const dateFor = (n: number) => {
        if (!start || isNaN(start.getTime())) return null;
        const d = new Date(start);
        d.setDate(d.getDate() + n - 1);
        return d;
    };

    let dayNumber = 0;
    let stage = 0;
    let dayStart = 0;
    while (dayStart < stops.length - 1) {
        // Ende des Fahrtags: nächstes Etappenziel oder letzter Stopp
        let end = dayStart + 1;
        while (end < stops.length - 1 && stops[end].kind !== 'stage') end++;

        const pois: PoiInfo[] = [];
        let fromPrevD = 0, fromPrevT = 0, cumD = 0, cumT = 0, visit = 0;
        const legIndices: number[] = [];
        for (let i = dayStart; i < end; i++) {
            legIndices.push(i);
            legColor[i] = stage;
            fromPrevD += legDist(i); fromPrevT += legDur(i);
            cumD += legDist(i); cumT += legDur(i);
            const next = stops[i + 1];
            if (i + 1 < end && next.kind === 'poi') {
                pois.push({
                    stop: next,
                    fromPrevDistance: fromPrevD, fromPrevDuration: fromPrevT,
                    fromDayStartDistance: cumD, fromDayStartDuration: cumT,
                });
                visit += next.visit_minutes || 0;
                fromPrevD = 0; fromPrevT = 0;
            }
        }

        dayNumber++;
        stage++;
        const departTime = clockMinutes(stops[dayStart].depart_time) === null ? '' : stops[dayStart].depart_time!;
        const breakMinutes = Math.max(0, stops[dayStart].break_minutes || 0);
        const departAt = clockMinutes(departTime);
        days.push({
            type: 'drive', dayNumber, date: dateFor(dayNumber), stageNumber: stage,
            from: stops[dayStart], to: stops[end], pois,
            lastLegDistance: fromPrevD, lastLegDuration: fromPrevT,
            distance: cumD, duration: cumT, visitMinutes: visit,
            legIndices, colorIndex: stage - 1,
            departTime, breakMinutes,
            arrival: departAt !== null && legs ? arrivalMinutes(departAt, cumT, visit, breakMinutes) : null,
        });

        const rest = Math.max(0, stops[end].rest_days || 0);
        if (end < stops.length - 1) {
            for (let r = 1; r <= rest; r++) {
                dayNumber++;
                days.push({
                    type: 'rest', dayNumber, date: dateFor(dayNumber), at: stops[end],
                    restIndex: r, restCount: rest, colorIndex: stage - 1,
                });
            }
        }
        dayStart = end;
    }

    const drive = days.filter((d): d is DriveDay => d.type === 'drive');
    return {
        days,
        driveDays: drive.length,
        restDays: days.length - drive.length,
        distance: drive.reduce((a, d) => a + d.distance, 0),
        duration: drive.reduce((a, d) => a + d.duration, 0),
        legColor,
    };
}

// -- Uhrzeiten ----------------------------------------------------

/** „08:30“ → 510; alles andere (auch '') → null */
export function clockMinutes(t: string | undefined | null): number | null {
    const m = /^(\d{1,2}):(\d{2})$/.exec(t ?? '');
    if (!m) return null;
    const h = Number(m[1]), min = Number(m[2]);
    return h < 24 && min < 60 ? h * 60 + min : null;
}

/** Ankunft = Abfahrt + Fahrzeit + Aufenthalte an Zwischenzielen + Pausen, auf 5 Minuten gerundet */
export function arrivalMinutes(departAt: number, driveSeconds: number, visitMinutes: number, breakMinutes: number): number {
    const raw = departAt + driveSeconds / 60 + visitMinutes + breakMinutes;
    return Math.round(raw / 5) * 5;
}

/** 1035 → „17:15“; über Mitternacht mit „(+1 Tag)“ */
export function fmtClock(minutes: number): string {
    const days = Math.floor(minutes / 1440);
    const m = minutes - days * 1440;
    const text = `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
    return days > 0 ? `${text} (+${days} ${days === 1 ? 'Tag' : 'Tage'})` : text;
}

/** Pause lesbar: 60 → „1 h“, 90 → „1 h 30 min“, 45 → „45 min“ */
export function fmtBreak(minutes: number): string {
    const h = Math.floor(minutes / 60), m = minutes % 60;
    return [h && `${h} h`, m && `${m} min`].filter(Boolean).join(' ') || '0 min';
}

/** Uhrzeiten eines Fahrtags als eine Zeile, z.B. „Abfahrt 06:00 · Ankunft ca. 16:50 (1 h Pause)“; '' ohne Abfahrt */
export function fmtDayTimes(day: Pick<DriveDay, 'departTime' | 'breakMinutes' | 'arrival'>): string {
    if (!day.departTime) return '';
    const pause = day.breakMinutes > 0 ? ` (${fmtBreak(day.breakMinutes)} Pause)` : '';
    return day.arrival !== null
        ? `Abfahrt ${day.departTime} · Ankunft ca. ${fmtClock(day.arrival)}${pause}`
        : `Abfahrt ${day.departTime}${pause}`;
}

// -- Formatierung --------------------------------------------------

export function fmtKm(meters: number): string {
    const km = meters / 1000;
    return `${km >= 100 ? Math.round(km).toLocaleString('de') : km.toFixed(km >= 10 ? 0 : 1)} km`;
}

export function fmtDuration(seconds: number): string {
    const totalMin = Math.round(seconds / 60);
    const h = Math.floor(totalMin / 60);
    const m = totalMin % 60;
    if (h === 0) return `${m} min`;
    return `${h}:${String(m).padStart(2, '0')} h`;
}

export function fmtDate(d: Date | null, long = false): string {
    if (!d) return '';
    return d.toLocaleDateString('de-DE', long
        ? { weekday: 'long', day: '2-digit', month: 'long', year: 'numeric' }
        : { weekday: 'short', day: '2-digit', month: '2-digit' });
}

/** Datum als Tagesüberschrift, z.B. „Mi, 14. Juli“ (Wochentag kurz, ohne Jahr) */
export function fmtDayDate(d: Date | null): string {
    if (!d) return '';
    return d
        .toLocaleDateString('de-DE', { weekday: 'short', day: 'numeric', month: 'long' })
        .replace(/^(\p{L}+)\./u, '$1');
}

/** Ist das Datum heute (lokale Zeit)? */
export function isToday(d: Date | null): boolean {
    if (!d) return false;
    const n = new Date();
    return d.getFullYear() === n.getFullYear() && d.getMonth() === n.getMonth() && d.getDate() === n.getDate();
}

export const KIND_LABEL: Record<Stop['kind'], string> = {
    stage: 'Etappenziel',
    poi: 'Zwischenziel',
    via: 'Wegpunkt',
};

export const KIND_ICON: Record<Stop['kind'], string> = {
    stage: '🏨',
    poi: '📍',
    via: '•',
};
