import { fail } from '@sveltejs/kit';
import { requireTrip } from '$lib/server/trip.js';
import { getCostPeople, getExpenses, createExpense, updateExpense, deleteExpense, getExpenseCreator, getAllStops, getBookings } from '$lib/db.js';
import { parseEuro, parsePercent, validateExpense, type Expense, type ExpenseShare, type SplitMode } from '$lib/costs.js';
import { parseRestore } from '$lib/undo.js';
import type { Actions, PageServerLoad } from './$types.js';

const MAX_EXPENSES = 1000;
const MAX_CENTS = 100_000_000; // 1 Mio. €
const CLIENT_ID = /^[0-9a-f-]{36}$/;

export const load: PageServerLoad = async ({ locals, params }) => {
    const trip = await requireTrip(locals.user, params.id);
    const [people, expenses, stops, bookings] = await Promise.all([
        getCostPeople(trip.id), getExpenses(trip.id), getAllStops(trip.id), getBookings(trip.id),
    ]);
    return { trip, people, expenses, stops, bookings, me: locals.user!.id };
};

const text = (f: FormData, key: string, max: number) => String(f.get(key) ?? '').trim().slice(0, max);
const intOf = (f: FormData, key: string) => parseInt(String(f.get(key) ?? ''), 10);

export const actions: Actions = {
    saveExpense: async ({ locals, params, request }) => {
        const trip = await requireTrip(locals.user, params.id);
        const f = await request.formData();
        // Nur Nutzer der Reise; ehemalige Mitglieder dürfen in bestehenden Ausgaben bleiben
        const people = await getCostPeople(trip.id);
        const known = new Set(people.map((p) => p.id));

        const amount = parseEuro(String(f.get('amount') ?? ''));
        if (amount === null || amount > MAX_CENTS) return fail(400, { error: 'Bitte einen gültigen Betrag eingeben, z.B. 12,50.' });
        const paidBy = intOf(f, 'paid_by');
        if (!known.has(paidBy)) return fail(400, { error: 'Bitte auswählen, wer ausgelegt hat.' });
        const mode = String(f.get('split_mode')) as SplitMode;
        //  return fail(400, { error: 'Unbekannte Aufteilung.' });

        const shares: ExpenseShare[] = [];
        for (const p of people) {
            if (f.get(`in_${p.id}`) !== 'on') continue;
            let value = 1;
            if (mode === 'percent') value = parsePercent(String(f.get(`p_${p.id}`) ?? '') || '0') ?? -1;
            if (mode === 'amounts') value = parseEuro(String(f.get(`a_${p.id}`) ?? '') || '0') ?? -1;
            if (value < 0) return fail(400, { error: mode === 'percent' ? `Ungültige Prozentangabe bei ${p.name}.` : `Ungültiger Betrag bei ${p.name}.` });
            if (value > 0) shares.push({ person_id: p.id, value });
        }

        const date = String(f.get('date') ?? '');
        const e: Omit<Expense, 'id'> = {
            kind: 'expense',
            title: text(f, 'title', 120) || 'Ausgabe',
            amount_cents: amount,
            date: /^\d{4}-\d{2}-\d{2}$/.test(date) ? date : '',
            paid_by: paidBy,
            split_mode: mode,
            shares,
        };
        const problem = validateExpense({ ...e, id: 0 });
        if (problem) return fail(400, { error: problem });

        const id = intOf(f, 'id');
        if (id) {
            if (!(await updateExpense(trip.id, id, e))) return fail(404, { error: 'Diese Ausgabe wurde inzwischen gelöscht.' });
        } else {
            if ((await getExpenses(trip.id)).length >= MAX_EXPENSES) return fail(400, { error: 'Zu viele Ausgaben.' });
            // ID vom Gerät: doppelt gesendet (Antwort verloren, zwei Tabs) wird nur einmal angelegt
            const cid = CLIENT_ID.test(String(f.get('cid'))) ? String(f.get('cid')) : null;
            if (!(await createExpense(trip.id, e, locals.user!.id, cid)) && cid) {
                // Gab es schon: eigene Wiederholung ist in Ordnung, sonst hat jemand anderes übernommen
                const other = await getExpenseCreator(trip.id, cid);
                if (other && other.created_by !== locals.user!.id) {
                    return fail(409, { error: `Wurde schon von ${other.username ?? 'jemand anderem'} übernommen.` });
                }
            }
        }
        return { saved: true };
    },

    deleteExpense: async ({ locals, params, request }) => {
        const trip = await requireTrip(locals.user, params.id);
        const f = await request.formData();
        await deleteExpense(trip.id, intOf(f, 'id'));
    },

    /** Rückgängig nach dem Löschen: dieselbe Ausgabe wieder anlegen (mit Aufteilung und client_id) */
    restoreExpense: async ({ locals, params, request }) => {
        const trip = await requireTrip(locals.user, params.id);
        const f = await request.formData();
        const known = new Set((await getCostPeople(trip.id)).map((p) => p.id));
        const e = parseRestore(String(f.get('expense') ?? ''), known);
        if ('error' in e) return fail(400, { error: `Wiederherstellen nicht möglich: ${e.error}` });
        if (e.amount_cents > MAX_CENTS) return fail(400, { error: 'Ungültiger Betrag.' });
        const { client_id, ...rest } = e;
        await createExpense(trip.id, rest, locals.user!.id, client_id ?? null);
        return { saved: true };
    },

    /** Ausgleichszahlung als erledigt eintragen: from hat to den Betrag gegeben */
    settle: async ({ locals, params, request }) => {
        const trip = await requireTrip(locals.user, params.id);
        const f = await request.formData();
        const known = new Set((await getCostPeople(trip.id)).map((p) => p.id));
        const from = intOf(f, 'from'), to = intOf(f, 'to'), cents = intOf(f, 'cents');
        if (!known.has(from) || !known.has(to) || from === to || !(cents > 0 && cents <= MAX_CENTS)) {
            return fail(400, { error: 'Ungültige Zahlung.' });
        }
        await createExpense(trip.id, {
            kind: 'transfer', title: 'Ausgleich', amount_cents: cents,
            // Datum kommt vom Browser (Ortszeit); der Server rechnet in UTC
            date: /^\d{4}-\d{2}-\d{2}$/.test(String(f.get('date'))) ? String(f.get('date')) : new Date().toISOString().slice(0, 10),
            paid_by: from, split_mode: 'amounts',
            shares: [{ person_id: to, value: cents }],
        }, locals.user!.id, CLIENT_ID.test(String(f.get('cid'))) ? String(f.get('cid')) : null);
    },
};
