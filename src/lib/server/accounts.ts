// Datenbank für Konten: Anmeldebremse, Passwörter, Sitzungen, Konto löschen, Einladungslinks.
import { neon } from '@neondatabase/serverless';
import { DATABASE_URL } from '$env/static/private';
import type { OwnedTrip } from '$lib/security.js';

const sql = neon(DATABASE_URL);

// -- Anmeldebremse (Vercel merkt sich zwischen zwei Aufrufen nichts, darum in der Datenbank) --

export async function getAttempts(key: string, windowMs: number): Promise<Date[]> {
    const since = new Date(Date.now() - 2 * windowMs).toISOString();
    const rows = await sql`SELECT at FROM auth_attempts WHERE key = ${key} AND at > ${since}::timestamptz`;
    return rows.map((r) => new Date(r.at as string));
}

export async function addAttempt(...keys: string[]): Promise<void> {
    await sql.transaction([
        ...keys.map((k) => sql`INSERT INTO auth_attempts (key) VALUES (${k})`),
        sql`DELETE FROM auth_attempts WHERE at < NOW() - INTERVAL '1 day'`,
    ]);
}

export async function clearAttempts(key: string): Promise<void> {
    await sql`DELETE FROM auth_attempts WHERE key = ${key}`;
}

// -- Passwort und Sitzungen ---------------------------------------------------------------

export async function getPasswordHash(userId: number): Promise<string | null> {
    const rows = await sql`SELECT password_hash FROM users WHERE id = ${userId}`;
    return (rows[0]?.password_hash as string) ?? null;
}

export async function setPassword(userId: number, hash: string, mustChange: boolean): Promise<void> {
    await sql`UPDATE users SET password_hash = ${hash}, must_change_password = ${mustChange} WHERE id = ${userId}`;
}

/** Meldet alle Geräte des Nutzers ab, außer der Sitzung mit diesem Token-Hash (null: alle). */
export async function endSessions(userId: number, keepHash: string | null): Promise<void> {
    await sql`DELETE FROM auth_sessions WHERE user_id = ${userId} AND token IS DISTINCT FROM ${keepHash}`;
}

export interface UserRow { id: number; username: string; created_at: string; must_change_password: boolean; trips: number }

export async function listUsers(): Promise<UserRow[]> {
    return (await sql`
        SELECT u.id, u.username, u.created_at, u.must_change_password,
               (SELECT COUNT(*)::INT FROM trips t WHERE t.user_id = u.id) AS trips
        FROM users u ORDER BY lower(u.username)
    `) as UserRow[];
}

// -- Konto löschen ------------------------------------------------------------------------

/** Eigene Reisen mit ihren Mitplanern (für den Übergabe-Plan). */
export async function ownedTrips(userId: number): Promise<OwnedTrip[]> {
    const trips = await sql`SELECT id, name FROM trips WHERE user_id = ${userId} ORDER BY id`;
    const members = await sql`
        SELECT m.trip_id, m.user_id, u.username, m.added_at
        FROM trip_members m JOIN trips t ON t.id = m.trip_id JOIN users u ON u.id = m.user_id
        WHERE t.user_id = ${userId}
    `;
    return trips.map((t) => ({
        id: t.id as number,
        name: t.name as string,
        members: members
            .filter((m) => m.trip_id === t.id)
            .map((m) => ({ user_id: m.user_id as number, username: m.username as string, added_at: m.added_at as string })),
    }));
}

/**
 * Reisen, in denen der Nutzer Ausgaben bezahlt hat oder an Ausgaben beteiligt ist. Die Datenbank
 * würde diese Ausgaben mit dem Konto löschen und damit die Abrechnung der anderen ändern.
 */
export async function tripsWithExpenses(userId: number): Promise<{ id: number; name: string }[]> {
    return (await sql`
        SELECT DISTINCT t.id, t.name FROM trips t JOIN trip_expenses e ON e.trip_id = t.id
        WHERE e.paid_by = ${userId}
           OR EXISTS (SELECT 1 FROM trip_expense_shares s WHERE s.expense_id = e.id AND s.person_id = ${userId})
        ORDER BY t.id
    `) as { id: number; name: string }[];
}

/** Reisen übergeben und danach das Konto löschen (Sitzungen und Mitgliedschaften fallen mit weg). */
export async function transferAndDeleteUser(userId: number, transfers: { trip_id: number; to: number }[]): Promise<void> {
    await sql.transaction([
        ...transfers.flatMap((t) => [
            sql`UPDATE trips SET user_id = ${t.to} WHERE id = ${t.trip_id} AND user_id = ${userId}`,
            sql`DELETE FROM trip_members WHERE trip_id = ${t.trip_id} AND user_id = ${t.to}`,
        ]),
        sql`DELETE FROM users WHERE id = ${userId}`,
    ]);
}

