/**
 * Unterkünfte aus der Planung als Vorschläge für die Kosten. Jede Unterkunft hat eine feste
 * client_id (aus der ID des Orts): der Server legt sie nur einmal an, auch wenn zwei Mitreisende
 * gleichzeitig übernehmen oder jemand offline ist.
 */
import type { Stop } from './types.js';
import type { Expense } from './costs.js';

export interface LodgingSuggestion {
    stopId: number;
    cid: string;
    title: string;
    amountCents: number;
}

/** feste UUID je Ort: 00000000-0000-4000-8000-<Orts-ID als 12 Hex-Ziffern> */
export const lodgingCid = (stopId: number) => `00000000-0000-4000-8000-${stopId.toString(16).padStart(12, '0')}`;

const priceCents = (s: Stop) => Math.round((s.lodging_price || 0) * 100);

export function lodgingTitle(s: Stop): string {
    return (s.lodging_name.trim() ? `${s.lodging_name.trim()}, ${s.name}` : `Unterkunft ${s.name}`).slice(0, 120);
}

/**
 * takenCids: client_ids gespeicherter Ausgaben und wartender (offline erfasster).
 * hiddenStops: auf dem Gerät ausgeblendete Vorschläge (Orts-IDs).
 */
export function lodgingSuggestions(
    stops: Stop[],
    expenses: Pick<Expense, 'client_id'>[],
    pendingCids: string[],
    hiddenStops: Set<number>,
): { visible: LodgingSuggestion[]; hidden: LodgingSuggestion[] } {
    const taken = new Set([...expenses.map((e) => e.client_id), ...pendingCids]);
    const all = stops
        .filter((s) => s.kind === 'stage' && priceCents(s) > 0 && !taken.has(lodgingCid(s.id)))
        .map((s) => ({ stopId: s.id, cid: lodgingCid(s.id), title: lodgingTitle(s), amountCents: priceCents(s) }));
    return { visible: all.filter((x) => !hiddenStops.has(x.stopId)), hidden: all.filter((x) => hiddenStops.has(x.stopId)) };
}

/** Preis in der Planung (Cent), wenn er inzwischen von der übernommenen Ausgabe abweicht, sonst null */
export function plannedPriceDiffers(e: Pick<Expense, 'client_id' | 'amount_cents'>, stops: Stop[]): number | null {
    const s = e.client_id ? stops.find((x) => lodgingCid(x.id) === e.client_id) : undefined;
    if (!s || priceCents(s) === 0) return null;
    return priceCents(s) === e.amount_cents ? null : priceCents(s);
}
