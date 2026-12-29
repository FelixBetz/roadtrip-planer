/**
 * Tickets from a mail: PDF attachments as they are; images only if they contain a QR or bar
 * code. A found code is cut out, set to pure black and white and enlarged without smoothing, with
 * a white margin, as a sharp PNG. Runs in the browser (canvas); the pure helpers are tested.
 */
import type { MailFile } from './mailImport.js';

export interface TicketCandidate {
    name: string;
    mime: string;
    blob: Blob;
    /** where it came from, for the list */
    origin: string;
    /** decoded content of the code, if known */
    code?: string;
}

export interface Box { x: number; y: number; w: number; h: number }

/** Bounding box of the code corners plus a margin, inside the image */
export function cropBox(points: { x: number; y: number }[], imgW: number, imgH: number, marginFrac = 0.06): Box {
    const xs = points.map((p) => p.x), ys = points.map((p) => p.y);
    const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
    const m = Math.max(x1 - x0, y1 - y0) * marginFrac;
    const x = Math.max(0, Math.floor(x0 - m)), y = Math.max(0, Math.floor(y0 - m));
    return { x, y, w: Math.min(imgW, Math.ceil(x1 + m)) - x, h: Math.min(imgH, Math.ceil(y1 + m)) - y };
}

/** Integer factor so that the longer side reaches about target pixels */
export const upscale = (w: number, h: number, target = 720) => Math.max(1, Math.round(target / Math.max(w, h, 1)));

/** File name of a re-rendered code: "<ref> Ticket <n>.png" */
export const ticketName = (ref: string, n: number) => `${ref.trim() ? `${ref.trim().replace(/[\\/:*?"<>|]+/g, '-')} ` : ''}Ticket ${n}.png`;

/** In place: each pixel black or white, threshold halfway between darkest and brightest */
export function binarize(px: Uint8ClampedArray): void {
    let lo = 255, hi = 0;
    const lum = new Uint8ClampedArray(px.length / 4);
    for (let i = 0; i < lum.length; i++) {
        const l = (px[i * 4] * 299 + px[i * 4 + 1] * 587 + px[i * 4 + 2] * 114) / 1000;
        lum[i] = l;
        if (l < lo) lo = l;
        if (l > hi) hi = l;
    }
    const t = (lo + hi) / 2;
    for (let i = 0; i < lum.length; i++) {
        const v = lum[i] < t ? 0 : 255;
        px[i * 4] = px[i * 4 + 1] = px[i * 4 + 2] = v;
        px[i * 4 + 3] = 255;
    }
}

interface Found { points: { x: number; y: number }[]; code: string }

type Detector = { detect(src: CanvasImageSource): Promise<{ rawValue: string; cornerPoints: { x: number; y: number }[] }[]> };

async function detect(canvas: HTMLCanvasElement, ctx: CanvasRenderingContext2D): Promise<Found[]> {
    // Android Chrome: native, also Aztec and PDF417 (train and flight tickets)
    const BD = (globalThis as unknown as { BarcodeDetector?: new (o: { formats: string[] }) => Detector }).BarcodeDetector;
    if (BD) {
        try {
            const r = await new BD({ formats: ['qr_code', 'aztec', 'pdf417', 'data_matrix', 'code_128'] }).detect(canvas);
            if (r.length) return r.map((c) => ({ points: c.cornerPoints, code: c.rawValue }));
        } catch {
            // format not supported: fall back to jsQR
        }
    }
    const { default: jsQR } = await import('jsqr');
    const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
    const q = jsQR(img.data, img.width, img.height, { inversionAttempts: 'dontInvert' });
    if (!q) return [];
    const l = q.location;
    return [{ points: [l.topLeftCorner, l.topRightCorner, l.bottomRightCorner, l.bottomLeftCorner], code: q.data }];
}

const MAX_SIDE = 2000;

async function codeImage(file: MailFile): Promise<{ blob: Blob; code: string } | null> {
    let bmp: ImageBitmap;
    try {
        bmp = await createImageBitmap(new Blob([file.data as BlobPart], { type: file.mime }));
    } catch {
        return null;
    }
    // tiny images are logos or spacers
    if (Math.min(bmp.width, bmp.height) < 40) return null;
    const s = Math.min(1, MAX_SIDE / Math.max(bmp.width, bmp.height));
    const src = document.createElement('canvas');
    src.width = Math.round(bmp.width * s);
    src.height = Math.round(bmp.height * s);
    const sctx = src.getContext('2d', { willReadFrequently: true })!;
    sctx.fillStyle = '#fff';
    sctx.fillRect(0, 0, src.width, src.height);
    sctx.drawImage(bmp, 0, 0, src.width, src.height);
    bmp.close();
    const [hit] = await detect(src, sctx);
    if (!hit) return null;

    const box = cropBox(hit.points, src.width, src.height);
    const crop = sctx.getImageData(box.x, box.y, box.w, box.h);
    binarize(crop.data);
    const small = document.createElement('canvas');
    small.width = box.w;
    small.height = box.h;
    small.getContext('2d')!.putImageData(crop, 0, 0);

    const k = upscale(box.w, box.h);
    const border = Math.round(Math.max(box.w, box.h) * k * 0.1);
    const out = document.createElement('canvas');
    out.width = box.w * k + 2 * border;
    out.height = box.h * k + 2 * border;
    const octx = out.getContext('2d')!;
    octx.fillStyle = '#fff';
    octx.fillRect(0, 0, out.width, out.height);
    octx.imageSmoothingEnabled = false;
    octx.drawImage(small, border, border, box.w * k, box.h * k);
    const blob = await new Promise<Blob | null>((r) => out.toBlob(r, 'image/png'));
    return blob ? { blob, code: hit.code } : null;
}

/** Ticket suggestions from the files of a mail, in mail order */
export async function ticketCandidates(files: MailFile[], ref: string): Promise<TicketCandidate[]> {
    const out: TicketCandidate[] = [];
    let n = 0;
    for (const f of files) {
        if (f.mime === 'application/pdf') {
            out.push({ name: f.name, mime: f.mime, blob: new Blob([f.data as BlobPart], { type: f.mime }), origin: 'PDF-Anhang' });
            continue;
        }
        const c = await codeImage(f);
        if (c) out.push({ name: ticketName(ref, ++n), mime: 'image/png', blob: c.blob, origin: f.source === 'inline' ? 'Code aus Bild in der Mail' : 'Code aus Bild-Anhang', code: c.code });
    }
    return out;
}
