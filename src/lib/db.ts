import { neon } from '@neondatabase/serverless';
import { DATABASE_URL } from '$env/static/private';
import type { User, Trip, NewTrip, Stop, StopInput, RouteData, TripMember, Booking, BookingFile, TripNote, Sight } from './types.js';
import type { NoteInput } from './notes.js';
import type { SightInput } from './sights.js';
import type { BookingInput } from './bookings.js';
import type { Person, Expense, ExpenseShare } from './costs.js';
import { allowedRestoreIds } from './undo.js';
import { autoToPrune, parseSnapshot, restoreList, type Snapshot, type SnapshotData } from './snapshots.js';
import { lodgingCid } from './lodgingCosts.js';

const sql = neon(DATABASE_URL);

// Reise inkl. Namen von Besitzer und letztem Bearbeiter
const TRIP_SELECT = `
    SELECT t.id, t.user_id, t.name, t.description, t.start_date, t.avoid_highways, t.avoid_tolls,
           t.created_at, t.version, t.stops_version, t.updated_by,
           ub.username AS updated_by_name, o.username AS owner_name
    FROM trips t
    JOIN users o ON o.id = t.user_id
    LEFT JOIN users ub ON ub.id = t.updated_by`;

/** Wird geworfen, wenn jemand anderes die Ortsliste inzwischen geändert hat. */
export class VersionConflictError extends Error {
    constructor() { super('version_conflict'); }
}

// -- Users ---------------------------------------------------------

export async function createUser(username: string, passwordHash: string): Promise<User> {
    const rows = await sql`
        INSERT INTO users (username, password_hash)
        VALUES (${username}, ${passwordHash})
        RETURNING id, username, created_at
    `;
    return rows[0] as User;
}

export async function getUserByUsername(username: string): Promise<(User & { password_hash: string }) | null> {
    const rows = await sql`
        SELECT id, username, password_hash, created_at FROM users WHERE username = ${username}
    `;
    return (rows[0] as (User & { password_hash: string })) ?? null;
}

export async function getUserById(id: number): Promise<User | null> {
    const rows = await sql`
        SELECT id, username, created_at, must_change_password FROM users WHERE id = ${id}
    `;
    return (rows[0] as User) ?? null;
}

// -- Auth Sessions -------------------------------------------------

export async function createAuthSession(token: string, userId: number, expiresAt: string): Promise<void> {
    await sql`
        INSERT INTO auth_sessions (token, user_id, expires_at)
        VALUES (${token}, ${userId}, ${expiresAt})
    `;
}

export async function getAuthSession(token: string): Promise<{ user_id: number; expires_at: string } | null> {
    const rows = await sql`
        SELECT user_id, expires_at FROM auth_sessions WHERE token = ${token}
    `;
    return (rows[0] as { user_id: number; expires_at: string }) ?? null;
}

export async function deleteAuthSession(token: string): Promise<void> {
    await sql`DELETE FROM auth_sessions WHERE token = ${token}`;
}

export async function deleteExpiredAuthSessions(): Promise<void> {
    await sql`DELETE FROM auth_sessions WHERE expires_at::timestamptz < NOW()`;
}

// -- Trips ---------------------------------------------------------

/** Eigene und mit dem Nutzer geteilte Reisen */
export async function getUserTrips(userId: number): Promise<Trip[]> {
    return await sql(
        `${TRIP_SELECT}
         WHERE t.user_id = $1
            OR EXISTS (SELECT 1 FROM trip_members m WHERE m.trip_id = t.id AND m.user_id = $1)
         ORDER BY t.created_at ASC`,
        [userId],
    ) as Trip[];
}

export async function getTrip(id: number): Promise<Trip | null> {
    const rows = await sql(`${TRIP_SELECT} WHERE t.id = $1`, [id]);
    return (rows[0] as Trip) ?? null;
}

export async function createTrip(data: NewTrip): Promise<Trip> {
    const rows = await sql`
        INSERT INTO trips (user_id, name, description, updated_by, avoid_highways, avoid_tolls)
        SELECT ${data.user_id}, ${data.name}, ${data.description}, ${data.user_id},
               COALESCE(last.avoid_highways, 0), COALESCE(last.avoid_tolls, 0)
        -- "Autobahn/Maut meiden" von der zuletzt bearbeiteten eigenen Reise übernehmen
        FROM (SELECT 1) AS one
        LEFT JOIN LATERAL (
            SELECT avoid_highways, avoid_tolls FROM trips
            WHERE user_id = ${data.user_id}
            ORDER BY updated_at DESC, id DESC LIMIT 1
        ) AS last ON TRUE
        RETURNING id
    `;
    return (await getTrip((rows[0] as { id: number }).id))!;
}

export type TripUpdate = Partial<Pick<Trip, 'name' | 'description' | 'start_date' | 'avoid_highways' | 'avoid_tolls'>>;

/** Ändert nur die übergebenen Felder, damit sich zwei Bearbeiter nicht gegenseitig überschreiben. */
export async function updateTrip(id: number, data: TripUpdate, userId: number): Promise<Trip | null> {
    await sql(
        `UPDATE trips
         SET name           = COALESCE($2, name),
             description    = COALESCE($3, description),
             start_date     = COALESCE($4, start_date),
             avoid_highways = COALESCE($5, avoid_highways),
             avoid_tolls    = COALESCE($6, avoid_tolls),
             version        = version + 1,
             updated_by     = $7,
             updated_at     = NOW()::TEXT
         WHERE id = $1`,
        [id, data.name ?? null, data.description ?? null, data.start_date ?? null,
         data.avoid_highways ?? null, data.avoid_tolls ?? null, userId],
    );
    return getTrip(id);
}

export async function deleteTrip(id: number): Promise<boolean> {
    const result = await sql`DELETE FROM trips WHERE id = ${id}`;
    return (result as unknown as { rowCount: number }).rowCount > 0;
}

// -- Mitglieder (gemeinsames Bearbeiten) ------------------------------

export async function isTripMember(tripId: number, userId: number): Promise<boolean> {
    const rows = await sql`SELECT 1 FROM trip_members WHERE trip_id = ${tripId} AND user_id = ${userId}`;
    return rows.length > 0;
}

/** Besitzer zuerst, dann die Mitglieder in der Reihenfolge, in der sie hinzugefügt wurden */
export async function getTripMembers(tripId: number): Promise<TripMember[]> {
    return await sql`
        SELECT u.id AS user_id, u.username, TRUE AS is_owner
        FROM trips t JOIN users u ON u.id = t.user_id
        WHERE t.id = ${tripId}
        UNION ALL
        SELECT * FROM (
            SELECT u.id AS user_id, u.username, FALSE AS is_owner
            FROM trip_members m JOIN users u ON u.id = m.user_id
            WHERE m.trip_id = ${tripId}
            ORDER BY m.added_at ASC
        ) members
    ` as TripMember[];
}

export async function addTripMember(tripId: number, userId: number): Promise<void> {
    await sql`
        INSERT INTO trip_members (trip_id, user_id) VALUES (${tripId}, ${userId})
        ON CONFLICT DO NOTHING
    `;
}

export async function removeTripMember(tripId: number, userId: number): Promise<void> {
    await sql`DELETE FROM trip_members WHERE trip_id = ${tripId} AND user_id = ${userId}`;
}

// -- Route (Cache der berechneten Strecke) ------------------------

export async function getTripRoute(tripId: number): Promise<RouteData | null> {
    const rows = await sql`SELECT route_data FROM trips WHERE id = ${tripId}`;
    const row = rows[0] as { route_data: string | null } | undefined;
    if (!row || !row.route_data) return null;
    try { return JSON.parse(row.route_data) as RouteData; } catch { return null; }
}

export async function setTripRoute(tripId: number, data: RouteData | null): Promise<void> {
    await sql`UPDATE trips SET route_data = ${data ? JSON.stringify(data) : null} WHERE id = ${tripId}`;
}

// -- Stops ---------------------------------------------------------

export async function getAllStops(tripId: number): Promise<Stop[]> {
    const rows = await sql`
        SELECT * FROM trip_stops WHERE trip_id = ${tripId} ORDER BY position ASC
    ` as Stop[];
    // DOUBLE PRECISION kommt als number, INTEGER ebenfalls — nur zur Sicherheit normalisieren
    return rows.map(normalizeStop);
}

