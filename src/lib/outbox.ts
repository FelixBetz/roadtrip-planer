/**
 * Warteschlange für Ausgaben, die ohne Netz erfasst wurden. Sie liegt im localStorage des Geräts,
 * gehört einem Benutzer und einer Reise und wird gesendet, sobald wieder Netz da ist. Jede Ausgabe
 * trägt eine auf dem Gerät erzeugte ID (cid); der Server legt dieselbe cid nur einmal an.
 */
import type { Expense } from './costs.js';

export interface PendingExpense {
    cid: string;
    user: number;
    trip: number;
    queuedAt: number;
    /** Formularfelder, genau wie sie online an die Form-Action gehen */
    fields: Record<string, string>;
    /** zum Anzeigen in der Liste */
    preview: Omit<Expense, 'id' | 'kind'>;
    /** Grund, wenn der Server sie abgelehnt hat; dann wird sie nicht mehr von selbst gesendet */
    error: string | null;
}

const KEY = 'roadtrip.outbox.v1';

type Store = Pick<Storage, 'getItem' | 'setItem'>;

export function readOutbox(store: Store): PendingExpense[] {
    try {
        const list = JSON.parse(store.getItem(KEY) ?? '[]');
        return Array.isArray(list) ? list : [];
    } catch {
        return [];
    }
}

export function writeOutbox(store: Store, list: PendingExpense[]): void {
    store.setItem(KEY, JSON.stringify(list));
}

/** neu anhängen oder (gleiche cid) ersetzen */
export function putPending(list: PendingExpense[], e: PendingExpense): PendingExpense[] {
    return list.some((x) => x.cid === e.cid) ? list.map((x) => (x.cid === e.cid ? e : x)) : [...list, e];
}

export const removePending = (list: PendingExpense[], cid: string) => list.filter((x) => x.cid !== cid);

export const pendingFor = (list: PendingExpense[], user: number, trip: number) =>
    list.filter((x) => x.user === user && x.trip === trip);

/** beim Abmelden: wartende Ausgaben dieses Benutzers vom Gerät löschen */
export const forgetUser = (list: PendingExpense[], user: number) => list.filter((x) => x.user !== user);

export type Outcome = 'saved' | 'retry' | 'login' | { rejected: string };

/** Antwort der Form-Action einordnen (status = HTTP-Status, result = deserialisierte Antwort) */
export function outcomeOf(
    status: number,
    result: { type: string; location?: string; data?: Record<string, unknown>; error?: { message?: string } },
): Outcome {
    if (result.type === 'success') return 'saved';
    if (result.type === 'redirect') return result.location?.startsWith('/login') ? 'login' : 'saved';
    if (result.type === 'failure') return { rejected: String(result.data?.error ?? 'Vom Server abgelehnt.') };
    if (status === 401) return 'login';
    if (status === 403 || status === 404) return { rejected: 'Reise nicht gefunden oder kein Zugriff mehr.' };
    if (status >= 500) return 'retry';
    return { rejected: result.error?.message ?? 'Vom Server abgelehnt.' };
}
