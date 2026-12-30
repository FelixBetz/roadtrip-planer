// Reine Logik der Anmeldung und Konten (ohne Datenbank, damit testbar), siehe README „Sicherheit“.
import { createHash, randomBytes, randomInt } from 'crypto';

/** Zufälliger Token für Cookie oder Einladungslink (256 Bit, URL-tauglich). */
export function newToken(): string {
    return randomBytes(32).toString('base64url');
}

/** In der Datenbank steht nur dieser Hash: wer die Tabelle liest, kann sich damit nicht anmelden. */
export function hashToken(token: string): string {
    return createHash('sha256').update(token).digest('hex');
}

export interface Limit { max: number; windowMs: number }

/** 5 falsche Passwörter für einen Benutzernamen sperren ihn 15 Minuten. */
export const LOGIN_USER: Limit = { max: 5, windowMs: 15 * 60_000 };
/** Gegen das Durchprobieren vieler Namen von einer Adresse aus. */
export const LOGIN_IP: Limit = { max: 30, windowMs: 15 * 60_000 };
/** Höchstens 5 Registrierungsversuche pro Stunde und Adresse. */
export const REGISTER_IP: Limit = { max: 5, windowMs: 60 * 60_000 };

/**
 * Bis wann gesperrt ist, oder null. Liegen bis zum letzten Versuch innerhalb eines Zeitfensters
 * mindestens `max` Versuche, ist ab dem letzten Versuch ein Fenster lang gesperrt. Während der
 * Sperre werden keine Versuche gezählt, sie verlängert sich also nicht.
 */
export function lockedUntil(attempts: Date[], now: Date, limit: Limit): Date | null {
    if (!attempts.length) return null;
    const last = Math.max(...attempts.map((t) => t.getTime()));
    const until = last + limit.windowMs;
    if (until <= now.getTime()) return null;
    const inWindow = attempts.filter((t) => t.getTime() > last - limit.windowMs).length;
    return inWindow >= limit.max ? new Date(until) : null;
}

/** Ziel nach dem Anmelden: nur ein Pfad auf dieser Seite, nie eine fremde Adresse. */
export function safeNext(next: string | null | undefined): string {
    if (!next || !next.startsWith('/') || next.startsWith('//') || next.startsWith('/\\')) return '/';
    return next;
}

/** Admins stehen in ADMIN_USERNAMES (kommagetrennt). */
export function isAdmin(username: string, adminList: string | undefined): boolean {
    const names = (adminList ?? '').split(',').map((s) => s.trim().toLowerCase()).filter(Boolean);
    return names.includes(username.toLowerCase());
}

export interface OwnedTrip {
    id: number;
    name: string;
    members: { user_id: number; username: string; added_at: string }[];
}

export type TripFate =
    | { trip_id: number; name: string; action: 'transfer'; to: number; toName: string }
    | { trip_id: number; name: string; action: 'delete' };

/**
 * Was beim Löschen eines Kontos mit seinen Reisen passiert: mit Mitplanern geht die Reise an den
 * gewählten (sonst den, der am längsten dabei ist), ohne Mitplaner wird sie gelöscht.
 */
export function deletionPlan(trips: OwnedTrip[], choices: Record<number, number>): TripFate[] {
    return trips.map((t) => {
        if (!t.members.length) return { trip_id: t.id, name: t.name, action: 'delete' };
        const longest = [...t.members].sort((a, b) => a.added_at.localeCompare(b.added_at) || a.user_id - b.user_id)[0];
        const m = t.members.find((x) => x.user_id === choices[t.id]) ?? longest;
        return { trip_id: t.id, name: t.name, action: 'transfer', to: m.user_id, toName: m.username };
    });
}

export const INVITE_DAYS = 7;

export function inviteExpiresAt(now: Date): Date {
    return new Date(now.getTime() + INVITE_DAYS * 24 * 60 * 60_000);
}

export function inviteActive(invite: { expires_at: string } | null, now: Date): boolean {
    return !!invite && new Date(invite.expires_at).getTime() > now.getTime();
}

// Ohne l, 0, 1: am Telefon oder auf Papier nicht zu verwechseln
const TEMP_ALPHABET = 'abcdefghijkmnopqrstuvwxyz23456789';

/** Vorläufiges Passwort, das der Admin weitergibt (12 Zeichen, gut 60 Bit). */
export function tempPassword(): string {
    const part = () => Array.from({ length: 4 }, () => TEMP_ALPHABET[randomInt(TEMP_ALPHABET.length)]).join('');
    return `${part()}-${part()}-${part()}`;
}

// Ohne Anmeldung erreichbar. /api/cron/ ruft Vercel nach Zeitplan auf; jeder Endpunkt dort
// prüft selbst „Authorization: Bearer CRON_SECRET“. /cal/ ist das Kalender-Abo: Google & Co. rufen es
// ohne Cookie ab, der geheime Token im Pfad ist die Anmeldung (siehe calendarFeedToken).
const PUBLIC_PAGES = ['/login', '/register'];
const PUBLIC_PREFIXES = ['/api/cron/', '/cal/'];

/** Token aus „/cal/<token>.ics“, oder null, wenn der Pfadteil nicht so aussieht wie ein newToken(). */
export function calendarFeedToken(file: string): string | null {
    const m = /^([A-Za-z0-9_-]{43})\.ics$/.exec(file);
    return m ? m[1] : null;
}

/** Link zum Abonnieren in Google Kalender (öffnet dort „Kalender hinzufügen“). */
export function googleSubscribeUrl(feedUrl: string): string {
    return `https://calendar.google.com/calendar/r?cid=${encodeURIComponent(feedUrl.replace(/^https?:/, 'webcal:'))}`;
}

export function isPublicPath(path: string): boolean {
    return PUBLIC_PAGES.some((p) => path === p || path.startsWith(p + '/')) || PUBLIC_PREFIXES.some((p) => path.startsWith(p));
}
