/** Bilder zu Sehenswürdigkeiten: gemeinsame Prüfung der Routen unter …/sights/<id>/files */
import { error } from '@sveltejs/kit';
import { getSight, sightExtrasReady } from '$lib/db.js';
import type { Sight } from '$lib/types.js';

/** Die Sehenswürdigkeit dieser Reise; 503, solange die Datenbank noch kein Update hat (setup-db) */
export async function requireSight(tripId: number, param: string): Promise<Sight> {
    if (!(await sightExtrasReady())) error(503, 'Bilder zu Sehenswürdigkeiten brauchen ein Datenbank-Update (npm run setup-db).');
    const id = parseInt(param, 10);
    const sight = Number.isInteger(id) ? await getSight(tripId, id) : null;
    if (!sight) error(404, 'Diese Sehenswürdigkeit gibt es nicht mehr.');
    return sight;
}
