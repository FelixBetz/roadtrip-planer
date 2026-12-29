/**
 * Ausgaben schneller eintragen: Vorschläge für Wofür und „wie beim letzten Mal“ (wer ausgelegt hat,
 * wer beteiligt ist, Aufteilung). Die Vorschläge stehen sichtbar im Formular und lassen sich ändern.
 */
import { sharePercents, type Expense, type SplitMode } from './costs.js';

/** Häufige Ausgaben unterwegs: ein Tipp setzt „Wofür“ */
export const QUICK_TITLES: { icon: string; title: string }[] = [
    { icon: '⛽', title: 'Tanken' },
    { icon: '🔌', title: 'Laden' },
    { icon: '🍽️', title: 'Essen' },
    { icon: '🛒', title: 'Einkauf' },
    { icon: '🅿️', title: 'Parken' },
    { icon: '🎟️', title: 'Eintritt' },
];

export interface SplitSuggestion {
    /** null: die Person von damals ist nicht mehr in der Reise (dann bleibt die übliche Vorauswahl) */
    paid_by: number | null;
    split_mode: Extract<SplitMode, 'equal' | 'percent'>;
    /** Beteiligte */
    in: number[];
    /** Prozent in Hundertstel je Person, nur bei split_mode 'percent' */
    pct: Map<number, number> | null;
}

/**
 * Aufteilung der neuesten Ausgabe (keine Ausgleichszahlung) als Vorschlag. Feste Beträge passen
 * nicht zu einem neuen Betrag, dann gleich aufgeteilt unter denselben Personen; ebenso Prozent,
 * wenn jemand davon nicht mehr in der Reise ist. members = ids der aktuellen Mitglieder.
 */
export function lastSplit(expenses: Expense[], members: number[]): SplitSuggestion | null {
    const last = expenses.filter((e) => e.kind === 'expense').reduce<Expense | null>((a, e) => (!a || e.id > a.id ? e : a), null);
    if (!last) return null;
    const known = new Set(members);
    const ids = last.shares.map((s) => s.person_id);
    const inTrip = ids.filter((id) => known.has(id));
    if (!inTrip.length) return null;
    const paid_by = known.has(last.paid_by) ? last.paid_by : null;
    const percent = (last.split_mode === 'percent' || last.split_mode === 'shares') && inTrip.length === ids.length;
    return percent
        ? { paid_by, split_mode: 'percent', in: inTrip, pct: sharePercents(last) }
        : { paid_by, split_mode: 'equal', in: inTrip, pct: null };
}