/**
 * Speichert die Ortsliste (Reihenfolge = Array-Reihenfolge). Bestehende Orte behalten ihre id
 * und ihre Texte, es werden nur Position und Koordinaten übernommen. Texte ändert updateStop,
 * so gehen Notizen nicht verloren, wenn gleichzeitig jemand die Route umbaut.
 *
 * baseVersion ist die stops_version, auf der der Bearbeiter aufgebaut hat. Hat inzwischen
 * jemand anderes die Liste geändert, wird nichts gespeichert (VersionConflictError).
 */
export async function replaceStops(tripId: number, baseVersion: number, stops: StopInput[], userId: number): Promise<void> {
    const keep = stops.map((s) => s.id).filter((id): id is number => typeof id === 'number');
    // Rückgängig: gelöschte Orte mit übernommener Unterkunft bekommen ihre alte id zurück
    const wanted = stops.flatMap((s) => (s.id == null && s.restore_id ? [s.restore_id] : []));
    let allowed = new Set<number>();
    if (wanted.length) {
        const [taken, cids] = await Promise.all([
            sql`SELECT id FROM trip_stops WHERE id = ANY(${wanted}::INTEGER[])`,
            sql`SELECT client_id FROM trip_expenses WHERE trip_id = ${tripId} AND client_id = ANY(${wanted.map(lodgingCid)}::TEXT[])`,
        ]);
        allowed = allowedRestoreIds(wanted, new Set(taken.map((r) => r.id as number)), new Set(cids.map((r) => r.client_id as string)));
    }
    const newId = (s: StopInput) => (s.restore_id && allowed.has(s.restore_id) ? s.restore_id : null);
    try {
        await sql.transaction([
            // Erst die Version hochzählen (sperrt die Zeile). Passt die Basis nicht, bricht der
            // ungültige Cast die ganze Transaktion ab.
            sql`
                UPDATE trips
                SET stops_version = CASE WHEN stops_version = ${baseVersion} THEN stops_version + 1
                                         ELSE ('version_conflict:' || stops_version)::INTEGER END,
                    version       = version + 1,
                    updated_by    = ${userId},
                    updated_at    = NOW()::TEXT
                WHERE id = ${tripId}
            `,
            sql`DELETE FROM trip_stops WHERE trip_id = ${tripId} AND NOT (id = ANY(${keep}::INTEGER[]))`,
            ...stops.map((s, i) => typeof s.id === 'number'
                ? sql`
                    UPDATE trip_stops SET position = ${i + 1}, lat = ${s.lat}, lon = ${s.lon}
                    WHERE id = ${s.id} AND trip_id = ${tripId}
                `
                : sql`
                    INSERT INTO trip_stops (id, trip_id, position, kind, name, lat, lon, notes, rest_days, rest_notes, visit_minutes,
                                            lodging_name, lodging_address, lodging_url, lodging_checkin, lodging_checkout,
                                            lodging_price, lodging_booking_ref, lodging_phone, lodging_lat, lodging_lon,
                                            parking_kind, parking_price, parking_address, parking_lat, parking_lon, parking_notes,
                                            lodging_ztl, lodging_ztl_reported)
                    VALUES (COALESCE(${newId(s)}::INTEGER, nextval(pg_get_serial_sequence('trip_stops', 'id'))), ${tripId}, ${i + 1}, ${s.kind}, ${s.name}, ${s.lat}, ${s.lon}, ${s.notes},
                            ${s.rest_days}, ${s.rest_notes}, ${s.visit_minutes}, ${s.lodging_name}, ${s.lodging_address},
                            ${s.lodging_url}, ${s.lodging_checkin}, ${s.lodging_checkout}, ${s.lodging_price},
                            ${s.lodging_booking_ref}, ${s.lodging_phone}, ${s.lodging_lat}, ${s.lodging_lon},
                            ${s.parking_kind}, ${s.parking_price}, ${s.parking_address}, ${s.parking_lat}, ${s.parking_lon}, ${s.parking_notes},
                            ${s.lodging_ztl}, ${s.lodging_ztl_reported})
                `),
        ]);
    } catch (e) {
        if (String((e as Error)?.message).includes('version_conflict')) throw new VersionConflictError();
        throw e;
    }
}

export type StopUpdate = Partial<Pick<Stop, 'name' | 'notes' | 'kind' | 'rest_days' | 'rest_notes' | 'visit_minutes' | LodgingField | 'depart_time' | 'break_minutes'>>;

// Abfahrt und Pausen je Fahrtag (seit 2027-01-01). Ohne `npm run setup-db` fehlen die Spalten:
// dann liefern die Abfragen sie nicht mit und die Eingabe ist aus.
let dayTimesChecked: { ok: boolean; at: number } | null = null;

/** Hat die Datenbank schon trip_stops.depart_time? (gemerkt; „nein“ nur eine Minute) */
export async function dayTimesReady(): Promise<boolean> {
    if (dayTimesChecked && (dayTimesChecked.ok || Date.now() - dayTimesChecked.at < 60_000)) return dayTimesChecked.ok;
    const rows = await sql`
        SELECT 1 FROM information_schema.columns WHERE table_name = 'trip_stops' AND column_name = 'depart_time'
    `;
    dayTimesChecked = { ok: rows.length > 0, at: Date.now() };
    return dayTimesChecked.ok;
}

export type LodgingField = 'lodging_name' | 'lodging_address' | 'lodging_url' | 'lodging_checkin' | 'lodging_checkout'
    | 'lodging_price' | 'lodging_booking_ref' | 'lodging_phone' | 'lodging_lat' | 'lodging_lon'
    | 'parking_kind' | 'parking_price' | 'parking_address' | 'parking_lat' | 'parking_lon' | 'parking_notes'
    | 'lodging_ztl' | 'lodging_ztl_reported';

/** Zahlen aus der DB sicher als number liefern */
function normalizeStop(s: Stop): Stop {
    const num = (v: unknown) => (v === null || v === undefined ? null : Number(v));
    return {
        ...s, lat: Number(s.lat), lon: Number(s.lon), lodging_price: Number(s.lodging_price) || 0,
        lodging_lat: num(s.lodging_lat), lodging_lon: num(s.lodging_lon),
        parking_price: Number(s.parking_price) || 0, parking_lat: num(s.parking_lat), parking_lon: num(s.parking_lon),
    };
}

/**
 * Ändert nur die übergebenen Felder eines Orts. null = Ort gibt es nicht (mehr).
 * Die Unterkunftskoordinaten werden gesetzt, sobald lodging_lat übergeben ist, auch auf null.
 * Ohne sie bleiben sie, außer die Adresse ändert sich wirklich: dann gehören sie nicht mehr dazu.
 * Für den Parkplatz (parking_address, parking_lat/lon) gilt dasselbe.
 */
