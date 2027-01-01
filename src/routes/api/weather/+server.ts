import { json, error } from '@sveltejs/kit';
import { forecast, WeatherError } from '$lib/server/weather.js';
import { MAX_PLACES, placeKey } from '$lib/weather.js';
import type { RequestHandler } from './$types.js';

/** Vorhersage für Orte. ?at=lat,lon;lat,lon … (höchstens MAX_PLACES) → { places: { "lat,lon": { Datum: Wetter } } } */
export const GET: RequestHandler = async ({ url, setHeaders }) => {
    const keys = [...new Set((url.searchParams.get('at') ?? '')
        .split(';')
        .map((p) => p.split(',').map(Number))
        .filter(([lat, lon]) => Number.isFinite(lat) && Number.isFinite(lon) && Math.abs(lat) <= 90 && Math.abs(lon) <= 180)
        .map(([lat, lon]) => placeKey(lat, lon)))];
    if (!keys.length) error(400, 'Orte fehlen.');
    if (keys.length > MAX_PLACES) error(400, `Höchstens ${MAX_PLACES} Orte.`);
    try {
        const places = await forecast(keys);
        setHeaders({ 'Cache-Control': 'private, max-age=1800' });
        return json({ places });
    } catch (e) {
        if (e instanceof WeatherError) error(e.status, e.message);
        throw e;
    }
};
