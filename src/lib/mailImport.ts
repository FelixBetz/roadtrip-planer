/**
 * Import of booking confirmation mails: parses a .eml (or pasted text) on the device and
 * suggests the fields of a booking. Everything here is a guess; what is not clear stays empty,
 * the user checks the form before anything is saved.
 *
 * Mail HTML is never put into a document: tags are stripped as text, so no script runs and no
 * external image or other resource is loaded.
 */
import PostalMime from 'postal-mime';
import type { BookingKind } from './types.js';

export const MAX_EML_BYTES = 15 * 1024 * 1024;

export type MailFileSource = 'inline' | 'attachment';
export interface MailFile {
    name: string;
    mime: string;
    source: MailFileSource;
    data: Uint8Array;
}
export interface ParsedMail {
    subject: string;
    text: string;
    urls: string[];
    headings: string[];
    files: MailFile[];
}
export interface BookingDraft {
    title: string;
    kind: BookingKind;
    /** ISO date inside the trip, null if none was found or it lies outside */
    date: string | null;
    /** reason why date is empty although the mail has one */
    dateHint: string;
    start_time: string;
    /** all times found, sorted; start_time is the one on the line of the date, else the earliest */
    times: string[];
    people: number;
    price_cents: number;
    booking_ref: string;
    url: string;
    address: string;
    notes: string;
}

// -- text ----------------------------------------------------------------

const NAMED: Record<string, string> = {
    amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', euro: '€', middot: '·', ndash: '–', mdash: '-',
    bull: '•', hellip: '…', laquo: '«', raquo: '»', rsquo: "'", lsquo: "'", ldquo: '"', rdquo: '"', shy: '',
    auml: 'ä', ouml: 'ö', uuml: 'ü', Auml: 'Ä', Ouml: 'Ö', Uuml: 'Ü', szlig: 'ß', agrave: 'à', aacute: 'á',
    egrave: 'è', eacute: 'é', igrave: 'ì', iacute: 'í', ograve: 'ò', oacute: 'ó', ugrave: 'ù', uacute: 'ú',
    ccedil: 'ç', ntilde: 'ñ', ecirc: 'ê', acirc: 'â', ocirc: 'ô', icirc: 'î', ucirc: 'û', Eacute: 'É',
};

function decodeEntities(s: string): string {
    return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e: string) => {
        if (e[0] === '#') {
            const n = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
            return n > 0 && n < 0x110000 ? String.fromCodePoint(n) : '';
        }
        return NAMED[e] ?? m;
    });
}

/** Clean lines: single spaces, no empty lines, typographic apostrophes as ' */
function tidy(s: string): string {
    return s
        .replace(/[\u00a0\u2007\u202f\t]/g, ' ')
        .replace(/[\u2018\u2019]/g, "'")
        .split(/\r?\n/)
        .map((l) => l.replace(/ {2,}/g, ' ').trim())
        .filter(Boolean)
        .join('\n');
}

const BLOCK_END = /<\/(?:p|div|tr|li|h[1-6]|table|ul|ol|section|article|header|footer|blockquote|center)\s*>|<br\s*\/?>|<hr\b[^>]*>/gi;