export async function updateStop(tripId: number, id: number, data: StopUpdate, userId: number): Promise<Stop | null> {
    const setCoords = 'lodging_lat' in data;
    const newAddress = data.lodging_address ?? null;
    const setParkingCoords = 'parking_lat' in data;
    const newParkingAddress = data.parking_address ?? null;
    const setTimes = ('depart_time' in data || 'break_minutes' in data) && (await dayTimesReady());
    const results = await sql.transaction([
        sql`
            UPDATE trip_stops
            SET name          = COALESCE(${data.name ?? null}, name),
                notes         = COALESCE(${data.notes ?? null}, notes),
                kind          = COALESCE(${data.kind ?? null}, kind),
                rest_days     = COALESCE(${data.rest_days ?? null}::INTEGER, rest_days),
                rest_notes    = COALESCE(${data.rest_notes ?? null}, rest_notes),
                visit_minutes = COALESCE(${data.visit_minutes ?? null}::INTEGER, visit_minutes),
                lodging_name    = COALESCE(${data.lodging_name ?? null}, lodging_name),
                lodging_address = COALESCE(${data.lodging_address ?? null}, lodging_address),
                lodging_url         = COALESCE(${data.lodging_url ?? null}, lodging_url),
                lodging_checkin     = COALESCE(${data.lodging_checkin ?? null}, lodging_checkin),
                lodging_checkout    = COALESCE(${data.lodging_checkout ?? null}, lodging_checkout),
                lodging_price       = COALESCE(${data.lodging_price ?? null}::DOUBLE PRECISION, lodging_price),
                lodging_booking_ref = COALESCE(${data.lodging_booking_ref ?? null}, lodging_booking_ref),
                lodging_phone       = COALESCE(${data.lodging_phone ?? null}, lodging_phone),
                lodging_lat = CASE WHEN ${setCoords} THEN ${data.lodging_lat ?? null}::DOUBLE PRECISION
                                   WHEN ${newAddress}::TEXT IS NOT NULL AND ${newAddress}::TEXT <> lodging_address THEN NULL
                                   ELSE lodging_lat END,
                lodging_lon = CASE WHEN ${setCoords} THEN ${data.lodging_lon ?? null}::DOUBLE PRECISION
                                   WHEN ${newAddress}::TEXT IS NOT NULL AND ${newAddress}::TEXT <> lodging_address THEN NULL
                                   ELSE lodging_lon END,
                parking_kind    = COALESCE(${data.parking_kind ?? null}, parking_kind),
                parking_price   = COALESCE(${data.parking_price ?? null}::DOUBLE PRECISION, parking_price),
                parking_address = COALESCE(${data.parking_address ?? null}, parking_address),
                parking_notes   = COALESCE(${data.parking_notes ?? null}, parking_notes),
                parking_lat = CASE WHEN ${setParkingCoords} THEN ${data.parking_lat ?? null}::DOUBLE PRECISION
                                   WHEN ${newParkingAddress}::TEXT IS NOT NULL AND ${newParkingAddress}::TEXT <> parking_address THEN NULL
                                   ELSE parking_lat END,
                parking_lon = CASE WHEN ${setParkingCoords} THEN ${data.parking_lon ?? null}::DOUBLE PRECISION
                                   WHEN ${newParkingAddress}::TEXT IS NOT NULL AND ${newParkingAddress}::TEXT <> parking_address THEN NULL
                                   ELSE parking_lon END,
                lodging_ztl          = COALESCE(${data.lodging_ztl ?? null}::BOOLEAN, lodging_ztl),
                lodging_ztl_reported = COALESCE(${data.lodging_ztl_reported ?? null}::BOOLEAN, lodging_ztl_reported)
            WHERE id = ${id} AND trip_id = ${tripId}
            RETURNING *
        `,
        ...(setTimes ? [sql`
            UPDATE trip_stops
            SET depart_time   = COALESCE(${data.depart_time ?? null}, depart_time),
                break_minutes = COALESCE(${data.break_minutes ?? null}::INTEGER, break_minutes)
            WHERE id = ${id} AND trip_id = ${tripId}
            RETURNING *
        `] : []),
        sql`
            UPDATE trips
            SET version = version + 1, updated_by = ${userId}, updated_at = NOW()::TEXT
            WHERE id = ${tripId} AND EXISTS (SELECT 1 FROM trip_stops WHERE id = ${id} AND trip_id = ${tripId})
        `,
    ]);
    const s = (results[setTimes ? 1 : 0] as Stop[])[0];
    return s ? normalizeStop(s) : null;
}

// -- Kosten ------------------------------------------------------------

/**
 * Personen der Abrechnung: Besitzer und Mitglieder der Reise, dazu Nutzer, die die Reise
 * verlassen haben, aber noch in Ausgaben vorkommen (former = true), damit die Salden aufgehen.
 */
export async function getCostPeople(tripId: number): Promise<Person[]> {
    const rows = await sql`
        WITH members AS (
            SELECT t.user_id AS id, 0 AS ord, '' AS added FROM trips t WHERE t.id = ${tripId}
            UNION
            SELECT m.user_id, 1, m.added_at FROM trip_members m WHERE m.trip_id = ${tripId}
        ),
        used AS (
            SELECT e.paid_by AS id FROM trip_expenses e WHERE e.trip_id = ${tripId}
            UNION
            SELECT s.person_id FROM trip_expense_shares s JOIN trip_expenses e ON e.id = s.expense_id WHERE e.trip_id = ${tripId}
        )
        SELECT u.id, u.username AS name, (m.id IS NULL) AS former
        FROM users u
        LEFT JOIN members m ON m.id = u.id
        WHERE u.id IN (SELECT id FROM members UNION SELECT id FROM used)
        ORDER BY (m.id IS NULL), m.ord, m.added, u.username
    `;
    return rows as Person[];
}

/** Alle Ausgaben einer Reise mit ihrer Aufteilung, neueste zuerst */
export async function getExpenses(tripId: number): Promise<Expense[]> {
    const rows = await sql`
        SELECT e.id, e.kind, e.title, e.amount_cents, e.date, e.paid_by, e.split_mode, e.client_id,
               COALESCE(json_agg(json_build_object('person_id', s.person_id, 'value', s.value)
                        ORDER BY s.person_id) FILTER (WHERE s.person_id IS NOT NULL), '[]') AS shares
        FROM trip_expenses e
        LEFT JOIN trip_expense_shares s ON s.expense_id = e.id
        WHERE e.trip_id = ${tripId}
        GROUP BY e.id
        ORDER BY NULLIF(e.date, '') DESC NULLS LAST, e.id DESC
    `;
    return rows as Expense[];
}

type ExpenseInput = Omit<Expense, 'id'>;

const shareArrays = (shares: ExpenseShare[]) => [shares.map((s) => s.person_id), shares.map((s) => s.value)];

/**
 * clientId: auf dem Gerät erzeugte ID. Gibt es sie in der Reise schon (doppelt gesendet), passiert nichts.
 * false = nicht angelegt, weil es die clientId schon gab.
 */
export async function createExpense(tripId: number, e: ExpenseInput, userId: number, clientId: string | null = null): Promise<boolean> {
    const [pids, vals] = shareArrays(e.shares);
    const rows = await sql`
        WITH ins AS (
            INSERT INTO trip_expenses (trip_id, kind, title, amount_cents, date, paid_by, split_mode, created_by, client_id)
            VALUES (${tripId}, ${e.kind}, ${e.title}, ${e.amount_cents}, ${e.date}, ${e.paid_by}, ${e.split_mode}, ${userId}, ${clientId})
            ON CONFLICT (trip_id, client_id) DO NOTHING
            RETURNING id
        )
        , sh AS (
            INSERT INTO trip_expense_shares (expense_id, person_id, value)
            SELECT ins.id, u.p, u.v FROM ins, unnest(${pids}::INTEGER[], ${vals}::INTEGER[]) AS u(p, v)
        )
        SELECT id FROM ins
    `;
    return rows.length > 0;
}

/** Wer hat die Ausgabe mit dieser clientId angelegt? (für „wurde schon von … übernommen“) */
export async function getExpenseCreator(tripId: number, clientId: string): Promise<{ created_by: number | null; username: string | null } | null> {
    const rows = await sql`
        SELECT e.created_by, u.username FROM trip_expenses e LEFT JOIN users u ON u.id = e.created_by
        WHERE e.trip_id = ${tripId} AND e.client_id = ${clientId}
    `;
    return (rows[0] as { created_by: number | null; username: string | null }) ?? null;
}

/** false = die Ausgabe gibt es (in dieser Reise) nicht mehr */
export async function updateExpense(tripId: number, id: number, e: ExpenseInput): Promise<boolean> {
    const [pids, vals] = shareArrays(e.shares);
    const [updated] = await sql.transaction([
        sql`
            UPDATE trip_expenses
            SET title = ${e.title}, amount_cents = ${e.amount_cents}, date = ${e.date},
                paid_by = ${e.paid_by}, split_mode = ${e.split_mode}
            WHERE id = ${id} AND trip_id = ${tripId}
            RETURNING id
        `,
        sql`
            DELETE FROM trip_expense_shares
            WHERE expense_id = ${id} AND EXISTS (SELECT 1 FROM trip_expenses WHERE id = ${id} AND trip_id = ${tripId})
        `,
        sql`
            INSERT INTO trip_expense_shares (expense_id, person_id, value)
            SELECT ${id}, u.p, u.v FROM unnest(${pids}::INTEGER[], ${vals}::INTEGER[]) AS u(p, v)
            WHERE EXISTS (SELECT 1 FROM trip_expenses WHERE id = ${id} AND trip_id = ${tripId})
        `,
    ]);
    return (updated as unknown[]).length > 0;
}

export async function deleteExpense(tripId: number, id: number): Promise<void> {
    await sql`DELETE FROM trip_expenses WHERE id = ${id} AND trip_id = ${tripId}`;
}

// -- Buchungen -----------------------------------------------------------

