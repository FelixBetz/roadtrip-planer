/**
 * Bearbeiten mit Entwurf: das Popup arbeitet auf einer Kopie, „Speichern“ schickt nur die geänderten
 * Felder (so überschreibt es nichts, was jemand anders inzwischen geändert hat), „Abbrechen“ verwirft sie.
 */

const same = (a: unknown, b: unknown) =>
    a === b || (typeof a === 'object' && a !== null && typeof b === 'object' && b !== null && JSON.stringify(a) === JSON.stringify(b));

/** Felder des Entwurfs, die vom Stand beim Öffnen abweichen */
export function changedFields<T extends object>(orig: T, draft: T): Partial<T> {
    const out: Partial<T> = {};
    for (const k of Object.keys(draft) as (keyof T)[]) {
        if (!same(orig[k], draft[k])) out[k] = draft[k];
    }
    return out;
}

export const hasChanges = <T extends object>(orig: T, draft: T) => Object.keys(changedFields(orig, draft)).length > 0;
