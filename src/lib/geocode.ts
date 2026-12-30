import type { GeocodeResult } from './types.js';

/**
 * ORS (Pelias) und Photon liefern beide GeoJSON-FeatureCollections, nur mit anderen Properties.
 * Pelias bringt ein fertiges `label` mit. Photon nicht: dort setzen wir die Anzeige selbst zusammen.
 * Bei einem Haus hat Photon oft gar keinen `name`, nur `street` und `housenumber`.
 * withStreet = false: Straße weglassen und nach dem Ort benennen (Klick auf die Karte).
 */
export function fromGeoJson(json: any, withStreet = true): GeocodeResult[] {
    const features: any[] = json?.features ?? [];
    return features.map((f) => {
        const p = f.properties ?? {};
        const [lon, lat] = f.geometry?.coordinates ?? [0, 0];
        const street = withStreet && typeof p.street === 'string' && p.street
            ? [p.street, p.housenumber].filter(Boolean).join(' ')
            : null;
        const place: string | undefined = p.city ?? p.locality ?? p.district;
        const name: string = p.name ?? street ?? place ?? p.label ?? 'Ort';
        const label: string = p.label
            ?? unique([p.name, street, place, p.state, p.country]).join(', ');
        return { name, label, lat, lon };
    });
}

/** Leere und doppelte Teile weglassen (z.B. Stadt = Name) */
function unique(parts: unknown[]): string[] {
    const out: string[] = [];
    for (const s of parts) if (typeof s === 'string' && s && !out.includes(s)) out.push(s);
    return out;
}
