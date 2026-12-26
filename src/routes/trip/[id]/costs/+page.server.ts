import { fail } from '@sveltejs/kit';
import { requireTrip } from '$lib/server/trip.js';
import {
    getPeople, addPerson, renamePerson, removePerson,
    getExpenses, createExpense, updateExpense, deleteExpense,
} from '$lib/db.js';
import { parseEuro, validateExpense, type Expense, type ExpenseShare, type SplitMode } from '$lib/costs.js';
import type { Actions, PageServerLoad } from './$types.js';

const MAX_PEOPLE = 30;
const MAX_EXPENSES = 1000;
const MAX_CENTS = 100_000_000; // 1 Mio. €

export const load: PageServerLoad = async ({ locals, params }) => {
    const trip = await requireTrip(locals.user, params.id);
    const [people, expenses] = await Promise.all([getPeople(trip.id), getExpenses(trip.id)]);
    return { trip, people, expenses };
};

const text = (f: FormData, key: string, max: number) => String(f.get(key) ?? '').trim().slice(0, max);
const intOf = (f: FormData, key: string) => parseInt(String(f.get(key) ?? ''), 10);

export const actions: Actions = {
    addPerson: async ({ locals, params, request }) => {
        const trip = await requireTrip(locals.user, params.id);
        const f = await request.formData();
        const name = text(f, 'name', 60);
        if (!name) return fail(400, { error: 'Name fehlt.' });
        const people = await getPeople(trip.id);
        if (people.length >= MAX_PEOPLE) return fail(400, { error: `Maximal ${MAX_PEOPLE} Personen.` });
        if (people.some((p) => p.name.toLowerCase() === name.toLowerCase())) return fail(400, { error: `„${name}“ gibt es schon.` });
        await addPerson(trip.id, name);
    },

    renamePerson: async ({ locals, params, request }) => {
        const trip = await requireTrip(locals.user, params.id);
        const f = await request.formData();
        const name = text(f, 'name', 60);
        if (!name) return fail(400, { error: 'Name fehlt.' });
        await renamePerson(trip.id, intOf(f, 'id'), name);
    },

    removePerson: async ({ locals, params, request }) => {
        const trip = await requireTrip(locals.user, params.id);
        const f = await request.formData();
        if (!(await removePerson(trip.id, intOf(f, 'id')))) {
            return fail(400, { error: 'Die Person kommt noch in Ausgaben vor. Erst diese ändern oder löschen.' });
        }
    },

    saveExpense: async ({ locals, params, request }) => {
        const trip = await requireTrip(locals.user, params.id);
        const f = await request.formData();
        const people = await getPeople(trip.id);
        const known = new Set(people.map((p) => p.id));

        const amount = parseEuro(String(f.get('amount') ?? ''));
        if (amount === null || amount > MAX_CENTS) return fail(400, { error: 'Bitte einen gültigen Betrag eingeben, z.B. 12,50.' });
        const paidBy = intOf(f, 'paid_by');
        if (!known.has(paidBy)) return fail(400, { error: 'Bitte auswählen, wer ausgelegt hat.' });
        const mode = String(f.get('split_mode')) as SplitMode;
        if (!['equal', 'shares', 'amounts'].includes(mode)) return fail(400, { error: 'Unbekannte Aufteilung.' });

        const shares: ExpenseShare[] = [];
        for (const p of people) {
            if (f.get(`in_${p.id}`) !== 'on') continue;
            let value = 1;
            if (mode === 'shares') value = Math.min(1000, Math.max(0, intOf(f, `w_${p.id}`) || 0));
            if (mode === 'amounts') value = parseEuro(String(f.get(`a_${p.id}`) ?? '') || '0') ?? -1;
            if (value < 0) return fail(400, { error: `Ungültiger Betrag bei ${p.name}.` });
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
            await createExpense(trip.id, e, locals.user!.id);
        }
        return { saved: true };
    },

    deleteExpense: async ({ locals, params, request }) => {
        const trip = await requireTrip(locals.user, params.id);
        const f = await request.formData();
        await deleteExpense(trip.id, intOf(f, 'id'));
    },

    /** Ausgleichszahlung als erledigt eintragen: from hat to den Betrag gegeben */
    settle: async ({ locals, params, request }) => {
        const trip = await requireTrip(locals.user, params.id);
        const f = await request.formData();
        const known = new Set((await getPeople(trip.id)).map((p) => p.id));
        const from = intOf(f, 'from'), to = intOf(f, 'to'), cents = intOf(f, 'cents');
        if (!known.has(from) || !known.has(to) || from === to || !(cents > 0 && cents <= MAX_CENTS)) {
            return fail(400, { error: 'Ungültige Zahlung.' });
        }
        await createExpense(trip.id, {
            kind: 'transfer', title: 'Ausgleich', amount_cents: cents,
            date: new Date().toISOString().slice(0, 10), paid_by: from, split_mode: 'amounts',
            shares: [{ person_id: to, value: cents }],
        }, locals.user!.id);
    },
};
