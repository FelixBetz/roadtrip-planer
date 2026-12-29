import { fail, redirect } from '@sveltejs/kit';
import { addTripMember, isTripMember } from '$lib/db.js';
import { hashToken, inviteActive } from '$lib/security.js';
import { findInvite } from '$lib/server/accounts.js';
import type { Actions, PageServerLoad } from './$types.js';

// Erst ein Klick macht zum Mitplaner: Messenger rufen Links für die Vorschau oft schon selbst auf.

async function valid(token: string) {
    const invite = await findInvite(hashToken(token));
    return invite && inviteActive(invite, new Date()) ? invite : null;
}

export const load: PageServerLoad = async ({ locals, params }) => {
    const user = locals.user!;
    const invite = await valid(params.token);
    if (!invite) return { invite: null };
    if (invite.owner_id === user.id || (await isTripMember(invite.trip_id, user.id))) redirect(303, `/trip/${invite.trip_id}`);
    return { invite: { trip_name: invite.trip_name, owner_name: invite.owner_name, expires_at: invite.expires_at } };
};

export const actions: Actions = {
    default: async ({ locals, params }) => {
        const invite = await valid(params.token);
        if (!invite) return fail(410, { error: 'Der Link ist abgelaufen oder wurde zurückgezogen.' });
        if (invite.owner_id !== locals.user!.id) await addTripMember(invite.trip_id, locals.user!.id);
        redirect(303, `/trip/${invite.trip_id}`);
    },
};
