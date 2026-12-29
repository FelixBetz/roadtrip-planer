/**
 * Kleiner Bestätigungsdialog statt window.confirm (angezeigt in src/routes/+layout.svelte):
 * `if (await ask({ title, text, ok })) …`. Abbrechen, Esc und „Zurück“ (Android) ergeben false.
 */
import { pushState } from '$app/navigation';
import { page } from '$app/state';

export interface Ask {
    title: string;
    /** ein Satz, was passiert */
    text: string;
    /** Beschriftung des Bestätigen-Knopfs, z.B. „Löschen“ */
    ok: string;
    /** rot: endgültig oder für andere spürbar */
    danger?: boolean;
}

export const confirmState = $state<{ ask: Ask | null }>({ ask: null });

let resolveAsk: ((v: boolean) => void) | null = null;

export function ask(a: Ask): Promise<boolean> {
    resolveAsk?.(false);
    confirmState.ask = a;
    pushState('', { ...page.state, confirm: true });
    return new Promise((r) => (resolveAsk = r));
}

/**
 * Antwort geben: erst den eigenen Eintrag im Verlauf entfernen, dann weitermachen,
 * damit ein Seitenwechsel danach nicht vom „Zurück“ wieder aufgehoben wird.
 */
export function answer(v: boolean) {
    const r = resolveAsk;
    resolveAsk = null;
    confirmState.ask = null;
    if (!r) return;
    if (!page.state.confirm) return r(v);
    let done = false;
    const go = () => { if (!done) { done = true; r(v); } };
    window.addEventListener('popstate', () => setTimeout(go, 0), { once: true });
    setTimeout(go, 600);
    history.back();
}

/** „Zurück“ gedrückt: der Eintrag ist schon weg */
export function backed() {
    const r = resolveAsk;
    resolveAsk = null;
    confirmState.ask = null;
    r?.(false);
}

/**
 * Für den Absenden-Knopf eines Formulars (onclick): erst fragen, dann absenden.
 * Enter in einem Feld löst ebenfalls diesen Klick aus.
 */
export async function confirmClick(e: MouseEvent, a: Ask, onYes?: () => void) {
    const btn = e.currentTarget as HTMLButtonElement;
    e.preventDefault();
    if (!(await ask(a))) return;
    onYes?.();
    btn.form?.requestSubmit(btn);
}
