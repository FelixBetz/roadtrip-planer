import { getSnapshots, snapshotsReady } from '$lib/db.js';
import { requireTrip, loadTripState } from '$lib/server/trip.js';
import type { PageServerLoad } from './$types.js';

export const load: PageServerLoad = async ({ locals, params }) => {
    const trip = await requireTrip(locals.user, params.id);
    const snapshotsOn = await snapshotsReady();
    const [state, snapshots] = await Promise.all([loadTripState(trip), snapshotsOn ? getSnapshots(trip.id) : Promise.resolve([])]);
    return { me: locals.user!.id, ...state, snapshotsOn, snapshots };
};
