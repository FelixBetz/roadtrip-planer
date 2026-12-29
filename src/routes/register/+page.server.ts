import { fail, redirect } from '@sveltejs/kit';
import { getUserByUsername, createUser } from '$lib/db.js';
import { hashPassword, startSession } from '$lib/auth.js';
import { REGISTER_IP, lockedUntil, safeNext } from '$lib/security.js';
import { addAttempt, getAttempts } from '$lib/server/accounts.js';
import type { Actions, PageServerLoad } from './$types.js';

export const load: PageServerLoad = ({ locals, url }) => {
    if (locals.user) redirect(303, safeNext(url.searchParams.get('next')));
};

export const actions: Actions = {
    default: async ({ request, cookies, url, getClientAddress }) => {
        const data = await request.formData();
        const username = String(data.get('username') ?? '').trim();
        const password = String(data.get('password') ?? '');
        const passwordConfirm = String(data.get('passwordConfirm') ?? '');

        if (!username || !password) {
            return fail(400, { error: 'Bitte alle Felder ausfüllen.' });
        }
        if (username.length < 3 || username.length > 32) {
            return fail(400, { error: 'Benutzername muss 3–32 Zeichen lang sein.' });
        }
        if (password.length < 8) {
            return fail(400, { error: 'Passwort muss mindestens 8 Zeichen lang sein.' });
        }
        if (password !== passwordConfirm) {
            return fail(400, { error: 'Passwörter stimmen nicht überein.' });
        }

        // Bremse je Adresse: zählt jeden Versuch, auch mit vergebenem Namen (sonst ließen sich
        // hier beliebig viele Namen auf ihre Existenz prüfen)
        const ipKey = `register-ip:${getClientAddress()}`;
        const until = lockedUntil(await getAttempts(ipKey, REGISTER_IP.windowMs), new Date(), REGISTER_IP);
        if (until) {
            return fail(429, { error: 'Von hier wurden in der letzten Stunde schon mehrere Konten angelegt.', until: until.toISOString() });
        }
        await addAttempt(ipKey);

        const existing = await getUserByUsername(username);
        if (existing) {
            return fail(409, { error: 'Benutzername bereits vergeben.' });
        }

        const hash = await hashPassword(password);
        const user = await createUser(username, hash);
        const token = await startSession(user.id);

        cookies.set('auth_token', token, {
            path: '/',
            httpOnly: true,
            sameSite: 'lax',
            maxAge: 60 * 60 * 24 * 30,
        });

        redirect(303, safeNext(url.searchParams.get('next')));
    },
};