// -- Einladungslinks ----------------------------------------------------------------------

/** Neuer Link für die Reise; ein älterer Link der Reise gilt danach nicht mehr. */
export async function createInvite(tripId: number, tokenHash: string, userId: number, expiresAt: Date): Promise<void> {
    await sql.transaction([
        sql`DELETE FROM trip_invites WHERE trip_id = ${tripId}`,
        sql`INSERT INTO trip_invites (trip_id, token_hash, created_by, expires_at)
            VALUES (${tripId}, ${tokenHash}, ${userId}, ${expiresAt.toISOString()}::timestamptz)`,
    ]);
}

export async function getInvite(tripId: number): Promise<{ expires_at: string } | null> {
    const rows = await sql`SELECT expires_at FROM trip_invites WHERE trip_id = ${tripId} AND expires_at > NOW()`;
    return rows[0] ? { expires_at: new Date(rows[0].expires_at as string).toISOString() } : null;
}

export async function revokeInvites(tripId: number): Promise<void> {
    await sql`DELETE FROM trip_invites WHERE trip_id = ${tripId}`;
}

export interface InviteInfo { trip_id: number; trip_name: string; owner_id: number; owner_name: string; expires_at: string }

export async function findInvite(tokenHash: string): Promise<InviteInfo | null> {
    const rows = await sql`
        SELECT i.trip_id, t.name AS trip_name, t.user_id AS owner_id, u.username AS owner_name, i.expires_at
        FROM trip_invites i JOIN trips t ON t.id = i.trip_id JOIN users u ON u.id = t.user_id
        WHERE i.token_hash = ${tokenHash}
    `;
    if (!rows[0]) return null;
    const r = rows[0];
    return {
        trip_id: r.trip_id as number, trip_name: r.trip_name as string, owner_id: r.owner_id as number,
        owner_name: r.owner_name as string, expires_at: new Date(r.expires_at as string).toISOString(),
    };
}

// -- Kalender-Abo: geheimer Link je Person und Reise (Token zum Wiederanzeigen, gesucht wird über den Hash) --

export interface CalendarFeed {
    with_refs: boolean; created_at: string; last_fetch: string | null;
    /** null bei Abos von vor dem 2026-12-30 (damals nur der Hash gespeichert) */
    token: string | null;
}

/** Neuer Link für diese Person und Reise; ein älterer gilt danach nicht mehr. */
export async function createCalendarFeed(tripId: number, userId: number, token: string, tokenHash: string, withRefs: boolean): Promise<void> {
    await sql.transaction([
        sql`DELETE FROM trip_calendar_feeds WHERE trip_id = ${tripId} AND user_id = ${userId}`,
        sql`INSERT INTO trip_calendar_feeds (trip_id, user_id, token, token_hash, with_refs)
            VALUES (${tripId}, ${userId}, ${token}, ${tokenHash}, ${withRefs})`,
    ]);
}

export async function getCalendarFeed(tripId: number, userId: number): Promise<CalendarFeed | null> {
    const rows = await sql`SELECT with_refs, created_at, last_fetch, token FROM trip_calendar_feeds WHERE trip_id = ${tripId} AND user_id = ${userId}`;
    if (!rows[0]) return null;
    const r = rows[0];
    return {
        with_refs: r.with_refs as boolean,
        created_at: new Date(r.created_at as string).toISOString(),
        last_fetch: r.last_fetch ? new Date(r.last_fetch as string).toISOString() : null,
        token: (r.token as string | null) ?? null,
    };
}

export async function deleteCalendarFeed(tripId: number, userId: number): Promise<void> {
    await sql`DELETE FROM trip_calendar_feeds WHERE trip_id = ${tripId} AND user_id = ${userId}`;
}

/**
 * Reise und Einstellungen zu einem Abo-Token, nur solange die Person die Reise noch besitzt oder
 * Mitplaner ist (wer entfernt wird, dessen Abo liefert ab dann nichts mehr). Merkt sich den Abruf.
 */
export async function findCalendarFeed(tokenHash: string): Promise<{ trip_id: number; with_refs: boolean } | null> {
    const rows = await sql`
        UPDATE trip_calendar_feeds f SET last_fetch = NOW()
        FROM trips t
        WHERE f.token_hash = ${tokenHash} AND t.id = f.trip_id
          AND (t.user_id = f.user_id OR EXISTS (SELECT 1 FROM trip_members m WHERE m.trip_id = f.trip_id AND m.user_id = f.user_id))
        RETURNING f.trip_id, f.with_refs
    `;
    return rows[0] ? { trip_id: rows[0].trip_id as number, with_refs: rows[0].with_refs as boolean } : null;
}
