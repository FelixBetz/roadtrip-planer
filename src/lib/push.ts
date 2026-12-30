/**
 * Push-Benachrichtigungen: Text der Nachrichten morgens (Tagesüberblick) und abends (was für morgen
 * noch offen ist), dazu kleine Helfer für Abos. Reine Logik; Senden und Datenbank in $lib/server/push.ts.
 */
import { buildPlan, fmtDuration, fmtKm, type PlanDay } from './plan.js';
import { bookingDate, bookingsByDay, shiftedBookings, shortDate } from './bookings.js';
import { addDays } from './today.js';
import type { Booking, RouteData, Stop, Trip } from './types.js';

export interface PushMessage {
    title: string;
    body: string;
    /** Seite, die beim Tippen auf die Nachricht aufgeht */
    url: string;
    /** gleiche Art ersetzt die vorige Nachricht statt sich zu stapeln */
    tag: string;
}

export interface TripInput {
    trip: Trip;
    stops: Stop[];
    route: RouteData | null;
    bookings: Booking[];
    /** Buchungen mit hinterlegtem Ticket; null = ohne Blob-Speicher, dann kein Hinweis auf fehlende Tickets */
    ticketBookingIds: Set<number> | null;
}

/** Datum („JJJJ-MM-TT“) in Deutschland: die Cron-Läufe kommen in UTC */
export function berlinDate(now: Date): string {
    return new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Berlin', year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
}

const ISO = /^\d{4}-\d{2}-\d{2}$/;

/** Der Reisetag an einem Datum, null außerhalb der Reise oder ohne Startdatum */
function dayAt(t: TripInput, date: string): PlanDay | null {
    if (!ISO.test(t.trip.start_date)) return null;
    const plan = buildPlan(t.stops, t.route, '');
    return plan.days.find((d) => addDays(t.trip.start_date, d.dayNumber - 1) === date) ?? null;
}

const byTime = (a: Booking, b: Booking) => (a.start_time || '99').localeCompare(b.start_time || '99');

function dayBookings(t: TripInput, day: PlanDay): Booking[] {
    return [...(bookingsByDay(t.bookings, t.stops).byDay.get(day.dayNumber) ?? [])].sort(byTime);
}

const lodgingOf = (s: Stop) => s.lodging_name || s.lodging_address;
const isLast = (t: TripInput, s: Stop) => s.id === t.stops[t.stops.length - 1]?.id;
const url = (t: TripInput) => `/trip/${t.trip.id}/today`;

/** Morgens: Strecke, Fahrzeit, Unterkunft mit Check-in und die Buchungen des Tages */
export function morningMessage(t: TripInput, today: string): PushMessage | null {
    const day = dayAt(t, today);
    if (!day) return null;
    const lines: string[] = [];
    if (day.type === 'drive') {
        const via = day.pois.length ? ` über ${day.pois.map((p) => p.stop.name).join(', ')}` : '';
        const drive = day.duration ? ` · ${fmtKm(day.distance)} · ${fmtDuration(day.duration)} Fahrt` : '';
        lines.push(`${day.from.name} → ${day.to.name}${via}${drive}`);
        const lodging = lodgingOf(day.to);
        if (lodging && !isLast(t, day.to)) {
            lines.push(`Unterkunft: ${lodging}${day.to.lodging_checkin ? `, Check-in ab ${day.to.lodging_checkin}` : ''}`);
        }
    } else {
        lines.push(`Erkundungstag in ${day.at.name}`);
    }
    for (const b of dayBookings(t, day)) {
        if (b.status === 'idea') continue;
        const time = b.start_time ? `${b.start_time} ` : '';
        lines.push(`${time}${b.title}${b.status === 'to_book' ? ' (noch buchen)' : ''}`);
    }
    return { title: `${t.trip.name} · Tag ${day.dayNumber}`, body: lines.join('\n'), url: url(t), tag: `morning-${t.trip.id}` };
}

