/**
 * Push-Benachrichtigungen (Web Push mit VAPID): Abos in push_subscriptions, Senden, und die täglichen
 * Läufe morgens und abends. Ohne VAPID_PUBLIC_KEY/VAPID_PRIVATE_KEY/VAPID_SUBJECT ist Push aus;
 * ohne Tabelle (npm run setup-db) ebenso.
 */
import { neon } from '@neondatabase/serverless';
import { sendNotification } from 'web-push';
import { DATABASE_URL } from '$env/static/private';
import { env } from '$env/dynamic/private';
import { getTrip, getAllStops, getBookings, getBookingFiles, getTripMembers } from '$lib/db.js';
import { ticketsEnabled } from './blob.js';
import { ensureRoute } from './trip.js';
import { isExpired, type PushMessage, type SubscriptionKeys, type TripInput } from '$lib/push.js';
import { isRunning, tripRange } from '$lib/today.js';

const sql = neon(DATABASE_URL);

export type PushKind = 'morning_summary' | 'evening_open';

export interface PushPrefs {
    morning_summary: boolean;
    evening_open: boolean;
}

interface SubscriptionRow extends SubscriptionKeys, PushPrefs {
    id: number;
    user_id: number;
}

/** Öffentlicher Schlüssel, wenn Push eingerichtet ist (alle drei Variablen gesetzt), sonst null */
export function pushPublicKey(): string | null {
    return env.VAPID_PUBLIC_KEY && env.VAPID_PRIVATE_KEY && env.VAPID_SUBJECT ? env.VAPID_PUBLIC_KEY : null;
}

let tableChecked: { ok: boolean; at: number } | null = null;

/** Gibt es schon push_subscriptions? (gemerkt; „nein“ nur eine Minute) */
export async function pushReady(): Promise<boolean> {
    if (!pushPublicKey()) return false;
    if (tableChecked && (tableChecked.ok || Date.now() - tableChecked.at < 60_000)) return tableChecked.ok;
    const rows = await sql`SELECT 1 FROM information_schema.tables WHERE table_name = 'push_subscriptions'`;
    tableChecked = { ok: rows.length > 0, at: Date.now() };
    return tableChecked.ok;
}

// -- Abos ----------------------------------------------------------

/** Abo dieses Geräts speichern; derselbe Endpunkt gehört danach dem angemeldeten Nutzer */
export async function saveSubscription(userId: number, s: SubscriptionKeys, p: PushPrefs): Promise<void> {
    await sql`
        INSERT INTO push_subscriptions (user_id, endpoint, p256dh, auth, morning_summary, evening_open)
        VALUES (${userId}, ${s.endpoint}, ${s.p256dh}, ${s.auth}, ${p.morning_summary}, ${p.evening_open})
        ON CONFLICT (endpoint) DO UPDATE SET user_id = EXCLUDED.user_id, p256dh = EXCLUDED.p256dh, auth = EXCLUDED.auth,
            morning_summary = EXCLUDED.morning_summary, evening_open = EXCLUDED.evening_open
    `;
}

export async function getSubscription(userId: number, endpoint: string): Promise<SubscriptionRow | null> {
    const rows = await sql`SELECT * FROM push_subscriptions WHERE user_id = ${userId} AND endpoint = ${endpoint}`;
    return (rows[0] as SubscriptionRow) ?? null;
}

export async function setPrefs(userId: number, endpoint: string, p: PushPrefs): Promise<boolean> {
    const rows = await sql`
        UPDATE push_subscriptions SET morning_summary = ${p.morning_summary}, evening_open = ${p.evening_open}
        WHERE user_id = ${userId} AND endpoint = ${endpoint} RETURNING id
    `;
    return rows.length > 0;
}

export async function deleteSubscription(userId: number, endpoint: string): Promise<void> {
    await sql`DELETE FROM push_subscriptions WHERE user_id = ${userId} AND endpoint = ${endpoint}`;
}

async function subscriptionsFor(userIds: number[], kind: PushKind): Promise<SubscriptionRow[]> {
    if (!userIds.length) return [];
    const rows = kind === 'morning_summary'
        ? await sql`SELECT * FROM push_subscriptions WHERE user_id = ANY(${userIds}) AND morning_summary`
        : await sql`SELECT * FROM push_subscriptions WHERE user_id = ANY(${userIds}) AND evening_open`;
    return rows as SubscriptionRow[];
}

// -- Senden --------------------------------------------------------

/** An ein Abo senden; abgelaufene Abos (404/410) werden gelöscht. true = angekommen beim Push-Dienst */
export async function send(sub: SubscriptionRow, msg: PushMessage): Promise<boolean> {
    try {
        await sendNotification(
            { endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } },
            JSON.stringify(msg),
            {
                vapidDetails: { subject: env.VAPID_SUBJECT!, publicKey: env.VAPID_PUBLIC_KEY!, privateKey: env.VAPID_PRIVATE_KEY! },
                TTL: 6 * 3600,
            },
        );
        return true;
    } catch (e) {
        const status = (e as { statusCode?: number }).statusCode;
        if (isExpired(status)) {
            await sql`DELETE FROM push_subscriptions WHERE id = ${sub.id}`;
            console.log('push subscription expired, deleted', sub.id);
        } else {
            console.error('push send failed', status, e);
        }
        return false;
    }
}

/** Reisen mit Startdatum (Kandidaten für die täglichen Läufe) */
async function datedTripIds(): Promise<number[]> {
    const rows = await sql`SELECT id FROM trips WHERE start_date <> ''`;
    return rows.map((r) => r.id as number);
}

/**
 * Täglicher Lauf: für jede Reise, die am Datum läuft, die Nachricht bauen und an die Mitglieder
 * senden, die diese Art eingeschaltet haben. build liefert null, wenn es nichts zu sagen gibt.
 */
export async function notifyTrips(kind: PushKind, date: string, build: (t: TripInput, date: string) => PushMessage | null) {
    let trips = 0, sent = 0;
    if (!(await pushReady())) return { trips, sent, note: 'push not configured' };
    for (const id of await datedTripIds()) {
        const trip = await getTrip(id);
        if (!trip) continue;
        const stops = await getAllStops(id);
        if (!isRunning(tripRange(stops, trip.start_date), date)) continue;
        const [bookings, files, { route }] = await Promise.all([
            getBookings(id), ticketsEnabled() ? getBookingFiles(id) : Promise.resolve(null), ensureRoute(trip, stops),
        ]);
        const ticketBookingIds = files ? new Set(files.flatMap((f) => (f.booking_id === null ? [] : [f.booking_id]))) : null;
        const msg = build({ trip, stops, route, bookings, ticketBookingIds }, date);
        if (!msg) continue;
        trips++;
        const members = await getTripMembers(id);
        for (const sub of await subscriptionsFor(members.map((m) => m.user_id), kind)) if (await send(sub, msg)) sent++;
    }
    console.log('push', kind, date, 'trips', trips, 'sent', sent);
    return { trips, sent };
}