function normalizeBooking(b: Booking): Booking {
    const num = (v: unknown) => (v === null || v === undefined ? null : Number(v));
    return { ...b, lat: num(b.lat), lon: num(b.lon) };
}

/** Alle Buchungen einer Reise, nach Ort, Tag und Uhrzeit (ohne Uhrzeit zuletzt) */
export async function getBookings(tripId: number): Promise<Booking[]> {
    const rows = await sql`
        SELECT b.* FROM trip_bookings b JOIN trip_stops s ON s.id = b.stop_id
        WHERE b.trip_id = ${tripId}
        ORDER BY s.position, b.day_offset, NULLIF(b.start_time, '') ASC NULLS LAST, b.id
    ` as Booking[];
    return rows.map(normalizeBooking);
}

export async function getBooking(tripId: number, id: number): Promise<Booking | null> {
    const rows = await sql`SELECT * FROM trip_bookings WHERE id = ${id} AND trip_id = ${tripId}` as Booking[];
    return rows[0] ? normalizeBooking(rows[0]) : null;
}

export type NewBooking = Required<Omit<BookingInput, 'lat' | 'lon'>> & Pick<Booking, 'lat' | 'lon'>;

/** Legt eine Buchung an. null = der Ort gehört nicht (mehr) zur Reise. */
export async function createBooking(tripId: number, b: NewBooking, userId: number): Promise<Booking | null> {
    const [rows] = await sql.transaction([
        sql`
            INSERT INTO trip_bookings (trip_id, stop_id, day_offset, planned_date, title, kind, start_time, end_time,
                                       people, price_cents, booking_ref, url, notes, status, address, lat, lon, created_by)
            SELECT ${tripId}::INTEGER, ${b.stop_id}::INTEGER, ${b.day_offset}::INTEGER, ${b.planned_date}, ${b.title}, ${b.kind},
                   ${b.start_time}, ${b.end_time}, ${b.people}::INTEGER, ${b.price_cents}::INTEGER, ${b.booking_ref}, ${b.url},
                   ${b.notes}, ${b.status}, ${b.address}, ${b.lat}::DOUBLE PRECISION, ${b.lon}::DOUBLE PRECISION, ${userId}::INTEGER
            WHERE EXISTS (SELECT 1 FROM trip_stops WHERE id = ${b.stop_id} AND trip_id = ${tripId})
            RETURNING *
        `,
        sql`
            UPDATE trips
            SET version = version + 1, updated_by = ${userId}, updated_at = NOW()::TEXT
            WHERE id = ${tripId} AND EXISTS (SELECT 1 FROM trip_stops WHERE id = ${b.stop_id} AND trip_id = ${tripId})
        `,
    ]);
    const row = (rows as Booking[])[0];
    return row ? normalizeBooking(row) : null;
}

/**
 * Ändert nur die übergebenen Felder. null = die Buchung gibt es nicht (mehr) oder der neue Ort
 * gehört nicht zur Reise. Die Koordinaten werden gesetzt, sobald lat übergeben ist, auch auf null;
 * ändert sich nur die Adresse, gehören sie nicht mehr dazu.
 */
export async function updateBooking(tripId: number, id: number, d: BookingInput, userId: number): Promise<Booking | null> {
    const setCoords = 'lat' in d;
    const newAddress = d.address ?? null;
    const newStop = d.stop_id ?? null;
    const [rows] = await sql.transaction([
        sql`
            UPDATE trip_bookings
            SET stop_id      = COALESCE(${newStop}::INTEGER, stop_id),
                day_offset   = COALESCE(${d.day_offset ?? null}::INTEGER, day_offset),
                planned_date = COALESCE(${d.planned_date ?? null}, planned_date),
                title        = COALESCE(${d.title ?? null}, title),
                kind         = COALESCE(${d.kind ?? null}, kind),
                start_time   = COALESCE(${d.start_time ?? null}, start_time),
                end_time     = COALESCE(${d.end_time ?? null}, end_time),
                people       = COALESCE(${d.people ?? null}::INTEGER, people),
                price_cents  = COALESCE(${d.price_cents ?? null}::INTEGER, price_cents),
                booking_ref  = COALESCE(${d.booking_ref ?? null}, booking_ref),
                url          = COALESCE(${d.url ?? null}, url),
                notes        = COALESCE(${d.notes ?? null}, notes),
                status       = COALESCE(${d.status ?? null}, status),
                address      = COALESCE(${newAddress}, address),
                lat = CASE WHEN ${setCoords} THEN ${d.lat ?? null}::DOUBLE PRECISION
                           WHEN ${newAddress}::TEXT IS NOT NULL AND ${newAddress}::TEXT <> address THEN NULL
                           ELSE lat END,
                lon = CASE WHEN ${setCoords} THEN ${d.lon ?? null}::DOUBLE PRECISION
                           WHEN ${newAddress}::TEXT IS NOT NULL AND ${newAddress}::TEXT <> address THEN NULL
                           ELSE lon END,
                updated_at   = NOW()::TEXT
            WHERE id = ${id} AND trip_id = ${tripId}
              AND (${newStop}::INTEGER IS NULL OR EXISTS (SELECT 1 FROM trip_stops WHERE id = ${newStop}::INTEGER AND trip_id = ${tripId}))
            RETURNING *
        `,
        sql`
            UPDATE trips
            SET version = version + 1, updated_by = ${userId}, updated_at = NOW()::TEXT
            WHERE id = ${tripId}
              AND EXISTS (SELECT 1 FROM trip_bookings WHERE id = ${id} AND trip_id = ${tripId})
              AND (${newStop}::INTEGER IS NULL OR EXISTS (SELECT 1 FROM trip_stops WHERE id = ${newStop}::INTEGER AND trip_id = ${tripId}))
        `,
    ]);
    const row = (rows as Booking[])[0];
    return row ? normalizeBooking(row) : null;
}

/** false = die Buchung gab es (in dieser Reise) nicht */
export async function deleteBooking(tripId: number, id: number, userId: number): Promise<boolean> {
    const [, rows] = await sql.transaction([
        sql`
            UPDATE trips
            SET version = version + 1, updated_by = ${userId}, updated_at = NOW()::TEXT
            WHERE id = ${tripId} AND EXISTS (SELECT 1 FROM trip_bookings WHERE id = ${id} AND trip_id = ${tripId})
        `,
        sql`DELETE FROM trip_bookings WHERE id = ${id} AND trip_id = ${tripId} RETURNING id`,
    ]);
    return (rows as unknown[]).length > 0;
}

// -- Tickets (Dateien einer Buchung; die Datei selbst liegt im privaten Blob-Speicher) --------
// Seit 2026-12-29 auch Bestätigungen von Unterkünften: dann ist stop_id gesetzt statt booking_id.
// Ohne `npm run setup-db` fehlt die Spalte; dann gelten die alten Abfragen und Hotel-Dateien sind aus.

let lodgingFilesChecked: { ok: boolean; at: number } | null = null;

/** Hat die Datenbank schon trip_booking_files.stop_id? (gemerkt; „nein“ nur eine Minute) */
export async function lodgingFilesReady(): Promise<boolean> {
    if (lodgingFilesChecked && (lodgingFilesChecked.ok || Date.now() - lodgingFilesChecked.at < 60_000)) return lodgingFilesChecked.ok;
    const rows = await sql`
        SELECT 1 FROM information_schema.columns WHERE table_name = 'trip_booking_files' AND column_name = 'stop_id'
    `;
    lodgingFilesChecked = { ok: rows.length > 0, at: Date.now() };
    return lodgingFilesChecked.ok;
}

const withStop = (rows: unknown[]) => (rows as BookingFile[]).map((f) => ({ ...f, stop_id: f.stop_id ?? null, sight_id: f.sight_id ?? null }));

let sightExtrasChecked: { ok: boolean; at: number } | null = null;

/** Hat die Datenbank schon Notiz und Bilder zu Sehenswürdigkeiten (trip_sights.notes, trip_booking_files.sight_id)? */
export async function sightExtrasReady(): Promise<boolean> {
    if (sightExtrasChecked && (sightExtrasChecked.ok || Date.now() - sightExtrasChecked.at < 60_000)) return sightExtrasChecked.ok;
    const rows = await sql`
        SELECT 1 FROM information_schema.columns
        WHERE (table_name = 'trip_booking_files' AND column_name = 'sight_id') OR (table_name = 'trip_sights' AND column_name = 'notes')
    `;
    sightExtrasChecked = { ok: rows.length === 2, at: Date.now() };
    return sightExtrasChecked.ok;
}

