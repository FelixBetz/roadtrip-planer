/**
 * Tickets (Dateien einer Buchung) im privaten Speicher von Vercel Blob: erlaubte Typen und Größen,
 * Kontingente, der Pfad im Speicher, sichere Dateinamen und welche Blobs der Aufräumlauf löscht.
 * Ohne Server- und Browser-APIs, damit testbar. Hintergrund in docs/buchungen.md.
 */

export const TICKET_TYPES = ['application/pdf', 'image/png', 'image/jpeg'] as const;
/** für <input accept> */
export const TICKET_ACCEPT = 'application/pdf,image/png,image/jpeg,.pdf,.png,.jpg,.jpeg';

const MB = 1024 * 1024;
export const MAX_FILE_BYTES = 10 * MB;
export const MAX_FILES_PER_BOOKING = 5;
/** Bilder, Screenshots und PDFs je Sehenswürdigkeit */
export const MAX_FILES_PER_SIGHT = 10;
export const MAX_TRIP_BYTES = 100 * MB;
/** alle Reisen eines Besitzers zusammen (jeder kann sich registrieren, deshalb eine Grenze je Konto) */
export const MAX_OWNER_BYTES = 200 * MB;
/** Verwaiste Blobs erst nach dieser Zeit löschen: Rückgängig und laufende Uploads brauchen sie noch */
export const ORPHAN_MIN_AGE_MS = 24 * 3600_000;
/** so lange gilt ein Upload-Token */
export const UPLOAD_TOKEN_MS = 10 * 60_000;

export interface Usage {
    /** Dateien dieser Buchung */
    bookingFiles: number;
    /** Bytes aller Tickets der Reise */
    tripBytes: number;
    /** Bytes aller Tickets in Reisen desselben Besitzers */
    ownerBytes: number;
}

/** null = erlaubt, sonst die Meldung für den Nutzer */
export function checkUpload(f: { mime: string; size: number }, u: Usage, max = MAX_FILES_PER_BOOKING, per = 'Tickets je Buchung'): string | null {
    if (!(TICKET_TYPES as readonly string[]).includes(f.mime)) return 'Nur PDF, JPG oder PNG möglich.';
    if (!(f.size > 0)) return 'Die Datei ist leer.';
    if (f.size > MAX_FILE_BYTES) return 'Die Datei ist zu groß: höchstens 10 MB.';
    if (u.bookingFiles >= max) return `Höchstens ${max} ${per}.`;
    if (u.tripBytes + f.size > MAX_TRIP_BYTES) return 'Kein Platz mehr: Tickets einer Reise zusammen höchstens 100 MB.';
    if (u.ownerBytes + f.size > MAX_OWNER_BYTES) return 'Kein Platz mehr: Tickets aller Reisen des Besitzers zusammen höchstens 200 MB.';
    return null;
}

const UUID = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';
const PATH = new RegExp(`^trips/(\\d+)/bookings/(\\d+)/${UUID}-[A-Za-z0-9._-]{1,84}$`);

