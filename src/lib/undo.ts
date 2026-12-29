/**
 * Rückgängig nach Löschen und Verschieben: statt vorher zu fragen, wird kurz „Rückgängig“ angeboten.
 * Hier nur die Regeln, wie der alte Stand vollständig zurückkommt (ohne Browser, damit testbar).
 */
import { validateExpense, type Expense, type ExpenseKind, type SplitMode } from './costs.js';
import { lodgingCid } from './lodgingCosts.js';

/**
 * Ortsliste von vorher wiederherstellen: Orte, die es noch gibt, behalten ihre id (der Server setzt
 * Reihenfolge und Lage zurück, Texte bleiben); gelöschte kommen als neue Orte mit allen Angaben zurück,
 * mit restore_id = alte id (siehe allowedRestoreIds).
 */
export function restoreStops<T extends { id: number | null }>(before: T[], currentIds: Set<number>): (T & { restore_id: number | null })[] {
    return before.map((s) =>
        s.id !== null && currentIds.has(s.id) ? { ...s, restore_id: null } : { ...s, id: null, restore_id: s.id },
    );
}

/**
 * Welche gewünschten alten ids ein wiederhergestellter Ort bekommen darf: nur freie ids, deren
 * Unterkunft in dieser Reise schon in die Kosten übernommen wurde (Ausgabe mit lodgingCid(id)).
 * Sonst bekäme der Ort eine neue id und dieselbe Unterkunft erschiene erneut als Vorschlag.
 * Andere ids vom Gerät werden nicht angenommen; ohne Übernahme genügt eine neue id.
 */
export function allowedRestoreIds(wanted: number[], existingStopIds: Set<number>, tripClientIds: Set<string>): Set<number> {
    return new Set(wanted.filter((id) => Number.isInteger(id) && id > 0 && !existingStopIds.has(id) && tripClientIds.has(lodgingCid(id))));
}

/** Gelöschte Ausgabe zum Wiederherstellen (alles außer der id, mit Aufteilung und client_id) */
export function restorePayload(e: Expense): string {
    const { id: _id, ...rest } = e;
    return JSON.stringify(rest);
}

const KINDS: ExpenseKind[] = ['expense', 'transfer'];
const MODES: SplitMode[] = ['equal', 'percent', 'amounts', 'shares'];
const CLIENT_ID = /^[0-9a-f-]{36}$/;

/** Prüft eine wiederherzustellende Ausgabe wie eine neue; known = Personen der Reise */
export function parseRestore(json: string, known: Set<number>): Omit<Expense, 'id'> | { error: string } {
    let x: Record<string, unknown>;
    try {
        x = JSON.parse(json);
    } catch {
        return { error: 'Ungültige Daten.' };
    }
    const shares = Array.isArray(x.shares)
        ? x.shares.map((s: { person_id?: unknown; value?: unknown }) => ({ person_id: Number(s.person_id), value: Number(s.value) }))
        : [];
    const e: Omit<Expense, 'id'> = {
        kind: x.kind as ExpenseKind,
        title: String(x.title ?? '').trim().slice(0, 120) || 'Ausgabe',
        amount_cents: Number(x.amount_cents),
        date: /^\d{4}-\d{2}-\d{2}$/.test(String(x.date)) ? String(x.date) : '',
        paid_by: Number(x.paid_by),
        split_mode: x.split_mode as SplitMode,
        shares,
        client_id: typeof x.client_id === 'string' && CLIENT_ID.test(x.client_id) ? x.client_id : null,
    };
    if (!KINDS.includes(e.kind) || !MODES.includes(e.split_mode)) return { error: 'Ungültige Daten.' };
    if (!known.has(e.paid_by) || shares.some((s) => !known.has(s.person_id))) {
        return { error: 'Eine beteiligte Person ist nicht mehr in der Reise.' };
    }
    const problem = validateExpense({ ...e, id: 0 });
    return problem ? { error: problem } : e;
}
