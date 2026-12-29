/**
 * Auswahl beim Drucken: welche Teile (Tagesübersicht, Abrechnung, Ausgaben) und was je Tag.
 * Die Häkchen werden auf dem Gerät gemerkt, der Bereich der Tage nicht (der passt nur zu einer Reise).
 */

export const PRINT_KEY = 'roadtrip.print';

export type PrintPage = 'summary' | 'costs';

export interface PrintOptions {
    /** Tagesübersicht */
    days: boolean;
    /** erster und letzter Tag; null = offen */
    from: number | null;
    to: number | null;
    pois: boolean;
    lodging: boolean;
    /** Buchungsnummer und Telefon */
    contact: boolean;
    /** Preise der Unterkünfte und Maut */
    prices: boolean;
    notes: boolean;
    /** Kosten: Abrechnung mit Ausgleich */
    balance: boolean;
    /** Kosten: Liste aller Ausgaben */
    expenses: boolean;
}

const FLAGS = ['days', 'pois', 'lodging', 'contact', 'prices', 'notes', 'balance', 'expenses'] as const;

export function defaultPrint(page: PrintPage): PrintOptions {
    const days = page === 'summary';
    return { days, from: null, to: null, pois: true, lodging: true, contact: true, prices: true, notes: true, balance: !days, expenses: !days };
}

/** Gemerkte Auswahl lesen; nur bekannte Häkchen, der Rest wie die Vorauswahl der Seite */
export function parsePrint(json: string | null, page: PrintPage): PrintOptions {
    const o = defaultPrint(page);
    try {
        const x = JSON.parse(json ?? 'null');
        if (x && typeof x === 'object') for (const k of FLAGS) if (typeof x[k] === 'boolean') o[k] = x[k];
    } catch {
        // kaputt: Vorauswahl
    }
    return o;
}

/** Zum Merken: nur die Häkchen */
export function serializePrint(o: PrintOptions): string {
    return JSON.stringify(Object.fromEntries(FLAGS.map((k) => [k, o[k]])));
}

export const nothingChosen = (o: PrintOptions) => !o.days && !o.balance && !o.expenses;

export const dayChosen = (o: PrintOptions, dayNumber: number) =>
    (o.from === null || dayNumber >= o.from) && (o.to === null || dayNumber <= o.to);

/** Auf welcher Seite gedruckt wird: mit Tagen die Tagesübersicht (sie kann die Kosten mitdrucken) */
export const printTarget = (o: PrintOptions): PrintPage => (o.days ? 'summary' : 'costs');