/** Alle Tickets der Reise (Buchungen und Unterkünfte), älteste zuerst */
export async function getBookingFiles(tripId: number): Promise<BookingFile[]> {
    if (!(await lodgingFilesReady())) {
        return withStop(await sql`
            SELECT f.* FROM trip_booking_files f JOIN trip_bookings b ON b.id = f.booking_id
            WHERE b.trip_id = ${tripId}
            ORDER BY f.id
        `);
    }
    if (await sightExtrasReady()) {
        return withStop(await sql`
            SELECT f.* FROM trip_booking_files f
            LEFT JOIN trip_bookings b ON b.id = f.booking_id
            LEFT JOIN trip_stops s ON s.id = f.stop_id
            LEFT JOIN trip_sights g ON g.id = f.sight_id
            WHERE COALESCE(b.trip_id, s.trip_id, g.trip_id) = ${tripId}
            ORDER BY f.id
        `);
    }
    return withStop(await sql`
        SELECT f.* FROM trip_booking_files f
        LEFT JOIN trip_bookings b ON b.id = f.booking_id
        LEFT JOIN trip_stops s ON s.id = f.stop_id
        WHERE COALESCE(b.trip_id, s.trip_id) = ${tripId}
        ORDER BY f.id
    `);
}

/** Ein Ticket, nur wenn es zu einer Buchung oder Unterkunft dieser Reise gehört */
export async function getBookingFile(tripId: number, fileId: number): Promise<BookingFile | null> {
    const rows = (await sightExtrasReady())
        ? await sql`
            SELECT f.* FROM trip_booking_files f
            LEFT JOIN trip_bookings b ON b.id = f.booking_id
            LEFT JOIN trip_stops s ON s.id = f.stop_id
            LEFT JOIN trip_sights g ON g.id = f.sight_id
            WHERE f.id = ${fileId} AND COALESCE(b.trip_id, s.trip_id, g.trip_id) = ${tripId}
        `
        : (await lodgingFilesReady())
        ? await sql`
            SELECT f.* FROM trip_booking_files f
            LEFT JOIN trip_bookings b ON b.id = f.booking_id
            LEFT JOIN trip_stops s ON s.id = f.stop_id
            WHERE f.id = ${fileId} AND COALESCE(b.trip_id, s.trip_id) = ${tripId}
        `
        : await sql`
            SELECT f.* FROM trip_booking_files f JOIN trip_bookings b ON b.id = f.booking_id
            WHERE f.id = ${fileId} AND b.trip_id = ${tripId}
        `;
    return withStop(rows)[0] ?? null;
}

/**
 * Belegung für die Kontingente: Dateien der Buchung bzw. Unterkunft (bookingFiles), Bytes der Reise
 * und aller Reisen ihres Besitzers.
 */
export async function getTicketUsage(tripId: number, target: { bookingId: number } | { stopId: number } | { sightId: number }): Promise<{ bookingFiles: number; tripBytes: number; ownerBytes: number }> {
    let rows;
    if (await sightExtrasReady()) {
        const bookingId = 'bookingId' in target ? target.bookingId : null;
        const stopId = 'stopId' in target ? target.stopId : null;
        const sightId = 'sightId' in target ? target.sightId : null;
        rows = await sql`
            WITH files AS (
                SELECT f.booking_id, f.stop_id, f.sight_id, f.size_bytes, COALESCE(b.trip_id, s.trip_id, g.trip_id) AS trip_id
                FROM trip_booking_files f
                LEFT JOIN trip_bookings b ON b.id = f.booking_id
                LEFT JOIN trip_stops s ON s.id = f.stop_id
                LEFT JOIN trip_sights g ON g.id = f.sight_id
            )
            SELECT
                (SELECT COUNT(*) FROM files WHERE booking_id = ${bookingId}::INTEGER OR stop_id = ${stopId}::INTEGER OR sight_id = ${sightId}::INTEGER)::INTEGER AS "bookingFiles",
                (SELECT COALESCE(SUM(size_bytes), 0) FROM files WHERE trip_id = ${tripId})::BIGINT AS "tripBytes",
                (SELECT COALESCE(SUM(f.size_bytes), 0) FROM files f JOIN trips t ON t.id = f.trip_id
                 WHERE t.user_id = (SELECT user_id FROM trips WHERE id = ${tripId}))::BIGINT AS "ownerBytes"
        `;
    } else if (!(await lodgingFilesReady())) {
        const bookingId = 'bookingId' in target ? target.bookingId : -1;
        rows = await sql`
            SELECT
                (SELECT COUNT(*) FROM trip_booking_files WHERE booking_id = ${bookingId})::INTEGER AS "bookingFiles",
                (SELECT COALESCE(SUM(f.size_bytes), 0) FROM trip_booking_files f JOIN trip_bookings b ON b.id = f.booking_id
                 WHERE b.trip_id = ${tripId})::BIGINT AS "tripBytes",
                (SELECT COALESCE(SUM(f.size_bytes), 0) FROM trip_booking_files f JOIN trip_bookings b ON b.id = f.booking_id
                 JOIN trips t ON t.id = b.trip_id
                 WHERE t.user_id = (SELECT user_id FROM trips WHERE id = ${tripId}))::BIGINT AS "ownerBytes"
        `;
    } else {
        const bookingId = 'bookingId' in target ? target.bookingId : null;
        const stopId = 'stopId' in target ? target.stopId : null;
        rows = await sql`
            WITH files AS (
                SELECT f.booking_id, f.stop_id, f.size_bytes, COALESCE(b.trip_id, s.trip_id) AS trip_id
                FROM trip_booking_files f
                LEFT JOIN trip_bookings b ON b.id = f.booking_id
                LEFT JOIN trip_stops s ON s.id = f.stop_id
            )
            SELECT
                (SELECT COUNT(*) FROM files WHERE booking_id = ${bookingId}::INTEGER OR stop_id = ${stopId}::INTEGER)::INTEGER AS "bookingFiles",
                (SELECT COALESCE(SUM(size_bytes), 0) FROM files WHERE trip_id = ${tripId})::BIGINT AS "tripBytes",
                (SELECT COALESCE(SUM(f.size_bytes), 0) FROM files f JOIN trips t ON t.id = f.trip_id
                 WHERE t.user_id = (SELECT user_id FROM trips WHERE id = ${tripId}))::BIGINT AS "ownerBytes"
        `;
    }
    const r = rows[0] as Record<string, unknown>;
    return { bookingFiles: Number(r.bookingFiles), tripBytes: Number(r.tripBytes), ownerBytes: Number(r.ownerBytes) };
}

/** Wird ein Blob schon von einem Ticket verwendet? */
export async function isBlobPathUsed(blobPath: string): Promise<boolean> {
    const rows = await sql`SELECT 1 FROM trip_booking_files WHERE blob_path = ${blobPath}`;
    return rows.length > 0;
}

/** Ticket eintragen. null = die Buchung gehört nicht (mehr) zur Reise oder der Blob ist schon eingetragen. */
export async function addBookingFile(
    tripId: number, bookingId: number, f: Pick<BookingFile, 'blob_path' | 'filename' | 'mime' | 'size_bytes'>, userId: number,
): Promise<BookingFile | null> {
    const [, rows] = await sql.transaction([
        sql`
            UPDATE trips SET version = version + 1, updated_by = ${userId}, updated_at = NOW()::TEXT
            WHERE id = ${tripId}
              AND EXISTS (SELECT 1 FROM trip_bookings WHERE id = ${bookingId} AND trip_id = ${tripId})
              AND NOT EXISTS (SELECT 1 FROM trip_booking_files WHERE blob_path = ${f.blob_path})
        `,
        sql`
            INSERT INTO trip_booking_files (booking_id, blob_path, filename, mime, size_bytes)
            SELECT ${bookingId}::INTEGER, ${f.blob_path}, ${f.filename}, ${f.mime}, ${f.size_bytes}::INTEGER
            WHERE EXISTS (SELECT 1 FROM trip_bookings WHERE id = ${bookingId} AND trip_id = ${tripId})
              AND NOT EXISTS (SELECT 1 FROM trip_booking_files WHERE blob_path = ${f.blob_path})
            RETURNING *
        `,
    ]);
    return (rows as BookingFile[])[0] ?? null;
}

