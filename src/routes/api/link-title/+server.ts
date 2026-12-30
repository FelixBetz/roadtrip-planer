import { json, error } from '@sveltejs/kit';
import { fetchLinkTitle } from '$lib/server/linkTitle.js';
import { url as normalizeUrl } from '$lib/lodging.js';
import type { RequestHandler } from './$types.js';

/** Titel einer Webseite für Link-Notizen: GET ?url=… → { title } (leer, wenn keiner zu finden ist). Nur angemeldet. */
export const GET: RequestHandler = async ({ locals, url }) => {
    if (!locals.user) error(401, 'Nicht angemeldet');
    const target = normalizeUrl(url.searchParams.get('url') ?? '');
    if (!target) error(400, 'Ungültige Adresse');
    return json({ title: await fetchLinkTitle(target) }, { headers: { 'cache-control': 'private, max-age=3600' } });
};
