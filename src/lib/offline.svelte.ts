/**
 * Offline-Zustand der Seite: ohne Netz oder mit einem gespeicherten Stand aus dem Service Worker
 * ist alles nur zum Ansehen. Die Regeln des Caches stehen in pwa.ts.
 */
import { CACHED_AT, isPersonal } from './pwa.js';

/** Älter als das: die Seite kam nicht frisch aus dem Netz, sondern aus dem Cache */
const STALE_AFTER_MS = 15_000;

export const net = $state({
    online: true,
    /** Zeitpunkt des gezeigten Stands, wenn er aus dem Cache kam (sonst null) */
    cachedAt: null as number | null,
});

export const isReadonly = () => !net.online || net.cachedAt !== null;

/** Cache-Schlüssel der Antwort, mit der die Seite geladen wurde (wie im Service Worker) */
const keyFor = (pathname: string, initialLoad: boolean) =>
    initialLoad ? pathname : `${pathname === '/' ? '' : pathname}/__data.json`;

/** Nach jeder Navigation: kam der gezeigte Stand aus dem Cache? */
export async function checkCached(pathname: string, initialLoad: boolean) {
    if (!('caches' in window)) return;
    const hit = await caches.match(keyFor(pathname, initialLoad));
    const at = Number(hit?.headers.get(CACHED_AT));
    net.cachedAt = at && Date.now() - at > STALE_AFTER_MS ? at : null;
}

/** Beim Abmelden und vor jeder Anmeldung: nichts vom vorigen Benutzer auf dem Gerät lassen */
export async function clearPersonalCaches() {
    if (!('caches' in window)) return;
    const names = await caches.keys();
    await Promise.all(names.filter(isPersonal).map((n) => caches.delete(n)));
}

/**
 * Netz beobachten und Eingaben sperren, solange nur angesehen werden kann.
 * Die Sperre per CSS steht im Layout; hier wird zusätzlich Tippen per Tastatur verhindert.
 */
export function watchNetwork(): () => void {
    net.online = navigator.onLine;
    const update = () => (net.online = navigator.onLine);
    const block = (e: Event) => {
        if (isReadonly() && !(e.target instanceof Element && e.target.closest('.offline-ok'))) e.preventDefault();
    };
    window.addEventListener('online', update);
    window.addEventListener('offline', update);
    document.addEventListener('beforeinput', block, true);
    return () => {
        window.removeEventListener('online', update);
        window.removeEventListener('offline', update);
        document.removeEventListener('beforeinput', block, true);
    };
}
