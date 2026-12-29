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

console.log('Database schema created successfully.');