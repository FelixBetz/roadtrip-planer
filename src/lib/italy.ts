/**
 * Grobe Prüfung „liegt in Italien“ ohne Netz, für den ZTL-Hinweis: Umriss des Festlands mit Sizilien
 * und Sardinien, an den Grenzen (Tessin, Puschlav, Istrien) etwas genauer. Kleine Inseln fehlen,
 * San Marino und der Vatikan zählen mit; für einen allgemeinen Hinweis reicht das.
 */
type Ring = [number, number][]; // [lat, lon]

const MAINLAND: Ring = [
    // Ligurien bis zu den Westalpen
    [43.76, 7.52], [44.13, 7.67], [44.17, 7.0], [44.42, 6.89], [44.85, 6.75], [45.13, 6.63], [45.25, 6.9],
    [45.68, 6.88], [45.83, 6.95], [45.87, 7.17], [45.93, 7.87], [46.15, 8.08], [46.46, 8.43],
    // Tessin: die Schweiz reicht bis Chiasso
    [46.12, 8.71], [45.92, 8.85], [45.83, 9.03], [46.15, 9.25], [46.50, 9.33],
    // Bergell, Puschlav, Livigno, Münstertal
    [46.30, 9.50], [46.35, 9.95], [46.20, 10.10], [46.45, 10.10], [46.62, 10.15], [46.55, 10.45], [46.85, 10.47],
    // Brenner, Pustertal, Kärnten, Slowenien
    [47.0, 11.5], [47.09, 12.18], [46.70, 12.45], [46.62, 13.0], [46.50, 13.71], [46.20, 13.65], [45.95, 13.65],
    [45.70, 13.88], [45.60, 13.88], [45.585, 13.75],
    // Adria (vor der Küste, ohne Istrien)
    [45.45, 13.20], [44.80, 12.60], [44.0, 12.9], [43.6, 13.7], [42.4, 14.5], [41.9, 16.3], [41.2, 17.1],
    [40.7, 18.1], [40.1, 18.6], [39.75, 18.4],
    // Ionisches Meer, Kalabrien, Sizilien
    [38.9, 17.3], [37.85, 16.1], [38.0, 15.65], [37.5, 15.4], [36.6, 15.2], [36.6, 14.3], [37.5, 12.3],
    [38.2, 12.6], [38.3, 13.4], [38.15, 14.8], [38.4, 15.6],
    // Tyrrhenisches Meer
    [38.6, 15.8], [39.9, 15.6], [40.6, 14.5], [41.2, 13.0], [41.9, 12.0], [42.4, 11.0], [43.0, 10.4],
    [43.9, 10.1], [44.1, 9.6], [44.35, 8.8], [44.05, 8.2], [43.85, 7.95],
];

const SARDINIA: Ring = [[41.3, 9.2], [41.25, 8.2], [39.0, 8.3], [38.85, 8.9], [39.1, 9.7], [40.5, 9.9], [41.2, 9.6]];

function inside(ring: Ring, lat: number, lon: number): boolean {
    let hit = false;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
        const [ai, oi] = ring[i], [aj, oj] = ring[j];
        if (ai > lat !== aj > lat && lon < ((oj - oi) * (lat - ai)) / (aj - ai) + oi) hit = !hit;
    }
    return hit;
}

export function inItaly(lat: number, lon: number): boolean {
    return inside(MAINLAND, lat, lon) || inside(SARDINIA, lat, lon);
}
