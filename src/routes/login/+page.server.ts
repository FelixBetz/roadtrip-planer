import { fail, redirect } from '@sveltejs/kit';
import { getUserByUsername } from '$lib/db.js';
import { verifyPassword, verifyNobody, startSession } from '$lib/auth.js';
import { LOGIN_IP, LOGIN_USER, lockedUntil, safeNext } from '$lib/security.js';
import { addAttempt, clearAttempts, getAttempts } from '$lib/server/accounts.js';
import type { Actions, PageServerLoad } from './$types.js';

export const load: PageServerLoad = ({ locals, url }) => {
    if (locals.user) redirect(303, safeNext(url.searchParams.get('next')));
};

/** Gesperrt bis wann (Benutzername oder Adresse), oder null */
async function lock(userKey: string, ipKey: string): Promise<Date | null> {
    const now = new Date();
    const [u, ip] = await Promise.all([getAttempts(userKey, LOGIN_USER.windowMs), getAttempts(ipKey, LOGIN_IP.windowMs)]);
    const until = [lockedUntil(u, now, LOGIN_USER), lockedUntil(ip, now, LOGIN_IP)].filter((d) => d !== null);
    return until.length ? new Date(Math.max(...until.map((d) => d.getTime()))) : null;
}

// Die Uhrzeit formatiert die Seite im Browser (der Server läuft in UTC)
const locked = (until: Date) => fail(429, { error: 'Zu viele falsche Versuche.', until: until.toISOString() });

export const actions: Actions = {
    default: async ({ request, cookies, url, getClientAddress }) => {
        const data = await request.formData();
        const username = String(data.get('username') ?? '').trim();
        const password = String(data.get('password') ?? '');

        if (!username || !password) {
            return fail(400, { error: 'Bitte alle Felder ausfüllen.' });
        }

        // Gezählt wird auch für Namen, die es nicht gibt: die Antwort verrät nicht, ob es ihn gibt
        const userKey = `login-user:${username.toLowerCase()}`;
        const ipKey = `login-ip:${getClientAddress()}`;
        const before = await lock(userKey, ipKey);
        if (before) return locked(before);

        const user = await getUserByUsername(username);
        const valid = user ? await verifyPassword(password, user.password_hash) : await verifyNobody(password);
        if (!user || !valid) {
            await addAttempt(userKey, ipKey);
            const after = await lock(userKey, ipKey);
            if (after) return locked(after);
            return fail(401, { error: 'Benutzername oder Passwort stimmt nicht.' });
        }

        await clearAttempts(userKey);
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
