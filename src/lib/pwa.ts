/**
 * Regeln des Service Workers (src/service-worker.ts), ohne Browser-APIs, damit sie testbar sind.
 *
 * - App-Dateien (Build und static/) kommen aus dem Cache "app-<version>".
 * - Seiten und ihre Daten (__data.json) immer zuerst aus dem Netz; ohne Netz der letzte Stand
 *   aus "pages-<version>".
 * - Kartenkacheln, die schon angesehen wurden, in "tiles-v1" (begrenzt, nichts vorab).
 * - Schreibzugriffe gehen immer ans Netz; ohne Netz eine klare Fehlermeldung.
 */

export type Kind = 'page' | 'data' | 'tile' | 'write' | null;

export const APP_CACHE = 'app-';
export const PAGES_CACHE = 'pages-';
export const TILES_CACHE = 'tiles-v1';
export const MAX_TILES = 400;
export const TILE_MAX_AGE_MS = 7 * 24 * 3600_000;
/** Ohne Antwort in dieser Zeit (schlechtes Netz) zeigt die Seite den gespeicherten Stand */
export const NETWORK_TIMEOUT_MS = 5000;
/** Zeitpunkt, zu dem eine gespeicherte Antwort aus dem Netz kam (ms seit 1970) */
export const CACHED_AT = 'x-cached-at';

const TILE_HOST = /(^|\.)tile\.openstreetmap\.org$/;
const NOT_KEPT = ['/login', '/register', '/logout'];

export function classify(method: string, mode: string, url: URL, origin: string): Kind {
    if (method !== 'GET') return url.origin === origin ? 'write' : null;
    if (TILE_HOST.test(url.hostname)) return 'tile';
    if (url.origin !== origin) return null;
    if (url.pathname.endsWith('/__data.json')) return 'data';
    if (url.pathname.includes('/export/')) return null; // Downloads (Kalender, GPX) nicht aufheben
    if (mode === 'navigate') return 'page';
    return null;
}

/** Pfad der Seite zu einer Seiten- oder Datenanfrage */
export const pagePath = (pathname: string) => pathname.replace(/\/?__data\.json$/, '') || '/';

export function isCacheablePage(res: { ok: boolean; status: number; redirected: boolean }, pathname: string): boolean {
    return res.ok && res.status === 200 && !res.redirected && !NOT_KEPT.includes(pagePath(pathname));
}

/**
 * Nur Daten, die die Seite selbst enthalten: keine Weiterleitung (z.B. zum Login), kein Fehler,
 * kein Teil-Neuladen derselben Seite. Ein unverändertes Layout ("skip") übernimmt SvelteKit vom
 * schon geladenen Stand.
 */
export function isCompleteData(text: string): boolean {
    type Node = { type?: string } | null;
    try {
        const first = JSON.parse(text.split('\n')[0]);
        if (first.type !== 'data' || !Array.isArray(first.nodes) || !first.nodes.length) return false;
        const nodes: Node[] = first.nodes;
        const pageNode = nodes[nodes.length - 1];
        return nodes.every((n) => n?.type !== 'error') && (pageNode === null || pageNode.type === 'data');
    } catch {
        return false;
    }
}

const tripOf = (path: string) => path.match(/^\/(?:api\/trips|trip)\/(\d+)(?:\/|$)/)?.[1] ?? null;

/** Nach einer gespeicherten Änderung unter writePath: muss die gespeicherte Seite cachedPath neu geladen werden? */
export function refreshesAfterWrite(writePath: string, cachedPath: string): boolean {
    const trip = tripOf(writePath);
    if (!trip) return writePath === '/' && cachedPath === '/';
    return cachedPath === '/' || cachedPath === '/__data.json' || tripOf(cachedPath) === trip;
}

/** Alles außer den App-Dateien enthält Daten des angemeldeten Benutzers */
export const isPersonal = (cacheName: string) => !cacheName.startsWith(APP_CACHE);
