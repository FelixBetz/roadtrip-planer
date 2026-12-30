/**
 * Titel einer Webseite abrufen (für Link-Notizen ohne Namen). Nur http(s), nur öffentliche Adressen
 * (auch nach DNS und nach jeder Weiterleitung geprüft), höchstens 4 s und die ersten 256 KB.
 */
import { lookup } from 'node:dns/promises';
import { extractTitle, isPrivateAddress } from '$lib/linkTitle.js';

const TIMEOUT_MS = 4000;
const MAX_BYTES = 256 * 1024;
const MAX_REDIRECTS = 3;

async function publicUrl(raw: string): Promise<URL | null> {
    let u: URL;
    try { u = new URL(raw); } catch { return null; }
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return null;
    if (u.username || u.password || (u.port && !['80', '443'].includes(u.port))) return null;
    if (isPrivateAddress(u.hostname)) return null;
    try {
        const addrs = await lookup(u.hostname.replace(/^\[|\]$/g, ''), { all: true });
        if (!addrs.length || addrs.some((a) => isPrivateAddress(a.address))) return null;
    } catch {
        return null;
    }
    return u;
}

async function readStart(res: Response): Promise<string> {
    const reader = res.body?.getReader();
    if (!reader) return '';
    const chunks: Uint8Array[] = [];
    let size = 0;
    while (size < MAX_BYTES) {
        const { done, value } = await reader.read();
        if (done) break;
        chunks.push(value);
        size += value.length;
        // der Titel steht im Kopf: danach muss nichts mehr kommen
        if (new TextDecoder().decode(value).match(/<\/head>|<body/i)) break;
    }
    reader.cancel().catch(() => {});
    const all = new Uint8Array(size);
    let at = 0;
    for (const c of chunks) { all.set(c, at); at += c.length; }
    const charset = res.headers.get('content-type')?.match(/charset=([\w-]+)/i)?.[1] ?? 'utf-8';
    try { return new TextDecoder(charset).decode(all.slice(0, MAX_BYTES)); } catch { return new TextDecoder().decode(all.slice(0, MAX_BYTES)); }
}

/** Titel der Seite oder '' (nicht erreichbar, kein HTML, kein Titel) */
export async function fetchLinkTitle(raw: string): Promise<string> {
    const signal = AbortSignal.timeout(TIMEOUT_MS);
    let next = raw;
    try {
        for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
            const u = await publicUrl(next);
            if (!u) return '';
            const res = await fetch(u, {
                redirect: 'manual',
                signal,
                headers: { 'user-agent': 'Mozilla/5.0 (compatible; roadtrip-planer link preview)', accept: 'text/html', 'accept-language': 'de,en;q=0.8' },
            });
            if (res.status >= 300 && res.status < 400) {
                const loc = res.headers.get('location');
                res.body?.cancel().catch(() => {});
                if (!loc) return '';
                next = new URL(loc, u).toString();
                continue;
            }
            if (!res.ok || !/html/i.test(res.headers.get('content-type') ?? '')) {
                res.body?.cancel().catch(() => {});
                return '';
            }
            return extractTitle(await readStart(res));
        }
    } catch {
        // Zeit abgelaufen oder nicht erreichbar
    }
    return '';
}
