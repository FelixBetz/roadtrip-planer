// Aufgeklappten Eintrag (Buchung, Unterkunft, Ausgabe, ...) zeigen: Kopf oben, darunter so viel wie passt.

export interface Span {
    top: number;
    bottom: number;
}

export interface View extends Span {
    /** unten verdeckt, z.B. von der Leiste am Handy */
    reserveBottom: number;
}

/** so nah am oberen Rand zählt der Kopf als „oben“ (bei Einträgen, die höher als der Bildschirm sind) */
const TOP_SLACK = 24;

/** Muss gescrollt werden? Nicht, wenn der Eintrag ganz zu sehen ist oder, höher als der Bildschirm, oben beginnt. */
export function revealNeeded(el: Span, view: View): boolean {
    const bottom = view.bottom - view.reserveBottom;
    if (el.top >= view.top && el.bottom <= bottom) return false;
    const tall = el.bottom - el.top > bottom - view.top;
    return !(tall && el.top >= view.top && el.top <= view.top + TOP_SLACK);
}

/** Höhe der Leiste unten am Handy (0, wenn sie nicht zu sehen ist) */
function bottomBar(): number {
    const bar = document.querySelector('.tabbar');
    if (!bar || getComputedStyle(bar).position !== 'fixed') return 0;
    const r = bar.getBoundingClientRect();
    return r.height > 0 && r.top < innerHeight ? innerHeight - r.top : 0;
}

/** Element mit dieser ID so scrollen, dass sein Kopf oben steht (Abstand über scroll-margin-top). Nach dem Rendern aufrufen. */
export function reveal(id: string): void {
    const el = document.getElementById(id);
    if (!el) return;
    const r = el.getBoundingClientRect();
    if (!revealNeeded(r, { top: 0, bottom: innerHeight, reserveBottom: bottomBar() })) return;
    const smooth = !matchMedia('(prefers-reduced-motion: reduce)').matches;
    el.scrollIntoView({ block: 'start', behavior: smooth ? 'smooth' : 'auto' });
}

/** Nach dem Schließen eines Popups: zum Eintrag scrollen und ihn kurz hervorheben (Klasse .flash in app.css). */
export function highlight(id: string): void {
    reveal(id);
    const el = document.getElementById(id);
    if (!el) return;
    el.classList.remove('flash');
    void el.offsetWidth; // Animation neu starten
    el.classList.add('flash');
    setTimeout(() => el.classList.remove('flash'), 1800);
}