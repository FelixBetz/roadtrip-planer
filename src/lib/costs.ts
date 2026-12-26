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
 * shares  = nach Anteilen (value = Gewicht, z.B. 2:1)
 * amounts = feste Beträge (value = Cent je Person, Summe = Betrag)
 */
export type SplitMode = 'equal' | 'shares' | 'amounts';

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
    if (!parts.length) return out;
    const weights = parts.map((s) => (e.split_mode === 'equal' ? 1 : s.value));
    const total = weights.reduce((a, w) => a + w, 0);

    // Abrunden, dann die restlichen Cent nach größtem Rest verteilen (Hamilton-Verfahren).
    // Bei Gleichstand rotiert der Startpunkt mit der id der Ausgabe, damit nicht immer
    // dieselbe Person den Extra-Cent zahlt.
    const exact = weights.map((w) => (e.amount_cents * w) / total);
    const base = exact.map(Math.floor);
    let rest = e.amount_cents - base.reduce((a, c) => a + c, 0);
    const n = parts.length;
    const offset = Math.abs(e.id) % n;
    const order = parts
        .map((_, i) => i)
        .sort((a, b) => (exact[b] - base[b]) - (exact[a] - base[a]) || ((a - offset + n) % n) - ((b - offset + n) % n));
    for (const i of order) {
        if (rest <= 0) break;
        base[i]++;
        rest--;
    }
    parts.forEach((s, i) => out.set(s.person_id, base[i]));
    return out;
}

/** Fehlertext oder null, wenn die Ausgabe in Ordnung ist. */
export function validateExpense(e: Expense): string | null {
    if (!Number.isInteger(e.amount_cents) || e.amount_cents <= 0) return 'Der Betrag muss größer als 0 sein.';
    const active = e.shares.filter((s) => (e.split_mode === 'equal' ? true : s.value > 0));
    if (!active.length) return 'Mindestens eine Person muss beteiligt sein.';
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

export function fmtCents(cents: number): string {
    return (cents / 100).toLocaleString('de-DE', { style: 'currency', currency: 'EUR' });
}

/** Cent als Eingabetext, z.B. 1250 -> "12,50" */
export function centsToInput(cents: number): string {
    return (cents / 100).toFixed(2).replace('.', ',');
}
