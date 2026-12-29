/** Rechnungen der Ticket-Ansicht (TicketViewer.svelte): Zoom, Wischen, Größe der Leinwand, Dateiname. */

export const MIN_ZOOM = 1;
export const MAX_ZOOM = 5;
const STEPS = [1, 1.5, 2, 3, 4, 5];
/** Höchstens so viele Pixel je Seite (Speicher am Handy); darüber wird unschärfer gerendert, aber groß angezeigt */
export const MAX_CANVAS_PIXELS = 16_000_000;

export const clampZoom = (z: number) => (Number.isFinite(z) ? Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, z)) : MIN_ZOOM);

/** Nächste Zoomstufe für die Knöpfe + und − */
export function zoomStep(z: number, dir: 1 | -1): number {
    if (dir > 0) return STEPS.find((s) => s > z + 1e-9) ?? MAX_ZOOM;
    return [...STEPS].reverse().find((s) => s < z - 1e-9) ?? MIN_ZOOM;
}

/** 1 = nächstes Ticket (nach links gewischt), -1 = voriges, 0 = kein Wischen */
export function swipe(dx: number, dy: number, min = 60): -1 | 0 | 1 {
    if (Math.abs(dx) < min || Math.abs(dx) < 2 * Math.abs(dy)) return 0;
    return dx < 0 ? 1 : -1;
}

export const stepIndex = (i: number, n: number, dir: number) => Math.min(n - 1, Math.max(0, i + dir));

/** Anzeigegröße (CSS-Pixel) und Maßstab für pdf.js, damit die Seite auf hochauflösenden Displays scharf ist */
export function renderSize(pageW: number, pageH: number, containerW: number, zoom: number, dpr: number) {
    const cssWidth = containerW * zoom;
    const cssHeight = (cssWidth * pageH) / pageW;
    let scale = (cssWidth * dpr) / pageW;
    const pixels = pageW * scale * pageH * scale;
    if (pixels > MAX_CANVAS_PIXELS) scale *= Math.sqrt(MAX_CANVAS_PIXELS / pixels);
    return { cssWidth, cssHeight, scale };
}

const EXT: Record<string, string> = { 'application/pdf': '.pdf', 'image/png': '.png', 'image/jpeg': '.jpg' };

/** Dateiname zum Teilen/Herunterladen: ohne Pfadzeichen, mit Endung */
export function downloadName(filename: string, mime: string): string {
    const base = filename
        .replace(/[\u0000-\u001f\u007f]+/g, ' ')
        .replace(/[\\/:*?"<>|]/g, '_')
        .replace(/\s+/g, ' ')
        .trim()
        .replace(/^\.+/, '') || 'Ticket';
    const ext = EXT[mime] ?? '';
    return ext && !/\.[a-z0-9]{2,5}$/i.test(base) ? base + ext : base;
}
