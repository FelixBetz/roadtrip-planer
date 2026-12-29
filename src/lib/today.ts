/**
 * „Heute“ während der Reise: welcher Tag ist heute (lokales Datum des Geräts), läuft eine Reise?
 * Daten als ISO-Text „JJJJ-MM-TT“, gerechnet in ganzen Tagen (unabhängig von Zeitzone und Zeitumstellung).
 */
import { buildPlan, type PlanDay, type TripPlan } from './plan.js';
import type { Stop } from './types.js';

export const localIso = (d: Date) =>
    `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

export function addDays(iso: string, n: number): string {
    const [y, m, d] = iso.split('-').map(Number);
    return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
}

export interface TripRange {
    first: string;
    last: string;
}

/** Erster und letzter Tag der Reise; null ohne Startdatum oder ohne Fahrtag */
export function tripRange(stops: Stop[], startDate: string): TripRange | null {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(startDate)) return null;
    const days = buildPlan(stops, null, '').days.length;
    return days ? { first: startDate, last: addDays(startDate, days - 1) } : null;
}

export const isRunning = (r: TripRange | null, today: string) => !!r && r.first <= today && today <= r.last;

/** Die heute laufende Reise (bei mehreren die zuerst begonnene) */
export function runningTripId(ranges: (TripRange & { id: number })[], today: string): number | null {
    const running = ranges.filter((r) => isRunning(r, today)).sort((a, b) => a.first.localeCompare(b.first));
    return running[0]?.id ?? null;
}

export function todayInPlan(plan: TripPlan, today: string): { today: PlanDay; tomorrow: PlanDay | null } | null {
    const i = plan.days.findIndex((d) => d.date && localIso(d.date) === today);
    return i < 0 ? null : { today: plan.days[i], tomorrow: plan.days[i + 1] ?? null };
}
