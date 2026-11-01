/**
 * Grobe Schätzung der Mautkosten für einen Pkw aus den Mautabschnitten der Route.
 *
 * Keine offiziellen Tarife: Die Werte unten sind Durchschnittswerte (Stand 2026) und
 * können hier angepasst werden. Für den genauen Preis die Rechner der Betreiber nutzen,
 * z.B. autostrade.it (Italien) oder asfinag.at (Österreich).
 *
 * Woher die Daten kommen: OpenRouteService markiert mautpflichtige Straßen (OSM-Tag toll=yes,
 * in manchen Ländern zusätzlich alle Autobahnen) und liefert Land und Autobahn-Anteil je Abschnitt.
 */
import type { RouteData, TollSection } from './types.js';

/** Streckenmaut pro km (Euro) */
const PER_KM: Record<string, number> = {
    IT: 0.072, // abgeglichen mit ADAC: 119,50 € auf ca. 1.667 km (Rundreise Ulm–Rom–Ulm, Stand 11/2026)
    FR: 0.10,
    DE: 0,    // keine Pkw-Maut
};

/**
 * Länder mit Vignette statt Streckenmaut: Wer dort Autobahn fährt, zahlt einmal pro Reise.
 * euro: null = Preis nicht hinterlegt.
 */
const VIGNETTES: Record<string, { label: string; calc: string; euro: number | null }> = {
    AT: { label: 'Vignette Österreich (10 Tage)', calc: 'einmal pro Reise', euro: 12.8 },
    CH: { label: 'Vignette Schweiz (Jahresvignette)', calc: '40 CHF, einmal pro Jahr', euro: 43 },
    SI: { label: 'Vignette Slowenien', calc: 'kein Preis hinterlegt', euro: null },
    CZ: { label: 'Vignette Tschechien', calc: 'kein Preis hinterlegt', euro: null },
    SK: { label: 'Vignette Slowakei', calc: 'kein Preis hinterlegt', euro: null },
    HU: { label: 'Vignette Ungarn', calc: 'kein Preis hinterlegt', euro: null },
    RO: { label: 'Vignette Rumänien', calc: 'kein Preis hinterlegt', euro: null },
    BG: { label: 'Vignette Bulgarien', calc: 'kein Preis hinterlegt', euro: null },
};

/** Ab so vielen Autobahn-Metern in einem Vignettenland wird die Vignette fällig */
const VIGNETTE_MIN_M = 1000;

/**
 * Bekannte Sondermautstrecken mit Pauschalpreis je Fahrt. Erkannt werden sie an der Lage
 * (Rechteck [Süd, West, Nord, Ost]) und am Land. Auf ihnen gilt keine Vignettenpflicht.
 * euroReturn: Preis für Hin- und Rückfahrt zusammen, falls günstiger als zwei Einzelfahrten.
 */
export const SPECIAL_ROADS: {
    name: string;
    box: [number, number, number, number];
    countries: string[];
    euro: number;
    euroReturn?: number;
}[] = [
    { name: 'Brennerautobahn A13', box: [46.99, 11.25, 47.28, 11.56], countries: ['AT'], euro: 12.5 },
    { name: 'Timmelsjoch-Hochalpenstraße', box: [46.8, 10.98, 46.96, 11.22], countries: ['AT', 'IT'], euro: 20, euroReturn: 28 },
    { name: 'Fréjus-Tunnel', box: [45.09, 6.64, 45.18, 6.74], countries: ['FR', 'IT'], euro: 55.5, euroReturn: 69.2 },
    { name: 'Mont-Blanc-Tunnel', box: [45.8, 6.84, 45.91, 6.97], countries: ['FR', 'IT'], euro: 55.5, euroReturn: 69.2 },
    { name: 'Großer St. Bernhard-Tunnel', box: [45.81, 7.14, 45.89, 7.21], countries: ['CH', 'IT'], euro: 33.5, euroReturn: 53.5 },
];

export const COUNTRY_NAME: Record<string, string> = {
    DE: 'Deutschland', AT: 'Österreich', IT: 'Italien', CH: 'Schweiz', FR: 'Frankreich',
    ES: 'Spanien', PT: 'Portugal', SI: 'Slowenien', HR: 'Kroatien', CZ: 'Tschechien',
    SK: 'Slowakei', HU: 'Ungarn', RO: 'Rumänien', BG: 'Bulgarien', SM: 'San Marino',
    '?': 'unbekannt',
};

