// Satellitenbild für die Karte: Esri World Imagery (scharf, braucht einen ArcGIS-API-Schlüssel in
// PUBLIC_ARCGIS_API_KEY), sonst EOxCloudless Sentinel-2 (frei für nicht kommerzielle Nutzung, grob).

export type SatelliteSource = {
    provider: 'esri' | 'sentinel';
    url: string;
    /** Ortsnamen und Straßen über dem Bild (nur Esri) */
    labelsUrl: string | null;
    /** Abfragen, die die aktuelle Quellenangabe der Daten liefern (copyrightText), nur Esri */
    attributionUrls: string[];
    attribution: string;
    maxNativeZoom: number;
};

export const POWERED_BY_ESRI = 'Powered by <a href="https://www.esri.com" target="_blank" rel="noopener">Esri</a>';
/** Bis die Quellenangabe vom Dienst da ist (oder wenn die Abfrage scheitert) */
export const ESRI_FALLBACK_DATA = 'Source: Esri and the GIS User Community';

const ESRI_IMAGERY = 'https://ibasemaps-api.arcgis.com/arcgis/rest/services/World_Imagery/MapServer';
const ESRI_LABELS = 'https://static-map-tiles-api.arcgis.com/arcgis/rest/services/static-basemap-tiles-service/v1/arcgis/imagery/labels/static';

export function satelliteSource(apiKey: string | undefined | null): SatelliteSource {
    const key = apiKey?.trim();
    if (key) {
        const token = encodeURIComponent(key);
        return {
            provider: 'esri',
            url: `${ESRI_IMAGERY}/tile/{z}/{y}/{x}?token=${token}`,
            labelsUrl: `${ESRI_LABELS}/tile/{z}/{y}/{x}?token=${token}`,
            attributionUrls: [`${ESRI_IMAGERY}?f=json&token=${token}`, `${ESRI_LABELS}?f=json&token=${token}`],
            attribution: esriAttribution([]),
            maxNativeZoom: 19,
        };
    }
    return {
        provider: 'sentinel',
        // Sentinel-2 hat 10 m je Pixel: ab Stufe 15 nur noch vergrößert, einzelne Häuser sieht man nicht
        url: 'https://tiles.maps.eox.at/wmts/1.0.0/s2cloudless-2024_3857/default/g/{z}/{y}/{x}.jpg',
        labelsUrl: null,
        attributionUrls: [],
        attribution: '<a href="https://cloudless.eox.at" target="_blank" rel="noopener">EOxCloudless</a> by <a href="https://eox.at" target="_blank" rel="noopener">EOX IT Services GmbH</a> (Contains modified Copernicus Sentinel data 2024)',
        maxNativeZoom: 15,
    };
}

function escapeHtml(s: string): string {
    return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
}

/** „Powered by Esri | Quellen“ aus den copyrightText-Werten der Dienste (doppelte und leere fallen weg) */
export function esriAttribution(copyrightTexts: (string | null | undefined)[]): string {
    const texts = [...new Set(copyrightTexts.map((t) => t?.trim()).filter((t): t is string => !!t))];
    const data = texts.length ? texts.map(escapeHtml).join(' | ') : ESRI_FALLBACK_DATA;
    return `${POWERED_BY_ESRI} | ${data}`;
}