/**
 * Bestätigung einer Unterkunft eintragen (braucht setup-db). null = der Ort ist kein Etappenziel
 * dieser Reise (mehr) oder der Blob ist schon eingetragen.
 */
export async function addLodgingFile(
    tripId: number, stopId: number, f: Pick<BookingFile, 'blob_path' | 'filename' | 'mime' | 'size_bytes'>, userId: number,
): Promise<BookingFile | null> {
    const [, rows] = await sql.transaction([
        sql`
            UPDATE trips SET version = version + 1, updated_by = ${userId}, updated_at = NOW()::TEXT
            WHERE id = ${tripId}
              AND EXISTS (SELECT 1 FROM trip_stops WHERE id = ${stopId} AND trip_id = ${tripId} AND kind = 'stage')
              AND NOT EXISTS (SELECT 1 FROM trip_booking_files WHERE blob_path = ${f.blob_path})
        `,
        sql`
            INSERT INTO trip_booking_files (stop_id, blob_path, filename, mime, size_bytes)
            SELECT ${stopId}::INTEGER, ${f.blob_path}, ${f.filename}, ${f.mime}, ${f.size_bytes}::INTEGER
            WHERE EXISTS (SELECT 1 FROM trip_stops WHERE id = ${stopId} AND trip_id = ${tripId} AND kind = 'stage')
              AND NOT EXISTS (SELECT 1 FROM trip_booking_files WHERE blob_path = ${f.blob_path})
            RETURNING *
        `,
    ]);
    return (rows as BookingFile[])[0] ?? null;
}

/** Bild zu einer Sehenswürdigkeit eintragen (braucht setup-db). null = gibt es in dieser Reise nicht (mehr) oder Blob schon eingetragen. */
export async function addSightFile(
    tripId: number, sightId: number, f: Pick<BookingFile, 'blob_path' | 'filename' | 'mime' | 'size_bytes'>, userId: number,
): Promise<BookingFile | null> {
    const [, rows] = await sql.transaction([
        sql`
            UPDATE trips SET version = version + 1, updated_by = ${userId}, updated_at = NOW()::TEXT
            WHERE id = ${tripId}
              AND EXISTS (SELECT 1 FROM trip_sights WHERE id = ${sightId} AND trip_id = ${tripId})
              AND NOT EXISTS (SELECT 1 FROM trip_booking_files WHERE blob_path = ${f.blob_path})
        `,
        sql`
            INSERT INTO trip_booking_files (sight_id, blob_path, filename, mime, size_bytes)
            SELECT ${sightId}::INTEGER, ${f.blob_path}, ${f.filename}, ${f.mime}, ${f.size_bytes}::INTEGER
            WHERE EXISTS (SELECT 1 FROM trip_sights WHERE id = ${sightId} AND trip_id = ${tripId})
              AND NOT EXISTS (SELECT 1 FROM trip_booking_files WHERE blob_path = ${f.blob_path})
            RETURNING *
        `,
    ]);
    return withStop(rows as unknown[])[0] ?? null;
}

/** Ticket löschen; liefert den Pfad des Blobs (zum Löschen im Speicher) oder null, wenn es das Ticket nicht gab */
export async function deleteBookingFile(tripId: number, fileId: number, userId: number): Promise<string | null> {
    // gehört die Datei zu dieser Reise? (über die Buchung oder, mit setup-db, über den Ort)
    if (!(await getBookingFile(tripId, fileId))) return null;
    const [, rows] = await sql.transaction([
        sql`
            UPDATE trips SET version = version + 1, updated_by = ${userId}, updated_at = NOW()::TEXT
            WHERE id = ${tripId} AND EXISTS (SELECT 1 FROM trip_booking_files WHERE id = ${fileId})
        `,
        sql`DELETE FROM trip_booking_files WHERE id = ${fileId} RETURNING blob_path`,
    ]);
    return ((rows as { blob_path: string }[])[0])?.blob_path ?? null;
}

/** Alle eingetragenen Blob-Pfade (für den Aufräumlauf) */
export async function getAllBlobPaths(): Promise<Set<string>> {
    const rows = await sql`SELECT blob_path FROM trip_booking_files` as { blob_path: string }[];
    return new Set(rows.map((r) => r.blob_path));
}

// -- Notizen (allgemein zur Reise, nicht an einen Ort gebunden) ----------------------------
// Ohne `npm run setup-db` fehlt die Tabelle; dann ist die Seite „Notizen“ aus und es gibt keine.

let notesChecked: { ok: boolean; at: number } | null = null;

/** Gibt es schon trip_notes? (gemerkt; „nein“ nur eine Minute) */
export async function notesReady(): Promise<boolean> {
    if (notesChecked && (notesChecked.ok || Date.now() - notesChecked.at < 60_000)) return notesChecked.ok;
    const rows = await sql`SELECT 1 FROM information_schema.tables WHERE table_name = 'trip_notes'`;
    notesChecked = { ok: rows.length > 0, at: Date.now() };
    return notesChecked.ok;
}

const NOTE_SELECT = `
    SELECT n.id, n.trip_id, n.title, n.kind, n.body, n.items, n.pinned, n.created_by, n.updated_by, n.updated_at,
           u.username AS updated_by_name
    FROM trip_notes n LEFT JOIN users u ON u.id = n.updated_by`;

function normalizeNote(n: TripNote): TripNote {
    const items = typeof n.items === 'string' ? JSON.parse(n.items) : n.items;
    return { ...n, items: Array.isArray(items) ? items : [], pinned: Boolean(n.pinned) };
}

/** Alle Notizen der Reise: angepinnte zuerst, sonst in der Reihenfolge des Anlegens */
export async function getNotes(tripId: number): Promise<TripNote[]> {
    if (!(await notesReady())) return [];
    const rows = await sql(`${NOTE_SELECT} WHERE n.trip_id = $1 ORDER BY n.pinned DESC, n.id`, [tripId]) as TripNote[];
    return rows.map(normalizeNote);
}

async function getNote(tripId: number, id: number): Promise<TripNote | null> {
    const rows = await sql(`${NOTE_SELECT} WHERE n.id = $1 AND n.trip_id = $2`, [id, tripId]) as TripNote[];
    return rows[0] ? normalizeNote(rows[0]) : null;
}

export async function countNotes(tripId: number): Promise<number> {
    const rows = await sql`SELECT COUNT(*)::INTEGER AS n FROM trip_notes WHERE trip_id = ${tripId}`;
    return (rows[0] as { n: number }).n;
}

/** Jede Änderung an Notizen zählt als Änderung der Reise: so sehen Mitplaner sie beim Abgleich */
const bumpTrip = (tripId: number, userId: number) => sql`
    UPDATE trips SET version = version + 1, updated_by = ${userId}, updated_at = NOW()::TEXT WHERE id = ${tripId}
`;

export async function createNote(tripId: number, n: Required<NoteInput>, userId: number): Promise<TripNote> {
    const [rows] = await sql.transaction([
        sql`
            INSERT INTO trip_notes (trip_id, title, kind, body, items, pinned, created_by, updated_by)
            VALUES (${tripId}, ${n.title}, ${n.kind}, ${n.body}, ${JSON.stringify(n.items)}::JSONB, ${n.pinned}, ${userId}, ${userId})
            RETURNING id
        `,
        bumpTrip(tripId, userId),
    ]);
    return (await getNote(tripId, (rows as { id: number }[])[0].id))!;
}

/** Ändert nur die übergebenen Felder. null = die Notiz gibt es (in dieser Reise) nicht (mehr). */
export async function updateNote(tripId: number, id: number, d: NoteInput, userId: number): Promise<TripNote | null> {
    const [rows] = await sql.transaction([
        sql`
            UPDATE trip_notes
            SET title  = COALESCE(${d.title ?? null}, title),
                kind   = COALESCE(${d.kind ?? null}, kind),
                body   = COALESCE(${d.body ?? null}, body),
                items  = COALESCE(${d.items ? JSON.stringify(d.items) : null}::JSONB, items),
                pinned = COALESCE(${d.pinned ?? null}::BOOLEAN, pinned),
                updated_by = ${userId}, updated_at = NOW()::TEXT
            WHERE id = ${id} AND trip_id = ${tripId}
            RETURNING id
        `,
        sql`
            UPDATE trips SET version = version + 1, updated_by = ${userId}, updated_at = NOW()::TEXT
            WHERE id = ${tripId} AND EXISTS (SELECT 1 FROM trip_notes WHERE id = ${id} AND trip_id = ${tripId})
        `,
    ]);
    return (rows as unknown[]).length ? getNote(tripId, id) : null;
}

