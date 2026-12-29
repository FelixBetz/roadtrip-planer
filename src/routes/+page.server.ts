import { redirect, fail } from '@sveltejs/kit';
import { getUserTrips, createTrip, deleteTrip, getTrip, removeTripMember, getAllStops } from '$lib/db.js';
import { tripRange, type TripRange } from '$lib/today.js';
import type { PageServerLoad, Actions } from './$types.js';

export const load: PageServerLoad = async ({ locals }) => {
	const user = locals.user!;
	const trips = await getUserTrips(user.id);
	// Zeitraum der Reisen mit Startdatum: das Gerät prüft mit seinem Datum, ob eine gerade läuft
	const ranges = (
		await Promise.all(
			trips.filter((t) => t.start_date).map(async (t) => {
				const r = tripRange(await getAllStops(t.id), t.start_date);
				return r ? { id: t.id, ...r } : null;
			}),
		)
	).filter((r): r is TripRange & { id: number } => r !== null);
	return { user, trips, ranges };
};

export const actions: Actions = {
	create: async ({ locals, request }) => {
		const user = locals.user!;
		const data = await request.formData();
		const name = String(data.get('name') ?? '').trim();
		const description = String(data.get('description') ?? '').trim();
		if (!name) return fail(400, { createError: 'Name erforderlich.' });
		const trip = await createTrip({ user_id: user.id, name, description });
		redirect(303, `/trip/${trip.id}`);
	},
	delete: async ({ locals, request }) => {
		const user = locals.user!;
		const data = await request.formData();
		const id = parseInt(String(data.get('id') ?? ''), 10);
		if (isNaN(id)) return fail(400, { deleteError: 'Invalid trip id.' });
		const trip = await getTrip(id);
		if (!trip || trip.user_id !== user.id) return fail(403, { deleteError: 'Nicht berechtigt.' });
		await deleteTrip(id);
		return { deleted: true };
	},
	/** Geteilte Reise aus der eigenen Liste entfernen (die Reise selbst bleibt beim Besitzer) */
	leave: async ({ locals, request }) => {
		const user = locals.user!;
		const data = await request.formData();
		const id = parseInt(String(data.get('id') ?? ''), 10);
		if (isNaN(id)) return fail(400, { deleteError: 'Invalid trip id.' });
		await removeTripMember(id, user.id);
		return { left: true };
	},
};
