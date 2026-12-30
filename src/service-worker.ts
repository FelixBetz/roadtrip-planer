/// <reference types="@sveltejs/kit" />
/// <reference no-default-lib="true"/>
/// <reference lib="esnext" />
/// <reference lib="webworker" />
/**
 * Service Worker: App installierbar und zuvor geöffnete Reisen ohne Netz lesbar.
 * Was wohin kommt, regelt $lib/pwa.ts.
 */
import { build, files, version } from '$service-worker';
import {
    APP_CACHE, PAGES_CACHE, TILES_CACHE, TICKETS_CACHE, MAX_TILES, TILE_MAX_AGE_MS, NETWORK_TIMEOUT_MS, CACHED_AT,
    classify, isCacheablePage, isCompleteData, refreshesAfterWrite,
} from '$lib/pwa.js';

const sw = self as unknown as ServiceWorkerGlobalScope;

const APP = APP_CACHE + version;
const PAGES = PAGES_CACHE + version;
const ASSETS = new Set([...build, ...files]);
const OFFLINE_PAGE = '/offline.html';
const OFFLINE_MESSAGE = 'Keine Verbindung: nichts gespeichert.';

sw.addEventListener('install', (event) => {
    event.waitUntil(caches.open(APP).then((c) => c.addAll([...ASSETS])).then(() => sw.skipWaiting()));
});

// Neue Version: Caches älterer Versionen weg, sofort für alle offenen Seiten zuständig
sw.addEventListener('activate', (event) => {
    event.waitUntil((async () => {
        for (const name of await caches.keys()) {
            if (name !== APP && name !== PAGES && name !== TILES_CACHE && name !== TICKETS_CACHE) await caches.delete(name);
        }
        await sw.clients.claim();
    })());
});

sw.addEventListener('fetch', (event) => {
    const { request } = event;
    const url = new URL(request.url);
    if (request.method === 'GET' && url.origin === sw.location.origin && ASSETS.has(url.pathname)) {
        event.respondWith(appFile(request));
        return;
    }
    switch (classify(request.method, request.mode, url, sw.location.origin)) {
        case 'page':
        case 'data':
            event.respondWith(page(event, url));
            break;
        case 'tile':
            event.respondWith(tile(request, url));
            break;
        case 'ticket':
            event.respondWith(ticket(request, url));
            break;
        case 'write':
            event.respondWith(write(event, url));
            break;
    }
});

async function appFile(request: Request): Promise<Response> {
    return (await caches.match(request, { cacheName: APP })) ?? fetch(request);
}

/** Antwort mit dem Zeitpunkt ablegen, zu dem sie aus dem Netz kam */
async function store(cacheName: string, key: string, res: Response): Promise<void> {
    const headers = new Headers(res.headers);
    headers.set(CACHED_AT, String(Date.now()));
    // der Inhalt ist schon entpackt und wird neu gebaut
    headers.delete('content-encoding');
    headers.delete('content-length');
    const body = await res.blob();
    const cache = await caches.open(cacheName);
    await cache.put(key, new Response(body, { status: res.status, statusText: res.statusText, headers }));
}

/** Aus dem Netz holen und, wenn es eine vollständige Seite ist, für offline aufheben */
async function fetchAndKeep(request: Request | string, key: string, pathname: string): Promise<Response> {
    const res = await fetch(request);
    if (isCacheablePage(res, pathname)) {
        const isData = pathname.endsWith('/__data.json');
        if (!isData || isCompleteData(await res.clone().text())) await store(PAGES, key, res.clone());
    }
    return res;
}

/** Seiten und Seitendaten: zuerst das Netz, ohne Netz (oder nach langem Warten) der letzte Stand */
async function page(event: FetchEvent, url: URL): Promise<Response> {
    const key = url.pathname;
    const network = fetchAndKeep(event.request, key, url.pathname);
    event.waitUntil(network.then(() => undefined, () => undefined));
    const cached = await caches.match(key, { cacheName: PAGES });
    if (!cached) {
        try {
            return await network;
        } catch {
            // Seite: einfache Offline-Seite. Daten: Fehler, dann lädt SvelteKit die ganze Seite (vielleicht gespeichert)
            if (event.request.mode === 'navigate') return (await caches.match(OFFLINE_PAGE)) ?? Response.error();
            return Response.error();
        }
    }
    const timeout = new Promise<null>((r) => setTimeout(() => r(null), NETWORK_TIMEOUT_MS));
    return (await Promise.race([network.catch(() => null), timeout])) ?? cached;
}

