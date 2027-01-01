/**
 * Kostenrechner: Ausgaben aufteilen, Salden und Ausgleichszahlungen.
 * Alles in Cent (ganze Zahlen), damit die Summen immer aufgehen.
 */

/** Ein Nutzer der Reise (id = users.id) */
export interface Person {
    id: number;
    name: string;
    /** hat die Reise verlassen, kommt aber noch in Ausgaben vor */
    former?: boolean;
}

/**
 * equal   = gleich auf die Beteiligten
 * percent = in Prozent (value = Hundertstel Prozent, 3334 = 33,34 %; Summe = 10000)
 * amounts = feste Beträge (value = Cent je Person, Summe = Betrag)
 * shares  = nach Anteilen (value = Gewicht, z.B. 2:1); nur noch für ältere Ausgaben
 */
export type SplitMode = 'equal' | 'percent' | 'amounts' | 'shares';

/** 100 % in Hundertstel Prozent */
export const FULL_PERCENT = 10000;

/** expense = Ausgabe, transfer = Rückzahlung von paid_by an die eine Person in shares */
export type ExpenseKind = 'expense' | 'transfer';

export interface ExpenseShare {
    person_id: number;
    value: number;
}

export interface Expense {
    id: number;
    title: string;
    amount_cents: number;
    date: string; // "2026-07-14" oder ''
    paid_by: number;
    split_mode: SplitMode;
    kind: ExpenseKind;
    shares: ExpenseShare[];
    /** auf dem Gerät erzeugte ID (neue Ausgaben); bei übernommenen Unterkünften fest je Ort */
    client_id?: string | null;
}

export interface Balance {
    person_id: number;
    name: string;
    /** selbst ausgelegt (ohne Rückzahlungen) */
    paid: number;
    /** eigener Anteil an den Ausgaben */
    owed: number;
    /** > 0: bekommt Geld, < 0: schuldet Geld */
    balance: number;
}

export interface Transfer {
    from: number;
    to: number;
    cents: number;
}

/** Anteil je Person in Cent. Die Summe ist immer genau amount_cents. */
export function shareCents(e: Expense): Map<number, number> {
    const out = new Map<number, number>();
    if (e.split_mode === 'amounts') {
        for (const s of e.shares) if (s.value > 0) out.set(s.person_id, Math.round(s.value));
        return out;
    }
    const parts = e.shares.filter((s) => (e.split_mode === 'equal' ? true : s.value > 0));
    const cents = apportion(e.amount_cents, parts.map((s) => (e.split_mode === 'equal' ? 1 : s.value)), Math.abs(e.id));
    parts.forEach((s, i) => out.set(s.person_id, cents[i]));
    return out;
}

/** Anteil je Person in Hundertstel Prozent (Summe 10000), z.B. für die Anzeige */
export function sharePercents(e: Expense): Map<number, number> {
    const out = new Map<number, number>();
    const parts = e.shares.filter((s) => (e.split_mode === 'equal' ? true : s.value > 0));
    const pct = e.split_mode === 'percent'
        ? parts.map((s) => s.value)
        : apportion(FULL_PERCENT, parts.map((s) => (e.split_mode === 'equal' ? 1 : s.value)), 0);
    parts.forEach((s, i) => out.set(s.person_id, pct[i]));
    return out;
}

/** 100 % gleichmäßig auf n Personen, z.B. [3334, 3333, 3333] */
export function evenPercents(n: number): number[] {
    return apportion(FULL_PERCENT, new Array(n).fill(1), 0);
}

/**
 * total im Verhältnis der Gewichte aufteilen, in ganzen Einheiten mit genauer Summe:
 * abrunden, dann die restlichen Einheiten nach größtem Rest verteilen (Hamilton-Verfahren).
 * Bei Gleichstand rotiert der Startpunkt mit rotate (z.B. der id der Ausgabe), damit nicht
 * immer dieselbe Person den Extra-Cent zahlt.
 */
