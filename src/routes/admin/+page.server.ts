import { error, fail } from '@sveltejs/kit';
import { env } from '$env/dynamic/private';
import { hashPassword } from '$lib/auth.js';
import { isAdmin, tempPassword } from '$lib/security.js';
import { endSessions, listUsers, setPassword } from '$lib/server/accounts.js';
import type { User } from '$lib/types.js';
import type { Actions, PageServerLoad } from './$types.js';

/** Für alle anderen gibt es die Seite nicht (404 statt 403: verrät nicht, dass es sie gibt). */
function requireAdmin(user: User | null): User {
    if (!user || !isAdmin(user.username, env.ADMIN_USERNAMES)) error(404, 'Not Found');
    return user;
}

export const load: PageServerLoad = async ({ locals }) => {
    const me = requireAdmin(locals.user);
    return { me: me.id, users: await listUsers() };
};

export const actions: Actions = {
    /** Vorläufiges Passwort: beendet alle Sitzungen des Nutzers; beim nächsten Login muss er ein eigenes wählen. */
    reset: async ({ locals, request }) => {
        requireAdmin(locals.user);
        const data = await request.formData();
        const id = Number(data.get('user'));
        const target = (await listUsers()).find((u) => u.id === id);
        if (!target) return fail(404, { error: 'Diesen Nutzer gibt es nicht (mehr).' });

        const password = tempPassword();
        await setPassword(target.id, await hashPassword(password), true);
        await endSessions(target.id, null);
        // Nur in dieser Antwort zu sehen, nirgends gespeichert
        return { reset: { username: target.username, password } };
    },
};