/** Für Restaurants gibt es meist kein Ticket; dort fehlt also nichts */
const NEEDS_TICKET = new Set<Booking['kind']>(['museum', 'tour', 'event', 'ferry', 'other']);

/** Was für den Tag noch offen ist (wie „Was fehlt noch?“, nur für diesen Tag) */
export function openItems(t: TripInput, date: string): string[] {
    const day = dayAt(t, date);
    if (!day) return [];
    const out: string[] = [];
    if (day.type === 'drive' && !isLast(t, day.to)) {
        const s = day.to;
        if (!lodgingOf(s)) out.push(`Keine Unterkunft in ${s.name}`);
        else if (s.lodging_ztl && !s.lodging_ztl_reported) out.push(`Kennzeichen ans Hotel in ${s.name} melden (ZTL)`);
    }
    for (const b of dayBookings(t, day)) {
        if (b.status === 'idea') out.push(`${b.title}: nur Idee`);
        else if (b.status === 'to_book') out.push(`${b.title}: noch buchen`);
        else if (t.ticketBookingIds && NEEDS_TICKET.has(b.kind) && !t.ticketBookingIds.has(b.id)) out.push(`${b.title}: kein Ticket hinterlegt`);
    }
    for (const { booking: b, planned, actual } of shiftedBookings(t.bookings, t.stops, t.trip.start_date)) {
        if (actual === date) out.push(`${b.title} am ${shortDate(planned)} gebucht, laut Plan am ${shortDate(actual)}`);
        else if (planned === date) {
            out.push(actual
                ? `${b.title} für ${shortDate(planned)} gebucht, laut Plan erst am ${shortDate(actual)}`
                : `${b.title} für ${shortDate(planned)} gebucht, den Tag gibt es laut Plan nicht mehr`);
        }
    }
    return out;
}

/** Abends: was für morgen noch offen ist; null, wenn nichts offen ist */
export function eveningMessage(t: TripInput, tomorrow: string): PushMessage | null {
    const items = openItems(t, tomorrow);
    if (!items.length) return null;
    return { title: `${t.trip.name} · morgen noch offen`, body: items.join('\n'), url: url(t), tag: `evening-${t.trip.id}` };
}

export function testMessage(): PushMessage {
    return { title: 'Roadtrip-Planer', body: 'Testnachricht: Benachrichtigungen auf diesem Gerät funktionieren.', url: '/account', tag: 'test' };
}

export interface SubscriptionKeys {
    endpoint: string;
    p256dh: string;
    auth: string;
}

/** Abo aus PushSubscription.toJSON(); null, wenn etwas fehlt */
export function parseSubscription(v: unknown): SubscriptionKeys | null {
    if (!v || typeof v !== 'object') return null;
    const { endpoint, keys } = v as { endpoint?: unknown; keys?: { p256dh?: unknown; auth?: unknown } };
    if (typeof endpoint !== 'string' || !endpoint.startsWith('https://') || endpoint.length > 1000) return null;
    const p256dh = keys?.p256dh, auth = keys?.auth;
    if (typeof p256dh !== 'string' || typeof auth !== 'string' || !p256dh || !auth || p256dh.length > 200 || auth.length > 100) return null;
    return { endpoint, p256dh, auth };
}

/** Öffentlicher VAPID-Schlüssel (base64url) als Bytes für pushManager.subscribe */
export function vapidKeyBytes(base64url: string): Uint8Array<ArrayBuffer> {
    const b64 = base64url.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (base64url.length % 4)) % 4);
    const bin = atob(b64);
    const out = new Uint8Array(new ArrayBuffer(bin.length));
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
}

/** Antwort des Push-Dienstes: das Abo gibt es nicht mehr */
export const isExpired = (status: number | undefined) => status === 404 || status === 410;

// -- Von sich aus fragen ------------------------------------------------

/** Nach „Später“ frühestens nach so vielen Tagen wieder fragen */
export const ASK_AGAIN_DAYS = 5;
/** localStorage: Zeitpunkt (ms) des letzten „Später“ */
export const LATER_KEY = 'push-ask-later';