/** Text and link targets of mail HTML, without parsing it into a document */
export function htmlToText(html: string): { text: string; urls: string[]; headings: string[] } {
    const clean = html
        .replace(/<!--[\s\S]*?-->/g, '')
        .replace(/<(script|style|head|title|noscript|template|svg)\b[\s\S]*?<\/\1\s*>/gi, '');
    const urls: string[] = [];
    for (const m of clean.matchAll(/<a\b[^>]*?\bhref\s*=\s*(?:"([^"]*)"|'([^']*)')/gi)) {
        const u = decodeEntities((m[1] ?? m[2] ?? '').trim());
        if (/^https?:\/\//i.test(u)) urls.push(u);
    }
    const headings = [...clean.matchAll(/<h[1-3]\b[^>]*>([\s\S]*?)<\/h[1-3]\s*>/gi)]
        .map((m) => tidy(decodeEntities(m[1].replace(/<[^>]*>/g, ' '))))
        .filter(Boolean);
    const text = tidy(
        decodeEntities(
            clean
                .replace(/\r?\n/g, ' ')
                .replace(BLOCK_END, '\n')
                .replace(/<\/t[dh]\s*>/gi, ' ')
                .replace(/<[^>]*>/g, ''),
        ),
    );
    return { text, urls, headings };
}

function textUrls(text: string): string[] {
    return [...text.matchAll(/https?:\/\/[^\s<>"')\]]+/gi)].map((m) => m[0].replace(/[.,;:!?]+$/, ''));
}

// -- subject -------------------------------------------------------------

const GENERIC =
    "(?:(?:ihre|deine|your|la sua|la tua|votre|su|tu)\\s+)?(?:buchungsbestätigung|reservierungsbestätigung|bestellbestätigung|buchungsbestaetigung|" +
    "bestätigung(?:\\s+ihrer\\s+(?:buchung|reservierung|bestellung))?|buchung|reservierung|bestellung|" +
    "booking\\s+confirmation|reservation\\s+confirmation|order\\s+confirmation|confirmation|booking|reservation|order|" +
    "conferma(?:\\s+(?:della\\s+|di\\s+)?(?:prenotazione|ordine|acquisto))?|prenotazione|" +
    "confirmation\\s+de\\s+(?:réservation|commande)|réservation|confirmación\\s+de\\s+(?:reserva|pedido)|reserva)";
const PREFIX = /^(?:(?:re|aw|wg|fw|fwd|tr|rv|r|i|sv|vs)\s*(?:\[\d+\])?\s*:\s*)+/i;
const GENERIC_HEAD = new RegExp(`^${GENERIC}\\s*(?:[:\\-–—|]|\\bfür\\b|\\bfor\\b|\\bper\\b|\\bpour\\b|\\bpara\\b)\\s*(.+)$`, 'iu');

/** Subject without forward/reply prefixes and without a generic "booking confirmation" in front */
export function cleanSubject(subject: string): string {
    const s = subject.replace(/\s+/g, ' ').trim().replace(PREFIX, '').trim();
    const m = s.match(GENERIC_HEAD);
    return (m ? m[1] : s).trim();
}

// -- dates ---------------------------------------------------------------

const MONTHS: [number, string[]][] = [
    [1, ['januar', 'jänner', 'january', 'gennaio', 'janvier', 'enero', 'jan', 'jän', 'gen', 'janv', 'ene']],
    [2, ['februar', 'feber', 'february', 'febbraio', 'février', 'fevrier', 'febrero', 'feb', 'febr', 'févr', 'fev']],
    [3, ['märz', 'maerz', 'march', 'marzo', 'mars', 'mär', 'mar', 'mrz']],
    [4, ['april', 'aprile', 'avril', 'abril', 'apr', 'avr', 'abr']],
    [5, ['mai', 'may', 'maggio', 'mayo', 'mag']],
    [6, ['juni', 'june', 'giugno', 'juin', 'junio', 'jun', 'giu']],
    [7, ['juli', 'july', 'luglio', 'juillet', 'julio', 'jul', 'lug', 'juil']],
    [8, ['august', 'agosto', 'août', 'aout', 'aug', 'ago']],
    [9, ['september', 'settembre', 'septembre', 'septiembre', 'setiembre', 'sep', 'sept', 'set']],
    [10, ['oktober', 'october', 'ottobre', 'octobre', 'octubre', 'okt', 'oct', 'ott']],
    [11, ['november', 'novembre', 'noviembre', 'nov']],
    [12, ['dezember', 'december', 'dicembre', 'décembre', 'decembre', 'diciembre', 'dez', 'dec', 'dic', 'déc']],
];
const MONTH_OF = new Map(MONTHS.flatMap(([n, names]) => names.map((w) => [w, n] as const)));
const MONTH_RE = [...MONTH_OF.keys()].sort((a, b) => b.length - a.length).join('|');
const NL = '(?<![\\p{L}\\d])'; // not after a letter or digit
const NR = '(?![\\p{L}\\d])';

export interface FoundDate {
    iso: string;
    /** other reading of an ambiguous numeric date (month/day) */
    alt?: string;
    index: number;
}

const pad = (n: number) => String(n).padStart(2, '0');
function isoOf(y: number, m: number, d: number): string | null {
    if (m < 1 || m > 12 || d < 1) return null;
    const dt = new Date(Date.UTC(y, m - 1, d));
    return dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d ? `${y}-${pad(m)}-${pad(d)}` : null;
}
const year = (s: string) => (s.length === 2 ? 2000 + Number(s) : Number(s));

/** All dates in the text, in order. Day before month is preferred for numeric dates. */
export function findDates(text: string): FoundDate[] {
    const found: (FoundDate & { end: number })[] = [];
    const add = (index: number, len: number, iso: string | null, alt?: string | null) => {
        if (!iso) return;
        if (found.some((f) => index < f.end && index + len > f.index)) return;
        found.push({ iso, ...(alt && alt !== iso ? { alt } : {}), index, end: index + len });
    };
    for (const m of text.matchAll(new RegExp(`${NL}(\\d{4})-(\\d{2})-(\\d{2})${NR}`, 'gu')))
        add(m.index!, m[0].length, isoOf(+m[1], +m[2], +m[3]));
    for (const m of text.matchAll(new RegExp(`${NL}(\\d{1,2})\\.?\\s*(?:de\\s+)?(${MONTH_RE})\\.?\\s*(?:de\\s+)?,?\\s*(\\d{4})${NR}`, 'giu')))
        add(m.index!, m[0].length, isoOf(+m[3], MONTH_OF.get(m[2].toLowerCase())!, +m[1]));
    for (const m of text.matchAll(new RegExp(`${NL}(${MONTH_RE})\\.?\\s+(\\d{1,2})(?:st|nd|rd|th)?,?\\s+(\\d{4})${NR}`, 'giu')))
        add(m.index!, m[0].length, isoOf(+m[3], MONTH_OF.get(m[1].toLowerCase())!, +m[2]));
    for (const m of text.matchAll(new RegExp(`${NL}(\\d{1,2})([./-])(\\d{1,2})\\2(\\d{4}|\\d{2})${NR}(?![.:/-]\\d)`, 'gu'))) {
        const a = +m[1], b = +m[3], y = year(m[4]);
        const dm = isoOf(y, b, a), md = isoOf(y, a, b);
        add(m.index!, m[0].length, dm ?? md, dm ? md : null);
    }
    return found.sort((x, y) => x.index - y.index).map(({ end: _end, ...f }) => f);
}

const deDate = (iso: string) => `${iso.slice(8, 10)}.${iso.slice(5, 7)}.${iso.slice(0, 4)}`;

/**
 * The first date that lies in the trip. An ambiguous numeric date is read day-first, unless only
 * the other reading lies in the trip.
 */
export function pickDate(dates: FoundDate[], tripDates: string[]): { date: string | null; hint: string } {
    if (!dates.length) return { date: null, hint: '' };
    const inTrip = new Set(tripDates);
    for (const d of dates) {
        if (inTrip.has(d.iso)) return { date: d.iso, hint: '' };
        if (d.alt && inTrip.has(d.alt)) return { date: d.alt, hint: '' };
    }
    if (!tripDates.length) return { date: null, hint: `Die Mail nennt den ${deDate(dates[0].iso)}, die Reise hat aber noch kein Startdatum.` };
    return { date: null, hint: `Das Datum in der Mail (${deDate(dates[0].iso)}) liegt außerhalb der Reise. Bitte den Tag wählen.` };
}

// -- times ---------------------------------------------------------------

/** All times of day in the text, sorted and without duplicates */
export function findTimes(text: string): string[] {
    const out = new Set<string>();
    const add = (h: number, m: number, ampm?: string) => {
        if (ampm) {
            const pm = /^p/i.test(ampm);
            if (h < 1 || h > 12) return;
            h = (h % 12) + (pm ? 12 : 0);
        }
        if (h < 24 && m < 60) out.add(`${pad(h)}:${pad(m)}`);
    };
    for (const m of text.matchAll(/(?<![\d.:/])(\d{1,2})[:h](\d{2})(?::\d{2})?(?![\d/])(?![.:]\d)(?:\s*([ap])\.?\s?m\.?(?![\p{L}]))?/giu))
        add(+m[1], +m[2], m[3]);
    // 10.30 only after a word that announces a time
    for (const m of text.matchAll(/(?<![\p{L}])(?:ore|alle|dalle|um|ab|at|à|a las|von|bis)\s+(\d{1,2})\.(\d{2})(?![\d.])/giu))
        add(+m[1], +m[2]);
    return [...out].sort();
}

// -- people, price, number -----------------------------------------------

const CATEGORY = "adults?|adulti|adulto|erwachsene[rn]?|full\\s+price|intero|interi|ridott[oi]|reduced|ermäßigt|ermaessigt|kinder|kind|children|child|bambini|bambino|ragazzi|senior(?:en|s)?|students?|studenten|enfants?|adultes?|adultos?|niños|tarifa\\s+general|plein\\s+tarif";
const TOTAL = "tickets?|personen|person|persons|people|pax|persone|biglietti|biglietto|guests?|gäste|teilnehmer(?:innen)?|participants?|ospiti|personnes|personas|entradas|billets?|plätze|posti|seats?";

/** Number of persons: sum of ticket categories, else a clear total. 0 if unclear. */
export function findPeople(text: string): number {
    const count = (labels: string) => {
        const re = new RegExp(
            `(?<![\\p{L}])(${labels})\\s*[:=]?\\s*(?:[x×]\\s*)?(\\d{1,2})(?![\\d.,:/])|(?<![\\d.,:/])(\\d{1,2})\\s*(?:[x×]\\s*)?(${labels})(?![\\p{L}])`,
            'giu',
        );
        const byLabel = new Map<string, number>();
        for (const m of text.matchAll(re)) {
            const label = (m[1] ?? m[4]).toLowerCase().replace(/\s+/g, ' ');
            const n = Number(m[2] ?? m[3]);
            if (n >= 1 && n <= 30 && !byLabel.has(label)) byLabel.set(label, n);
        }
        return [...byLabel.values()];
    };
    const cats = count(CATEGORY);
    if (cats.length) return cats.reduce((a, b) => a + b, 0);
    const totals = new Set(count(TOTAL));
    return totals.size === 1 ? [...totals][0] : 0;
}

function amountCents(s: string): number {
    const t = s.replace(/\s/g, '');
    let int = t, dec = '';
    const last = Math.max(t.lastIndexOf(','), t.lastIndexOf('.'));
    if (last >= 0 && t.length - last - 1 === 2) {
        int = t.slice(0, last);
        dec = t.slice(last + 1);
    }
    const n = Number(int.replace(/[.,]/g, ''));
    return Number.isFinite(n) ? n * 100 + Number(dec || 0) : 0;
}

/** Total price in cents, only with a currency next to a word like Total or Gesamt and only one amount */
export function findPrice(text: string): number {
    const num = '(\\d{1,3}(?:[.,]\\d{3})*(?:[.,]\\d{2})?|\\d+(?:[.,]\\d{2})?)';
    const re = new RegExp(
        `(?<![\\p{L}])(?:gesamt\\p{L}*|total\\p{L}*|summe|endbetrag|betrag|zu zahlen|importo|amount|montant|importe)[^\\d€\\n]{0,30}(?:(?:€|eur)\\s*${num}|${num}\\s*(?:€|eur(?![\\p{L}])))`,
        'giu',
    );
    const found = new Set<number>();
    for (const m of text.matchAll(re)) {
        const c = amountCents(m[1] ?? m[2]);
        if (c > 0) found.add(c);
    }
    return found.size === 1 ? [...found][0] : 0;
}

const REF_LABEL =
    "buchungs(?:nummer|nr\\.?|code|referenz)|reservierungs(?:nummer|nr\\.?|code)|bestell(?:nummer|nr\\.?)|auftragsnummer|vorgangsnummer|" +
    "booking\\s*(?:reference|ref\\.?|number|no\\.?|code|id)|reservation\\s*(?:number|no\\.?|code|id)|confirmation\\s*(?:number|no\\.?|code)|order\\s*(?:number|no\\.?|id)|" +
    "codice\\s*(?:di\\s*)?(?:prenotazione|biglietto|ordine)|numero\\s*(?:di\\s*)?(?:prenotazione|ordine)|n\\.\\s*prenotazione|" +
    "référence|numéro\\s+de\\s+(?:réservation|commande)|localizador|código\\s+de\\s+reserva|pnr";

/** Booking number after a typical label, else a code like ABC-1234567. Only codes with a digit. */
export function findBookingRef(text: string): string {
    const ok = (c: string) => /\d/.test(c) && c === c.toUpperCase() && c.length >= 4;
    for (const m of text.matchAll(new RegExp(`(?<![\\p{L}])(?:${REF_LABEL})(?![\\p{L}])\\s*[:#.]?\\s*#?\\s*([A-Za-z0-9][A-Za-z0-9\\-/]{2,30})`, 'giu'))) {
        const c = m[1].replace(/[-/]+$/, '');
        if (ok(c)) return c;
    }
    return text.match(/(?<![\p{L}\d-])[A-Z]{2,4}-\d{5,10}(?![\p{L}\d-])/u)?.[0] ?? '';
}

const LINK_GOOD = /book|buch|ticket|reserv|prenot|order|bestell|voucher|bigliett|billet|entrada|manage|verwalt|gestisc|confirm/i;
const LINK_BAD = /unsubscribe|abmeld|abbestell|disiscri|desinscri|desuscri|privacy|datenschutz|newsletter|preferences|facebook|instagram|twitter|youtube|linkedin|tiktok|pinterest|apps\.apple|play\.google/i;

/** The first https link that looks like the booking */
export function findUrl(urls: string[]): string {
    return urls.find((u) => /^https:\/\//i.test(u) && LINK_GOOD.test(u) && !LINK_BAD.test(u)) ?? '';
}

function labeled(text: string, labels: string): string[] {
    return [...text.matchAll(new RegExp(`^(?:${labels})\\s*:\\s*(.+)$`, 'gimu'))].map((m) => m[0].trim());
}

export function findAddress(text: string): string {
    const line = labeled(text, 'adresse|anschrift|address|indirizzo|dirección|direccion|location address')[0];
    return line ? line.replace(/^[^:]*:\s*/, '').slice(0, 500) : '';
}

function findNotes(text: string): string[] {
    return labeled(text, "treffpunkt|meeting point|punto d'incontro|punto di (?:incontro|ritrovo)|point de rendez-vous|punto de encuentro|einlass|wichtig|important|importante|hinweis")
        .slice(0, 3)
        .map((l) => l.slice(0, 300));
}

const KINDS: [BookingKind, RegExp][] = [
    ['ferry', /fähre|faehre|traghett|ferry|ferries|ferri|bateau|transbordador|überfahrt|moby|corsica ferries|grimaldi/i],
    ['restaurant', /ristorante|restaurant|trattoria|osteria|tischreservierung|table reservation|tavolo|mesa/i],
    ['museum', /museo|museum|musée|galleria|gallery|galerie|pinacoteca|uffizi/i],
    ['tour', /tour|führung|visita guidata|guided|excursion|ausflug|escursione/i],
    ['event', /konzert|concert|concerto|teatro|theater|théâtre|festival|oper|opera|stadion|stadium/i],
];

// -- whole mail ----------------------------------------------------------

/** Fields of a booking from a parsed mail. tripDates are the ISO dates of the trip days. */
export function extractBooking(mail: ParsedMail, tripDates: string[]): BookingDraft {
    const { text } = mail;
    const firstLine = text.split('\n')[0] ?? '';
    const title = (cleanSubject(mail.subject) || cleanSubject(mail.headings[0] ?? '') || (firstLine.length <= 80 ? cleanSubject(firstLine) : '')).slice(0, 200);
    const dates = findDates(text);
    const { date, hint } = pickDate(dates, tripDates);
    const times = findTimes(text);
    // a time on the line of the date wins (departure rather than arrival), else the earliest
    const at = dates.find((d) => d.iso === date || d.alt === date);
    const line = at ? text.slice(text.lastIndexOf('\n', at.index) + 1, (text.indexOf('\n', at.index) + 1 || text.length + 1) - 1) : '';
    const start = findTimes(line)[0] ?? times[0] ?? '';
    const others = times.filter((t) => t !== start);
    const notes = [
        ...(others.length ? [`Weitere Uhrzeiten in der Mail: ${others.join(', ')}`] : []),
        ...findNotes(text),
    ];
    const all = `${mail.subject}\n${text}`;
    return {
        title,
        kind: KINDS.find(([, re]) => re.test(all))?.[0] ?? 'other',
        date,
        dateHint: hint,
        start_time: start,
        times,
        people: findPeople(text),
        price_cents: findPrice(text),
        booking_ref: findBookingRef(text),
        url: findUrl(mail.urls),
        address: findAddress(text),
        notes: notes.join('\n'),
    };
}

const FILE_TYPES = /^(?:application\/pdf|image\/(?:png|jpe?g|gif|webp))$/;
const EXT: Record<string, string> = { 'application/pdf': 'pdf', 'image/png': 'png', 'image/jpeg': 'jpg', 'image/jpg': 'jpg', 'image/gif': 'gif', 'image/webp': 'webp' };

function base64Bytes(b64: string): Uint8Array {
    const bin = atob(b64.replace(/\s+/g, ''));
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
}

/** Parse a .eml file. Only PDFs and images are kept as files, including data: images in the HTML. */
export async function parseMail(raw: Uint8Array | ArrayBuffer): Promise<ParsedMail> {
    if (raw.byteLength > MAX_EML_BYTES) throw new Error('Die Mail ist größer als 15 MB.');
    const email = await PostalMime.parse(raw);
    const html = typeof email.html === 'string' ? email.html : '';
    const fromHtml = html ? htmlToText(html) : null;
    const text = fromHtml?.text || tidy(email.text ?? '');
    const files: MailFile[] = [];
    if (html) {
        let n = 0;
        for (const m of html.matchAll(/<img\b[^>]*?\bsrc\s*=\s*["']data:(image\/(?:png|jpe?g|gif|webp));base64,([A-Za-z0-9+/=\s]+)["']/gi)) {
            const mime = m[1].toLowerCase().replace('jpg', 'jpeg');
            try {
                files.push({ name: `bild-${++n}.${EXT[mime]}`, mime, source: 'inline', data: base64Bytes(m[2]) });
            } catch {
                // broken base64: skip
            }
        }
    }
    let n = 0;
    for (const a of email.attachments ?? []) {
        const mime = (a.mimeType || '').toLowerCase().replace('image/jpg', 'image/jpeg');
        if (!FILE_TYPES.test(mime)) continue;
        const data = typeof a.content === 'string' ? new TextEncoder().encode(a.content) : new Uint8Array(a.content);
        n++;
        files.push({
            name: a.filename || `anhang-${n}.${EXT[mime]}`,
            mime,
            source: a.related || a.disposition === 'inline' ? 'inline' : 'attachment',
            data,
        });
    }
    return {
        subject: email.subject ?? '',
        text,
        urls: fromHtml?.urls.length ? fromHtml.urls : textUrls(text),
        headings: fromHtml?.headings ?? [],
        files,
    };
}

/** Pasted mail text (no files) */
export function parseText(pasted: string): ParsedMail {
    const looksHtml = /<(?:html|body|div|table|p)\b/i.test(pasted);
    const r = looksHtml ? htmlToText(pasted) : null;
    const text = r?.text ?? tidy(pasted);
    return { subject: '', text, urls: r?.urls.length ? r.urls : textUrls(text), headings: r?.headings ?? [], files: [] };
}
