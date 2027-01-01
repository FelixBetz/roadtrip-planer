/**
 * Run once to create all tables in your Neon Postgres database.
 * Usage: npm run setup-db
 * Requires DATABASE_URL in .env
 */
import { neon } from '@neondatabase/serverless';
import { readFileSync } from 'fs';
import { resolve } from 'path';

// Load .env manually (tsx doesn't load it automatically)
try {
    const env = readFileSync(resolve(process.cwd(), '.env'), 'utf-8');
    for (const line of env.split('\n')) {
        const match = line.match(/^([^#=\s][^=]*)=(.+)$/);
        if (match) process.env[match[1].trim()] = match[2].trim();
    }
} catch {
    // .env not found – rely on environment variables already set
}

const url = process.env.DATABASE_URL;
if (!url) {
    console.error('DATABASE_URL is not set. Add it to .env or set it as an environment variable.');
    process.exit(1);
}

const sql = neon(url);

// Welche Tabellen und Spalten es vorher gab, damit am Ende dasteht, was neu dazukam (nur Namen, keine Daten)
async function columns(): Promise<Set<string>> {
    const rows = await sql`
        SELECT table_name, column_name FROM information_schema.columns WHERE table_schema = 'public'
    `;
    return new Set(rows.map((r) => `${r.table_name}.${r.column_name}`));
}
const before = await columns();

// users + auth_sessions sind identisch zum Routenplaner, d.h. beide Apps
// können sich bei Bedarf dieselbe Datenbank (und dieselben Logins) teilen.
await sql`
    CREATE TABLE IF NOT EXISTS users (
        id            SERIAL PRIMARY KEY,
        username      TEXT   NOT NULL UNIQUE,
        password_hash TEXT   NOT NULL,
        created_at    TEXT   NOT NULL DEFAULT (NOW()::TEXT)
    )
`;

await sql`
    CREATE TABLE IF NOT EXISTS auth_sessions (
        token      TEXT    PRIMARY KEY,
        user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        expires_at TEXT    NOT NULL
    )
`;

await sql`
    CREATE TABLE IF NOT EXISTS trips (
        id             SERIAL  PRIMARY KEY,
        user_id        INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        name           TEXT    NOT NULL,
        description    TEXT    NOT NULL DEFAULT '',
        start_date     TEXT    NOT NULL DEFAULT '',
        avoid_highways INTEGER NOT NULL DEFAULT 0,
        avoid_tolls    INTEGER NOT NULL DEFAULT 0,
        route_data     TEXT    DEFAULT NULL,
        created_at     TEXT    NOT NULL DEFAULT (NOW()::TEXT)
    )
`;

await sql`
    CREATE TABLE IF NOT EXISTS trip_stops (
        id            SERIAL  PRIMARY KEY,
        trip_id       INTEGER NOT NULL REFERENCES trips(id) ON DELETE CASCADE,
        position      INTEGER NOT NULL,
        kind          TEXT    NOT NULL DEFAULT 'stage',
        name          TEXT    NOT NULL DEFAULT '',
        lat           DOUBLE PRECISION NOT NULL,
        lon           DOUBLE PRECISION NOT NULL,
        notes         TEXT    NOT NULL DEFAULT '',
        rest_days     INTEGER NOT NULL DEFAULT 0,
        rest_notes    TEXT    NOT NULL DEFAULT '',
        visit_minutes INTEGER NOT NULL DEFAULT 0
    )
`;

// Gemeinsames Bearbeiten: Versionsnummern + wer zuletzt geändert hat.
// ADD COLUMN IF NOT EXISTS, damit das Skript auch auf einer bestehenden Datenbank läuft.
await sql`ALTER TABLE trips ADD COLUMN IF NOT EXISTS version       INTEGER NOT NULL DEFAULT 1`;
await sql`ALTER TABLE trips ADD COLUMN IF NOT EXISTS stops_version INTEGER NOT NULL DEFAULT 1`;
await sql`ALTER TABLE trips ADD COLUMN IF NOT EXISTS updated_by    INTEGER REFERENCES users(id) ON DELETE SET NULL`;
await sql`ALTER TABLE trips ADD COLUMN IF NOT EXISTS updated_at    TEXT NOT NULL DEFAULT (NOW()::TEXT)`;

// Unterkunft am Etappenziel
await sql`ALTER TABLE trip_stops ADD COLUMN IF NOT EXISTS lodging_name    TEXT NOT NULL DEFAULT ''`;
await sql`ALTER TABLE trip_stops ADD COLUMN IF NOT EXISTS lodging_address TEXT NOT NULL DEFAULT ''`;
await sql`ALTER TABLE trip_stops ADD COLUMN IF NOT EXISTS lodging_url         TEXT NOT NULL DEFAULT ''`;
await sql`ALTER TABLE trip_stops ADD COLUMN IF NOT EXISTS lodging_checkin     TEXT NOT NULL DEFAULT ''`;
await sql`ALTER TABLE trip_stops ADD COLUMN IF NOT EXISTS lodging_checkout    TEXT NOT NULL DEFAULT ''`;
await sql`ALTER TABLE trip_stops ADD COLUMN IF NOT EXISTS lodging_price       DOUBLE PRECISION NOT NULL DEFAULT 0`;
await sql`ALTER TABLE trip_stops ADD COLUMN IF NOT EXISTS lodging_booking_ref TEXT NOT NULL DEFAULT ''`;
await sql`ALTER TABLE trip_stops ADD COLUMN IF NOT EXISTS lodging_phone       TEXT NOT NULL DEFAULT ''`;
// Koordinaten der Unterkunft aus der Adresssuche (leer = Route endet in der Ortsmitte)
await sql`ALTER TABLE trip_stops ADD COLUMN IF NOT EXISTS lodging_lat         DOUBLE PRECISION`;
await sql`ALTER TABLE trip_stops ADD COLUMN IF NOT EXISTS lodging_lon         DOUBLE PRECISION`;
// Parken an der Unterkunft; mit Koordinaten endet die Route am Parkplatz (z.B. vor einer ZTL)
await sql`ALTER TABLE trip_stops ADD COLUMN IF NOT EXISTS parking_kind    TEXT NOT NULL DEFAULT ''`;
await sql`ALTER TABLE trip_stops ADD COLUMN IF NOT EXISTS parking_price   DOUBLE PRECISION NOT NULL DEFAULT 0`;
await sql`ALTER TABLE trip_stops ADD COLUMN IF NOT EXISTS parking_address TEXT NOT NULL DEFAULT ''`;
await sql`ALTER TABLE trip_stops ADD COLUMN IF NOT EXISTS parking_lat     DOUBLE PRECISION`;
await sql`ALTER TABLE trip_stops ADD COLUMN IF NOT EXISTS parking_lon     DOUBLE PRECISION`;
await sql`ALTER TABLE trip_stops ADD COLUMN IF NOT EXISTS parking_notes   TEXT NOT NULL DEFAULT ''`;
// Unterkunft in einer ZTL (Zufahrtsverbot in italienischen Altstädten) und Kennzeichen ans Hotel gemeldet
await sql`ALTER TABLE trip_stops ADD COLUMN IF NOT EXISTS lodging_ztl          BOOLEAN NOT NULL DEFAULT FALSE`;
await sql`ALTER TABLE trip_stops ADD COLUMN IF NOT EXISTS lodging_ztl_reported BOOLEAN NOT NULL DEFAULT FALSE`;
// Abfahrt und ungefähre Pausen für den Fahrtag, der an diesem Ort beginnt (daraus die Ankunft am Etappenziel)
await sql`ALTER TABLE trip_stops ADD COLUMN IF NOT EXISTS depart_time   TEXT    NOT NULL DEFAULT ''`;
await sql`ALTER TABLE trip_stops ADD COLUMN IF NOT EXISTS break_minutes INTEGER NOT NULL DEFAULT 0`;

// Mit wem eine Reise geteilt ist (der Besitzer steht in trips.user_id)
await sql`
    CREATE TABLE IF NOT EXISTS trip_members (
        trip_id  INTEGER NOT NULL REFERENCES trips(id) ON DELETE CASCADE,
        user_id  INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        added_at TEXT    NOT NULL DEFAULT (NOW()::TEXT),
        PRIMARY KEY (trip_id, user_id)
    )
`;


// Kostenrechner: Ausgaben und ihre Aufteilung. Personen sind die Nutzer der Reise (Besitzer +
// Mitglieder); paid_by und person_id verweisen auf users(id). Alles hängt per CASCADE an der Reise.
await sql`
    CREATE TABLE IF NOT EXISTS trip_expenses (
        id           SERIAL  PRIMARY KEY,
        trip_id      INTEGER NOT NULL REFERENCES trips(id) ON DELETE CASCADE,
        kind         TEXT    NOT NULL DEFAULT 'expense',
        title        TEXT    NOT NULL DEFAULT '',
        amount_cents INTEGER NOT NULL,
        date         TEXT    NOT NULL DEFAULT '',
        paid_by      INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        split_mode   TEXT    NOT NULL DEFAULT 'equal',
        created_by   INTEGER REFERENCES users(id) ON DELETE SET NULL,
        created_at   TEXT    NOT NULL DEFAULT (NOW()::TEXT)
    )
`;
await sql`
    CREATE TABLE IF NOT EXISTS trip_expense_shares (
        expense_id INTEGER NOT NULL REFERENCES trip_expenses(id) ON DELETE CASCADE,
        person_id  INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        value      INTEGER NOT NULL DEFAULT 1,
        PRIMARY KEY (expense_id, person_id)
    )
`;

// Die erste Fassung (2026-12-26) verwies auf eine Tabelle trip_people mit freien Namen (gelöscht 2026-12-26).
// Verweise auf users umstellen; das geht nur, solange keine Ausgaben alte Personen-ids tragen.
await sql.transaction([
    sql`ALTER TABLE trip_expenses DROP CONSTRAINT IF EXISTS trip_expenses_paid_by_fkey`,
    sql`ALTER TABLE trip_expenses ADD CONSTRAINT trip_expenses_paid_by_fkey
        FOREIGN KEY (paid_by) REFERENCES users(id) ON DELETE CASCADE`,
    sql`ALTER TABLE trip_expense_shares DROP CONSTRAINT IF EXISTS trip_expense_shares_person_id_fkey`,
    sql`ALTER TABLE trip_expense_shares ADD CONSTRAINT trip_expense_shares_person_id_fkey
        FOREIGN KEY (person_id) REFERENCES users(id) ON DELETE CASCADE`,
]);

// Auf dem Gerät erzeugte ID einer neuen Ausgabe: wird sie (z.B. nach Offline-Erfassung) doppelt
// gesendet, legt der Server sie nur einmal an. Ohne ID (NULL) gilt keine Einschränkung.
await sql`ALTER TABLE trip_expenses ADD COLUMN IF NOT EXISTS client_id TEXT`;
await sql`CREATE UNIQUE INDEX IF NOT EXISTS trip_expenses_client_id ON trip_expenses (trip_id, client_id)`;

// Buchungen (Museen, Führungen, Fähren …) an einem Ort der Reise, siehe docs/buchungen.md.
// day_offset: 0 = Ankunftstag am Ort, 1..n = Ruhetag n. planned_date: Datum beim Buchen (Verschiebe-Warnung).
// lat/lon gehören zur eigenen Adresse und gelten nur für Navi und Karte, nicht für die Route.
await sql`
    CREATE TABLE IF NOT EXISTS trip_bookings (
        id           SERIAL  PRIMARY KEY,
        trip_id      INTEGER NOT NULL REFERENCES trips(id) ON DELETE CASCADE,
        stop_id      INTEGER NOT NULL REFERENCES trip_stops(id) ON DELETE CASCADE,
        day_offset   INTEGER NOT NULL DEFAULT 0,
        planned_date TEXT    NOT NULL DEFAULT '',
        title        TEXT    NOT NULL DEFAULT '',
        kind         TEXT    NOT NULL DEFAULT 'other',
        start_time   TEXT    NOT NULL DEFAULT '',
        end_time     TEXT    NOT NULL DEFAULT '',
        people       INTEGER NOT NULL DEFAULT 0,
        price_cents  INTEGER NOT NULL DEFAULT 0,
        booking_ref  TEXT    NOT NULL DEFAULT '',
        url          TEXT    NOT NULL DEFAULT '',
        notes        TEXT    NOT NULL DEFAULT '',
        status       TEXT    NOT NULL DEFAULT 'idea',
        address      TEXT    NOT NULL DEFAULT '',
        lat          DOUBLE PRECISION,
        lon          DOUBLE PRECISION,
        created_by   INTEGER REFERENCES users(id) ON DELETE SET NULL,
        updated_at   TEXT    NOT NULL DEFAULT (NOW()::TEXT)
    )
`;
await sql`CREATE INDEX IF NOT EXISTS trip_bookings_trip_id ON trip_bookings (trip_id)`;
await sql`CREATE INDEX IF NOT EXISTS trip_bookings_stop_id ON trip_bookings (stop_id)`;

// Ticket-Dateien einer Buchung im privaten Blob-Speicher (blob_path, keine öffentliche URL)
await sql`
    CREATE TABLE IF NOT EXISTS trip_booking_files (
        id         SERIAL  PRIMARY KEY,
        booking_id INTEGER NOT NULL REFERENCES trip_bookings(id) ON DELETE CASCADE,
        blob_path  TEXT    NOT NULL,
        filename   TEXT    NOT NULL DEFAULT '',
        mime       TEXT    NOT NULL DEFAULT '',
        size_bytes INTEGER NOT NULL DEFAULT 0,
        created_at TEXT    NOT NULL DEFAULT (NOW()::TEXT)
    )
`;
await sql`CREATE INDEX IF NOT EXISTS trip_booking_files_booking_id ON trip_booking_files (booking_id)`;

// Bestätigungen von Unterkünften (2026-12-29): die Datei hängt am Etappenziel statt an einer Buchung,
// weil die Unterkunft in trip_stops steht. Genau eins von booking_id und stop_id ist gesetzt.
await sql`ALTER TABLE trip_booking_files ADD COLUMN IF NOT EXISTS stop_id INTEGER REFERENCES trip_stops(id) ON DELETE CASCADE`;
await sql`ALTER TABLE trip_booking_files ALTER COLUMN booking_id DROP NOT NULL`;
await sql`
    DO $$ BEGIN
        ALTER TABLE trip_booking_files ADD CONSTRAINT trip_booking_files_one_owner
            CHECK ((booking_id IS NULL) <> (stop_id IS NULL));
    EXCEPTION WHEN duplicate_object THEN NULL;
    END $$
`;
await sql`CREATE INDEX IF NOT EXISTS trip_booking_files_stop_id ON trip_booking_files (stop_id)`;

// Sicherheit (2026-12-29), siehe README „Sicherheit“.
// auth_sessions.token enthält seitdem den SHA-256-Hash des Cookies; ältere Sitzungen passen nicht
// mehr (jeder meldet sich einmal neu an) und fallen mit ihrem Ablaufdatum weg.
// Fehlversuche und Registrierungen für die Anmeldebremse (key z.B. login-user:anna, login-ip:1.2.3.4)
await sql`
    CREATE TABLE IF NOT EXISTS auth_attempts (
        key TEXT        NOT NULL,
        at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
`;
await sql`CREATE INDEX IF NOT EXISTS auth_attempts_key_at ON auth_attempts (key, at)`;
// Vom Admin gesetztes vorläufiges Passwort: beim nächsten Besuch muss ein eigenes her
await sql`ALTER TABLE users ADD COLUMN IF NOT EXISTS must_change_password BOOLEAN NOT NULL DEFAULT FALSE`;
// Einladungslink zum Mitplanen: höchstens einer je Reise, nur der Hash des Tokens
await sql`
    CREATE TABLE IF NOT EXISTS trip_invites (
        id         SERIAL      PRIMARY KEY,
        trip_id    INTEGER     NOT NULL REFERENCES trips(id) ON DELETE CASCADE,
        token_hash TEXT        NOT NULL UNIQUE,
        created_by INTEGER     REFERENCES users(id) ON DELETE SET NULL,
        expires_at TIMESTAMPTZ NOT NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
`;

// Kalender-Abo (2026-12-30): ein geheimer Link je Person und Reise, nur der Hash des Tokens.
// with_refs: Buchungsnummern und Buchungslinks stehen nur drin, wenn man das beim Erzeugen wählt.
await sql`
    CREATE TABLE IF NOT EXISTS trip_calendar_feeds (
        id         SERIAL      PRIMARY KEY,
        trip_id    INTEGER     NOT NULL REFERENCES trips(id) ON DELETE CASCADE,
        user_id    INTEGER     NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        token_hash TEXT        NOT NULL UNIQUE,
        with_refs  BOOLEAN     NOT NULL DEFAULT FALSE,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        last_fetch TIMESTAMPTZ,
        UNIQUE (trip_id, user_id)
    )
`;
// Den Link jederzeit wieder kopieren können (Felix, 2026-12-30): der Token steht dafür auch lesbar drin.
// Ältere Abos haben hier NULL; sie laufen weiter, bis man einen neuen Link erzeugt.
await sql`ALTER TABLE trip_calendar_feeds ADD COLUMN IF NOT EXISTS token TEXT`;

// Allgemeine Notizen einer Reise (Packliste, ZTL-Regeln, Notfallnummern …), seit 2026-12-30.
// items: Punkte zum Abhaken als JSON-Liste [{ id, text, done }]
await sql`
    CREATE TABLE IF NOT EXISTS trip_notes (
        id         SERIAL  PRIMARY KEY,
        trip_id    INTEGER NOT NULL REFERENCES trips(id) ON DELETE CASCADE,
        title      TEXT    NOT NULL,
        body       TEXT    NOT NULL DEFAULT '',
        items      JSONB   NOT NULL DEFAULT '[]'::JSONB,
        pinned     BOOLEAN NOT NULL DEFAULT FALSE,
        created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
        updated_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
        created_at TEXT    NOT NULL DEFAULT (NOW()::TEXT),
        updated_at TEXT    NOT NULL DEFAULT (NOW()::TEXT)
    )
`;
await sql`CREATE INDEX IF NOT EXISTS trip_notes_trip ON trip_notes (trip_id)`;
// Notiztypen (Felix, 2026-12-30): text, checklist, links, contacts. Beim ersten Anlegen der Spalte werden
// Notizen mit Punkten zu Checklisten, alle anderen bleiben Text.
{
    const hadKind = await sql`SELECT 1 FROM information_schema.columns WHERE table_name = 'trip_notes' AND column_name = 'kind'`;
    await sql`ALTER TABLE trip_notes ADD COLUMN IF NOT EXISTS kind TEXT NOT NULL DEFAULT 'text'`;
    if (!hadKind.length) await sql`UPDATE trip_notes SET kind = 'checklist' WHERE jsonb_array_length(items) > 0`;
}

// Sehenswürdigkeiten je Ort (Felix, 2027-01-01): mit Adresse oder Punkt auf der Karte, zum Abhaken.
// Nur Karte und Navi, ändern die Route nicht. Fehlt die Tabelle, blendet die App sie aus.
await sql`
    CREATE TABLE IF NOT EXISTS trip_sights (
        id         SERIAL  PRIMARY KEY,
        trip_id    INTEGER NOT NULL REFERENCES trips(id) ON DELETE CASCADE,
        stop_id    INTEGER NOT NULL REFERENCES trip_stops(id) ON DELETE CASCADE,
        title      TEXT    NOT NULL,
        address    TEXT    NOT NULL DEFAULT '',
        lat        DOUBLE PRECISION NOT NULL,
        lon        DOUBLE PRECISION NOT NULL,
        done       BOOLEAN NOT NULL DEFAULT FALSE,
        created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
        updated_at TEXT    NOT NULL DEFAULT (NOW()::TEXT)
    )
`;
await sql`CREATE INDEX IF NOT EXISTS trip_sights_trip ON trip_sights (trip_id)`;
// Notiz und Bilder zu einer Sehenswürdigkeit (Felix, 2027-01-01). Bilder liegen wie Tickets im privaten Speicher,
// die Zeile in trip_booking_files bekommt dann sight_id; genau eins von booking_id, stop_id und sight_id ist gesetzt.
await sql`ALTER TABLE trip_sights ADD COLUMN IF NOT EXISTS notes TEXT NOT NULL DEFAULT ''`;
await sql`ALTER TABLE trip_booking_files ADD COLUMN IF NOT EXISTS sight_id INTEGER REFERENCES trip_sights(id) ON DELETE CASCADE`;
await sql`CREATE INDEX IF NOT EXISTS trip_booking_files_sight_id ON trip_booking_files (sight_id)`;
await sql`ALTER TABLE trip_booking_files DROP CONSTRAINT IF EXISTS trip_booking_files_one_owner`;
await sql`
    ALTER TABLE trip_booking_files ADD CONSTRAINT trip_booking_files_one_owner
        CHECK (num_nonnulls(booking_id, stop_id, sight_id) = 1)
`;

// Push-Benachrichtigungen, seit 2026-12-30: ein Abo je Gerät (endpoint des Push-Dienstes) mit den Schaltern
// für den Tagesüberblick morgens und die offenen Punkte abends.
await sql`
    CREATE TABLE IF NOT EXISTS push_subscriptions (
        id              SERIAL  PRIMARY KEY,
        user_id         INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        endpoint        TEXT    NOT NULL UNIQUE,
        p256dh          TEXT    NOT NULL,
        auth            TEXT    NOT NULL,
        morning_summary BOOLEAN NOT NULL DEFAULT TRUE,
        evening_open    BOOLEAN NOT NULL DEFAULT TRUE,
        created_at      TEXT    NOT NULL DEFAULT (NOW()::TEXT)
    )
`;
await sql`CREATE INDEX IF NOT EXISTS push_subscriptions_user ON push_subscriptions (user_id)`;
// Erinnerung 2 Stunden vor Buchungen mit Uhrzeit (Felix, 2026-12-30)
await sql`ALTER TABLE push_subscriptions ADD COLUMN IF NOT EXISTS booking_reminder BOOLEAN NOT NULL DEFAULT TRUE`;

// Zwischenstände der Planung, seit 2026-12-31: Einstellungen der Reise und alle Orte als JSON (siehe
// src/lib/snapshots.ts). auto = vor dem Wiederherstellen von selbst gesichert.
await sql`
    CREATE TABLE IF NOT EXISTS trip_snapshots (
        id         SERIAL  PRIMARY KEY,
        trip_id    INTEGER NOT NULL REFERENCES trips(id) ON DELETE CASCADE,
        name       TEXT    NOT NULL,
        data       JSONB   NOT NULL,
        auto       BOOLEAN NOT NULL DEFAULT FALSE,
        created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
        created_at TEXT    NOT NULL DEFAULT (NOW()::TEXT)
    )
`;
await sql`CREATE INDEX IF NOT EXISTS trip_snapshots_trip ON trip_snapshots (trip_id)`;

const added = [...(await columns())].filter((c) => !before.has(c)).sort();
console.log(added.length ? `Neu angelegt:\n  ${added.join('\n  ')}` : 'Keine neuen Tabellen oder Spalten, alles war schon da.');
console.log('Database schema created successfully.');