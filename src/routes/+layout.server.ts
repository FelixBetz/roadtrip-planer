import { pushPublicKey, pushReady } from '$lib/server/push.js';
import type { LayoutServerLoad } from './$types.js';

/**
 * loggedIn: für die Leisten oben (Installieren, Benachrichtigungen). pushKey: Schlüssel für
 * Benachrichtigungen, wenn angemeldet und Push eingerichtet ist (für die Frage in PushAsk).
 */
export const load: LayoutServerLoad = async ({ locals }) => ({
    loggedIn: !!locals.user,
    pushKey: locals.user && !locals.user.must_change_password && (await pushReady()) ? pushPublicKey() : null,
});