/**
 * Einen Punkt abhaken (oder wieder freigeben), ohne die übrigen anzufassen: hakt jemand anders
 * gleichzeitig etwas anderes ab, bleibt beides. null = Notiz oder Punkt gibt es nicht mehr.
 */
export async function setNoteItemDone(tripId: number, id: number, itemId: string, done: boolean, userId: number): Promise<TripNote | null> {
    const has = JSON.stringify([{ id: itemId }]);
    const [rows] = await sql.transaction([
        sql`
            UPDATE trip_notes
            SET items = (
                    SELECT jsonb_agg(CASE WHEN e->>'id' = ${itemId} THEN jsonb_set(e, '{done}', to_jsonb(${done}::BOOLEAN)) ELSE e END ORDER BY ord)
                    FROM jsonb_array_elements(items) WITH ORDINALITY AS t(e, ord)
                ),
                updated_by = ${userId}, updated_at = NOW()::TEXT
            WHERE id = ${id} AND trip_id = ${tripId} AND items @> ${has}::JSONB
            RETURNING id
        `,
        sql`
            UPDATE trips SET version = version + 1, updated_by = ${userId}, updated_at = NOW()::TEXT
            WHERE id = ${tripId} AND EXISTS (SELECT 1 FROM trip_notes WHERE id = ${id} AND trip_id = ${tripId} AND items @> ${has}::JSONB)
        `,
    ]);
    return (rows as unknown[]).length ? getNote(tripId, id) : null;
}

/** false = die Notiz gab es (in dieser Reise) nicht */
export async function deleteNote(tripId: number, id: number, userId: number): Promise<boolean> {
    const [, rows] = await sql.transaction([
        sql`
            UPDATE trips SET version = version + 1, updated_by = ${userId}, updated_at = NOW()::TEXT
            WHERE id = ${tripId} AND EXISTS (SELECT 1 FROM trip_notes WHERE id = ${id} AND trip_id = ${tripId})
        `,
        sql`DELETE FROM trip_notes WHERE id = ${id} AND trip_id = ${tripId} RETURNING id`,
    ]);
    return (rows as unknown[]).length > 0;
}

// -- Sehenswürdigkeiten je Ort ------------------------------------------

let sightsChecked: { ok: boolean; at: number } | null = null;

/** Gibt es schon trip_sights (setup-db)? (gemerkt; „nein“ nur eine Minute) */
export async function sightsReady(): Promise<boolean> {
    if (sightsChecked && (sightsChecked.ok || Date.now() - sightsChecked.at < 60_000)) return sightsChecked.ok;
    const rows = await sql`SELECT 1 FROM information_schema.tables WHERE table_name = 'trip_sights'`;
    sightsChecked = { ok: rows.length > 0, at: Date.now() };
    return sightsChecked.ok;
}

const SIGHT_COLS = 'id, trip_id, stop_id, title, address, lat, lon, done, created_by, updated_at';
const normalizeSight = (s: Sight): Sight => ({ ...s, lat: Number(s.lat), lon: Number(s.lon), done: Boolean(s.done), notes: s.notes ?? '' });

/** Eine Sehenswürdigkeit dieser Reise (mit Notiz, sobald die Spalte da ist) */
export async function getSight(tripId: number, id: number): Promise<Sight | null> {
    const cols = (await sightExtrasReady()) ? `${SIGHT_COLS}, notes` : SIGHT_COLS;
    const rows = await sql(`SELECT ${cols} FROM trip_sights WHERE id = $1 AND trip_id = $2`, [id, tripId]) as Sight[];
    return rows[0] ? normalizeSight(rows[0]) : null;
}

/** Alle Sehenswürdigkeiten der Reise; leer, solange die Tabelle fehlt */
export async function getSights(tripId: number): Promise<Sight[]> {
    if (!(await sightsReady())) return [];
    const cols = (await sightExtrasReady()) ? `${SIGHT_COLS}, notes` : SIGHT_COLS;
    const rows = await sql(`SELECT ${cols} FROM trip_sights WHERE trip_id = $1 ORDER BY id`, [tripId]) as Sight[];
    return rows.map(normalizeSight);
}

export async function countSights(tripId: number, stopId: number): Promise<number> {
    const rows = await sql`SELECT COUNT(*)::INTEGER AS n FROM trip_sights WHERE trip_id = ${tripId} AND stop_id = ${stopId}`;
    return (rows[0] as { n: number }).n;
}

/** Neue Sehenswürdigkeit; null, wenn der Ort nicht (mehr) zur Reise gehört */
export async function createSight(tripId: number, d: Required<Omit<SightInput, 'notes'>> & { notes?: string }, userId: number): Promise<Sight | null> {
    const [rows] = await sql.transaction([
        sql`
            INSERT INTO trip_sights (trip_id, stop_id, title, address, lat, lon, done, created_by)
            SELECT ${tripId}, ${d.stop_id}, ${d.title}, ${d.address}, ${d.lat}, ${d.lon}, ${d.done}, ${userId}
            WHERE EXISTS (SELECT 1 FROM trip_stops WHERE id = ${d.stop_id} AND trip_id = ${tripId})
            RETURNING id, trip_id, stop_id, title, address, lat, lon, done, created_by, updated_at
        `,
        sql`
            UPDATE trips SET version = version + 1, updated_by = ${userId}, updated_at = NOW()::TEXT
            WHERE id = ${tripId} AND EXISTS (SELECT 1 FROM trip_stops WHERE id = ${d.stop_id} AND trip_id = ${tripId})
        `,
    ]);
    const row = (rows as Sight[])[0];
    if (!row) return null;
    if (d.notes && (await sightExtrasReady())) await sql`UPDATE trip_sights SET notes = ${d.notes} WHERE id = ${row.id}`;
    return getSight(tripId, row.id);
}

/** Ändert nur die übergebenen Felder. null = die Sehenswürdigkeit gibt es (in dieser Reise) nicht (mehr). */
export async function updateSight(tripId: number, id: number, d: SightInput, userId: number): Promise<Sight | null> {
    const [, rows] = await sql.transaction([
        sql`
            UPDATE trips SET version = version + 1, updated_by = ${userId}, updated_at = NOW()::TEXT
            WHERE id = ${tripId} AND EXISTS (SELECT 1 FROM trip_sights WHERE id = ${id} AND trip_id = ${tripId})
        `,
        sql`
            UPDATE trip_sights
            SET title   = COALESCE(${d.title ?? null}, title),
                address = COALESCE(${d.address ?? null}, address),
                lat     = COALESCE(${d.lat ?? null}::DOUBLE PRECISION, lat),
                lon     = COALESCE(${d.lon ?? null}::DOUBLE PRECISION, lon),
                done    = COALESCE(${d.done ?? null}::BOOLEAN, done),
                updated_at = NOW()::TEXT
            WHERE id = ${id} AND trip_id = ${tripId}
            RETURNING id
        `,
        ...(d.notes !== undefined && (await sightExtrasReady())
            ? [sql`UPDATE trip_sights SET notes = ${d.notes} WHERE id = ${id} AND trip_id = ${tripId}`]
            : []),
    ]);
    return (rows as unknown[]).length ? getSight(tripId, id) : null;
}

export async function deleteSight(tripId: number, id: number, userId: number): Promise<boolean> {
    const [, rows] = await sql.transaction([
        sql`
            UPDATE trips SET version = version + 1, updated_by = ${userId}, updated_at = NOW()::TEXT
            WHERE id = ${tripId} AND EXISTS (SELECT 1 FROM trip_sights WHERE id = ${id} AND trip_id = ${tripId})
        `,
        sql`DELETE FROM trip_sights WHERE id = ${id} AND trip_id = ${tripId} RETURNING id`,
    ]);
    return (rows as unknown[]).length > 0;
}

// -- Zwischenstände der Planung -----------------------------------------

let snapshotsChecked: { ok: boolean; at: number } | null = null;

