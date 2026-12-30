/**
 * Titel einer Webseite für Link-Notizen (ohne Browser-APIs, testbar): aus dem HTML-Anfang den
 * og:title oder <title> lesen, und vorher prüfen, dass die Adresse nicht ins eigene Netz zeigt.
 */

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };

function decode(s: string): string {
    return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e: string) => {
        if (e[0] === '#') {
            const n = e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
            return Number.isFinite(n) && n > 0 && n < 0x110000 ? String.fromCodePoint(n) : m;
        }
        return ENTITIES[e.toLowerCase()] ?? m;
    });
}

const clean = (s: string) => decode(s).replace(/\s+/g, ' ').trim().slice(0, 150);

/** Titel aus dem HTML: og:title, sonst <title>; leer, wenn keiner da ist */
export function extractTitle(html: string): string {
    const metas = html.match(/<meta\b[^>]*>/gi) ?? [];
    for (const m of metas) {
        if (/\b(property|name)\s*=\s*["']?(og:title|twitter:title)["'\s>]/i.test(m)) {
            const c = m.match(/\bcontent\s*=\s*("([^"]*)"|'([^']*)')/i);
            const t = clean(c?.[2] ?? c?.[3] ?? '');
            if (t) return t;
        }
    }
    const t = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
    return t ? clean(t[1]) : '';
}

/** Zeigt der Rechnername oder die IP ins eigene oder ein privates Netz? Dann nicht abrufen. */
export function isPrivateAddress(host: string): boolean {
    const h = host.toLowerCase().replace(/^\[|\]$/g, '');
    if (h === 'localhost' || h.endsWith('.localhost') || h.endsWith('.local') || h.endsWith('.internal')) return true;
    const v4 = h.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
    if (v4) {
        const [a, b] = [Number(v4[1]), Number(v4[2])];
        return a === 0 || a === 10 || a === 127 || (a === 100 && b >= 64 && b <= 127) || (a === 169 && b === 254)
            || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 198 && (b === 18 || b === 19)) || a >= 224;
    }
    if (h.includes(':')) {
        const mapped = h.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
        if (mapped) return isPrivateAddress(mapped[1]);
        return h === '::' || h === '::1' || /^f[cd]/.test(h) || /^fe[89ab]/.test(h) || h.startsWith('ff');
    }
    return false;
}

/** Sieht der Name wie eine Adresse aus (dann zeigen wir lieber die kurze Domain)? */
export const looksLikeUrl = (s: string) => /^(https?:\/\/|www\.)\S+$/i.test(s.trim()) || /^[a-z0-9-]+(\.[a-z0-9-]+)+(\/\S*)?$/i.test(s.trim());
