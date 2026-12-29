import { error, redirect, type Handle } from '@sveltejs/kit';
import { getAuthSession, getUserById } from '$lib/db.js';
import { hashToken } from '$lib/security.js';

const PUBLIC_PATHS = ['/login', '/register'];
// Mit vorläufigem Passwort vom Admin geht nur das: eigenes Passwort wählen oder abmelden
const MUST_CHANGE_PATHS = ['/account', '/logout'];

const under = (path: string, list: string[]) => list.some((p) => path === p || path.startsWith(p + '/'));

export const handle: Handle = async ({ event, resolve }) => {
    const token = event.cookies.get('auth_token');

    if (token) {
        const session = await getAuthSession(hashToken(token));
        if (session && new Date(session.expires_at) > new Date()) {
            event.locals.user = await getUserById(session.user_id);
        } else {
            event.cookies.delete('auth_token', { path: '/' });
            event.locals.user = null;
        }
    } else {
        event.locals.user = null;
    }

    const path = event.url.pathname;
    const isApi = path.startsWith('/api/');

    if (!event.locals.user && !under(path, PUBLIC_PATHS)) {
        // Nach dem Anmelden zurück zur aufgerufenen Seite (z.B. ein Einladungslink)
        const next = event.request.method === 'GET' && !isApi && path !== '/' ? `?next=${encodeURIComponent(path + event.url.search)}` : '';
        redirect(303, `/login${next}`);
    }

    if (event.locals.user?.must_change_password && !under(path, MUST_CHANGE_PATHS)) {
        if (isApi) error(403, 'Bitte zuerst ein eigenes Passwort wählen.');
        redirect(303, '/account');
    }

    return resolve(event);
};
