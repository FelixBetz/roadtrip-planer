/**
 * Hinweise, wenn OpenRouteService nicht routet und der Ersatzdienst (OSRM) einspringt.
 * Das Tageskontingent von ORS wird um Mitternacht UTC zurückgesetzt; angezeigt wird deutsche Zeit.
 */

/** Aufgebrauchtes Tageskontingent (nicht: falscher Key oder Minutenlimit) */
export function isQuotaError(status: number, body: string): boolean {
    return (status === 403 || status === 429) && /quota/i.test(body);
}

export function nextUtcMidnight(now: Date): Date {
    const d = new Date(now);
    d.setUTCHours(24, 0, 0, 0);
    return d;
}

export function quotaNotice(resetAt: Date): string {
    const hour = new Intl.DateTimeFormat('de-DE', { hour: 'numeric', timeZone: 'Europe/Berlin' }).format(resetAt);
    return `Routing-Kontingent für heute aufgebraucht, ab ${parseInt(hour, 10)} Uhr wieder. Bis dahin rechnet ein Ersatzdienst die Route, ohne Mautabschnitte.`;
}

export const OUTAGE_NOTICE =
    'Routing gerade nicht erreichbar, Ersatzdienst wird genutzt (ohne Mautabschnitte). In ein paar Minuten wird es erneut versucht.';
