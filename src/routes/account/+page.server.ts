import { fail, redirect } from '@sveltejs/kit';
import { env } from '$env/dynamic/private';
import { getUserTrips, deleteTrip } from '$lib/db.js';
import { hashPassword, verifyPassword } from '$lib/auth.js';
import { LOGIN_USER, deletionPlan, hashToken, isAdmin, lockedUntil, type TripFate } from '$lib/security.js';
import {
    addAttempt, clearAttempts, endSessions, getAttempts, getPasswordHash, ownedTrips, setPassword, transferAndDeleteUser, tripsWithExpenses,
} from '$lib/server/accounts.js';
import { pushPublicKey, pushReady } from '$lib/server/push.js';
import type { Actions, PageServerLoad } from './$types.js';

/** Ausgaben in Reisen, die bleiben, würden mit dem Konto verschwinden: dann nicht löschen. */
async function blockingTrips(userId: number, plan: TripFate[]) {
    const deleted = new Set(plan.filter((p) => p.action === 'delete').map((p) => p.trip_id));
    return (await tripsWithExpenses(userId)).filter((t) => !deleted.has(t.id));
}

export const load: PageServerLoad = async ({ locals }) => {
    const user = locals.user!;
    const [owned, all] = await Promise.all([ownedTrips(user.id), getUserTrips(user.id)]);
    const plan = deletionPlan(owned, {});
    return {
        user,
        mustChange: !!user.must_change_password,
        admin: isAdmin(user.username, env.ADMIN_USERNAMES),
        owned,
        plan,
        memberOf: all.filter((t) => t.user_id !== user.id).map((t) => ({ id: t.id, name: t.name, owner: t.owner_name })),
        blocking: await blockingTrips(user.id, plan),
        // Benachrichtigungen nur, wenn VAPID-Schlüssel gesetzt sind und die Tabelle da ist (setup-db)
        pushKey: (await pushReady()) ? pushPublicKey() : null,
    };
};

/** Prüft das aktuelle Passwort, mit derselben Sperre wie beim Anmelden. */
async function checkPassword(userId: number, username: string, password: string) {
    const key = `login-user:${username.toLowerCase()}`;
    const until = lockedUntil(await getAttempts(key, LOGIN_USER.windowMs), new Date(), LOGIN_USER);
    if (until) return { error: 'Zu viele falsche Versuche.', until: until.toISOString() };
    const hash = await getPasswordHash(userId);
    if (hash && (await verifyPassword(password, hash))) {
        await clearAttempts(key);
        return null;
    }
    await addAttempt(key);
    return { error: 'Das aktuelle Passwort stimmt nicht.' };
}

export const actions: Actions = {
    password: async ({ locals, request, cookies }) => {
        const user = locals.user!;
        const data = await request.formData();
        const current = String(data.get('current') ?? '');
        const next = String(data.get('password') ?? '');
        const confirm = String(data.get('passwordConfirm') ?? '');

        if (next.length < 8) return fail(400, { form: 'password', error: 'Das neue Passwort muss mindestens 8 Zeichen lang sein.' });
        if (next !== confirm) return fail(400, { form: 'password', error: 'Die neuen Passwörter stimmen nicht überein.' });
        if (next === current) return fail(400, { form: 'password', error: 'Bitte ein anderes als das bisherige Passwort wählen.' });
        const wrong = await checkPassword(user.id, user.username, current);
        if (wrong) return fail(wrong.until ? 429 : 400, { form: 'password', ...wrong });

        await setPassword(user.id, await hashPassword(next), false);
        // Andere Geräte abmelden, dieses bleibt angemeldet
        const token = cookies.get('auth_token');
        await endSessions(user.id, token ? hashToken(token) : null);
        if (user.must_change_password) redirect(303, '/');
        return { form: 'password', done: 'Passwort geändert. Andere Geräte sind jetzt abgemeldet.' };
    },

    delete: async ({ locals, request, cookies }) => {
        const user = locals.user!;
        const data = await request.formData();
        if (data.get('sure') !== 'on') return fail(400, { form: 'delete', error: 'Bitte bestätige, dass das Konto gelöscht werden soll.' });
        const wrong = await checkPassword(user.id, user.username, String(data.get('password') ?? ''));
        if (wrong) return fail(wrong.until ? 429 : 400, { form: 'delete', ...wrong });

        const choices: Record<number, number> = {};
        for (const [k, v] of data) {
            const m = /^to_(\d+)$/.exec(k);
            if (m) choices[Number(m[1])] = Number(v);
        }
        const plan = deletionPlan(await ownedTrips(user.id), choices);
        const blocking = await blockingTrips(user.id, plan);
        if (blocking.length) {
            return fail(409, { form: 'delete', error: `In ${blocking.map((t) => `„${t.name}“`).join(', ')} gibt es noch Ausgaben von dir.` });
        }

        // Reisen ohne Mitplaner über den üblichen Weg löschen (räumt auch ihre Dateien auf)
        for (const p of plan) if (p.action === 'delete') await deleteTrip(p.trip_id);
        await transferAndDeleteUser(
            user.id,
            plan.flatMap((p) => (p.action === 'transfer' ? [{ trip_id: p.trip_id, to: p.to }] : [])),
        );
        // Wie beim Abmelden: die Login-Seite löscht die gespeicherten Daten vom Gerät
        cookies.delete('auth_token', { path: '/' });
        redirect(303, '/login?deleted=1');
    },
};
