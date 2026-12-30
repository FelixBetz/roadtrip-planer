/**
 * Reise als Kalender (iCalendar, RFC 5545): ganztägige Termine je Fahr- und Erkundungstag,
 * dazu Check-in und Check-out der Unterkunft mit Uhrzeit, wo sie eingetragen ist.
 *
 * Uhrzeiten sind „floating“ (ohne Zeitzone): Check-in 15:00 gilt dort, wo die Unterkunft ist, und das
 * Handy zeigt 15:00 in der Zeitzone, in der es gerade ist. Mit TZID wäre eine VTIMEZONE nötig, und eine
 * Reise in eine andere Zeitzone (z.B. Portugal) zeigte falsche Uhrzeiten.
 * Die UIDs hängen nur an Reise, Ort und Art des Termins: ein erneuter Import aktualisiert statt zu verdoppeln.
 */
import { buildPlan, fmtDuration, fmtKm, type DriveDay, type PlanDay } from './plan.js';
import { parkingText } from './lodging.js';
import type { Booking, RouteData, Stop, Trip } from './types.js';
import { bookingDate } from './bookings.js';

export function icsEscape(s: string): string {
    return s.replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');
}

const utf8 = new TextEncoder();

/** Zeilen über 75 Oktetten falten; Fortsetzungszeilen beginnen mit einem Leerzeichen. */
export function foldLine(line: string): string {
    const out: string[] = [];
    let cur = '', bytes = 0;
    for (const ch of line) {
        const n = utf8.encode(ch).length;
        if (bytes + n > 75) { out.push(cur); cur = ' '; bytes = 1; }
        cur += ch; bytes += n;
    }
    out.push(cur);
    return out.join('\r\n');
}

const pad = (n: number) => String(n).padStart(2, '0');
const ymd = (d: Date) => `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}`;
const nextDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1);
const utcStamp = (d: Date) => d.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');

const lodgingName = (s: Stop) => s.lodging_name || s.name;
const location = (s: Stop) => s.lodging_address || s.name;

interface Event { uid: string; summary: string; start: string; end: string; allDay: boolean; location: string; description: string; url?: string }

function allDay(uid: string, date: Date, summary: string, at: Stop, description: string): Event {
    return { uid, summary, start: ymd(date), end: ymd(nextDay(date)), allDay: true, location: location(at), description };
}

/** Termin mit Uhrzeit „HH:MM“, 30 Minuten lang */
function timed(uid: string, date: Date, time: string, summary: string, at: Stop, refs: boolean): Event {
    const [h, m] = time.split(':').map(Number);
    const end = h * 60 + m + 30;
    const t = (min: number) => `${ymd(date)}T${pad(Math.floor(min / 60))}${pad(min % 60)}00`;
    const description = [refs && at.lodging_booking_ref && `Buchungsnummer: ${at.lodging_booking_ref}`, at.lodging_phone && `Telefon: ${at.lodging_phone}`, parkingText(at)]
        .filter(Boolean).join('\n');
    return { uid, summary, start: t(h * 60 + m), end: t(Math.min(end, 23 * 60 + 59)), allDay: false, location: location(at), description };
}

function driveDescription(d: DriveDay): string {
    const pois = d.pois.map(({ stop }) => {
        const visit = stop.visit_minutes ? ` (${fmtDuration(stop.visit_minutes * 60)} Aufenthalt)` : '';
        return `Zwischenziel: ${stop.name}${visit}${stop.notes ? ` – ${stop.notes}` : ''}`;
    });
    const to = d.to;
    const lodging = to.lodging_name ? `Unterkunft: ${[to.lodging_name, to.lodging_address].filter(Boolean).join(', ')}` : '';
    return [...pois, lodging, parkingText(to), to.notes].filter(Boolean).join('\n');
}

function eventsOf(trip: Trip, days: PlanDay[], refs: boolean): Event[] {
    const uid = (s: Stop, kind: string) => `${trip.id}-${s.id}-${kind}@roadtrip-planer`;
    const out: Event[] = [];
    for (const d of days) {
        if (!d.date) continue;
        if (d.type === 'drive') {
            if (d.from.lodging_checkout && d.from.kind === 'stage' && d.dayNumber > 1) {
                out.push(timed(uid(d.from, 'checkout'), d.date, d.from.lodging_checkout, `Check-out ${lodgingName(d.from)}`, d.from, refs));
            }
            const title = `Tag ${d.dayNumber}: ${d.from.name} → ${d.to.name}`
                + (d.distance ? `, ${fmtKm(d.distance)}, ${fmtDuration(d.duration)}` : '');
            out.push(allDay(uid(d.to, 'drive'), d.date, title, d.to, driveDescription(d)));
            if (d.to.lodging_checkin) {
                out.push(timed(uid(d.to, 'checkin'), d.date, d.to.lodging_checkin, `Check-in ${lodgingName(d.to)}`, d.to, refs));
            }
        } else {
            out.push(allDay(uid(d.at, `rest${d.restIndex}`), d.date, `Tag ${d.dayNumber}: Erkundungstag in ${d.at.name}`, d.at, d.at.rest_notes));
        }
    }
    return out;
}

const minutes = (t: string) => { const [h, m] = t.split(':').map(Number); return h * 60 + m; };