/** Wie die Preise zustande kommen (für die Anzeige) */
export const TOLL_RULES: { country: string; rule: string }[] = [
    { country: 'Italien', rule: `ca. ${fmtRate(PER_KM.IT)} auf Mautstrecken (Durchschnitt, abgeglichen mit dem ADAC-Routenplaner)` },
    { country: 'Österreich', rule: `Vignette (10 Tage, ${fmtEuro(VIGNETTES.AT.euro!, true)}) einmal pro Reise, sobald die Route eine Autobahn nutzt. Brennerautobahn A13: ${fmtEuro(12.5, true)} je Fahrt. Andere Sondermautstrecken: kein Preis hinterlegt` },
    { country: 'Timmelsjoch', rule: `${fmtEuro(20, true)} je Fahrt, ${fmtEuro(28, true)} hin und zurück für die ganze Passstraße (Österreich und Italien), keine Vignette nötig` },
    { country: 'Alpentunnel', rule: `Fréjus und Mont-Blanc je ${fmtEuro(55.5, true)} einfach, ${fmtEuro(69.2, true)} hin und zurück (je nach Startland bis ${fmtEuro(70.4, true)}); Großer St. Bernhard ${fmtEuro(33.5, true)} einfach, ${fmtEuro(53.5, true)} hin und zurück (ADAC 2026)` },
    { country: 'Schweiz', rule: `Jahresvignette 40 CHF (ca. ${fmtEuro(VIGNETTES.CH.euro!)}), sobald die Route eine Autobahn nutzt` },
    { country: 'Frankreich', rule: `ca. ${fmtRate(PER_KM.FR)} auf Mautstrecken (Durchschnitt, je nach Betreiber deutlich anders)` },
    { country: 'Deutschland', rule: 'keine Maut für Pkw' },
    { country: 'Andere Länder', rule: 'Vignettenländer (z.B. Slowenien, Tschechien) werden erkannt, aber ohne Preis; sonst kein Preis hinterlegt („Preis unbekannt“)' },
];

export const TOLL_SOURCES = [
    { label: 'BIKE: Autobahn-Maut 2026', url: 'https://www.bike-magazin.de/touren/touren-tipps/autobahn-maut-vignette-brenner-das-kostet-der-biketrip-jetzt-in-den-suden/' },
    { label: 'ADAC: Maut Italien', url: 'https://www.adac.de/reise-freizeit/maut-vignette/italien/' },
    { label: 'autopay: Maut Italien', url: 'https://mobility.autopay.eu/de/wissen/fahrerhandbuch/maut-italien/' },
    { label: 'Mautrechner Italien (autostrade.it)', url: 'https://www.autostrade.it/' },
    { label: 'Mautrechner Österreich (asfinag.at)', url: 'https://www.asfinag.at/' },
];

/** Ein Posten der Mautrechnung */
export interface TollItem {
    /** route.legs-Index, dem der Posten zugeordnet ist (für die Etappen-Summen) */
    leg: number | null;
    country: string;
    label: string;
    /** Rechenweg, z.B. „263 km × 0,08 €/km“ */
    calc: string;
    euro: number | null; // null = Preis unbekannt
}

export interface TollEstimate {
    items: TollItem[];
    total: number;       // Summe der bekannten Posten
    incomplete: boolean; // es gibt Posten ohne bekannten Preis
}

