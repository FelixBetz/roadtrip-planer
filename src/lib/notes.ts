/**
 * Allgemeine Notizen einer Reise: Prüfen der Eingaben (Server), Reihenfolge und Anzeige (Seite „Notizen“
 * und Tagesübersicht). Eine Notiz hat Titel, Text und optional Punkte zum Abhaken; angepinnte stehen oben.
 */
import type { NoteItem, NoteKind, TripNote } from './types.js';
import { url as normalizeUrl } from './lodging.js';

export const NOTE_KINDS: NoteKind[] = ['text', 'checklist', 'links', 'contacts'];
export const NOTE_KIND_LABEL: Record<NoteKind, string> = {
    text: 'Text', checklist: 'Checkliste', links: 'Link', contacts: 'Kontakte',
};
export const NOTE_KIND_ICON: Record<NoteKind, string> = { text: '📝', checklist: '☑️', links: '🔗', contacts: '📞' };
export const NOTE_KIND_HINT: Record<NoteKind, string> = {
    text: 'Freier Text, z.B. ZTL-Regeln',
    checklist: 'Punkte zum Abhaken, z.B. Packliste',
    links: 'Eine Adresse mit eigenem Titel, z.B. Fährplan',
    contacts: 'Name und Nummer, z.B. Notfallnummern',
};
/** Hat diese Art Einträge (Punkte, Links, Kontakte)? */
export const hasEntries = (k: NoteKind) => k !== 'text';
/** Einträge mit zweitem Feld (Adresse oder Nummer)? */
export const hasValue = (k: NoteKind) => k === 'links' || k === 'contacts';

export const MAX_NOTES = 200;
export const MAX_TITLE = 200;
export const MAX_BODY = 20_000;
export const MAX_ITEMS = 300;
export const MAX_ITEM_TEXT = 300;

export interface NoteInput {
    title?: string;
    kind?: NoteKind;
    body?: string;
    items?: NoteItem[];
    pinned?: boolean;
}

const ITEM_ID = /^[A-Za-z0-9_-]{1,40}$/;

/** neue Kennung für einen Punkt (zufällig, kurz) */
export function newItemId(): string {
    return Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
}

/** Telefonnummer fürs Wählen: nur Ziffern und ein + vorne */
export const telHref = (phone: string) => `tel:${phone.replace(/[^\d+]/g, '').replace(/(?!^)\+/g, '')}`;

/** Punkte prüfen: leere fallen weg, fehlende oder doppelte Kennungen bekommen eine neue */
export function parseItems(v: unknown): NoteItem[] {
    if (!Array.isArray(v)) return [];
    const seen = new Set<string>();
    const out: NoteItem[] = [];
    for (const raw of v.slice(0, MAX_ITEMS)) {
        if (!raw || typeof raw !== 'object') continue;
        const r = raw as Record<string, unknown>;
        let text = typeof r.text === 'string' ? r.text.trim().slice(0, MAX_ITEM_TEXT) : '';
        // Link oder Kontakt ohne Namen: die Adresse bzw. Nummer ist der Name
        if (!text && typeof r.value === 'string') text = r.value.trim().slice(0, MAX_ITEM_TEXT);
        if (!text) continue;
        let id = typeof r.id === 'string' && ITEM_ID.test(r.id) ? r.id : newItemId();
        while (seen.has(id)) id = newItemId();
        seen.add(id);
        const value = typeof r.value === 'string' ? r.value.trim().slice(0, 500) : '';
        out.push(value ? { id, text, done: r.done === true, value } : { id, text, done: r.done === true });
    }
    return out;
}

/** Eingaben einer Notiz; partial = nur die übergebenen Felder (Ändern) */
export function parseNote(body: Record<string, unknown>, partial: boolean): NoteInput | { error: string } {
    const has = (k: string) => k in body && body[k] !== undefined;
    const out: NoteInput = {};
    if (has('title') || !partial) {
        const t = typeof body.title === 'string' ? body.title.trim().slice(0, MAX_TITLE) : '';
        if (!t) return { error: 'Bitte einen Titel eingeben.' };
        out.title = t;
    }
    if (has('kind') || !partial) out.kind = NOTE_KINDS.includes(body.kind as NoteKind) ? (body.kind as NoteKind) : 'text';
    if (has('body')) out.body = typeof body.body === 'string' ? body.body.slice(0, MAX_BODY) : '';
    if (has('items')) out.items = parseItems(body.items);
    if (has('pinned')) out.pinned = body.pinned === true;
    return out;
}

/** Angepinnte zuerst, sonst in der Reihenfolge des Anlegens */
export function sortNotes(notes: TripNote[]): TripNote[] {
    return [...notes].sort((a, b) => Number(b.pinned) - Number(a.pinned) || a.id - b.id);
}

