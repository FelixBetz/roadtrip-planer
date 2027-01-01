import { distanceKm } from './lodging.js';

type LatLon = { lat: number; lon: number };

/** ab hier fragt das Popup nach, ob der Treffer wirklich gemeint ist */
export const EXACT_POINT_WARN_KM = 30;

/**
 * Wie weit der neue Zielpunkt vom bisherigen entfernt liegt, für die Zeile unter dem Suchfeld.
 * far = true: so weit weg, dass es eher ein anderer Ort mit demselben Namen ist.
 */
export function pointMove(from: LatLon, to: LatLon): { text: string; far: boolean } {
    const km = distanceKm(from, to);
    const far = km > EXACT_POINT_WARN_KM;
    if (km < 0.05) return { text: 'fast genau am bisherigen Punkt', far };
    if (km < 1) return { text: `ca. ${Math.round((km * 1000) / 10) * 10} m vom bisherigen Punkt`, far };
    return { text: `ca. ${km < 10 ? km.toFixed(1).replace('.', ',') : Math.round(km)} km vom bisherigen Punkt`, far };
}