export function estimateTolls(tolls: RouteData['tolls'] | undefined): TollEstimate | null {
    if (!tolls) return null;
    const sections = tolls.sections ?? [];
    // Neuere Routen bringen Autobahn-km und erkannte Sondermautstrecken vom Server mit;
    // bei älteren gespeicherten Routen wird wie früher aus den Mautabschnitten geschätzt.
    const hasServerInfo = Array.isArray(tolls.motorways);
    const items: TollItem[] = [];

    // Vignette je Land: Etappe, auf der sie zum ersten Mal gebraucht wird
    const vignetteLeg = new Map<string, number | null>();
    const needVignette = (country: string, leg: number | null) => {
        if (VIGNETTES[country] && !vignetteLeg.has(country)) vignetteLeg.set(country, leg);
    };
    for (const m of tolls.motorways ?? []) {
        if (m.distance >= VIGNETTE_MIN_M) needVignette(m.country, m.leg);
    }

    // 1. Bekannte Sondermautstrecken: einmal je Etappe, egal in wie vielen Stücken/Ländern
    const rest: TollSection[] = [];
    const charged = new Set<string>();
    const trips = new Map<string, number>();
    for (const s of sections) {
        const road = hasServerInfo
            ? SPECIAL_ROADS.find((r) => r.name === s.road)
            : s.at && SPECIAL_ROADS.find((r) => r.countries.includes(s.country) && inBox(s.at!, r.box));
        if (!road) { rest.push(s); continue; }
        const id = `${road.name}|${s.leg}`;
        if (charged.has(id)) continue;
        charged.add(id);
        // Jede zweite Fahrt ist die Rückfahrt: Sie kostet nur noch die Differenz zum Hin-und-zurück-Preis
        const trip = (trips.get(road.name) ?? 0) + 1;
        trips.set(road.name, trip);
        const isReturn = road.euroReturn !== undefined && trip % 2 === 0;
        items.push({
            leg: s.leg ?? null,
            country: s.country,
            label: road.name,
            calc: isReturn ? `Rückfahrt (hin und zurück ${fmtEuro(road.euroReturn!, true)})` : 'pauschal je Fahrt',
            euro: isReturn ? road.euroReturn! - road.euro : road.euro,
        });
    }

    // 2. Mautabschnitte in Vignettenländern sind Autobahnen mit Vignettenpflicht, keine Streckenmaut.
    //    Ausnahme Österreich: Dort sind es Sondermautstrecken (Tunnel, Passstraßen) ohne hinterlegten Preis.
    const seen = new Set<number | string>();
    const perKm: TollSection[] = [];
    rest.forEach((s, i) => {
        if (s.country === 'AT') {
            needVignette('AT', s.leg ?? null); // ältere Routen: Vignette aus den Mautabschnitten ableiten
            const id = s.part ?? `i${i}`;
            if (seen.has(id)) return;
            seen.add(id);
            items.push(
                s.at || hasServerInfo
                    ? { leg: s.leg ?? null, country: 'AT', label: `Sondermautstrecke (${Math.round(s.distance / 1000)} km)`, calc: 'kein Preis hinterlegt', euro: null }
                    : { leg: s.leg ?? null, country: 'AT', label: 'Sondermaut (vermutlich Brenner)', calc: 'pauschal je Fahrt', euro: 12.5 },
            );
        } else if (VIGNETTES[s.country]) {
            if (s.distance >= VIGNETTE_MIN_M) needVignette(s.country, s.leg ?? null);
        } else {
            perKm.push(s);
        }
    });
    // Mit Server-Infos gilt in Österreich nur die echte Autobahnnutzung (Sondermautstrecken brauchen keine Vignette)
    if (hasServerInfo && !(tolls.motorways ?? []).some((m) => m.country === 'AT' && m.distance >= VIGNETTE_MIN_M)) {
        vignetteLeg.delete('AT');
    }
    for (const [country, leg] of vignetteLeg) {
        const v = VIGNETTES[country];
        items.push({ leg, country, label: v.label, calc: v.calc, euro: v.euro });
    }

    // 3. Streckenmaut: km je Etappe und Land
    const km = new Map<string, { leg: number | null; country: string; km: number }>();
    for (const s of perKm) {
        const k = `${s.leg ?? ''}|${s.country}`;
        const e = km.get(k) ?? { leg: s.leg ?? null, country: s.country, km: 0 };
        e.km += s.distance / 1000;
        km.set(k, e);
    }
    for (const e of km.values()) {
        if (e.km < 1) continue;
        const rate = PER_KM[e.country];
        const r = Math.round(e.km);
        items.push({
            leg: e.leg,
            country: e.country,
            label: `${r} km Mautstrecke`,
            calc: rate === undefined ? 'kein Preis hinterlegt' : rate === 0 ? 'mautfrei' : `${r} km × ${fmtRate(rate)}`,
            euro: rate === undefined ? null : Math.round(e.km * rate * 100) / 100,
        });
    }
    if (!items.length) return null;
    items.sort((a, b) => (a.leg ?? -1) - (b.leg ?? -1));
    return sumUp(items);
}

/** Nur die Posten der angegebenen Etappen-Abschnitte (route.legs-Indizes) */
export function tollsForLegs(est: TollEstimate | null, legs: number[]): TollEstimate | null {
    if (!est) return null;
    const items = est.items.filter((i) => i.leg !== null && legs.includes(i.leg));
    return items.length ? sumUp(items) : null;
}

export function inBox([lat, lon]: [number, number], [s, w, n, e]: [number, number, number, number]): boolean {
    return lat >= s && lat <= n && lon >= w && lon <= e;
}

function sumUp(items: TollItem[]): TollEstimate {
    return {
        items,
        total: items.reduce((a, i) => a + (i.euro ?? 0), 0),
        incomplete: items.some((i) => i.euro === null),
    };
}

/** Betrag in Euro; exact = mit Cent (für Einzelposten), sonst gerundet (für Summen) */
export function fmtEuro(v: number, exact = false): string {
    const digits = exact ? 2 : 0;
    return v.toLocaleString('de-DE', { style: 'currency', currency: 'EUR', minimumFractionDigits: digits, maximumFractionDigits: digits });
}

function fmtRate(v: number): string {
    return `${v.toLocaleString('de-DE', { minimumFractionDigits: 2 })} €/km`;
}