/** Gibt es schon trip_snapshots? (gemerkt; „nein“ nur eine Minute) */
export async function snapshotsReady(): Promise<boolean> {
    if (snapshotsChecked && (snapshotsChecked.ok || Date.now() - snapshotsChecked.at < 60_000)) return snapshotsChecked.ok;
    const rows = await sql`SELECT 1 FROM information_schema.tables WHERE table_name = 'trip_snapshots'`;
    snapshotsChecked = { ok: rows.length > 0, at: Date.now() };
    return snapshotsChecked.ok;
}

/** Alle Zwischenstände der Reise, neueste zuerst; unbrauchbare werden ausgelassen */
export async function getSnapshots(tripId: number): Promise<Snapshot[]> {
    const rows = await sql`
        SELECT s.id, s.name, s.auto, s.created_at, s.data, u.username AS created_by_name
        FROM trip_snapshots s LEFT JOIN users u ON u.id = s.created_by
        WHERE s.trip_id = ${tripId}
        ORDER BY s.created_at DESC, s.id DESC
    `;
    return rows.flatMap((r) => {
        const data = parseSnapshot(typeof r.data === 'string' ? JSON.parse(r.data) : r.data);
        return data ? [{ id: r.id, name: r.name, auto: Boolean(r.auto), created_at: r.created_at, created_by_name: r.created_by_name ?? null, data }] : [];
    });
}

export async function countSnapshots(tripId: number): Promise<number> {
    const [r] = await sql`SELECT COUNT(*)::INTEGER AS n FROM trip_snapshots WHERE trip_id = ${tripId} AND NOT auto`;
    return r.n as number;
}

export async function createSnapshot(tripId: number, name: string, data: SnapshotData, userId: number, auto = false): Promise<void> {
    await sql`
        INSERT INTO trip_snapshots (trip_id, name, data, auto, created_by)
        VALUES (${tripId}, ${name}, ${JSON.stringify(data)}::JSONB, ${auto}, ${userId})
    `;
}

/** false = den Zwischenstand gab es (in dieser Reise) nicht */
export async function deleteSnapshot(tripId: number, id: number): Promise<boolean> {
    const rows = await sql`DELETE FROM trip_snapshots WHERE id = ${id} AND trip_id = ${tripId} RETURNING id`;
    return rows.length > 0;
}

/** Automatische Zwischenstände über die neuesten keep hinaus löschen */
export async function pruneAutoSnapshots(tripId: number, keep: number): Promise<void> {
    const rows = await sql`SELECT id, auto, created_at FROM trip_snapshots WHERE trip_id = ${tripId} AND auto`;
    const ids = autoToPrune(rows as { id: number; auto: boolean; created_at: string }[], keep);
    if (ids.length) await sql`DELETE FROM trip_snapshots WHERE trip_id = ${tripId} AND id = ANY(${ids}::INTEGER[])`;
}

/**
 * Planung auf einen Zwischenstand zurücksetzen, in einer Transaktion: erst den jetzigen Stand als
 * automatischen Zwischenstand sichern (before), dann Einstellungen der Reise und alle Orte mit allen Feldern
 * zurücksetzen. Orte, die es noch gibt, behalten ihre id, gelöschte kommen zurück (mit alter id, wenn
 * allowedRestoreIds es erlaubt), Orte, die es im Zwischenstand nicht gab, werden gelöscht.
 * baseVersion: stops_version, auf der die Warnung beruhte; sonst VersionConflictError.
 */
export async function restoreSnapshot(
    tripId: number, baseVersion: number, data: SnapshotData, before: { name: string; data: SnapshotData }, userId: number,
): Promise<void> {
    const current = new Set((await sql`SELECT id FROM trip_stops WHERE trip_id = ${tripId}`).map((r) => r.id as number));
    const list = restoreList(data, current);
    const keep = list.flatMap((s) => (s.id === null ? [] : [s.id]));
    const wanted = list.flatMap((s) => (s.restore_id ? [s.restore_id] : []));
    let allowed = new Set<number>();
    if (wanted.length) {
        const [taken, cids] = await Promise.all([
            sql`SELECT id FROM trip_stops WHERE id = ANY(${wanted}::INTEGER[])`,
            sql`SELECT client_id FROM trip_expenses WHERE trip_id = ${tripId} AND client_id = ANY(${wanted.map(lodgingCid)}::TEXT[])`,
        ]);
        allowed = allowedRestoreIds(wanted, new Set(taken.map((r) => r.id as number)), new Set(cids.map((r) => r.client_id as string)));
    }
    const t = data.trip;
    try {
        await sql.transaction([
            sql`
                UPDATE trips
                SET stops_version  = CASE WHEN stops_version = ${baseVersion} THEN stops_version + 1
                                          ELSE ('version_conflict:' || stops_version)::INTEGER END,
                    version        = version + 1,
                    name           = ${t.name},
                    description    = ${t.description},
                    start_date     = ${t.start_date},
                    avoid_highways = ${t.avoid_highways ? 1 : 0},
                    avoid_tolls    = ${t.avoid_tolls ? 1 : 0},
                    updated_by     = ${userId},
                    updated_at     = NOW()::TEXT
                WHERE id = ${tripId}
            `,
            sql`
                INSERT INTO trip_snapshots (trip_id, name, data, auto, created_by)
                VALUES (${tripId}, ${before.name}, ${JSON.stringify(before.data)}::JSONB, TRUE, ${userId})
            `,
            sql`DELETE FROM trip_stops WHERE trip_id = ${tripId} AND NOT (id = ANY(${keep}::INTEGER[]))`,
            ...list.map((s, i) => s.id !== null
                ? sql`
                    UPDATE trip_stops
                    SET position = ${i + 1}, kind = ${s.kind}, name = ${s.name}, lat = ${s.lat}, lon = ${s.lon}, notes = ${s.notes},
                        rest_days = ${s.rest_days}, rest_notes = ${s.rest_notes}, visit_minutes = ${s.visit_minutes},
                        lodging_name = ${s.lodging_name}, lodging_address = ${s.lodging_address}, lodging_url = ${s.lodging_url},
                        lodging_checkin = ${s.lodging_checkin}, lodging_checkout = ${s.lodging_checkout}, lodging_price = ${s.lodging_price},
                        lodging_booking_ref = ${s.lodging_booking_ref}, lodging_phone = ${s.lodging_phone},
                        lodging_lat = ${s.lodging_lat}, lodging_lon = ${s.lodging_lon},
                        parking_kind = ${s.parking_kind}, parking_price = ${s.parking_price}, parking_address = ${s.parking_address},
                        parking_lat = ${s.parking_lat}, parking_lon = ${s.parking_lon}, parking_notes = ${s.parking_notes},
                        lodging_ztl = ${s.lodging_ztl}, lodging_ztl_reported = ${s.lodging_ztl_reported}
                    WHERE id = ${s.id} AND trip_id = ${tripId}
                `
                : sql`
                    INSERT INTO trip_stops (id, trip_id, position, kind, name, lat, lon, notes, rest_days, rest_notes, visit_minutes,
                                            lodging_name, lodging_address, lodging_url, lodging_checkin, lodging_checkout,
                                            lodging_price, lodging_booking_ref, lodging_phone, lodging_lat, lodging_lon,
                                            parking_kind, parking_price, parking_address, parking_lat, parking_lon, parking_notes,
                                            lodging_ztl, lodging_ztl_reported)
                    VALUES (COALESCE(${s.restore_id && allowed.has(s.restore_id) ? s.restore_id : null}::INTEGER, nextval(pg_get_serial_sequence('trip_stops', 'id'))),
                            ${tripId}, ${i + 1}, ${s.kind}, ${s.name}, ${s.lat}, ${s.lon}, ${s.notes},
                            ${s.rest_days}, ${s.rest_notes}, ${s.visit_minutes}, ${s.lodging_name}, ${s.lodging_address},
                            ${s.lodging_url}, ${s.lodging_checkin}, ${s.lodging_checkout}, ${s.lodging_price},
                            ${s.lodging_booking_ref}, ${s.lodging_phone}, ${s.lodging_lat}, ${s.lodging_lon},
                            ${s.parking_kind}, ${s.parking_price}, ${s.parking_address}, ${s.parking_lat}, ${s.parking_lon}, ${s.parking_notes},
                            ${s.lodging_ztl}, ${s.lodging_ztl_reported})
                `),
        ]);
    } catch (e) {
        if (String((e as Error)?.message).includes('version_conflict')) throw new VersionConflictError();
        throw e;
    }
}
