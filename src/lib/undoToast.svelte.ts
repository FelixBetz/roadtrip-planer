/** Kurzer Hinweis „… gelöscht · Rückgängig“ unten am Rand (angezeigt in src/routes/+layout.svelte). */

export const UNDO_MS = 8000;

export const undoState = $state<{ text: string; run: (() => Promise<void> | void) | null }>({ text: '', run: null });

let timer: ReturnType<typeof setTimeout> | undefined;

export function offerUndo(text: string, run: () => Promise<void> | void, ms = UNDO_MS) {
    undoState.text = text;
    undoState.run = run;
    clearTimeout(timer);
    timer = setTimeout(dismissUndo, ms);
}

export function dismissUndo() {
    clearTimeout(timer);
    undoState.text = '';
    undoState.run = null;
}

export async function runUndo() {
    const run = undoState.run;
    dismissUndo();
    await run?.();
}
