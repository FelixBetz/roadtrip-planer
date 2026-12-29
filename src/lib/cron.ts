/**
 * Prüfung der Aufrufe von Vercel Cron („Authorization: Bearer <CRON_SECRET>“). Ohne gesetztes
 * Geheimnis ist der Aufruf nie erlaubt; der Vergleich ist zeitkonstant.
 */
import { createHash, timingSafeEqual } from 'node:crypto';

const digest = (s: string) => createHash('sha256').update(s).digest();

export function cronAuthorized(authorization: string | null, secret: string | undefined): boolean {
    if (!secret) return false;
    // Hashes gleicher Länge: timingSafeEqual verrät so auch die Länge nicht
    return timingSafeEqual(digest(authorization ?? ''), digest(`Bearer ${secret}`));
}