/** Dateiname für den Pfad: nur ASCII-Buchstaben, Ziffern, Punkt und Bindestrich */
export function blobName(name: string): string {
    const base = name.split(/[\\/]/).pop() ?? '';
    const dot = base.lastIndexOf('.');
    const [stem, ext] = dot > 0 ? [base.slice(0, dot), base.slice(dot + 1)] : [base, ''];
    const clean = (s: string) => s.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[^A-Za-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
    const e = clean(ext).toLowerCase().slice(0, 5);
    const s = clean(stem).slice(0, 80) || 'ticket';
    return e ? `${s}.${e}` : s;
}

export const ticketPath = (tripId: number, bookingId: number, uuid: string, name: string) =>
    `trips/${tripId}/bookings/${bookingId}/${uuid}-${blobName(name)}`;

/** Bestätigung einer Unterkunft: hängt am Etappenziel (trip_booking_files.stop_id) statt an einer Buchung */
export const lodgingTicketPath = (tripId: number, stopId: number, uuid: string, name: string) =>
    `trips/${tripId}/lodging/${stopId}/${uuid}-${blobName(name)}`;

const LODGING_PATH = new RegExp(`^trips/(\\d+)/lodging/(\\d+)/${UUID}-[A-Za-z0-9._-]{1,84}$`);

/** Reise und Ort aus einem Pfad, wenn er genau dem Muster von lodgingTicketPath folgt */
export function parseLodgingTicketPath(path: string): { tripId: number; stopId: number } | null {
    const m = LODGING_PATH.exec(path);
    return m ? { tripId: Number(m[1]), stopId: Number(m[2]) } : null;
}

/** Bild oder Screenshot zu einer Sehenswürdigkeit (trip_booking_files.sight_id) */
export const sightTicketPath = (tripId: number, sightId: number, uuid: string, name: string) =>
    `trips/${tripId}/sights/${sightId}/${uuid}-${blobName(name)}`;

const SIGHT_PATH = new RegExp(`^trips/(\\d+)/sights/(\\d+)/${UUID}-[A-Za-z0-9._-]{1,84}$`);

/** Reise und Sehenswürdigkeit aus einem Pfad, wenn er genau dem Muster von sightTicketPath folgt */
export function parseSightTicketPath(path: string): { tripId: number; sightId: number } | null {
    const m = SIGHT_PATH.exec(path);
    return m ? { tripId: Number(m[1]), sightId: Number(m[2]) } : null;
}

/** Wohin eine Datei gehört: zu einer Buchung, zur Unterkunft eines Orts oder zu einer Sehenswürdigkeit */
export type TicketTarget = { bookingId: number } | { stopId: number } | { sightId: number };

/** Höchstzahl Dateien und Wortlaut der Meldung je Ziel */
export const filesLimit = (t: TicketTarget): [number, string] =>
    'sightId' in t ? [MAX_FILES_PER_SIGHT, 'Dateien je Sehenswürdigkeit'] : [MAX_FILES_PER_BOOKING, 'Tickets je Buchung'];

/** API der Dateien eines Ziels (Upload-Token unter …/token) */
export const filesBase = (tripId: number, t: TicketTarget) =>
    'sightId' in t ? `/api/trips/${tripId}/sights/${t.sightId}/files`
        : 'stopId' in t ? `/api/trips/${tripId}/stops/${t.stopId}/files` : `/api/trips/${tripId}/bookings/${t.bookingId}/files`;

/** Dateien eines Ziels aus allen Tickets der Reise */
export const filesOf = <F extends { booking_id: number | null; stop_id?: number | null; sight_id?: number | null }>(files: F[], t: TicketTarget): F[] =>
    files.filter((f) => ('sightId' in t ? f.sight_id === t.sightId : 'stopId' in t ? f.stop_id === t.stopId : f.booking_id === t.bookingId));

/** Reise und Buchung aus einem Pfad, wenn er genau dem Muster von ticketPath folgt */
export function parseTicketPath(path: string): { tripId: number; bookingId: number } | null {
    const m = PATH.exec(path);
    return m ? { tripId: Number(m[1]), bookingId: Number(m[2]) } : null;
}

/** Content-Disposition zum Ansehen im Browser: ASCII-Ersatz und der echte Name nach RFC 6266 */
export function contentDisposition(name: string): string {
    const ascii = name.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[^A-Za-z0-9 ._()-]/g, '_').slice(0, 150) || 'ticket';
    const utf8 = encodeURIComponent(name.slice(0, 150)).replace(/['()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
    return `inline; filename="${ascii}"; filename*=UTF-8''${utf8}`;
}

/** Pfade unter trips/ ohne Zeile in trip_booking_files, die älter als minAge sind */
export function orphanBlobs(blobs: { pathname: string; uploadedAt: Date }[], known: Set<string>, now: Date, minAgeMs = ORPHAN_MIN_AGE_MS): string[] {
    return blobs
        .filter((b) => b.pathname.startsWith('trips/') && !known.has(b.pathname) && now.getTime() - b.uploadedAt.getTime() > minAgeMs)
        .map((b) => b.pathname);
}

/**
 * Rückgängig nach dem Löschen einer Buchung (auch mit ihrem Ort): ihre Tickets an die neu angelegte
 * Buchung melden (POST …/files). Das klappt, solange der Aufräumlauf die Blobs noch nicht gelöscht hat.
 */
export function ticketRestores(files: { booking_id: number | null; blob_path: string; filename: string }[], bookingId: number) {
    return files.filter((f) => f.booking_id === bookingId).map((f) => ({ pathname: f.blob_path, filename: f.filename }));
}

/** Wie ticketRestores, für die Bestätigungen der Unterkunft eines Orts */
export function lodgingTicketRestores(files: { stop_id?: number | null; blob_path: string; filename: string }[], stopId: number) {
    return files.filter((f) => f.stop_id === stopId).map((f) => ({ pathname: f.blob_path, filename: f.filename }));
}

/** Meldung zu einem Fehler von @vercel/blob, nach seinem Text (die Klassen haben im Bündel keinen Namen) */
export function uploadError(message: string): string {
    if (/store has been suspended/i.test(message))
        return 'Der Ticket-Speicher ist gerade gesperrt (Speichergrenze überschritten). Tickets gehen erst in einigen Tagen wieder; die übrige App funktioniert.';
    if (/file is too large/i.test(message)) return 'Die Datei ist zu groß: höchstens 10 MB.';
    if (/content type mismatch/i.test(message)) return 'Nur PDF, JPG oder PNG möglich.';
    if (/token has expired/i.test(message)) return 'Das Hochladen hat zu lange gedauert. Bitte noch einmal versuchen.';
    return 'Das Ticket wurde nicht hochgeladen. Bitte noch einmal versuchen.';
}

/** gesperrter Speicher: der Server antwortet dann mit diesem Status */
export const STORE_SUSPENDED_STATUS = 507;