function apportion(total: number, weights: number[], rotate: number): number[] {
    const n = weights.length;
    const sum = weights.reduce((a, w) => a + w, 0);
    if (!n || sum <= 0) return new Array(n).fill(0);
    const exact = weights.map((w) => (total * w) / sum);
    const base = exact.map(Math.floor);
    let rest = total - base.reduce((a, c) => a + c, 0);
    const offset = rotate % n;
    const order = weights
        .map((_, i) => i)
        .sort((a, b) => (exact[b] - base[b]) - (exact[a] - base[a]) || ((a - offset + n) % n) - ((b - offset + n) % n));
    for (const i of order) {
        if (rest <= 0) break;
        base[i]++;
        rest--;
    }
    return base;
}

/** Fehlertext oder null, wenn die Ausgabe in Ordnung ist. */
export function validateExpense(e: Expense): string | null {
    if (!Number.isInteger(e.amount_cents) || e.amount_cents <= 0) return 'Der Betrag muss größer als 0 sein.';
    const active = e.shares.filter((s) => (e.split_mode === 'equal' ? true : s.value > 0));
    if (!active.length) return 'Mindestens eine Person muss beteiligt sein.';
    if (e.split_mode === 'percent') {
        const sum = active.reduce((a, s) => a + s.value, 0);
        if (sum !== FULL_PERCENT) return `Die Prozente ergeben ${fmtPercent(sum)} statt 100 %.`;
    }
    if (e.split_mode === 'amounts') {
        const sum = active.reduce((a, s) => a + s.value, 0);
        if (sum !== e.amount_cents) {
            const diff = e.amount_cents - sum;
            return `Die Beträge ergeben ${fmtCents(sum)} statt ${fmtCents(e.amount_cents)} `
                + `(${fmtCents(Math.abs(diff))} ${diff > 0 ? 'fehlen' : 'zu viel'}).`;
        }
    }
    return null;
}

/** Saldo je Person, in der Reihenfolge von people. */
export function balances(people: Person[], expenses: Expense[]): Balance[] {
    const map = new Map<number, Balance>(people.map((p) => [p.id, { person_id: p.id, name: p.name, paid: 0, owed: 0, balance: 0 }]));
    for (const e of expenses) {
        const payer = map.get(e.paid_by);
        if (e.kind === 'expense' && payer) payer.paid += e.amount_cents;
        if (payer) payer.balance += e.amount_cents;
        for (const [id, cents] of shareCents(e)) {
            const b = map.get(id);
            if (!b) continue;
            if (e.kind === 'expense') b.owed += cents;
            b.balance -= cents;
        }
    }
    return [...map.values()];
}

/**
 * Wenige Ausgleichszahlungen: immer der größte Schuldner zahlt an den größten Gläubiger.
 * Ergibt höchstens n-1 Zahlungen.
 */
export function settle(bal: Balance[]): Transfer[] {
    const debtors = bal.filter((b) => b.balance < 0).map((b) => ({ id: b.person_id, left: -b.balance }));
    const creditors = bal.filter((b) => b.balance > 0).map((b) => ({ id: b.person_id, left: b.balance }));
    const out: Transfer[] = [];
    const byLeft = (a: { left: number }, b: { left: number }) => b.left - a.left;
    while (debtors.length && creditors.length) {
        debtors.sort(byLeft);
        creditors.sort(byLeft);
        const d = debtors[0], c = creditors[0];
        const cents = Math.min(d.left, c.left);
        out.push({ from: d.id, to: c.id, cents });
        d.left -= cents;
        c.left -= cents;
        if (!d.left) debtors.shift();
        if (!c.left) creditors.shift();
    }
    return out;
}

/** "12,50", "1.234,56", "3.99", "50 €" -> Cent; null bei ungültiger Eingabe */
export function parseEuro(input: string): number | null {
    const s = input.replace(/[€\s]/g, '');
    let norm: string;
    if (/^\d{1,3}(\.\d{3})*(,\d{1,2})?$/.test(s) || /^\d+(,\d{1,2})?$/.test(s)) {
        norm = s.replace(/\./g, '').replace(',', '.');
    } else if (/^\d+(\.\d{1,2})?$/.test(s)) {
        norm = s;
    } else {
        return null;
    }
    const cents = Math.round(Number(norm) * 100);
    return Number.isFinite(cents) ? cents : null;
}

