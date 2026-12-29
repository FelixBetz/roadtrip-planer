/** Ortsliste am Handy als Blatt über der Karte: drei Stufen (klein, halb, fast ganz) */

export type Sheet = 'peek' | 'half' | 'full';

const ORDER: Sheet[] = ['peek', 'half', 'full'];

/** Tippen auf den Griff: eine Stufe größer, von ganz oben wieder klein */
export const nextSheet = (s: Sheet): Sheet => ORDER[(ORDER.indexOf(s) + 1) % ORDER.length];

/** Pfeiltasten: dir = 1 größer, -1 kleiner, an den Enden bleibt es */
export const stepSheet = (s: Sheet, dir: 1 | -1): Sheet => ORDER[Math.min(ORDER.length - 1, Math.max(0, ORDER.indexOf(s) + dir))];

/** Nach dem Ziehen einrasten; ratio = Höhe des Blatts / Höhe des Kartenbereichs */
export const snapSheet = (ratio: number): Sheet => (ratio < 0.3 ? 'peek' : ratio < 0.72 ? 'half' : 'full');
