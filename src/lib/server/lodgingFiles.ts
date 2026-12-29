/** Bestätigungen von Unterkünften: gemeinsame Prüfungen der Routen unter …/stops/<id>/files */
import { error } from '@sveltejs/kit';
import { getAllStops, lodgingFilesReady } from '$lib/db.js';
import type { Stop } from '$lib/types.js';

/** Das Etappenziel dieser Reise; 503, solange die Datenbank die Spalte stop_id noch nicht hat (setup-db) */
export async function requireLodgingStop(tripId: number, param: string): Promise<Stop> {
    if (!(await lodgingFilesReady())) error(503, 'Bestätigungen für Unterkünfte brauchen ein Datenbank-Update (npm run setup-db).');
    const id = parseInt(param, 10);
    const stop = Number.isInteger(id) ? (await getAllStops(tripId)).find((s) => s.id === id) : undefined;
    if (!stop || stop.kind !== 'stage') error(404, 'Diesen Ort gibt es nicht mehr.');
    return stop;
}