/** "33,34", "70", "12.5" -> Hundertstel Prozent; null bei ungültiger Eingabe oder über 100 % */
export function parsePercent(input: string): number | null {
    const s = input.replace(/[%\s]/g, '').replace(',', '.');
    if (!/^\d{1,3}(\.\d{1,2})?$/.test(s)) return null;
    const v = Math.round(Number(s) * 100);
    return v <= FULL_PERCENT ? v : null;
}

/** 3334 -> "33,34 %" */
export function fmtPercent(hundredths: number): string {
    return `${(hundredths / 100).toLocaleString('de-DE', { maximumFractionDigits: 2 })} %`;
}

/** 3334 -> "33,34", 7000 -> "70" (für Eingabefelder) */
export function percentToInput(hundredths: number): string {
    return (hundredths / 100).toLocaleString('de-DE', { maximumFractionDigits: 2, useGrouping: false });
}

export function fmtCents(cents: number): string {
    return (cents / 100).toLocaleString('de-DE', { style: 'currency', currency: 'EUR' });
}

/** Cent als Eingabetext, z.B. 1250 -> "12,50" */
export function centsToInput(cents: number): string {
    return (cents / 100).toFixed(2).replace('.', ',');
}

/**
 * Für wen eine Ausgabe ist, in Worten: "alle" (alle Mitglieder der Reise), Namen, bei Prozent mit
 * Anteil, bei festen Beträgen mit Hinweis. people: Personen der Reise (ehemalige mit former).
 */
export function splitLabel(e: Expense, people: Person[]): string {
    const nameOf = (id: number) => people.find((p) => p.id === id)?.name ?? '?';
    const members = people.filter((p) => !p.former);
    if (e.split_mode === 'shares' || e.split_mode === 'percent') {
        const pct = sharePercents(e);
        return e.shares.map((s) => `${nameOf(s.person_id)} ${fmtPercent(pct.get(s.person_id) ?? 0)}`).join(', ');
    }
    const all = members.length > 1 && e.shares.length === members.length && members.every((p) => e.shares.some((s) => s.person_id === p.id));
    const forWhom = all ? 'alle' : e.shares.map((s) => nameOf(s.person_id)).join(', ');
    return e.split_mode === 'amounts' ? `${forWhom}, feste Beträge` : forWhom;
}
/** Sortierung der Ausgabenliste */
export type ExpenseSort = 'date' | 'added' | 'paid_by' | 'amount';
export const EXPENSE_SORTS: { key: ExpenseSort; label: string }[] = [
    { key: 'date', label: 'Datum' },
    { key: 'added', label: 'Hinzugefügt' },
    { key: 'paid_by', label: 'Ausgelegt von' },
    { key: 'amount', label: 'Betrag' },
];
export const isExpenseSort = (s: unknown): s is ExpenseSort => EXPENSE_SORTS.some((x) => x.key === s);

/**
 * Sortiert eine Kopie der Ausgaben. desc = absteigend (neueste/größte zuerst; bei „Ausgelegt von“ Z–A).
 * Ausgaben ohne Datum stehen bei „Datum“ immer am Ende. Gleichstand: neueste Ausgabe (höchste id) zuerst.
 * „Hinzugefügt“ geht über die id: sie wird beim Anlegen fortlaufend vergeben.
 */
export function sortExpenses(list: Expense[], by: ExpenseSort, desc: boolean, nameOf: (id: number) => string): Expense[] {
    const dir = desc ? -1 : 1;
    const cmp = (a: Expense, b: Expense): number => {
        if (by === 'date') {
            if (!a.date !== !b.date) return a.date ? -1 : 1;
            return dir * a.date.localeCompare(b.date);
        }
        if (by === 'amount') return dir * (a.amount_cents - b.amount_cents);
        if (by === 'paid_by') return dir * nameOf(a.paid_by).localeCompare(nameOf(b.paid_by), 'de', { sensitivity: 'base' });
        return dir * (a.id - b.id);
    };
    return [...list].sort((a, b) => cmp(a, b) || b.id - a.id);
}