/**
 * Gebuchte Buchungen: mit Uhrzeit (ohne Ende eine Stunde), sonst ganztägig; ohne Tag im Plan weggelassen.
 * Ohne refs fehlen Buchungsnummer und Link (der Link einer Buchung kann selbst ein Zugang sein).
 */
function bookingEvents(trip: Trip, stops: Stop[], bookings: Booking[], refs: boolean): Event[] {
    return bookings.flatMap((b): Event[] => {
        const iso = b.status === 'booked' ? bookingDate(stops, trip.start_date, b) : null;
        const at = stops.find((s) => s.id === b.stop_id);
        if (!iso || !at) return [];
        const date = new Date(iso + 'T00:00:00');
        const url = refs ? b.url : '';
        const description = [refs && b.booking_ref && `Buchungsnummer: ${b.booking_ref}`, b.people ? `${b.people} ${b.people === 1 ? 'Person' : 'Personen'}` : '', url, b.notes]
            .filter(Boolean).join('\n');
        const base = { uid: `${trip.id}-booking-${b.id}@roadtrip-planer`, summary: b.title, location: b.address || at.name, description, url: url || undefined };
        if (!b.start_time) return [{ ...base, start: ymd(date), end: ymd(nextDay(date)), allDay: true }];
        const from = minutes(b.start_time);
        const to = b.end_time && minutes(b.end_time) > from ? minutes(b.end_time) : Math.min(from + 60, 23 * 60 + 59);
        const t = (min: number) => `${ymd(date)}T${pad(Math.floor(min / 60))}${pad(min % 60)}00`;
        return [{ ...base, start: t(from), end: t(to), allDay: false }];
    });
}

export interface IcsOptions {
    /** Buchungsnummern und Buchungslinks mitschicken (Download: ja; Abo: nur wenn gewählt) */
    refs?: boolean;
    /** Für Kalender-Abos: wie oft der Kalender nachschauen soll (Google richtet sich nicht danach) */
    refreshHours?: number;
    /**
     * Für Kalender-Abos: Uhrzeiten in dieser Zeitzone statt „floating“. Google liest floating-Zeiten in
     * einem abonnierten Kalender als UTC (09:00 stand in Deutschland auf 10:00). Nur Europe/Berlin.
     */
    timeZone?: 'Europe/Berlin';
}

/** Mitteleuropäische Zeit mit Sommerzeit (letzter Sonntag im März bzw. Oktober) */
const VTIMEZONE_BERLIN = ['BEGIN:VTIMEZONE', 'TZID:Europe/Berlin',
    'BEGIN:DAYLIGHT', 'TZOFFSETFROM:+0100', 'TZOFFSETTO:+0200', 'TZNAME:CEST', 'DTSTART:19700329T020000',
    'RRULE:FREQ=YEARLY;BYMONTH=3;BYDAY=-1SU', 'END:DAYLIGHT',
    'BEGIN:STANDARD', 'TZOFFSETFROM:+0200', 'TZOFFSETTO:+0100', 'TZNAME:CET', 'DTSTART:19701025T030000',
    'RRULE:FREQ=YEARLY;BYMONTH=10;BYDAY=-1SU', 'END:STANDARD', 'END:VTIMEZONE'];

/** null, wenn die Reise kein Startdatum hat (dann gibt es keine Termine). */
export function buildIcs(trip: Trip, stops: Stop[], route: RouteData | null, now: Date, bookings: Booking[] = [], opts: IcsOptions = {}): string | null {
    const refs = opts.refs ?? true;
    if (!trip.start_date) return null;
    const plan = buildPlan(stops, route, trip.start_date);
    if (!plan.days.length || !plan.days[0].date) return null;

    const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//roadtrip-planer//DE', 'CALSCALE:GREGORIAN',
        'METHOD:PUBLISH', `X-WR-CALNAME:${icsEscape(trip.name)}`];
    if (opts.refreshHours) lines.push(`REFRESH-INTERVAL;VALUE=DURATION:PT${opts.refreshHours}H`, `X-PUBLISHED-TTL:PT${opts.refreshHours}H`);
    if (opts.timeZone) lines.push(`X-WR-TIMEZONE:${opts.timeZone}`, ...VTIMEZONE_BERLIN);
    for (const e of [...eventsOf(trip, plan.days, refs), ...bookingEvents(trip, stops, bookings, refs)]) {
        const kind = e.allDay ? ';VALUE=DATE' : opts.timeZone ? `;TZID=${opts.timeZone}` : '';
        lines.push('BEGIN:VEVENT', `UID:${e.uid}`, `DTSTAMP:${utcStamp(now)}`,
            `DTSTART${kind}:${e.start}`, `DTEND${kind}:${e.end}`, `SUMMARY:${icsEscape(e.summary)}`);
        if (e.location) lines.push(`LOCATION:${icsEscape(e.location)}`);
        if (e.description) lines.push(`DESCRIPTION:${icsEscape(e.description)}`);
        if (e.url) lines.push(`URL:${e.url}`);
        lines.push('END:VEVENT');
    }
    lines.push('END:VCALENDAR');
    return lines.map(foldLine).join('\r\n') + '\r\n';
}
