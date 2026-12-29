/**
 * Drucken nach dem Wechsel auf die andere Seite: die Auswahl (mit Bereich der Tage) kurz im
 * sessionStorage übergeben, die Zielseite liest sie einmal und druckt.
 */
import { flushSync } from 'svelte';
import type { PrintOptions } from './printOptions.js';

const NOW_KEY = 'roadtrip.printNow';

export function handOver(o: PrintOptions) {
    try { sessionStorage.setItem(NOW_KEY, JSON.stringify(o)); } catch { /* egal */ }
}

/** Übergebene Auswahl holen (nur einmal) */
export function takeOver(): PrintOptions | null {
    try {
        const v = sessionStorage.getItem(NOW_KEY);
        sessionStorage.removeItem(NOW_KEY);
        return v ? (JSON.parse(v) as PrintOptions) : null;
    } catch {
        return null;
    }
}

/**
 * Mit Auswahl drucken: apply(o) stellt die Seite ein, danach Druckdialog des Browsers; nach dem
 * Drucken apply(null), damit Strg+P wieder die ganze Seite druckt.
 */
export function printWith(o: PrintOptions, apply: (o: PrintOptions | null) => void) {
    flushSync(() => apply(o));
    addEventListener('afterprint', () => apply(null), { once: true });
    window.print();
}
