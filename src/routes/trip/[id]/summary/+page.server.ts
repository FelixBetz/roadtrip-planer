import { requireTrip, loadTripState } from '$lib/server/trip.js';
import { getCostPeople, getExpenses } from '$lib/db.js';
import type { PageServerLoad } from './$types.js';

export const load: PageServerLoad = async ({ locals, params }) => {
    const trip = await requireTrip(locals.user, params.id);
    // Kosten nur zum Mitdrucken (Auswahl beim Drucken)
    const [state, people, expenses] = await Promise.all([loadTripState(trip), getCostPeople(trip.id), getExpenses(trip.id)]);
    return { me: locals.user!.id, ...state, people, expenses };
};