export interface AskState {
    /** Service Worker, PushManager und Notification gibt es */
    supported: boolean;
    ios: boolean;
    /** als App vom Home-Bildschirm geöffnet */
    standalone: boolean;
    permission: NotificationPermission;
    /** dieses Gerät hat schon ein Abo für den angemeldeten Nutzer */
    subscribed: boolean;
    laterAt: number | null;
    now: number;
}

/** Soll die App diesem Gerät Benachrichtigungen anbieten? */
export function shouldAsk(s: AskState): boolean {
    if (!s.supported || s.subscribed || s.permission === 'denied') return false;
    if (s.ios && !s.standalone) return false;
    return s.laterAt === null || s.now - s.laterAt >= ASK_AGAIN_DAYS * 24 * 3600_000;
}

export function parseLaterAt(v: string | null): number | null {
    const n = Number(v);
    return v && Number.isFinite(n) && n > 0 ? n : null;
}

// -- Erinnerung vor einer Buchung ---------------------------------------

/** So lange vor Beginn einer Buchung kommt die Erinnerung */
export const REMINDER_LEAD_MIN = 120;
/** Abstand der Läufe von /api/cron/reminders (crontab auf dem VPS); jede Buchung fällt in genau ein Fenster */
export const REMINDER_WINDOW_MIN = 5;

const MIN = 60_000;

/** Ortszeit in Deutschland (wie die Uhrzeiten der Buchungen gemeint sind) als Zeitpunkt in ms */
export function berlinInstant(date: string, time: string): number {
    const [y, m, d] = date.split('-').map(Number);
    const [hh, mm] = time.split(':').map(Number);
    const wall = Date.UTC(y, m - 1, d, hh, mm);
    const offset = (at: number) => {
        const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', {
            timeZone: 'Europe/Berlin', hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric',
        }).formatToParts(at).map((x) => [x.type, x.value]));
        return Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute) - at;
    };
    // zweimal: an den Tagen der Zeitumstellung kann die erste Schätzung auf der anderen Seite liegen
    const first = wall - offset(wall);
    return wall - offset(first);
}

/** Erinnerungen, die in diesem Lauf fällig sind: Beginn in (jetzt + Vorlauf - Fenster, jetzt + Vorlauf] */
export function dueReminders(t: TripInput, now: number): PushMessage[] {
    const out: PushMessage[] = [];
    for (const b of t.bookings) {
        if (b.status !== 'booked' || !/^\d{2}:\d{2}$/.test(b.start_time)) continue;
        // gebucht ist gebucht: das Datum beim Buchen gilt, auch wenn sich der Plan verschoben hat
        const date = b.planned_date || bookingDate(t.stops, t.trip.start_date, b);
        if (!date) continue;
        const remindAt = berlinInstant(date, b.start_time) - REMINDER_LEAD_MIN * MIN;
        if (!(now - REMINDER_WINDOW_MIN * MIN < remindAt && remindAt <= now)) continue;
        const place = b.address || t.stops.find((s) => s.id === b.stop_id)?.name || '';
        const ticket = b.kind !== 'restaurant' && !!t.ticketBookingIds?.has(b.id);
        out.push({
            title: `In 2 Stunden: ${b.title}`,
            body: [`${b.start_time} Uhr${place ? ` · ${place}` : ''}`, ...(ticket ? ['Ticket öffnen'] : [])].join('\n'),
            url: `/trip/${t.trip.id}/bookings#${ticket ? 'ticket' : 'booking'}-${b.id}`,
            tag: `booking-${b.id}`,
        });
    }
    return out;
}

/** Sprungziel auf der Buchungsseite: #booking-<id> klappt die Buchung auf, #ticket-<id> zeigt ihr Ticket */
export function bookingHash(hash: string): { id: number; ticket: boolean } | null {
    const m = /^#(booking|ticket)-(\d+)$/.exec(hash);
    return m ? { id: Number(m[2]), ticket: m[1] === 'ticket' } : null;
}
