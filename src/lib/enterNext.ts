/**
 * Enter (am Handy „Weiter“) springt im Popup zum nächsten Eingabefeld, wie man es von Formularen kennt.
 * Gilt im selben Formular, ohne Formular im ganzen Bereich. Beim letzten Feld schließt Enter die Tastatur
 * und speichert nichts; nur ein Formular mit data-enter-submit (z.B. Teilen: Name + Enter = Hinzufügen)
 * schickt dort wie gewohnt ab. Mehrzeilige Notizen behalten Enter als Zeilenumbruch; das einzeilige
 * Titelfeld (autogrow, Klasse title-field) zählt wie ein input. enterkeyhint zeigt auf der Tastatur
 * „Weiter“, „Fertig“ oder „Los“. Die Reihenfolge ist die sichtbare (Zeile für Zeile, links nach rechts).
 */
import type { Action } from 'svelte/action';

const SKIP = new Set(['checkbox', 'radio', 'file', 'button', 'submit', 'reset', 'hidden', 'range', 'color', 'image']);

/** Feld, in das Enter springen kann (tag klein geschrieben, type eines input) */
export const isEntryField = (tag: string, type: string) =>
    tag === 'select' || tag === 'textarea' || (tag === 'input' && !SKIP.has(type));

/** Index des nächsten nutzbaren Felds nach i, sonst -1 */
export function nextField(fields: { usable: boolean }[], i: number): number {
    for (let k = i + 1; k < fields.length; k++) if (fields[k].usable) return k;
    return -1;
}

export function keyHint(o: { multiline: boolean; hasNext: boolean; submits: boolean }): string {
    if (o.multiline) return 'enter';
    return o.hasNext ? 'next' : o.submits ? 'go' : 'done';
}

type Field = HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement;

const multiline = (el: Element) => el instanceof HTMLTextAreaElement && !el.classList.contains('title-field');

function usable(el: Field) {
    return !el.disabled && !(el as HTMLInputElement).readOnly && el.getClientRects().length > 0;
}

export const enterNext: Action<HTMLElement> = (root) => {
    const scope = (el: Element) => el.closest('form') ?? root;
    // in der Reihenfolge, in der man sie sieht (am Handy ordnet CSS manche Felder um): Zeile, dann links nach rechts
    const fields = (el: Element) =>
        [...scope(el).querySelectorAll<Field>('input, select, textarea')]
            .filter((f) => isEntryField(f.tagName.toLowerCase(), f instanceof HTMLInputElement ? f.type : ''))
            .map((f) => ({ f, r: f.getBoundingClientRect() }))
            .sort((a, b) => (Math.abs(a.r.top - b.r.top) > 8 ? a.r.top - b.r.top : a.r.left - b.r.left))
            .map((x) => x.f);
    const find = (el: Field) => {
        const list = fields(el);
        const k = nextField(list.map((f) => ({ usable: usable(f) })), list.indexOf(el));
        return k < 0 ? null : list[k];
    };
    const submits = (el: Element) => !!el.closest('form[data-enter-submit]');
    const isSource = (t: EventTarget | null): t is Field =>
        (t instanceof HTMLInputElement && isEntryField('input', t.type)) || t instanceof HTMLSelectElement ||
        (t instanceof HTMLTextAreaElement && !multiline(t));

    const onFocus = (e: FocusEvent) => {
        const t = e.target;
        if (!(t instanceof HTMLInputElement || t instanceof HTMLTextAreaElement)) return;
        if (t instanceof HTMLInputElement && !isEntryField('input', t.type)) return;
        t.enterKeyHint = keyHint({ multiline: multiline(t), hasNext: !!find(t), submits: submits(t) });
    };
    const onKey = (e: KeyboardEvent) => {
        if (e.key !== 'Enter' || e.isComposing || e.shiftKey || e.altKey || e.ctrlKey || e.metaKey) return;
        const t = e.target;
        if (!isSource(t)) return;
        const next = find(t);
        if (next) {
            e.preventDefault();
            next.focus();
        } else if (!submits(t)) {
            e.preventDefault();
            t.blur();
        }
    };
    root.addEventListener('focusin', onFocus);
    root.addEventListener('keydown', onKey);
    return {
        destroy() {
            root.removeEventListener('focusin', onFocus);
            root.removeEventListener('keydown', onKey);
        },
    };
};
