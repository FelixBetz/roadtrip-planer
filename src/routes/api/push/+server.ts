import { json, error } from '@sveltejs/kit';
import { parseSubscription, testMessage } from '$lib/push.js';
import { deleteSubscription, getSubscription, pushReady, saveSubscription, send, setPrefs, type PushPrefs } from '$lib/server/push.js';
import type { RequestHandler } from './$types.js';

const prefsOf = (b: Record<string, unknown>): PushPrefs => ({
    morning_summary: b.morning_summary !== false,
    evening_open: b.evening_open !== false,
    booking_reminder: b.booking_reminder !== false,
});
const view = (p: PushPrefs | null) =>
    p ? { subscribed: true, morning_summary: p.morning_summary, evening_open: p.evening_open, booking_reminder: p.booking_reminder } : { subscribed: false };

/**
 * Benachrichtigungen auf diesem Gerät. POST mit action:
 * status / prefs / unsubscribe / test mit endpoint; subscribe mit subscription (PushSubscription.toJSON()).
 * Der Endpunkt steht im Text, nicht in der URL.
 */
export const POST: RequestHandler = async ({ locals, request }) => {
    const user = locals.user!;
    if (!(await pushReady())) error(503, 'Benachrichtigungen sind nicht eingerichtet.');
    const b = (await request.json().catch(() => null)) as Record<string, unknown> | null;
    if (!b || typeof b !== 'object') error(400, 'Ungültige Anfrage');

    if (b.action === 'subscribe') {
        const sub = parseSubscription(b.subscription);
        if (!sub) error(400, 'Ungültiges Abo');
        const prefs = prefsOf(b);
        await saveSubscription(user.id, sub, prefs);
        return json(view(prefs));
    }

    const endpoint = typeof b.endpoint === 'string' ? b.endpoint : '';
    if (!endpoint) error(400, 'endpoint fehlt');
    switch (b.action) {
        case 'status':
            return json(view(await getSubscription(user.id, endpoint)));
        case 'prefs': {
            const prefs = prefsOf(b);
            if (!(await setPrefs(user.id, endpoint, prefs))) error(404, 'Auf diesem Gerät nicht eingeschaltet');
            return json(view(prefs));
        }
        case 'unsubscribe':
            await deleteSubscription(user.id, endpoint);
            return json(view(null));
        case 'test': {
            const sub = await getSubscription(user.id, endpoint);
            if (!sub) error(404, 'Auf diesem Gerät nicht eingeschaltet');
            if (!(await send(sub, testMessage()))) error(502, 'Senden fehlgeschlagen. Bitte Benachrichtigungen aus- und wieder einschalten.');
            return json({ ok: true });
        }
    }
    error(400, 'Unbekannte Aktion');
};