/** Kartenkacheln: nur was angesehen wurde, höchstens MAX_TILES, nach einer Woche neu */
let tilePuts = 0;
async function tile(request: Request, url: URL): Promise<Response> {
    const key = `https://tile.openstreetmap.org${url.pathname}`; // früher über a./b./c., dieselbe Kachel
    const cache = await caches.open(TILES_CACHE);
    const hit = await cache.match(key);
    if (hit && Date.now() - Number(hit.headers.get(CACHED_AT)) < TILE_MAX_AGE_MS) return hit;
    try {
        const res = await fetch(request);
        // nur CORS-Antworten: undurchsichtige zählen im Speicher ein Vielfaches
        if (res.ok && res.type === 'cors') {
            await store(TILES_CACHE, key, res.clone());
            if (++tilePuts % 25 === 0) await trimTiles(cache);
        }
        return res;
    } catch {
        return hit ?? Response.error();
    }
}

/** Tickets: zuerst aus dem Cache (sie ändern sich nie), sonst aus dem Netz und aufheben */
async function ticket(request: Request, url: URL): Promise<Response> {
    const cache = await caches.open(TICKETS_CACHE);
    const hit = await cache.match(url.pathname);
    if (hit) return hit;
    const res = await fetch(request);
    if (res.ok && res.status === 200 && !res.redirected) await store(TICKETS_CACHE, url.pathname, res.clone());
    return res;
}

async function trimTiles(cache: Cache): Promise<void> {
    const keys = await cache.keys(); // älteste zuerst
    for (const k of keys.slice(0, Math.max(0, keys.length - MAX_TILES))) await cache.delete(k);
}

/** Schreiben geht nur mit Netz; danach die gespeicherten Seiten dieser Reise auffrischen */
async function write(event: FetchEvent, url: URL): Promise<Response> {
    try {
        const res = await fetch(event.request);
        if (res.ok || res.type === 'opaqueredirect') event.waitUntil(refreshAfterWrite(url.pathname));
        return res;
    } catch {
        if (event.request.mode === 'navigate') return (await caches.match(OFFLINE_PAGE)) ?? Response.error();
        // passt für fetch()+JSON (message) und für Form-Actions (type/error)
        const body = JSON.stringify({ type: 'error', error: { message: OFFLINE_MESSAGE }, message: OFFLINE_MESSAGE });
        return new Response(body, { status: 503, statusText: OFFLINE_MESSAGE, headers: { 'content-type': 'application/json' } });
    }
}

// Mehrere Änderungen kurz hintereinander: einmal auffrischen
const writes = new Set<string>();
let refreshing: Promise<void> | null = null;
function refreshAfterWrite(path: string): Promise<void> {
    writes.add(path);
    refreshing ??= new Promise((r) => setTimeout(r, 3000)).then(refreshStored).finally(() => (refreshing = null));
    return refreshing;
}

async function refreshStored(): Promise<void> {
    const paths = [...writes];
    writes.clear();
    const cache = await caches.open(PAGES);
    for (const req of await cache.keys()) {
        const { pathname } = new URL(req.url);
        if (!paths.some((w) => refreshesAfterWrite(w, pathname))) continue;
        try {
            await fetchAndKeep(pathname, pathname, pathname);
        } catch {
            // Netz wieder weg: der alte Stand bleibt
        }
    }
}


// -- Benachrichtigungen (Web Push, gesendet von $lib/server/push.ts) ----------------

sw.addEventListener('push', (event) => {
    let msg: { title?: string; body?: string; url?: string; tag?: string } = {};
    try {
        msg = event.data?.json() ?? {};
    } catch {
        msg = { body: event.data?.text() };
    }
    event.waitUntil(sw.registration.showNotification(msg.title || 'Roadtrip-Planer', {
        body: msg.body ?? '',
        tag: msg.tag,
        icon: '/icons/icon-192.png',
        badge: '/icons/icon-192.png',
        data: { url: msg.url || '/' },
    }));
});

// Tippen auf die Nachricht: offenes Fenster der App dorthin holen, sonst eins öffnen
sw.addEventListener('notificationclick', (event) => {
    event.notification.close();
    const target = new URL((event.notification.data as { url?: string } | null)?.url || '/', sw.location.origin);
    if (target.origin !== sw.location.origin) return;
    event.waitUntil((async () => {
        const open = await sw.clients.matchAll({ type: 'window', includeUncontrolled: true });
        const win = open.find((c) => new URL(c.url).origin === sw.location.origin) as WindowClient | undefined;
        if (win) {
            await win.focus();
            if (new URL(win.url).pathname !== target.pathname) await win.navigate(target.href).catch(() => undefined);
            return;
        }
        await sw.clients.openWindow(target.href);
    })());
});