/** „3 von 10 erledigt“, ohne Punkte leer */
export function itemsProgress(items: NoteItem[]): string {
    if (!items.length) return '';
    const done = items.filter((i) => i.done).length;
    return done === items.length ? `alle ${items.length} erledigt` : `${done} von ${items.length} erledigt`;
}

/** Erste Zeile des Texts als Vorschau in der Liste */
export function preview(body: string, max = 90): string {
    const line = body.split('\n').map((l) => l.trim()).find(Boolean) ?? '';
    return line.length > max ? line.slice(0, max - 1).trimEnd() + '…' : line;
}

/** Einen Punkt abhaken oder wieder freigeben (andere bleiben, wie sie sind) */
export const setItemDone = (items: NoteItem[], id: string, done: boolean): NoteItem[] =>
    items.map((i) => (i.id === id ? { ...i, done } : i));

/** Alle Haken entfernen, z.B. um die Packliste für die Rückfahrt neu abzuhaken */
export const resetItems = (items: NoteItem[]): NoteItem[] => items.map((i) => (i.done ? { ...i, done: false } : i));

/** Nach dem Löschen wieder anlegen (Rückgängig) */
export const restoreNoteBody = (n: TripNote) => ({ title: n.title, kind: n.kind, body: n.body, items: n.items, pinned: n.pinned });

/** Link-Eintrag: Adresse mit https:// (wie bei Unterkünften), leer wenn ungültig */
export const linkHref = (value: string | undefined) => normalizeUrl(value ?? '');
/** Adresse einer Link-Notiz mit genau einem Link (öffnet direkt aus der Liste), sonst '' */
export const singleLink = (n: TripNote) => (n.kind === 'links' && n.items.length === 1 ? linkHref(n.items[0].value) : '');

/** Kurztext in der Liste: Fortschritt bei Checklisten, sonst Anzahl Einträge oder die erste Zeile */
export function noteSummary(n: TripNote): string {
    const count = (one: string, many: string) => (n.items.length ? `${n.items.length} ${n.items.length === 1 ? one : many}` : '');
    const lead = n.kind === 'checklist' || (n.kind === 'text' && n.items.length) ? itemsProgress(n.items)
        : n.kind === 'links' ? (n.items.length === 1 ? shortUrl(linkHref(n.items[0].value)) : count('Link', 'Links'))
        : n.kind === 'contacts' ? count('Kontakt', 'Kontakte') : '';
    return [lead, preview(n.body)].filter(Boolean).join(' · ');
}

export interface TextPart {
    text: string;
    /** Link (https://…) oder Telefonnummer (tel:…) zum Antippen */
    href?: string;
    /** Beschriftung des Knopfs: Name aus [Name](https://…), sonst die Website ohne „www.“, bei Telefon die Nummer */
    label?: string;
    kind?: 'web' | 'tel';
}

const LINKABLE = /\[([^\]\n]{1,100})\]\((https?:\/\/[^\s)]+)\)|(https?:\/\/[^\s<>"]+[^\s<>".,;:!?)\]])|(\+?\d[\d /-]{4,}\d)/g;

/** Kurzname einer Adresse: „comune.fi.it/…“ statt der ganzen URL */
export function shortUrl(href: string): string {
    try {
        const u = new URL(href);
        const host = u.hostname.replace(/^www\./, '');
        return u.pathname.length > 1 || u.search ? `${host}/…` : host;
    } catch {
        return href;
    }
}

/**
 * Text mit antippbaren Links und Telefonnummern (für Notfallnummern, Adressen von Webseiten).
 * [Name](https://…) zeigt nur den Namen.
 */
export function linkParts(text: string): TextPart[] {
    const out: TextPart[] = [];
    let last = 0;
    for (const m of text.matchAll(LINKABLE)) {
        const at = m.index ?? 0;
        const [, name, named, bare, phone] = m;
        const digits = phone?.replace(/[^\d+]/g, '') ?? '';
        // Telefonnummer nur mit genug Ziffern (keine Uhrzeiten, Daten oder Preise)
        if (phone && (digits.replace('+', '').length < 6 || /^\d{1,2}[./-]\d{1,2}[./-]\d{2,4}$/.test(phone))) continue;
        if (at > last) out.push({ text: text.slice(last, at) });
        if (named) out.push({ text: m[0], href: named, label: name.trim(), kind: 'web' });
        else if (bare) out.push({ text: m[0], href: bare, label: shortUrl(bare), kind: 'web' });
        else out.push({ text: m[0], href: `tel:${digits}`, label: phone, kind: 'tel' });
        last = at + m[0].length;
    }
    if (last < text.length) out.push({ text: text.slice(last) });
    return out;
}
